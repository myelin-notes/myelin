/**
 * ProseMirror → Markdown for the page-frame schema. The schema is custom (flat bullet/ordered/
 * checklist items with an `indent` attr, mentions), so `prosemirror-markdown`'s default serializer
 * doesn't apply.
 */

import type { Mark, Node as PMNode } from 'prosemirror-model';
import { PAGE_BREAK_MARKDOWN } from './parser';

export function serializeDocToMarkdown(doc: PMNode): string {
  const parts: string[] = [];
  doc.forEach((child) => {
    const block = serializeBlock(child);
    if (block !== null) {
      parts.push(block);
    }
  });
  return finalize(parts);
}

// Yields to the event loop every {@link BATCH_SIZE} blocks. Use from interactive paths.
export async function serializeDocToMarkdownChunked(
  doc: PMNode,
): Promise<string> {
  const children: PMNode[] = [];
  doc.forEach((c) => {
    children.push(c);
  });

  const parts: string[] = [];
  for (let i = 0; i < children.length; i++) {
    const block = serializeBlock(children[i]);
    if (block !== null) {
      parts.push(block);
    }
    if ((i + 1) % BATCH_SIZE === 0 && i + 1 < children.length) {
      await yieldToEventLoop();
    }
  }
  return finalize(parts);
}

const BATCH_SIZE = 64;

function finalize(parts: string[]): string {
  // Collapse runs of blank lines down to at most one, then trim trailing.
  return `${parts
    .join('\n\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\s+$/, '')}\n`;
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    // `requestIdleCallback` is available in most Chromium/WebKit webviews
    // and yields until the browser has idle time; fall back to a macrotask.
    if ('requestIdleCallback' in window) {
      window.requestIdleCallback(() => resolve(), { timeout: 16 });
    } else {
      setTimeout(resolve, 0);
    }
  });
}

export function serializeBlock(node: PMNode): string | null {
  switch (node.type.name) {
    case 'paragraph':
      return serializeInline(node);
    case 'heading': {
      const level = Math.max(1, Math.min(6, node.attrs.level as number));
      return `${'#'.repeat(level)} ${serializeInline(node)}`;
    }
    case 'bulletListItem': {
      const indent = Math.max(0, (node.attrs.indent as number) ?? 0);
      return `${'  '.repeat(indent)}- ${serializeInline(node)}`;
    }
    case 'checkListItem': {
      const indent = Math.max(0, (node.attrs.indent as number) ?? 0);
      const marker = node.attrs.checked === true ? 'x' : ' ';
      const content = serializeInline(node);
      return `${'  '.repeat(indent)}- [${marker}]${content ? ` ${content}` : ''}`;
    }
    case 'orderedListItem': {
      const indent = Math.max(0, (node.attrs.indent as number) ?? 0);
      const order = (node.attrs.order as number) ?? 1;
      return `${'  '.repeat(indent)}${order}. ${serializeInline(node)}`;
    }
    case 'blockquote':
      return serializeBlockquote(node);
    case 'codeBlock':
      return serializeCodeBlock(node);
    case 'mathBlock':
      return `$$\n${node.textContent}\n$$`;
    case 'table':
      return serializeTable(node);
    case 'horizontalRule':
      return '---';
    case 'figure':
      return serializeFigure(node);
    case 'pageBreak':
      return PAGE_BREAK_MARKDOWN;
    default:
      return serializeInline(node);
  }
}

