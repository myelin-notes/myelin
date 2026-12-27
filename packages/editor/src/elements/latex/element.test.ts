import { describe, expect, it } from 'vitest';
import { reopened, testStore } from '../../test/canvas-document';
import { LatexElement } from './element';

describe('LatexElement font size', () => {
  it('uses the element scale as its font size', () => {
    const latex = new LatexElement('latex-1');
    latex.setOffset(10, 20);

    latex.setFontSize(32);

    expect(latex.fontSize).toBe(32);
    expect(latex.scale).toEqual({ x: 2, y: 2 });
    expect(latex.boundingBox).toEqual(new DOMRect(10, 20, 280, 88));
  });

  it('stores a size change', () => {
    const { document, store } = testStore();
    const latex = store.addElement((uuid) => new LatexElement(uuid));

    latex.setFontSize(24);

    const [reloaded] = reopened(document) as LatexElement[];
    expect(reloaded.fontSize).toBe(24);
  });
});
