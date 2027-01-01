import type { Node as PMNode } from 'prosemirror-model';
import { EditorState, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { expect, it, vi } from 'vitest';
import type { DrawableCanvas } from '../drawable-canvas';
import type { AnchorableElement } from '../elements/anchorable-element';
import { getElementDescriptor } from '../elements/element-descriptors';
import { ElementType } from '../elements/element-type';
import { ImageElement } from '../elements/image-element';
import { InkElement } from '../elements/ink-element';
import { PAGE_GAP, PageFrameElement } from '../elements/page-frame-element';
import { ShapeElement } from '../elements/shape-element';
import { imageImportHandler } from '../media/images';
import { pageContainsPoint } from '../page-frame/anchoring';
import { anchorGapsKey, anchorGapsPlugin } from '../page-frame/pm/anchoring';
import type { PageFrameEditorState } from '../page-frame/pm/editor-state';
import { schema } from '../page-frame/pm/schema';
import { testDocument } from '../test/canvas-document';
import { CoreAnchoring } from './anchoring';
import type { CanvasDocument } from './document';
import { PageBinding } from './page/binding';
import { CoreCanvasStore } from './store';

const PAGE = '00000000-0000-4000-8000-000000000001';
const LINE = 20;
const TOP = 48;
const p = (text: string) =>
  schema.nodes.paragraph.create(null, text ? schema.text(text) : null);

/**
 * One 20 px line per block from y = 48, with each gap above the block it opens in, and 10 px per
 * character from x = 48. World, page and screen pixels are the same.
 */
class Note {
  public readonly document: CanvasDocument;
  public readonly store: CoreCanvasStore;
  public readonly anchoring: CoreAnchoring;
  public state: EditorState;
  private readonly binding;

  public constructor(bytes: Uint8Array | null) {
    this.document = testDocument(bytes);
    if (!bytes) {
      this.document.add(ElementType.PAGE_FRAME, PAGE, {
        ...new PageFrameElement(PAGE).initialFields(),
        offsetX: 0,
        offsetY: 0,
        scaleX: 1,
        scaleY: 1,
        rotation: 0,
      });
    }
    this.store = new CoreCanvasStore({
      document: this.document,
      createElement: (record, uuid) => {
        const element =
          record.type === ElementType.STROKE
            ? new InkElement(uuid)
            : (getElementDescriptor(record.type)?.create(uuid) ?? null);
        element?.bindRecord(record);
        return element;
      },
      initializeElement: (element, record) => element.bindRecord(record),
      onChange: () => {},
      onRemoteChange: () => {},
      onElementRemoved: () => {},
    });
    this.store.hydrate();
    this.anchoring = new CoreAnchoring(
      this as unknown as DrawableCanvas,
      this.document,
    );
    const binding = new PageBinding(this.document, PAGE);
    this.state = EditorState.create({
      doc: binding.doc,
      plugins: [binding.plugin(), anchorGapsPlugin()],
    });
    this.binding = this.state.plugins[0].spec.view?.(this.view);
    this.frame.pmEditor = {
      view: this.view,
      setEditable: () => {},
      ensureFocused: () => {},
    } as unknown as PageFrameEditorState;
    this.frame.mountDOM(
      {} as HTMLDivElement,
      {
        offsetWidth: 640,
        getBoundingClientRect: () => new DOMRect(0, this.pan, 640, 880),
      } as HTMLDivElement,
    );
    this.document.endStep();
    this.anchoring.refresh();
  }

  public get elements() {
    return this.store.elements;
  }

  public transact(edit: () => void) {
    this.store.transact(edit);
  }

  public addElement<T extends ImageElement>(factory: (uuid: string) => T) {
    return this.store.addElement(factory);
  }

  public get frame(): PageFrameElement {
    return this.store.getElementByUuid(PAGE) as PageFrameElement;
  }

  public element(id: string): AnchorableElement {
    return this.store.getElementByUuid(id) as AnchorableElement;
  }

  private get view(): EditorView {
    return this as unknown as EditorView;
  }

  /** How far the page is scrolled on screen. */
  public pan = 0;
  public composing = false;
  public hasFocus = () => false;
  public focus = () => {};

  public dispatch = (tr: Transaction) => {
    const old = this.state;
    this.state = old.apply(tr);
    this.binding?.update?.(this.view, old);
  };

  private layout() {
    const lines: number[] = [];
    const gaps: { id: string; rect: DOMRect }[] = [];
    let y = TOP;
    let pos = 0;
    const open = (from: number, to: number) => {
      for (const gap of anchorGapsKey.getState(this.state) ?? []) {
        if (gap.pos >= from && gap.pos < to) {
          gaps.push({ id: gap.id, rect: new DOMRect(48, y, 544, gap.height) });
          y += gap.height;
        }
      }
    };
    for (const block of this.state.doc.children) {
      open(pos, pos + block.nodeSize);
      lines.push(y);
      y += LINE;
      pos += block.nodeSize;
    }
    open(pos, Number.POSITIVE_INFINITY);
    return { lines, gaps, bottom: y };
  }

  public posAtCoords({ left, top }: { left: number; top: number }) {
    const { lines, bottom } = this.layout();
    if (top >= bottom) {
      return null;
    }
    const { doc } = this.state;
    const line = lines.findIndex((y) => top < y + LINE);
    const index = line < 0 ? doc.childCount - 1 : line;
    const column = Math.round((left - 48) / 10);
    const size = doc.child(index).content.size;
    return { pos: this.start(index) + 1 + Math.min(column, size) };
  }

  private start(index: number) {
    const before = this.state.doc.children.slice(0, index);
    return before.reduce((sum, node) => sum + node.nodeSize, 0);
  }

  public coordsAtPos(pos: number) {
    const index = this.state.doc.resolve(pos).index(0);
    // WebKit measures a figure without a caption as nothing.
    return this.state.doc.maybeChild(index)?.type === schema.nodes.figure
      ? { left: 0, top: 0 }
      : { left: 48, top: this.layout().lines[index] + this.pan };
  }

  public nodeDOM(pos: number) {
    const index = this.state.doc.resolve(pos).index(0);
    const top = this.layout().lines[index] + this.pan;
    return { getBoundingClientRect: () => new DOMRect(48, top, 544, LINE) };
  }

  public dom = {
    getBoundingClientRect: () =>
      new DOMRect(48, TOP, 544, this.layout().bottom - TOP),
    querySelectorAll: () =>
      this.layout().gaps.map(({ id, rect }) => ({
        dataset: { pageAnchor: id },
        getBoundingClientRect: () => rect,
      })),
  };

  public write(...blocks: PMNode[]) {
    const { tr } = this.state;
    this.dispatch(tr.replaceWith(0, tr.doc.content.size, blocks));
    this.document.endStep();
    this.anchoring.refresh();
  }

  public insert(index: number, block: PMNode) {
    this.dispatch(this.state.tr.insert(this.start(index), block));
    this.document.endStep();
    this.anchoring.refresh();
  }

  public draw(x: number, y: number): string {
    const pen = this.store.startStroke({
      color: '#ff0000',
      size: 2,
      stabilization: 0,
      pressure: false,
      dashed: false,
    });
    const points = [0, 10, 20, 30].map((dx) => ({ x: x + dx, y }));
    for (const point of points) {
      pen.add(point, 0.5, 1);
    }
    const ink = pen.finish() as InkElement;
    this.anchoring.autoAnchorStroke(ink, points);
    this.document.endStep();
    return ink.uuid;
  }

  /** A 60 by 40 shape. */
  public shape(x: number, y: number): string {
    const element = this.store.addElement((uuid) => {
      const style = { color: '#ff0000', size: 2 };
      const shape = new ShapeElement(uuid, 'rect', [0, 0, 60, 40], style);
      shape.setOffset(x, y);
      return shape;
    });
    this.document.endStep();
    return element.uuid;
  }

  public drag(id: string, dx: number, dy: number, drop = true) {
    const element = this.element(id);
    this.transact(() => {
      element.translate(dx, dy);
      this.anchoring.dragTransform([element]);
    });
    if (drop) {
      this.anchoring.finishTransform([element]);
      this.anchoring.endDrag();
      this.document.endStep();
    }
  }

  public top(id: string): number {
    return this.element(id).boundingBox.top;
  }

  public get gaps() {
    const { doc } = this.state;
    return (anchorGapsKey.getState(this.state) ?? []).map(
      ({ pos, height }) => ({ block: doc.resolve(pos).index(0), height }),
    );
  }
}

const five = () => ['one', 'two', 'three', 'four', 'five'].map(p);

it('moves ink with the text it was drawn on, and stores nothing to do so', () => {
  const note = new Note(null);
  note.write(...five());
  // On the third line, which spans 88 to 108.
  const ink = note.draw(60, 98);
  const top = note.top(ink);
  note.insert(0, p('new'));
  expect(note.top(ink)).toBeCloseTo(top + LINE);

  const other = new Note(note.document.encode());
  expect(other.top(ink)).toBeCloseTo(top + LINE);
  expect(other.document.takeUpdate()).toBeUndefined();
});

it('keeps space free for a shape, previews it while dragging and stores where it is dropped', () => {
  const note = new Note(null);
  note.write(...five());
  const shape = note.shape(100, 90);
  note.anchoring.attach(note.element(shape), note.frame);
  const { height } = note.element(shape).boundingBox;
  const [gap] = note.gaps;
  expect(gap.block).toBe(2);
  expect(gap.height).toBeGreaterThanOrEqual(height);
  const below = () => note.coordsAtPos(note.state.doc.content.size - 1).top;
  expect(below()).toBeCloseTo(TOP + 4 * LINE + gap.height);
  note.document.endStep();
  const start = note.top(shape);

  const stored = note.document.slots(PAGE)[0].node;
  note.drag(shape, 0, 10, false);
  note.drag(shape, 0, 25, false);
  expect(note.top(shape)).toBeCloseTo(start + 35);
  expect(note.gaps).toHaveLength(1);
  // Without its own gap the shape's top, 124, is on the fourth line, from 108 to 128.
  expect(note.gaps[0].block).toBe(3);
  expect(note.gaps[0].height).toBeCloseTo(start + 35 - 108 + height);
  expect(note.document.slots(PAGE)[0].node).toBe(stored);
  note.drag(shape, 0, 0);
  expect(note.document.slots(PAGE)[0].node).toBe(3);
  expect(note.gaps[0].height).toBeCloseTo(start + 35 - 108 + height);
  expect(note.top(shape)).toBeCloseTo(start + 35);

  note.drag(shape, 2000, 0);
  expect(note.gaps).toEqual([]);
  expect(note.element(shape).pageAnchor).toBeNull();
  expect(note.document.slots(PAGE)).toEqual([]);
});

it('leaves room to write below something placed under the text', () => {
  const note = new Note(null);
  note.write(p('one'));
  const shape = note.shape(100, 200);
  note.anchoring.attach(note.element(shape), note.frame);
  expect(note.state.doc.childCount).toBe(2);
  expect(note.gaps[0].block).toBe(1);
  const top = note.top(shape);
  note.dispatch(note.state.tr.insertText('below', 6));
  note.anchoring.refresh();
  expect(note.top(shape)).toBeCloseTo(top);
});

it.each([
  { how: 'removed', from: 5, to: 12, above: 'one' },
  { how: 'joined to the line above', from: 4, to: 6, above: 'onebelow' },
])('keeps a line to type on below something at the end of a page when it is $how', ({
  from,
  to,
  above,
}) => {
  const note = new Note(null);
  note.write(p('one'));
  const shape = note.shape(100, 200);
  note.anchoring.attach(note.element(shape), note.frame);
  note.dispatch(note.state.tr.insertText('below', 6));
  note.document.endStep();
  const bytes = note.document.encode();
  const [here, there] = [new Note(bytes), new Note(bytes)];
  expect(here.document.takeUpdate()).toBeUndefined();

  for (const device of [here, there]) {
    device.dispatch(device.state.tr.delete(from, to));
    device.anchoring.refresh();
  }
  here.document.applyRemote(there.document.takeUpdate() as Uint8Array);
  here.anchoring.refresh();

  expect(here.state.doc.childCount).toBe(2);
  expect(here.state.doc.firstChild?.textContent).toContain(above);
  expect(here.state.doc.lastChild?.textContent).toBe('');
  expect(here.gaps.map((gap) => gap.block)).toEqual([1]);
});

it('gives a line below something that ends a page to whoever clicks there', () => {
  vi.stubGlobal('requestAnimationFrame', () => 0);
  const note = new Note(null);
  note.write(p('one'));
  const shape = note.shape(100, 200);
  note.anchoring.attach(note.element(shape), note.frame);
  note.document.endStep();
  const here = new Note(note.document.encode());
  const there = testDocument(note.document.encode());
  there.edit((core) =>
    core.editPage(PAGE, JSON.stringify([{ op: 'remove', node: 1 }])),
  );
  here.document.applyRemote(there.takeUpdate() as Uint8Array);
  here.anchoring.refresh();
  expect(here.state.doc.childCount).toBe(1);
  expect(here.document.takeUpdate()).toBeUndefined();

  const bottom = here.dom.getBoundingClientRect().bottom;
  const canvas = {
    viewport: {
      screenToWorld: (point: { x: number; y: number }) => point,
      animateViewToFitRect: () => {},
    },
  } as unknown as DrawableCanvas;
  here.frame.enterEditMode(canvas, 100, bottom + 5);
  here.anchoring.refresh();

  expect(here.state.doc.childCount).toBe(2);
  expect(here.state.selection.$from.index(0)).toBe(1);
  expect(here.gaps.map((gap) => gap.block)).toEqual([1]);
  const reopened = new Note(here.document.encode());
  expect(reopened.state.doc.childCount).toBe(2);
  expect(reopened.gaps.map((gap) => gap.block)).toEqual([1]);
  vi.unstubAllGlobals();
});

it('keeps ink drawn on a figure with it through panning, moving, reflow and reopening', () => {
  const note = new Note(null);
  const figure = schema.nodes.figure.create({ src: 'a.png' });
  note.write(p('one'), p('two'), figure, p('three'));
  // On the figure, which spans 88 to 108.
  const ink = note.draw(60, 98);
  expect(note.element(ink).pageAnchor?.frameId).toBe(PAGE);
  const top = note.top(ink);

  note.pan = -300;
  note.anchoring.refresh();
  expect(note.top(ink)).toBeCloseTo(top);

  note.insert(0, p('new'));
  expect(note.top(ink)).toBeCloseTo(top + LINE);

  note.frame.setOffset(10, 40);
  note.document.endStep();
  expect(note.top(ink)).toBeCloseTo(top + LINE + 40);

  const reopened = new Note(note.document.encode());
  expect(reopened.top(ink)).toBeCloseTo(top + LINE + 40);
});

it('leaves ink on an empty page where it was drawn when text is typed', () => {
  const note = new Note(null);
  const ink = note.draw(60, 300);
  const top = note.top(ink);
  expect(top).toBeCloseTo(299, 0);
  expect(note.document.slots(PAGE)).toHaveLength(1);
  note.dispatch(note.state.tr.insertText('typed', 1));
  note.insert(1, p('more'));
  expect(note.top(ink)).toBeCloseTo(top);
});

it('puts a deleted element back with its text, though the text moved meanwhile', () => {
  const note = new Note(null);
  note.write(...five());
  const shape = note.shape(100, 90);
  note.element(shape).record?.write({ makesSpace: false });
  note.anchoring.attach(note.element(shape), note.frame);
  note.document.endStep();
  const other = new Note(note.document.encode());
  const top = note.top(shape);
  note.store.deleteElements([note.element(shape)]);
  note.document.endStep();
  other.insert(0, p('new'));
  const update = other.document.takeUpdate();
  note.document.applyRemote(update as Uint8Array);
  note.anchoring.refresh();
  note.store.undo();
  note.anchoring.refresh();
  expect(note.top(shape)).toBeCloseTo(top + LINE);
});

it('hangs what is dropped above the text on its first line, not on its end', () => {
  const note = new Note(null);
  note.write(...five());
  const shape = note.shape(100, 150);
  note.anchoring.attach(note.element(shape), note.frame);
  note.drag(shape, 0, 10 - note.top(shape));
  expect(note.gaps).toHaveLength(1);
  expect(note.gaps[0].block).toBe(0);
  expect(note.top(shape)).toBeGreaterThanOrEqual(TOP);
});

it('opens a gap before a line, not between it and what ends it', () => {
  const note = new Note(null);
  const figure = schema.nodes.figure.create(
    { src: 'https://a.b/c.png' },
    schema.text('caption'),
  );
  note.write(p('one'), p('two'), figure, p('four'));
  const gapAt = (position: number) => {
    const shape = note.shape(100, 300);
    note.anchoring.attachAtPosition(
      note.element(shape),
      note.frame,
      position,
      true,
    );
    const { pos } = (anchorGapsKey.getState(note.state) ?? [])[0];
    note.store.deleteElements([note.element(shape)]);
    note.anchoring.refresh();
    return pos;
  };
  // The end of "one" gives the start of "two"; anywhere in the figure, the place above its image.
  expect(gapAt(4)).toBe(6);
  expect(gapAt(10)).toBe(10);
  expect(gapAt(14)).toBe(10);
});

it('attaches a pasted image where the cursor was, though text came above it while it loaded', async () => {
  const note = new Note(null);
  note.write(...five());
  vi.stubGlobal('createImageBitmap', async () => {
    note.insert(0, p('new'));
    return { width: 60, height: 40 };
  });
  await imageImportHandler(
    new Blob([new Uint8Array([1, 2, 3])]),
    note as unknown as DrawableCanvas,
    { pageFramePaste: note.anchoring.pasteTarget(note.frame, 7) },
  );
  expect(note.gaps[0].block).toBe(2);
  const image = note.elements.find((e) => e instanceof ImageElement);
  expect(image?.boundingBox.top).toBeCloseTo(TOP + 2 * LINE, 0);
  vi.unstubAllGlobals();
});

it('attaches ink at its start or else its end, to the topmost page', () => {
  const { store, anchoring } = new Note(null);
  const frame = () => store.addElement((uuid) => new PageFrameElement(uuid));
  const [top, end] = [frame(), frame()];
  end.setOffset(2000, 0);
  const attach = vi.spyOn(anchoring, 'attach').mockReturnValue(true);
  const line = (...points: [number, number][]) => {
    const ink = new InkElement('ink');
    anchoring.autoAnchorStroke(
      ink,
      points.map(([x, y]) => ({ x, y })),
    );
    return ink;
  };
  const crossing = line([10, 20], [2010, 20]);
  expect(attach).toHaveBeenLastCalledWith(crossing, top, { x: 10, y: 20 });
  const ending = line([-100, -100], [2010, 20]);
  expect(attach).toHaveBeenLastCalledWith(ending, end, { x: 2010, y: 20 });
  attach.mockClear();
  line([-100, 20], [1000, 20]);
  expect(attach).not.toHaveBeenCalled();
});

it('does not attach again what moves along with its page', () => {
  const note = new Note(null);
  note.write(...five());
  const ink = note.element(note.draw(60, 98));
  const attach = vi.spyOn(note.anchoring, 'attach').mockReturnValue(true);
  note.anchoring.finishTransform([note.frame, ink]);
  expect(attach).not.toHaveBeenCalled();
  note.anchoring.finishTransform([ink]);
  expect(attach).toHaveBeenCalledOnce();
});

it('leaves the space between pages out, in every layout', () => {
  const frame = new PageFrameElement('frame');
  frame.numPages = 2;
  const inside = (y: number) => pageContainsPoint(frame, { x: 20, y });
  expect(inside(-10)).toBe(false);
  expect(inside(frame.pageHeight + PAGE_GAP / 2)).toBe(false);
  expect(inside(frame.pageHeight + PAGE_GAP + 20)).toBe(true);
  frame.setPageLayout('continuous');
  frame.setMeasuredContentHeight(2000);
  expect(inside(1500)).toBe(true);
});