function serializeFigure(node: PMNode): string {
  // The title is one line; a pasted line break would stop the figure parsing back as one.
  const caption = serializeInline(node)
    .replace(/\n/g, ' ')
    .replace(/"/g, '\\"');
  const title = caption ? ` "${caption}"` : '';
  return `![${node.attrs.alt ?? ''}](${node.attrs.src}${title})`;
}

// The fence outruns any backtick run that starts a line of the code, so the code can't close it.
function serializeCodeBlock(node: PMNode): string {
  const text = node.textContent;
  const longestRun = Math.max(
    2,
    ...(text.match(/^`+/gm) ?? []).map((run) => run.length),
  );
  const fence = '`'.repeat(longestRun + 1);
  return `${fence}${node.attrs.language ?? ''}\n${text}\n${fence}`;
}

function serializeBlockquote(node: PMNode): string {
  const lines = serializeInline(node).split('\n');
  const calloutType = node.attrs.calloutType as string | null;
  if (calloutType) {
    // A wholly bold first line is the callout's title, which Obsidian writes after the marker.
    const title = lines[0].match(/^\*\*((?:(?!\*\*).)+)\*\*$/)?.[1];
    if (title) {
      lines[0] = `[!${calloutType}] ${title}`;
    } else {
      lines.unshift(`[!${calloutType}]`);
    }
  }
  return lines.map((line) => `> ${line.replace(/[ \t]+$/, '')}`).join('\n');
}

function serializeInline(node: PMNode): string {
  let out = '';
  const activeMarks: Mark[] = [];
  let codeDelims = { open: '`', close: '`' };

  const closeMarks = (marks: readonly Mark[]) => {
    // Close marks in reverse order of opening.
    for (let i = activeMarks.length - 1; i >= 0; i--) {
      const m = activeMarks[i];
      if (!marks.some((n) => n.eq(m))) {
        out +=
          m.type.name === 'code'
            ? codeDelims.close
            : markClose(m, textTail(out));
        activeMarks.splice(i, 1);
      }
    }
  };

  const openMarks = (marks: readonly Mark[], text: string) => {
    for (const m of marks) {
      if (!activeMarks.some((a) => a.eq(m))) {
        if (m.type.name === 'code') {
          codeDelims = codeSpanDelimiters(text);
          out += codeDelims.open;
        } else {
          out += markOpen(m);
        }
        activeMarks.push(m);
      }
    }
  };

  node.forEach((child) => {
    if (child.isText) {
      closeMarks(child.marks);
      openMarks(child.marks, child.text ?? '');
      // Backslashes are literal inside code spans, so escaping there would grow on every round-trip.
      out += child.marks.some((mark) => mark.type.name === 'code')
        ? (child.text ?? '')
        : escapeMarkdown(child.text ?? '');
    } else {
      closeMarks([]);
      out += renderInlineAtom(child);
    }
  });

  closeMarks([]);
  return out;
}

// CommonMark: the fence must outrun any backtick run inside; one space each side is stripped on read.
function codeSpanDelimiters(text: string): { open: string; close: string } {
  const longestRun = Math.max(
    0,
    ...(text.match(/`+/g) ?? []).map((r) => r.length),
  );
  const fence = '`'.repeat(longestRun + 1);
  const pad = /^`|`$|^ .*[^ ].* $/s.test(text) ? ' ' : '';
  return { open: fence + pad, close: pad + fence };
}

function renderInlineAtom(node: PMNode): string {
  switch (node.type.name) {
    case 'mention': {
      const label = (node.attrs.label as string | null) ?? '';
      return `@${label}`;
    }
    case 'hardBreak':
      return '\n';
    case 'mathInline':
      return `$${node.textContent}$`;
    case 'noteLink':
      return `[[${node.attrs.title}]]`;
    default:
      return node.textContent;
  }
}

function serializeTable(table: PMNode): string {
  const rows = table.content.content;
  if (rows.length === 0) {
    return '';
  }

  const headerRow = rows[0];
  const headerCells = serializeTableRow(headerRow);
  const divider = headerCells.map(() => '---');
  const bodyRows = rows.slice(1).map(serializeTableRow);

  return [
    renderTableRow(headerCells),
    renderTableRow(divider),
    ...bodyRows.map(renderTableRow),
  ].join('\n');
}

function serializeTableRow(row: PMNode): string[] {
  const cells: string[] = [];
  row.forEach((cell) => {
    cells.push(serializeTableCell(cell));
  });
  return cells;
}

function serializeTableCell(cell: PMNode): string {
  const parts: string[] = [];

  cell.forEach((block) => {
    if (block.type.name === 'paragraph') {
      parts.push(serializeInline(block));
      return;
    }

    if (block.isTextblock) {
      parts.push(serializeInline(block));
      return;
    }

    if (block.type.name === 'horizontalRule') {
      parts.push('---');
      return;
    }

    parts.push(block.textContent);
  });

  return escapeTableCellPipes(parts.join('<br>'));
}

/**
 * The input is already {@link serializeInline} output, which escaped markdown specials and emitted
 * math verbatim — re-running {@link escapeMarkdown} would double LaTeX backslashes and grow escapes
 * across save cycles. Pipes are escaped even inside math, since the table parser unescapes `\|`
 * back to a literal `|`.
 */
function escapeTableCellPipes(text: string): string {
  return text.replace(/\|/g, '\\|');
}

function renderTableRow(cells: readonly string[]): string {
  return `| ${cells.join(' | ')} |`;
}

function markOpen(mark: Mark): string {
  switch (mark.type.name) {
    case 'bold':
      return '**';
    case 'italic':
      return '*';
    case 'underline':
      return '<u>';
    case 'strikethrough':
      return '~~';
    case 'link':
      return '[';
    default:
      return '';
  }
}

function markClose(mark: Mark, _preceding: string): string {
  switch (mark.type.name) {
    case 'bold':
      return '**';
    case 'italic':
      return '*';
    case 'underline':
      return '</u>';
    case 'strikethrough':
      return '~~';
    case 'link': {
      const href = (mark.attrs.href as string | null) ?? '';
      return `](${href})`;
    }
    default:
      return '';
  }
}

function textTail(s: string): string {
  return s.slice(-1);
}

function escapeMarkdown(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/([*`[\]~$])/g, '\\$1')
    .replace(/<(\/?u>)/g, '\\<$1');
}
