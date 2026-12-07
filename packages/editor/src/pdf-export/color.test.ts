import { describe, expect, it } from 'vitest';
import { parseCssColor } from './color';

describe('parseCssColor', () => {
  // WebKit's computed value for the callout label's `color-mix()`.
  it('reads the color(srgb) form WebKit computes color-mix() to', () => {
    expect(parseCssColor('color(srgb 0.722549 0.372549 0.030392)')).toEqual({
      rgb: [184, 95, 8],
      opacity: 1,
    });
    expect(parseCssColor('color(srgb 1 0 0 / 0.5)')).toEqual({
      rgb: [255, 0, 0],
      opacity: 0.5,
    });
  });
});
