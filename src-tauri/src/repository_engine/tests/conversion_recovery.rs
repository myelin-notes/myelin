use super::canvas_v1::{
    convert, github, labels, legacy_note, legacy_picture, pushes, run, send, sync, v1,
};
use super::*;
use std::sync::{OnceLock, Weak};
use yrs::updates::decoder::Decode;

const JOURNAL_BLOCKER: &str = "data/..native-journal.json.native.tmp";

fn legacy_library(ids: &[&str]) -> (Value, HashMap<String, Vec<u8>>) {
    let mut manifest = manifest_with(ids[0], "mcanvas");
    for id in ids {
        manifest["nodes"][id] = node(id, "mcanvas");
    }
    let files = ids.iter().map(|id| (id.to_string(), legacy_note()));
    (manifest, files.collect())
}

/// The legacy note `stored` with its text box saying `words`.
fn reworded(stored: &[u8], words: &str) -> Vec<u8> {
    let doc = yrs::Doc::new();
    let mut txn = doc.transact_mut();
    txn.apply_update(yrs::Update::decode_v1(stored).unwrap())
        .unwrap();
    let elements = txn.get_array("elements").unwrap();
    let Some(Out::YMap(text)) = elements.get(&txn, 0) else {
        panic!("no text box")
    };
    text.insert(&mut txn, "text", words);
    txn.encode_state_as_update_v1(&yrs::StateVector::default())
}

async fn reword(engine: &RepositoryEngine, directory: &TestDirectory, id: &str, words: &str) {
    let stored = stored_file(directory, &format!("{id}.myelin"));
    send(engine, id, reworded(&stored, words)).await.unwrap();
}

fn text(bytes: &[u8]) -> String {
    myelin_core::extract::search_text(&v1(bytes))
}

fn problems(engine: &RepositoryEngine) -> Vec<(String, String)> {
    let store = engine.store.lock().unwrap();
    conversion::unconverted_notes(&store).into_iter().collect()
}

fn problem(id: &str, reason: &str) -> Vec<(String, String)> {
    vec![(id.into(), reason.into())]
}

#[tokio::test]
async fn one_damaged_old_file_does_not_stop_the_other_notes() {
    for damage in [
        "file",
        "file, converted elsewhere",
        "file with a pending edit, converted elsewhere",
        "file with an earlier backup",
        "pending update",
    ] {
        let (manifest, files) = legacy_library(&["good", "hurt"]);
        let (state, server) = github(manifest, files).await;
        let (first, second) = (TestDirectory::new(), TestDirectory::new());
        let (one, mut two) = (first.engine(true), second.engine(true));
        sync(&one, &server).await;
        sync(&two, &server).await;
        if damage.contains("pending edit") {
            reword(&two, &second, "hurt", "unsent words").await;
            // Reopening folds the edit into the file, which is then damaged.
            drop(two);
            two = second.engine(true);
        }
        if damage.contains("elsewhere") {
            convert(&one, &server).await;
        }
        let hurt = second.0.join("data/files/hurt.myelin");
        let backup = second.0.join("data/.before-version-1/hurt.myelin");
        if damage == "file with an earlier backup" {
            fs::create_dir_all(backup.parent().unwrap()).unwrap();
            fs::write(&backup, legacy_note()).unwrap();
        }
        if damage == "pending update" {
            reword(&two, &second, "hurt", "unsent words").await;
            let updates = second.0.join("data/.native-updates/hurt");
            let update = fs::read_dir(updates).unwrap().next().unwrap().unwrap();
            fs::write(update.path(), b"cut off").unwrap();
        } else {
            let stored = fs::read(&hurt).unwrap();
            // A new file, because the cached remote copy is a hard link to the old one.
            fs::remove_file(&hurt).unwrap();
            fs::write(&hurt, &stored[..stored.len() / 2]).unwrap();
        }
        let damaged = fs::read(&hurt).unwrap();

        let result = two
            .cycle_converting(github_source(), &server.endpoints, Some(run()))
            .await;

        assert!(result.is_ok(), "{damage}: {:?}", result.err());
        v1(&stored_file(&second, "good.myelin"));
        v1(&state.lock().unwrap().files["hurt"]);
        assert_eq!(fs::read(&hurt).unwrap(), damaged, "{damage}");
        let status = two.status().await;
        assert!(status.skipped_notes.contains_key("hurt"), "{damage}");
        // Another run would not get further, so it is named and not offered again.
        assert_eq!(status.legacy_notes, 0, "{damage}");
        assert_eq!(problems(&two), problem("hurt", "damaged"), "{damage}");
        sync(&two, &server).await;
        assert_eq!(fs::read(&hurt).unwrap(), damaged, "{damage}");
        assert_eq!(two.status().await.legacy_notes, 0, "{damage}");
        assert_eq!(problems(&two), problem("hurt", "damaged"), "{damage}");
    }
}

