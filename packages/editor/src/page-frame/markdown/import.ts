import { Fragment, type Node as PMNode } from 'prosemirror-model';
import { Transform } from 'prosemirror-transform';
import type { CanvasDocument } from '../../canvas-core/document';
import { PageBinding } from '../../canvas-core/page/binding';
import { patchPage } from '../../canvas-core/page/patch';
import { ElementType } from '../../elements/element-type';
import {
  normalizePageFrameDisplayName,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  type PageLayout,
} from '../../elements/page-frame-constants';
import type { VFSNodeId } from '../../sync/types';
import {
  type NoteLinkRefResolveSource,
  resolveNoteLinkRefByTitle,
} from '../note-link/resolution';
import {
  type ResolveNoteLink,
  resolveNoteLinksInDoc,
} from '../pm/markdown/note-links';
import { schema } from '../pm/schema';
import { parseMarkdownToDoc } from './parser';
import { serializeBlock } from './serializer';

export const DEFAULT_MARKDOWN_IMPORT_FRAME_OFFSET = {
  x: 160,
  y: 80,
} as const;

interface MarkdownPageFrameImportOptions {
  repository?: NoteLinkRefResolveSource;
  resolveNoteLinkId?: (title: string) => Promise<VFSNodeId | null>;
}

interface AddMarkdownPageFrameOptions extends MarkdownPageFrameImportOptions {
  offsetX?: number;
  offsetY?: number;
  displayName?: string;
  pageLayout?: PageLayout;
}

async function buildMarkdownPageFrameDoc(
  markdown: string,
  options: MarkdownPageFrameImportOptions = {},
): Promise<PMNode> {
  const doc = parseMarkdownToDoc(markdown, schema);
  const resolveNoteLink = pickResolveNoteLink(options);
  return resolveNoteLinksInDoc(doc, schema, resolveNoteLink);
}

function pickResolveNoteLink(
  options: MarkdownPageFrameImportOptions,
): ResolveNoteLink | undefined {
  if (options.resolveNoteLinkId) {
    const fn = options.resolveNoteLinkId;
    return async (title) => ({
      noteId: await fn(title),
      pageFrameId: null,
    });
  }
  const repository = options.repository;
  if (repository) {
    return async (title) => resolveNoteLinkRefByTitle(repository, title);
  }
  return undefined;
}

// Markdown can't express color, fonts, figure widths or column sizes. A block whose markdown didn't
// change keeps its existing node, so rewriting a document only loses styling on blocks actually edited.
function preserveUnchangedBlocks(current: PMNode, next: PMNode): PMNode {
  const existing = new Map<string, PMNode[]>();
  current.forEach((node) => {
    const key = serializeBlock(node);
    if (key !== null) {
      existing.set(key, [...(existing.get(key) ?? []), node]);
    }
  });
  const blocks: PMNode[] = [];
  next.forEach((node) => {
    const key = serializeBlock(node);
    blocks.push((key !== null && existing.get(key)?.shift()) || node);
  });
  return next.copy(Fragment.fromArray(blocks));
}

// Positions in `current` and `merged` holding the same block, in order: the blocks the rewrite
// leaves alone.
function keptBlockPairs(current: PMNode, merged: PMNode): [number, number][] {
  const same = (current: PMNode, next: PMNode) => current === next;
  const a = current.content.content;
  const b = merged.content.content;
  // Common ends first, so a typical one-region edit never builds the O(n·m) table.
  let start = 0;
  while (start < a.length && start < b.length && same(a[start], b[start])) {
    start++;
  }
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    same(a[a.length - 1 - end], b[b.length - 1 - end])
  ) {
    end++;
  }
  const n = a.length - start - end;
  const m = b.length - start - end;
  const lengths = new Uint32Array((n + 1) * (m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lengths[i * (m + 1) + j] = same(a[start + i], b[start + j])
        ? lengths[(i + 1) * (m + 1) + j + 1] + 1
        : Math.max(
            lengths[(i + 1) * (m + 1) + j],
            lengths[i * (m + 1) + j + 1],
          );
    }
  }
  const pairs: [number, number][] = [];
  for (let i = 0; i < start; i++) {
    pairs.push([i, i]);
  }
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (same(a[start + i], b[start + j])) {
      pairs.push([start + i, start + j]);
      i++;
      j++;
    } else if (lengths[(i + 1) * (m + 1) + j] >= lengths[i * (m + 1) + j + 1]) {
      i++;
    } else {
      j++;
    }
  }
  for (let k = end; k > 0; k--) {
    pairs.push([a.length - k, b.length - k]);
  }
  return pairs;
}

/**
 * Makes `next` the text of a page. Blocks that stay keep their ids, and with them whatever is
 * attached to their text.
 */
export function rewritePage(
  document: CanvasDocument,
  page: string,
  next: PMNode,
): void {
  const binding = new PageBinding(document, page);
  const current = binding.doc;
  const merged = preserveUnchangedBlocks(current, next);
  const ids: string[] = [];
  let [a, b] = [0, 0];
  for (const [endA, endB] of [
    ...keptBlockPairs(current, merged),
    [current.childCount, merged.childCount],
  ]) {
    while (b < endB) {
      ids.push(a < endA ? `${a++}` : `new-${b}`);
      b++;
    }
    ids.push(`${endA}`);
    [a, b] = [endA + 1, endB + 1];
  }
  const tr = new Transform(current);
  patchPage(
    tr,
    current.children.map((node, i) => ({ id: `${i}`, node })),
    merged.children.map((node, i) => ({ id: ids[i], node })),
  );
  binding.write(tr.doc, tr.mapping.maps);
}

export async function writeMarkdownToPage(
  document: CanvasDocument,
  page: string,
  markdown: string,
  options: MarkdownPageFrameImportOptions = {},
): Promise<void> {
  rewritePage(
    document,
    page,
    await buildMarkdownPageFrameDoc(markdown, options),
  );
}

/** Returns the new page's id. */
export async function addMarkdownPage(
  document: CanvasDocument,
  markdown: string,
  options: AddMarkdownPageFrameOptions = {},
): Promise<string> {
  const doc = await buildMarkdownPageFrameDoc(markdown, options);
  const id = crypto.randomUUID();
  document.add(ElementType.PAGE_FRAME, id, {
    offsetX: options.offsetX ?? DEFAULT_MARKDOWN_IMPORT_FRAME_OFFSET.x,
    offsetY: options.offsetY ?? DEFAULT_MARKDOWN_IMPORT_FRAME_OFFSET.y,
    scaleX: 1,
    scaleY: 1,
    displayName: normalizePageFrameDisplayName(options.displayName),
    pageWidth: PAGE_WIDTH,
    pageHeight: PAGE_HEIGHT,
    pageLayout: options.pageLayout ?? 'vertical',
  });
  rewritePage(document, id, doc);
  return id;
}
