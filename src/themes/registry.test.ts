import { describe, expect, it } from 'vitest';
import { resolveTheme, THEMES } from './registry';

describe('resolveTheme', () => {
  it('lets only `system` follow the OS colour scheme', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    for (const systemDark of [true, false]) {
      expect(resolveTheme('light', systemDark)).toBe('light');
      expect(resolveTheme('dark', systemDark)).toBe('dark');
      expect(resolveTheme('christmas', systemDark)).toBe('christmas');
    }
  });

  it('keeps Christmas on the light scheme', () => {
    expect(THEMES.christmas.scheme).toBe('light');
  });
});
