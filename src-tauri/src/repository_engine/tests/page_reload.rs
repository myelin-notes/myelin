use super::*;

/// What a page holds once it has opened the repository and the note `name`.
async fn handle(
    engine: &Arc<RepositoryEngine>,
    window: &str,
    page: u64,
    name: &str,
) -> RepositoryHandle {
    engine.references.fetch_add(1, Ordering::SeqCst);
    let subscribe = RepositoryOperation::Subscribe {
        node_id: name.into(),
        session_id: name.into(),
    };
    engine.operate(subscribe).await.unwrap();
    RepositoryHandle {
        engine: engine.clone(),
        window: window.into(),
        page,
        notes: HashMap::from([(name.into(), HashSet::from([name.into()]))]),
        transfers: HashMap::new(),
    }
}

#[tokio::test]
async fn a_reloaded_page_releases_what_it_held_and_nothing_else() {
    let manager = RepositoryManager::default();
    let directory = TestDirectory::new();
    let engine = directory.engine(false);
    engine.references.store(0, Ordering::SeqCst);
    let open = |window, page, name| handle(&engine, window, page, name);
    manager.attach(open("main", 0, "old").await).await.ok();
    let other = manager.attach(open("other", 0, "other").await).await.ok();

    let page = manager.next_page("main");
    let new = manager.attach(open("main", page, "new").await).await.ok();
    // Asked for by the old page, and only ready now.
    let late = manager.attach(open("main", 0, "late").await).await;
    assert!(late.is_err(), "the old page was given a handle");
    manager
        .release_older::<tauri::Wry>(None, "main", page)
        .await;

    let handles: HashSet<String> = manager.handles.lock().await.keys().cloned().collect();
    assert_eq!(handles, HashSet::from([other.unwrap(), new.unwrap()]));
    let expected = HashSet::from(["other".to_owned(), "new".to_owned()]);
    let notes: HashSet<String> = engine.open_notes.lock().unwrap().keys().cloned().collect();
    assert_eq!(notes, expected);
    let store = engine.store.lock().unwrap();
    let kept: HashSet<String> = store.open_media.keys().cloned().collect();
    assert_eq!(kept, expected);
    assert_eq!(engine.references.load(Ordering::SeqCst), 2);
}
