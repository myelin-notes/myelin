import { Fragment, Mark, type Node as PMNode } from 'prosemirror-model';
import { TableMap } from 'prosemirror-tables';
import { schema } from '../../page-frame/pm/schema';
import { cssOf, type Palette, rgbaOf } from '../color';
import type {
  NodeKind,
  PageNode,
  Run,
  RunMarks,
  TableCell,
  TableKind,
  TextBlock,
} from './page-change';

const { nodes, marks } = schema;
const MAX_LEVEL = 4;

/** Numbers ordered list items by their run at each level. Feed it every block in order. */
export class Numbering {
  private numbers: (number | null)[] = [];

  /** The item's number, and whether it starts a run. Null for anything that isn't an ordered item. */
  public step(kind: NodeKind): { number: number; head: boolean } | null {
    if (
      kind.type !== 'bullet' &&
      kind.type !== 'ordered' &&
      kind.type !== 'task'
    ) {
      this.numbers = [];
      return null;
    }
    const level = Math.min(kind.level, MAX_LEVEL);
    const previous = this.numbers[level] ?? null;
    this.numbers.length = level;
    if (kind.type !== 'ordered') {
      this.numbers[level] = null;
      return null;
    }
    const number = previous === null ? kind.start : previous + 1;
    this.numbers[level] = number;
    return { number, head: previous === null };
  }
}

/** Kinds whose text is source: no marks and no inline objects. */
export function isSource(kind: NodeKind): boolean {
  return (
    kind.type === 'code' || kind.type === 'math' || kind.type === 'mermaid'
  );
}

// Reading a page

export function nodeOf(node: PageNode, number: number, palette: Palette) {
  const built = blockNode(node, number, node.spacing ?? null, palette);
  return node.kind.type === 'code'
    ? built.type.create({ ...built.attrs, blockId: node.id }, built.content)
    : built;
}

function blockNode(
  { kind, runs = [] }: TextBlock,
  number: number,
  lineSpacing: string | null,
  palette: Palette,
): PMNode {
  const source = () => {
    const text = runs.map((run) => ('text' in run ? run.text : ' ')).join('');
    return text ? schema.text(text) : null;
  };
  const inline = () => inlineOf(runs, palette);
  switch (kind.type) {
    case 'paragraph':
      return nodes.paragraph.create({ lineSpacing }, inline());
    case 'heading':
      return nodes.heading.create({ level: kind.level, lineSpacing }, inline());
    case 'quote':
      return nodes.blockquote.create(
        { calloutType: kind.callout, lineSpacing },
        inline(),
      );
    case 'bullet':
      return nodes.bulletListItem.create(
        { indent: kind.level, lineSpacing },
        inline(),
      );
    case 'ordered':
      return nodes.orderedListItem.create(
        { order: number, indent: kind.level, lineSpacing },
        inline(),
      );
    case 'task':
      return nodes.checkListItem.create(
        { checked: kind.checked, indent: kind.level, lineSpacing },
        inline(),
      );
    case 'code':
      return nodes.codeBlock.create(
        { language: kind.lang || null, blockId: kind.id },
        source(),
      );
    case 'mermaid':
      return nodes.codeBlock.create({ language: 'mermaid' }, source());
    case 'math':
      return nodes.mathBlock.create(null, source());
    case 'figure':
      return nodes.figure.create(
        {
          src: kind.src,
          alt: kind.alt || null,
          width: kind.width ?? 1,
          aspect: kind.aspect,
        },
        inlineOf(kind.caption, palette),
      );
    case 'rule':
      return nodes.horizontalRule.create();
    case 'break':
      return nodes.pageBreak.create();
    case 'table':
      return tableNode(kind, palette);
  }
}

function tableNode({ ratios, rows }: TableKind, palette: Palette): PMNode {
  const cellNode = (cell: TableCell) => {
    const numbering = new Numbering();
    const [colspan, rowspan] = cell.span;
    return (cell.header ? nodes.table_header : nodes.table_cell).create(
      { colspan, rowspan, colwidth: cell.widths },
      cell.blocks.map((block) =>
        blockNode(
          block,
          numbering.step(block.kind)?.number ?? 1,
          cell.spacing,
          palette,
        ),
      ),
    );
  };
  return nodes.table.create(
    { colRatios: ratios },
    rows.map((row) =>
      nodes.table_row.create(
        null,
        row.flatMap((cell) => (cell ? [cellNode(cell)] : [])),
      ),
    ),
  );
}

