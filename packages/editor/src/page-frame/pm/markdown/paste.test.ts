import { EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { describe, expect, it } from 'vitest';
import { parseMarkdownToDoc } from '../../markdown/parser';
import { schema } from '../schema';
import {
  buildMarkdownPasteSlice,
  buildMarkdownPasteTransaction,
  hasParsedMarkdownBlock,
  markdownPastePlugin,
} from './paste';

describe('markdown paste', () => {
  it('uses the markdown parser output to decide when paste should handle blocks', () => {
    expect(
      hasParsedMarkdownBlock(parseMarkdownToDoc('# Heading', schema)),
    ).toBe(true);
    expect(hasParsedMarkdownBlock(parseMarkdownToDoc('- Item', schema))).toBe(
      true,
    );
    expect(
      hasParsedMarkdownBlock(parseMarkdownToDoc('- [ ] Item', schema)),
    ).toBe(true);
    expect(hasParsedMarkdownBlock(parseMarkdownToDoc('1. Item', schema))).toBe(
      true,
    );
    expect(
      hasParsedMarkdownBlock(
        parseMarkdownToDoc(
          ['```ts', 'const value = 1;', '```'].join('\n'),
          schema,
        ),
      ),
    ).toBe(true);
    expect(
      hasParsedMarkdownBlock(
        parseMarkdownToDoc(['| A | B |', '| --- | --- |'].join('\n'), schema),
      ),
    ).toBe(true);
  });

  it('leaves inline-only markdown paste on the default paste path', () => {
    expect(buildMarkdownPasteSlice('Plain **bold** and `code`.', schema)).toBe(
      null,
    );
  });

  it('inserts parsed markdown blocks instead of plain paragraphs', () => {
    const state = EditorState.create({
      schema,
      doc: parseMarkdownToDoc('', schema),
    });
    const markdown = [
      '# Heading',
      '',
      '- **First**',
      '- [x] Checked',
      '2. Second',
      '',
      '```ts',
      'const value = 1;',
      '```',
    ].join('\n');
    const tr = buildMarkdownPasteTransaction(state, markdown);

    expect(tr).not.toBeNull();
    expect(state.apply(tr!).doc.toJSON()).toEqual({
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 1, lineSpacing: null },
          content: [{ type: 'text', text: 'Heading' }],
        },
        {
          type: 'bulletListItem',
          attrs: { indent: 0, lineSpacing: null },
          content: [{ type: 'text', text: 'First', marks: [{ type: 'bold' }] }],
        },
        {
          type: 'checkListItem',
          attrs: { checked: true, indent: 0, lineSpacing: null },
          content: [{ type: 'text', text: 'Checked' }],
        },
        {
          type: 'orderedListItem',
          attrs: { order: 2, indent: 0, lineSpacing: null },
          content: [{ type: 'text', text: 'Second' }],
        },
        {
          type: 'codeBlock',
          attrs: { language: 'ts', blockId: null },
          content: [{ type: 'text', text: 'const value = 1;' }],
        },
      ],
    });
  });

  it('leaves what was copied out of an editor to the blocks in its HTML', () => {
    const view = {
      state: EditorState.create({ schema }),
      dispatch: () => {},
    } as unknown as EditorView;
    // What copying a paragraph and a Python block puts on the clipboard.
    const data: Record<string, string> = {
      'text/plain': 'above\n\n# compute\nprint(1)',
      'text/html':
        '<p data-pm-slice="1 1 []">above</p><pre data-language="python" data-block-id="x"><code># compute\nprint(1)</code></pre>',
    };
    const event = {
      clipboardData: { getData: (type: string) => data[type] ?? '' },
      preventDefault: () => {},
    } as unknown as ClipboardEvent;
    const plugin = markdownPastePlugin();
    const paste = () =>
      plugin.props.handlePaste?.call(plugin, view, event, undefined as never);

    expect(paste()).toBe(false);
    data['text/html'] = '';
    expect(paste()).toBe(true);
  });
});