#[derive(Clone)]
enum Remote {
    GitHub(Arc<Mutex<GitHubFixture>>),
    Drive(Arc<Mutex<DriveFixture>>),
}

impl Remote {
    fn source(&self) -> RepositorySource {
        match self {
            Self::GitHub(_) => github_source(),
            Self::Drive(_) => drive_source(),
        }
    }

    fn handle(&self, request: &Request) -> (u16, Vec<u8>) {
        match self {
            // Asked only about a commit that never became the head.
            Self::GitHub(_) if request.path.contains("/compare/") => (404, Vec::new()),
            Self::GitHub(state) => state.lock().unwrap().handle(request),
            Self::Drive(state) => state.lock().unwrap().handle(request),
        }
    }

    /// The manifest, and every stored file by node ID.
    fn read(&self) -> (Value, HashMap<String, Vec<u8>>) {
        match self {
            Self::GitHub(state) => {
                let state = state.lock().unwrap();
                (state.manifest.clone(), state.files.clone())
            }
            Self::Drive(state) => {
                let state = state.lock().unwrap();
                let stored = (state.files.iter())
                    .filter(|file| file.parent != "folder-1" && !file.name.ends_with(".meta.json"));
                let files: Vec<_> = stored
                    .filter_map(|file| {
                        let id = file.name.rsplit_once('.')?.0;
                        Some((id.to_owned(), file.bytes.clone()))
                    })
                    .collect();
                let count = files.len();
                let files: HashMap<_, _> = files.into_iter().collect();
                assert_eq!(files.len(), count, "two Drive files of one name");
                (state.manifest(), files)
            }
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Cut {
    /// The first request with this method and path prefix fails.
    Request(&'static str, &'static str),
    /// Every request arrives, and then this device cannot record what it published.
    BeforeLocalPublish,
}

fn drive_library(manifest: &Value, files: &HashMap<String, Vec<u8>>) -> DriveFixture {
    let mut remote = DriveFixture::new();
    remote.set_manifest(manifest);
    remote.files.retain(|file| file.id != "canvas-entry");
    for (id, bytes) in files {
        remote.files.push(DriveFile {
            id: format!("{id}-entry"),
            parent: "files-folder".into(),
            name: format!("{id}.myelin"),
            revision: format!("{id}-r1"),
            app_properties: HashMap::new(),
            bytes: bytes.clone(),
        });
    }
    remote
}

fn picture() -> Vec<u8> {
    let mut out = std::io::Cursor::new(Vec::new());
    image::RgbImage::from_pixel(8, 8, image::Rgb([200, 30, 90]))
        .write_to(&mut out, image::ImageFormat::Png)
        .unwrap();
    out.into_inner()
}

/// Converts a library with a picture, a stored version, an unsent edit and an unsent deletion,
/// is cut off, and converts again after a restart. False when `cut` was never reached.
async fn interrupted_conversion(drive: bool, cut: Cut) -> bool {
    let (mut manifest, mut files) = legacy_library(&["words", "picture", "gone"]);
    files.insert("picture".into(), legacy_picture(&picture()));
    manifest["nodes"]["gone"] = node("gone", "mcanvas");
    let remote = if drive {
        Remote::Drive(Arc::new(Mutex::new(drive_library(&manifest, &files))))
    } else {
        Remote::GitHub(Arc::new(Mutex::new(GitHubFixture::new(manifest, files))))
    };
    let directory = TestDirectory::new();
    let armed = Arc::new(Mutex::new(None));
    let (fixture, plan) = (remote.clone(), armed.clone());
    let blocker = directory.0.join(JOURNAL_BLOCKER);
    let server = TestServer::new(move |request| {
        let mut plan = plan.lock().unwrap();
        match *plan {
            Some(Cut::Request(method, path))
                if request.method == method && request.path.starts_with(path) =>
            {
                *plan = None;
                return (400, b"cut off".to_vec());
            }
            Some(Cut::BeforeLocalPublish) if request.method != "GET" => {
                fs::create_dir_all(&blocker).unwrap()
            }
            _ => {}
        }
        drop(plan);
        fixture.handle(request)
    })
    .await;
    let engine = directory.engine(true);
    let cycle = |engine: Arc<RepositoryEngine>, run| {
        let (source, endpoints) = (remote.source(), server.endpoints.clone());
        async move { engine.cycle_converting(source, &endpoints, run).await }
    };
    cycle(engine.clone(), None).await.unwrap();
    let version = capture_version(&engine, "words", true).await;
    let version = version["id"].as_str().unwrap().to_owned();
    cycle(engine.clone(), None).await.unwrap();
    reword(&engine, &directory, "words", "late words").await;
    let (saved, _) = engine.operate(RepositoryOperation::Manifest).await.unwrap();
    let mut manifest = saved["manifest"].clone();
    manifest["nodes"].as_object_mut().unwrap().remove("gone");
    save_manifest(&engine, manifest).await;

    *armed.lock().unwrap() = Some(cut);
    let interrupted = cycle(engine.clone(), Some(run())).await.is_err();
    *armed.lock().unwrap() = None;
    let _ = fs::remove_dir(directory.0.join(JOURNAL_BLOCKER));
    drop(engine);
    let engine = directory.engine(true);
    cycle(engine.clone(), Some(run())).await.unwrap();
    cycle(engine.clone(), None).await.unwrap();

    let context = format!("drive: {drive}, {cut:?}");
    let (manifest, files) = remote.read();
    let ids: Vec<&String> = manifest["nodes"].as_object().unwrap().keys().collect();
    // The two notes, the picture, the version and its folder.
    assert_eq!(ids.len(), 5, "{context}: {ids:?}");
    assert!(!files.contains_key("gone"), "{context}");
    assert!(text(&files["words"]).contains("late words"), "{context}");
    assert!(text(&files[&version]).contains("old words"), "{context}");
    assert_eq!(
        files[&super::media::hash(&picture())],
        picture(),
        "{context}"
    );
    for id in ["words", "picture", version.as_str()] {
        assert_eq!(
            manifest["nodes"][id]["fileType"], "myelin",
            "{context} {id}"
        );
        let stored = stored_file(&directory, &format!("{id}.myelin"));
        assert_eq!(stored, files[id], "{context} {id}");
    }
    let system = &manifest["nodes"][&version]["system"];
    assert_eq!(system["sourceRevision"], store::revision(&files[&version]));
    let original = directory.0.join("data/.before-version-1/words.myelin");
    let original = document::decode(&fs::read(original).unwrap()).unwrap();
    let txn = original.transact();
    let elements = txn.get_array("elements").unwrap();
    let Some(Out::YMap(first)) = elements.get(&txn, 0) else {
        panic!("no text box")
    };
    let kept = first.get(&txn, "text").unwrap().to_string(&txn);
    assert_eq!(kept, "late words", "{context}");
    assert!(engine.store.lock().unwrap().outbox.is_empty(), "{context}");
    assert_eq!(problems(&engine), [], "{context}");
    interrupted
}

#[tokio::test]
async fn a_conversion_cut_off_between_upload_and_local_publish_finishes_without_copies() {
    for drive in [false, true] {
        assert!(interrupted_conversion(drive, Cut::BeforeLocalPublish).await);
    }
}

#[tokio::test]
async fn a_conversion_cut_off_at_a_request_finishes_without_copies() {
    // GitHub changes nothing until its last request. Drive has changed more with each one.
    for (drive, method, path) in [
        (false, "POST", "/github/"),
        (true, "POST", "/drive/files?"),
        (true, "POST", "/upload/files?"),
        (true, "PATCH", "/upload/files/words-entry"),
        (true, "PATCH", "/upload/files/settings-entry"),
        (true, "DELETE", "/drive/files/gone-entry"),
    ] {
        let cut = Cut::Request(method, path);
        assert!(interrupted_conversion(drive, cut).await, "{method} {path}");
    }
}

/// Two synced devices with one legacy note, the second holding an unsent edit to it.
async fn edited_elsewhere() -> (
    Arc<Mutex<GitHubFixture>>,
    TestServer,
    [TestDirectory; 2],
    [Arc<RepositoryEngine>; 2],
) {
    let (manifest, files) = legacy_library(&["canvas"]);
    let (state, server) = github(manifest, files).await;
    let directories = [TestDirectory::new(), TestDirectory::new()];
    let engines = directories
        .each_ref()
        .map(|directory| directory.engine(true));
    for engine in &engines {
        sync(engine, &server).await;
    }
    reword(&engines[1], &directories[1], "canvas", "late words").await;
    (state, server, directories, engines)
}

fn recovered(state: &Arc<Mutex<GitHubFixture>>) -> Vec<(String, Vec<u8>)> {
    let remote = state.lock().unwrap();
    let copies = remote.files.iter();
    copies
        .filter(|(id, _)| id.starts_with("conflict-"))
        .map(|(id, bytes)| (id.clone(), bytes.clone()))
        .collect()
}

#[tokio::test]
async fn an_edit_that_never_reached_the_conversion_is_still_recovered() {
    let (state, server, directories, [one, two]) = edited_elsewhere().await;
    // This device converts, its edit included, and fails to publish. The other one wins.
    state.lock().unwrap().fail_blob = true;
    let failed = two
        .cycle_converting(github_source(), &server.endpoints, Some(run()))
        .await;
    assert!(failed.is_err());
    convert(&one, &server).await;

    convert(&two, &server).await;

    let copies = recovered(&state);
    assert_eq!(copies.len(), 1);
    assert!(text(&copies[0].1).contains("late words"));
    assert!(!text(&stored_file(&directories[1], "canvas.myelin")).contains("late words"));
    assert!(!pushes(&two, "canvas"));
}

#[tokio::test]
async fn a_retry_does_not_rewrite_a_recovered_note_edited_meanwhile() {
    let (state, server, directories, [one, two]) = edited_elsewhere().await;
    convert(&one, &server).await;
    let blocker = directories[1].0.join(JOURNAL_BLOCKER);
    fs::create_dir(&blocker).unwrap();
    let failed = two
        .cycle_converting(github_source(), &server.endpoints, Some(run()))
        .await;
    assert!(failed.is_err());
    fs::remove_dir(&blocker).unwrap();
    sync(&one, &server).await;
    let (id, _) = recovered(&state).remove(0);
    super::canvas_v1::edit(&one, &id, |doc| super::canvas_v1::flag(doc, "kept")).await;
    sync(&one, &server).await;
    drop(two);
    let two = directories[1].engine(true);

    convert(&two, &server).await;

    let copies = recovered(&state);
    assert_eq!(copies.len(), 1);
    assert_eq!(labels(&copies[0].1), ["kept"]);
    assert!(text(&copies[0].1).contains("late words"));
}

/// Old canvases hold a picture themselves, or name it where an earlier version moved it out.
#[tokio::test]
async fn old_canvases_keep_their_pictures_through_sync_cleanup_and_conversion() {
    let hash = super::media::hash(&picture());
    let reference = [b"\0myelin-media:".as_slice(), hash.as_bytes()].concat();
    for drive in [false, true] {
        let (manifest, files) = legacy_library(&["words"]);
        let remote = if drive {
            Remote::Drive(Arc::new(Mutex::new(drive_library(&manifest, &files))))
        } else {
            Remote::GitHub(Arc::new(Mutex::new(GitHubFixture::new(manifest, files))))
        };
        let fixture = remote.clone();
        let server = TestServer::new(move |request| fixture.handle(request)).await;
        let directories = [TestDirectory::new(), TestDirectory::new()];
        let [first, second] = [directories[0].engine(true), directories[1].engine(true)];
        let cycle = |engine: &Arc<RepositoryEngine>, run| {
            let (engine, source) = (engine.clone(), remote.source());
            let endpoints = server.endpoints.clone();
            async move {
                engine
                    .cycle_converting(source, &endpoints, run)
                    .await
                    .unwrap()
            }
        };
        cycle(&first, None).await;
        first.store.lock().unwrap().put_media(&picture()).unwrap();
        let (held, named) = (legacy_picture(&picture()), legacy_picture(&reference));
        seed(&first, "held", "mcanvas", held).await;
        seed(&first, "named", "mcanvas", named).await;
        cycle(&first, None).await;
        cycle(&second, None).await;

        let start = 1_000 * DAY_MS;
        clean_media(&second, start).await.unwrap();
        // Only the note that names the picture protects its file.
        assert_eq!(clean_media(&second, start + 40 * DAY_MS).await, Ok(0));

        cycle(&second, Some(run())).await;
        cycle(&first, None).await;
        for (directory, engine) in directories.iter().zip([&first, &second]) {
            assert_eq!(problems(engine), [], "drive: {drive}");
            assert_eq!(stored_file(directory, &format!("{hash}.media")), picture());
            for id in ["held", "named"] {
                let stored = stored_file(directory, &format!("{id}.myelin"));
                v1(&stored);
                let references = document::media_references(&stored).unwrap();
                assert_eq!(references, [hash.clone()], "drive: {drive}, {id}");
            }
        }
        assert_eq!(remote.read().1[&hash], picture(), "drive: {drive}");
    }
}

#[tokio::test]
async fn a_conversion_that_leaves_media_missing_or_damaged_says_so() {
    let hash = super::media::hash(&picture());
    let reference = [b"\0myelin-media:".as_slice(), hash.as_bytes()].concat();
    for case in ["local", "local, damaged", "synced", "synced, cut off"] {
        let mut manifest = manifest_with("note", "mcanvas");
        manifest["nodes"]["note"] = node("note", "mcanvas");
        let stored = legacy_picture(&reference);
        let directory = TestDirectory::new();
        let synced = case.starts_with("synced");
        let files = HashMap::from([("note".to_owned(), stored.clone())]);
        let (_state, server) = github(manifest, files).await;
        let mut engine = directory.engine(synced);
        if synced {
            sync(&engine, &server).await;
        } else {
            seed(&engine, "note", "mcanvas", stored).await;
        }
        if case == "local, damaged" {
            let media = directory.0.join(format!("data/files/{hash}.media"));
            fs::write(media, b"not the picture").unwrap();
        }
        if case == "synced, cut off" {
            // Published, so the retry finds nothing left to convert.
            let blocker = directory.0.join(JOURNAL_BLOCKER);
            fs::create_dir(&blocker).unwrap();
            let failed = engine
                .cycle_converting(github_source(), &server.endpoints, Some(run()))
                .await;
            assert!(failed.is_err());
            fs::remove_dir(&blocker).unwrap();
            drop(engine);
            engine = directory.engine(true);
        }

        if synced {
            convert(&engine, &server).await;
        } else {
            engine.convert_local(run()).await.unwrap();
        }

        v1(&stored_file(&directory, "note.myelin"));
        assert_eq!(
            problems(&engine),
            problem("note", "missing-media"),
            "{case}"
        );
        drop(engine);
        let engine = directory.engine(synced);
        assert_eq!(
            problems(&engine),
            problem("note", "missing-media"),
            "{case}"
        );

        if synced {
            let other = TestDirectory::new();
            let sender = other.engine(true);
            sync(&sender, &server).await;
            sender.store.lock().unwrap().put_media(&picture()).unwrap();
            sync(&sender, &server).await;
            sync(&engine, &server).await;
        } else {
            engine.store.lock().unwrap().put_media(&picture()).unwrap();
        }
        assert_eq!(problems(&engine), [], "{case}");
        drop(engine);
        assert_eq!(problems(&directory.engine(synced)), [], "{case}");
    }
}

#[tokio::test]
async fn a_stored_version_that_cannot_be_converted_is_named_with_its_note() {
    for synced in [false, true] {
        let (manifest, files) = legacy_library(&["note"]);
        let (state, server) = github(manifest, files).await;
        let directory = TestDirectory::new();
        let engine = directory.engine(synced);
        if synced {
            sync(&engine, &server).await;
        } else {
            seed(&engine, "note", "mcanvas", legacy_note()).await;
        }
        let version = capture_version(&engine, "note", true).await;
        let version = version["id"].as_str().unwrap().to_owned();
        if synced {
            sync(&engine, &server).await;
            {
                let mut remote = state.lock().unwrap();
                remote
                    .files
                    .insert(version.clone(), b"not a canvas".to_vec());
                remote.head = "d".repeat(40);
            }
            convert(&engine, &server).await;
        } else {
            let path = directory.0.join(format!("data/files/{version}.myelin"));
            fs::write(path, b"not a canvas").unwrap();
            engine.convert_local(run()).await.unwrap();
        }

        v1(&stored_file(&directory, "note.myelin"));
        assert_eq!(problems(&engine), problem("note", "version"), "{synced}");
        assert_eq!(engine.status().await.legacy_notes, 0);
    }
}

#[tokio::test]
async fn writing_media_again_replaces_a_damaged_file() {
    for listed in [true, false] {
        let directory = TestDirectory::new();
        let engine = directory.engine(false);
        let mut store = engine.store.lock().unwrap();
        let bytes = picture();
        let hash = super::media::hash(&bytes);
        if listed {
            store.put_media(&bytes).unwrap();
        }
        let path = directory.0.join(format!("data/files/{hash}.media"));
        fs::write(&path, &bytes[..10]).unwrap();

        store.put_media(&bytes).unwrap();

        assert_eq!(fs::read(&path).unwrap(), bytes, "listed: {listed}");
    }
}

/// Two notes and a version of the second, all legacy, on a device that does not sync.
async fn local_library(directory: &TestDirectory) -> (Vec<u8>, String) {
    let engine = directory.engine(false);
    seed(&engine, "a", "mcanvas", legacy_picture(&picture())).await;
    seed(&engine, "b", "mcanvas", legacy_note()).await;
    let version = capture_version(&engine, "b", true).await;
    reword(&engine, directory, "b", "late words").await;
    (
        stored_file(directory, "a.myelin"),
        version["id"].as_str().unwrap().to_owned(),
    )
}

#[tokio::test]
async fn a_local_conversion_cut_off_at_any_file_finishes_on_the_next_run() {
    // Where the commit of one file fails: its backup, its staged bytes, or its record, which
    // leaves a journal half applied.
    let blockers = [
        |name: &str| format!("data/.before-version-1/.{name}.myelin.native.tmp"),
        |name: &str| format!("data/files/.{name}.myelin.journal.tmp"),
        |name: &str| format!("data/files/.{name}.meta.json.native.tmp"),
    ];
    for (boundary, blocker) in blockers.iter().enumerate() {
        for file in 0..3 {
            let directory = TestDirectory::new();
            let (picture_note, version) = local_library(&directory).await;
            let engine = directory.engine(false);
            let name = ["a", "b", &version][file];
            let blocker = directory.0.join(blocker(name));
            fs::create_dir_all(&blocker).unwrap();
            let context = format!("boundary {boundary}, {name}");
            assert!(engine.convert_local(run()).await.is_err(), "{context}");
            drop(engine);
            fs::remove_dir(&blocker).unwrap();
            let engine = directory.engine(false);

            engine.convert_local(run()).await.unwrap();

            drop(engine);
            let engine = directory.engine(false);
            assert_eq!(engine.status().await.legacy_notes, 0, "{context}");
            assert_eq!(problems(&engine), [], "{context}");
            assert!(text(&stored_file(&directory, "b.myelin")).contains("late words"));
            let stored = stored_file(&directory, &format!("{version}.myelin"));
            assert!(text(&stored).contains("old words"), "{context}");
            let hash = super::media::hash(&picture());
            assert_eq!(stored_file(&directory, &format!("{hash}.media")), picture());
            let original = directory.0.join("data/.before-version-1/a.myelin");
            assert_eq!(fs::read(original).unwrap(), picture_note, "{context}");
            let store = engine.store.lock().unwrap();
            let system = store.manifest.nodes[&version].system.clone().unwrap();
            assert_eq!(system["sourceRevision"], store::revision(&stored));
            let nodes = store.manifest.nodes.values();
            // The two notes, the version and its folder.
            assert_eq!(nodes.filter(|node| !node.is_media()).count(), 4);
            assert!(!directory.0.join("data/.native-updates/b").exists());
        }
    }
}

/// A run that dies at its first note, as when the app runs out of memory. With `quit` the app quits
/// there first.
fn dying_run(quit: bool) -> Arc<conversion::Conversion> {
    let own = Arc::new(OnceLock::<Weak<conversion::Conversion>>::new());
    let this = own.clone();
    let run = Arc::new(conversion::Conversion::new(move || {
        if quit {
            this.get().unwrap().upgrade().unwrap().abandon();
        }
        panic!("the app died");
    }));
    let _ = own.set(Arc::downgrade(&run));
    run
}

/// Converts in a task of its own, which a panic ends as the end of the app would.
async fn attempt(
    engine: &Arc<RepositoryEngine>,
    server: &TestServer,
    run: Arc<conversion::Conversion>,
) -> bool {
    let (engine, endpoints) = (engine.clone(), server.endpoints.clone());
    let task = tokio::spawn(async move {
        if engine.store.lock().unwrap().remote {
            let source = github_source();
            let done = engine.cycle_converting(source, &endpoints, Some(run));
            done.await.is_ok()
        } else {
            engine.convert_local(run).await.is_ok()
        }
    });
    task.await.unwrap_or(false)
}

async fn two_notes(
    synced: bool,
) -> (
    Arc<Mutex<GitHubFixture>>,
    TestServer,
    TestDirectory,
    Arc<RepositoryEngine>,
) {
    let (manifest, files) = legacy_library(&["a", "b"]);
    let (state, server) = github(manifest, files).await;
    let directory = TestDirectory::new();
    let engine = directory.engine(synced);
    if synced {
        sync(&engine, &server).await;
    } else {
        for id in ["a", "b"] {
            seed(&engine, id, "mcanvas", legacy_note()).await;
        }
    }
    (state, server, directory, engine)
}

#[tokio::test]
async fn a_note_the_app_died_converting_is_left_alone_until_a_retry() {
    for synced in [false, true] {
        let (state, server, directory, engine) = two_notes(synced).await;
        let published = state.lock().unwrap().files.clone();
        assert!(!attempt(&engine, &server, dying_run(false)).await);
        drop(engine);
        let engine = directory.engine(synced);

        let found = problems(&engine);
        assert_eq!(found.len(), 1, "{synced}");
        let (died, reason) = &found[0];
        assert_eq!(reason, "crashed");
        assert_eq!(engine.status().await.legacy_notes, 1);
        let other = if died == "a" { "b" } else { "a" };
        let file = format!("{died}.myelin");
        let original = stored_file(&directory, &file);

        assert!(attempt(&engine, &server, run()).await);

        v1(&stored_file(&directory, &format!("{other}.myelin")));
        assert_eq!(stored_file(&directory, &file), original, "{synced}");
        assert_eq!(problems(&engine), problem(died, "crashed"), "{synced}");
        if synced {
            assert_eq!(state.lock().unwrap().files[died], published[died]);
        }

        engine.retry_crashed().await.unwrap();
        assert!(attempt(&engine, &server, run()).await);

        v1(&stored_file(&directory, &file));
        assert_eq!(problems(&engine), [], "{synced}");
    }
}

#[tokio::test]
async fn a_cancel_or_a_quit_in_the_middle_of_a_note_blames_none() {
    for (synced, quit) in [(false, false), (false, true), (true, false), (true, true)] {
        let (_state, server, directory, engine) = two_notes(synced).await;
        let run = if quit {
            dying_run(true)
        } else {
            let own = Arc::new(OnceLock::<Weak<conversion::Conversion>>::new());
            let this = own.clone();
            let run = Arc::new(conversion::Conversion::new(move || {
                this.get().unwrap().upgrade().unwrap().cancel();
            }));
            let _ = own.set(Arc::downgrade(&run));
            run
        };
        attempt(&engine, &server, run).await;
        drop(engine);
        let engine = directory.engine(synced);

        assert_eq!(problems(&engine), [], "synced: {synced}, quit: {quit}");
        assert!(attempt(&engine, &server, self::run()).await);
        assert_eq!(engine.status().await.legacy_notes, 0);
    }
}

#[tokio::test]
async fn a_refused_note_converts_once_its_file_is_put_right() {
    for synced in [false, true] {
        let (manifest, files) = legacy_library(&["note"]);
        let (state, server) = github(manifest, files).await;
        let directory = TestDirectory::new();
        let engine = directory.engine(synced);
        if synced {
            sync(&engine, &server).await;
        } else {
            seed(&engine, "note", "mcanvas", legacy_note()).await;
        }
        // Damaged where the conversion reads it: the remote of a library that syncs.
        let path = directory.0.join("data/files/note.myelin");
        let replace = |bytes: &[u8], head: &str| {
            if synced {
                let mut remote = state.lock().unwrap();
                remote.files.insert("note".into(), bytes.to_vec());
                remote.head = head.repeat(40);
            } else {
                fs::write(&path, bytes).unwrap();
            }
        };
        replace(b"not a canvas", "d");
        assert!(attempt(&engine, &server, run()).await);
        assert_eq!(problems(&engine), problem("note", "damaged"), "{synced}");

        replace(&legacy_note(), "f");
        assert!(attempt(&engine, &server, run()).await);

        v1(&stored_file(&directory, "note.myelin"));
        assert_eq!(problems(&engine), [], "{synced}");
    }
}

#[tokio::test]
async fn a_damaged_old_note_deleted_elsewhere_is_deleted_here_too() {
    for (pending_update, converting) in [(false, false), (false, true), (true, false), (true, true)]
    {
        let case = format!("pending update: {pending_update}, converting: {converting}");
        let (manifest, files) = legacy_library(&["good", "hurt"]);
        let (_state, server) = github(manifest, files).await;
        let (first, second) = (TestDirectory::new(), TestDirectory::new());
        let (one, mut two) = (first.engine(true), second.engine(true));
        sync(&one, &server).await;
        sync(&two, &server).await;
        reword(&two, &second, "hurt", "unsent words").await;
        let updates = second.0.join("data/.native-updates/hurt");
        let hurt = if pending_update {
            let update = fs::read_dir(&updates).unwrap().next().unwrap();
            update.unwrap().path()
        } else {
            // Reopening folds the edit into the file.
            drop(two);
            two = second.engine(true);
            second.0.join("data/files/hurt.myelin")
        };
        let intact = fs::read(&hurt).unwrap();
        // A new file, because the cached remote copy is a hard link to the old one.
        fs::remove_file(&hurt).unwrap();
        fs::write(&hurt, &intact[..intact.len() / 2]).unwrap();
        drop(two);
        let two = second.engine(true);
        delete_node(&one, "hurt").await;
        sync(&one, &server).await;

        let conversion = converting.then(run);
        let result = two
            .cycle_converting(github_source(), &server.endpoints, conversion)
            .await;
        assert!(result.is_ok(), "{case}: {:?}", result.err());
        assert!(two.status().await.skipped_notes.is_empty(), "{case}");
        assert!(two.store.lock().unwrap().outbox.is_empty(), "{case}");
        let file = second.0.join("data/files/hurt.myelin");
        assert!(!file.exists() && !updates.exists(), "{case}");
        if converting {
            v1(&stored_file(&second, "good.myelin"));
        }
    }
}
