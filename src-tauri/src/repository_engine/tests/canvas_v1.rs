use super::*;
use myelin_core::{
    block::{BlockId, BlockKind, ImageBlock, Page, Preset},
    doc::{CanvasStyleEdit, Document},
    node::{InlineObject, Kind, NodeData, Pos},
};
use std::sync::atomic::AtomicUsize;
use yrs::updates::decoder::Decode;

const FROM_NEWER_VERSION: &[u8] = b"MYELIN\x02\x01\0\0";

fn framed(update: Vec<u8>) -> Vec<u8> {
    [Document::FORMAT.as_slice(), &update].concat()
}

pub(super) fn v1(bytes: &[u8]) -> Document {
    Document::load(bytes).unwrap()
}

fn add_flag(doc: &mut Document, label: &str) -> BlockId {
    let layer = match doc.layers().last() {
        Some(layer) => layer.id,
        None => doc.add_layer(),
    };
    let kind = BlockKind::Flag {
        type_id: "todo".into(),
        label: label.into(),
    };
    doc.add_block(layer, [0.0, 0.0, 10.0, 10.0], kind).unwrap()
}

pub(super) fn add_picture(doc: &mut Document, bytes: &[u8]) {
    let layer = doc.layers()[0].id;
    let image = ImageBlock {
        blob: doc.blobs.insert(bytes.to_vec().into()),
        source_size: [1, 1],
        crop: [0.0, 0.0, 1.0, 1.0],
        source_url: None,
    };
    doc.add_block(layer, [0.0, 0.0, 10.0, 10.0], BlockKind::Image(image))
        .unwrap();
}

pub(super) fn flag(doc: &mut Document, label: &str) {
    add_flag(doc, label);
}

pub(super) fn labels(bytes: &[u8]) -> Vec<String> {
    let doc = v1(bytes);
    let mut labels: Vec<_> = doc.flag_blocks().map(|flag| flag.2.to_owned()).collect();
    labels.sort();
    labels
}

pub(super) fn note(labels: &[&str]) -> Vec<u8> {
    let mut doc = Document::new();
    // Every document stores its first style under one fixed client, which proves nothing about
    // where the document came from.
    assert!(doc.edit_canvas_style(CanvasStyleEdit::Background(Some("#f0f0f0".into()))));
    for label in labels {
        add_flag(&mut doc, label);
    }
    doc.encode()
}

pub(super) async fn open(engine: &RepositoryEngine, id: &str) -> Result<Document, String> {
    let (opened, _) = engine
        .operate(RepositoryOperation::Document {
            node_id: id.into(),
            state_vector_base64: None,
        })
        .await?;
    let update = STANDARD
        .decode(opened["updateBase64"].as_str().unwrap())
        .unwrap();
    Ok(v1(&update))
}

pub(super) async fn send(
    engine: &RepositoryEngine,
    id: &str,
    update: Vec<u8>,
) -> Result<(Value, Changes), String> {
    engine
        .operate(RepositoryOperation::UpdateDocument {
            node_id: id.into(),
            update_base64: STANDARD.encode(update),
            origin: "local".into(),
            generation: None,
            source_session: None,
        })
        .await
}

/// One edit made by an open editor.
pub(super) async fn edit(
    engine: &RepositoryEngine,
    id: &str,
    change: impl FnOnce(&mut Document),
) -> Changes {
    let mut doc = open(engine, id).await.unwrap();
    let before = doc.state_vector();
    change(&mut doc);
    let update = framed(doc.update_since(&before));
    let (saved, changes) = send(engine, id, update).await.unwrap();
    assert_eq!(saved["changed"], true);
    changes
}

pub(super) async fn sync(engine: &RepositoryEngine, server: &TestServer) -> Changes {
    engine
        .cycle(github_source(), &server.endpoints)
        .await
        .unwrap()
}

pub(super) async fn github(
    manifest: Value,
    files: HashMap<String, Vec<u8>>,
) -> (Arc<Mutex<GitHubFixture>>, TestServer) {
    let state = Arc::new(Mutex::new(GitHubFixture::new(manifest, files)));
    let remote = state.clone();
    let server = TestServer::new(move |request| remote.lock().unwrap().handle(request)).await;
    (state, server)
}

pub(super) fn pushes(engine: &RepositoryEngine, id: &str) -> bool {
    let store = engine.store.lock().unwrap();
    let pending = |op: &Value| op["kind"] == "push-note" && op["nodeId"] == id;
    store.outbox.iter().any(pending)
}

#[tokio::test]
async fn a_new_note_is_saved_edit_by_edit_and_reopens_complete() {
    let directory = TestDirectory::new();
    let engine = directory.engine(false);
    let (saved, _) = engine.operate(RepositoryOperation::Manifest).await.unwrap();
    let mut manifest = saved["manifest"].clone();
    manifest["nodes"]["note"] = node("note", "myelin");
    save_manifest(&engine, manifest).await;
    let path = directory.0.join("data/files/note.myelin");
    let created = fs::read(&path).unwrap();
    assert!(labels(&created).is_empty());

    let first = edit(&engine, "note", |doc| flag(doc, "one")).await;
    edit(&engine, "note", |doc| flag(doc, "two")).await;
    assert_eq!(fs::read(&path).unwrap(), created);
    let repeated = send(&engine, "note", first.documents[0].bytes.clone()).await;
    assert_eq!(repeated.unwrap().0["changed"], false);
    drop(engine);

    let engine = directory.engine(false);
    assert_eq!(labels(&fs::read(&path).unwrap()), ["one", "two"]);
    assert!(!directory.0.join("data/.native-updates/note").exists());
    assert_eq!(labels(&read(&engine, "note").await), ["one", "two"]);
}

#[tokio::test]
async fn an_update_in_the_other_format_is_refused_and_changes_nothing() {
    let directory = TestDirectory::new();
    let engine = directory.engine(false);
    seed(&engine, "new", "myelin", note(&["kept"])).await;
    seed(&engine, "old", "mcanvas", fixture_bytes("baseUpdate")).await;
    let old = read(&engine, "old").await;
    let mut doc = Document::new();
    add_flag(&mut doc, "stray");

    for update in [
        fixture_bytes("localUpdate"),
        // Without its header a version 1 update merges into a legacy document without an error.
        doc.update_since(&[]),
    ] {
        assert!(send(&engine, "new", update).await.is_err());
    }
    assert!(send(&engine, "old", doc.encode()).await.is_err());

    assert_eq!(labels(&read(&engine, "new").await), ["kept"]);
    assert_eq!(read(&engine, "old").await, old);
    assert!(!directory.0.join("data/.native-updates/new").exists());
}

#[tokio::test]
async fn a_note_whose_file_is_missing_does_not_open_as_an_empty_one() {
    let directory = TestDirectory::new();
    let engine = directory.engine(false);
    seed(&engine, "note", "myelin", note(&["lost"])).await;
    drop(engine);
    fs::remove_file(directory.0.join("data/files/note.myelin")).unwrap();

    let engine = directory.engine(false);
    let opened = open(&engine, "note").await;
    assert_eq!(opened.err().unwrap(), document::FILE_MISSING);
}

