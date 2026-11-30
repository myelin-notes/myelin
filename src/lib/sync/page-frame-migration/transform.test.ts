import type { Node as PMNode } from 'prosemirror-model';
import { describe, expect, it } from 'vitest';
import {
  prosemirrorToYXmlFragment,
  yXmlFragmentToProseMirrorRootNode,
} from 'y-prosemirror';
import * as Y from 'yjs';
import { schema } from '@myelin/editor/page-frame/pm/schema';
import { migratePageFrame } from './migrate';
import { schemaV2 } from './schema-v2';
import { migrateDoc } from './transform';

const v2 = schemaV2;

function v2Doc(...blocks: PMNode[]): PMNode {
  return v2.nodes.doc.create(null, blocks);
}

function v2Paragraph(...content: (string | PMNode)[]): PMNode {
  return v2.nodes.paragraph.create(
    null,
    content.map((part) => (typeof part === 'string' ? v2.text(part) : part)),
  );
}

function migrated(...blocks: PMNode[]): unknown {
  return migrateDoc(v2Doc(...blocks), 2).toJSON();
}

describe('migrateDoc', () => {
  it('moves a code fence into the language attr and keeps the block id', () => {
    const block = v2.nodes.codeBlock.create(
      { blockId: 'run-1' },
      v2.text('```py\nx = 1\nprint(x)\n```'),
    );
    expect(migrated(block)).toEqual({
      type: 'doc',
      content: [
        {
          type: 'codeBlock',
          attrs: { language: 'py', blockId: 'run-1' },
          content: [{ type: 'text', text: 'x = 1\nprint(x)' }],
        },
      ],
    });
  });

  it('treats a bare fence as plain text', () => {
    const block = v2.nodes.codeBlock.create(null, v2.text('```\nplain\n```'));
    expect(migrated(block)).toMatchObject({
      content: [
        {
          attrs: { language: null },
          content: [{ text: 'plain' }],
        },
      ],
    });
  });

  it('strips the $$ lines from a math block', () => {
    const block = v2.nodes.mathBlock.create(
      null,
      v2.text('$$\n\\frac{a}{b}\n$$'),
    );
    expect(migrated(block)).toEqual({
      type: 'doc',
      content: [
        {
          type: 'mathBlock',
          content: [{ type: 'text', text: '\\frac{a}{b}' }],
        },
      ],
    });
  });

  it('turns a callout marker into calloutType and its title into a bold first line', () => {
    const quote = v2.nodes.blockquote.create(null, [
      v2.text('[!warning] Careful'),
      v2.nodes.hardBreak.create(),
      v2.text('Body'),
    ]);
    expect(migrated(quote)).toEqual({
      type: 'doc',
      content: [
        {
          type: 'blockquote',
          attrs: { calloutType: 'warning', lineSpacing: null },
          content: [
            { type: 'text', text: 'Careful', marks: [{ type: 'bold' }] },
            { type: 'hardBreak' },
            { type: 'text', text: 'Body' },
          ],
        },
      ],
    });
  });

  it('drops a bare callout marker line along with its line break', () => {
    const quote = v2.nodes.blockquote.create(null, v2.text('[!note]\nBody'));
    expect(migrated(quote)).toEqual({
      type: 'doc',
      content: [
        {
          type: 'blockquote',
          attrs: { calloutType: 'note', lineSpacing: null },
          content: [{ type: 'text', text: 'Body' }],
        },
      ],
    });
  });

  it('leaves a plain quote as a quote', () => {
    const quote = v2.nodes.blockquote.create(null, v2.text('Just a quote'));
    expect(migrated(quote)).toEqual({
      type: 'doc',
      content: [
        {
          type: 'blockquote',
          attrs: { calloutType: null, lineSpacing: null },
          content: [{ type: 'text', text: 'Just a quote' }],
        },
      ],
    });
  });

  it('converts inline math source into formula nodes, but not inside code', () => {
    const code = v2.text('$a$', [v2.marks.code.create()]);
    const paragraph = v2Paragraph('Price \\$5, area $\\pi r^2$, code ', code);
    expect(migrated(paragraph)).toEqual({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { lineSpacing: null },
          content: [
            { type: 'text', text: 'Price $5, area ' },
            {
              type: 'mathInline',
              content: [{ type: 'text', text: '\\pi r^2' }],
            },
            { type: 'text', text: ', code ' },
            { type: 'text', text: '$a$', marks: [{ type: 'code' }] },
          ],
        },
      ],
    });
  });

  it('turns marked [[…]] text into a note link that keeps its ids', () => {
    const link = v2.text('[[Folder/Alpha#Draft]]', [
      v2.marks.noteLink.create({
        title: 'Folder/Alpha#Draft',
        noteId: 'note-1',
        pageFrameId: 'frame-1',
      }),
    ]);
    expect(migrated(v2Paragraph('See ', link, '.'))).toEqual({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { lineSpacing: null },
          content: [
            { type: 'text', text: 'See ' },
            {
              type: 'noteLink',
              attrs: {
                title: 'Folder/Alpha#Draft',
                noteId: 'note-1',
                pageFrameId: 'frame-1',
              },
            },
            { type: 'text', text: '.' },
          ],
        },
      ],
    });
  });

  it('moves an image inside running text into a figure after its paragraph', () => {
    const paragraph = v2Paragraph('Look: ![cat](cat.png) and more');
    expect(migrated(paragraph)).toEqual({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { lineSpacing: null },
          content: [{ type: 'text', text: 'Look:  and more' }],
        },
        {
          type: 'figure',
          attrs: { src: 'cat.png', alt: 'cat', width: 1, aspect: null },
        },
      ],
    });
  });

  it('converts math in table cells without pulling figures out of them', () => {
    const cell = v2.nodes.table_cell.create(
      null,
      v2Paragraph('$x$ ![a](b.png)'),
    );
    const table = v2.nodes.table.create(null, [
      v2.nodes.table_row.create(null, [cell]),
    ]);
    const result = migrateDoc(v2Doc(table), 2);
    const paragraph = result.firstChild?.firstChild?.firstChild?.firstChild;
    expect(paragraph?.toJSON()).toEqual({
      type: 'paragraph',
      attrs: { lineSpacing: null },
      content: [
        { type: 'mathInline', content: [{ type: 'text', text: 'x' }] },
        { type: 'text', text: ' ![a](b.png)' },
      ],
    });
  });

  it('applies the format 1 conversion of literal emphasis first', () => {
    expect(migrateDoc(v2Doc(v2Paragraph('a **b** c')), 1).toJSON()).toEqual({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { lineSpacing: null },
          content: [
            { type: 'text', text: 'a ' },
            { type: 'text', text: 'b', marks: [{ type: 'bold' }] },
            { type: 'text', text: ' c' },
          ],
        },
      ],
    });
  });
});

