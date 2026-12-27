//! The native app's sync client and this one against the same remote files.
use super::{canvas_v1::*, *};
use myelin_core::repository::{
    remote::{self, GitHub, HttpClient, Method, Response, TokenProvider},
    MemStorage, Repository,
};

/// Keeps files byte for byte: `GitHubFixture` rewrites metadata, hiding what each client wrote.
#[derive(Default)]
struct RawGitHub {
    files: std::collections::BTreeMap<String, Vec<u8>>,
    blobs: HashMap<String, Vec<u8>>,
    tree: Vec<Value>,
    commits: u64,
}

fn sha(bytes: &[u8]) -> String {
    git2::Oid::hash_object(git2::ObjectType::Blob, bytes)
        .unwrap()
        .to_string()
}

impl RawGitHub {
    fn handle(&mut self, request: &Request) -> (u16, Vec<u8>) {
        let path = request.path.as_str();
        let body: Value = serde_json::from_slice(&request.body).unwrap_or_default();
        let reply = |value: Value| (200, serde_json::to_vec(&value).unwrap());
        match request.method.as_str() {
            "GET" if path.contains("/branches/") => {
                reply(json!({"commit": {"sha": format!("{:040x}", self.commits)}}))
            }
            "GET" if path.contains("/tarball/") => {
                (200, archive(self.files.clone().into_iter().collect()))
            }
            "GET" if path.contains("/git/commits/") => {
                reply(json!({"tree": {"sha": "b".repeat(40)}}))
            }
            "GET" if path.contains("/git/trees/") => {
                let tree: Vec<_> = self
                    .files
                    .iter()
                    .map(|(path, bytes)| {
                        json!({"path": path, "type": "blob", "mode": "100644", "sha": sha(bytes)})
                    })
                    .collect();
                reply(json!({"tree": tree, "truncated": false}))
            }
            "GET" if path.contains("/git/blobs/") => {
                let wanted = path.rsplit('/').next().unwrap();
                let bytes = self.files.values().find(|b| sha(b) == wanted).unwrap();
                reply(json!({"encoding": "base64", "content": STANDARD.encode(bytes)}))
            }
            "POST" if path.ends_with("/git/blobs") => {
                let bytes = STANDARD.decode(body["content"].as_str().unwrap()).unwrap();
                let id = sha(&bytes);
                self.blobs.insert(id.clone(), bytes);
                reply(json!({"sha": id}))
            }
            "POST" if path.ends_with("/git/trees") => {
                self.tree = body["tree"].as_array().unwrap().clone();
                reply(json!({"sha": "c".repeat(40)}))
            }
            "POST" if path.ends_with("/git/commits") => {
                reply(json!({"sha": format!("{:040x}", self.commits + 1)}))
            }
            "PATCH" if path.contains("/git/refs/heads/") => {
                for item in std::mem::take(&mut self.tree) {
                    let path = item["path"].as_str().unwrap().to_owned();
                    let bytes = match (item["sha"].as_str(), item["content"].as_str()) {
                        (Some(sha), _) => self.blobs[sha].clone(),
                        (None, Some(content)) => content.into(),
                        (None, None) => {
                            self.files.remove(&path);
                            continue;
                        }
                    };
                    self.files.insert(path, bytes);
                }
                self.commits += 1;
                reply(json!({"object": {"sha": body["sha"]}}))
            }
            method => panic!("unexpected request {method} {path}"),
        }
    }
}

struct InProcess(Arc<Mutex<RawGitHub>>);

impl HttpClient for InProcess {
    async fn send(&self, request: remote::Request) -> remote::Result<Response> {
        let method = match request.method {
            Method::Get => "GET",
            Method::Post => "POST",
            Method::Put => "PUT",
            Method::Patch => "PATCH",
        };
        let raw_blob = request.method == Method::Get && request.url.contains("/git/blobs/");
        let (status, mut body) = self.0.lock().unwrap().handle(&Request {
            method: method.into(),
            path: request.url,
            body: request.body,
        });
        if raw_blob {
            let value: Value = serde_json::from_slice(&body).unwrap();
            body = STANDARD.decode(value["content"].as_str().unwrap()).unwrap();
        }
        Ok(Response {
            status,
            headers: vec![],
            body,
        })
    }
    async fn sleep(&self, _: std::time::Duration) {}
}

struct Token;
impl TokenProvider for Token {
    async fn token(&self) -> remote::Result<String> {
        Ok("test".into())
    }
    async fn refresh(&self, _: &str) -> remote::Result<String> {
        unreachable!()
    }
    fn revoked(&self) {}
}

#[tokio::test]
async fn native_and_tauri_devices_share_a_converted_library() {
    let state = Arc::new(Mutex::new(RawGitHub::default()));
    let handler = state.clone();
    let server = TestServer::new(move |request| handler.lock().unwrap().handle(request)).await;
    let github = GitHub::new(InProcess(state.clone()), Token, "owner", "repo", "main").unwrap();
    let directory = TestDirectory::new();
    let tauri = directory.engine(true);
    seed(&tauri, "canvas", "mcanvas", legacy_note()).await;
    sync(&tauri, &server).await;
    convert(&tauri, &server).await;

    let mut native = Repository::open_tracked(MemStorage::default()).unwrap();
    remote::sync(&mut native, &github).await.unwrap();
    let mut doc = native.load_document("canvas").unwrap();
    assert!(myelin_core::extract::search_text(&doc).contains("old words"));
    let before = doc.state_vector();
    flag(&mut doc, "from native");
    native
        .save_update("canvas", &doc.update_since(&before), &doc.lineage(), &[], 5)
        .unwrap();
    let created = native
        .create_document("Native note", None, &v1(&note(&["native only"])), 6)
        .unwrap();
    edit(&tauri, "canvas", |doc| flag(doc, "from tauri")).await;
    sync(&tauri, &server).await;
    remote::sync(&mut native, &github).await.unwrap();
    sync(&tauri, &server).await;

    let both = ["from native", "from tauri"];
    assert_eq!(labels(&read(&tauri, "canvas").await), both);
    assert_eq!(
        labels(&native.load_document("canvas").unwrap().encode()),
        both
    );
    let received = open(&tauri, &created.id).await.unwrap();
    assert_eq!(labels(&received.encode()), ["native only"]);

    native.delete("canvas").unwrap();
    remote::sync(&mut native, &github).await.unwrap();
    sync(&tauri, &server).await;
    assert!(tauri.store.lock().unwrap().manifest.is_deleted("canvas"));
}
