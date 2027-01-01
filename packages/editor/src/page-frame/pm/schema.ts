import {
  type MarkSpec,
  type NodeSpec,
  type Node as ProseMirrorNode,
  Schema,
} from 'prosemirror-model';
import { tableNodes } from 'prosemirror-tables';
import { ADAPTIVE_INK } from '../../canvas-theme';
import { calloutLabel } from '../callouts';
import { LINE_SPACING_ATTRIBUTE, normalizeLineSpacing } from '../line-spacing';
import { noteLinkLabel } from '../note-link/label';

/** CSS the adaptive-ink hex renders as; see the `textColor` mark. */
const INK_VAR = 'var(--text-primary)';

// `null` follows the frame's default spacing.
const lineSpacingAttr = { lineSpacing: { default: null } };

function lineSpacingDOMAttrs(node: ProseMirrorNode): Record<string, string> {
  const spacing = node.attrs.lineSpacing as string | null;
  return spacing ? { [LINE_SPACING_ATTRIBUTE]: spacing } : {};
}

function parseLineSpacing(dom: HTMLElement) {
  return normalizeLineSpacing(dom.getAttribute(LINE_SPACING_ATTRIBUTE));
}

const doc: NodeSpec = {
  content: 'block+',
};

const paragraph: NodeSpec = {
  content: 'inline*',
  group: 'block textblock',
  attrs: lineSpacingAttr,
  toDOM(node) {
    return ['p', lineSpacingDOMAttrs(node), 0];
  },
  parseDOM: [
    {
      tag: 'p',
      getAttrs: (dom) => ({ lineSpacing: parseLineSpacing(dom) }),
    },
  ],
};

const heading: NodeSpec = {
  content: 'inline*',
  group: 'block textblock',
  attrs: { level: { default: 1 }, ...lineSpacingAttr },
  defining: true,
  toDOM(node) {
    return [`h${node.attrs.level}`, lineSpacingDOMAttrs(node), 0];
  },
  parseDOM: ([1, 2, 3] as const).map((level) => ({
    tag: `h${level}`,
    getAttrs: (dom: HTMLElement) => ({
      level,
      lineSpacing: parseLineSpacing(dom),
    }),
  })),
};

const bulletListItem: NodeSpec = {
  content: 'inline*',
  group: 'block textblock',
  defining: true,
  attrs: { indent: { default: 0 }, ...lineSpacingAttr },
  toDOM(node) {
    const indent = node.attrs.indent as number;
    return [
      'div',
      {
        class: 'bullet-list-item',
        ...(indent > 0 ? { 'data-indent': indent } : {}),
        ...lineSpacingDOMAttrs(node),
      },
      ['span', 0],
    ];
  },
  parseDOM: [
    {
      tag: 'div.bullet-list-item',
      getAttrs(dom) {
        const el = dom as HTMLElement;
        return {
          indent: Number(el.getAttribute('data-indent')) || 0,
          lineSpacing: parseLineSpacing(el),
        };
      },
    },
    {
      tag: 'li',
      getAttrs(dom) {
        const el = dom as HTMLElement;
        return el.parentElement?.tagName === 'UL' ? { indent: 0 } : false;
      },
    },
  ],
};

const orderedListItem: NodeSpec = {
  content: 'inline*',
  group: 'block textblock',
  defining: true,
  attrs: { order: { default: 1 }, indent: { default: 0 }, ...lineSpacingAttr },
  toDOM(node) {
    const indent = node.attrs.indent as number;
    return [
      'div',
      {
        class: 'ordered-list-item',
        'data-order': node.attrs.order,
        ...(indent > 0 ? { 'data-indent': indent } : {}),
        ...lineSpacingDOMAttrs(node),
      },
      ['span', 0],
    ];
  },
  parseDOM: [
    {
      tag: 'div.ordered-list-item',
      getAttrs(dom) {
        const el = dom as HTMLElement;
        return {
          order: Number(el.getAttribute('data-order')) || 1,
          indent: Number(el.getAttribute('data-indent')) || 0,
          lineSpacing: parseLineSpacing(el),
        };
      },
    },
    {
      tag: 'li',
      getAttrs(dom) {
        const el = dom as HTMLElement;
        if (el.parentElement?.tagName !== 'OL') {
          return false;
        }
        const parent = el.parentElement;
        const start = Number(parent.getAttribute('start')) || 1;
        const index = Array.from(parent.children).indexOf(el);
        return { order: start + index, indent: 0 };
      },
    },
  ],
};

