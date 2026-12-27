import { describe, expect, it } from 'vitest';
import { reopened, testStore } from '../test/canvas-document';
import {
  DEFAULT_PAGE_FRAME_DISPLAY_NAME,
  PAGE_GAP,
  PAGE_HEIGHT,
  PAGE_WIDTH,
} from './page-frame-constants';
import { PageFrameElement } from './page-frame-element';

describe('PageFrameElement display name', () => {
  it('serializes the default display name when none is provided', () => {
    const frame = new PageFrameElement('frame-uuid-1');

    expect(frame.displayName).toBe(DEFAULT_PAGE_FRAME_DISPLAY_NAME);
    expect(frame.initialFields()).toMatchObject({
      displayName: DEFAULT_PAGE_FRAME_DISPLAY_NAME,
      pageWidth: PAGE_WIDTH,
      pageHeight: PAGE_HEIGHT,
      pageLayout: 'vertical',
    });
  });

  it('uses the constructor page layout for new frames', () => {
    const frame = new PageFrameElement('frame-uuid-5', undefined, 'continuous');

    expect(frame.pageLayout).toBe('continuous');
    expect(frame.initialFields()).toMatchObject({
      pageLayout: 'continuous',
    });
  });

  it('stores its name and layout, with a blank name as the default', () => {
    const { document, store } = testStore();
    const frame = store.addElement((uuid) => new PageFrameElement(uuid));

    frame.setDisplayName('  Source excerpts  ');
    frame.setPageLayout('continuous');
    expect(frame.displayName).toBe('Source excerpts');
    const [stored] = reopened(document) as PageFrameElement[];
    expect(stored.displayName).toBe('Source excerpts');
    expect(stored.pageLayout).toBe('continuous');

    frame.setDisplayName(' ');
    expect(frame.displayName).toBe(DEFAULT_PAGE_FRAME_DISPLAY_NAME);
    const [renamed] = reopened(document) as PageFrameElement[];
    expect(renamed.displayName).toBe(DEFAULT_PAGE_FRAME_DISPLAY_NAME);
  });

  it('stacks its pages with a gap between them', () => {
    const frame = new PageFrameElement('frame-uuid-4');
    frame.numPages = 3;

    expect(frame.totalWidth).toBe(PAGE_WIDTH);
    expect(frame.totalHeight).toBe(PAGE_HEIGHT * 3 + PAGE_GAP * 2);
  });
});