#[tokio::test]
async fn links_flags_and_renames_reach_closed_notes_and_open_editors() {
    let directory = TestDirectory::new();
    let engine = directory.engine(true);
    let mut doc = Document::new();
    let layer = doc.add_layer();
    let kind = BlockKind::Page(Page::preset(Preset::A4));
    let page = doc
        .add_block(layer, [0.0, 0.0, 794.0, 1123.0], kind)
        .unwrap();
    doc.insert_node(page, 0, NodeData::plain(Kind::Para, ""))
        .unwrap();
    let link = InlineObject::NoteLink {
        title: "Folder/Old#Part".into(),
        note_id: Some("target".into()),
        page_frame_id: None,
    };
    doc.insert_inline_object(page, Pos { node: 0, at: 0 }, link)
        .unwrap();
    let flag = add_flag(&mut doc, "before");
    seed(&engine, "source", "myelin", doc.encode()).await;

    let titles = |engine: &RepositoryEngine| {
        let store = engine.store.lock().unwrap();
        let links = store.manifest.links_by_source["source"].clone();
        json!(links)
    };
    assert_eq!(
        titles(&engine),
        json!([{"targetId": "target", "pageFrameId": null, "title": "Folder/Old#Part", "snippet": "Folder/Old › Part"}])
    );

    let (renamed, changes) = engine
        .operate(RepositoryOperation::RenameReferences {
            source_ids: vec!["source".into()],
            target_id: "target".into(),
            new_name: "New".into(),
            reference_kind: references::ReferenceKind::Note,
        })
        .await
        .unwrap();
    assert_eq!(renamed, json!({"sourceCount": 1, "linkCount": 1}));
    assert_eq!(titles(&engine)[0]["title"], "Folder/New#Part");
    doc.apply_snapshot(&changes.documents[0].bytes).unwrap();

    let (_, changes) = engine
        .operate(RepositoryOperation::EditFlags {
            flag_ids: HashMap::from([("source".into(), HashSet::from([flag.to_string()]))]),
            edit: flags::FlagEdit::Rename {
                label: "after".into(),
            },
        })
        .await
        .unwrap();
    doc.apply_snapshot(&changes.documents[0].bytes).unwrap();
    let stored = read(&engine, "source").await;
    assert_eq!(labels(&stored), ["after"]);
    assert_eq!(doc.state_vector(), v1(&stored).state_vector());
}

#[tokio::test]
async fn restoring_a_version_replaces_the_note_and_keeps_what_it_replaced() {
    let directory = TestDirectory::new();
    let engine = directory.engine(false);
    seed(&engine, "note", "myelin", note(&["first"])).await;
    let version = capture_version(&engine, "note", true).await;
    edit(&engine, "note", |doc| flag(doc, "second")).await;

    let (_, changes) = engine
        .operate(RepositoryOperation::RestoreFileVersion {
            node_id: "note".into(),
            version_id: version["id"].as_str().unwrap().into(),
        })
        .await
        .unwrap();

    assert!(changes.documents[0].replacement);
    assert_eq!(labels(&read(&engine, "note").await), ["first"]);
    let saved: Vec<_> = {
        let store = engine.store.lock().unwrap();
        let versions = store.manifest.nodes.values();
        versions
            .filter(|node| node.system_kind() == Some("file-version"))
            .map(|node| labels(&store.read_file(node).unwrap()))
            .collect()
    };
    assert!(saved.contains(&vec!["first".into(), "second".into()]));
}

#[tokio::test]
async fn two_devices_merge_their_edits_and_share_media() {
    let (state, server) = github(
        manifest_with("note", "myelin"),
        HashMap::from([("note".into(), note(&["base"]))]),
    )
    .await;
    let (first_directory, second_directory) = (TestDirectory::new(), TestDirectory::new());
    let first = first_directory.engine(true);
    let second = second_directory.engine(true);
    sync(&first, &server).await;
    sync(&second, &server).await;

    let picture = vec![7; 100];
    let hash = {
        let mut store = first.store.lock().unwrap();
        store.put_media(&picture).unwrap()
    };
    edit(&first, "note", |doc| {
        add_picture(doc, &picture);
        add_flag(doc, "first");
    })
    .await;
    edit(&second, "note", |doc| flag(doc, "second")).await;
    sync(&first, &server).await;
    let changes = sync(&second, &server).await;
    sync(&first, &server).await;

    for engine in [&first, &second] {
        assert_eq!(
            labels(&read(engine, "note").await),
            ["base", "first", "second"]
        );
        let store = engine.store.lock().unwrap();
        assert!(store.outbox.is_empty());
        assert_eq!(store.read_media(&hash).unwrap(), picture);
    }
    assert_eq!(state.lock().unwrap().files[&hash], picture);
    let update = &changes
        .documents
        .iter()
        .find(|change| change.node_id == "note")
        .unwrap()
        .bytes;
    assert!(document::has_canvas_header(update));

    // Another device removed the picture as unused before it saw this document.
    remove_media_from_remote(&state, &hash, "d");
    edit(&second, "note", |doc| flag(doc, "third")).await;
    sync(&second, &server).await;
    assert_eq!(state.lock().unwrap().files[&hash], picture);

    let start = 1_000 * DAY_MS;
    clean_media(&second, start).await.unwrap();
    assert_eq!(clean_media(&second, start + 31 * DAY_MS).await, Ok(0));
    edit(&second, "note", |doc| {
        let blocks = doc.layers().iter().flat_map(|layer| doc.blocks(layer.id));
        let images: Vec<_> = blocks
            .filter(|block| matches!(block.kind, BlockKind::Image(_)))
            .map(|block| block.id)
            .collect();
        for id in images {
            doc.remove_block(id);
        }
    })
    .await;
    sync(&second, &server).await;
    // Until then the edit that added the picture is still on disk.
    second.checkpoint_pending().await.unwrap();
    clean_media(&second, start + 40 * DAY_MS).await.unwrap();
    assert_eq!(clean_media(&second, start + 71 * DAY_MS).await, Ok(1));
}

async fn watch(engine: &RepositoryEngine, session: &str, open: bool) {
    let (node_id, session_id) = ("note".into(), session.into());
    let operation = match open {
        true => RepositoryOperation::Subscribe {
            node_id,
            session_id,
        },
        false => RepositoryOperation::Unsubscribe {
            node_id,
            session_id,
        },
    };
    engine.operate(operation).await.unwrap();
}

/// The document an open note holds, which can undo what it changes.
async fn editor(engine: &RepositoryEngine) -> Document {
    let mut doc = open(engine, "note").await.unwrap();
    doc.enable_canvas_history();
    doc
}

/// Saves what `change` does to the editor's document.
async fn save(engine: &RepositoryEngine, doc: &mut Document, change: impl FnOnce(&mut Document)) {
    doc.canvas_undo_boundary();
    let before = doc.state_vector();
    change(doc);
    let update = framed(doc.update_since(&before));
    send(engine, "note", update).await.unwrap();
    engine.checkpoint_pending().await.unwrap();
}

fn delete_pictures(doc: &mut Document) {
    let blocks = doc.layers().iter().flat_map(|layer| doc.blocks(layer.id));
    let pictures: Vec<_> = blocks
        .filter(|block| matches!(block.kind, BlockKind::Image(_)))
        .map(|block| block.id)
        .collect();
    doc.remove_blocks(&pictures);
}

fn undo(doc: &mut Document) {
    assert!(doc.canvas_undo(false));
}

async fn assert_pictures(engine: &RepositoryEngine, hashes: &[&String]) {
    let saved = read(engine, "note").await;
    let mut cited = document::media_references(&saved).unwrap();
    cited.sort();
    let mut expected: Vec<_> = hashes.iter().map(|hash| (*hash).clone()).collect();
    expected.sort();
    assert_eq!(cited, expected);
    let store = engine.store.lock().unwrap();
    for hash in hashes {
        assert!(store.read_media(hash).is_some());
    }
}

/// Runs the daily cleanup on `days` and returns how many files went.
async fn clean_daily(engine: &RepositoryEngine, days: std::ops::RangeInclusive<u64>) -> usize {
    let mut removed = 0;
    for day in days {
        removed += clean_media(engine, (1_000 + day) * DAY_MS).await.unwrap();
    }
    removed
}