const checkListItem: NodeSpec = {
  content: 'inline*',
  group: 'block textblock',
  defining: true,
  attrs: {
    checked: { default: false },
    indent: { default: 0 },
    ...lineSpacingAttr,
  },
  toDOM(node) {
    const checked = node.attrs.checked === true;
    const indent = node.attrs.indent as number;
    return [
      'div',
      {
        class: 'check-list-item',
        'data-checked': checked ? 'true' : 'false',
        ...(indent > 0 ? { 'data-indent': indent } : {}),
        ...lineSpacingDOMAttrs(node),
      },
      [
        'input',
        {
          type: 'checkbox',
          'data-check-list-marker': 'true',
          contenteditable: 'false',
          ...(checked ? { checked: 'checked' } : {}),
        },
      ],
      ['span', { class: 'check-list-item-content' }, 0],
    ];
  },
  parseDOM: [
    {
      tag: 'div.check-list-item',
      getAttrs(dom) {
        const el = dom as HTMLElement;
        return {
          checked: el.getAttribute('data-checked') === 'true',
          indent: Number(el.getAttribute('data-indent')) || 0,
          lineSpacing: parseLineSpacing(el),
        };
      },
    },
    {
      tag: 'li',
      priority: 60,
      getAttrs(dom) {
        const el = dom as HTMLElement;
        const input = el.querySelector<HTMLInputElement>(
          'input[type="checkbox"]',
        );
        if (!input || el.parentElement?.tagName !== 'UL') {
          return false;
        }
        return { checked: input.checked, indent: 0 };
      },
    },
  ],
};

const blockquote: NodeSpec = {
  content: 'inline*',
  group: 'block textblock',
  defining: true,
  // `null` for a plain quote; otherwise the callout kind, e.g. `note` or `warning`.
  attrs: { calloutType: { default: null }, ...lineSpacingAttr },
  toDOM(node) {
    const type = node.attrs.calloutType as string | null;
    return type
      ? [
          'blockquote',
          {
            class: 'pm-callout',
            'data-callout-type': type,
            'data-callout-label': calloutLabel(type),
            ...lineSpacingDOMAttrs(node),
          },
          0,
        ]
      : ['blockquote', lineSpacingDOMAttrs(node), 0];
  },
  parseDOM: [
    {
      tag: 'blockquote',
      getAttrs(dom) {
        return {
          calloutType:
            (dom as HTMLElement).getAttribute('data-callout-type') || null,
          lineSpacing: parseLineSpacing(dom as HTMLElement),
        };
      },
    },
  ],
};

const hardBreak: NodeSpec = {
  inline: true,
  group: 'inline',
  selectable: false,
  linebreakReplacement: true,
  toDOM() {
    return ['br'];
  },
  parseDOM: [{ tag: 'br' }],
};

const codeBlock: NodeSpec = {
  content: 'text*',
  group: 'block textblock',
  marks: '',
  code: true,
  defining: true,
  attrs: {
    // The fence info string as typed (`py`, `typescript`); `null` for plain text.
    language: { default: null },
    // Minted lazily on first run; links the block to its canvas output element across reloads.
    blockId: { default: null },
  },
  toDOM(node) {
    const attrs: Record<string, string> = {};
    if (node.attrs.language) {
      attrs['data-language'] = node.attrs.language;
    }
    if (node.attrs.blockId) {
      attrs['data-block-id'] = node.attrs.blockId;
    }
    return ['pre', attrs, ['code', 0]];
  },
  parseDOM: [
    {
      tag: 'pre',
      preserveWhitespace: 'full',
      getAttrs(dom) {
        const el = dom as HTMLElement;
        return {
          language: el.getAttribute('data-language') || null,
          blockId: el.getAttribute('data-block-id'),
        };
      },
    },
  ],
};

const mathBlock: NodeSpec = {
  content: 'text*',
  group: 'block textblock',
  marks: '',
  code: true,
  defining: true,
  toDOM() {
    return ['div', { class: 'pm-math-block' }, 0];
  },
  parseDOM: [{ tag: 'div.pm-math-block', preserveWhitespace: 'full' }],
};

