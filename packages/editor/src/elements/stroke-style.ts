export interface StrokeStyle {
  color: string;
  size: number;
  /** Absent on solid strokes. */
  dashed?: boolean;
}

export type StrokeStyleUpdate = Partial<Pick<StrokeStyle, 'color' | 'size'>>;

export const DEFAULT_STABILIZATION = 0.5;

/** [dash, gap] along the centerline in world units. Round caps add `size` to each dash. */
export function dashPattern(size: number): [number, number] {
  return [size * 2 + 8, size * 2.5 + 6];
}