#[tokio::test]
async fn a_deleted_picture_stays_while_its_note_is_open_and_undo_brings_it_back() {
    let directory = TestDirectory::new();
    let engine = directory.engine(false);
    seed(&engine, "note", "myelin", note(&["base"])).await;
    let (old, pasted) = (vec![7; 100], vec![8; 100]);
    let old_hash = engine.store.lock().unwrap().put_media(&old).unwrap();
    edit(&engine, "note", |doc| add_picture(doc, &old)).await;
    engine.checkpoint_pending().await.unwrap();

    watch(&engine, "editor", true).await;
    let mut doc = editor(&engine).await;
    let pasted_hash = engine.store.lock().unwrap().put_media(&pasted).unwrap();
    save(&engine, &mut doc, |doc| add_picture(doc, &pasted)).await;
    save(&engine, &mut doc, delete_pictures).await;
    assert_pictures(&engine, &[]).await;
    assert_eq!(clean_daily(&engine, 0..=31).await, 0);

    save(&engine, &mut doc, undo).await;
    watch(&engine, "editor", false).await;
    assert_pictures(&engine, &[&old_hash, &pasted_hash]).await;
    assert_eq!(clean_daily(&engine, 32..=63).await, 0);
}

#[tokio::test]
async fn a_deleted_picture_goes_thirty_days_after_the_last_opening_of_its_note_closes() {
    let directory = TestDirectory::new();
    let engine = directory.engine(false);
    seed(&engine, "note", "myelin", note(&["base"])).await;
    let picture = vec![7; 100];
    engine.store.lock().unwrap().put_media(&picture).unwrap();
    edit(&engine, "note", |doc| add_picture(doc, &picture)).await;
    engine.checkpoint_pending().await.unwrap();

    watch(&engine, "left", true).await;
    watch(&engine, "right", true).await;
    let mut doc = editor(&engine).await;
    save(&engine, &mut doc, delete_pictures).await;
    watch(&engine, "left", false).await;
    assert_eq!(clean_daily(&engine, 0..=31).await, 0);

    watch(&engine, "right", false).await;
    assert_eq!(clean_daily(&engine, 32..=61).await, 0);
    assert_eq!(clean_daily(&engine, 62..=62).await, 1);
}

#[tokio::test]
async fn a_picture_another_device_removed_is_published_again_while_undo_can_restore_it() {
    let (state, server) = github(
        manifest_with("note", "myelin"),
        HashMap::from([("note".into(), note(&["base"]))]),
    )
    .await;
    let (first_directory, second_directory) = (TestDirectory::new(), TestDirectory::new());
    let first = first_directory.engine(true);
    let second = second_directory.engine(true);
    sync(&first, &server).await;
    sync(&second, &server).await;
    // Opened before the picture exists, so only the sync shows it to this note.
    watch(&second, "editor", true).await;

    let picture = vec![7; 100];
    let hash = first.store.lock().unwrap().put_media(&picture).unwrap();
    edit(&first, "note", |doc| add_picture(doc, &picture)).await;
    sync(&first, &server).await;
    sync(&second, &server).await;
    let mut doc = editor(&second).await;
    save(&second, &mut doc, delete_pictures).await;
    sync(&second, &server).await;

    remove_media_from_remote(&state, &hash, "d");
    sync(&second, &server).await;
    sync(&second, &server).await;
    assert_eq!(state.lock().unwrap().files[&hash], picture);

    save(&second, &mut doc, undo).await;
    sync(&second, &server).await;
    sync(&first, &server).await;
    assert_pictures(&second, &[&hash]).await;
    assert_pictures(&first, &[&hash]).await;
    assert!(second.store.lock().unwrap().outbox.is_empty());
}

#[tokio::test]
async fn storing_unused_media_again_restarts_its_thirty_days() {
    let directory = TestDirectory::new();
    let engine = directory.engine(false);
    let picture = vec![7; 100];
    let put = || engine.store.lock().unwrap().put_media(&picture).unwrap();
    put();
    let progress = directory.0.join("data/.native-media-unused.json");
    assert!(!progress.exists());

    assert_eq!(clean_daily(&engine, 0..=29).await, 0);
    put();
    assert_eq!(clean_daily(&engine, 30..=59).await, 0);
    assert_eq!(clean_daily(&engine, 60..=60).await, 1);
}

#[tokio::test]
async fn a_note_that_cannot_be_synced_is_named_and_the_others_sync() {
    let mut manifest = manifest_with("newer", "myelin");
    manifest["nodes"]["good"] = node("good", "myelin");
    let (state, server) = github(
        manifest,
        HashMap::from([
            ("newer".into(), note(&["shared"])),
            ("good".into(), note(&["base"])),
        ]),
    )
    .await;
    let directory = TestDirectory::new();
    let engine = directory.engine(true);
    sync(&engine, &server).await;

    // A newer app rewrites one note while this device has edits to both.
    edit(&engine, "newer", |doc| flag(doc, "mine")).await;
    edit(&engine, "good", |doc| flag(doc, "mine")).await;
    {
        let mut remote = state.lock().unwrap();
        remote
            .files
            .insert("newer".into(), FROM_NEWER_VERSION.to_vec());
        remote.head = "d".repeat(40);
    }
    sync(&engine, &server).await;

    assert_eq!(
        labels(&state.lock().unwrap().files["good"]),
        ["base", "mine"]
    );
    assert_eq!(state.lock().unwrap().files["newer"], FROM_NEWER_VERSION);
    assert_eq!(labels(&read(&engine, "newer").await), ["mine", "shared"]);
    assert!(pushes(&engine, "newer") && !pushes(&engine, "good"));
    let skipped = engine.status().await.skipped_notes;
    assert_eq!(skipped.len(), 1);
    assert_eq!(skipped["newer"], document::FORMAT_UNKNOWN);

    // Deleting it elsewhere takes nothing from this device either.
    {
        let mut remote = state.lock().unwrap();
        remote.manifest["nodes"]
            .as_object_mut()
            .unwrap()
            .remove("newer");
        remote.manifest["deletedNodes"]["newer"] = json!("removal");
        remote.files.remove("newer");
        remote.head = "e".repeat(40);
    }
    fs::write(
        directory.0.join("data/files/newer.myelin"),
        FROM_NEWER_VERSION,
    )
    .unwrap();
    engine.store.lock().unwrap().documents.clear();
    sync(&engine, &server).await;
    assert!(engine
        .store
        .lock()
        .unwrap()
        .manifest
        .file("newer")
        .is_some());
    assert!(directory.0.join("data/files/newer.myelin").exists());
}

#[tokio::test]
async fn a_skipped_note_is_taken_once_it_can_be_read() {
    let (state, server) = github(
        manifest_with("note", "myelin"),
        HashMap::from([("note".into(), note(&["shared"]))]),
    )
    .await;
    let directory = TestDirectory::new();
    let engine = directory.engine(true);
    sync(&engine, &server).await;
    let original = state.lock().unwrap().files["note"].clone();
    let mut doc = v1(&original);
    add_flag(&mut doc, "theirs");
    let change_remote = |bytes: &[u8], head: &str| {
        let mut remote = state.lock().unwrap();
        remote.files.insert("note".into(), bytes.to_vec());
        remote.head = head.repeat(40);
    };

    change_remote(FROM_NEWER_VERSION, "d");
    sync(&engine, &server).await;
    assert_eq!(engine.status().await.skipped_notes.len(), 1);
    assert_eq!(labels(&read(&engine, "note").await), ["shared"]);

    change_remote(&doc.encode(), "e");
    sync(&engine, &server).await;
    assert!(engine.status().await.skipped_notes.is_empty());
    assert_eq!(labels(&read(&engine, "note").await), ["shared", "theirs"]);
}

