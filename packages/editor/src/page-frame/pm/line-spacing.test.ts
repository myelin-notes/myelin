import { EditorState, TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { describe, expect, it } from 'vitest';
import { buildKeymap } from './keymap';
import { selectionLineSpacing, setSelectionLineSpacing } from './line-spacing';
import { schema } from './schema';

const { nodes } = schema;

function stateWith(...blocks: ReturnType<typeof nodes.paragraph.create>[]) {
  const doc = nodes.doc.create(null, blocks);
  const state = EditorState.create({ schema, doc });
  return state.apply(
    state.tr.setSelection(TextSelection.create(doc, 1, doc.content.size - 1)),
  );
}

function spacings(state: EditorState): unknown[] {
  const out: unknown[] = [];
  state.doc.forEach((block) => {
    out.push(block.attrs.lineSpacing);
  });
  return out;
}

describe('setSelectionLineSpacing', () => {
  it('overrides text blocks and leaves code blocks alone', () => {
    const state = stateWith(
      nodes.heading.create({ level: 1 }, schema.text('Title')),
      nodes.codeBlock.create(null, schema.text('x = 1')),
      nodes.paragraph.create(null, schema.text('Body')),
    );

    const next = state.apply(
      setSelectionLineSpacing(state, 'double', 'normal'),
    );

    expect(spacings(next)).toEqual(['double', undefined, 'double']);
    expect(selectionLineSpacing(next, 'normal')).toBe('double');
  });

  it('clears the override when the document default is picked', () => {
    const state = stateWith(
      nodes.paragraph.create({ lineSpacing: 'compact' }, schema.text('A')),
      nodes.paragraph.create(null, schema.text('B')),
    );
    expect(selectionLineSpacing(state, 'relaxed')).toBeNull();

    const next = state.apply(
      setSelectionLineSpacing(state, 'relaxed', 'relaxed'),
    );

    expect(spacings(next)).toEqual([null, null]);
    expect(selectionLineSpacing(next, 'relaxed')).toBe('relaxed');
  });
});

describe('Enter', () => {
  function pressEnter(state: EditorState): EditorState {
    let next = state;
    const view = {
      get state() {
        return next;
      },
      dispatch: (tr: Parameters<EditorView['dispatch']>[0]) => {
        next = next.apply(tr);
      },
    } as unknown as EditorView;
    const handled = buildKeymap(schema).props.handleKeyDown?.call(
      null as never,
      view,
      { key: 'Enter' } as KeyboardEvent,
    );
    expect(handled).toBe(true);
    return next;
  }

  function atEndOf(state: EditorState): EditorState {
    return state.apply(state.tr.setSelection(TextSelection.atEnd(state.doc)));
  }

  it('carries a heading override onto the paragraph after it', () => {
    const state = atEndOf(
      stateWith(
        nodes.heading.create(
          { level: 2, lineSpacing: 'relaxed' },
          schema.text('Title'),
        ),
      ),
    );

    const next = pressEnter(state);

    expect(next.doc.child(1).type).toBe(nodes.paragraph);
    expect(spacings(next)).toEqual(['relaxed', 'relaxed']);
  });

  it('carries a list item override onto the next item', () => {
    const state = atEndOf(
      stateWith(
        nodes.bulletListItem.create(
          { lineSpacing: 'double' },
          schema.text('One'),
        ),
      ),
    );

    expect(spacings(pressEnter(state))).toEqual(['double', 'double']);
  });
});
