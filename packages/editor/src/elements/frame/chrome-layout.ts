/** World-space strip above the content that holds the menu button and title. Not part of the element's bounds or hitbox. */
export const CHROME_HEADER_HEIGHT = 28;

export const MENU_BUTTON_SIZE = 24;
export const MENU_BUTTON_TOP = (CHROME_HEADER_HEIGHT - MENU_BUTTON_SIZE) / 2;
export const CANVAS_ROOT_SELECTOR = '[data-canvas-root]';
export const CONTROLS_LAYER_SELECTOR = '[data-canvas-chrome-controls]';

export interface FrameChromeMenuButtonRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  size: number;
}

export function getFrameChromeMenuButtonRect(params: {
  screenX: number;
  screenY: number;
  zoom: number;
}): FrameChromeMenuButtonRect {
  const { screenX, screenY, zoom } = params;
  const left = screenX;
  const top = screenY - (CHROME_HEADER_HEIGHT - MENU_BUTTON_TOP) * zoom;
  const size = MENU_BUTTON_SIZE * zoom;
  return {
    left,
    top,
    right: left + size,
    bottom: top + size,
    size,
  };
}