#[tokio::test]
async fn an_unedited_note_follows_a_conversion_and_an_edited_one_waits() {
    let mut manifest = manifest_with("untouched", "mcanvas");
    manifest["nodes"]["edited"] = node("edited", "mcanvas");
    let base = fixture_bytes("baseUpdate");
    let (state, server) = github(
        manifest,
        HashMap::from([
            ("untouched".into(), base.clone()),
            ("edited".into(), base.clone()),
        ]),
    )
    .await;
    let directory = TestDirectory::new();
    let engine = directory.engine(true);
    sync(&engine, &server).await;
    // Synced, but not yet folded into the note's file.
    for id in ["untouched", "edited"] {
        send(&engine, id, fixture_bytes("localUpdate"))
            .await
            .unwrap();
    }
    sync(&engine, &server).await;
    send(&engine, "edited", fixture_bytes("remoteUpdate"))
        .await
        .unwrap();
    let edited = read(&engine, "edited").await;
    let generation = |engine: &RepositoryEngine, id: &str| {
        engine.store.lock().unwrap().sync.document_generations[id].clone()
    };
    let before = generation(&engine, "untouched");

    {
        let mut remote = state.lock().unwrap();
        for id in ["untouched", "edited"] {
            remote.files.insert(id.into(), note(&["converted"]));
            remote.manifest["nodes"][id]["fileType"] = json!("myelin");
        }
        remote.head = "d".repeat(40);
    }
    let changes = sync(&engine, &server).await;

    assert_eq!(labels(&read(&engine, "untouched").await), ["converted"]);
    let replaced = changes
        .documents
        .iter()
        .find(|change| change.node_id == "untouched")
        .unwrap();
    assert!(replaced.replacement);
    assert_ne!(generation(&engine, "untouched"), before);

    let skipped = engine.status().await.skipped_notes;
    assert_eq!(skipped["edited"], document::FORMAT_MISMATCH);
    assert_eq!(read(&engine, "edited").await, edited);
    assert!(pushes(&engine, "edited"));
    assert_eq!(
        labels(&state.lock().unwrap().files["edited"]),
        ["converted"]
    );

    drop(engine);
    let engine = directory.engine(true);
    assert_eq!(labels(&read(&engine, "untouched").await), ["converted"]);
    assert_eq!(read(&engine, "edited").await, edited);
}

#[tokio::test]
async fn live_peers_exchange_edits_and_the_media_they_bring() {
    let (here, there) = (TestDirectory::new(), TestDirectory::new());
    let (first, second) = (here.engine(true), there.engine(true));
    let base = note(&["base"]);
    seed(&first, "note", "myelin", base.clone()).await;
    seed(&second, "note", "myelin", base).await;
    let (picture, secret) = (vec![7; 100], vec![8; 100]);
    let secret_hash = {
        let mut store = first.store.lock().unwrap();
        store.put_media(&picture).unwrap();
        store.put_media(&secret).unwrap()
    };
    let changes = edit(&first, "note", |doc| {
        add_picture(doc, &picture);
    })
    .await;

    let update = sent(&changes);
    let (_, requests) = second.receive("note", &update).await.unwrap().unwrap();
    assert_eq!(requests.len(), 1);
    let (_, media) = first.receive("note", &requests[0]).await.unwrap().unwrap();
    let (stored, _) = second.receive("note", &media[0]).await.unwrap().unwrap();
    let hash = &stored.changed[0];
    let kept = second.store.lock().unwrap().read_media(hash).unwrap();
    assert_eq!(kept, picture);
    assert_eq!(read(&first, "note").await, read(&second, "note").await);

    let probe = [&[5], secret_hash.as_bytes()].concat();
    let (_, answers) = first.receive("note", &probe).await.unwrap().unwrap();
    assert!(answers.is_empty());
    let unwanted = [&[6], secret.as_slice()].concat();
    second.receive("note", &unwanted).await.unwrap().unwrap();
    assert!(second
        .store
        .lock()
        .unwrap()
        .read_media(&secret_hash)
        .is_none());
}

#[tokio::test]
async fn a_live_peer_without_version_1_cannot_change_a_converted_note_or_the_reverse() {
    let directory = TestDirectory::new();
    let engine = directory.engine(false);
    seed(&engine, "new", "myelin", note(&["kept"])).await;
    seed(&engine, "old", "mcanvas", fixture_bytes("baseUpdate")).await;
    let old = read(&engine, "old").await;

    let theirs = document_message(&fixture_bytes("localUpdate"), None);
    let (changes, _) = engine.receive("new", &theirs).await.unwrap().unwrap();
    assert!(changes.documents.is_empty());
    let ours = document_message(&note(&["stray"]), None);
    let (changes, _) = engine.receive("old", &ours).await.unwrap().unwrap();
    assert!(changes.documents.is_empty());

    assert_eq!(labels(&read(&engine, "new").await), ["kept"]);
    assert_eq!(read(&engine, "old").await, old);
    // Presence is for the webview.
    assert!(engine.receive("new", b"\x02{}").await.unwrap().is_none());
}

pub(super) fn run() -> Arc<conversion::Conversion> {
    Arc::new(conversion::Conversion::new(|| {}))
}

/// One text box, as Tauri stored it before version 1.
pub(super) fn legacy_note() -> Vec<u8> {
    let doc = yrs::Doc::with_client_id(1);
    let elements = doc.get_or_insert_array("elements");
    let fields = yrs::Any::from_json(
        r##"{"type":1,"uuid":"6f0d1f6e-3a5c-4b1e-9a51-0c2f6f1b7d11","offsetX":10,"offsetY":20,
        "scaleX":1,"scaleY":1,"text":"old words","color":"#000000","fontSize":16,
        "fontFamily":"sans-serif","boxWidth":200,"boxHeight":0}"##,
    );
    let yrs::Any::Map(fields) = fields.unwrap() else {
        unreachable!()
    };
    let mut txn = doc.transact_mut();
    let element = elements.push_back(&mut txn, yrs::MapPrelim::default());
    for (key, value) in fields.iter() {
        element.insert(&mut txn, key.as_str(), value.clone());
    }
    txn.encode_state_as_update_v1(&yrs::StateVector::default())
}

fn legacy_library() -> Value {
    let mut manifest = manifest_with("canvas", "mcanvas");
    manifest["nodes"]["broken"] = node("broken", "mcanvas");
    manifest
}

#[tokio::test]
async fn converting_a_local_library_keeps_the_originals_and_names_what_it_refuses() {
    let directory = TestDirectory::new();
    let engine = directory.engine(false);
    seed(&engine, "canvas", "mcanvas", legacy_note()).await;
    seed(&engine, "broken", "mcanvas", legacy_note()).await;
    let broken = directory.0.join("data/files/broken.myelin");
    fs::write(&broken, b"not a canvas").unwrap();

    engine.convert_local(run()).await.unwrap();

    let converted = stored_file(&directory, "canvas.myelin");
    let text = |bytes: &[u8]| myelin_core::extract::search_text(&v1(bytes));
    assert!(text(&converted).contains("old words"));
    assert!(directory
        .0
        .join("data/.before-version-1/canvas.myelin")
        .exists());
    assert_eq!(fs::read(&broken).unwrap(), b"not a canvas");
    let reopened = directory.engine(false);
    let store = reopened.store.lock().unwrap();
    let kind = |id: &str| store.manifest.nodes[id].file_type.clone().unwrap();
    assert_eq!(kind("canvas"), "myelin");
    assert_eq!(kind("broken"), "mcanvas");
    let unconverted = conversion::unconverted_notes(&store);
    assert_eq!(unconverted.keys().collect::<Vec<_>>(), ["broken"]);
}

#[tokio::test]
async fn the_first_device_to_publish_converts_a_synced_library_for_all() {
    let files = ["canvas", "broken"].map(|id| (id.to_owned(), legacy_note()));
    let (state, server) = github(legacy_library(), HashMap::from(files)).await;
    let (first, second) = (TestDirectory::new(), TestDirectory::new());
    let (one, two) = (first.engine(true), second.engine(true));
    sync(&one, &server).await;
    sync(&two, &server).await;

    let convert = |engine: Arc<RepositoryEngine>| {
        let endpoints = server.endpoints.clone();
        async move {
            engine
                .cycle_converting(github_source(), &endpoints, Some(run()))
                .await
                .unwrap()
        }
    };
    convert(one).await;
    let published = state.lock().unwrap().files["canvas"].clone();
    v1(&published);
    convert(two.clone()).await;

    assert_eq!(state.lock().unwrap().files["canvas"], published);
    assert_eq!(stored_file(&second, "canvas.myelin"), published);
}

