import type { ComponentType, ReactNode } from 'react';
import type { UserPrefValue } from '@myelin/editor/user-prefs';
import type { VFSFolderNode } from '@/lib/sync';
import christmasDecor from './christmas';

export type ThemeChoice = UserPrefValue<'theme'>;
/** A choice with `system` resolved away. */
export type ThemeId = Exclude<ThemeChoice, 'system'>;

/** Props each host-owned slot hands to a theme's override. */
export interface ThemeSlotProps {
  'sidebar.tags': {
    open: boolean;
    /** The toggle row. */
    bar: ReactNode;
    /** The tag list, always built; the host's default layout mounts it only while open. */
    list: ReactNode;
  };
  /** Ambient layer inside the sidebar; the aside is positioned. */
  'sidebar.decor': object;
  /** Ambient layer behind a pane's tab bar; the bar is positioned and isolated. */
  'tabbar.decor': object;
  /** Replaces the folder icon wherever folders are listed. */
  'folder.glyph': {
    folder: VFSFolderNode;
    /** Expanded in the tree. */
    open: boolean;
    className?: string;
  };
  /** Sits directly under the home page title. */
  'home.titleAccent': object;
}

export type ThemeSlotName = keyof ThemeSlotProps;

export type ThemeSlots = {
  [K in ThemeSlotName]?: ComponentType<ThemeSlotProps[K]>;
};

export interface ThemeDecor {
  slots: ThemeSlots;
}

interface ThemeDefinition {
  /** Drives the `dark` class, which Tailwind variants and non-DOM consumers read. */
  scheme: 'light' | 'dark';
  decor?: ThemeDecor;
}

export const THEMES: Record<ThemeId, ThemeDefinition> = {
  light: { scheme: 'light' },
  dark: { scheme: 'dark' },
  christmas: {
    scheme: 'light',
    decor: christmasDecor,
  },
};

export function resolveTheme(
  choice: ThemeChoice,
  systemPrefersDark: boolean,
): ThemeId {
  if (choice === 'system') {
    return systemPrefersDark ? 'dark' : 'light';
  }
  return choice;
}
