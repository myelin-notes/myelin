//! The local library's move out of the app data folder, and what the native app is handed.
use super::{canvas_v1::*, *};
use myelin_core::doc::Document;
use std::collections::BTreeMap;

const PICTURE: &[u8] = b"a picture only an unsaved edit shows";
const JOURNALED_PICTURE: &[u8] = b"a picture only the journal knows";

type Files = BTreeMap<String, Vec<u8>>;

fn files(root: &Path) -> Files {
    fn walk(root: &Path, folder: &Path, found: &mut Files) {
        for entry in fs::read_dir(folder).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                walk(root, &path, found);
            } else {
                let name = path.strip_prefix(root).unwrap().to_str().unwrap();
                found.insert(name.into(), fs::read(&path).unwrap());
            }
        }
    }
    let mut found = Files::new();
    walk(root, root, &mut found);
    found
}

fn write(root: &Path, files: &Files) {
    for (name, bytes) in files {
        let path = root.join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, bytes).unwrap();
    }
}

/// What the app and the system keep next to an old local library.
fn unrelated() -> Files {
    [
        ("logs/app.log", "log"),
        ("github-credentials.hold", "vault"),
        ("stronghold-salt.txt", "salt"),
        ("crash-reporting-consent", "yes"),
        ("outbox.txt", "mine"),
        ("files/profileInstalled", "android"),
        ("files/notes.txt", "mine"),
        (
            "repositories/github/me__notes__main/manifest.json",
            "github",
        ),
        ("repositories/google-drive/folder/outbox.json", "drive"),
    ]
    .map(|(name, text)| (name.to_owned(), text.as_bytes().to_vec()))
    .into()
}

async fn put_picture(engine: &RepositoryEngine, id: &str, bytes: &'static [u8]) {
    engine
        .with_store(|store| store.put_media(bytes))
        .await
        .unwrap();
    edit(engine, id, |doc| add_picture(doc, bytes)).await;
}

/// Everything a library can hold, with the last edit of `note` not yet in its file.
async fn fill(engine: &RepositoryEngine) {
    for (id, label) in [("note", "saved"), ("other", "other"), ("gone", "gone")] {
        seed(engine, id, "myelin", note(&[label])).await;
    }
    seed(engine, "sheet", "pdf", b"%PDF-1.7".to_vec()).await;
    let (saved, _) = engine.operate(RepositoryOperation::Manifest).await.unwrap();
    let mut manifest = saved["manifest"].clone();
    manifest["nodes"]["folder"] = json!({"id": "folder", "type": "folder", "name": "Folder", "parentId": null, "tags": [], "createdAt": 5, "modifiedAt": 6, "color": "#ff0000"});
    manifest["nodes"]["note"]["parentId"] = json!("folder");
    manifest["nodes"]["note"]["tags"] = json!(["kept"]);
    manifest["nodes"].as_object_mut().unwrap().remove("gone");
    manifest["tagRegistry"] = json!(["kept"]);
    manifest["colors"]["pen"] = json!(["#123456"]);
    manifest["linksBySource"]["other"] =
        json!([{"targetId": "note", "pageFrameId": null, "title": "Note", "snippet": "Note"}]);
    save_manifest(engine, manifest).await;
    engine
        .operate(RepositoryOperation::DeleteFile {
            node_id: "gone".into(),
            file_type: Some("myelin".into()),
        })
        .await
        .unwrap();
    capture_version(engine, "note", true).await;
    put_picture(engine, "note", PICTURE).await;
    edit(engine, "note", |doc| flag(doc, "unsaved")).await;
}

/// An app data folder as version 0.4.7 leaves it when it is killed.
async fn old_app_data() -> TestDirectory {
    let directory = TestDirectory::new();
    let engine = directory.engine_of(conversion::open_store(directory.0.clone(), false).unwrap());
    fill(&engine).await;
    drop(engine);
    let recovery = [
        (".before-version-1/note.myelin", "the old format"),
        ("manifest.legacy.json", "{\"version\":3}"),
        ("outbox.corrupt.7.json", "["),
        ("metadata.corrupt.7.files_lost.meta.json.json", "{"),
        // Its metadata was damaged and put aside, so only that name says it is a note's.
        ("files/lost.pdf", "%PDF-lost"),
    ];
    let recovery = recovery.map(|(name, text)| (name.to_owned(), text.as_bytes().to_vec()));
    write(&directory.0, &recovery.into());
    write(&directory.0, &unrelated());
    directory
}

