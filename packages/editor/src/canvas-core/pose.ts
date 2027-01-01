/** World = offset + R(rotation) · S(scale) · local. */
export interface Pose {
  offsetX: number;
  offsetY: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
}

/** Column-major, as `DOMMatrix` takes it. */
export type Matrix = [number, number, number, number, number, number];

export const POSE_KEYS = [
  'offsetX',
  'offsetY',
  'scaleX',
  'scaleY',
  'rotation',
] as const;

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

export function matrixOf(pose: Pose): Matrix {
  const [sin, cos] = [Math.sin(pose.rotation), Math.cos(pose.rotation)];
  return [
    cos * pose.scaleX,
    sin * pose.scaleX,
    -sin * pose.scaleY,
    cos * pose.scaleY,
    pose.offsetX,
    pose.offsetY,
  ];
}

/** A skewed matrix loses its skew; pages and PDFs, which ink hangs on, never have any. */
export function poseOf([a, b, c, d, x, y]: Matrix): Pose {
  if (b === 0 && c === 0) {
    return { offsetX: x, offsetY: y, scaleX: a, scaleY: d, rotation: 0 };
  }
  const scaleX = Math.hypot(a, b) || 1;
  return {
    offsetX: x,
    offsetY: y,
    scaleX,
    scaleY: (a * d - b * c) / scaleX,
    rotation: Math.atan2(b, a),
  };
}

/** `first`, then `second`. */
export function compose(first: Matrix, second: Matrix): Matrix {
  const [a, b, c, d, x, y] = second;
  const [e, f, g, h, u, v] = first;
  return [
    a * e + c * f,
    b * e + d * f,
    a * g + c * h,
    b * g + d * h,
    a * u + c * v + x,
    b * u + d * v + y,
  ];
}

export function invert([a, b, c, d, x, y]: Matrix): Matrix {
  const det = a * d - b * c;
  const [e, f, g, h] = [d / det, -b / det, -c / det, a / det];
  return [e, f, g, h, -(e * x + g * y), -(f * x + h * y)];
}
