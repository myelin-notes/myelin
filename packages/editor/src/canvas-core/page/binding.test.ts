import {
  joinBackward,
  setBlockType,
  splitBlock,
  toggleMark,
} from 'prosemirror-commands';
import type { Node as PMNode, Slice } from 'prosemirror-model';
import {
  type Command,
  EditorState,
  type Plugin,
  TextSelection,
  type Transaction,
} from 'prosemirror-state';
import { tableEditing } from 'prosemirror-tables';
import type { EditorView } from 'prosemirror-view';
import { expect, it, vi } from 'vitest';
import { ElementType } from '../../elements/element-type';
import { codeRunStore } from '../../page-frame/pm/code-block/run-store';
import { noteLinkPlugin } from '../../page-frame/pm/markdown/note-links';
import { redo, undo } from '../../page-frame/pm/page-source';
import { schema } from '../../page-frame/pm/schema';
import {
  buildAddTableColumnTransaction,
  buildAddTableRowTransaction,
  buildDeleteTableColumnTransaction,
  buildDeleteTableRowTransaction,
  createTableNode,
} from '../../page-frame/pm/table/commands';
import { testDocument, testHost } from '../../test/canvas-document';
import type { CanvasDocument } from '../document';
import { PageBinding } from './binding';
import { wellFormed } from './schema-map';

const PAGE = '00000000-0000-4000-8000-000000000001';
const { nodes, marks } = schema;

function open(bytes: Uint8Array | null, device: string) {
  const document = testDocument(bytes, testHost(device));
  if (!bytes) {
    document.add(ElementType.PAGE_FRAME, PAGE, {
      displayName: 'Page',
      pageWidth: 600,
      pageHeight: 800,
      pageMargin: 40,
      pageLayout: 'vertical',
      pagePreset: null,
      showPageNumbers: false,
      lineSpacing: 'normal',
      offsetX: 0,
      offsetY: 0,
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
    });
    document.endStep();
  }
  return document;
}

/** The binding in an editor without a DOM: the state, and the plugin's view called as ProseMirror does. */
class Editor {
  public state: EditorState;
  public composing = false;
  private readonly views;

  public constructor(
    public readonly document: CanvasDocument,
    plugins: Plugin[] = [],
    private readonly page = PAGE,
  ) {
    const binding = new PageBinding(document, page);
    this.state = EditorState.create({
      schema,
      doc: binding.doc,
      plugins: [binding.plugin(), ...plugins, tableEditing()],
    });
    this.views = this.state.plugins.map((plugin) =>
      plugin.spec.view?.(this as unknown as EditorView),
    );
  }

  public hasFocus = () => true;

  public get pageId(): string {
    return this.page;
  }

  public dispatch = (tr: Transaction) => {
    const old = this.state;
    this.state = old.apply(tr);
    for (const view of this.views) {
      view?.update?.(this as unknown as EditorView, old);
    }
  };

  public get doc(): PMNode {
    return this.state.doc;
  }

  public set(...blocks: PMNode[]) {
    const { tr } = this.state;
    this.dispatch(tr.replaceWith(0, tr.doc.content.size, blocks));
    this.document.endStep();
  }

  /** The page as somebody opening the saved canvas gets it. */
  public get saved(): PMNode {
    const copy = open(this.document.encode(), 'reader');
    const { doc } = copy.page(PAGE);
    copy.close();
    return doc;
  }
}

function pair(...blocks: PMNode[]): [Editor, Editor] {
  const first = new Editor(open(null, 'first'));
  first.set(...blocks);
  const bytes = first.document.encode();
  return [new Editor(open(bytes, 'a')), new Editor(open(bytes, 'b'))];
}

function sync(a: Editor, b: Editor) {
  const [fromA, fromB] = [a.document.takeUpdate(), b.document.takeUpdate()];
  if (fromB) {
    a.document.applyRemote(fromB);
  }
  if (fromA) {
    b.document.applyRemote(fromA);
  }
}

const p = (text: string) =>
  nodes.paragraph.create(null, text ? schema.text(text) : null);

/** All text, without the line breaks that turn into nodes. */
function textOf(doc: PMNode): string {
  let text = '';
  doc.descendants((node) => {
    text += wellFormed(node.text ?? '').replaceAll('\n', '');
  });
  return text;
}

const ids = (editor: Editor) => [...editor.document.page(editor.pageId).ids];