#[tokio::test]
async fn a_cancelled_conversion_publishes_nothing() {
    let stored = legacy_note();
    let files = HashMap::from([("canvas".to_owned(), stored.clone())]);
    let (state, server) = github(manifest_with("canvas", "mcanvas"), files).await;
    let directory = TestDirectory::new();
    let engine = directory.engine(true);
    sync(&engine, &server).await;
    let before = stored_file(&directory, "canvas.myelin");
    let cancelled = run();
    cancelled.cancel();

    let result = engine
        .cycle_converting(github_source(), &server.endpoints, Some(cancelled))
        .await;

    assert_eq!(result.err().as_deref(), Some(conversion::CANCELLED));
    assert_eq!(state.lock().unwrap().files["canvas"], stored);
    assert_eq!(stored_file(&directory, "canvas.myelin"), before);
}

pub(super) async fn convert(engine: &RepositoryEngine, server: &TestServer) {
    engine
        .cycle_converting(github_source(), &server.endpoints, Some(run()))
        .await
        .unwrap();
}

fn recovered(state: &Arc<Mutex<GitHubFixture>>) -> Vec<Vec<u8>> {
    let remote = state.lock().unwrap();
    let copies = remote.files.iter();
    copies
        .filter(|(id, _)| id.starts_with("conflict-"))
        .map(|(_, bytes)| bytes.clone())
        .collect()
}

#[tokio::test]
async fn edits_an_old_device_made_after_the_conversion_become_a_note_of_their_own() {
    let files = HashMap::from([("canvas".to_owned(), legacy_note())]);
    let (state, server) = github(manifest_with("canvas", "mcanvas"), files).await;
    let (first, second) = (TestDirectory::new(), TestDirectory::new());
    let (one, two) = (first.engine(true), second.engine(true));
    sync(&one, &server).await;
    sync(&two, &server).await;
    let edited = {
        let doc = yrs::Doc::new();
        let mut txn = doc.transact_mut();
        let stored = stored_file(&second, "canvas.myelin");
        txn.apply_update(yrs::Update::decode_v1(&stored).unwrap())
            .unwrap();
        let elements = txn.get_array("elements").unwrap();
        let Some(Out::YMap(text)) = elements.get(&txn, 0) else {
            panic!("no text box")
        };
        text.insert(&mut txn, "text", "late words");
        txn.encode_state_as_update_v1(&yrs::StateVector::default())
    };
    send(&two, "canvas", edited).await.unwrap();
    convert(&one, &server).await;
    let published = state.lock().unwrap().files["canvas"].clone();
    // Syncing in the background, before the person starts the conversion here.
    sync(&two, &server).await;
    assert_eq!(two.status().await.legacy_notes, 1);

    convert(&two, &server).await;

    assert_eq!(state.lock().unwrap().files["canvas"], published);
    assert_eq!(stored_file(&second, "canvas.myelin"), published);
    let copies = recovered(&state);
    assert_eq!(copies.len(), 1);
    let text = myelin_core::extract::search_text(&v1(&copies[0]));
    assert!(text.contains("late words"));
    assert!(!pushes(&two, "canvas"));
    let original = second.0.join("data/.before-version-1/canvas.myelin");
    assert!(original.exists());
}

/// Two devices with one version 1 note, which the first then replaces by an unrelated document, as
/// when it restores a version that was converted separately.
async fn replaced_note(edit_second: bool) -> (Arc<Mutex<GitHubFixture>>, TestDirectory) {
    let files = HashMap::from([("canvas".to_owned(), note(&["before"]))]);
    let (state, server) = github(manifest_with("canvas", "myelin"), files).await;
    let (first, second) = (TestDirectory::new(), TestDirectory::new());
    let (one, two) = (first.engine(true), second.engine(true));
    sync(&one, &server).await;
    sync(&two, &server).await;
    one.operate(RepositoryOperation::WriteFile {
        node: file("canvas", "myelin"),
        bytes_base64: STANDARD.encode(note(&["restored"])),
        replace: true,
        overwrite_remote: true,
    })
    .await
    .unwrap();
    sync(&one, &server).await;
    if edit_second {
        edit(&two, "canvas", |doc| flag(doc, "mine")).await;
    }
    sync(&two, &server).await;
    assert_eq!(labels(&read(&two, "canvas").await), ["restored"]);
    assert_eq!(labels(&state.lock().unwrap().files["canvas"]), ["restored"]);
    (state, second)
}

#[tokio::test]
async fn a_note_replaced_elsewhere_is_followed_and_not_merged() {
    let (state, _directory) = replaced_note(false).await;
    assert!(recovered(&state).is_empty());
}

#[tokio::test]
async fn edits_to_a_note_replaced_elsewhere_become_a_note_of_their_own() {
    let (state, _directory) = replaced_note(true).await;
    let copies = recovered(&state);
    assert_eq!(copies.len(), 1);
    assert_eq!(labels(&copies[0]), ["before", "mine"]);
}

#[tokio::test]
async fn a_live_peer_with_an_unrelated_document_does_not_double_the_note() {
    let directory = TestDirectory::new();
    let engine = directory.engine(false);
    seed(&engine, "note", "myelin", note(&["ours"])).await;

    let theirs = document_message(&note(&["theirs"]), None);
    engine.receive("note", &theirs).await.unwrap().unwrap();

    assert_eq!(labels(&read(&engine, "note").await), ["ours"]);
}

#[tokio::test]
async fn an_edit_from_an_unrelated_document_changes_nothing() {
    let (here, there) = (TestDirectory::new(), TestDirectory::new());
    let (ours, theirs) = (here.engine(true), there.engine(true));
    seed(&ours, "note", "myelin", note(&["ours"])).await;
    seed(&theirs, "note", "myelin", note(&["theirs"])).await;
    let before = read(&ours, "note").await;
    ours.store.lock().unwrap().outbox.clear();

    let changes = edit(&theirs, "note", |doc| flag(doc, "stray")).await;
    let update = sent(&changes);
    ours.receive("note", &update).await.unwrap().unwrap();

    assert_eq!(read(&ours, "note").await, before);
    assert!(!pushes(&ours, "note"));
}

#[tokio::test]
async fn the_native_app_and_this_one_take_turns_on_a_converted_note() {
    use myelin_core::repository::{FsStorage, Repository};
    let text = |bytes: &[u8]| myelin_core::extract::search_text(&v1(bytes));
    let directory = TestDirectory::new();
    let engine = directory.engine(false);
    seed(&engine, "canvas", "mcanvas", legacy_note()).await;
    engine.convert_local(run()).await.unwrap();
    edit(&engine, "canvas", |doc| flag(doc, "from tauri")).await;
    engine
        .operate(RepositoryOperation::CheckpointDocument {
            node_id: "canvas".into(),
        })
        .await
        .unwrap();
    drop(engine);

    let mut native = Repository::open(FsStorage(directory.0.join("data"))).unwrap();
    let node = native.manifest().node("canvas").unwrap();
    assert_eq!(node.name, "canvas.mcanvas");
    let (bytes, _) = native.read_document("canvas", &Default::default()).unwrap();
    assert!(text(&bytes).contains("old words"));
    assert_eq!(labels(&bytes), ["from tauri"]);
    let mut doc = v1(&bytes);
    let before = doc.state_vector();
    flag(&mut doc, "from native");
    native
        .save_update("canvas", &doc.update_since(&before), &doc.lineage(), &[], 5)
        .unwrap();
    let created = native
        .create_document("Native note", None, &v1(&note(&["native only"])), 6)
        .unwrap();
    drop(native);
    let engine = directory.engine(false);
    edit(&engine, "canvas", |doc| flag(doc, "tauri again")).await;
    let saved = read(&engine, "canvas").await;
    assert_eq!(labels(&saved), ["from native", "from tauri", "tauri again"]);
    assert!(text(&saved).contains("old words"));
    let native_note = open(&engine, &created.id).await.unwrap();
    assert_eq!(labels(&native_note.encode()), ["native only"]);
}

