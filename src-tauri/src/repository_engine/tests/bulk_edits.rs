use super::canvas_v1::{labels, note, v1};
use super::*;
use myelin_core::{
    block::{BlockKind, Page, Preset},
    doc::Document,
    node::{InlineObject, Kind, NodeData, Pos},
};

const DAMAGED: &[u8] = b"MYELIN\x01\x01damaged";

fn linking_note() -> Vec<u8> {
    let mut doc = Document::new();
    let layer = doc.add_layer();
    let kind = BlockKind::Page(Page::preset(Preset::A4));
    let page = doc
        .add_block(layer, [0.0, 0.0, 794.0, 1123.0], kind)
        .unwrap();
    doc.insert_node(page, 0, NodeData::plain(Kind::Para, ""))
        .unwrap();
    let link = InlineObject::NoteLink {
        title: "Old".into(),
        note_id: Some("target".into()),
        page_frame_id: None,
    };
    doc.insert_inline_object(page, Pos { node: 0, at: 0 }, link)
        .unwrap();
    doc.encode()
}

/// The repository reopened after the file of `damaged` was ruined while the app was closed.
async fn with_damaged_note(
    directory: &TestDirectory,
    notes: [(&str, Vec<u8>); 3],
    damaged: &str,
) -> Arc<RepositoryEngine> {
    let engine = directory.engine(false);
    for (id, bytes) in notes {
        seed(&engine, id, "myelin", bytes).await;
    }
    drop(engine);
    fs::write(
        directory.0.join(format!("data/files/{damaged}.myelin")),
        DAMAGED,
    )
    .unwrap();
    directory.engine(false)
}

#[tokio::test]
async fn a_rename_leaves_out_an_unreadable_note_names_it_and_renames_the_rest() {
    let directory = TestDirectory::new();
    let notes = [
        ("first", linking_note()),
        ("damaged", linking_note()),
        ("last", linking_note()),
    ];
    let engine = with_damaged_note(&directory, notes, "damaged").await;

    let (result, changes) = engine
        .operate(RepositoryOperation::RenameReferences {
            source_ids: vec!["first".into(), "damaged".into(), "last".into()],
            target_id: "target".into(),
            new_name: "New".into(),
            reference_kind: references::ReferenceKind::Note,
        })
        .await
        .unwrap();

    assert_eq!(
        result,
        json!({"sourceCount": 2, "linkCount": 2, "skippedNotes": ["damaged.myelin"]})
    );
    assert_eq!(changes.changed, ["first", "last"]);
    drop(engine);
    let engine = directory.engine(false);
    for id in ["first", "last"] {
        let links = document::links(&document::decode(&read(&engine, id).await).unwrap());
        assert_eq!(links[0]["title"], "New");
    }
    let damaged = fs::read(directory.0.join("data/files/damaged.myelin")).unwrap();
    assert_eq!(damaged, DAMAGED);
}

#[tokio::test]
async fn a_flag_edit_leaves_out_an_unreadable_note_names_it_and_edits_the_rest() {
    let directory = TestDirectory::new();
    let notes = [
        ("first", note(&["a"])),
        ("damaged", note(&["b"])),
        ("last", note(&["c"])),
    ];
    let flags: HashMap<String, HashSet<String>> = notes
        .iter()
        .map(|(id, bytes)| {
            let flag = v1(bytes).flag_blocks().next().unwrap().0.to_string();
            ((*id).into(), HashSet::from([flag]))
        })
        .collect();
    let engine = with_damaged_note(&directory, notes, "damaged").await;

    let (result, _) = engine
        .operate(RepositoryOperation::EditFlags {
            flag_ids: flags,
            edit: flags::FlagEdit::Remove,
        })
        .await
        .unwrap();

    assert_eq!(result, json!({"skippedNotes": ["damaged.myelin"]}));
    drop(engine);
    let engine = directory.engine(false);
    for id in ["first", "last"] {
        assert!(labels(&read(&engine, id).await).is_empty());
    }
    let damaged = fs::read(directory.0.join("data/files/damaged.myelin")).unwrap();
    assert_eq!(damaged, DAMAGED);
}
