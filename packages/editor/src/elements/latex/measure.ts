import type { FormulaInk } from '../../canvas-core/block-fields';
import { mountLatexProbe } from '../../page-frame/pm/math/latex-probe';

// Box shown for an empty block so a freshly-placed element is still
// selectable and gives the placeholder room to render.
export const EMPTY_WIDTH = 140;
export const EMPTY_HEIGHT = 44;

export interface LatexSize {
  /** The element's box, in whole pixels. */
  width: number;
  height: number;
  ink: FormulaInk;
}

const cache = new Map<string, LatexSize>();
const CACHE_LIMIT = 500;

// Mounts the shared KaTeX probe and reads its box — the only reliable way to size HTML/font
// content. Cached per source since KaTeX layout is the expensive part.
export function measureLatex(latex: string): LatexSize {
  const cached = cache.get(latex);
  if (cached) {
    return cached;
  }

  const { node, cleanup } = mountLatexProbe(latex);
  let size: LatexSize;
  try {
    const rect = node.getBoundingClientRect();
    // A strut is as high as its line's ink. The box around it is at least a line of text.
    const struts = Array.from(node.querySelectorAll('.strut'), (strut) =>
      strut.getBoundingClientRect(),
    );
    const tops = struts.map((strut) => strut.top);
    const bottoms = struts.map((strut) => strut.bottom);
    const top = struts.length > 0 ? Math.min(...tops) : rect.top;
    const bottom = struts.length > 0 ? Math.max(...bottoms) : rect.bottom;
    size = {
      width: Math.max(1, Math.ceil(rect.width)),
      height: Math.max(1, Math.ceil(rect.height)),
      ink: {
        width: Math.max(1, rect.width),
        height: Math.max(1, bottom - top),
        top: top - rect.top,
      },
    };
  } finally {
    cleanup();
  }

  if (cache.size >= CACHE_LIMIT) {
    cache.delete(cache.keys().next().value!);
  }
  cache.set(latex, size);
  return size;
}

/** What version 1 canvases store as a formula's size. */
export function measureFormula(latex: string): FormulaInk {
  return latex.trim()
    ? measureLatex(latex).ink
    : { width: EMPTY_WIDTH, height: EMPTY_HEIGHT, top: 0 };
}

/** Calls `listener` when formulas measure differently because KaTeX's fonts have arrived. */
export function onFormulaFonts(listener: () => void): () => void {
  const loaded = (event: FontFaceSetLoadEvent) => {
    if (event.fontfaces.some((face) => face.family.includes('KaTeX'))) {
      cache.clear();
      listener();
    }
  };
  document.fonts.addEventListener('loadingdone', loaded);
  return () => document.fonts.removeEventListener('loadingdone', loaded);
}