pub(super) fn legacy_picture(bytes: &[u8]) -> Vec<u8> {
    let doc = yrs::Doc::with_client_id(1);
    let elements = doc.get_or_insert_array("elements");
    let fields = yrs::Any::from_json(
        r#"{"type":2,"uuid":"6f0d1f6e-3a5c-4b1e-9a51-0c2f6f1b7d12","offsetX":10,"offsetY":20,
        "scaleX":1,"scaleY":1,"naturalWidth":8,"naturalHeight":8,"cropX":0,"cropY":0,"cropW":8,
        "cropH":8}"#,
    );
    let yrs::Any::Map(fields) = fields.unwrap() else {
        unreachable!()
    };
    let mut txn = doc.transact_mut();
    let element = elements.push_back(&mut txn, yrs::MapPrelim::default());
    for (key, value) in fields.iter() {
        element.insert(&mut txn, key.as_str(), value.clone());
    }
    element.insert(&mut txn, "imageData", yrs::Any::Buffer(bytes.into()));
    txn.encode_state_as_update_v1(&yrs::StateVector::default())
}

/// Two devices with the notes "words" and "picture", of which the first is cut off after `uploads`
/// files of its conversion. Then the devices in `order` convert. False when nothing was cut off.
async fn interrupted_drive_conversion(uploads: usize, order: [usize; 2]) -> bool {
    let picture = {
        let mut out = std::io::Cursor::new(Vec::new());
        image::RgbImage::from_pixel(8, 8, image::Rgb([200, 30, 90]))
            .write_to(&mut out, image::ImageFormat::Png)
            .unwrap();
        out.into_inner()
    };
    let hash = super::media::hash(&picture);
    let originals = [
        ("words", legacy_note()),
        ("picture", legacy_picture(&picture)),
    ];
    let mut library = manifest_with("words", "mcanvas");
    library["nodes"]["picture"] = node("picture", "mcanvas");
    let mut remote = DriveFixture::new();
    remote.set_manifest(&library);
    remote.files.retain(|file| file.id != "canvas-entry");
    for (id, bytes) in &originals {
        remote.files.push(DriveFile {
            id: format!("{id}-entry"),
            parent: "files-folder".into(),
            name: format!("{id}.myelin"),
            revision: format!("{id}-r1"),
            app_properties: HashMap::new(),
            bytes: bytes.clone(),
        });
    }
    let state = Arc::new(Mutex::new(remote));
    let (drive, left) = (state.clone(), Arc::new(AtomicUsize::new(usize::MAX)));
    let budget = left.clone();
    let server = TestServer::new(move |request| {
        if request.method == "PATCH" && budget.fetch_sub(1, Ordering::SeqCst) == 0 {
            return (500, b"interrupted upload".to_vec());
        }
        drive.lock().unwrap().handle(request)
    })
    .await;
    let directories = [TestDirectory::new(), TestDirectory::new()];
    let engines = directories
        .each_ref()
        .map(|directory| directory.engine(true));
    for engine in &engines {
        engine
            .cycle(drive_source(), &server.endpoints)
            .await
            .unwrap();
    }
    left.store(uploads, Ordering::SeqCst);
    let interrupted = engines[0]
        .cycle_converting(drive_source(), &server.endpoints, Some(run()))
        .await
        .is_err();
    left.store(usize::MAX, Ordering::SeqCst);

    for device in order {
        engines[device]
            .cycle_converting(drive_source(), &server.endpoints, Some(run()))
            .await
            .unwrap();
    }
    for (directory, engine) in directories.iter().zip(&engines) {
        engine
            .cycle(drive_source(), &server.endpoints)
            .await
            .unwrap();
        for (id, original) in &originals {
            let stored = stored_file(directory, &format!("{id}.myelin"));
            v1(&stored);
            let remote = state.lock().unwrap();
            let published = remote
                .files
                .iter()
                .find(|file| file.id == format!("{id}-entry"));
            assert_eq!(published.unwrap().bytes, stored);
            assert_eq!(remote.manifest()["nodes"][id]["fileType"], "myelin");
            let kept = directory
                .0
                .join(format!("data/.before-version-1/{id}.myelin"));
            assert_eq!(&fs::read(kept).unwrap(), original);
        }
        assert_eq!(stored_file(directory, &format!("{hash}.media")), picture);
    }
    interrupted
}

#[tokio::test]
async fn a_conversion_interrupted_at_any_upload_to_google_drive_loses_nothing() {
    for order in [[0, 1], [1, 0]] {
        let mut uploads = 0;
        while interrupted_drive_conversion(uploads, order).await {
            uploads += 1;
        }
        assert!(uploads > 4);
    }
}

/// The message a live peer gets about an edit.
fn sent(changes: &Changes) -> Vec<u8> {
    let edit = &changes.documents[0];
    document_message(&edit.bytes, edit.lineage.as_ref())
}

async fn restore(engine: &RepositoryEngine, version: &Value) -> Changes {
    let restored = engine.operate(RepositoryOperation::RestoreFileVersion {
        node_id: "note".into(),
        version_id: version["id"].as_str().unwrap().into(),
    });
    restored.await.unwrap().1
}

fn saved_versions(engine: &RepositoryEngine) -> Vec<Vec<String>> {
    let store = engine.store.lock().unwrap();
    let mut versions: Vec<_> = (store.manifest.nodes.values())
        .filter(|node| node.system_kind() == Some("file-version"))
        .map(|node| labels(&store.read_file(node).unwrap()))
        .collect();
    versions.sort();
    versions
}

/// Two devices holding a note with a flag "one" and a later "two", and a version from between them.
async fn two_devices_with_a_version(
    directories: &[TestDirectory; 2],
) -> (
    Arc<Mutex<GitHubFixture>>,
    TestServer,
    [Arc<RepositoryEngine>; 2],
    Value,
) {
    let files = HashMap::from([("note".to_owned(), note(&["one"]))]);
    let (state, server) = github(manifest_with("note", "myelin"), files).await;
    let engines = [directories[0].engine(true), directories[1].engine(true)];
    let [a, b] = &engines;
    sync(a, &server).await;
    let version = capture_version(a, "note", true).await;
    edit(a, "note", |doc| flag(doc, "two")).await;
    sync(a, &server).await;
    sync(b, &server).await;
    assert_eq!(labels(&read(b, "note").await), ["one", "two"]);
    (state, server, engines, version)
}

#[tokio::test]
async fn a_missed_live_edit_is_asked_for_and_sent() {
    let (here, there) = (TestDirectory::new(), TestDirectory::new());
    let (ours, theirs) = (here.engine(true), there.engine(true));
    let shared = note(&["shared"]);
    seed(&ours, "note", "myelin", shared.clone()).await;
    seed(&theirs, "note", "myelin", shared).await;

    edit(&theirs, "note", |doc| flag(doc, "lost")).await;
    let later = edit(&theirs, "note", |doc| flag(doc, "later")).await;
    let (_, asked) = ours.receive("note", &sent(&later)).await.unwrap().unwrap();
    assert_eq!(asked.len(), 1);
    let (_, answer) = theirs.receive("note", &asked[0]).await.unwrap().unwrap();
    assert_eq!(answer.len(), 1);
    let (_, asked) = ours.receive("note", &answer[0]).await.unwrap().unwrap();

    assert!(asked.is_empty());
    assert_eq!(read(&ours, "note").await, read(&theirs, "note").await);
}

#[tokio::test]
async fn live_edits_do_not_cross_a_restore_and_syncing_settles_it() {
    let directories = [TestDirectory::new(), TestDirectory::new()];
    let (_state, server, [a, b], version) = two_devices_with_a_version(&directories).await;
    let whole = sent(&restore(&a, &version).await);
    let after = sent(&edit(&a, "note", |doc| flag(doc, "after")).await);
    let stale = sent(&edit(&b, "note", |doc| flag(doc, "stale")).await);

    let (changes, _) = b.receive("note", &whole).await.unwrap().unwrap();
    assert!(changes.wake_remote);
    b.receive("note", &after).await.unwrap().unwrap();
    assert_eq!(labels(&read(&b, "note").await), ["one", "stale", "two"]);
    let (changes, _) = a.receive("note", &stale).await.unwrap().unwrap();
    assert!(!changes.wake_remote);
    assert_eq!(labels(&read(&a, "note").await), ["after", "one"]);

    sync(&a, &server).await;
    sync(&b, &server).await;
    assert_eq!(labels(&read(&b, "note").await), ["after", "one"]);
    let after = sent(&edit(&a, "note", |doc| flag(doc, "again")).await);
    b.receive("note", &after).await.unwrap().unwrap();
    assert_eq!(labels(&read(&b, "note").await), ["after", "again", "one"]);
}