const mathInline: NodeSpec = {
  inline: true,
  group: 'inline',
  content: 'text*',
  marks: '',
  code: true,
  toDOM() {
    return ['span', { class: 'pm-math-inline' }, 0];
  },
  parseDOM: [{ tag: 'span.pm-math-inline', preserveWhitespace: 'full' }],
};

const horizontalRule: NodeSpec = {
  group: 'block',
  toDOM() {
    return ['hr'];
  },
  parseDOM: [{ tag: 'hr' }],
};

const figure: NodeSpec = {
  content: 'inline*',
  group: 'block',
  defining: true,
  isolating: true,
  attrs: {
    src: {},
    alt: { default: null },
    /** Fraction of the text column, so it adapts when the page size changes. */
    width: { default: 1 },
    /** Width over height, once the media has loaded. */
    aspect: { default: null },
  },
  toDOM(node) {
    return [
      'figure',
      {
        class: 'pm-figure',
        'data-src': node.attrs.src,
        ...(node.attrs.alt ? { 'data-alt': node.attrs.alt } : {}),
        'data-width': node.attrs.width,
      },
      ['figcaption', 0],
    ];
  },
  parseDOM: [
    {
      tag: 'figure.pm-figure',
      contentElement: 'figcaption',
      getAttrs(dom) {
        const el = dom as HTMLElement;
        return {
          src: el.getAttribute('data-src') ?? '',
          alt: el.getAttribute('data-alt'),
          width: Number(el.getAttribute('data-width')) || 1,
        };
      },
    },
  ],
};

const pageBreak: NodeSpec = {
  group: 'block',
  toDOM() {
    return ['div', { class: 'pm-page-break' }];
  },
  parseDOM: [{ tag: 'div.pm-page-break' }],
};

const noteLink: NodeSpec = {
  inline: true,
  group: 'inline',
  atom: true,
  attrs: {
    /** The link target as written: an escaped note path, optionally `#Page Frame`. */
    title: {},
    noteId: { default: null },
    pageFrameId: { default: null },
  },
  leafText: (node) => noteLinkLabel(node.attrs.title),
  toDOM(node) {
    const attrs: Record<string, string> = {
      class: 'pm-note-link',
      'data-note-link-title': node.attrs.title,
    };
    if (typeof node.attrs.noteId === 'string' && node.attrs.noteId.length > 0) {
      attrs['data-note-id'] = node.attrs.noteId;
    }
    if (
      typeof node.attrs.pageFrameId === 'string' &&
      node.attrs.pageFrameId.length > 0
    ) {
      attrs['data-page-frame-id'] = node.attrs.pageFrameId;
    }
    return ['span', attrs, noteLinkLabel(node.attrs.title)];
  },
  parseDOM: [
    {
      tag: 'span[data-note-link-title]',
      getAttrs(dom) {
        const el = dom as HTMLElement;
        return {
          title: el.getAttribute('data-note-link-title') ?? '',
          noteId: el.getAttribute('data-note-id') || null,
          pageFrameId: el.getAttribute('data-page-frame-id') || null,
        };
      },
    },
  ],
};

const mention: NodeSpec = {
  inline: true,
  group: 'inline',
  attrs: { id: {}, label: {} },
  atom: true,
  toDOM(node) {
    return [
      'span',
      { class: 'mention', 'data-mention-id': node.attrs.id },
      `@${node.attrs.label}`,
    ];
  },
  parseDOM: [
    {
      tag: 'span.mention',
      getAttrs(dom) {
        const el = dom as HTMLElement;
        return {
          id: el.getAttribute('data-mention-id'),
          label: (el.textContent ?? '').replace(/^@/, ''),
        };
      },
    },
  ],
};

/** Inline content of a kind only a newer version knows. Kept so that saving doesn't drop it. */
const unknownInline: NodeSpec = {
  inline: true,
  group: 'inline',
  atom: true,
  attrs: { data: {} },
  toDOM(node) {
    return ['span', { 'data-unknown-inline': JSON.stringify(node.attrs.data) }];
  },
  parseDOM: [
    {
      tag: 'span[data-unknown-inline]',
      getAttrs(dom) {
        const data = (dom as HTMLElement).dataset.unknownInline ?? '[]';
        return { data: JSON.parse(data) };
      },
    },
  ],
};