it('stores every kind of block and inline content', () => {
  const editor = new Editor(open(null, 'a'));
  const cell = (...blocks: PMNode[]) => nodes.table_cell.create(null, blocks);
  const blocks = [
    nodes.heading.create(
      { level: 2, lineSpacing: 'relaxed' },
      schema.text('H'),
    ),
    nodes.paragraph.create(null, [
      schema.text('plain '),
      schema.text('bold', [marks.bold.create()]),
      schema.text('code', [marks.code.create()]),
      schema.text('link', [
        marks.link.create({ href: 'https://a.b', title: 'T' }),
        marks.fontSize.create({ size: 14 }),
      ]),
      schema.text('red', [marks.textColor.create({ color: '#ff0011' })]),
      schema.text('ink', [marks.textColor.create({ color: '#191c1e' })]),
      nodes.mathInline.create(null, schema.text('x^2'), [
        marks.italic.create(),
      ]),
      nodes.hardBreak.create(),
      nodes.mention.create({ id: 'm', label: 'Me' }),
      nodes.noteLink.create({ title: 'Folder/N', noteId: 'n' }),
      schema.text(' é😀'),
    ]),
    nodes.orderedListItem.create({ order: 3 }, schema.text('three')),
    nodes.orderedListItem.create({ order: 4 }, schema.text('four')),
    nodes.orderedListItem.create({ order: 1, indent: 1 }, schema.text('in')),
    nodes.bulletListItem.create({ indent: 2 }, schema.text('b')),
    nodes.checkListItem.create({ checked: true }, schema.text('done')),
    nodes.blockquote.create({ calloutType: 'note' }, schema.text('q')),
    nodes.mathBlock.create(null, schema.text('\\int\nx')),
    nodes.codeBlock.create({ language: 'mermaid' }, schema.text('a-->b')),
    nodes.horizontalRule.create(),
    nodes.pageBreak.create(),
    nodes.figure.create(
      { src: 'https://a.b/c.png', alt: 'alt', width: 0.5, aspect: 1.5 },
      [schema.text('cap '), schema.text('tion', [marks.underline.create()])],
    ),
    nodes.table.create({ colRatios: [0.25, 0.75] }, [
      nodes.table_row.create(null, [
        nodes.table_header.create({ colspan: 2 }, p('head')),
      ]),
      nodes.table_row.create(null, [
        cell(p('one'), nodes.bulletListItem.create(null, schema.text('two'))),
        cell(
          nodes.codeBlock.create({ language: 'py' }, schema.text('a\nb')),
          nodes.paragraph.create(null, [
            nodes.mathInline.create(null, schema.text('y')),
            schema.text('z', [marks.bold.create()]),
          ]),
        ),
      ]),
    ]),
  ];
  editor.set(...blocks);
  expect(editor.saved.toJSON()).toEqual(editor.doc.toJSON());
  expect(editor.doc.children.map((b) => b.toJSON())).toEqual(
    blocks.map((b) => b.toJSON()),
  );
});

it('shows an empty page without storing anything for it', () => {
  const editor = new Editor(open(null, 'a'));
  expect(editor.doc.childCount).toBe(1);
  expect(ids(editor)).toEqual([]);
  editor.dispatch(editor.state.tr.insertText('a', 1));
  editor.dispatch(editor.state.tr.insertText('b', 2));
  expect(ids(editor)).toHaveLength(1);
  expect(editor.saved.textContent).toBe('ab');
});

it('keeps both sides when two people type in one paragraph', () => {
  const [a, b] = pair(p('hello all'));
  a.dispatch(a.state.tr.insertText('l', 5));
  b.dispatch(b.state.tr.insertText(' of you', 10));
  sync(a, b);
  expect(a.doc.textContent).toBe('helllo all of you');
  expect(b.doc.toJSON()).toEqual(a.doc.toJSON());
});

it('leaves one formula when two people change it, on the page and in a cell', () => {
  const formula = () =>
    nodes.paragraph.create(
      null,
      nodes.mathInline.create(null, schema.text('x')),
    );
  const [a, b] = pair(
    formula(),
    nodes.table.create(null, [
      nodes.table_row.create(null, [nodes.table_cell.create(null, formula())]),
    ]),
  );
  const type = (editor: Editor, text: string) => {
    const ends: number[] = [];
    editor.doc.descendants((node, at) => {
      if (node.type === nodes.mathInline) {
        ends.push(at + 1 + node.content.size);
      }
    });
    for (const end of ends.reverse()) {
      editor.dispatch(editor.state.tr.insertText(text, end));
    }
    editor.document.endStep();
  };
  type(a, '+1');
  type(b, '+2');
  sync(a, b);
  const found: string[] = [];
  a.doc.descendants((node) => {
    if (node.type === nodes.mathInline) {
      found.push(node.textContent);
    }
  });
  expect(found).toHaveLength(2);
  expect(['x+1', 'x+2']).toContain(found[0]);
  expect(['x+1', 'x+2']).toContain(found[1]);
  expect(b.doc.toJSON()).toEqual(a.doc.toJSON());
});

