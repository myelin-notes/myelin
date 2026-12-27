import { EditorState } from 'prosemirror-state';
import { expect, it } from 'vitest';
import { anchorGapsKey, anchorGapsPlugin } from './anchoring';
import { schema } from './schema';

it('moves a gap with its text, and keeps it when the text is deleted', () => {
  const paragraph = (text: string) =>
    schema.node('paragraph', null, schema.text(text));
  let state = EditorState.create({
    doc: schema.node('doc', null, [paragraph('above'), paragraph('below')]),
    plugins: [anchorGapsPlugin()],
  });
  state = state.apply(
    state.tr.setMeta(anchorGapsKey, [{ id: 'image', pos: 10, height: 120 }]),
  );
  state = state.apply(state.tr.insertText('new', 10));
  expect(anchorGapsKey.getState(state)?.[0].pos).toBe(13);
  state = state.apply(state.tr.delete(7, 17));
  expect(anchorGapsKey.getState(state)).toEqual([
    { id: 'image', pos: 7, height: 120 },
  ]);
});
