use super::canvas_v1::{add_picture, github, note, sync, v1};
use super::*;

const PICTURE: [u8; 4096] = [7; 4096];
const DAMAGE: [u8; 100] = [0; 100];

type Remote = Arc<Mutex<GitHubFixture>>;

fn hash() -> String {
    super::media::hash(&PICTURE)
}

fn path(directory: &TestDirectory) -> PathBuf {
    directory.0.join(format!("data/files/{}.media", hash()))
}

fn picture_note() -> Vec<u8> {
    let mut document = v1(&note(&[]));
    document.add_layer();
    add_picture(&mut document, &PICTURE);
    document.encode()
}

async fn load(engine: &RepositoryEngine) -> Vec<u8> {
    engine.load_media(hash()).await.unwrap()
}

fn put(engine: &RepositoryEngine) {
    engine.store.lock().unwrap().put_media(&PICTURE).unwrap();
}

/// Two synced devices with two notes that show the same picture.
async fn devices(
    directories: &[TestDirectory; 2],
) -> (Remote, TestServer, [Arc<RepositoryEngine>; 2]) {
    let manifest = manifest_with("canvas", "mcanvas");
    let files = HashMap::from([("canvas".into(), fixture_bytes("baseUpdate"))]);
    let (state, server) = github(manifest, files).await;
    let [first, second] = [directories[0].engine(true), directories[1].engine(true)];
    sync(&first, &server).await;
    put(&first);
    seed(&first, "one", "myelin", picture_note()).await;
    seed(&first, "two", "myelin", picture_note()).await;
    sync(&first, &server).await;
    sync(&second, &server).await;
    assert_eq!(state.lock().unwrap().files[&hash()], PICTURE);
    (state, server, [first, second])
}

/// Changes the picture on the remote as something other than Myelin would.
fn break_remote(state: &Remote, bytes: Option<&[u8]>) {
    let mut remote = state.lock().unwrap();
    match bytes {
        Some(bytes) => remote.files.insert(hash(), bytes.to_vec()),
        None => remote.files.remove(&hash()),
    };
    remote.head = "d".repeat(40);
}

/// How often the picture was sent since the last call.
fn uploads(server: &TestServer) -> usize {
    let requests = std::mem::take(&mut *server.requests.lock().unwrap());
    let content = STANDARD.encode(PICTURE);
    requests
        .iter()
        .filter(|request| request.method == "POST" && request.path.ends_with("/git/blobs"))
        .filter(|request| String::from_utf8_lossy(&request.body).contains(&content))
        .count()
}

fn settled(engine: &RepositoryEngine) {
    assert!(engine.store.lock().unwrap().outbox.is_empty());
}

#[tokio::test]
async fn a_good_local_copy_repairs_a_missing_or_damaged_remote_one() {
    for damage in [None, Some(&DAMAGE[..])] {
        let directories = [TestDirectory::new(), TestDirectory::new()];
        let (state, server, [first, _]) = devices(&directories).await;
        break_remote(&state, damage);
        uploads(&server);

        sync(&first, &server).await;
        assert_eq!(
            fs::read(path(&directories[0])).unwrap(),
            PICTURE,
            "{damage:?}"
        );
        sync(&first, &server).await;

        assert_eq!(state.lock().unwrap().files.get(&hash()).unwrap(), &PICTURE);
        assert_eq!(uploads(&server), 1, "{damage:?}");
        settled(&first);
        sync(&first, &server).await;
        assert_eq!(uploads(&server), 0, "{damage:?}");
    }
}

#[tokio::test]
async fn a_missing_remote_file_does_not_keep_a_new_device_from_syncing() {
    for damage in [None, Some(&DAMAGE[..])] {
        let directories = [TestDirectory::new(), TestDirectory::new()];
        let (state, server, [first, _]) = devices(&directories).await;
        break_remote(&state, damage);
        let new = TestDirectory::new();
        let third = new.engine(true);

        sync(&third, &server).await;
        assert!(read(&third, "one").await.len() > 8);
        assert_eq!(load(&third).await, Vec::<u8>::new(), "{damage:?}");

        // Repaired by a device that has it, the picture reaches this one too.
        sync(&first, &server).await;
        sync(&first, &server).await;
        sync(&third, &server).await;
        assert_eq!(load(&third).await, PICTURE, "{damage:?}");
    }
}

#[tokio::test]
async fn adding_damaged_media_again_uploads_it_only_if_the_remote_lacks_it() {
    for remote_damaged in [false, true] {
        let directories = [TestDirectory::new(), TestDirectory::new()];
        let (state, server, [first, _]) = devices(&directories).await;
        // Written in place, which damages the cached remote copy linked to it as well.
        fs::write(path(&directories[0]), DAMAGE).unwrap();
        if remote_damaged {
            state.lock().unwrap().files.insert(hash(), DAMAGE.to_vec());
        }
        uploads(&server);

        put(&first);
        drop(first);
        let first = directories[0].engine(true);
        sync(&first, &server).await;

        assert_eq!(uploads(&server), usize::from(remote_damaged));
        assert_eq!(state.lock().unwrap().files[&hash()], PICTURE);
        assert_eq!(fs::read(path(&directories[0])).unwrap(), PICTURE);
        settled(&first);
    }
}

