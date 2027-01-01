import { Logger } from '@myelin/shared/logger';
import type { PenStroke, PenStyle } from '../canvas-store';
import {
  canMoveElementOrderForSelection,
  type ElementReorderDirection,
} from '../element-ordering';
import type { ElementRecord } from '../element-record';
import type { DrawableElement } from '../elements/drawable-element';
import { ElementType } from '../elements/element-type';
import { InkElement } from '../elements/ink-element';
import type { Vector2 } from '../geometry';
import { rgbaOf } from './color';
import type { CanvasCopy, CanvasDocument, DocumentChange } from './document';
import { LiveStroke, PenOptions } from './generated/canvas_wasm.js';

const logger = new Logger('CoreCanvasStore');

export interface CoreCanvasStoreOptions {
  document: CanvasDocument;
  createElement(
    record: ElementRecord & { type: ElementType },
    uuid: string,
  ): DrawableElement | null;
  initializeElement(element: DrawableElement, record: ElementRecord): void;
  onChange(): void;
  onRemoteChange(): void;
  onElementRemoved(element: DrawableElement): void;
}

/** The elements of an open version 1 canvas. */
export class CoreCanvasStore {
  private readonly document: CanvasDocument;
  private readonly byId = new Map<string, DrawableElement>();
  /** Shown on top, but not in the document's order yet: drafts and the stroke being drawn. */
  private readonly loose = new Map<string, DrawableElement>();
  private snapshot: DrawableElement[] | null = null;
  private readonly updateListeners = new Set<() => void>();
  private stopListening: (() => void) | null = null;

  public constructor(private readonly options: CoreCanvasStoreOptions) {
    this.document = options.document;
  }

  public get elements(): DrawableElement[] {
    this.snapshot ??= [
      ...this.document.order.flatMap((id) => this.byId.get(id) ?? []),
      ...this.loose.values(),
    ];
    return this.snapshot;
  }

  public getElementByUuid(uuid: string): DrawableElement | null {
    return this.byId.get(uuid) ?? this.loose.get(uuid) ?? null;
  }

  public hydrate(): void {
    for (const id of this.document.order) {
      this.create(id);
    }
    this.changed();
    this.stopListening = this.document.onChange((change) => this.apply(change));
  }

  public destroy(): void {
    this.stopListening?.();
    this.updateListeners.clear();
    for (const element of [...this.byId.values(), ...this.loose.values()]) {
      try {
        this.options.onElementRemoved(element);
      } catch (error) {
        logger.error('Failed to dispose element', error, {
          uuid: element.uuid,
        });
      }
    }
    this.byId.clear();
    this.loose.clear();
    this.snapshot = null;
  }

  public transact(edit: () => void): void {
    this.document.transact(edit);
  }

  public addElement<T extends DrawableElement>(
    factory: (uuid: string) => T,
  ): T {
    const uuid = crypto.randomUUID();
    const element = factory(uuid);
    this.loose.set(uuid, element);
    const record = this.document.add(element.type, uuid, {
      offsetX: element.offset.x,
      offsetY: element.offset.y,
      scaleX: element.scale.x,
      scaleY: element.scale.y,
      rotation: element.rotation,
      ...element.initialFields(),
    });
    this.options.initializeElement(element, record);
    this.changed();
    return element;
  }

  public startStroke(style: PenStyle): PenStroke {
    const { rgba, highlight } = rgbaOf(style.color);
    const pen = new PenOptions(
      style.size,
      style.pressure,
      style.stabilization * 10,
      style.dashed,
      highlight,
    );
    const points: Vector2[] = [];
    let live: { stroke: LiveStroke; element: InkElement } | null = null;
    const drop = () => {
      if (live) {
        this.loose.delete(live.element.uuid);
        this.changed();
      }
    };
    return {
      style,
      points,
      add: (point, pressure, zoom) => {
        points.push(point);
        if (!live) {
          const stroke = new LiveStroke(pen, pressure);
          const element = new InkElement(crypto.randomUUID(), {
            stroke,
            color: style.color,
          });
          element.onRedrawNeeded = () => this.updated();
          live = { stroke, element };
          this.loose.set(element.uuid, element);
          this.changed();
        }
        live.stroke.point(point.x, point.y, pressure, zoom, false);
        live.element.refreshLive();
      },
      finish: () => {
        pen.free();
        if (!live) {
          return null;
        }
        // Takes the live stroke with it.
        const id = this.document.addStroke(live.stroke, rgba);
        drop();
        const element = id && this.byId.get(id);
        return element instanceof InkElement ? element : null;
      },
      discard: () => {
        pen.free();
        live?.stroke.free();
        drop();
      },
    };
  }

  public deleteElements(elements: readonly DrawableElement[]): void {
    this.document.remove(elements.map((element) => element.uuid));
    for (const { uuid } of elements) {
      const draft = this.loose.get(uuid);
      if (draft) {
        this.loose.delete(uuid);
        this.discard(draft);
      }
    }
    this.changed();
  }

  public erase(center: Vector2, radius: number, precise: boolean): void {
    this.document.erase([center.x, center.y, radius], precise);
  }

  public copy(elements: readonly DrawableElement[]): CanvasCopy | null {
    // Attached cards are placed next to their code by the editor.
    const cards = elements.filter((e) => e.type === ElementType.CODE_OUTPUT);
    return this.document.copy(
      elements.map((element) => element.uuid),
      new Map(cards.map((card) => [card.uuid, card.boundingBox])),
    );
  }

  public paste(copy: CanvasCopy, by: Vector2): string[] {
    return this.document.paste(copy, by);
  }

  public canReorder(
    uuids: Iterable<string>,
    direction: ElementReorderDirection,
  ): boolean {
    return canMoveElementOrderForSelection(this.elements, uuids, direction);
  }

  public reorder(
    uuids: Iterable<string>,
    direction: ElementReorderDirection,
  ): boolean {
    const selected = [...uuids];
    if (!this.canReorder(selected, direction)) {
      return false;
    }
    this.document.endStep();
    this.document.reorder(selected, direction === 'higher');
    this.document.endStep();
    return true;
  }

  public undo(): void {
    this.document.undo();
  }

  public redo(): void {
    this.document.undo(true);
  }

  public endStep(): void {
    this.document.endStep();
  }

  public onUpdate(listener: () => void): () => void {
    this.updateListeners.add(listener);
    return () => this.updateListeners.delete(listener);
  }

  private apply(change: DocumentChange): void {
    for (const id of change.removed) {
      const element = this.byId.get(id);
      if (element) {
        this.byId.delete(id);
        this.discard(element);
      }
    }
    for (const id of change.added) {
      const draft = this.loose.get(id);
      if (draft) {
        this.loose.delete(id);
        this.byId.set(id, draft);
      } else {
        this.create(id);
      }
    }
    for (const [id, keys] of change.synced) {
      this.byId.get(id)?.syncFromRecord(keys);
    }
    if (change.origin !== 'local') {
      this.options.onRemoteChange();
    }
    if (change.added.length + change.removed.length > 0 || change.reordered) {
      this.changed();
    }
    this.updated();
  }

  private create(id: string): void {
    const record = this.document.record(id);
    const element = record && this.options.createElement(record, id);
    if (element) {
      this.byId.set(id, element);
    }
  }

  private discard(element: DrawableElement): void {
    element.unselect();
    this.options.onElementRemoved(element);
  }

  private changed(): void {
    this.snapshot = null;
    this.options.onChange();
  }

  private updated(): void {
    for (const listener of this.updateListeners) {
      listener();
    }
  }
}
