use tauri::Manager;

mod android_exit;
mod clipboard;
mod code_runner;
mod crash_reports;
mod error_report;
mod github_push;
mod import_files;
mod iroh_chunks;
mod iroh_transport;
mod mcp_server;
mod native_crash;
mod note_text_index;
mod oauth_loopback;
mod onenote_import;
mod pdf_export;
#[cfg(target_os = "macos")]
mod quit_gate;
mod repository_bootstrap;
mod repository_engine;
mod repository_metadata;
#[cfg(target_os = "macos")]
mod tablet_eraser;
mod transcription;
mod transcription_models;
mod webview_crash;
mod workspace_export;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default()
        .setup(|app| {
            if let Err(error) = crash_reports::setup(app.handle()) {
                eprintln!("could not initialize crash reporting: {error}");
            }
            webview_crash::setup(app.handle());
            #[cfg(target_os = "macos")]
            tablet_eraser::install(app.handle());
            #[cfg(target_os = "macos")]
            quit_gate::install(app.handle());
            #[cfg(desktop)]
            {
                app.handle()
                    .plugin(tauri_plugin_updater::Builder::new().build())?;
                app.handle().plugin(tauri_plugin_process::init())?;
            }

            let salt_path = app
                .path()
                .app_local_data_dir()
                .expect("could not resolve app local data path")
                .join("stronghold-salt.txt");
            app.handle()
                .plugin(tauri_plugin_stronghold::Builder::with_argon2(&salt_path).build())?;

            // WebKitGTK denies getUserMedia by default; enable media streams
            // and allow microphone or camera permission requests.
            #[cfg(target_os = "linux")]
            app.get_webview_window("main")
                .expect("main window missing")
                .with_webview(|webview| {
                    use webkit2gtk::{
                        glib::prelude::*, PermissionRequestExt, SettingsExt,
                        UserMediaPermissionRequest, UserMediaPermissionRequestExt, WebViewExt,
                    };
                    let webview = webview.inner();
                    if let Some(settings) = webview.settings() {
                        settings.set_enable_media_stream(true);
                        settings.set_enable_webrtc(true);
                    }
                    webview.connect_permission_request(|_, request| {
                        if let Some(request) = request.downcast_ref::<UserMediaPermissionRequest>()
                        {
                            if request.is_for_audio_device() || request.is_for_video_device() {
                                request.allow();
                            } else {
                                request.deny();
                            }
                            true
                        } else {
                            false
                        }
                    });
                })?;

            Ok(())
        })
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_pencil::init())
        .plugin(tauri_plugin_handwriting::init())
        .manage(iroh_transport::IrohState::new())
        .manage(repository_engine::RepositoryManager::default())
        .manage(mcp_server::McpServerState::new())
        .manage(transcription::TranscriptionState::new())
        .manage(transcription_models::ModelDownloads::default())
        .manage(code_runner::CodeRunnerState::new())
        .register_uri_scheme_protocol("myelin-output", |_ctx, request| {
            code_runner::output_frame_response(request.uri().path())
        })
        .manage(oauth_loopback::OAuthLoopbackState::new())
        .invoke_handler(tauri::generate_handler![
            iroh_transport::iroh_host,
            iroh_transport::iroh_join,
            iroh_transport::iroh_send,
            iroh_transport::iroh_leave,
            repository_engine::repository_open,
            repository_engine::repository_operation,
            repository_engine::repository_sync,
            repository_engine::repository_release,
            repository_engine::repository_store_media,
            repository_engine::repository_load_media,
            repository_engine::repository_convert_canvas,
            repository_engine::repository_convert_library,
            repository_engine::repository_cancel_conversion,
            repository_engine::repository_auth_response,
            note_text_index::index_note_text,
            note_text_index::list_note_flags,
            note_text_index::remove_note_text_index,
            note_text_index::read_handwriting_text,
            note_text_index::write_handwriting_text,
            pdf_export::export_pdf,
            pdf_export::export_pdf_ios,
            pdf_export::export_file_ios,
            workspace_export::export_obsidian_vault,
            mcp_server::mcp_start,
            mcp_server::mcp_stop,
            mcp_server::mcp_status,
            mcp_server::mcp_respond,
            mcp_server::mcp_read_file,
            transcription::start_audio_transcription,
            transcription::push_audio_transcription_samples,
            transcription::finish_audio_transcription,
            transcription::cancel_audio_transcription,
            transcription_models::list_transcription_models,
            transcription_models::download_transcription_model,
            transcription_models::cancel_transcription_model_download,
            transcription_models::delete_transcription_model,
            code_runner::run_code,
            code_runner::cancel_run,
            code_runner::poll_output,
            code_runner::release_run,
            clipboard::read_clipboard_image_png,
            oauth_loopback::oauth_loopback_start,
            oauth_loopback::oauth_loopback_wait,
            oauth_loopback::oauth_loopback_cancel,
            onenote_import::scan_onenote,
            onenote_import::discard_onenote_scan,
            import_files::import_file_name,
            crash_reports::configure_crash_reporting,
            crash_reports::acknowledge_crash_report,
        ]);

    #[cfg(any(target_os = "macos", target_os = "ios"))]
    {
        builder = builder.on_web_content_process_terminate(|webview| {
            crash_reports::webview_terminated(
                webview.app_handle(),
                webview.label(),
                "cause unavailable",
            );
            #[cfg(target_os = "macos")]
            quit_gate::web_content_terminated(webview.app_handle(), webview.label());
            // Setting this handler turns off Tauri's own reload, and the window stays blank without one.
            if let Err(error) = webview.reload() {
                eprintln!("could not reload the terminated WebView: {error}");
            }
        });
    }

    #[cfg(not(target_os = "ios"))]
    {
        builder = builder.plugin(tauri_plugin_deep_link::init());
    }

    #[cfg(target_os = "ios")]
    {
        builder = builder.plugin(tauri_plugin_apple_compliance::init());
    }

    #[cfg(target_os = "android")]
    {
        builder = builder.plugin(tauri_plugin_play_billing::init());
    }

    #[cfg(mobile)]
    {
        builder = builder.plugin(tauri_plugin_scoped_storage::init());
    }

    #[cfg(debug_assertions)]
    {
        builder = builder.plugin(tauri_plugin_mcp_bridge::init());
    }

    #[cfg(target_os = "macos")]
    {
        builder = builder.on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                quit_gate::window_destroyed(window.app_handle());
            }
        });
    }

    builder
        .on_page_load(|webview, payload| {
            if payload.event() == tauri::webview::PageLoadEvent::Started {
                repository_engine::page_started(webview.app_handle(), webview.label());
            }
        })
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                repository_engine::app_exiting(app);
            }
        });
}
