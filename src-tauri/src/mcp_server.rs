use std::{
    collections::HashMap,
    io::{Error, ErrorKind},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
    time::Duration,
};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{ipc::Response, AppHandle, Emitter, Runtime, State};
use tauri_plugin_fs::FsExt;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
    sync::{oneshot, Mutex},
};

const MCP_PROTOCOL_VERSION: &str = "2025-06-18";
const MCP_EVENT_TOOL_CALL: &str = "mcp-tool-call";
const MCP_REQUEST_TIMEOUT: Duration = Duration::from_secs(30);
const MAX_REQUEST_BYTES: usize = 1024 * 1024;
/// Tools whose `path` argument names a local file for the frontend to embed.
const MCP_FILE_TOOLS: &[&str] = &[
    "create_image",
    "create_pdf",
    "create_widget",
    "update_element",
];
const MAX_MCP_FILE_BYTES: u64 = 100 * 1024 * 1024;

#[derive(Clone)]
pub struct McpServerState {
    inner: Arc<McpServerInner>,
}

struct McpServerInner {
    runtime: Mutex<Option<McpServerRuntime>>,
    pending: Mutex<HashMap<String, oneshot::Sender<McpFrontendToolResponse>>>,
    // Keyed by request id. The webview fetches bytes by id through `mcp_read_file`, so it can only
    // read a file an MCP client named, never an arbitrary path of its own.
    pending_files: Mutex<HashMap<String, PathBuf>>,
    tool_definitions: Mutex<Value>,
    next_request_id: AtomicU64,
}

