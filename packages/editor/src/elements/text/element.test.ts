import { type Command, TextSelection } from 'prosemirror-state';
import type { DirectEditorProps, EditorView } from 'prosemirror-view';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CanvasDocument } from '../../canvas-core/document';
import type { CanvasViewport } from '../../canvas-viewport';
import type { DrawableCanvas } from '../../drawable-canvas';
import { testDocument, testHost, testStore } from '../../test/canvas-document';
import { TextElement } from './element';

/** The DOM stops here: state, dispatch and composition events are what the element relies on. */
vi.mock('prosemirror-view', () => ({
  EditorView: class {
    public composing = false;
    public readonly dom = {
      classList: { add: () => {} },
      dataset: {},
      style: {},
      scrollHeight: 0,
      blur: () => {},
    };
    public state;

    public constructor(
      _host: unknown,
      public readonly props: DirectEditorProps,
    ) {
      this.state = props.state;
    }

    public updateState(state: EditorView['state']) {
      this.state = state;
    }

    public dispatch(tr: EditorView['state']['tr']) {
      this.props.dispatchTransaction?.call(this as unknown as EditorView, tr);
    }

    public setProps() {}
    public focus() {}
    public destroy() {}
  },
}));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext = () => ({ measureText: () => ({ width: 10 }) });
    },
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

interface FakeView extends EditorView {
  composing: boolean;
}

/** A text box in edit mode on one device. */
function edit(document: CanvasDocument, element: TextElement) {
  const viewport = {
    zoom: 1,
    worldToScreen: (point: unknown) => point,
  } as unknown as CanvasViewport;
  element.syncDOM(viewport, {} as HTMLElement);
  element.enterEditMode({
    document,
    removeElement: () => {},
  } as unknown as DrawableCanvas);
  const view = (element as unknown as { _view: FakeView })._view;
  const select = (anchor: number, head = anchor) =>
    view.dispatch(
      view.state.tr.setSelection(
        TextSelection.create(view.state.doc, anchor, head),
      ),
    );
  const event = (name: 'compositionstart' | 'compositionend') =>
    view.props.handleDOMEvents?.[name]?.call(
      view.props,
      view,
      {} as CompositionEvent,
    );
  return {
    document,
    element,
    view,
    select,
    event,
    type: (text: string, from: number, to = from) => {
      view.dispatch(view.state.tr.insertText(text, from, to));
      document.endStep();
    },
    run: (command: Command) => command(view.state, (tr) => view.dispatch(tr)),
    /** The text with the selection marked: `|` for a caret, `[...]` for a range. */
    get shown() {
      const { from, to, empty } = view.state.selection;
      const text = view.state.doc.textBetween(0, view.state.doc.content.size);
      return empty
        ? `${text.slice(0, from)}|${text.slice(from)}`
        : `${text.slice(0, from)}[${text.slice(from, to)}]${text.slice(to)}`;
    },
  };
}

/** The same text box open on two devices. */
function pair(text: string) {
  const first = testDocument(null, testHost('a'));
  const added = testStore(first).store.addElement(
    (uuid) => new TextElement(uuid, text),
  );
  first.endStep();
  first.takeUpdate();
  const second = testDocument(first.encode(), testHost('b'));
  const other = testStore(second).store.elements[0] as TextElement;
  return [edit(first, added), edit(second, other)] as const;
}

type Device = ReturnType<typeof edit>;

/** `from`'s edits reach `to`. */
function send(from: Device, to: Device) {
  const update = from.document.takeUpdate();
  if (update) {
    to.document.applyRemote(update);
  }
}

it('keeps the caret with its text when others insert before and after it', () => {
  const [a, b] = pair('one three');
  a.select(3);

  b.type('zero ', 0);
  send(b, a);
  expect(a.shown).toBe('zero one| three');

  b.type(' four', b.view.state.doc.content.size);
  send(b, a);
  expect(a.shown).toBe('zero one| three four');

  // Both at once, on either side of the caret.
  b.type('>', 0);
  b.type('!', b.view.state.doc.content.size);
  send(b, a);
  expect(a.shown).toBe('>zero one| three four!');
  expect(a.document.takeUpdate()).toBeUndefined();
});

it('puts the caret where the text around it was deleted', () => {
  const [a, b] = pair('abcdefgh');
  a.select(4);

  b.type('', 2, 6);
  send(b, a);

  expect(a.shown).toBe('ab|gh');
});

it('keeps a selection on its text through a change inside it, in either direction', () => {
  const [a, b] = pair('say hello world now');
  a.select(15, 4);

  b.type('big ', 10);
  send(b, a);

  expect(a.shown).toBe('say [hello big world] now');
  expect(a.view.state.selection.anchor).toBeGreaterThan(
    a.view.state.selection.head,
  );
});

it('does not move the selection when others only change formatting', () => {
  const [a, b] = pair('one two three');
  a.select(5);
  b.select(0, 13);
  b.element.setStyle({ bold: true });

  send(b, a);

  expect(a.view.state.doc.eq(b.view.state.doc)).toBe(true);
  expect(a.shown).toBe('one t|wo three');
});

it('does not split emoji or combining characters', () => {
  const [a, b] = pair('a😀e');
  a.select(3);

  // Shares its first UTF-16 half with the one before the caret.
  b.type('😂', 1, 3);
  send(b, a);
  expect(a.shown).toBe('a😂|e');

  a.select(4);
  b.type('\u0301', 4);
  send(b, a);
  expect(a.shown).toBe('a😂e\u0301|');
});

it('keeps the caret in place through undo and redo after a remote change', () => {
  const [a, b] = pair('middle');
  a.type(' end', 6);
  b.type('start ', 0);
  send(b, a);
  a.select(9);

  a.document.undo();
  expect(a.shown).toBe('start mid|dle');
  a.document.undo(true);
  expect(a.shown).toBe('start mid|dle end');
});

it('converges when both type at once, each keeping their caret', () => {
  const [a, b] = pair('one two');
  a.select(3);
  b.select(7);
  a.type('!', 3);
  b.type('?', 7);

  send(a, b);
  send(b, a);

  expect(a.shown).toBe('one!| two?');
  expect(b.shown).toBe('one! two?|');
});

it('holds remote changes while an input method composes', () => {
  const [a, b] = pair('one');
  a.select(3);
  a.event('compositionstart');
  a.view.composing = true;
  b.type('zero ', 0);
  send(b, a);
  expect(a.shown).toBe('one|');

  // The composed text arrives, then the composition ends.
  a.type('s', 3);
  a.view.composing = false;
  a.event('compositionend');
  vi.runAllTimers();

  expect(a.shown).toBe('zero ones|');
  send(a, b);
  expect(b.view.state.doc.eq(a.view.state.doc)).toBe(true);
});

it('takes held changes when editing ends or the box goes while composing', () => {
  for (const leave of ['exitEditMode', 'disposeDOM'] as const) {
    const [a, b] = pair('one');
    a.event('compositionstart');
    a.view.composing = true;
    b.type('zero ', 0);
    send(b, a);

    a.element[leave]();
    vi.runOnlyPendingTimers();

    expect(a.element.text).toBe('zero one');
  }
});
