import { describe, expect, it, vi } from 'vitest';
import { CanvasElementFactory } from './canvas-element-factory';
import type { CanvasElementContext } from './elements/canvas-element-context';
import { DrawableElement } from './elements/drawable-element';
import { ElementType } from './elements/element-type';
import { PageFrameElement } from './elements/page-frame-element';
import { testDocument } from './test/canvas-document';

class ConfigurableElement extends DrawableElement {
  public configuredWith: CanvasElementContext | null = null;
  public disposed = false;

  public constructor(uuid: string) {
    super(uuid, ElementType.FLAG);
  }

  public override initialFields(): Record<string, unknown> {
    return {};
  }

  public get localBoundingBox(): DOMRect {
    return new DOMRect(0, 0, 0, 0);
  }

  protected isOverLocal(): boolean {
    return false;
  }

  protected updateBoundingBox(): void {}

  protected draw2D(): void {}

  public override configureCanvas(context: CanvasElementContext): void {
    this.configuredWith = context;
  }

  public override disposeCanvas(): void {
    this.disposed = true;
  }
}

describe('CanvasElementFactory', () => {
  it('configures and disposes elements through their lifecycle hooks', () => {
    const document = testDocument();
    const element = new ConfigurableElement(crypto.randomUUID());
    const elements = [element];
    const onChange = vi.fn();
    const uiServices = {
      openChromeMenu: vi.fn(),
      openExportDialog: vi.fn(),
      openPageSetupDialog: vi.fn(),
    };
    const factory = new CanvasElementFactory({
      document,
      getElements: () => elements,
      onChange,
      invalidateContentBounds: vi.fn(),
      requestRedraw: vi.fn(),
      localPeerId: 'peer-1',
      audioRecordingOwnerId: 'owner-1',
      uiServices,
    });
    factory.bind(element, document.add(element.type, element.uuid, {}));

    expect(element.configuredWith).toMatchObject({
      localPeerId: 'peer-1',
      audioRecordingOwnerId: 'owner-1',
    });
    expect(element.configuredWith?.uiServices).toBe(uiServices);
    element.select();
    expect(onChange).toHaveBeenCalledOnce();

    factory.dispose(element);
    expect(element.disposed).toBe(true);
  });

  it('keeps UI services scoped to each factory', () => {
    const first = testDocument();
    const second = testDocument();
    const firstElement = new ConfigurableElement(crypto.randomUUID());
    const secondElement = new ConfigurableElement(crypto.randomUUID());
    const firstUiServices = {
      openChromeMenu: vi.fn(),
      openExportDialog: vi.fn(),
      openPageSetupDialog: vi.fn(),
    };
    const secondUiServices = {
      openChromeMenu: vi.fn(),
      openExportDialog: vi.fn(),
      openPageSetupDialog: vi.fn(),
    };
    const firstFactory = new CanvasElementFactory({
      document: first,
      getElements: () => [firstElement],
      onChange: vi.fn(),
      invalidateContentBounds: vi.fn(),
      requestRedraw: vi.fn(),
      localPeerId: '',
      audioRecordingOwnerId: '',
      uiServices: firstUiServices,
    });
    const secondFactory = new CanvasElementFactory({
      document: second,
      getElements: () => [secondElement],
      onChange: vi.fn(),
      invalidateContentBounds: vi.fn(),
      requestRedraw: vi.fn(),
      localPeerId: '',
      audioRecordingOwnerId: '',
      uiServices: secondUiServices,
    });

    firstFactory.bind(
      firstElement,
      first.add(ElementType.FLAG, firstElement.uuid, {}),
    );
    secondFactory.bind(
      secondElement,
      second.add(ElementType.FLAG, secondElement.uuid, {}),
    );

    expect(firstElement.configuredWith?.uiServices).toBe(firstUiServices);
    expect(secondElement.configuredWith?.uiServices).toBe(secondUiServices);
  });

  // The page count is measured from the DOM after load; a stale cache clamps panning above the
  // frame's later pages.
  it('invalidates content bounds when a page frame is re-measured', () => {
    const document = testDocument();
    const frame = new PageFrameElement(crypto.randomUUID());
    const invalidateContentBounds = vi.fn();
    const factory = new CanvasElementFactory({
      document,
      getElements: () => [frame],
      onChange: vi.fn(),
      invalidateContentBounds,
      requestRedraw: vi.fn(),
      localPeerId: '',
      audioRecordingOwnerId: '',
      uiServices: {
        openChromeMenu: vi.fn(),
        openExportDialog: vi.fn(),
        openPageSetupDialog: vi.fn(),
      },
    });
    factory.bind(
      frame,
      document.add(ElementType.PAGE_FRAME, frame.uuid, frame.initialFields()),
    );
    invalidateContentBounds.mockClear();

    frame.numPages = 3;
    expect(invalidateContentBounds).toHaveBeenCalledOnce();

    frame.setMeasuredContentHeight(4000);
    expect(invalidateContentBounds).toHaveBeenCalledTimes(2);
  });
});
