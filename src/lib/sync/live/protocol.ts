import type { PeerMode } from '@myelin/editor/sync/live/peers';

// The native process sends and receives the document itself under other tags.
const PEER_TAG = 0x02;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export type { PeerMode };
export type PeerMessageKind = 'hello' | 'heartbeat' | 'left';

export interface PeerControlMessage {
  peerId: string;
  kind: PeerMessageKind;
  mode: PeerMode;
}

function isPeerMessageKind(value: unknown): value is PeerMessageKind {
  return value === 'hello' || value === 'heartbeat' || value === 'left';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function decodePeerMessage(bytes: Uint8Array): PeerControlMessage | null {
  try {
    const raw = JSON.parse(textDecoder.decode(bytes));
    if (!isRecord(raw)) {
      return null;
    }

    const peerId =
      typeof raw.peerId === 'string' ? raw.peerId.trim() : undefined;
    const kind = raw.kind;

    if (!peerId || !isPeerMessageKind(kind)) {
      return null;
    }

    return {
      peerId,
      kind,
      // Older peers may send a guest mode; every peer is an owner device now.
      mode: 'owner-device',
    };
  } catch {
    return null;
  }
}

export function encodeMessage(message: PeerControlMessage): Uint8Array {
  const payload = textEncoder.encode(
    JSON.stringify({
      ...message,
      // iroh-gossip drops any message whose bytes it saw in the last 90s, so repeated
      // heartbeats must differ or peers time out while still connected.
      nonce: Math.random(),
    }),
  );
  const bytes = new Uint8Array(payload.byteLength + 1);
  bytes[0] = PEER_TAG;
  bytes.set(payload, 1);
  return bytes;
}

export function decodeMessage(bytes: Uint8Array): PeerControlMessage | null {
  return bytes[0] === PEER_TAG ? decodePeerMessage(bytes.subarray(1)) : null;
}
