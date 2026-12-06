import { useEffect } from 'react';
import { useUserPref } from '@/lib/use-user-pref';
import { resolveTheme, THEMES } from '@/themes/registry';

export type { ThemeChoice as ThemeMode } from '@/themes/registry';

/**
 * Applies the persisted theme preference to <html> (`data-theme` plus the `dark` class). Mount once
 * near the root. `system` is the only choice that follows the OS colour-scheme; every other theme
 * is fixed.
 */
export function useTheme() {
  const choice = useUserPref('theme');

  useEffect(() => {
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const id = resolveTheme(choice, mql.matches);
      const root = document.documentElement;
      root.dataset.theme = id;
      root.classList.toggle('dark', THEMES[id].scheme === 'dark');
    };
    apply();

    if (choice !== 'system') {
      return;
    }
    mql.addEventListener('change', apply);
    return () => mql.removeEventListener('change', apply);
  }, [choice]);
}
