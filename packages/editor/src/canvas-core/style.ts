import type {
  CanvasBackgroundImage,
  CanvasStyle,
  CanvasStyleStore,
} from '../canvas-style';
import { bytesToBase64 } from '../pdf-export/contract';
import type { CanvasLook } from './change';
import type { CanvasDocument } from './document';

const NAMES = {
  pattern: 'pattern',
  backgroundColorMode: 'backgroundMode',
  backgroundColor: 'background',
  patternColorMode: 'patternMode',
  patternColor: 'patternColor',
  image: 'tile',
} as const satisfies Record<keyof CanvasStyle, keyof CanvasLook>;
const FIELDS = Object.keys(NAMES) as (keyof CanvasStyle)[];

const PNG = '\x89PNG\r\n\x1a\n';

/** The look a version 1 canvas has of its own. */
export class CoreCanvasStyle implements CanvasStyleStore {
  private readonly listeners = new Set<() => void>();
  /** Null once its bytes turned out to be missing or no PNG. */
  private image: { digest: string; src: string | null } | null = null;

  public constructor(private readonly document: CanvasDocument) {
    document.onChange((change) => {
      if (change.style) {
        this.changed();
      }
    });
  }

  public get own(): Partial<CanvasStyle> {
    const look = this.document.style;
    const own: Record<string, unknown> = {};
    for (const field of FIELDS) {
      const value = look?.[NAMES[field]] ?? null;
      if (value !== null) {
        own[field] = field === 'image' ? this.imageOf(value) : value;
      }
    }
    return own;
  }

  public set(patch: Partial<CanvasStyle>): void {
    this.document.edit((core) => {
      for (const field of FIELDS) {
        const value = patch[field];
        if (value !== undefined) {
          const stored = field === 'image' ? this.tileOf(patch.image) : value;
          core.setStyle(NAMES[field], JSON.stringify(stored));
        }
      }
    });
  }

  public clear(): void {
    this.document.edit((core) => {
      for (const field of FIELDS) {
        core.setStyle(NAMES[field], 'null');
      }
    });
  }

  public onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(): void {
    for (const listener of [...this.listeners]) {
      listener();
    }
  }

  private tileOf(
    image: CanvasBackgroundImage | null | undefined,
  ): CanvasLook['tile'] {
    if (!image) {
      return 'none';
    }
    const blob = this.document.storeDataUrl(image.src).slice('blob:'.length);
    return { blob, size: [image.width, image.height] };
  }

  private imageOf(tile: unknown): CanvasBackgroundImage | null {
    if (tile === 'none') {
      return null;
    }
    const { blob, size } = tile as Exclude<CanvasLook['tile'], 'none' | null>;
    if (this.image?.digest !== blob) {
      this.load(blob);
    }
    const src = this.image?.src;
    return src ? { src, width: size[0], height: size[1] } : null;
  }

  private load(digest: string): void {
    const image: { digest: string; src: string | null } = { digest, src: null };
    this.image = image;
    const show = (bytes: Uint8Array | null) => {
      const png =
        bytes && String.fromCharCode(...bytes.subarray(0, PNG.length)) === PNG;
      image.src = png ? `data:image/png;base64,${bytesToBase64(bytes)}` : null;
    };
    const { media } = this.document;
    const bytes = media.get(digest);
    if (bytes) {
      show(bytes);
      return;
    }
    void media.load(digest).then((loaded) => {
      if (!loaded) {
        media.onArrival(
          digest,
          () => this.image === image && this.load(digest),
        );
      }
      show(loaded);
      if (this.image === image && image.src) {
        this.changed();
      }
    });
  }
}
