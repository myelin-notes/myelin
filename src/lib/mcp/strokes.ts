import { type CanvasDocument, InkRecord } from '@myelin/editor/canvas-core';
import { matrixOf, type Pose } from '@myelin/editor/canvas-core/pose';
import type { VFSNodeId } from '@/lib/sync';
import { getMcpElementBounds } from './read-model';
import type {
  McpBounds,
  McpStrokePath,
  McpStrokeStyle,
  McpStrokesRead,
} from './types';

export interface McpStrokeReadOptions {
  region: McpBounds | null;
  /** Max deviation, in canvas px, of the simplified path from the recorded one. 0 keeps every point. */
  tolerance: number;
  includePressure: boolean;
  includeIds: boolean;
  limit: number;
}

function intersects(a: McpBounds, b: McpBounds): boolean {
  return (
    a.x <= b.x + b.width &&
    a.x + a.width >= b.x &&
    a.y <= b.y + b.height &&
    a.y + a.height >= b.y
  );
}

function segmentDistanceSquared(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(
          0,
          Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared),
        );
  const ex = px - (ax + t * dx);
  const ey = py - (ay + t * dy);
  return ex * ex + ey * ey;
}

// Ramer–Douglas–Peucker against the segment rather than the infinite line, so a closed loop (an
// "o", whose ends coincide) still keeps its far side.
function simplifiedIndices(
  xs: number[],
  ys: number[],
  tolerance: number,
): number[] {
  const count = xs.length;
  if (count <= 2 || tolerance <= 0) {
    return xs.map((_, index) => index);
  }

  const keep = new Uint8Array(count);
  keep[0] = 1;
  keep[count - 1] = 1;
  const toleranceSquared = tolerance * tolerance;
  const spans: [number, number][] = [[0, count - 1]];
  while (spans.length > 0) {
    const [start, end] = spans.pop()!;
    let farthest = -1;
    let farthestDistance = toleranceSquared;
    for (let index = start + 1; index < end; index++) {
      const distance = segmentDistanceSquared(
        xs[index],
        ys[index],
        xs[start],
        ys[start],
        xs[end],
        ys[end],
      );
      if (distance > farthestDistance) {
        farthest = index;
        farthestDistance = distance;
      }
    }
    if (farthest >= 0) {
      keep[farthest] = 1;
      spans.push([start, farthest], [farthest, end]);
    }
  }

  const indices: number[] = [];
  for (let index = 0; index < count; index++) {
    if (keep[index]) {
      indices.push(index);
    }
  }
  return indices;
}

function formatNumber(value: number, decimals: number): string {
  const factor = 10 ** decimals;
  return String(Math.round(value * factor) / factor);
}

/** Smallest share of a stroke's width its ink must vary by to count as drawn with pressure. */
const PRESSURE_RANGE = 0.05;

interface StrokePath {
  size: number;
  pressure: boolean;
  /** x, y and pressure of each point, in canvas coordinates. */
  points: [number, number, number][];
}

// The pen draws a radius of a quarter to three quarters of its width, so of half its width at the
// pressure it takes for an even line.
function worldStroke(record: InkRecord): StrokePath {
  const [a, b, c, d, dx, dy] = matrixOf(record.fields as unknown as Pose);
  const size = record.get('size') as number;
  const samples = record.samples();
  const points: StrokePath['points'] = [];
  for (let i = 0; i < samples.length; i += 4) {
    const [x, y, radius] = samples.subarray(i, i + 3);
    points.push([
      a * x + c * y + dx,
      b * x + d * y + dy,
      Math.max(0, Math.min(1, (radius / (size || 1) - 0.25) * 2)),
    ]);
  }
  const pressures = points.map(([, , pressure]) => pressure);
  return {
    size: size * Math.sqrt(Math.abs(a * d - b * c)),
    pressure:
      Math.max(...pressures) - Math.min(...pressures) > PRESSURE_RANGE * 2,
    points,
  };
}