#[tokio::test]
async fn a_restored_version_stays_restored_and_unsent_edits_are_kept_apart() {
    let directories = [TestDirectory::new(), TestDirectory::new()];
    let (state, server, [a, b], version) = two_devices_with_a_version(&directories).await;
    restore(&a, &version).await;
    sync(&a, &server).await;
    edit(&b, "note", |doc| flag(doc, "unsent")).await;
    let changes = sync(&b, &server).await;
    sync(&a, &server).await;

    assert!(changes.documents.iter().any(|note| note.replacement));
    for engine in [&a, &b] {
        assert_eq!(labels(&read(engine, "note").await), ["one"]);
        assert!(engine.store.lock().unwrap().outbox.is_empty());
    }
    let copies = recovered(&state);
    assert_eq!(copies.len(), 1);
    assert_eq!(labels(&copies[0]), ["one", "two", "unsent"]);
}

#[tokio::test]
async fn a_restore_saves_remote_edits_this_device_had_not_seen() {
    let directories = [TestDirectory::new(), TestDirectory::new()];
    let (_state, server, [a, b], version) = two_devices_with_a_version(&directories).await;
    edit(&b, "note", |doc| flag(doc, "unseen")).await;
    sync(&b, &server).await;
    restore(&a, &version).await;
    sync(&a, &server).await;
    sync(&b, &server).await;

    let expected: [&[&str]; 3] = [&["one"], &["one", "two"], &["one", "two", "unseen"]];
    for engine in [&a, &b] {
        assert_eq!(labels(&read(engine, "note").await), ["one"]);
        assert_eq!(saved_versions(engine), expected);
    }
}

#[tokio::test]
async fn a_remote_that_went_back_to_an_older_copy_gets_the_restored_one_again() {
    let directories = [TestDirectory::new(), TestDirectory::new()];
    let (state, server, [a, _], version) = two_devices_with_a_version(&directories).await;
    let mut old = v1(&state.lock().unwrap().files["note"]);
    restore(&a, &version).await;
    sync(&a, &server).await;
    // As when another device's slower upload lands last.
    flag(&mut old, "slow");
    {
        let mut remote = state.lock().unwrap();
        remote.files.insert("note".into(), old.encode());
        remote.head = "e".repeat(40);
    }

    assert!(sync(&a, &server).await.wake_remote);
    assert_eq!(labels(&read(&a, "note").await), ["one"]);
    sync(&a, &server).await;
    assert_eq!(labels(&state.lock().unwrap().files["note"]), ["one"]);
    assert!(saved_versions(&a).contains(&vec!["one".into(), "slow".into(), "two".into()]));
}

#[tokio::test]
async fn a_missed_edit_is_asked_for_when_a_peer_passes_on_what_it_synced() {
    let directories = [TestDirectory::new(), TestDirectory::new()];
    let (_state, server, [a, b], _) = two_devices_with_a_version(&directories).await;
    let third = TestDirectory::new();
    let c = third.engine(true);
    sync(&c, &server).await;
    let mut pulled = Vec::new();
    for label in ["lost", "passed on"] {
        edit(&a, "note", |doc| flag(doc, label)).await;
        sync(&a, &server).await;
        pulled = sent(&sync(&b, &server).await);
    }
    let (_, asked) = c.receive("note", &pulled).await.unwrap().unwrap();
    assert_eq!(asked.len(), 1);
}

/// Restores a version while a sync brings one that the other device restored later.
async fn restore_during_a_sync() -> (
    [TestDirectory; 2],
    Arc<Mutex<GitHubFixture>>,
    TestServer,
    [Arc<RepositoryEngine>; 2],
    Value,
) {
    let directories = [TestDirectory::new(), TestDirectory::new()];
    let (state, server, [a, b], version) = two_devices_with_a_version(&directories).await;
    restore(&b, &version).await;
    edit(&b, "note", |doc| flag(doc, "between")).await;
    restore(&b, &version).await;
    edit(&b, "note", |doc| flag(doc, "theirs")).await;
    sync(&b, &server).await;

    // The upload is paused after the plan has seen what the other device restored.
    seed(&a, "other", "myelin", note(&["other"])).await;
    server.pause_blob.store(true, Ordering::SeqCst);
    let (syncing, endpoints) = (a.clone(), server.endpoints.clone());
    let running = tokio::spawn(async move { syncing.cycle(github_source(), &endpoints).await });
    let paused = server.paused.notified();
    tokio::time::timeout(std::time::Duration::from_secs(10), paused)
        .await
        .unwrap();
    restore(&a, &version).await;
    edit(&a, "note", |doc| flag(doc, "mine")).await;
    server.resume.notify_one();
    running.await.unwrap().unwrap();
    (directories, state, server, [a, b], version)
}

#[tokio::test]
async fn a_restore_during_a_sync_saves_what_the_sync_brought_when_restored_again() {
    let (_directories, _state, server, [a, _], version) = restore_during_a_sync().await;
    // The other device restored twice, so the third one here is the latest.
    restore(&a, &version).await;
    restore(&a, &version).await;
    sync(&a, &server).await;
    assert_eq!(labels(&read(&a, "note").await), ["one"]);
    assert!(saved_versions(&a).contains(&vec!["one".into(), "theirs".into()]));
}

#[tokio::test]
async fn a_restore_during_a_sync_that_brings_a_later_one_gives_way_to_it() {
    let (_directories, state, server, [a, b], _) = restore_during_a_sync().await;
    sync(&a, &server).await;
    edit(&a, "note", |doc| flag(doc, "after")).await;
    sync(&a, &server).await;
    sync(&b, &server).await;

    for engine in [&a, &b] {
        assert_eq!(
            labels(&read(engine, "note").await),
            ["after", "one", "theirs"]
        );
        assert!(engine.store.lock().unwrap().outbox.is_empty());
    }
    let copies: Vec<_> = recovered(&state).iter().map(|copy| labels(copy)).collect();
    assert_eq!(copies, [["mine", "one"]]);
}

#[tokio::test]
async fn restoring_over_a_damaged_note_keeps_the_copy_the_remote_has() {
    let directories = [TestDirectory::new(), TestDirectory::new()];
    let (state, server, [a, b], version) = two_devices_with_a_version(&directories).await;
    edit(&b, "note", |doc| flag(doc, "unseen")).await;
    sync(&b, &server).await;
    a.checkpoint_pending().await.unwrap();
    drop(a);
    let damaged = [&note(&[])[..8], b"damaged"].concat();
    fs::write(directories[0].0.join("data/files/note.myelin"), &damaged).unwrap();
    let a = directories[0].engine(true);
    sync(&a, &server).await;
    assert_eq!(a.status().await.skipped_notes.len(), 1);

    restore(&a, &version).await;
    sync(&a, &server).await;
    sync(&b, &server).await;

    assert_eq!(labels(&read(&b, "note").await), ["one"]);
    assert!(a.status().await.skipped_notes.is_empty());
    assert!(a.store.lock().unwrap().outbox.is_empty());
    let published = state.lock().unwrap().files.clone();
    assert!(published.values().any(|bytes| *bytes == damaged));
    let unseen = |bytes: &Vec<u8>| {
        Document::load(bytes).is_ok() && labels(bytes) == ["one", "two", "unseen"]
    };
    assert!(published.values().any(unseen));
}

