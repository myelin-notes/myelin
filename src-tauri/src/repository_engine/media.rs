use crate::repository_metadata::{Node, NodeKind};
use serde_json::json;
use sha2::{Digest, Sha256};
use yrs::{
    block::{HAS_ORIGIN, HAS_PARENT_SUB, HAS_RIGHT_ORIGIN},
    encoding::read::{Cursor, Error, Read},
    Any,
};

const FILE_TYPE: &str = "media";
const REFERENCE_PREFIX: &[u8] = b"\0myelin-media:";
const HASH_LENGTH: usize = 64;

/// The media this update of a canvas from before version 1 points at. An error means it could not be
/// fully read, so the caller cannot conclude that anything is unreferenced.
pub(super) fn references(update: &[u8]) -> Result<Vec<String>, Error> {
    let mut found = Vec::new();
    visit_bytes(update, |bytes| {
        found.extend(reference_hash(bytes).map(str::to_owned));
    })?;
    Ok(found)
}

/// A hidden node for a media file. Its fixed timestamps keep the sidecar identical on every device,
/// so two devices adding the same bytes never conflict.
pub(super) fn node(hash: &str, byte_length: usize) -> Node {
    Node {
        id: hash.into(),
        name: hash.into(),
        kind: NodeKind::File,
        file_type: Some(FILE_TYPE.into()),
        parent_id: None,
        tags: Vec::new(),
        created_at: 0.into(),
        modified_at: 0.into(),
        system: Some(json!({ "kind": "media", "byteLength": byte_length })),
        color: None,
        extra: Default::default(),
    }
}

pub(super) fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

fn reference_hash(bytes: &[u8]) -> Option<&str> {
    let hash = bytes.strip_prefix(REFERENCE_PREFIX)?;
    (hash.len() == HASH_LENGTH
        && hash
            .iter()
            .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f')))
    .then(|| std::str::from_utf8(hash).ok())
    .flatten()
}

fn skip_id(cursor: &mut Cursor) -> Result<(), Error> {
    cursor.read_var::<u64>()?;
    cursor.read_var::<u32>()?;
    Ok(())
}

// yrs keeps its decoded blocks private, so this walks the Yjs v1 update format directly.
fn visit_bytes(update: &[u8], mut visit: impl FnMut(&[u8])) -> Result<(), Error> {
    let mut cursor = Cursor::new(update);
    let clients: u32 = cursor.read_var()?;
    for _ in 0..clients {
        let structs: u32 = cursor.read_var()?;
        skip_id(&mut cursor)?;
        for _ in 0..structs {
            let info = cursor.read_u8()?;
            // GC and skip structs carry only a length.
            if info == 0 || info == 10 {
                cursor.read_var::<u32>()?;
                continue;
            }
            if info & HAS_ORIGIN != 0 {
                skip_id(&mut cursor)?;
            }
            if info & HAS_RIGHT_ORIGIN != 0 {
                skip_id(&mut cursor)?;
            }
            if info & (HAS_ORIGIN | HAS_RIGHT_ORIGIN) == 0 {
                if cursor.read_var::<u32>()? == 1 {
                    cursor.read_buf()?;
                } else {
                    skip_id(&mut cursor)?;
                }
                if info & HAS_PARENT_SUB != 0 {
                    cursor.read_buf()?;
                }
            }
            match info & 0b1111 {
                // Deleted
                1 => {
                    cursor.read_var::<u32>()?;
                }
                // Binary
                3 => visit(cursor.read_buf()?),
                // String, embed
                4 | 5 => {
                    cursor.read_buf()?;
                }
                // Format
                6 => {
                    cursor.read_buf()?;
                    cursor.read_buf()?;
                }
                // Type
                7 => match cursor.read_u8()? {
                    0 | 1 | 2 | 4 | 6 | 15 => {}
                    3 => {
                        cursor.read_buf()?;
                    }
                    _ => return Err(Error::UnexpectedValue),
                },
                // Any: the form yrs writes for byte values
                8 => {
                    let values: u32 = cursor.read_var()?;
                    for _ in 0..values {
                        if let Any::Buffer(bytes) = Any::decode(&mut cursor)? {
                            visit(&bytes);
                        }
                    }
                }
                // JSON, sub-documents and moves are never written by Myelin.
                _ => return Err(Error::UnexpectedValue),
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::{engine::general_purpose::STANDARD, Engine};
    use serde_json::Value;
    use yrs::{Array, Doc, Map, MapPrelim, ReadTxn, StateVector, Transact};

    fn reference(hash: &str) -> Vec<u8> {
        [REFERENCE_PREFIX, hash.as_bytes()].concat()
    }

    // Written by Yjs, which stores bytes in another form than yrs. Its two elements hold the same
    // 2048 bytes, which become references here.
    fn yjs_document(hash: &str) -> Vec<u8> {
        let fixture: Value = serde_json::from_str(include_str!("fixtures/yjs-media.json")).unwrap();
        let mut document = STANDARD
            .decode(fixture["document"].as_str().unwrap())
            .unwrap();
        let mut held = Vec::new();
        visit_bytes(&document, |bytes| held.push(bytes.to_vec())).unwrap();
        held.retain(|bytes| bytes.len() == 2048);
        assert_eq!(held.len(), 2);
        let old = [&[0x80, 0x10], held[0].as_slice()].concat();
        let new = [&[78], reference(hash).as_slice()].concat();
        while let Some(at) = document.windows(old.len()).position(|part| part == old) {
            document.splice(at..at + old.len(), new.iter().copied());
        }
        document
    }

    #[test]
    fn references_are_found_in_documents_from_yjs_and_from_yrs() {
        let hash = "a".repeat(HASH_LENGTH);
        assert_eq!(
            references(&yjs_document(&hash)).unwrap(),
            [hash.clone(), hash.clone()]
        );

        let doc = Doc::new();
        let elements = doc.get_or_insert_array("elements");
        let mut txn = doc.transact_mut();
        let element = elements.push_back(&mut txn, MapPrelim::default());
        element.insert(&mut txn, "imageData", Any::Buffer(reference(&hash).into()));
        element.insert(&mut txn, "small", Any::Buffer(vec![7; 16].into()));
        let update = txn.encode_state_as_update_v1(&StateVector::default());
        assert_eq!(references(&update).unwrap(), [hash]);
    }

    #[test]
    fn references_with_an_invalid_hash_are_not_read() {
        for hash in [
            "../../secret".to_owned(),
            "A".repeat(HASH_LENGTH),
            "a".repeat(HASH_LENGTH + 1),
        ] {
            assert_eq!(reference_hash(&reference(&hash)), None);
        }
        assert!(reference_hash(&reference(&"a".repeat(HASH_LENGTH))).is_some());
    }

    #[test]
    fn a_document_that_cannot_be_read_to_its_end_is_an_error() {
        let document = yjs_document(&"a".repeat(HASH_LENGTH));
        for broken in [&document[..document.len() / 2], &[0xff; 2048][..], &[][..]] {
            assert!(references(broken).is_err());
        }
    }
}
