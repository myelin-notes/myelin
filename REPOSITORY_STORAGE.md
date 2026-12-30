# Repository storage

Repository metadata lives in `files/<node-id>.meta.json`, including folders and version-history nodes. Content keeps an ID-based filename. Canvases are described in [Canvases](#canvases) and the files inside them in [Media](#media). The app reconstructs its in-memory library from these records; search indexes remain rebuildable caches.

JavaScript saves patches containing only affected nodes or repository settings. Local edits serialize and journal only dirty records; sync reuses unchanged sidecars in its cache. Read-only library snapshots still assemble the records in memory.

A live sidecar contains `version: 1`, `node`, `links`, and an optional `restoredFrom` deletion revision. A deletion replaces the sidecar with `version: 1`, `id`, `deleted: true`, and `deletionId`. Keep these tombstones: an offline client must not resurrect deleted IDs. A deletion wins over unsynced changes to the same file, which are dropped without a copy. Media is the exception: see [Cleanup](#cleanup).

`repository.json` stores repository-wide settings, with `version: 1`. Its `generation` changes after cloud uploads so readers can detect an overlapping sync. It contains no node listing. `manifest.json` is the constant marker `{"version":4}`: version 4 identifies sidecar storage, and omitting `nodes` makes older clients reject it. The library can be reconstructed when this marker is missing or corrupt.

## Location

Every repository has its own folder below the app's data folder:

| Repository | Folder |
|---|---|
| Local | `repositories/local` |
| GitHub | `repositories/github/<owner>__<repo>__<branch>` |
| Google Drive | `repositories/google-drive/<folder>` |

The web view passes an empty `storageRoot` for the local repository. Only `repository_bootstrap::local::resolve` turns that into a folder.

### Moving the local repository

Up to 0.4.7 the local repository was the data folder itself. The first open by a later version moves it, before anything reads or writes it:

- Only what the repository owns moves: `manifest.json`, `repository.json`, `outbox.json`, the `.native-*` state, `.before-version-1`, quarantined and legacy metadata, and from `files` the notes, media and files that have a record. Everything else in the data folder stays, including credentials, logs, unknown files and synced repositories. On Android, `files` is also the system's own folder.
- Files are renamed and never rewritten. Notes are not converted.
- The entries go to `repositories/.local-move/library`, which becomes `repositories/local` once all of them are there. `record.json` next to it lists them, so an interrupted move continues at the next start. `repositories/.local.lock` keeps two instances apart.
- A library that was opened but never used does not count as one. An empty `repositories/local` is kept as `repositories/.local-empty-<id>` when the old folder holds a library.
- If both places hold a library, neither is changed and the app names both folders. Move one of them elsewhere to continue. The same happens if an older version writes to the old place during a move.
- A manifest from before sidecars is refused. Myelin 0.3.7 is the last version that can upgrade it.

An older version opened afterwards does not see the moved library and starts an empty one in the old place.

## Canvases

A canvas is a version 1 document of `myelin-core`: the bytes `MYELIN`, `1`, `1`, then one update holding the whole document. The core reads and writes it, natively and as WebAssembly in the web view, and no other code should. Its record has the type `myelin`. Canvases from before version 1 have the type `mcanvas` and no header. The two formats never merge: every write, sync and live message is refused when the other side has the other format, and two version 1 documents without a common history are not merged either.

### Conversion

A library with old canvases asks the person to convert it and does not open them until then. Nothing converts without being asked.

- A local library converts note by note, stored versions included. Cancelling keeps what is done. A note edited meanwhile stays old until the next run.
- A synced library is converted once, by the first device that publishes. It converts what the remote holds and publishes the result together. The other devices follow it. Edits they had not uploaded are converted into a separate note named "(Recovered edits)".
- GitHub receives one commit. Google Drive cannot publish several files at once, so media and their records are uploaded before the notes that use them. Any device can finish an interrupted conversion.
- An old file replaced by a version 1 file is kept in `.before-version-1`, on this device only. An existing copy is never overwritten.
- A note that cannot be converted stays as it is and is named in the settings.

A note that cannot be read or merged is left out of a sync. Both copies stay as they are, its edits stay queued, and the app names it. If it was deleted elsewhere, it is deleted here too.

## Media

Files inside canvases are stored once as `files/<sha256>.media`, with a hidden node (`system.kind: "media"`) and a sidecar like any other file, so GitHub, Google Drive, first-time downloads and the journal need no special handling. The node is identical on every device (its ID is the hash and its timestamps are fixed), so two devices adding the same bytes cannot conflict.

Version 1 canvases name their media by hash and never contain it. The web view loads a file when an element shows it. Media is on disk before the document that names it. Live peers send only media that the shared note uses.

Old canvases hold media inline or, where an earlier version moved it out, as `\0myelin-media:` followed by the hash. Either is stored and synced as it is until conversion, which reads both.

Media that is missing, or does not match its hash, leaves the element broken and the reference in place. It appears once the media arrives. Loading it asks the next sync for the remote's copy, once while the app runs. Where the two copies differ, the one that matches its name wins and is written to the other side, and media the remote has lost does not stop sync. A `.myelin` file copied by hand out of the repository folder has no media with it; use an export instead.

### Cleanup

Media that no document or version points at is removed after 30 days. Removal is an ordinary deletion: the file goes away and a tombstone stays in its sidecar.

Each device times this for itself in `.native-media-unused.json`, so it causes no sync traffic. A device looks at most once a day, and only when it could know every reference: its last sync succeeded, nothing is pending, it is not in recovery, no note is left out of syncing, and it could read every stored document, unsaved update and file in `.before-version-1`. An unreadable document stops cleanup entirely. It scans files rather than metadata, so a document with quarantined metadata still protects its media.

A device can only see what has been synced, so another device may still need media it removes. Media therefore comes back in three ways, and always under its own ID:

- A device applying a removal first checks its own documents. If one still points at the media, it keeps the file and publishes it again.
- Uploading a document also uploads the media it names that the remote has removed.
- Writing the same bytes again recreates the media.

The tombstone's revision is recorded as `restoredFrom`, which is how other devices accept the restore. A device that applied the removal has a dangling reference until the media returns.

Two gaps remain, both narrow. Older app versions apply removals without checking their documents, which is the main reason for the 30-day wait. And media could be lost if a device starts using 30-day-unused media again, uploads that document in the moment another device removes the file, and then never syncs again.

## Automatic migration

Legacy decoding, schema conversion, and old journal replay are isolated in `src-tauri/src/repository_metadata/legacy.rs`. New repositories start in the sidecar format; bootstrap downloads never create a legacy manifest.

Local open first replays any legacy recovery journal, validates the legacy metadata, and preserves the original manifest as `manifest.legacy.json`. It journals the new records and writes the upgrade marker last. Interrupted migration resumes from that journal. Later writes journal only changed metadata and changed local sync state.

The first cloud sync migrates an existing repository even without local edits. GitHub publishes the sidecars, settings, backup, and marker in one commit. Google Drive stages complete metadata files while the legacy manifest remains authoritative, then publishes the settings and upgrade marker. Retries reuse staged files; records removed by an older client during an interrupted migration become tombstones. Content is uploaded before its metadata and deleted after its tombstone.

`manifest.legacy.json` is a metadata snapshot at migration time, not a backup of later edits or of all content bytes. It is preserved rather than updated. Every device using a migrated repository must run an app version supporting sidecars.

## Recovery

Malformed local records are moved to `metadata.corrupt.*.json`. Healthy notes remain usable, and children of missing folders appear at the root. Corrupt cloud metadata imports healthy records and retains cached content without uploading changes. A missing previously published sidecar is treated as a recovery problem; deletion requires a tombstone.

Sync pauses with a recovery message and a local `.native-recovery-error` file. To resume, close Myelin, repair the affected local and/or cloud records, remove that local recovery marker, and reopen. Preserve the quarantined files when repairing them. A corrupt upgrade marker alone is rebuilt automatically.
