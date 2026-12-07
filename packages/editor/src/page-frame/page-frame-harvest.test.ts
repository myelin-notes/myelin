import { afterEach, describe, expect, it, vi } from 'vitest';
import { PAGE_GAP } from '../elements/page-frame-constants';
import type { PdfExportOverlayElement } from '../pdf-element-export';
import { harvestPageFramePdf } from './page-frame-harvest';

const toPng = vi.hoisted(() => vi.fn());
vi.mock('html-to-image', () => ({
  toPng,
  getFontEmbedCSS: vi.fn(async () => ''),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  toPng.mockReset();
});

function stubHarvestDom(
  rasterized: readonly HTMLElement[],
  textParent: { closest: (selector: string) => unknown },
) {
  let acceptNode: ((node: unknown) => number) | undefined;
  const clone = {
    style: {},
    getBoundingClientRect: () => new DOMRect(0, 0, 100, 100),
    querySelectorAll: (selector: string) =>
      selector.includes('.pm-math-inline') ? rasterized : [],
  } as unknown as HTMLElement;
  vi.stubGlobal('document', {
    body: { appendChild: vi.fn() },
    createElement: () => ({
      style: {},
      appendChild: vi.fn(),
      remove: vi.fn(),
    }),
    createTreeWalker: (
      _root: unknown,
      _show: unknown,
      filter: { acceptNode: (node: unknown) => number },
    ) => {
      acceptNode = filter.acceptNode;
      return { nextNode: () => null };
    },
    fonts: { ready: Promise.resolve() },
  });
  vi.stubGlobal('NodeFilter', {
    SHOW_TEXT: 4,
    FILTER_ACCEPT: 1,
    FILTER_REJECT: 2,
  });
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callback(0);
    return 0;
  });
  return {
    clone,
    accepts: () =>
      acceptNode?.({ parentElement: textParent, textContent: 'x' }) === 1,
  };
}

function rasterTarget(top: number): HTMLElement {
  return {
    style: {},
    getBoundingClientRect: () => new DOMRect(10, top, 40, 20),
    querySelector: () => null,
  } as unknown as HTMLElement;
}

describe('page-frame PDF rasterized blocks', () => {
  const source = (clone: HTMLElement) => ({
    contentDiv: {
      cloneNode: () => clone,
      querySelectorAll: () => [],
    } as unknown as HTMLElement,
    numPages: 1,
    pageWidth: 100,
    pageHeight: 100,
    pageMargin: 10,
    showPageNumbers: false,
    offset: { x: 0, y: 0 },
    selfUuid: 'frame',
  });

  it('draws math as an image instead of harvesting its glyphs as text', async () => {
    toPng.mockResolvedValueOnce('data:image/png;base64,AAAA');
    const target = rasterTarget(5);
    const { clone, accepts } = stubHarvestDom([target], {
      closest: (selector) => selector.includes('.pm-math-inline'),
    });

    const { request, warnings } = await harvestPageFramePdf(source(clone));

    expect(accepts()).toBe(false);
    // Inline math is `display: inline`, whose clientWidth html-to-image would read as 0.
    expect(toPng).toHaveBeenCalledWith(
      target,
      expect.objectContaining({ width: 40, height: 20 }),
    );
    expect(request.imagesB64).toEqual(['AAAA']);
    expect(request.pages[0].items).toMatchObject([{ t: 'image', imageRef: 0 }]);
    expect(warnings).toEqual([]);
  });

  it('draws an image embed directly rather than through html-to-image', async () => {
    const img = {
      decode: async () => undefined,
      naturalWidth: 800,
      naturalHeight: 400,
      getBoundingClientRect: () => new DOMRect(12, 8, 60, 30),
    };
    const host = {
      style: {},
      getBoundingClientRect: () => new DOMRect(10, 5, 64, 36),
      querySelector: (selector: string) =>
        selector.includes('img.pm-embed-image') ? img : null,
    } as unknown as HTMLElement;
    const { clone } = stubHarvestDom([host], { closest: () => null });
    const drawImage = vi.fn();
    document.createElement = (() => ({
      style: {},
      appendChild: vi.fn(),
      remove: vi.fn(),
      getContext: () => ({ drawImage }),
      toDataURL: () => 'data:image/png;base64,IMG',
    })) as unknown as typeof document.createElement;

    const { request, warnings } = await harvestPageFramePdf(source(clone));

    // WebKit renders large images in html-to-image's foreignObject as blank on the first pass.
    expect(toPng).not.toHaveBeenCalled();
    expect(drawImage).toHaveBeenCalledWith(img, 0, 0, 120, 60);
    expect(request.imagesB64).toEqual(['IMG']);
    expect(request.pages[0].items).toEqual([
      { t: 'image', x: 9, y: 6, w: 45, h: 22.5, imageRef: 0 },
    ]);
    expect(warnings).toEqual([]);
  });

  it('warns rather than silently dropping a block that fails to render', async () => {
    toPng.mockRejectedValueOnce(new Error('tainted canvas'));
    const { clone } = stubHarvestDom([rasterTarget(5)], {
      closest: () => null,
    });

    const { request, warnings } = await harvestPageFramePdf(source(clone));

    expect(request.pages[0].items).toEqual([]);
    expect(warnings).toHaveLength(1);
  });
});

