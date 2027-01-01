import { beforeEach, vi } from 'vitest';
import { setPlatform } from '@myelin/editor/platform';
import { createFakePlatform } from '@myelin/editor/test/fake-platform';
import { resetFsCacheForTests } from '@/platform/tauri/fs-cache';
import { initCanvasCore } from './canvas-core';

// KaTeX lays formulas out in the DOM.
vi.mock('@myelin/editor/elements/latex/measure', () => ({
  EMPTY_WIDTH: 140,
  EMPTY_HEIGHT: 44,
  measureLatex: () => ({
    width: 40,
    height: 20,
    ink: { width: 40, height: 20, top: 0 },
  }),
  measureFormula: () => ({ width: 40, height: 20, top: 0 }),
  loadFormulaFonts: async () => {},
}));

initCanvasCore();

// The `node` test environment has no DOMRect. A minimal stand-in lets canvas elements that compute
// geometry be unit-tested without a full DOM.
if (typeof globalThis.DOMRect === 'undefined') {
  class DOMRectPolyfill {
    public readonly left: number;
    public readonly top: number;
    public readonly right: number;
    public readonly bottom: number;
    public constructor(
      public readonly x = 0,
      public readonly y = 0,
      public readonly width = 0,
      public readonly height = 0,
    ) {
      this.left = Math.min(x, x + width);
      this.top = Math.min(y, y + height);
      this.right = Math.max(x, x + width);
      this.bottom = Math.max(y, y + height);
    }
  }
  Object.defineProperty(globalThis, 'DOMRect', {
    configurable: true,
    value: DOMRectPolyfill,
  });
}

// StrokeElement builds a Path2D whenever its bounds update; the `node` environment has none.
if (typeof globalThis.Path2D === 'undefined') {
  class Path2DPolyfill {
    moveTo() {}
    lineTo() {}
    quadraticCurveTo() {}
    closePath() {}
  }
  Object.defineProperty(globalThis, 'Path2D', {
    configurable: true,
    value: Path2DPolyfill,
  });
}

const memoryLocalStorage = new Map<string, string>();

Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem(key: string) {
      return memoryLocalStorage.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      memoryLocalStorage.set(key, value);
    },
    removeItem(key: string) {
      memoryLocalStorage.delete(key);
    },
    clear() {
      memoryLocalStorage.clear();
    },
    key(index: number) {
      return Array.from(memoryLocalStorage.keys())[index] ?? null;
    },
    get length() {
      return memoryLocalStorage.size;
    },
  } satisfies Storage,
});

beforeEach(() => {
  memoryLocalStorage.clear();
  // Tests swap in a fresh in-memory filesystem, so cached mkdir promises from a previous test would
  // wrongly suppress directory creation. Here rather than in resetRepositoryTestDoubles() because
  // repository-test-utils provides the `@tauri-apps/plugin-fs` mock, and importing fs-cache from it
  // deadlocks vitest's module resolution.
  resetFsCacheForTests();
  // A fresh fake platform per test; tests exercising a platform seam install
  // their own via setPlatform(createFakePlatform({ ... })).
  setPlatform(createFakePlatform());
});

vi.mock('@myelin/editor/thumbnails', () => ({
  clearAllThumbnails: async () => {},
  ensureThumbnail: async () => {},
  getThumbnailUrl: async () => null,
  regenerateThumbnailNow: async () => {},
  registerThumbnailProducer: () => () => {},
  removeThumbnail: async () => {},
  requestThumbnailRegeneration: () => {},
  settleThumbnail: async () => {},
  subscribeThumbnail: () => () => {},
}));

vi.mock('@/lib/sync/repo/github/credentials', () => ({
  getGitHubToken: vi.fn(async () => 'test-token'),
  hasGitHubToken: vi.fn(async () => true),
}));

vi.mock('@/lib/sync/repo/google-drive/credentials', () => ({
  getGoogleDriveToken: vi.fn(async () => 'test-drive-token'),
  requireGoogleDriveSignIn: vi.fn(async () => {}),
  GOOGLE_DRIVE_SIGN_IN_REQUIRED:
    'Google Drive access expired. Sign in again from Settings.',
  hasGoogleDriveToken: vi.fn(async () => true),
}));

vi.mock('@tauri-apps/api/core', () => ({
  convertFileSrc: (path: string) => path,
  isTauri: () => false,
}));

vi.mock('@tauri-apps/api/path', async () => {
  const { createPathModule } = await import('./repository-test-utils');
  return createPathModule();
});

vi.mock('@tauri-apps/plugin-fs', async () => {
  const { createPluginFsModule } = await import('./repository-test-utils');
  return createPluginFsModule();
});

vi.mock('@tauri-apps/plugin-http', () => ({ fetch: vi.fn() }));