function pathText(
  { points, pressure }: StrokePath,
  origin: { x: number; y: number },
  options: McpStrokeReadOptions,
): string {
  const xs = points.map(([x]) => x - origin.x);
  const ys = points.map(([, y]) => y - origin.y);

  // Whole pixels are below what the default tolerance preserves anyway; finer tolerances are for
  // ink written while zoomed in, where a pixel is a large share of a letter.
  const decimals = options.tolerance >= 1 ? 0 : 1;
  const tokens: string[] = [];
  for (const index of simplifiedIndices(xs, ys, options.tolerance)) {
    let token = `${formatNumber(xs[index], decimals)},${formatNumber(ys[index], decimals)}`;
    if (options.includePressure && pressure) {
      token += `,${formatNumber(points[index][2], 2)}`;
    }
    if (token !== tokens[tokens.length - 1]) {
      tokens.push(token);
    }
  }
  return tokens.join(' ');
}

export function readMcpStrokes(
  document: CanvasDocument,
  noteId: VFSNodeId,
  options: McpStrokeReadOptions,
): McpStrokesRead {
  const matched: { record: InkRecord; bounds: McpBounds }[] = [];
  for (const record of document.elements) {
    if (!(record instanceof InkRecord)) {
      continue;
    }
    const bounds = getMcpElementBounds(record);
    if (!options.region || intersects(bounds, options.region)) {
      matched.push({ record, bounds });
    }
  }

  const returned = matched.slice(0, options.limit);
  let origin = { x: 0, y: 0 };
  if (options.region) {
    origin = {
      x: Math.floor(options.region.x),
      y: Math.floor(options.region.y),
    };
  } else if (returned.length > 0) {
    origin = {
      x: Math.floor(Math.min(...returned.map(({ bounds }) => bounds.x))),
      y: Math.floor(Math.min(...returned.map(({ bounds }) => bounds.y))),
    };
  }

  const styles: McpStrokeStyle[] = [];
  const styleIndex = new Map<string, number>();
  const strokes = returned.map(({ record }): McpStrokePath => {
    const path = worldStroke(record);
    const style: McpStrokeStyle = {
      color: record.get('color') as string,
      size: Math.round(path.size * 10) / 10,
      pressure: path.pressure,
    };
    const key = `${style.color}|${style.size}|${style.pressure}`;
    let index = styleIndex.get(key);
    if (index === undefined) {
      index = styles.length;
      styles.push(style);
      styleIndex.set(key, index);
    }
    return {
      ...(options.includeIds ? { id: record.id } : {}),
      style: index,
      points: pathText(path, origin, options),
    };
  });

  return { noteId, origin, total: matched.length, styles, strokes };
}

export interface ParsedStrokePoints {
  /** Flat `[x, y, pressure, ...]` in canvas coordinates. */
  points: number[];
  hasPressure: boolean;
}

/** Parse the `x,y` / `x,y,p` format read_strokes emits, offsetting by `origin`. */
export function parseStrokePoints(
  text: string,
  origin: { x: number; y: number },
  label: string,
): ParsedStrokePoints {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    throw new Error(`${label} has no points.`);
  }

  const parsed = tokens.map((token) => {
    const parts = token.split(',');
    const values = parts.map(Number);
    if (
      (parts.length !== 2 && parts.length !== 3) ||
      values.some((value) => !Number.isFinite(value))
    ) {
      throw new Error(
        `${label}: expected "x,y" or "x,y,pressure" but got "${token}".`,
      );
    }
    return values;
  });

  const hasPressure = parsed.some((values) => values.length === 3);
  const points: number[] = [];
  for (const [x, y, pressure] of parsed) {
    points.push(
      x + origin.x,
      y + origin.y,
      // A point without pressure in a stroke that has some draws at mid width.
      hasPressure ? Math.max(0, Math.min(1, pressure ?? 0.5)) : 0,
    );
  }
  return { points, hasPressure };
}
