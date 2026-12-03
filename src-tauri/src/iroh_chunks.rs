use std::{
    collections::HashMap,
    time::{Duration, Instant},
};

use bytes::Bytes;

/// First byte of a chunk frame. 1 and 2 are the message tags in `src/lib/sync/live/protocol.ts`;
/// builds without chunking ignore unknown tags.
const CHUNK_TAG: u8 = 3;
/// Tag, message id, then big-endian u32 index and count. The id also keeps equal chunks distinct,
/// since gossip drops any frame whose bytes it saw in the last 90s.
const HEADER_LEN: usize = 1 + 16 + 4 + 4;
pub const GOSSIP_MAX_MESSAGE_SIZE: usize = 4 * 1024 * 1024;
/// Leaves room for gossip's own envelope.
const MAX_UNSPLIT_SIZE: usize = GOSSIP_MAX_MESSAGE_SIZE - 1024;
const CHUNK_SIZE: usize = 1024 * 1024;
const MAX_MESSAGE_SIZE: usize = 128 * 1024 * 1024;
const MAX_CHUNKS: usize = MAX_MESSAGE_SIZE / CHUNK_SIZE;
const MAX_PARTIALS: usize = 4;
const PARTIAL_TIMEOUT: Duration = Duration::from_secs(60);

/// Splits a message into gossip-sized frames; one that already fits is returned unchanged.
pub fn split(data: Vec<u8>) -> Result<Vec<Bytes>, String> {
    if data.len() <= MAX_UNSPLIT_SIZE {
        return Ok(vec![Bytes::from(data)]);
    }
    if data.len() > MAX_MESSAGE_SIZE {
        return Err(format!(
            "Message of {} bytes exceeds the {MAX_MESSAGE_SIZE}-byte live sync limit",
            data.len()
        ));
    }
    let id = uuid::Uuid::new_v4();
    let count = data.len().div_ceil(CHUNK_SIZE) as u32;
    Ok(data
        .chunks(CHUNK_SIZE)
        .enumerate()
        .map(|(index, chunk)| {
            let mut frame = Vec::with_capacity(HEADER_LEN + chunk.len());
            frame.push(CHUNK_TAG);
            frame.extend_from_slice(id.as_bytes());
            frame.extend_from_slice(&(index as u32).to_be_bytes());
            frame.extend_from_slice(&count.to_be_bytes());
            frame.extend_from_slice(chunk);
            Bytes::from(frame)
        })
        .collect())
}

struct Partial {
    parts: Vec<Option<Bytes>>,
    missing: usize,
    last_seen: Instant,
}

#[derive(Default)]
pub struct Reassembler {
    partials: HashMap<[u8; 16], Partial>,
}

impl Reassembler {
    /// Returns the complete message, or `None` while chunks are outstanding or if the frame is bad.
    pub fn push(&mut self, frame: Bytes) -> Option<Vec<u8>> {
        self.push_at(frame, Instant::now())
    }

    fn push_at(&mut self, frame: Bytes, now: Instant) -> Option<Vec<u8>> {
        if frame.first() != Some(&CHUNK_TAG) {
            return Some(frame.to_vec());
        }
        if frame.len() <= HEADER_LEN || frame.len() > HEADER_LEN + CHUNK_SIZE {
            return None;
        }
        let id: [u8; 16] = frame[1..17].try_into().ok()?;
        let index = u32::from_be_bytes(frame[17..21].try_into().ok()?) as usize;
        let count = u32::from_be_bytes(frame[21..25].try_into().ok()?) as usize;
        if count > MAX_CHUNKS || index >= count {
            return None;
        }

        self.partials
            .retain(|_, partial| now.duration_since(partial.last_seen) < PARTIAL_TIMEOUT);
        if !self.partials.contains_key(&id) && self.partials.len() == MAX_PARTIALS {
            let stalest = *self.partials.iter().min_by_key(|(_, p)| p.last_seen)?.0;
            self.partials.remove(&stalest);
        }
        let partial = self.partials.entry(id).or_insert_with(|| Partial {
            parts: vec![None; count],
            missing: count,
            last_seen: now,
        });
        if partial.parts.len() != count {
            return None;
        }
        partial.last_seen = now;
        if partial.parts[index].is_none() {
            partial.parts[index] = Some(frame.slice(HEADER_LEN..));
            partial.missing -= 1;
        }
        if partial.missing > 0 {
            return None;
        }
        let partial = self.partials.remove(&id)?;
        let parts: Vec<Bytes> = partial.parts.into_iter().flatten().collect();
        Some(parts.concat())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn message(len: usize, seed: usize) -> Vec<u8> {
        let mut data: Vec<u8> = (0..len).map(|i| ((i + seed) % 251) as u8).collect();
        data[0] = 1;
        data
    }

    #[test]
    fn interleaved_out_of_order_messages_round_trip() {
        let (a, b) = (message(9_000_001, 0), message(5_000_000, 7));
        let mut frames_a = split(a.clone()).unwrap();
        let frames_b = split(b.clone()).unwrap();
        assert!(frames_a.iter().all(|f| f.len() <= MAX_UNSPLIT_SIZE));
        frames_a.reverse();

        let mut reassembler = Reassembler::default();
        let mut received = Vec::new();
        for i in 0..frames_a.len().max(frames_b.len()) {
            for frames in [&frames_a, &frames_b] {
                if let Some(frame) = frames.get(i) {
                    received.extend(reassembler.push(frame.clone()));
                }
            }
        }
        assert!(received == vec![b, a]);
    }

    #[test]
    fn messages_that_fit_stay_readable_by_builds_without_chunking() {
        let data = message(MAX_UNSPLIT_SIZE, 0);
        assert!(split(data.clone()).unwrap() == vec![Bytes::from(data)]);
    }

    #[test]
    fn identical_resends_have_distinct_frames() {
        let data = message(5_000_000, 0);
        assert!(split(data.clone()).unwrap()[0] != split(data).unwrap()[0]);
    }

    #[test]
    fn abandoned_messages_are_evicted() {
        let mut reassembler = Reassembler::default();
        let now = Instant::now();
        for seed in 0..MAX_PARTIALS + 3 {
            let frame = split(message(5_000_000, seed)).unwrap().remove(0);
            reassembler.push_at(frame, now);
        }
        assert_eq!(reassembler.partials.len(), MAX_PARTIALS);
        let frame = split(message(5_000_000, 0)).unwrap().remove(0);
        reassembler.push_at(frame, now + PARTIAL_TIMEOUT);
        assert_eq!(reassembler.partials.len(), 1);
    }

    #[test]
    fn rejects_malformed_frames_and_oversized_messages() {
        let mut huge_count = vec![CHUNK_TAG; HEADER_LEN + 1];
        huge_count[21..25].copy_from_slice(&u32::MAX.to_be_bytes());
        let mut reassembler = Reassembler::default();
        assert!(reassembler.push(Bytes::from(huge_count)).is_none());
        assert!(reassembler.push(Bytes::from(vec![CHUNK_TAG])).is_none());
        assert!(reassembler.partials.is_empty());
        assert!(split(vec![1; MAX_MESSAGE_SIZE + 1]).is_err());
    }
}
