import type { Node as PMNode } from 'prosemirror-model';
import { EditorState, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { describe, expect, it } from 'vitest';
import { PageBinding } from '../canvas-core/page/binding';
import { PageFrameElement } from '../elements/page-frame-element';
import { testDocument, testStore } from '../test/canvas-document';
import { parseMarkdownToDoc } from './markdown/parser';
import { serializeDocToMarkdown } from './markdown/serializer';
import { resolveNoteLinksInDoc } from './pm/markdown/note-links';
import { schema } from './pm/schema';

/** `doc` as somebody opening the saved canvas gets it. */
function saved(doc: PMNode): PMNode {
  const { document, store } = testStore();
  const { uuid } = store.addElement((id) => new PageFrameElement(id));
  const binding = new PageBinding(document, uuid);
  let state = EditorState.create({
    doc: binding.doc,
    plugins: [binding.plugin()],
  });
  const view = {
    get state() {
      return state;
    },
    composing: false,
    hasFocus: () => true,
    dispatch: (tr: Transaction) => {
      const old = state;
      state = old.apply(tr);
      bound?.update?.(view, old);
    },
  } as unknown as EditorView;
  const bound = state.plugins[0].spec.view?.(view);
  view.dispatch(
    state.tr.replaceWith(0, state.doc.content.size, doc.content.content),
  );
  return testDocument(document.encode()).page(uuid).doc;
}

describe('page-frame content shape', () => {
  it('imports headings, quotes, and list items as text blocks rather than atomic embeds', () => {
    const doc = parseMarkdownToDoc(
      [
        '### Heading',
        '',
        '> quoted line',
        '> continued',
        '',
        '    - nested bullet',
        '  3. ordered child',
        '',
        'plain paragraph',
        '',
        '---',
      ].join('\n'),
      schema,
    );

    const blocks: Array<{
      isTextblock: boolean;
      text: string;
      type: string;
    }> = [];
    doc.forEach((node) => {
      blocks.push({
        type: node.type.name,
        isTextblock: node.isTextblock,
        text: node.textContent,
      });
    });

    expect(blocks).toEqual([
      { type: 'heading', isTextblock: true, text: 'Heading' },
      { type: 'blockquote', isTextblock: true, text: 'quoted line continued' },
      { type: 'bulletListItem', isTextblock: true, text: 'nested bullet' },
      { type: 'orderedListItem', isTextblock: true, text: 'ordered child' },
      { type: 'paragraph', isTextblock: true, text: 'plain paragraph' },
      { type: 'horizontalRule', isTextblock: false, text: '' },
    ]);
  });

  it('imports Obsidian-style callouts as editable blockquotes', () => {
    const markdown = [
      '> [!info] Info',
      '> This note is for practicing and testing different css and templater snippets.',
    ].join('\n');
    const doc = parseMarkdownToDoc(markdown, schema);

    expect(doc.toJSON()).toEqual({
      type: 'doc',
      content: [
        {
          type: 'blockquote',
          attrs: { calloutType: 'info', lineSpacing: null },
          content: [
            { type: 'text', text: 'Info', marks: [{ type: 'bold' }] },
            { type: 'hardBreak' },
            {
              type: 'text',
              text: 'This note is for practicing and testing different css and templater snippets.',
            },
          ],
        },
      ],
    });

    const roundTripped = saved(doc);

    expect(roundTripped.toJSON()).toEqual(doc.toJSON());
    expect(serializeDocToMarkdown(roundTripped)).toBe(`${markdown}\n`);
  });

  it('preserves rich-text paragraphs through a saved page', () => {
    const doc = parseMarkdownToDoc(
      'Hello **bold** [link](https://example.com) ![diagram](https://example.com/a.png) `inline`',
      schema,
    );
    const roundTripped = saved(doc);
    const paragraph = roundTripped.firstChild;
    const paragraphJson = roundTripped.toJSON().content?.[0];
    const childTypes: string[] = [];

    paragraph?.forEach((child) => {
      childTypes.push(child.type.name);
    });

    expect(roundTripped.toJSON()).toEqual(doc.toJSON());
    // The image moves out of the running text into a figure after it, as the editor shows it.
    expect(roundTripped.child(1).toJSON()).toEqual(
      expect.objectContaining({
        type: 'figure',
        attrs: expect.objectContaining({
          src: 'https://example.com/a.png',
          alt: 'diagram',
        }),
      }),
    );
    expect(paragraph?.type.name).toBe('paragraph');
    expect(paragraph?.isTextblock).toBe(true);
    expect(paragraphJson).toEqual(
      expect.objectContaining({
        type: 'paragraph',
        attrs: { lineSpacing: null },
        content: expect.arrayContaining([
          { type: 'text', text: 'Hello ' },
          { type: 'text', text: 'bold', marks: [{ type: 'bold' }] },
          {
            type: 'text',
            text: 'link',
            marks: [
              {
                type: 'link',
                attrs: { href: 'https://example.com', title: null },
              },
            ],
          },
          { type: 'text', text: ' ' },
          { type: 'text', text: 'inline', marks: [{ type: 'code' }] },
        ]),
      }),
    );
  });

  it('round-trips checklist items through a saved page and markdown export', () => {
    const markdown = [
      '- [ ] open item',
      '- [x] done item',
      '  - [x] nested done',
      '- [ ]',
    ].join('\n');
    const doc = parseMarkdownToDoc(markdown, schema);
    const roundTripped = saved(doc);

    expect(doc.toJSON()).toEqual({
      type: 'doc',
      content: [
        {
          type: 'checkListItem',
          attrs: { checked: false, indent: 0, lineSpacing: null },
          content: [{ type: 'text', text: 'open item' }],
        },
        {
          type: 'checkListItem',
          attrs: { checked: true, indent: 0, lineSpacing: null },
          content: [{ type: 'text', text: 'done item' }],
        },
        {
          type: 'checkListItem',
          attrs: { checked: true, indent: 1, lineSpacing: null },
          content: [{ type: 'text', text: 'nested done' }],
        },
        {
          type: 'checkListItem',
          attrs: { checked: false, indent: 0, lineSpacing: null },
        },
      ],
    });
    expect(roundTripped.toJSON()).toEqual(doc.toJSON());
    expect(serializeDocToMarkdown(roundTripped)).toBe(
      `${[
        '- [ ] open item',
        '',
        '- [x] done item',
        '',
        '  - [x] nested done',
        '',
        '- [ ]',
      ].join('\n')}\n`,
    );
  });

  it('resolves note links to note ids in the ProseMirror state and markdown export', async () => {
    const markdown = 'See [[Alpha Note]] and [[Missing Note]].';
    const doc = await resolveNoteLinksInDoc(
      parseMarkdownToDoc(markdown, schema),
      schema,
      async (title) => ({
        noteId: title === 'Alpha Note' ? 'note-1' : null,
        pageFrameId: null,
      }),
    );
    const roundTripped = saved(doc);

    expect(doc.toJSON()).toEqual({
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
                title: 'Alpha Note',
                noteId: 'note-1',
                pageFrameId: null,
              },
            },
            { type: 'text', text: ' and ' },
            {
              type: 'noteLink',
              attrs: { title: 'Missing Note', noteId: null, pageFrameId: null },
            },
            { type: 'text', text: '.' },
          ],
        },
      ],
    });
    expect(roundTripped.toJSON()).toEqual(doc.toJSON());
    expect(serializeDocToMarkdown(roundTripped)).toBe(`${markdown}\n`);
  });

  it('round-trips triple-asterisk bold italics through page-frame markdown', () => {
    const markdown = '***bold italics***';
    const doc = parseMarkdownToDoc(markdown, schema);
    const roundTripped = saved(doc);

    expect(doc.toJSON()).toEqual({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { lineSpacing: null },
          content: [
            {
              type: 'text',
              text: 'bold italics',
              marks: [{ type: 'bold' }, { type: 'italic' }],
            },
          ],
        },
      ],
    });
    expect(roundTripped.toJSON()).toEqual(doc.toJSON());
    expect(serializeDocToMarkdown(roundTripped)).toBe(`${markdown}\n`);
  });

  it('keeps bold italics, normal bold, and normal italics distinct when they appear side by side', () => {
    const markdown = '***bold italics*** **normal bold** *normal italics*';
    const doc = parseMarkdownToDoc(markdown, schema);
    const roundTripped = saved(doc);

    expect(doc.toJSON()).toEqual({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { lineSpacing: null },
          content: [
            {
              type: 'text',
              text: 'bold italics',
              marks: [{ type: 'bold' }, { type: 'italic' }],
            },
            { type: 'text', text: ' ' },
            {
              type: 'text',
              text: 'normal bold',
              marks: [{ type: 'bold' }],
            },
            { type: 'text', text: ' ' },
            {
              type: 'text',
              text: 'normal italics',
              marks: [{ type: 'italic' }],
            },
          ],
        },
      ],
    });
    expect(roundTripped.toJSON()).toEqual(doc.toJSON());
    expect(serializeDocToMarkdown(roundTripped)).toBe(`${markdown}\n`);
  });

  it('preserves fenced code blocks through a saved page and markdown export', () => {
    const markdown = ['```ts', 'const answer = 42;', '```'].join('\n');
    const doc = parseMarkdownToDoc(markdown, schema);
    const roundTripped = saved(doc);

    expect(doc.toJSON()).toEqual({
      type: 'doc',
      content: [
        {
          type: 'codeBlock',
          attrs: { language: 'ts', blockId: null },
          content: [{ type: 'text', text: 'const answer = 42;' }],
        },
      ],
    });
    expect(roundTripped.firstChild?.toJSON()).toMatchObject({
      attrs: { language: 'ts' },
      content: [{ type: 'text', text: 'const answer = 42;' }],
    });
    expect(serializeDocToMarkdown(roundTripped)).toBe(`${markdown}\n`);
  });

  it('preserves markdown tables through a saved page and markdown export', () => {
    const markdown = [
      '| Name | Score |',
      '| --- | --- |',
      '| Ada | 42 |',
      '| Grace | 99 |',
    ].join('\n');
    const doc = parseMarkdownToDoc(markdown, schema);
    const roundTripped = saved(doc);
    const table = doc.firstChild;

    expect(table?.type.name).toBe('table');
    expect(table?.childCount).toBe(3);
    expect(table?.child(0).child(0).type.name).toBe('table_header');
    expect(table?.child(1).child(0).textContent).toBe('Ada');
    expect(table?.child(2).child(1).textContent).toBe('99');
    expect(roundTripped.toJSON()).toEqual(doc.toJSON());
    expect(serializeDocToMarkdown(roundTripped)).toBe(`${markdown}\n`);
  });
});