/// A restore that replaces edits it had not seen is cut off after `uploads` files, then finishes.
/// False when nothing was cut off.
async fn interrupted_drive_restore(uploads: usize) -> bool {
    let mut remote = DriveFixture::new();
    remote.set_manifest(&manifest_with("note", "myelin"));
    remote.files.retain(|file| file.id != "canvas-entry");
    remote.files.push(DriveFile {
        id: "note-entry".into(),
        parent: "files-folder".into(),
        name: "note.myelin".into(),
        revision: "note-r1".into(),
        app_properties: HashMap::new(),
        bytes: note(&["one"]),
    });
    let state = Arc::new(Mutex::new(remote));
    let left = Arc::new(AtomicUsize::new(usize::MAX));
    let (drive, budget) = (state.clone(), left.clone());
    let server = TestServer::new(move |request| {
        if request.method != "GET" && budget.fetch_sub(1, Ordering::SeqCst) == 0 {
            return (400, b"interrupted upload".to_vec());
        }
        drive.lock().unwrap().handle(request)
    })
    .await;
    let directories = [TestDirectory::new(), TestDirectory::new()];
    let [a, b] = directories
        .each_ref()
        .map(|directory| directory.engine(true));
    let cycle = |engine: &Arc<RepositoryEngine>| {
        let (engine, endpoints) = (engine.clone(), server.endpoints.clone());
        async move { engine.cycle(drive_source(), &endpoints).await }
    };
    cycle(&a).await.unwrap();
    let version = capture_version(&a, "note", true).await;
    cycle(&a).await.unwrap();
    cycle(&b).await.unwrap();
    edit(&b, "note", |doc| flag(doc, "unseen")).await;
    cycle(&b).await.unwrap();
    edit(&a, "note", |doc| flag(doc, "two")).await;
    restore(&a, &version).await;

    left.store(uploads, Ordering::SeqCst);
    let interrupted = cycle(&a).await.is_err();
    left.store(usize::MAX, Ordering::SeqCst);
    for engine in [&a, &b, &a] {
        cycle(engine).await.unwrap();
    }
    for engine in [&a, &b] {
        assert_eq!(labels(&read(engine, "note").await), ["one"]);
        let versions = saved_versions(engine);
        assert!(
            versions.contains(&vec!["one".into(), "unseen".into()]),
            "cut off after {uploads}: {versions:?}"
        );
    }
    interrupted
}

#[tokio::test]
async fn a_restore_interrupted_at_any_upload_to_google_drive_keeps_what_it_replaced() {
    let mut uploads = 0;
    while interrupted_drive_restore(uploads).await {
        uploads += 1;
    }
    assert!(uploads > 3, "{uploads}");
}

#[tokio::test]
async fn an_edit_google_drive_lost_to_a_concurrent_upload_is_sent_again() {
    for deletes in [false, true] {
        edit_lost_to_a_concurrent_upload(deletes).await;
    }
}

async fn edit_lost_to_a_concurrent_upload(deletes: bool) {
    let state = Arc::new(Mutex::new(DriveFixture::new()));
    let remote = state.clone();
    let server = TestServer::new(move |request| remote.lock().unwrap().handle(request)).await;
    let directories = [TestDirectory::new(), TestDirectory::new()];
    let [a, b] = [directories[0].engine(true), directories[1].engine(true)];
    let cycle = |engine: Arc<RepositoryEngine>| {
        let endpoints = server.endpoints.clone();
        async move { engine.cycle(drive_source(), &endpoints).await.unwrap() }
    };
    let uploads = || {
        let requests = std::mem::take(&mut *server.requests.lock().unwrap());
        let writes = requests.iter().filter(|request| request.method != "GET");
        writes.count()
    };
    let published = || {
        let remote = state.lock().unwrap();
        let file = remote.files.iter().find(|file| file.name == "note.myelin");
        labels(&file.unwrap().bytes)
    };
    cycle(a.clone()).await;
    seed(&a, "note", "myelin", note(&["base"])).await;
    cycle(a.clone()).await;
    cycle(b.clone()).await;
    edit(&a, "note", |doc| flag(doc, "a")).await;
    let merged: &[&str] = if deletes { &["a"] } else { &["a", "b", "base"] };
    edit(&b, "note", |doc| {
        if deletes {
            let base = doc.flag_blocks().next().unwrap().0;
            doc.remove_block(base);
        } else {
            flag(doc, "b");
        }
    })
    .await;

    // Both pass Drive's revision check before either writes: A's upload replaces B's.
    let before = state.lock().unwrap().files.clone();
    cycle(b.clone()).await;
    state.lock().unwrap().files = before;
    cycle(a.clone()).await;
    assert_eq!(published(), ["a", "base"]);
    assert!(a.store.lock().unwrap().outbox.is_empty());
    assert!(b.store.lock().unwrap().outbox.is_empty());

    cycle(b.clone()).await;
    cycle(b.clone()).await;
    assert_eq!(published(), merged);
    cycle(a.clone()).await;
    assert_eq!(labels(&read(&a, "note").await), merged);

    uploads();
    for engine in [&a, &b, &a, &b] {
        cycle(engine.clone()).await;
        assert!(engine.store.lock().unwrap().outbox.is_empty());
    }
    assert_eq!(uploads(), 0);
}

#[tokio::test]
async fn a_damaged_note_with_unsent_edits_that_was_deleted_elsewhere_holds_up_nothing() {
    for (way_out, pending_update) in [
        ("put back", false),
        ("put back", true),
        ("delete", false),
        ("delete", true),
        ("restore", false),
    ] {
        let case = format!("{way_out}, pending update: {pending_update}");
        let directories = [TestDirectory::new(), TestDirectory::new()];
        let (state, server, [a, b], version) = two_devices_with_a_version(&directories).await;
        seed(&a, "other", "myelin", note(&["here"])).await;
        sync(&a, &server).await;
        sync(&b, &server).await;

        edit(&b, "note", |doc| flag(doc, "unsent")).await;
        let mut b = b;
        let file = directories[1].0.join("data/files/note.myelin");
        let updates = directories[1].0.join("data/.native-updates/note");
        let hurt = if pending_update {
            let update = fs::read_dir(&updates).unwrap().next().unwrap();
            update.unwrap().path()
        } else {
            // Reopening folds the edit into the file.
            drop(b);
            b = directories[1].engine(true);
            file.clone()
        };
        let intact = fs::read(&hurt).unwrap();
        let damaged = [&intact[..8], &[0xff; 64]].concat();
        fs::write(&hurt, &damaged).unwrap();
        // The app has not held the note since its file was damaged.
        drop(b);
        let b = directories[1].engine(true);

        delete_node(&a, "note").await;
        sync(&a, &server).await;
        edit(&a, "other", |doc| flag(doc, "there")).await;
        sync(&a, &server).await;

        for _ in 0..2 {
            sync(&b, &server).await;
            assert_eq!(
                labels(&read(&b, "other").await),
                ["here", "there"],
                "{case}"
            );
            assert_eq!(fs::read(&hurt).unwrap(), damaged, "{case}");
            let skipped = b.status().await.skipped_notes;
            assert!(skipped.contains_key("note"), "{case}: {skipped:?}");
        }

        match way_out {
            "put back" => fs::write(&hurt, &intact).unwrap(),
            "delete" => delete_node(&b, "note").await,
            _ => {
                restore(&b, &version).await;
            }
        }
        sync(&b, &server).await;
        sync(&b, &server).await;

        assert!(b.status().await.skipped_notes.is_empty(), "{case}");
        assert!(b.store.lock().unwrap().outbox.is_empty(), "{case}");
        let recovered: Vec<_> = (state.lock().unwrap().files.iter())
            .filter(|(id, _)| id.starts_with("conflict-"))
            .map(|(_, bytes)| labels(bytes))
            .collect();
        let expected: &[&[&str]] = match way_out {
            "put back" => &[&["one", "two", "unsent"]],
            "delete" => &[],
            _ => &[&["one"]],
        };
        assert_eq!(recovered, expected, "{case}");
    }
}
