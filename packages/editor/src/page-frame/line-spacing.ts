import type { Messages } from '../i18n';

export const LINE_SPACINGS = [
  'compact',
  'normal',
  'relaxed',
  'double',
] as const;
export type LineSpacing = (typeof LINE_SPACINGS)[number];

export const DEFAULT_LINE_SPACING: LineSpacing = 'normal';

/** Set on the frame's `.pm-editor` for the document default and on a block for its override. */
export const LINE_SPACING_ATTRIBUTE = 'data-line-spacing';

/** `null` for anything that isn't a known step. */
export function normalizeLineSpacing(value: unknown): LineSpacing | null {
  return LINE_SPACINGS.includes(value as LineSpacing)
    ? (value as LineSpacing)
    : null;
}

export const LINE_SPACING_LABEL_KEYS: Record<
  LineSpacing,
  keyof Messages['canvas']['textFormatting']
> = {
  compact: 'lineSpacingCompact',
  normal: 'lineSpacingNormal',
  relaxed: 'lineSpacingRelaxed',
  double: 'lineSpacingDouble',
};