struct McpServerRuntime {
    port: u16,
    shutdown: oneshot::Sender<()>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerStatus {
    enabled: bool,
    port: Option<u16>,
    url: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct McpToolCallPayload {
    request_id: String,
    tool_name: String,
    arguments: Value,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpFrontendToolResponse {
    request_id: String,
    result: Option<Value>,
    /// Ready-made MCP content blocks (used by image-producing tools). Takes
    /// precedence over `result`, which is otherwise serialized into one text
    /// block.
    content: Option<Value>,
    error: Option<String>,
}

struct HttpRequest {
    method: String,
    path: String,
    origin: Option<String>,
    body: Vec<u8>,
}

#[derive(Debug, Deserialize)]
struct JsonRpcRequest {
    id: Option<Value>,
    method: String,
    params: Option<Value>,
}

impl McpServerState {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(McpServerInner {
                runtime: Mutex::new(None),
                pending: Mutex::new(HashMap::new()),
                pending_files: Mutex::new(HashMap::new()),
                tool_definitions: Mutex::new(json!([])),
                next_request_id: AtomicU64::new(1),
            }),
        }
    }

    async fn status(&self) -> McpServerStatus {
        let runtime = self.inner.runtime.lock().await;
        if let Some(runtime) = runtime.as_ref() {
            return status_for_port(Some(runtime.port));
        }
        status_for_port(None)
    }
}

fn status_for_port(port: Option<u16>) -> McpServerStatus {
    McpServerStatus {
        enabled: port.is_some(),
        port,
        url: port.map(|port| format!("http://127.0.0.1:{port}/mcp")),
    }
}

#[tauri::command]
pub async fn mcp_start(
    app: AppHandle,
    state: State<'_, McpServerState>,
    port: u16,
    tool_definitions: Value,
) -> Result<McpServerStatus, String> {
    if !tool_definitions.is_array() {
        return Err("MCP tool definitions must be an array".to_string());
    }
    *state.inner.tool_definitions.lock().await = tool_definitions;

    let mut runtime = state.inner.runtime.lock().await;
    if runtime.as_ref().is_some_and(|active| active.port == port) {
        return Ok(status_for_port(Some(port)));
    }

    if let Some(active) = runtime.take() {
        let _ = active.shutdown.send(());
    }

    let listener = TcpListener::bind(("127.0.0.1", port))
        .await
        .map_err(|err| format!("bind MCP server on 127.0.0.1:{port}: {err}"))?;
    let (shutdown_tx, shutdown_rx) = oneshot::channel();
    tauri::async_runtime::spawn(serve_mcp(listener, app, state.inner().clone(), shutdown_rx));
    *runtime = Some(McpServerRuntime {
        port,
        shutdown: shutdown_tx,
    });
    Ok(status_for_port(Some(port)))
}

#[tauri::command]
pub async fn mcp_stop(state: State<'_, McpServerState>) -> Result<McpServerStatus, String> {
    let mut runtime = state.inner.runtime.lock().await;
    if let Some(active) = runtime.take() {
        let _ = active.shutdown.send(());
    }
    Ok(status_for_port(None))
}

#[tauri::command]
pub async fn mcp_status(state: State<'_, McpServerState>) -> Result<McpServerStatus, String> {
    Ok(state.status().await)
}

#[tauri::command]
pub async fn mcp_respond(
    state: State<'_, McpServerState>,
    response: McpFrontendToolResponse,
) -> Result<(), String> {
    let sender = state
        .inner
        .pending
        .lock()
        .await
        .remove(&response.request_id);
    if let Some(sender) = sender {
        sender
            .send(response)
            .map_err(|_| "MCP request receiver dropped".to_string())?;
    }
    Ok(())
}

/// Read the file named by an in-flight tool call's `path` argument. One-shot per request.
#[tauri::command]
pub async fn mcp_read_file(
    state: State<'_, McpServerState>,
    request_id: String,
) -> Result<Response, String> {
    let path = state
        .inner
        .pending_files
        .lock()
        .await
        .remove(&request_id)
        .ok_or_else(|| "No file path is pending for this MCP request".to_string())?;
    read_mcp_file(&path).await.map(Response::new)
}

// The library import reads natively and only within the fs scope, so admit the one file the MCP
// client named, as the file dialog does for a user pick.
fn allow_mcp_import_path<R: Runtime>(
    app: &AppHandle<R>,
    arguments: &Value,
) -> Result<(), (i64, String)> {
    let Some(path) = arguments.get("path").and_then(Value::as_str).map(Path::new) else {
        return Ok(());
    };
    if !path.is_absolute() || !path.is_file() {
        return Err((
            -32602,
            format!("not an absolute path to a file: {}", path.display()),
        ));
    }
    app.fs_scope()
        .allow_file(path)
        .map_err(|err| (-32603, format!("allow {}: {err}", path.display())))
}

async fn read_mcp_file(path: &Path) -> Result<Vec<u8>, String> {
    let display = path.display();
    if !path.is_absolute() {
        return Err(format!("path must be absolute: {display}"));
    }
    let metadata = tokio::fs::metadata(path)
        .await
        .map_err(|err| format!("read {display}: {err}"))?;
    if !metadata.is_file() {
        return Err(format!("not a file: {display}"));
    }
    if metadata.len() > MAX_MCP_FILE_BYTES {
        return Err(format!(
            "{display} is {} bytes, over the {MAX_MCP_FILE_BYTES}-byte limit",
            metadata.len()
        ));
    }
    tokio::fs::read(path)
        .await
        .map_err(|err| format!("read {display}: {err}"))
}

async fn serve_mcp(
    listener: TcpListener,
    app: AppHandle,
    state: McpServerState,
    mut shutdown: oneshot::Receiver<()>,
) {
    loop {
        tokio::select! {
            _ = &mut shutdown => break,
            accepted = listener.accept() => {
                let Ok((stream, _addr)) = accepted else {
                    continue;
                };
                tauri::async_runtime::spawn(handle_connection(
                    stream,
                    app.clone(),
                    state.clone(),
                ));
            }
        }
    }
}

async fn handle_connection(
    mut stream: TcpStream,
    app: AppHandle,
    state: McpServerState,
) -> Result<(), Error> {
    let request = read_http_request(&mut stream).await?;
    // Reject cross-origin browser requests (MCP spec: validate Origin to
    // prevent DNS rebinding). Native MCP clients send no Origin header.
    if request
        .origin
        .as_deref()
        .is_some_and(|origin| !is_localhost_origin(origin))
    {
        let response = http_response(
            403,
            "Forbidden",
            Some(json!({ "error": "Origin not allowed" }).to_string()),
        );
        return stream.write_all(response.as_bytes()).await;
    }
    let response = match (request.method.as_str(), request.path.as_str()) {
        ("POST", "/mcp") => {
            let response = handle_json_rpc(app, state, &request.body).await;
            match response {
                RpcHttpResponse::Accepted => http_response(202, "Accepted", None),
                RpcHttpResponse::Json(value) => http_response(200, "OK", Some(value.to_string())),
            }
        }
        // No SSE stream is offered; the spec expects 405 for other methods.
        (_, "/mcp") => http_response(
            405,
            "Method Not Allowed",
            Some(json!({ "error": "Method not allowed" }).to_string()),
        ),
        _ => http_response(
            404,
            "Not Found",
            Some(json!({ "error": "Not found" }).to_string()),
        ),
    };
    stream.write_all(response.as_bytes()).await
}

enum RpcHttpResponse {
    Accepted,
    Json(Value),
}

async fn handle_json_rpc(app: AppHandle, state: McpServerState, body: &[u8]) -> RpcHttpResponse {
    let request: Result<JsonRpcRequest, _> = serde_json::from_slice(body);
    let Ok(request) = request else {
        return RpcHttpResponse::Json(rpc_error(None, -32700, "Invalid JSON-RPC request"));
    };

    if request.id.is_none() {
        return RpcHttpResponse::Accepted;
    }

    let id = request.id.clone();
    let result = match request.method.as_str() {
        "initialize" => Ok(json!({
            "protocolVersion": MCP_PROTOCOL_VERSION,
            "capabilities": {
                "tools": {}
            },
            "serverInfo": {
                "name": "myelin",
                "version": env!("CARGO_PKG_VERSION")
            }
        })),
        "ping" => Ok(json!({})),
        "tools/list" => {
            let tools = state.inner.tool_definitions.lock().await.clone();
            Ok(json!({ "tools": tools }))
        }
        "tools/call" => call_frontend_tool(app, state, request.params).await,
        _ => Err((-32601, format!("Method not found: {}", request.method))),
    };

    match result {
        Ok(value) => RpcHttpResponse::Json(rpc_success(id, value)),
        Err((code, message)) => RpcHttpResponse::Json(rpc_error(id, code, &message)),
    }
}

async fn call_frontend_tool(
    app: AppHandle,
    state: McpServerState,
    params: Option<Value>,
) -> Result<Value, (i64, String)> {
    let params = params
        .and_then(|value| value.as_object().cloned())
        .ok_or_else(|| (-32602, "tools/call requires params".to_string()))?;
    let tool_name = params
        .get("name")
        .and_then(Value::as_str)
        .ok_or_else(|| (-32602, "tools/call requires params.name".to_string()))?;
    let arguments = params
        .get("arguments")
        .cloned()
        .unwrap_or_else(|| json!({}));
    if tool_name == "import_file" {
        allow_mcp_import_path(&app, &arguments)?;
    }
    let request_id = state
        .inner
        .next_request_id
        .fetch_add(1, Ordering::Relaxed)
        .to_string();
    let (sender, receiver) = oneshot::channel();

    state
        .inner
        .pending
        .lock()
        .await
        .insert(request_id.clone(), sender);
    if let Some(path) = MCP_FILE_TOOLS
        .contains(&tool_name)
        .then(|| arguments.get("path").and_then(Value::as_str))
        .flatten()
    {
        state
            .inner
            .pending_files
            .lock()
            .await
            .insert(request_id.clone(), PathBuf::from(path));
    }

    let payload = McpToolCallPayload {
        request_id: request_id.clone(),
        tool_name: tool_name.to_string(),
        arguments,
    };

    if let Err(err) = app.emit(MCP_EVENT_TOOL_CALL, payload) {
        state.inner.pending.lock().await.remove(&request_id);
        state.inner.pending_files.lock().await.remove(&request_id);
        return Err((-32000, format!("emit MCP tool call: {err}")));
    }

    let outcome = tokio::time::timeout(MCP_REQUEST_TIMEOUT, receiver).await;
    state.inner.pending_files.lock().await.remove(&request_id);
    let response = match outcome {
        Ok(Ok(response)) => response,
        Ok(Err(_)) => return Err((-32000, "MCP tool response dropped".to_string())),
        Err(_) => {
            state.inner.pending.lock().await.remove(&request_id);
            return Err((-32000, "MCP tool response timed out".to_string()));
        }
    };

    if let Some(error) = response.error {
        return Ok(json!({
            "content": [{ "type": "text", "text": error }],
            "isError": true
        }));
    }

    if let Some(content) = response.content {
        return Ok(json!({ "content": content, "isError": false }));
    }

    let result = response.result.unwrap_or(Value::Null);
    // Compact, not pretty: the reader is a model paying per token, and indenting
    // a nested payload like read_note's costs ~37% more for no added meaning.
    Ok(json!({
        "content": [{
            "type": "text",
            "text": serde_json::to_string(&result).unwrap_or_else(|_| "null".to_string())
        }],
        "isError": false
    }))
}

fn rpc_success(id: Option<Value>, result: Value) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id.unwrap_or(Value::Null),
        "result": result
    })
}

