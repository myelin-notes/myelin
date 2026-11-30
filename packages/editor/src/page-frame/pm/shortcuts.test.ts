import type { Node as PMNode } from 'prosemirror-model';
import {
  EditorState,
  type Plugin,
  TextSelection,
  type Transaction,
} from 'prosemirror-state';
import { describe, expect, it } from 'vitest';
import {
  codeFenceInputRules,
  enterFenceShortcut,
} from './code-block/shortcuts';
import { mathInputRules } from './math/shortcuts';
import { schema } from './schema';
import { typeText } from './type-text.test-helper';

function emptyState(): EditorState {
  const doc = schema.nodes.doc.create(null, schema.nodes.paragraph.create());
  return EditorState.create({
    schema,
    doc,
    selection: TextSelection.create(doc, 1),
  });
}

function typed(text: string, plugin: Plugin): PMNode {
  return typeText(emptyState(), text, plugin).doc;
}

function pressEnter(state: EditorState): EditorState | null {
  let next: EditorState | null = null;
  enterFenceShortcut(state, (tr: Transaction) => {
    next = state.apply(tr);
  });
  return next;
}

describe('code fence shortcut', () => {
  it('opens a code block in the typed language on space', () => {
    const block = typed('```py ', codeFenceInputRules()).firstChild!;
    expect(block.type.name).toBe('codeBlock');
    expect(block.attrs.language).toBe('py');
    expect(block.textContent).toBe('');
  });

  it('opens a code block on Enter after the fence', () => {
    const state = typeText(emptyState(), '```', codeFenceInputRules());
    const next = pressEnter(state);
    expect(next?.doc.firstChild?.type.name).toBe('codeBlock');
    expect(next?.doc.firstChild?.attrs.language).toBeNull();
    expect(next?.selection.$from.parent.type.name).toBe('codeBlock');
  });

  it('leaves a fence with text after it alone', () => {
    const state = typeText(emptyState(), 'see ```', codeFenceInputRules());
    expect(pressEnter(state)).toBeNull();
  });
});

describe('math shortcuts', () => {
  it('opens a math block on $$ and Enter', () => {
    const state = typeText(emptyState(), '$$', mathInputRules(schema));
    expect(pressEnter(state)?.doc.firstChild?.type.name).toBe('mathBlock');
  });

  it('reads a single-line $$x$$ paragraph as a math block', () => {
    const block = typed('$$x^2$$', mathInputRules(schema)).firstChild!;
    expect(block.type.name).toBe('mathBlock');
    expect(block.textContent).toBe('x^2');
  });

  it('turns a closed $…$ into an inline formula', () => {
    const paragraph = typed('area $\\pi r^2$', mathInputRules(schema))
      .firstChild!;
    expect(paragraph.toJSON()).toEqual({
      type: 'paragraph',
      attrs: { lineSpacing: null },
      content: [
        { type: 'text', text: 'area ' },
        {
          type: 'mathInline',
          content: [{ type: 'text', text: '\\pi r^2' }],
        },
      ],
    });
  });

  it('leaves prices as text', () => {
    const paragraph = typed('costs $5 and $', mathInputRules(schema))
      .firstChild!;
    expect(paragraph.textContent).toBe('costs $5 and $');
    expect(paragraph.childCount).toBe(1);
  });
});
