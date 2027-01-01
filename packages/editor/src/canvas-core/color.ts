import { ADAPTIVE_INK } from '../canvas-theme';
import { parseCssColor } from '../pdf-export/color';

/** The bit of a stored color that makes it translucent. */
export const HIGHLIGHT = 0x80;
const HIGHLIGHT_ALPHA = 0.3;

const PRESETS: Record<number, number> = {
  1: 0xdb332eff,
  2: 0xf58c1aff,
  3: 0xe6c71aff,
  4: 0x33a64dff,
  5: 0x1aa6bfff,
  6: 0x3366e6ff,
  7: 0x8c4dd9ff,
  8: 0xe659a6ff,
};

/** Custom palette entries by index, as `CanvasChange.colors` lists them. */
export type Palette = ReadonlyMap<number, number>;

/** What a stored color byte shows as. The theme's ink is `ADAPTIVE_INK`, which drawing resolves. */
export function cssOf(color: number, palette: Palette): string {
  const index = color & ~HIGHLIGHT;
  const rgba = palette.get(index) ?? PRESETS[index];
  if (color === 0 || (rgba === undefined && !(color & HIGHLIGHT))) {
    return ADAPTIVE_INK;
  }
  const value = rgba ?? 0x191c1eff;
  const [r, g, b] = [value >>> 24, (value >>> 16) & 0xff, (value >>> 8) & 0xff];
  const alpha = color & HIGHLIGHT ? HIGHLIGHT_ALPHA : (value & 0xff) / 255;
  if (alpha < 1) {
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return `#${(value >>> 8).toString(16).padStart(6, '0')}`;
}

/** 0xRRGGBBAA, or null for the theme's ink. */
export function rgbaOf(css: string): {
  rgba: number | null;
  highlight: boolean;
} {
  if (css.trim().toLowerCase() === ADAPTIVE_INK) {
    return { rgba: null, highlight: false };
  }
  const { rgb, opacity } = parseCssColor(css);
  const highlight = Math.abs(opacity - HIGHLIGHT_ALPHA) <= 1 / 255;
  // The highlight bit alone supplies the alpha.
  const alpha = highlight ? 255 : Math.round(opacity * 255);
  const [r, g, b] = rgb.map(Math.round);
  return { rgba: ((r << 24) | (g << 16) | (b << 8) | alpha) >>> 0, highlight };
}
