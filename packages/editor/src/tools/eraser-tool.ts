import {
  Eraser as EraserIcon,
  SplinePointer as PreciseEraserIcon,
} from 'lucide-react';
import { getCanvasPalette, withCanvasAlpha } from '../canvas-theme';
import type { DrawableCanvas, Vector2 } from '../drawable-canvas';
import type { MessageGetter } from '../i18n';
import type { ITool, SvgIcon, ToolId, ToolOption } from './tool';

type EraserStyle = 'stroke' | 'precise';

// Scrubbing faster than this (screen px/ms) grows the eraser; slower movement shrinks it back.
const SCRUB_SPEED = 1;
const SCRUB_GROWTH_PER_PX = 1 / 1000;
const SCRUB_MAX_BOOST = 3;
const SCRUB_SHRINK_MS = 250;

interface ScrubSample {
  x: number;
  y: number;
  time: number;
}

export class EraserTool implements ITool {
  private radius = 20;
  private eraserStyle: EraserStyle = 'stroke';
  private growWhenScrubbing = true;
  private boost = 1;
  private lastSample: ScrubSample | null = null;

  public constructor(private readonly getStrings: MessageGetter) {}

  get id(): ToolId {
    return 'eraser';
  }

  public start(_canvas: DrawableCanvas, event: PointerEvent): void {
    this.boost = 1;
    this.lastSample = {
      x: event.clientX,
      y: event.clientY,
      time: event.timeStamp,
    };
  }

  public finish(_canvas: DrawableCanvas, _event: PointerEvent): void {
    this.resetScrub();
  }

  public interrupt(_canvas: DrawableCanvas): void {
    this.resetScrub();
  }

  private resetScrub(): void {
    this.boost = 1;
    this.lastSample = null;
  }

  private get effectiveRadius(): number {
    return this.radius * this.boost;
  }

  // Screen px, not world, so the scrub feel doesn't change with zoom.
  private trackScrub(event: PointerEvent): void {
    const last = this.lastSample;
    if (!last || !this.growWhenScrubbing) {
      return;
    }
    const sample = {
      x: event.clientX,
      y: event.clientY,
      time: event.timeStamp,
    };
    const dt = Math.max(sample.time - last.time, 1);
    const distance = Math.hypot(sample.x - last.x, sample.y - last.y);
    this.lastSample = sample;
    if (distance / dt > SCRUB_SPEED) {
      this.boost = Math.min(
        SCRUB_MAX_BOOST,
        this.boost + distance * SCRUB_GROWTH_PER_PX,
      );
    } else {
      this.boost = 1 + (this.boost - 1) * Math.exp(-dt / SCRUB_SHRINK_MS);
    }
  }

  public update(
    canvas: DrawableCanvas,
    event: PointerEvent,
    position: Vector2,
  ): void {
    this.trackScrub(event);
    canvas.erase(
      position,
      this.effectiveRadius,
      this.eraserStyle === 'precise',
    );
  }

  public drawCursor(ctx: CanvasRenderingContext2D, position: Vector2): void {
    const palette = getCanvasPalette();
    ctx.fillStyle = palette.selectionFill;
    ctx.beginPath();
    ctx.arc(position.x, position.y, this.effectiveRadius, 0, 2 * Math.PI);
    ctx.fill();

    ctx.strokeStyle = withCanvasAlpha(palette.selectionStroke, 0.5);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(position.x, position.y, this.effectiveRadius, 0, 2 * Math.PI);
    ctx.stroke();
  }

  get icon(): SvgIcon {
    return EraserIcon;
  }

  get label(): string {
    return this.getStrings().canvas.tools.eraser;
  }

  getOptions(): ToolOption[] {
    const strings = this.getStrings().canvas;
    return [
      {
        type: 'choice',
        key: 'eraserStyle',
        label: strings.toolOptions.mode,
        value: this.eraserStyle,
        set: (eraserStyle) => {
          this.eraserStyle = eraserStyle as EraserStyle;
        },
        choices: [
          {
            value: 'stroke',
            label: strings.toolOptions.stroke,
            icon: EraserIcon,
          },
          {
            value: 'precise',
            label: strings.toolOptions.precise,
            icon: PreciseEraserIcon,
          },
        ],
      },
      {
        type: 'toggle',
        key: 'growWhenScrubbing',
        label: strings.toolOptions.growWhenScrubbing,
        value: this.growWhenScrubbing,
        set: (growWhenScrubbing) => {
          this.growWhenScrubbing = growWhenScrubbing;
        },
      },
      {
        type: 'size',
        key: 'size',
        label: strings.toolOptions.size,
        value: this.radius,
        min: 1,
        max: 60,
        step: 1,
        set: (size) => {
          this.radius = size;
        },
      },
    ];
  }
}
