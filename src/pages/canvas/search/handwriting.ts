import { useEffect } from 'react';
import type { DrawableCanvas } from '@myelin/editor/drawable-canvas';
import { InkElement } from '@myelin/editor/elements/ink-element';
import { isPro } from '@myelin/editor/plan';
import { Logger } from '@myelin/shared/logger';
import type { NativeRepository, VFSNodeId } from '@/lib/sync';
import {
  type HandwritingStroke,
  recognizeHandwriting,
} from '@/platform/tauri/handwriting';
import type { CanvasSearchRect, CanvasSearchSource } from './collect';

const logger = new Logger('HandwritingSearch');

// A pause mid-line only costs one extra recognition: the next stroke changes the block's key.
const BACKGROUND_IDLE_MS = 3_000;

// Strokes closer than one median stroke height share a block: joins letters, words and the lines
// of a paragraph, while a blank line or separate note starts a new block.
const BLOCK_GAP_RATIO = 1;

function groupNearbyStrokes(strokes: InkElement[]): InkElement[][] {
  const boxes = strokes.map((stroke) => stroke.boundingBox);
  const heights = boxes.map((box) => box.height).sort((a, b) => a - b);
  const reach = (heights[heights.length >> 1] ?? 0) * BLOCK_GAP_RATIO;

  const parent = strokes.map((_, index) => index);
  const root = (start: number): number => {
    let index = start;
    while (parent[index] !== index) {
      parent[index] = parent[parent[index]];
      index = parent[index];
    }
    return index;
  };
  const byLeft = strokes
    .map((_, index) => index)
    .sort((a, b) => boxes[a].left - boxes[b].left);
  for (let i = 0; i < byLeft.length; i++) {
    const a = boxes[byLeft[i]];
    for (let j = i + 1; j < byLeft.length; j++) {
      const b = boxes[byLeft[j]];
      if (b.left > a.right + reach) {
        break;
      }
      if (b.top <= a.bottom + reach && a.top <= b.bottom + reach) {
        parent[root(byLeft[i])] = root(byLeft[j]);
      }
    }
  }

  const groups = new Map<number, InkElement[]>();
  strokes.forEach((stroke, index) => {
    const key = root(index);
    const group = groups.get(key);
    if (group) {
      group.push(stroke);
    } else {
      groups.set(key, [stroke]);
    }
  });
  return [...groups.values()];
}

function toWorldStroke(stroke: InkElement): HandwritingStroke {
  const samples = stroke.samples();
  const points: number[] = [];
  for (let i = 0; i < samples.length; i += 4) {
    const world = stroke.localToWorld(samples[i], samples[i + 1]);
    points.push(world.x, world.y);
  }
  return {
    points,
    width: stroke.strokeStyle.size * Math.abs(stroke.scale.x),
  };
}