#[tokio::test]
async fn adding_media_that_is_already_stored_uploads_nothing() {
    let directories = [TestDirectory::new(), TestDirectory::new()];
    let (_state, server, [first, _]) = devices(&directories).await;
    uploads(&server);

    put(&first);
    settled(&first);
    sync(&first, &server).await;

    assert_eq!(uploads(&server), 0);
}

#[tokio::test]
async fn missing_or_damaged_local_media_comes_back_from_the_remote() {
    for damage in ["removed", "written in place", "removed, then reopened"] {
        let directories = [TestDirectory::new(), TestDirectory::new()];
        let (state, server, [_, mut second]) = devices(&directories).await;
        let file = path(&directories[1]);
        if damage == "written in place" {
            let cached = fs::metadata(&file).unwrap();
            #[cfg(unix)]
            assert!(std::os::unix::fs::MetadataExt::nlink(&cached) > 1);
            fs::write(&file, DAMAGE).unwrap();
        } else {
            fs::remove_file(&file).unwrap();
        }
        if damage.ends_with("reopened") {
            drop(second);
            second = directories[1].engine(true);
        }
        uploads(&server);

        assert_eq!(load(&second).await, Vec::<u8>::new(), "{damage}");
        let changes = sync(&second, &server).await;

        assert!(changes.changed.contains(&hash()), "{damage}");
        assert_eq!(load(&second).await, PICTURE, "{damage}");
        assert_eq!(uploads(&server), 0, "{damage}");
        assert_eq!(state.lock().unwrap().files[&hash()], PICTURE);
        settled(&second);
        drop(second);
        let second = directories[1].engine(true);
        assert_eq!(load(&second).await, PICTURE, "{damage}");
    }
}

#[tokio::test]
async fn media_damaged_on_both_sides_is_fetched_once_and_not_on_every_sync() {
    let directories = [TestDirectory::new(), TestDirectory::new()];
    let (state, server, [_, second]) = devices(&directories).await;
    break_remote(&state, Some(&DAMAGE));
    sync(&second, &server).await;
    fs::write(path(&directories[1]), DAMAGE).unwrap();

    assert_eq!(load(&second).await, Vec::<u8>::new());
    sync(&second, &server).await;
    server.requests.lock().unwrap().clear();
    assert_eq!(load(&second).await, Vec::<u8>::new());
    sync(&second, &server).await;

    // The branch head and nothing else.
    assert_eq!(server.requests.lock().unwrap().len(), 1);
    assert_eq!(state.lock().unwrap().files[&hash()], DAMAGE);
    settled(&second);
}

#[tokio::test]
async fn damaged_media_that_is_waiting_for_upload_is_not_sent() {
    let manifest = manifest_with("canvas", "mcanvas");
    let files = HashMap::from([("canvas".into(), fixture_bytes("baseUpdate"))]);
    let (state, server) = github(manifest, files).await;
    let directory = TestDirectory::new();
    let engine = directory.engine(true);
    sync(&engine, &server).await;
    put(&engine);
    seed(&engine, "one", "myelin", picture_note()).await;
    fs::write(path(&directory), DAMAGE).unwrap();

    sync(&engine, &server).await;
    sync(&engine, &server).await;
    assert!(!state.lock().unwrap().files.contains_key(&hash()));

    put(&engine);
    sync(&engine, &server).await;
    assert_eq!(state.lock().unwrap().files[&hash()], PICTURE);
    settled(&engine);
}

async fn drive_library(
    directory: &TestDirectory,
) -> (Arc<Mutex<DriveFixture>>, TestServer, Arc<RepositoryEngine>) {
    let state = Arc::new(Mutex::new(DriveFixture::new()));
    let remote = state.clone();
    let server = TestServer::new(move |request| remote.lock().unwrap().handle(request)).await;
    let engine = directory.engine(true);
    engine
        .cycle(drive_source(), &server.endpoints)
        .await
        .unwrap();
    put(&engine);
    seed(&engine, "one", "myelin", picture_note()).await;
    engine
        .cycle(drive_source(), &server.endpoints)
        .await
        .unwrap();
    (state, server, engine)
}

#[tokio::test]
async fn google_drive_gets_missing_or_damaged_media_again() {
    for missing in [true, false] {
        let directory = TestDirectory::new();
        let (state, server, engine) = drive_library(&directory).await;
        let name = format!("{}.media", hash());
        {
            let mut remote = state.lock().unwrap();
            if missing {
                remote.files.retain(|file| file.name != name);
            } else {
                let file = remote.files.iter_mut().find(|file| file.name == name);
                let file = file.unwrap();
                file.bytes = DAMAGE.to_vec();
                file.revision = "edited-elsewhere".into();
            }
        }

        for _ in 0..2 {
            engine
                .cycle(drive_source(), &server.endpoints)
                .await
                .unwrap();
        }

        let remote = state.lock().unwrap();
        let file = remote.files.iter().find(|file| file.name == name);
        assert_eq!(file.map(|file| &file.bytes[..]), Some(&PICTURE[..]));
        assert_eq!(fs::read(path(&directory)).unwrap(), PICTURE);
        settled(&engine);
    }
}