function inlineOf(runs: readonly Run[], palette: Palette): Fragment {
  return Fragment.fromArray(
    runs.map((run) => {
      const set = markSet(run.marks ?? {}, palette);
      if ('text' in run) {
        return schema.text(run.text, set);
      }
      if ('formula' in run) {
        const latex = run.formula ? schema.text(run.formula) : null;
        return nodes.mathInline.create(null, latex, set);
      }
      if ('break' in run) {
        return nodes.hardBreak.create(null, null, set);
      }
      if ('mention' in run) {
        return nodes.mention.create(run.mention, null, set);
      }
      if ('noteLink' in run) {
        return nodes.noteLink.create(run.noteLink, null, set);
      }
      return nodes.unknownInline.create({ data: run.unknown }, null, set);
    }),
  );
}

function markSet(of: RunMarks, palette: Palette): readonly Mark[] {
  const set: Mark[] = [];
  if (of.bold) {
    set.push(marks.bold.create());
  }
  if (of.italic) {
    set.push(marks.italic.create());
  }
  if (of.underline) {
    set.push(marks.underline.create());
  }
  if (of.strike) {
    set.push(marks.strikethrough.create());
  }
  if (of.code) {
    set.push(marks.code.create());
  }
  if (of.family !== undefined) {
    set.push(marks.fontFamily.create({ family: of.family }));
  }
  if (of.size !== undefined) {
    set.push(marks.fontSize.create({ size: of.size }));
  }
  if (of.color !== undefined) {
    set.push(marks.textColor.create({ color: cssOf(of.color, palette) }));
  }
  if (of.link !== undefined) {
    set.push(marks.link.create({ href: of.link, title: of.title ?? null }));
  }
  return Mark.setFrom(set);
}

// Writing a page

/** Stores the bytes of a data URL and returns what to refer to them by. */
export type StoreMedia = (dataUrl: string) => string;

/** `head` tells whether an ordered item starts a run, which only then has a number of its own. */
export function kindOf(
  node: PMNode,
  head: boolean,
  store: StoreMedia,
): NodeKind {
  const { attrs } = node;
  switch (node.type) {
    case nodes.heading:
      return { type: 'heading', level: attrs.level };
    case nodes.blockquote:
      return { type: 'quote', callout: attrs.calloutType || null };
    case nodes.bulletListItem:
      return { type: 'bullet', level: attrs.indent };
    case nodes.orderedListItem:
      return {
        type: 'ordered',
        level: attrs.indent,
        start: head ? attrs.order : 1,
      };
    case nodes.checkListItem:
      return { type: 'task', level: attrs.indent, checked: attrs.checked };
    case nodes.codeBlock:
      return attrs.language?.toLowerCase() === 'mermaid'
        ? { type: 'mermaid' }
        : { type: 'code', lang: attrs.language ?? '', id: attrs.blockId };
    case nodes.mathBlock:
      return { type: 'math' };
    case nodes.figure:
      return {
        type: 'figure',
        src: attrs.src.startsWith('data:') ? store(attrs.src) : attrs.src,
        alt: attrs.alt ?? '',
        width: attrs.width < 1 ? attrs.width : null,
        aspect: attrs.aspect,
        caption: runsOf(node),
      };
    case nodes.horizontalRule:
      return { type: 'rule' };
    case nodes.pageBreak:
      return { type: 'break' };
    case nodes.table:
      return tableKind(node, store);
    default:
      return { type: 'paragraph' };
  }
}

/** Which of the blocks that follow each other are ordered items that start a run. */
export function listHeads(blocks: readonly PMNode[]): boolean[] {
  const numbering = new Numbering();
  const list = [
    nodes.bulletListItem,
    nodes.orderedListItem,
    nodes.checkListItem,
  ];
  return blocks.map((block) => {
    const kind: NodeKind = list.includes(block.type)
      ? kindOf(block, true, (url) => url)
      : { type: 'paragraph' };
    return numbering.step(kind)?.head === true;
  });
}

