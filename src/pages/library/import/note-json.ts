import type { NativeRepository, VFSNodeId } from '@/lib/sync';
import { openCanvas, prepareCanvasCore } from '@/lib/sync/open-canvas';
import {
  BYTES_MARKER,
  base64DecodeBytes,
  type EncodedBytes,
  isEncodedBytes,
  type LegacyNoteJson,
  NOTE_JSON_VERSION,
  type NoteJson,
} from '@/pages/library/export/workspace-json-format';

export type AnyNoteJson = NoteJson | LegacyNoteJson;

/** Resolves a note-link title to the imported note's new id, or null. */
export type NoteIdResolver = (title: string) => VFSNodeId | null;

/** Throws when it is not an exported note, or one from a newer version of the app. */
export function parseNoteJson(raw: string, source: string): AnyNoteJson {
  const note = JSON.parse(raw) as AnyNoteJson;
  if (note?.version !== NOTE_JSON_VERSION && note?.version !== 1) {
    throw new Error(
      `Unsupported note version ${(note as AnyNoteJson)?.version} in ${source}`,
    );
  }
  const valid =
    note.version === 1
      ? Array.isArray(note.elements)
      : isEncodedBytes(note.canvas) &&
        Object.values(note.media ?? {}).every(isEncodedBytes);
  if (!valid) {
    throw new Error(`Malformed note in ${source}`);
  }
  return note;
}

const decode = (bytes: EncodedBytes) => base64DecodeBytes(bytes[BYTES_MARKER]);

/**
 * The canvas of an exported note, once its media is on disk. `resolveNoteId` points links at the notes
 * imported along with it: the ids in the file mean nothing in another library, so a link to any other
 * note loses its id, and its title finds the note again.
 */
export async function canvasFromNoteJson(
  repository: NativeRepository,
  note: AnyNoteJson,
  resolveNoteId?: NoteIdResolver,
): Promise<Uint8Array> {
  if (note.version === 1) {
    const { legacyCanvas } = await import('./legacy-note-json');
    return repository.convertLegacyCanvas(legacyCanvas(note, resolveNoteId));
  }
  await prepareCanvasCore();
  const { document, media } = openCanvas(repository, decode(note.canvas));
  try {
    for (const bytes of Object.values(note.media ?? {})) {
      media.put(decode(bytes));
    }
    if (resolveNoteId) {
      document.relinkNotes(resolveNoteId);
    }
    const bytes = document.encode();
    await media.stored();
    return bytes;
  } finally {
    document.close();
  }
}
