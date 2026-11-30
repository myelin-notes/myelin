import { Mark, type Node as PMNode, type Schema } from 'prosemirror-model';
import { Transform } from 'prosemirror-transform';
import { parseCalloutMarker } from '@myelin/editor/page-frame/callouts';
import { parseFigureSource } from '@myelin/editor/page-frame/pm/figure/parse';
import { parseInlineMarkdown } from '@myelin/editor/page-frame/pm/markdown/parse-inline';
import { buildTextOffsetMap } from '@myelin/editor/page-frame/pm/markdown/text-offset-map';
import { schema } from '@myelin/editor/page-frame/pm/schema';
import { schemaV2 } from './schema-v2';

const ATOM = '￼';
const OPENING_FENCE_RE = /^```([^\s`]*)$/;
const EMBED_RE = /!\[[^\]\n]*\]\([^)\n]+\)/g;

/** Converts a frame document parsed with {@link schemaV2} into the current schema. */
export function migrateDoc(doc: PMNode, fromFormat: number): PMNode {
  const v2 = fromFormat >= 2 ? doc : migrateV1Doc(doc);
  const blocks: PMNode[] = [];
  v2.forEach((block) => {
    blocks.push(...convertBlock(block, true));
  });
  return schema.nodes.doc.create(
    null,
    blocks.length > 0 ? blocks : schema.nodes.paragraph.create(),
  );
}

function convertBlock(node: PMNode, topLevel: boolean): PMNode[] {
  switch (node.type.name) {
    case 'codeBlock':
      return [convertCodeBlock(node)];
    case 'mathBlock':
      return [
        schema.nodes.mathBlock.create(
          null,
          textOrEmpty(stripFenceLines(node.textContent, '$$')),
        ),
      ];
    case 'blockquote':
      return convertTextblock(node, topLevel, true);
    default:
      if (node.isTextblock) {
        return convertTextblock(node, topLevel && node.type.name !== 'figure');
      }
      if (node.isLeaf) {
        return [schema.nodeFromJSON(node.toJSON())];
      }
      return [
        schema.nodes[node.type.name].create(
          node.attrs,
          childBlocks(node),
          node.marks.map(convertMark).filter((mark) => mark !== null),
        ),
      ];
  }
}

function childBlocks(node: PMNode): PMNode[] {
  const children: PMNode[] = [];
  node.forEach((child) => {
    children.push(...convertBlock(child, false));
  });
  return children;
}

function convertCodeBlock(node: PMNode): PMNode {
  const lines = node.textContent.split('\n');
  const opening = lines[0]?.match(OPENING_FENCE_RE);
  let language = (node.attrs.language as string | null) ?? null;
  if (opening) {
    language = opening[1] || null;
    lines.shift();
    if (lines.length > 0 && lines[lines.length - 1] === '```') {
      lines.pop();
    }
  }
  return schema.nodes.codeBlock.create(
    { language, blockId: node.attrs.blockId ?? null },
    textOrEmpty(lines.join('\n')),
  );
}

// Content after a stray second closing fence is kept, so nothing typed is lost.
function stripFenceLines(text: string, fence: string): string {
  const lines = text.split('\n');
  if (lines[0] !== fence) {
    return text;
  }
  lines.shift();
  const closing = lines.indexOf(fence);
  if (closing !== -1) {
    lines.splice(closing, 1);
  }
  return lines.join('\n');
}

function textOrEmpty(text: string): PMNode | null {
  return text.length > 0 ? schema.text(text) : null;
}

interface InlineUnit {
  /** One character of text, `\n` for a hard break, or {@link ATOM} for another inline node. */
  char: string;
  marks: readonly Mark[];
  node: PMNode | null;
}