it('fills in note links after an edit only, so that opening writes nothing and undo can be redone', async () => {
  const [{ document }] = pair(
    nodes.paragraph.create(null, nodes.noteLink.create({ title: 'N' })),
  );
  const resolve = vi.fn(async () => ({ noteId: 'n', pageFrameId: null }));
  const editor = new Editor(document, [noteLinkPlugin(schema, resolve)]);
  const noteId = () => {
    let id: string | null = null;
    editor.doc.descendants((node) => {
      id = node.attrs.noteId ?? id;
    });
    return id;
  };
  const settle = () => new Promise((done) => setTimeout(done));

  await settle();
  expect(document.takeUpdate()).toBeUndefined();
  editor.dispatch(editor.state.tr.insertText('a', 2));
  document.endStep();
  await settle();
  expect(noteId()).toBe('n');
  undo(editor.state);
  await settle();
  expect(noteId()).toBeNull();
  redo(editor.state);
  expect(noteId()).toBe('n');
});

it('leaves each paragraph its identity through splits, joins and moves', () => {
  const [a] = pair(p('one'), p('two'), p('three'));
  const [one, two, three] = ids(a);
  const at = (text: string, offset: number) => {
    let found = -1;
    a.doc.forEach((node, pos) => {
      if (node.textContent === text) {
        found = pos + 1 + offset;
      }
    });
    return TextSelection.create(a.doc, found);
  };
  a.dispatch(a.state.tr.setSelection(at('two', 0)));
  splitBlock(a.state, a.dispatch);
  expect(ids(a)[2]).toBe(two);
  joinBackward(a.state, a.dispatch);
  expect(ids(a)).toEqual([one, two, three]);

  a.dispatch(a.state.tr.setSelection(at('one', 2)));
  splitBlock(a.state, a.dispatch);
  expect(a.doc.children.map((n) => n.textContent)).toEqual([
    'on',
    'e',
    'two',
    'three',
  ]);
  expect(ids(a)[0]).toBe(one);
  a.dispatch(a.state.tr.setSelection(at('e', 0)));
  joinBackward(a.state, a.dispatch);
  expect(ids(a)).toEqual([one, two, three]);

  const last = a.doc.child(2);
  const from = a.doc.content.size - last.nodeSize;
  a.dispatch(a.state.tr.delete(from, from + last.nodeSize).insert(0, last));
  expect(ids(a)).toEqual([three, one, two]);
});

it('keeps typing in a cell while somebody else changes the columns', () => {
  const [a, b] = pair(createTableNode(schema, 2, 2));
  const cell = (editor: Editor, index: number) => {
    const starts: number[] = [];
    editor.doc.descendants((node, pos) => {
      if (node.type === nodes.table_cell || node.type === nodes.table_header) {
        starts.push(pos + 2);
      }
    });
    return starts[index];
  };
  a.dispatch(buildAddTableColumnTransaction(a.state, 0, 0));
  a.dispatch(buildAddTableRowTransaction(a.state, 0, 1));
  b.dispatch(b.state.tr.insertText('typed', cell(b, 3)));
  sync(a, b);
  expect(b.doc.toJSON()).toEqual(a.doc.toJSON());
  const table = a.doc.child(0);
  expect(table.childCount).toBe(3);
  expect(table.child(1).children.map((c) => c.textContent)).toEqual([
    '',
    '',
    'typed',
  ]);
  expect(a.saved.toJSON()).toEqual(a.doc.toJSON());
});

it('undoes page edits, shows the change and leaves the other person their own', () => {
  const [a, b] = pair(p('one'), p('two'));
  a.dispatch(a.state.tr.insertText('!', 4));
  b.dispatch(b.state.tr.insertText('?', 9));
  sync(a, b);
  undo(a.state, a.dispatch);
  expect(a.doc.children.map((n) => n.textContent)).toEqual(['one', 'two?']);
  expect(a.state.selection.from).toBe(4);
});