function v2Frame(doc: PMNode): { ydoc: Y.Doc; yMap: Y.Map<unknown> } {
  const ydoc = new Y.Doc();
  const yMap = ydoc.getMap<unknown>('frame');
  ydoc.transact(() => {
    yMap.set('contentFormat', 2);
    prosemirrorToYXmlFragment(doc, ydoc.getXmlFragment('content'));
  });
  return { ydoc, yMap };
}

function readV3(ydoc: Y.Doc): unknown {
  return yXmlFragmentToProseMirrorRootNode(
    ydoc.getXmlFragment('content'),
    schema,
  ).toJSON();
}

describe('migratePageFrame', () => {
  const source = v2Doc(
    v2Paragraph('Intro'),
    v2.nodes.codeBlock.create(null, v2.text('```ts\nconst a = 1;\n```')),
    v2.nodes.mathBlock.create(null, v2.text('$$\nx\n$$')),
  );

  it('rewrites the fragment once and records the format', () => {
    const { ydoc, yMap } = v2Frame(source);
    expect(migratePageFrame(yMap, ydoc.getXmlFragment('content'))).toBe(true);
    expect(yMap.get('contentFormat')).toBe(3);
    expect(readV3(ydoc)).toEqual(migrateDoc(source, 2).toJSON());
    expect(migratePageFrame(yMap, ydoc.getXmlFragment('content'))).toBe(false);
  });

  it('converges when two devices migrate the same frame before syncing', () => {
    const { ydoc: first, yMap: firstMap } = v2Frame(source);
    const second = new Y.Doc();
    Y.applyUpdate(second, Y.encodeStateAsUpdate(first));

    migratePageFrame(firstMap, first.getXmlFragment('content'));
    migratePageFrame(
      second.getMap<unknown>('frame'),
      second.getXmlFragment('content'),
    );
    Y.applyUpdate(first, Y.encodeStateAsUpdate(second));
    Y.applyUpdate(second, Y.encodeStateAsUpdate(first));

    expect(readV3(first)).toEqual(migrateDoc(source, 2).toJSON());
    expect(readV3(second)).toEqual(readV3(first));
  });
});