fn assert_unrelated_untouched(app_data: &Path) {
    let now = files(app_data);
    for (name, bytes) in unrelated() {
        assert_eq!(now.get(&name), Some(&bytes), "{name}");
    }
}

fn library(old: &Files) -> Files {
    let unrelated = unrelated();
    (old.iter())
        .filter(|(name, _)| !unrelated.contains_key(*name))
        .map(|(name, bytes)| (name.clone(), bytes.clone()))
        .collect()
}

#[test]
fn a_fresh_start_creates_the_local_library_only_in_its_own_folder() {
    let app = TestDirectory::new();
    for _ in 0..2 {
        drop(open_storage(&app.0, "", false).unwrap());
        let created = files(&app.0);
        assert!(created.contains_key("repositories/local/manifest.json"));
        assert!(created.contains_key("repositories/local/repository.json"));
        assert!(app.0.join("repositories/local/files").is_dir());
        assert!(created.keys().all(|name| name.starts_with("repositories/")));
        assert_eq!(fs::read_dir(&app.0).unwrap().count(), 1);
    }
    assert!(open_storage(&app.0, "", true).is_err());
    assert!(open_storage(&app.0, "repositories/local", false).is_err());
}

#[tokio::test]
async fn an_old_local_library_moves_unchanged_and_goes_on_working() {
    let app = old_app_data().await;
    let old = files(&app.0);
    assert!(old.keys().any(|name| name.starts_with(".native-updates/")));

    let root = local::resolve(&app.0).unwrap();
    assert_eq!(files(&root), library(&old));
    assert_unrelated_untouched(&app.0);
    assert_eq!(files(&app.0).len(), old.len() + 1, "only the lock is new");

    let engine = app.engine_of(open_storage(&app.0, "", false).unwrap());
    let opened = files(&root);
    for (name, bytes) in library(&old) {
        let replayed = name.starts_with(".native-") || name == "files/note.myelin";
        assert!(replayed || opened[&name] == bytes, "{name} changed");
    }
    assert_eq!(labels(&read(&engine, "note").await), ["saved", "unsaved"]);
    edit(&engine, "note", |doc| flag(doc, "later")).await;
    drop(engine);

    let engine = app.engine_of(open_storage(&app.0, "", false).unwrap());
    let edited = read(&engine, "note").await;
    assert_eq!(labels(&edited), ["later", "saved", "unsaved"]);
    let picture = media::hash(PICTURE);
    assert_eq!(
        document::media_references(&edited).unwrap(),
        [picture.clone()]
    );
    let store = engine.store.lock().unwrap();
    assert_eq!(store.read_media(&picture).unwrap(), PICTURE);
    assert!(store.manifest.is_deleted("gone"));
    assert_eq!(store.manifest.nodes["note"].tags, ["kept"]);
    assert_eq!(
        store.manifest.nodes["note"].parent_id.as_deref(),
        Some("folder")
    );
    assert_eq!(store.manifest.colors["pen"], json!(["#123456"]));
    let versions = (store.manifest.nodes.values())
        .filter(|node| node.system_kind() == Some("file-version"))
        .count();
    assert_eq!(versions, 1);
    assert_unrelated_untouched(&app.0);
}