fn rpc_error(id: Option<Value>, code: i64, message: &str) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id.unwrap_or(Value::Null),
        "error": {
            "code": code,
            "message": message
        }
    })
}

async fn read_http_request(stream: &mut TcpStream) -> Result<HttpRequest, Error> {
    let mut buffer = Vec::new();
    let mut chunk = [0u8; 4096];
    let mut search_from = 0;
    let header_end = loop {
        let n = stream.read(&mut chunk).await?;
        if n == 0 {
            return Err(Error::new(
                ErrorKind::UnexpectedEof,
                "closed before headers",
            ));
        }
        buffer.extend_from_slice(&chunk[..n]);
        if buffer.len() > MAX_REQUEST_BYTES {
            return Err(Error::new(ErrorKind::InvalidData, "request too large"));
        }
        // Only the last 3 bytes of the previous buffer can start a boundary that
        // completes with the newly appended bytes, so resume the scan from there.
        if let Some(index) = find_header_end(&buffer[search_from..]) {
            break search_from + index;
        }
        search_from = buffer.len().saturating_sub(3);
    };

    let header_text = std::str::from_utf8(&buffer[..header_end])
        .map_err(|err| Error::new(ErrorKind::InvalidData, err))?;
    let mut lines = header_text.split("\r\n");
    let request_line = lines
        .next()
        .ok_or_else(|| Error::new(ErrorKind::InvalidData, "missing request line"))?;
    let mut request_parts = request_line.split_whitespace();
    let method = request_parts
        .next()
        .ok_or_else(|| Error::new(ErrorKind::InvalidData, "missing method"))?
        .to_string();
    let path = request_parts
        .next()
        .ok_or_else(|| Error::new(ErrorKind::InvalidData, "missing path"))?
        .to_string();

    let mut headers = HashMap::new();
    for line in lines {
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        headers.insert(name.trim().to_ascii_lowercase(), value.trim().to_string());
    }

    let content_length = headers
        .get("content-length")
        .and_then(|value| value.parse::<usize>().ok())
        .unwrap_or(0);
    if content_length > MAX_REQUEST_BYTES {
        return Err(Error::new(ErrorKind::InvalidData, "request body too large"));
    }

    let mut body = buffer[header_end..].to_vec();
    if body.len() < content_length {
        body.resize(content_length, 0);
        stream
            .read_exact(&mut body[buffer.len() - header_end..])
            .await?;
    } else {
        body.truncate(content_length);
    }

    Ok(HttpRequest {
        method,
        path,
        origin: headers.get("origin").cloned(),
        body,
    })
}

