import type { ComponentType, ReactNode } from 'react';
import { useUserPref } from '@/lib/use-user-pref';
import { THEMES, type ThemeSlotName, type ThemeSlotProps } from './registry';

/**
 * Extension point for layouts a theme has to restructure rather than restyle. Renders `fallback`
 * unless the active theme's decor overrides `name`; `fallback` is the host's normal layout.
 */
export function ThemeSlot<K extends ThemeSlotName>({
  name,
  fallback,
  ...props
}: ThemeSlotProps[K] & { name: K; fallback: ReactNode }) {
  const choice = useUserPref('theme');
  // `system` only ever resolves to light or dark, neither of which has decor.
  const Override = (choice === 'system' ? undefined : THEMES[choice].decor)
    ?.slots[name] as ComponentType<ThemeSlotProps[K]> | undefined;
  return Override ? (
    <Override {...(props as unknown as ThemeSlotProps[K])} />
  ) : (
    fallback
  );
}