#[tokio::test]
async fn a_move_stopped_anywhere_finishes_on_the_next_start() {
    let app = old_app_data().await;
    let old = files(&app.0);
    // What a finished move holds is what a stopped one has to end with.
    let whole = TestDirectory::new();
    write(&whole.0, &old);
    let root = local::resolve(&whole.0).unwrap();
    let mut entries: Vec<String> = (files(&root).keys())
        .map(|name| match name.split_once('/') {
            Some(("files", _)) | None => name.clone(),
            Some((folder, _)) => folder.into(),
        })
        .collect();
    entries.dedup();

    let record = json!({"version": 1, "entries": entries}).to_string();
    for moved in 0..=entries.len() {
        let app = TestDirectory::new();
        write(&app.0, &old);
        let moving = app.0.join("repositories/.local-move");
        fs::create_dir_all(moving.join("library/files")).unwrap();
        fs::write(moving.join("record.json"), &record).unwrap();
        for entry in &entries[..moved] {
            fs::rename(app.0.join(entry), moving.join("library").join(entry)).unwrap();
        }
        let root = local::resolve(&app.0).unwrap();
        assert_eq!(files(&root), library(&old), "stopped after {moved}");
        assert!(!moving.exists());
        assert_unrelated_untouched(&app.0);
    }

    // Before the record, and after the library was in place.
    let app = TestDirectory::new();
    write(&app.0, &old);
    let moving = app.0.join("repositories/.local-move");
    fs::create_dir_all(moving.join("library/files")).unwrap();
    fs::write(moving.join(".record.json.native.tmp"), "{").unwrap();
    let root = local::resolve(&app.0).unwrap();
    assert_eq!(files(&root), library(&old));
    fs::create_dir_all(&moving).unwrap();
    fs::write(moving.join("record.json"), &record).unwrap();
    assert_eq!(local::resolve(&app.0).unwrap(), root);
    assert_eq!(files(&root), library(&old));
    assert!(!moving.exists());
}

#[tokio::test]
async fn an_interrupted_move_never_mixes_in_what_an_older_version_wrote_since() {
    let app = old_app_data().await;
    let moving = app.0.join("repositories/.local-move");
    fs::create_dir_all(moving.join("library/files")).unwrap();
    let record = json!({"version": 1, "entries": ["files/other.myelin", "files/other.meta.json"]});
    fs::write(moving.join("record.json"), record.to_string()).unwrap();
    let error = local::resolve(&app.0).unwrap_err();
    assert!(error.contains("two local libraries"), "{error}");
    assert!(!app.0.join("repositories/local").exists());
    assert!(app.0.join("files/note.myelin").exists());

    for entry in [
        "../escape",
        "files/../../escape",
        "/etc/hosts",
        "logs",
        "stronghold-salt.txt",
    ] {
        let record = json!({"version": 1, "entries": [entry]});
        fs::write(moving.join("record.json"), record.to_string()).unwrap();
        assert!(local::resolve(&app.0).is_err(), "{entry}");
    }
    assert_unrelated_untouched(&app.0);
}

#[tokio::test]
async fn two_real_libraries_are_both_kept_and_an_empty_one_is_no_obstacle() {
    let app = old_app_data().await;
    let other = app.0.join("repositories/local");
    let engine = app.engine_of(conversion::open_store(other.clone(), false).unwrap());
    seed(&engine, "elsewhere", "myelin", note(&["elsewhere"])).await;
    drop(engine);
    let before = files(&app.0);
    for _ in 0..2 {
        let error = open_storage(&app.0, "", false).err().unwrap();
        assert!(error.contains("two local libraries"), "{error}");
        let mut after = files(&app.0);
        after.remove("repositories/.local.lock");
        assert_eq!(after, before);
    }

    // The one in the new folder was opened and never used.
    fs::remove_dir_all(&other).unwrap();
    drop(conversion::open_store(other.clone(), false).unwrap());
    let root = local::resolve(&app.0).unwrap();
    assert!(root.join("files/note.myelin").exists());

    // An older version, run once more, left an empty one behind.
    let moved = files(&root);
    drop(conversion::open_store(app.0.clone(), false).unwrap());
    assert!(app.0.join("manifest.json").exists());
    assert_eq!(local::resolve(&app.0).unwrap(), root);
    assert_eq!(files(&root), moved);
}

#[tokio::test]
async fn a_library_without_its_marker_still_moves() {
    for damage in ["missing", "corrupt"] {
        let app = old_app_data().await;
        match damage {
            "missing" => fs::remove_file(app.0.join("manifest.json")).unwrap(),
            _ => fs::write(app.0.join("manifest.json"), "{").unwrap(),
        }
        let engine = app.engine_of(open_storage(&app.0, "", false).unwrap());
        assert_eq!(labels(&read(&engine, "note").await), ["saved", "unsaved"]);
        assert!(!app.0.join("manifest.json").exists());
    }
}