it('puts back what a locked page refuses', () => {
  const [a] = pair(p('one'));
  a.document.edit((core) => core.setLocked([PAGE], true));
  a.dispatch(a.state.tr.insertText('x', 1));
  expect(a.doc.textContent).toBe('one');
});

it('stays equal to the document through random edits on two devices', () => {
  let seed = 7;
  const random = (below: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return Math.floor((seed / 2 ** 32) * below);
  };
  const [a, b] = pair(
    p('first 😀 paragraph'),
    nodes.orderedListItem.create({ order: 5 }, schema.text('five')),
    nodes.orderedListItem.create({ order: 6 }, schema.text('six')),
    createTableNode(schema, 2, 3),
    nodes.paragraph.create(null, [
      schema.text('formula '),
      nodes.mathInline.create(null, schema.text('a+b')),
      schema.text(' end'),
    ]),
    nodes.codeBlock.create({ language: 'py' }, schema.text('x = 1\ny = 2')),
    nodes.figure.create({ src: 'a.png' }, schema.text('caption')),
  );
  const initial = a.doc.children;
  const edit = (editor: Editor) => {
    const { state } = editor;
    const size = state.doc.content.size;
    if (size < 80) {
      return editor.dispatch(state.tr.insert(random(2) * size, initial));
    }
    const pos = () => state.doc.resolve(random(size + 1));
    const selected = () => {
      const [x, y] = [pos(), pos()];
      const near = Math.min(size, x.pos + random(12));
      const to = random(4) === 0 ? y : state.doc.resolve(near);
      return state.apply(state.tr.setSelection(TextSelection.between(x, to)));
    };
    const tables: number[] = [];
    state.doc.forEach((node, at) => {
      if (node.type === nodes.table) {
        tables.push(at);
      }
    });
    const s = selected();
    const run = (tr: Transaction | null, sameText = true) => {
      if (tr) {
        const meant = textOf(state.apply(tr).doc);
        editor.dispatch(tr);
        // Correcting the editor afterwards must not hide that something was not stored.
        if (sameText) {
          expect(textOf(editor.doc)).toBe(meant);
        }
      }
    };
    /** ProseMirror's own commands throw on some selections that reach into a table. */
    const command = (make: Command, sameText = true) => {
      let made: Transaction | null = null;
      try {
        make(s, (tr) => {
          made = tr;
        });
      } catch (error) {
        const { name } = error as Error;
        if (name !== 'RangeError' && name !== 'TransformError') {
          throw error;
        }
      }
      run(made, sameText);
    };
    switch (random(12)) {
      case 0:
      case 1:
      case 2:
        return run(s.tr.insertText(['a', 'é', '😀', 'l l'][random(4)]));
      case 3:
        return run(s.tr.deleteSelection());
      case 4:
        return command(splitBlock);
      case 5:
        return command(joinBackward);
      case 6:
        return command(
          toggleMark(marks[['bold', 'code', 'italic'][random(3)]]),
        );
      case 7: {
        const types = ['paragraph', 'heading', 'bulletListItem', 'codeBlock'];
        // A new kind can bring back what the old one could not show.
        return command(setBlockType(nodes[types[random(types.length)]]), false);
      }
      case 8:
        return command(
          setBlockType(nodes.orderedListItem, { order: 1 + random(3) }),
          false,
        );
      case 9: {
        const other = selected().selection;
        const slice = state.doc.slice(other.from, other.to);
        return run(s.tr.replaceSelection(slice));
      }
      case 10: {
        const i = random(state.doc.childCount);
        const node = state.doc.child(i);
        let at = 0;
        for (let k = 0; k < i; k++) {
          at += state.doc.child(k).nodeSize;
        }
        const tr = state.tr.delete(at, at + node.nodeSize);
        return run(tr.insert(0, node));
      }
      default: {
        const table = tables[random(tables.length)];
        if (table === undefined) {
          return;
        }
        const make = [
          buildAddTableColumnTransaction,
          buildAddTableRowTransaction,
          buildDeleteTableColumnTransaction,
          buildDeleteTableRowTransaction,
        ][random(4)];
        return run(make(state, table, random(3)));
      }
    }
  };
  for (let round = 0; round < 400; round++) {
    for (const editor of [a, b]) {
      for (let i = random(4); i > 0; i--) {
        edit(editor);
        const { state } = editor;
        const seen = editor.document.page(PAGE).doc;
        expect(state.doc.toJSON(), `round ${round}`).toEqual(seen.toJSON());
      }
      if (random(8) === 0) {
        editor.document.undo(random(3) === 0);
      }
    }
    sync(a, b);
    expect(a.doc.toJSON(), `after round ${round}`).toEqual(b.doc.toJSON());
  }
  expect(a.saved.toJSON()).toEqual(a.doc.toJSON());
});