describe('page-frame PDF text', () => {
  it('starts each wrapped line at its first glyph despite WebKit end-of-line rects', async () => {
    const text = '2. MOS line (Q2, Q3 diff pair)';
    const wrapAt = text.indexOf('Q3');
    // Shapes WebKit reports: a zero-width rect at line 0's end, and the char after the wrap split
    // into that same zero-width piece plus its glyph on line 1.
    const endOfLine0 = new DOMRect(276, 10, 0, 36);
    const nodeRects = [
      new DOMRect(0, 10, 276, 36),
      endOfLine0,
      new DOMRect(0, 46, 202, 36),
    ];
    const charRects = (i: number) =>
      i < wrapAt
        ? [new DOMRect(i * 16, 10, 16, 36)]
        : i === wrapAt
          ? [endOfLine0, new DOMRect(0, 46, 27, 36)]
          : [new DOMRect(27 + (i - wrapAt - 1) * 16, 46, 16, 36)];
    const textNode = { textContent: text, parentElement: {} };

    const clone = {
      style: {},
      getBoundingClientRect: () => new DOMRect(0, 0, 400, 400),
      querySelectorAll: () => [],
    } as unknown as HTMLElement;
    vi.stubGlobal('document', {
      body: { appendChild: vi.fn() },
      createElement: () => ({
        style: {},
        appendChild: vi.fn(),
        remove: vi.fn(),
      }),
      createTreeWalker: () => {
        let done = false;
        return {
          nextNode: () => {
            const next = done ? null : textNode;
            done = true;
            return next;
          },
        };
      },
      createRange: () => {
        let start: number | null = null;
        return {
          selectNodeContents: () => {
            start = null;
          },
          setStart: (_node: unknown, offset: number) => {
            start = offset;
          },
          setEnd: () => undefined,
          getClientRects: () => (start === null ? nodeRects : charRects(start)),
          getBoundingClientRect: () => {
            const rects = start === null ? nodeRects : charRects(start);
            const left = Math.min(...rects.map((r) => r.left));
            const top = Math.min(...rects.map((r) => r.top));
            const right = Math.max(...rects.map((r) => r.right));
            const bottom = Math.max(...rects.map((r) => r.bottom));
            return new DOMRect(left, top, right - left, bottom - top);
          },
        };
      },
      fonts: { ready: Promise.resolve() },
    });
    vi.stubGlobal('getComputedStyle', () => ({
      fontFamily: 'Newsreader',
      fontWeight: '700',
      fontStyle: 'normal',
      fontSize: '32px',
      color: 'rgb(0, 0, 0)',
    }));
    vi.stubGlobal('NodeFilter', { SHOW_TEXT: 4 });
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callback(0);
      return 0;
    });

    const { request } = await harvestPageFramePdf({
      contentDiv: {
        cloneNode: () => clone,
        querySelectorAll: () => [],
      } as unknown as HTMLElement,
      numPages: 1,
      pageWidth: 400,
      pageHeight: 400,
      pageMargin: 10,
      showPageNumbers: false,
      offset: { x: 0, y: 0 },
      selfUuid: 'frame',
    });

    expect(request.pages[0].items).toMatchObject([
      { t: 'text', text: '2. MOS line (Q2, ', x: 0 },
      { t: 'text', text: 'Q3 diff pair)', x: 0 },
    ]);
  });
});

describe('page-frame PDF overlays', () => {
  it('maps world-space annotations onto a group-scaled page frame', async () => {
    const clone = {
      style: {},
      getBoundingClientRect: () => new DOMRect(0, 0, 100, 100),
      querySelectorAll: () => [],
    } as unknown as HTMLElement;
    const container = {
      style: {},
      appendChild: vi.fn(),
      remove: vi.fn(),
    } as unknown as HTMLElement;
    vi.stubGlobal('document', {
      body: { appendChild: vi.fn() },
      createElement: () => container,
      createTreeWalker: () => ({ nextNode: () => null }),
      fonts: { ready: Promise.resolve() },
    });
    vi.stubGlobal('NodeFilter', { SHOW_TEXT: 4 });
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callback(0);
      return 0;
    });

    const worldY = 50 + (100 + PAGE_GAP) * 2 + 20;
    const overlay: PdfExportOverlayElement = {
      uuid: 'ink',
      hidden: false,
      boundingBox: new DOMRect(120, worldY, 10, 10),
      prepareForPdf: async () => {},
      drawToPdf: (ctx) => {
        const point = ctx.worldToPagePt(120, worldY);
        ctx.push({
          t: 'rect',
          x: point.x,
          y: point.y,
          w: 1,
          h: 1,
          fill: [0, 0, 0],
        });
      },
    };

    const { request } = await harvestPageFramePdf({
      contentDiv: {
        cloneNode: () => clone,
        querySelectorAll: () => [],
      } as unknown as HTMLElement,
      numPages: 2,
      pageWidth: 100,
      pageHeight: 100,
      pageMargin: 10,
      showPageNumbers: false,
      scale: { x: 2, y: 2 },
      offset: { x: 100, y: 50 },
      selfUuid: 'frame',
      overlays: [overlay],
    });

    expect(request.pages[0].items).toEqual([]);
    expect(request.pages[1].items).toMatchObject([
      { t: 'rect', x: 7.5, y: 7.5 },
    ]);
  });
});