#[test]
fn a_library_from_before_sidecars_is_left_as_it_is() {
    let app = TestDirectory::new();
    let manifest = json!({"version": 3, "nodes": {"a": node("a", "mcanvas")}}).to_string();
    fs::write(app.0.join("manifest.json"), &manifest).unwrap();
    let error = open_storage(&app.0, "", false).err().unwrap();
    assert!(error.contains("0.3.7"), "{error}");
    assert_eq!(
        fs::read_to_string(app.0.join("manifest.json")).unwrap(),
        manifest
    );
    assert!(!app.0.join("repositories/local").exists());
}

#[tokio::test]
async fn instances_starting_together_share_one_move() {
    let app = old_app_data().await;
    let old = files(&app.0);
    let roots: Vec<_> = std::thread::scope(|scope| {
        let starts: Vec<_> = (0..8)
            .map(|_| scope.spawn(|| local::resolve(&app.0)))
            .collect();
        starts
            .into_iter()
            .map(|start| start.join().unwrap())
            .collect()
    });
    for root in roots {
        assert_eq!(files(&root.unwrap()), library(&old));
    }
}

#[cfg(unix)]
#[tokio::test]
async fn a_move_that_cannot_write_loses_nothing_and_finishes_later() {
    use std::os::unix::fs::PermissionsExt;
    let app = old_app_data().await;
    let old = files(&app.0);
    let repositories = app.0.join("repositories");
    // The lock must already be there, or taking it is what fails.
    fs::write(repositories.join(".local.lock"), "").unwrap();
    fs::set_permissions(&repositories, fs::Permissions::from_mode(0o555)).unwrap();
    assert!(open_storage(&app.0, "", false).is_err());
    fs::set_permissions(&repositories, fs::Permissions::from_mode(0o755)).unwrap();
    let mut after = files(&app.0);
    after.remove("repositories/.local.lock");
    assert_eq!(after, old);

    // Fails with part of the library already moved.
    let content = app.0.join("files");
    fs::set_permissions(&content, fs::Permissions::from_mode(0o555)).unwrap();
    assert!(open_storage(&app.0, "", false).is_err());
    assert!(!app.0.join("manifest.json").exists());
    assert!(!repositories.join("local").exists());
    fs::set_permissions(&content, fs::Permissions::from_mode(0o755)).unwrap();
    assert_eq!(files(&local::resolve(&app.0).unwrap()), library(&old));
}

#[cfg(unix)]
#[tokio::test]
async fn links_are_not_followed_out_of_the_app_data_folder() {
    use std::os::unix::fs::symlink;
    let app = old_app_data().await;
    let old = files(&app.0);
    let outside = TestDirectory::new();
    for link in [
        "repositories/local",
        "repositories/.local-move",
        ".native-updates",
    ] {
        let link = app.0.join(link);
        let kept = link.with_extension("kept");
        if link.exists() {
            fs::rename(&link, &kept).unwrap();
        }
        symlink(&outside.0, &link).unwrap();
        assert!(
            open_storage(&app.0, "", false).is_err(),
            "{}",
            link.display()
        );
        fs::remove_file(&link).unwrap();
        if kept.exists() {
            fs::rename(&kept, &link).unwrap();
        }
    }
    assert_eq!(fs::read_dir(&outside.0).unwrap().count(), 0);
    assert_eq!(files(&local::resolve(&app.0).unwrap()), library(&old));
}

/// Stops a change between its journal and its files, as losing power does.
async fn interrupt(engine: Arc<RepositoryEngine>, root: &Path, id: &str) {
    engine
        .with_store(|store| store.put_media(JOURNALED_PICTURE))
        .await
        .unwrap();
    let mut doc = open(&engine, id).await.unwrap();
    let before = doc.state_vector();
    add_picture(&mut doc, JOURNALED_PICTURE);
    flag(&mut doc, "journaled");
    let update = [Document::FORMAT.as_slice(), &doc.update_since(&before)].concat();
    let obstruction = root.join(format!("files/.{id}.meta.json.native.tmp"));
    fs::create_dir(&obstruction).unwrap();
    assert!(send(&engine, id, update).await.is_err());
    drop(engine);
    fs::remove_dir(&obstruction).unwrap();
    assert!(root.join(".native-journal.json").exists());
}