const CARD = '00000000-0000-4000-8000-0000000000c1';
const OTHER_PAGE = '00000000-0000-4000-8000-000000000002';

const python = (text: string, blockId: string | null = null) =>
  nodes.codeBlock.create({ language: 'python', blockId }, schema.text(text));

const codeIds = (editor: Editor) => {
  const found: (string | null)[] = [];
  editor.doc.descendants((node) => {
    if (node.type === nodes.codeBlock) {
      found.push(node.attrs.blockId);
    }
  });
  return found;
};

function addCard(editor: Editor, blockId: string) {
  editor.document.add(ElementType.CODE_OUTPUT, CARD, {
    frameUuid: PAGE,
    blockId,
    detached: false,
    savedOutput: null,
    offsetX: 0,
    offsetY: 0,
    scaleX: 1,
    scaleY: 1,
    rotation: 0,
  });
  editor.document.endStep();
}

/** The code block the card is linked to, as [page, block]. */
function link({ document }: Editor) {
  const { fields } = document.record(CARD)!;
  return [fields.frameUuid, fields.blockId];
}

/** A page with a code block between two lines, the block having an output card. */
function withCard() {
  const editor = new Editor(open(null, 'a'));
  editor.set(p('above'), python('print(1)'), p('below'));
  const id = codeIds(editor)[0]!;
  addCard(editor, id);
  return { editor, id };
}

/** From the line above the code block to the line below, as selected with the mouse. */
const around = (editor: Editor) => {
  const { doc } = editor;
  return [doc.child(0).nodeSize - 1, doc.content.size - 'below'.length - 1];
};

function copy(editor: Editor) {
  const [from, to] = around(editor);
  return editor.doc.slice(from, to);
}

function cut(editor: Editor) {
  const [from, to] = around(editor);
  const slice = copy(editor);
  editor.dispatch(editor.state.tr.delete(from, to));
  editor.document.endStep();
  return slice;
}

function paste(editor: Editor, slice: Slice) {
  const end = TextSelection.atEnd(editor.doc);
  editor.dispatch(editor.state.tr.setSelection(end).replaceSelection(slice));
  editor.document.endStep();
}

it('takes the output card along when a code block is cut and pasted, and back on undo', () => {
  const { editor, id } = withCard();
  codeRunStore.start(id, 'python', () => {});
  codeRunStore.appendItem(id, { kind: 'line', stream: 'stdout', text: '1' });
  codeRunStore.finish(id, {
    exitCode: 0,
    durationMs: 1,
    error: null,
    cancelled: false,
  });

  paste(editor, cut(editor));
  const [pasted] = codeIds(editor);
  expect(pasted).not.toBe(id);
  expect(link(editor)).toEqual([PAGE, pasted]);
  expect(codeRunStore.getSession(pasted!)?.items).toHaveLength(1);

  editor.document.undo();
  expect(codeIds(editor)).toEqual([]);
  expect(link(editor)).toEqual([PAGE, id]);
  editor.document.undo();
  expect(codeIds(editor)).toEqual([id]);
  editor.document.undo(true);
  editor.document.undo(true);
  expect(codeIds(editor)).toEqual([pasted]);
  expect(link(editor)).toEqual([PAGE, pasted]);
});

it('takes the output card to another page of the note', () => {
  const { editor } = withCard();
  editor.document.add(ElementType.PAGE_FRAME, OTHER_PAGE, {
    ...editor.document.record(PAGE)!.fields,
  });
  editor.document.endStep();
  const other = new Editor(editor.document, [], OTHER_PAGE);

  paste(other, cut(editor));

  expect(link(other)).toEqual([OTHER_PAGE, codeIds(other)[0]]);
});