function inlineUnits(node: PMNode): InlineUnit[] {
  const units: InlineUnit[] = [];
  node.forEach((child) => {
    if (child.isText) {
      for (const char of child.text ?? '') {
        units.push({ char, marks: child.marks, node: null });
      }
      return;
    }
    units.push({
      char: child.type.name === 'hardBreak' ? '\n' : ATOM,
      marks: child.marks,
      node: child,
    });
  });
  return units;
}

type Replacement =
  | { kind: 'skip'; from: number; to: number }
  | { kind: 'node'; from: number; to: number; node: PMNode };

// Inline `$…$`, `[[…]]` and `![…](…)` were source text in format 2; they become nodes here. The
// callout marker becomes the `calloutType` attr and a custom title keeps its emphasis as bold.
function convertTextblock(
  node: PMNode,
  extractEmbeds: boolean,
  isQuote = false,
): PMNode[] {
  const units = inlineUnits(node);
  const text = units.map((unit) => unit.char).join('');
  // Code spans are literal, so their `$` and brackets mustn't pair with anything outside them.
  const masked = units
    .map((unit) => (schemaV2.marks.code.isInSet(unit.marks) ? ATOM : unit.char))
    .join('');

  const replacements: Replacement[] = [];
  let calloutType: string | null = null;
  let titleRange: [number, number] | null = null;
  if (isQuote) {
    const marker = parseCalloutMarker(masked);
    if (marker) {
      calloutType = marker.type;
      const lineEnd = masked.indexOf('\n', marker.titleTo);
      const hasTitle = marker.titleFrom < marker.titleTo;
      // A bare marker line goes along with its line break.
      const skipTo = hasTitle
        ? marker.titleFrom
        : lineEnd === -1
          ? masked.length
          : lineEnd + 1;
      replacements.push({ kind: 'skip', from: 0, to: skipTo });
      if (hasTitle) {
        titleRange = [marker.titleFrom, marker.titleTo];
      }
    }
  }

  for (const range of parseInlineMarkdown(masked).ranges) {
    if (range.kind === 'math') {
      const latex = text.slice(range.contentFrom, range.contentTo);
      replacements.push({
        kind: 'node',
        from: range.open.from,
        to: range.close.to,
        node: schema.nodes.mathInline.create(null, textOrEmpty(latex)),
      });
    } else if (range.kind === 'noteLink') {
      const mark = units[range.contentFrom]?.marks.find(
        (candidate) => candidate.type.name === 'noteLink',
      );
      replacements.push({
        kind: 'node',
        from: range.open.from,
        to: range.close.to,
        node: schema.nodes.noteLink.create({
          title: text.slice(range.contentFrom, range.contentTo),
          noteId: mark?.attrs.noteId ?? null,
          pageFrameId: mark?.attrs.pageFrameId ?? null,
        }),
      });
    }
  }

  const figures: PMNode[] = [];
  if (extractEmbeds) {
    for (const match of masked.matchAll(EMBED_RE)) {
      const from = match.index;
      const to = from + match[0].length;
      const source = parseFigureSource(match[0]);
      if (!source || overlaps(replacements, from, to)) {
        continue;
      }
      replacements.push({ kind: 'skip', from, to });
      figures.push(
        schema.nodes.figure.create(
          { src: source.src, alt: source.alt },
          textOrEmpty(source.caption),
        ),
      );
    }
  }

  replacements.sort((a, b) => a.from - b.from);
  const content: PMNode[] = [];
  let next = 0;
  for (let i = 0; i < units.length; ) {
    const replacement = replacements[next];
    if (replacement && replacement.from === i) {
      if (replacement.kind === 'node') {
        content.push(replacement.node);
      }
      i = Math.max(replacement.to, i + 1);
      next++;
      continue;
    }
    if (replacement && replacement.from < i) {
      next++;
      continue;
    }
    const unit = units[i];
    if (unit.node) {
      content.push(schema.nodeFromJSON(unit.node.toJSON()));
    } else if (
      !(unit.char === '\\' && units[i + 1]?.char === '$' && !isCode(unit))
    ) {
      // `\$` only kept a dollar from opening math; a literal `$` needs no escape any more.
      let marks = Mark.setFrom(
        unit.marks
          .map(convertMark)
          .filter((mark): mark is Mark => mark !== null),
      );
      if (titleRange && i >= titleRange[0] && i < titleRange[1]) {
        marks = schema.marks.bold.create().addToSet(marks);
      }
      content.push(schema.text(unit.char, marks));
    }
    i++;
  }

  const attrs = isQuote ? { calloutType } : node.attrs;
  const block = schema.nodes[node.type.name].create(attrs, content);
  if (figures.length > 0 && block.textContent.trim().length === 0) {
    return figures;
  }
  return [block, ...figures];
}

