use std::{
    collections::BTreeSet,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex, OnceLock,
    },
};

use objc2::{
    class, msg_send,
    runtime::{AnyClass, AnyObject, Bool, Imp, Sel},
    sel,
};
use tauri::{AppHandle, Listener, Manager};

// NSApplicationTerminateReply
const TERMINATE_NOW: usize = 1;
const TERMINATE_LATER: usize = 2;

static APP: OnceLock<AppHandle> = OnceLock::new();
static PENDING: AtomicBool = AtomicBool::new(false);
/// Windows whose web content process died and has no gate since. Tauri still holds the old gate's
/// listener, so closing them would wait for an answer that never comes.
static DEAD: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());

/// Command-Q, the Dock's Quit and logout send `terminate:`, which tao lets through without closing
/// any window, so no window would save.
pub fn install(app: &AppHandle) {
    let _ = APP.set(app.clone());
    let should_terminate: unsafe extern "C-unwind" fn(_, _, _) -> usize = should_terminate;
    unsafe {
        let ns_app: *mut AnyObject = msg_send![class!(NSApplication), sharedApplication];
        let delegate: *mut AnyObject = msg_send![ns_app, delegate];
        let class = (*delegate).class() as *const AnyClass as *mut AnyClass;
        objc2::ffi::class_addMethod(
            class,
            sel!(applicationShouldTerminate:),
            std::mem::transmute::<_, Imp>(should_terminate),
            c"Q@:@".as_ptr(),
        );
    }

    let handle = app.clone();
    app.listen_any("shutdown-gate-ready", move |event| {
        let Ok(label) = serde_json::from_str::<String>(event.payload()) else {
            return;
        };
        DEAD.lock().unwrap().remove(&label);
        // A reload took the gate that was asked to close, and no second `terminate:` gets here.
        if PENDING.load(Ordering::SeqCst) {
            if let Some(window) = handle.get_webview_window(&label) {
                let _ = window.close();
            }
        }
    });
    let handle = app.clone();
    app.listen_any("shutdown-failed", move |_| {
        if PENDING.swap(false, Ordering::SeqCst) {
            // Listeners run on the emitter's thread, which for a page is a worker.
            let _ = handle.run_on_main_thread(|| reply(false));
        }
    });
}

unsafe extern "C-unwind" fn should_terminate(
    _delegate: *mut AnyObject,
    _: Sel,
    _sender: *mut AnyObject,
) -> usize {
    let Some(app) = APP.get() else {
        return TERMINATE_NOW;
    };
    let windows = app.webview_windows();
    if windows.is_empty() {
        return TERMINATE_NOW;
    }
    PENDING.store(true, Ordering::SeqCst);
    let dead = DEAD.lock().unwrap().clone();
    for (label, window) in windows {
        let result = if dead.contains(&label) {
            window.destroy()
        } else {
            window.close()
        };
        if let Err(error) = result {
            eprintln!("could not close {label} to quit: {error}");
        }
    }
    TERMINATE_LATER
}

pub fn web_content_terminated(app: &AppHandle, label: &str) {
    DEAD.lock().unwrap().insert(label.to_string());
    if PENDING.load(Ordering::SeqCst) {
        if let Some(window) = app.get_webview_window(label) {
            let _ = window.destroy();
        }
    }
}

pub fn window_destroyed(app: &AppHandle) {
    if app.webview_windows().is_empty() && PENDING.swap(false, Ordering::SeqCst) {
        reply(true);
    }
}

fn reply(terminate: bool) {
    unsafe {
        let ns_app: *mut AnyObject = msg_send![class!(NSApplication), sharedApplication];
        let () = msg_send![ns_app, replyToApplicationShouldTerminate: Bool::new(terminate)];
    }
}