#[tokio::test]
async fn an_unfinished_change_and_its_picture_survive_the_move_and_media_cleanup() {
    const DAY: u64 = 24 * 60 * 60 * 1000;
    let app = TestDirectory::new();
    let engine = app.engine_of(conversion::open_store(app.0.clone(), false).unwrap());
    fill(&engine).await;
    interrupt(engine, &app.0, "note").await;

    let mut store = open_storage(&app.0, "", false).unwrap();
    for now in [1, 2, 31, 90].map(|days| store::now() + days * DAY) {
        assert_eq!(media_cleanup::clean(&mut store, now).unwrap(), 0);
    }
    let node = store.manifest.nodes["note"].clone();
    let saved = store.read_file(&node).unwrap();
    assert_eq!(labels(&saved), ["journaled", "saved", "unsaved"]);
    for picture in [PICTURE, JOURNALED_PICTURE] {
        assert_eq!(store.read_media(&media::hash(picture)).unwrap(), picture);
    }
}

#[tokio::test]
async fn a_file_only_the_journal_can_name_moves_too() {
    let app = TestDirectory::new();
    let engine = app.engine_of(conversion::open_store(app.0.clone(), false).unwrap());
    let obstruction = app.0.join("files/.sheet.meta.json.native.tmp");
    fs::create_dir(&obstruction).unwrap();
    let added = engine
        .with_store(|store| {
            (store.manifest.nodes).insert("sheet".into(), file("sheet", "pdf"));
            store.mark_node("sheet");
            store.commit(vec![FileWrite {
                name: "sheet.pdf".into(),
                bytes: Some(STANDARD.encode(b"%PDF-1.7")),
            }])
        })
        .await;
    assert!(added.is_err());
    drop(engine);
    fs::remove_dir(&obstruction).unwrap();
    assert!(app.0.join("files/sheet.pdf").exists());
    assert!(!app.0.join("files/sheet.meta.json").exists());

    let engine = app.engine_of(open_storage(&app.0, "", false).unwrap());
    assert_eq!(read(&engine, "sheet").await, b"%PDF-1.7");
}

/// Writes the app data folders that the native app's tests adopt, as this app leaves them:
/// `MYELIN_HANDOFF_EXPORT=<new folder> cargo test export_for_the_native_app -- --ignored`
#[tokio::test]
#[ignore = "writes fixtures for the native app"]
async fn export_for_the_native_app() {
    let out = PathBuf::from(std::env::var("MYELIN_HANDOFF_EXPORT").unwrap());
    fs::create_dir(&out).unwrap();

    // Killed under an older version, then moved by this one without being opened.
    let app = old_app_data().await;
    local::resolve(&app.0).unwrap();
    write(&out.join("local"), &files(&app.0));

    let app = TestDirectory::new();
    let engine = app.engine_of(open_storage(&app.0, "", false).unwrap());
    fill(&engine).await;
    interrupt(engine, &app.0.join("repositories/local"), "note").await;
    write(&out.join("journal"), &files(&app.0));

    // Synced once, and then used without a connection.
    let (state, server) = github(manifest_with("seen", "myelin"), {
        [("seen".to_owned(), note(&["remote"]))].into()
    })
    .await;
    let app = TestDirectory::new();
    let key = "repositories/github/owner__repo__main";
    let engine = app.engine_of(open_storage(&app.0, key, true).unwrap());
    sync(&engine, &server).await;
    seed(&engine, "synced", "myelin", note(&["synced"])).await;
    seed(&engine, "deleted", "myelin", note(&["deleted here"])).await;
    sync(&engine, &server).await;
    let remote = state.lock().unwrap().repository_files();
    write(&out.join("remote"), &remote.into_iter().collect());
    fill(&engine).await;
    edit(&engine, "synced", |doc| flag(doc, "abandoned")).await;
    let (saved, _) = engine.operate(RepositoryOperation::Manifest).await.unwrap();
    let mut manifest = saved["manifest"].clone();
    manifest["nodes"].as_object_mut().unwrap().remove("deleted");
    save_manifest(&engine, manifest).await;
    engine.checkpoint_pending().await.unwrap();
    assert!(!engine.store.lock().unwrap().outbox.is_empty());
    drop(engine);
    let mut app_data = files(&app.0);
    app_data.retain(|name, _| name.starts_with("repositories/"));
    write(&out.join("github"), &app_data);
}