export function blockOf(node: PMNode, kind: NodeKind): TextBlock {
  if (!node.isTextblock || kind.type === 'figure') {
    return { kind };
  }
  return { kind, runs: isSource(kind) ? sourceRuns(node) : runsOf(node) };
}

/** Core holds no halves of surrogate pairs, which deleting part of an emoji can leave. */
export function wellFormed(text: string): string {
  return text.replace(/\p{Surrogate}/gu, '\uFFFD');
}

function sourceRuns(node: PMNode): Run[] {
  const text = wellFormed(node.textContent);
  return text ? [{ text }] : [];
}

function tableKind(table: PMNode, store: StoreMedia): TableKind {
  const map = TableMap.get(table);
  const rows = Array.from({ length: map.height }, () =>
    Array<TableCell | null>(map.width).fill(null),
  );
  // Zero marks a cell that is missing.
  for (const pos of new Set(map.map.filter(Boolean))) {
    const { left, top } = map.findCell(pos);
    const cell = table.nodeAt(pos);
    if (cell) {
      const heads = listHeads(cell.children);
      rows[top][left] = {
        header: cell.type === nodes.table_header,
        span: [cell.attrs.colspan, cell.attrs.rowspan],
        widths: cell.attrs.colwidth,
        spacing: cell.children.map(spacingOf).find(Boolean) ?? null,
        blocks: cell.children.map((block, i) =>
          blockOf(block, kindOf(block, heads[i], store)),
        ),
      };
    }
  }
  const ratios: number[] | null = table.attrs.colRatios;
  return {
    type: 'table',
    ratios: ratios?.length === map.width ? ratios : null,
    rows,
  };
}

export function hasSpacing(node: PMNode): boolean {
  return node.type.spec.attrs?.lineSpacing !== undefined;
}

export function spacingOf(node: PMNode): string | null {
  return node.attrs.lineSpacing ?? null;
}

/** The inline content of a rich block. */
export function runsOf(node: PMNode): Run[] {
  return node.children.flatMap((child): Run[] => {
    const set = runMarks(child.marks);
    const run = (content: Run): Run =>
      set ? { ...content, marks: set } : content;
    switch (child.type) {
      case nodes.mathInline:
        return [run({ formula: wellFormed(child.textContent) })];
      case nodes.hardBreak:
        return [run({ break: true })];
      case nodes.mention: {
        const { id, label } = child.attrs;
        return [run({ mention: { id, label } })];
      }
      case nodes.noteLink: {
        const { title, noteId, pageFrameId } = child.attrs;
        return [run({ noteLink: { title, noteId, pageFrameId } })];
      }
      case nodes.unknownInline:
        return [run({ unknown: child.attrs.data })];
      default:
        // Text of a page holds no line breaks of its own.
        return wellFormed(child.text ?? '')
          .replaceAll('\r', ' ')
          .split(/(\n)/)
          .filter(Boolean)
          .map((text) => run(text === '\n' ? { break: true } : { text }));
    }
  });
}

function runMarks(set: readonly Mark[]): RunMarks | undefined {
  if (set.length === 0) {
    return undefined;
  }
  const out: RunMarks = {};
  for (const { type, attrs } of set) {
    switch (type) {
      case marks.bold:
        out.bold = true;
        break;
      case marks.italic:
        out.italic = true;
        break;
      case marks.underline:
        out.underline = true;
        break;
      case marks.strikethrough:
        out.strike = true;
        break;
      case marks.code:
        out.code = true;
        break;
      case marks.fontFamily:
        out.family = attrs.family;
        break;
      case marks.fontSize:
        out.size = Math.min(0xffff, Math.max(1, Math.round(attrs.size)));
        break;
      case marks.textColor: {
        const { rgba } = rgbaOf(attrs.color);
        // Text has no transparency.
        out.rgba = rgba === null ? 0 : (rgba | 0xff) >>> 0;
        break;
      }
      case marks.link:
        out.link = attrs.href;
        if (attrs.title) {
          out.title = attrs.title;
        }
        break;
    }
  }
  return out;
}