const bold: MarkSpec = {
  toDOM() {
    return ['strong', 0];
  },
  parseDOM: [
    { tag: 'strong' },
    { tag: 'b' },
    {
      style: 'font-weight',
      getAttrs: (value) =>
        /^(bold(er)?|[5-9]\d{2,})$/.test(value as string) && null,
    },
  ],
};

const italic: MarkSpec = {
  toDOM() {
    return ['em', 0];
  },
  parseDOM: [{ tag: 'em' }, { tag: 'i' }, { style: 'font-style=italic' }],
};

const underline: MarkSpec = {
  toDOM() {
    return ['u', 0];
  },
  parseDOM: [{ tag: 'u' }, { style: 'text-decoration=underline' }],
};

const strikethrough: MarkSpec = {
  toDOM() {
    return ['s', 0];
  },
  parseDOM: [
    { tag: 's' },
    { tag: 'del' },
    { style: 'text-decoration=line-through' },
  ],
};

const code: MarkSpec = {
  excludes: '_',
  toDOM() {
    return ['code', { class: 'pm-md-inline-code' }, 0];
  },
  parseDOM: [{ tag: 'code' }],
};

const fontFamily: MarkSpec = {
  attrs: { family: {} },
  toDOM(mark) {
    return ['span', { style: `font-family: ${mark.attrs.family}` }, 0];
  },
  parseDOM: [
    {
      style: 'font-family',
      getAttrs: (value) => {
        if (typeof value !== 'string' || !value) {
          return false;
        }
        return { family: value };
      },
    },
  ],
};

const fontSize: MarkSpec = {
  attrs: { size: {} },
  toDOM(mark) {
    return [
      'span',
      {
        'data-font-size': mark.attrs.size,
        style: `font-size: ${mark.attrs.size}pt`,
      },
      0,
    ];
  },
  // Matches our own output only, so pasted web text doesn't bring its px sizes along.
  parseDOM: [
    {
      tag: 'span[data-font-size]',
      getAttrs(dom) {
        const size = Number((dom as HTMLElement).dataset.fontSize);
        return size > 0 ? { size } : false;
      },
    },
  ],
};

const textColor: MarkSpec = {
  attrs: { color: {} },
  toDOM(mark) {
    // The doc stores the adaptive-ink hex; display resolves it to the theme
    // token so ink stays legible on a dark page. parseDOM folds it back.
    const color =
      mark.attrs.color === ADAPTIVE_INK ? INK_VAR : mark.attrs.color;
    return ['span', { style: `color: ${color}` }, 0];
  },
  parseDOM: [
    {
      style: 'color',
      getAttrs: (value) => {
        if (typeof value !== 'string' || !value) {
          return false;
        }
        return { color: value === INK_VAR ? ADAPTIVE_INK : value };
      },
    },
  ],
};

const link: MarkSpec = {
  attrs: { href: {}, title: { default: null } },
  inclusive: false,
  toDOM(mark) {
    return [
      'a',
      {
        href: mark.attrs.href,
        title: mark.attrs.title,
        rel: 'noopener',
        class: 'pm-link',
      },
      0,
    ];
  },
  parseDOM: [
    {
      tag: 'a[href]',
      getAttrs(dom) {
        const el = dom as HTMLElement;
        return {
          href: el.getAttribute('href'),
          title: el.getAttribute('title'),
        };
      },
    },
  ],
};

const tableSpecs = tableNodes({
  tableGroup: 'block',
  cellContent: 'textblock+',
  cellAttributes: {},
});

const table: NodeSpec = {
  ...tableSpecs.table,
  // Fractions of the table width, one per column; `null` for even columns. Fractions rather than
  // the cell `colwidth` px so a table still fits after the page size changes.
  attrs: { colRatios: { default: null } },
};

export const schema = new Schema({
  nodes: {
    doc,
    paragraph,
    heading,
    bulletListItem,
    orderedListItem,
    checkListItem,
    blockquote,
    hardBreak,
    codeBlock,
    mathBlock,
    mathInline,
    horizontalRule,
    figure,
    pageBreak,
    mention,
    noteLink,
    unknownInline,
    ...tableSpecs,
    table,
    text: { group: 'inline' },
  },
  marks: {
    bold,
    italic,
    underline,
    strikethrough,
    code,
    fontFamily,
    fontSize,
    textColor,
    link,
  },
});