function unionRect(strokes: InkElement[]): CanvasSearchRect {
  const boxes = strokes.map((stroke) => stroke.boundingBox);
  const left = Math.min(...boxes.map((box) => box.left));
  const top = Math.min(...boxes.map((box) => box.top));
  const right = Math.max(...boxes.map((box) => box.right));
  const bottom = Math.max(...boxes.map((box) => box.bottom));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

interface StrokeBlock {
  members: InkElement[];
  key: string;
}

/** One cluster of nearby ink; `text` is '' when the recognizer read nothing in it. */
export interface HandwritingBlock {
  rect: CanvasSearchRect;
  uuids: string[];
  text: string;
}

type HandwritingStore = Pick<
  NativeRepository,
  'loadHandwritingText' | 'saveHandwritingText'
>;

/** One canvas's recognized text, saved on this device so only new or edited blocks are recognized. */
export class HandwritingIndex {
  // By block key: member uuids + point counts, so edits re-recognize but moves don't.
  private texts: Promise<Map<string, string>> | null = null;
  private readonly recognizing = new Map<string, Promise<void>>();
  private warned = false;

  constructor(
    private readonly store: HandwritingStore,
    private readonly noteId: VFSNodeId,
  ) {}

  /**
   * One source per block of ink with recognized text; none without Pro. `onSources` gets the saved blocks at once,
   * then each new block as it's recognized.
   */
  async collect(
    dc: DrawableCanvas,
    onSources: (sources: CanvasSearchSource[]) => void = () => {},
  ): Promise<CanvasSearchSource[]> {
    if (!isPro()) {
      return [];
    }
    const strokes = dc.elements.filter(
      (element): element is InkElement => element instanceof InkElement,
    );
    const sources: CanvasSearchSource[] = [];
    await this.read(strokes, (blocks) => {
      const batch = blocks.flatMap(({ rect, uuids, text }) =>
        text
          ? [{ kind: 'handwriting' as const, rect, selectUuids: uuids, text }]
          : [],
      );
      if (batch.length > 0) {
        sources.push(...batch);
        onSources(batch);
      }
    }).catch((error) => {
      // Once per canvas: platforms without a recognizer fail every background pass.
      if (!this.warned) {
        this.warned = true;
        logger.warn('Handwriting recognition failed', error);
      }
    });
    return sources;
  }

  /**
   * Every block of ink with its text, in stroke order. `onBlocks` gets the saved blocks at once, then each new block
   * as it's recognized. Rejects once recognition fails, after saving what was recognized before it.
   */
  async read(
    strokes: InkElement[],
    onBlocks: (blocks: HandwritingBlock[]) => void = () => {},
  ): Promise<HandwritingBlock[]> {
    const texts = await this.load();
    const blocks = groupNearbyStrokes(strokes).map((members) => ({
      members,
      key: members
        .map((stroke) => `${stroke.uuid}:${stroke.samples().length / 4}`)
        .sort()
        .join(','),
    }));
    const toResult = ({ members, key }: StrokeBlock): HandwritingBlock => ({
      rect: unionRect(members),
      uuids: members.map((stroke) => stroke.uuid),
      text: texts.get(key) ?? '',
    });

    const pending = blocks.filter((block) => !texts.has(block.key));
    const saved = blocks.filter((block) => texts.has(block.key));
    if (saved.length > 0) {
      onBlocks(saved.map(toResult));
    }

    let changed = false;
    let failure: { error: unknown } | null = null;
    for (const block of pending) {
      try {
        await this.recognize(texts, block);
      } catch (error) {
        failure = { error };
        break;
      }
      changed = true;
      onBlocks([toResult(block)]);
    }
    // Edited and erased blocks leave stale keys behind.
    const live = new Set(blocks.map((block) => block.key));
    for (const key of texts.keys()) {
      if (!live.has(key)) {
        texts.delete(key);
        changed = true;
      }
    }
    if (changed) {
      await this.store
        .saveHandwritingText(this.noteId, Object.fromEntries(texts))
        .catch((error) => logger.warn('Could not save handwriting', error));
    }
    if (failure) {
      throw failure.error;
    }
    return blocks.map(toResult);
  }

  // Shared per block, so a second pass over the same ink waits on the first's call.
  private recognize(
    texts: Map<string, string>,
    { members, key }: StrokeBlock,
  ): Promise<void> {
    if (texts.has(key)) {
      return Promise.resolve();
    }
    let call = this.recognizing.get(key);
    if (!call) {
      call = recognizeHandwriting([members.map(toWorldStroke)])
        .then(([text]) => {
          texts.set(key, text);
        })
        .finally(() => this.recognizing.delete(key));
      this.recognizing.set(key, call);
    }
    return call;
  }

  private load(): Promise<Map<string, string>> {
    this.texts ??= this.store.loadHandwritingText(this.noteId).then(
      (saved) => new Map(Object.entries(saved)),
      (error) => {
        logger.warn('Could not load saved handwriting', error);
        return new Map();
      },
    );
    return this.texts;
  }
}

/** Recognizes new ink once the canvas has been still a while, so library search can find it. */
export function useBackgroundHandwriting(
  dc: DrawableCanvas | null,
  handwriting: HandwritingIndex,
): void {
  useEffect(() => {
    if (!dc) {
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(
        () => void handwriting.collect(dc),
        BACKGROUND_IDLE_MS,
      );
    };
    schedule();
    const unsubscribe = dc.document.onChange(schedule);
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [dc, handwriting]);
}
