import { useEffect, useState } from 'react';
import {
  type CanvasStyle,
  type CanvasStyleStore,
  getCanvasStyle,
  hasCanvasStyleOverride,
  subscribeCanvasStyle,
} from '@myelin/editor/canvas-style';

interface CanvasStyleState {
  style: CanvasStyle;
  /** `true` when the canvas has its own style; always `false` for the global default. */
  overridden: boolean;
}

function readCanvasStyle(store: CanvasStyleStore | null): CanvasStyleState {
  return {
    style: getCanvasStyle(store),
    overridden: store !== null && hasCanvasStyleOverride(store),
  };
}

/** `null` reads the global default. */
export function useCanvasStyle(
  store: CanvasStyleStore | null,
): CanvasStyleState {
  const [state, setState] = useState(() => readCanvasStyle(store));
  useEffect(() => {
    const sync = () => setState(readCanvasStyle(store));
    sync();
    return subscribeCanvasStyle(store, sync);
  }, [store]);
  return state;
}
