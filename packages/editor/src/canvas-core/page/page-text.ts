import type { Node as PMNode } from 'prosemirror-model';
import { schema } from '../../page-frame/pm/schema';
import type { Palette } from '../color';
import type { Canvas } from '../generated/canvas_wasm.js';
import type { PageChange, PageNode } from './page-change';
import { Numbering, nodeOf } from './schema-map';

interface Entry {
  node: PageNode;
  number: number;
  /** Whether it is an ordered item that starts a run. */
  head: boolean;
  shown: PMNode;
}

/** The text of one page as ProseMirror nodes, read from core when asked for. */
export class PageText {
  private order: string[] = [];
  private readonly entries = new Map<string, Entry>();
  private readonly changed = new Map<string, PageNode>();
  private stale = true;

  public constructor(
    private readonly core: Canvas,
    public readonly page: string,
    private readonly palette: () => Palette,
  ) {}

  /** The text may have changed. */
  public invalidate(): void {
    this.stale = true;
  }

  /** Colors may show differently now. */
  public repaint(): void {
    this.stale = true;
    this.core.forgetPage(this.page);
  }

  public get ids(): readonly string[] {
    this.refresh();
    return this.order;
  }

  /** One per id. Nodes that did not change are the same objects as before. */
  public get nodes(): PMNode[] {
    return this.ids.map((id) => this.entry(id).shown);
  }

  public stored(id: string): PageNode {
    return this.entry(id).node;
  }

  public startsList(id: string): boolean {
    return this.entry(id).head;
  }

  /** A page without nodes shows an empty paragraph, which is not stored until something is typed. */
  public get doc(): PMNode {
    const { nodes } = this;
    const content = nodes.length > 0 ? nodes : schema.nodes.paragraph.create();
    return schema.nodes.doc.create(null, content);
  }

  /** Uses `node` for what is stored under `id`, to which it is equal. */
  public adopt(id: string, node: PMNode): void {
    this.entry(id).shown = node;
  }

  private entry(id: string): Entry {
    const entry = this.entries.get(id);
    if (!entry) {
      throw new Error(`Page ${this.page} has no node ${id}`);
    }
    return entry;
  }

  private refresh(): void {
    if (!this.stale) {
      return;
    }
    this.stale = false;
    const json = this.core.takePageChange(this.page);
    if (!json) {
      return;
    }
    const change: PageChange = JSON.parse(json);
    this.order = change.order ?? this.order;
    for (const node of change.nodes) {
      this.changed.set(node.id as string, node);
    }
    const numbering = new Numbering();
    const live = new Set(this.order);
    for (const id of this.order) {
      const old = this.entries.get(id);
      const node = this.changed.get(id) ?? (old as Entry).node;
      const item = numbering.step(node.kind);
      const [number, head] = [item?.number ?? 1, item?.head === true];
      const shown =
        old && node === old.node && number === old.number
          ? old.shown
          : nodeOf(node, number, this.palette());
      this.entries.set(id, { node, number, head, shown });
    }
    this.changed.clear();
    for (const id of this.entries.keys()) {
      if (!live.has(id)) {
        this.entries.delete(id);
      }
    }
  }
}
