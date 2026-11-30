import type { Node as PMNode } from 'prosemirror-model';
import { EditorState, TextSelection } from 'prosemirror-state';
import { describe, expect, it } from 'vitest';
import { schema } from '../schema';
import { mathPreviewPlugin } from './plugin';

function paragraph(...content: (string | PMNode)[]): PMNode {
  return schema.nodes.paragraph.create(
    null,
    content.map((part) =>
      typeof part === 'string' ? schema.text(part) : part,
    ),
  );
}

function editingAt(doc: PMNode, from: number, to = from) {
  const plugin = mathPreviewPlugin();
  let state = EditorState.create({ schema, doc, plugins: [plugin] });
  state = state.apply(
    state.tr.setSelection(TextSelection.create(state.doc, from, to)),
  );
  return (plugin.getState(state)?.find() ?? []).map((deco) => ({
    from: deco.from,
    to: deco.to,
  }));
}

describe('mathPreviewPlugin', () => {
  const block = schema.nodes.mathBlock.create(null, schema.text('x'));
  const blockDoc = schema.nodes.doc.create(null, [
    paragraph('before'),
    block,
    paragraph('after'),
  ]);

  it('marks a math block as editing only while the selection is inside it', () => {
    expect(editingAt(blockDoc, 9)).toEqual([{ from: 8, to: 11 }]);
    expect(editingAt(blockDoc, 13)).toEqual([]);
  });

  it('keeps the preview when a selection runs past the formula', () => {
    expect(editingAt(blockDoc, 2, blockDoc.content.size - 2)).toEqual([]);
  });

  it('marks inline math as editing while the caret is inside it', () => {
    const inline = schema.nodes.mathInline.create(null, schema.text('y^2'));
    const doc = schema.nodes.doc.create(null, [paragraph('a ', inline, ' b')]);
    // The formula opens at 3; its source spans 4..7.
    expect(editingAt(doc, 5)).toEqual([{ from: 3, to: 8 }]);
    expect(editingAt(doc, 3)).toEqual([]);
    expect(editingAt(doc, 8)).toEqual([]);
  });
});
