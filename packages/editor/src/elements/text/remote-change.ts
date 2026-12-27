import type { Node as ProseMirrorNode } from 'prosemirror-model';
import {
  type EditorState,
  TextSelection,
  type Transaction,
} from 'prosemirror-state';
import { getDocText } from './rich-text';

/**
 * Shows `doc`, as changed by others, with the caret and selection still on their text. Apply it to the
 * state directly: `dispatch` would store it as typed here.
 */
export function remoteChange(
  state: EditorState,
  doc: ProseMirrorNode,
): Transaction {
  const { anchor, head, from, empty } = state.selection;
  const map = offsetMap(getDocText(state.doc), getDocText(doc));
  // A range keeps to what it covers: its start goes with what follows, its end with what precedes.
  const at = (pos: number) => map(pos, !empty && pos === from);
  const tr = state.tr.replaceWith(0, state.doc.content.size, doc.content);
  return tr
    .setSelection(TextSelection.create(tr.doc, at(anchor), at(head)))
    .setStoredMarks(state.storedMarks);
}

// Whole graphemes, so that no caret lands inside an emoji or between a letter and its accent.
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** Past this the changed middle is taken as replaced outright, to bound the table below. */
const MAX_COMPARED = 4_000_000;

/** Where an offset into `a` is in `b`. `forward` follows the text after it, not the text before. */
function offsetMap(a: string, b: string) {
  const split = (text: string) =>
    Array.from(segmenter.segment(text), (s) => s.segment);
  const [from, to] = [split(a), split(b)];
  const image = matches(from, to);
  const startsOf = (parts: string[]) => {
    const starts = [0];
    for (const part of parts) {
      starts.push(starts[starts.length - 1] + part.length);
    }
    return starts;
  };
  const [startsA, startsB] = [startsOf(from), startsOf(to)];

  return (pos: number, forward: boolean): number => {
    let k = 0;
    while (k < from.length && startsA[k + 1] <= pos) {
      k++;
    }
    const own = image[k];
    if (pos > startsA[k] && own !== undefined) {
      return startsB[own] + pos - startsA[k];
    }
    const before = k === 0 ? 0 : startsB[(image[k - 1] ?? Number.NaN) + 1];
    const after = k === from.length ? b.length : startsB[image[k] ?? -1];
    const found = forward ? (after ?? before) : (before ?? after);
    if (found !== undefined) {
      return found;
    }
    // Both neighbours are gone: where the change begins.
    let i = k - 1;
    while (i >= 0 && image[i] === undefined) {
      i--;
    }
    return i < 0 ? 0 : startsB[image[i]! + 1];
  };
}

/** For each of `a` the one of `b` it is, by longest common subsequence; undefined if it is gone. */
function matches(a: string[], b: string[]): (number | undefined)[] {
  const image = Array<number | undefined>(a.length).fill(undefined);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) {
    image[head] = head;
    head++;
  }
  let tail = 0;
  while (
    tail < Math.min(a.length, b.length) - head &&
    a[a.length - tail - 1] === b[b.length - tail - 1]
  ) {
    tail++;
    image[a.length - tail] = b.length - tail;
  }

  const [n, m] = [a.length - head - tail, b.length - head - tail];
  if (n * m > MAX_COMPARED) {
    return image;
  }
  // length[i][j] is that of what the middles from i and j on have in common.
  const width = m + 1;
  const length = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      length[i * width + j] =
        a[head + i] === b[head + j]
          ? length[(i + 1) * width + j + 1] + 1
          : Math.max(length[(i + 1) * width + j], length[i * width + j + 1]);
    }
  }
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (a[head + i] === b[head + j]) {
      image[head + i++] = head + j++;
    } else if (length[(i + 1) * width + j] >= length[i * width + j + 1]) {
      i++;
    } else {
      j++;
    }
  }
  return image;
}