it('takes the output card into a table cell of another page', () => {
  const { editor, id } = withCard();
  editor.document.add(ElementType.PAGE_FRAME, OTHER_PAGE, {
    ...editor.document.record(PAGE)!.fields,
  });
  editor.document.endStep();
  const other = new Editor(editor.document, [], OTHER_PAGE);
  other.set(createTableNode(schema, 1, 1));
  const block = cut(editor).content.child(1);

  other.dispatch(other.state.tr.replaceWith(3, 5, block));

  expect(codeIds(other)).toEqual([id]);
  expect(link(other)).toEqual([OTHER_PAGE, id]);
});

it('leaves the card where it is while a block still holds its id', () => {
  const { editor, id } = withCard();
  paste(editor, copy(editor));
  expect(new Set(codeIds(editor)).size).toBe(2);
  expect(link(editor)).toEqual([PAGE, id]);
});

it('gives the card to the first of two pastes only', () => {
  const { editor } = withCard();
  const slice = cut(editor);
  paste(editor, slice);
  const [first] = codeIds(editor);
  paste(editor, slice);
  expect(new Set(codeIds(editor)).size).toBe(2);
  expect(link(editor)).toEqual([PAGE, first]);
});

it('links the card to the pasted block for a peer that still had the original', () => {
  const { editor, id } = withCard();
  const peer = new Editor(open(editor.document.encode(), 'b'));
  editor.document.takeUpdate();

  paste(editor, cut(editor));
  peer.dispatch(peer.state.tr.insertText('# ', peer.doc.child(0).nodeSize + 1));
  expect(link(peer)).toEqual([PAGE, id]);
  sync(editor, peer);

  expect(peer.doc.toJSON()).toEqual(editor.doc.toJSON());
  expect(link(peer)).toEqual([PAGE, codeIds(peer)[0]]);
  expect(link(editor)).toEqual(link(peer));
});

it('does not give a code block copied into a table cell the id of the original', () => {
  const { editor, id } = withCard();
  const slice = copy(editor);
  editor.dispatch(
    editor.state.tr.insert(0, createTableNode(schema, 1, 1)).scrollIntoView(),
  );
  const inCell = 3;
  editor.dispatch(
    editor.state.tr.replaceWith(inCell, inCell + 2, slice.content.child(1)),
  );

  const [cell, original] = codeIds(editor);
  expect(original).toBe(id);
  expect(cell).not.toBe(id);
  expect(link(editor)).toEqual([PAGE, id]);
  expect(editor.saved.toJSON()).toEqual(editor.doc.toJSON());
});

it('leaves the card behind when a code block is cut out of a table cell', () => {
  const editor = new Editor(open(null, 'a'));
  const id = crypto.randomUUID();
  editor.set(
    nodes.table.create(null, [
      nodes.table_row.create(null, [
        nodes.table_cell.create(null, [python('print(1)', id)]),
      ]),
    ]),
    p(''),
  );
  addCard(editor, id);
  const block = python('print(1)', id);

  editor.dispatch(editor.state.tr.delete(3, 3 + block.nodeSize));
  editor.dispatch(editor.state.tr.insert(editor.doc.content.size, block));

  expect(codeIds(editor)[0]).not.toBe(id);
  expect(link(editor)).toEqual([PAGE, id]);
});

it('holds remote changes on a page while an input method composes, then keeps the caret', () => {
  vi.useFakeTimers();
  const [a, b] = pair(p('a😀 e'));
  const { handleDOMEvents } = a.state.plugins[0].props;
  const compose = (name: 'compositionstart' | 'compositionend') =>
    handleDOMEvents?.[name]?.call(
      a.state.plugins[0],
      a as unknown as EditorView,
      {} as CompositionEvent,
    );
  a.dispatch(a.state.tr.setSelection(TextSelection.atEnd(a.doc)));

  compose('compositionstart');
  a.composing = true;
  a.dispatch(a.state.tr.insertText('にほん'));
  // Shares its first UTF-16 half with the emoji after it.
  b.dispatch(b.state.tr.insertText('😂', 2));
  a.document.applyRemote(b.document.takeUpdate() as Uint8Array);
  expect(a.doc.textContent).toBe('a😀 eにほん');

  const to = a.state.selection.from;
  a.dispatch(a.state.tr.insertText('日本', to - 3, to));
  a.composing = false;
  compose('compositionend');
  vi.runAllTimers();

  expect(a.doc.textContent).toBe('a😂😀 e日本');
  expect(a.state.selection.from).toBe(a.doc.content.size - 1);
  sync(a, b);
  expect(b.doc.toJSON()).toEqual(a.doc.toJSON());
  vi.useRealTimers();
});