fn find_header_end(buffer: &[u8]) -> Option<usize> {
    buffer
        .windows(4)
        .position(|window| window == b"\r\n\r\n")
        .map(|index| index + 4)
}

fn is_localhost_origin(origin: &str) -> bool {
    let Some(rest) = origin.strip_prefix("http://") else {
        return false;
    };
    let host = rest.split(':').next().unwrap_or(rest);
    host == "127.0.0.1" || host == "localhost"
}

fn http_response(status: u16, reason: &str, body: Option<String>) -> String {
    let body = body.unwrap_or_default();
    format!(
        "HTTP/1.1 {status} {reason}\r\n\
         Content-Type: application/json\r\n\
         Content-Length: {}\r\n\
         Connection: close\r\n\r\n{}",
        body.len(),
        body,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn import_file_admits_only_the_named_file_to_the_fs_scope() {
        let app = tauri::test::mock_builder()
            .plugin(tauri_plugin_fs::init())
            .build(tauri::test::mock_context(tauri::test::noop_assets()))
            .unwrap();
        let dir = std::env::temp_dir().join(format!("myelin-mcp-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&dir).unwrap();
        let named = dir.join("cat.png");
        let sibling = dir.join("dog.png");
        std::fs::write(&named, b"png").unwrap();
        std::fs::write(&sibling, b"png").unwrap();

        allow_mcp_import_path(app.handle(), &json!({ "path": named })).unwrap();
        assert!(app.fs_scope().is_allowed(&named));
        assert!(!app.fs_scope().is_allowed(&sibling));
        assert!(allow_mcp_import_path(app.handle(), &json!({ "path": "cat.png" })).is_err());
        assert!(allow_mcp_import_path(app.handle(), &json!({ "path": dir })).is_err());

        std::fs::remove_dir_all(&dir).unwrap();
    }
}
