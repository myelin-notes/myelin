import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type DrawableElement,
  getResizeHandles,
  ResizeHandles,
} from './elements/drawable-element';
import { SelectionController } from './selection-controller';

function createElement(uuid: string, bounds: DOMRect): DrawableElement {
  let selected = false;
  return {
    uuid,
    get isSelected() {
      return selected;
    },
    get boundingBox() {
      return bounds;
    },
    get orientedBox() {
      return bounds;
    },
    rotation: 0,
    resizeHandles: ResizeHandles.All,
    locked: false,
    hidden: false,
    getHandles() {
      return getResizeHandles(bounds, ResizeHandles.All);
    },
    select() {
      selected = true;
    },
    unselect() {
      selected = false;
    },
  } as DrawableElement;
}

afterEach(() => vi.unstubAllGlobals());

describe('SelectionController', () => {
  it('targets the visible midpoint only on sides longer than the viewport', () => {
    const element = createElement('a', new DOMRect(100, 100, 200, 800));
    let viewport = new DOMRect(0, 0, 220, 300);
    const controller = new SelectionController(
      () => [element],
      () => viewport,
    );
    element.select();

    expect(controller.hitHandle({ x: 96, y: 200 }, 1, 'mouse')?.anchorFy).toBe(
      0.5,
    );
    expect(controller.hitHandle({ x: 200, y: 96 }, 1, 'mouse')).toBeTruthy();
    viewport = new DOMRect(0, 200, 220, 300);
    expect(controller.hitHandle({ x: 96, y: 350 }, 1, 'mouse')).toBeTruthy();
    expect(controller.hitHandle({ x: 96, y: 500 }, 1, 'mouse')).toBeNull();
  });

  it('skips locked elements in group selection but permits an explicit single selection', () => {
    const locked = createElement('locked', new DOMRect(0, 0, 20, 20));
    const free = createElement('free', new DOMRect(30, 0, 20, 20));
    Object.defineProperty(locked, 'locked', { value: true });
    const controller = new SelectionController(() => [locked, free]);

    controller.selectAll();
    expect(controller.selectedElements).toEqual([free]);

    controller.selectByUuid(['locked', 'free']);
    expect(controller.selectedElements).toEqual([free]);

    controller.selectByUuid(['locked']);
    expect(controller.selectedElements).toEqual([locked]);
    expect(controller.hitHandle({ x: -4, y: -4 }, 1, 'mouse')).toBeNull();
  });
  it('animates the overlay from a fresh selection until it is fully shown', () => {
    const element = createElement('el', new DOMRect(0, 0, 20, 20));
    const controller = new SelectionController(() => [element]);
    expect(controller.isOverlayAnimating).toBe(false);

    controller.selectByUuid(['el']);
    // The first frame after an idle loop advances by 0, so the selection alone must keep it going.
    controller.advanceOverlay(0);
    expect(controller.isOverlayAnimating).toBe(true);

    controller.advanceOverlay(1);
    expect(controller.isOverlayAnimating).toBe(false);
    expect(controller.hasOverlay).toBe(true);
  });
  it('owns selection and derives its shared bounds without a canvas', () => {
    const first = createElement('first', new DOMRect(10, 20, 30, 40));
    const second = createElement('second', new DOMRect(-5, 50, 20, 10));
    const controller = new SelectionController(() => [first, second]);

    controller.selectByUuid(['first', 'second']);

    expect(controller.selectedElements).toEqual([first, second]);
    expect(controller.getBounds()).toEqual(new DOMRect(-5, 20, 45, 40));

    controller.clear();
    expect(controller.selectedElements).toEqual([]);
  });

  it('gives small selections screen-space targets for each pointer type', () => {
    const element = createElement('small', new DOMRect(10, 20, 2, 4));
    const controller = new SelectionController(() => [element]);
    controller.selectAll();

    expect(controller.getInteractionBounds(2, 'touch')).toEqual(
      new DOMRect(0, 11, 22, 22),
    );
    expect(controller.getInteractionBounds(2, 'pen')).toEqual(
      new DOMRect(4, 15, 14, 14),
    );
    expect(controller.getInteractionBounds(2, 'mouse')).toEqual(
      new DOMRect(6, 17, 10, 10),
    );
    expect(controller.hitHandle({ x: 11, y: 22 }, 1, 'touch')).toBeNull();
    expect(controller.hitHandle({ x: -5, y: 6 }, 1, 'touch')?.position).toEqual(
      { x: 6, y: 16 },
    );
    expect(controller.shouldUseSelectToolForTouch({ x: 11, y: 2 }, 1)).toBe(
      true,
    );
  });

  it('leaves a finger on an unselected element to pan', () => {
    const element = createElement('stroke', new DOMRect(0, 0, 100, 100));
    Object.defineProperty(element, 'grabsFromBody', { value: true });
    const controller = new SelectionController(() => [element]);

    expect(controller.shouldUseSelectToolForTouch({ x: 50, y: 50 }, 1)).toBe(
      false,
    );
    controller.selectAll();
    expect(controller.shouldUseSelectToolForTouch({ x: 50, y: 50 }, 1)).toBe(
      true,
    );
  });

  it('uses one corner-handle set for a multi-selection', () => {
    const first = createElement('first', new DOMRect(0, 0, 20, 20));
    const second = createElement('second', new DOMRect(80, 40, 20, 20));
    const controller = new SelectionController(() => [first, second]);
    controller.selectAll();

    const corners = [
      { x: -4, y: -4 },
      { x: 104, y: -4 },
      { x: -4, y: 64 },
      { x: 104, y: 64 },
    ];

    for (const corner of corners) {
      expect(controller.hitHandle(corner, 1, 'mouse')?.position).toEqual(
        corner,
      );
    }
    expect(controller.hitHandle({ x: 50, y: -4 }, 1, 'mouse')).toBeNull();
  });

  it('owns one animation for the current selection membership', () => {
    const first = createElement('first', new DOMRect(0, 0, 20, 20));
    const second = createElement('second', new DOMRect(40, 0, 20, 20));
    const controller = new SelectionController(() => [first, second]);
    first.select();

    controller.advanceOverlay(0.016);
    expect(controller.hasOverlay).toBe(true);

    second.select();
    controller.advanceOverlay(0);
    expect(controller.hasOverlay).toBe(false);

    controller.advanceOverlay(0.016);
    expect(controller.hasOverlay).toBe(true);
  });

  it('draws subtle member outlines within one shared multi-selection envelope', () => {
    vi.stubGlobal('document', { documentElement: {} });
    vi.stubGlobal('getComputedStyle', () => ({
      getPropertyValue: () => '',
    }));
    const first = createElement('first', new DOMRect(0, 0, 20, 20));
    const second = createElement('second', new DOMRect(80, 40, 20, 20));
    const unselected = createElement('unselected', new DOMRect(40, 20, 20, 20));
    const controller = new SelectionController(() => [
      first,
      unselected,
      second,
    ]);
    controller.selectByUuid(['first', 'second']);
    const roundRect = vi.fn();
    const ctx = {
      beginPath: vi.fn(),
      fill: vi.fn(),
      roundRect,
      setLineDash: vi.fn(),
      stroke: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      rotate: vi.fn(),
    } as unknown as CanvasRenderingContext2D;

    controller.advanceOverlay(1);
    controller.drawOverlay(ctx, null, 1);

    expect(roundRect).toHaveBeenCalledTimes(12);
    expect(roundRect).toHaveBeenCalledWith(0, 0, 20, 20, 2);
    expect(roundRect).toHaveBeenCalledWith(80, 40, 20, 20, 2);
    expect(roundRect).not.toHaveBeenCalledWith(40, 20, 20, 20, 2);
  });
});