function isCode(unit: InlineUnit): boolean {
  return schemaV2.marks.code.isInSet(unit.marks) !== undefined;
}

function overlaps(
  replacements: readonly Replacement[],
  from: number,
  to: number,
): boolean {
  return replacements.some((r) => r.from < to && r.to > from);
}

function convertMark(mark: Mark): Mark | null {
  const type = schema.marks[mark.type.name];
  return type && mark.type.name !== 'noteLink' ? type.create(mark.attrs) : null;
}

// Format 1 kept bold, italic and inline code as literal markdown, and sole images as paragraphs.
function migrateV1Doc(doc: PMNode): PMNode {
  const tr = new Transform(doc);
  const blocks: Array<{ node: PMNode; pos: number; topLevel: boolean }> = [];
  doc.descendants((node, pos, parent) => {
    if (!node.isTextblock) {
      return true;
    }
    if (!node.type.spec.code) {
      blocks.push({ node, pos, topLevel: parent === doc });
    }
    return false;
  });
  for (const { node, pos, topLevel } of blocks.reverse()) {
    const figure = topLevel ? soleImageFigure(node) : null;
    if (figure) {
      tr.replaceWith(pos, pos + node.nodeSize, figure);
    } else {
      convertV1InlineMarks(tr, node, pos, schemaV2);
    }
  }
  return tr.doc;
}

function soleImageFigure(paragraph: PMNode): PMNode | null {
  if (paragraph.type !== schemaV2.nodes.paragraph) {
    return null;
  }
  let plain = true;
  paragraph.forEach((child) => {
    plain &&= child.isText;
  });
  const source = plain ? parseFigureSource(paragraph.textContent) : null;
  return source
    ? schemaV2.nodes.figure.create(
        { src: source.src, alt: source.alt },
        source.caption ? schemaV2.text(source.caption) : null,
      )
    : null;
}

const V1_MARK_BY_KIND: Record<string, string> = {
  bold: 'bold',
  italic: 'italic',
  inlineCode: 'code',
};

function convertV1InlineMarks(
  tr: Transform,
  node: PMNode,
  pos: number,
  v2: Schema,
): void {
  const map = buildTextOffsetMap(node, pos);
  let text = map.text;
  node.forEach((child, offset) => {
    if (child.isText && v2.marks.code.isInSet(child.marks)) {
      text =
        text.slice(0, offset) +
        ATOM.repeat(child.nodeSize) +
        text.slice(offset + child.nodeSize);
    }
  });
  if (!/[*`]/.test(text)) {
    return;
  }
  const { posAt } = map;
  const ranges = parseInlineMarkdown(text)
    .ranges.filter((range) => V1_MARK_BY_KIND[range.kind])
    .sort((a, b) => b.open.from - a.open.from);
  for (const range of ranges) {
    const markType = v2.marks[V1_MARK_BY_KIND[range.kind]];
    tr.delete(posAt[range.close.from], posAt[range.close.to]);
    tr.addMark(
      posAt[range.contentFrom],
      posAt[range.contentTo],
      markType.create(),
    );
    tr.delete(posAt[range.open.from], posAt[range.open.to]);
  }
}
