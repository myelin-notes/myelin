import {
  type CSSProperties,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  Bold,
  Check,
  ChevronDown,
  Italic,
  ListChevronsUpDown,
  Strikethrough,
  Type,
  Underline,
} from 'lucide-react';
import { toggleMark } from 'prosemirror-commands';
import type { MarkType } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';
import { createPortal } from 'react-dom';
import { getVisibleViewportBounds } from '@myelin/shared/visible-viewport';
import { AddColorSwatch } from '../../components/add-color-swatch';
import { ColorSwatch } from '../../components/color-swatch';
import { CustomColorSwatch } from '../../components/custom-color-swatch';
import { FontSizeField } from '../../components/font-size-field';
import { useKeepPopoverOnScreen } from '../../components/use-keep-popover-on-screen';
import { useCustomColors } from '../../custom-colors';
import { PM_UPDATE_EVENT } from '../../events';
import { type Messages, useMessages } from '../../i18n';
import {
  selectionHasMark,
  uniformSelectionMarkAttrs,
} from '../../prosemirror/selection-marks';
import { PEN_COLORS } from '../../tools/pen-tool';
import {
  DEFAULT_LINE_SPACING,
  LINE_SPACING_ATTRIBUTE,
  LINE_SPACING_LABEL_KEYS,
  LINE_SPACINGS,
  type LineSpacing,
  normalizeLineSpacing,
} from '../line-spacing';
import { PM_EDITOR_CLASS } from './constants';
import { selectionLineSpacing, setSelectionLineSpacing } from './line-spacing';
import { schema } from './schema';
import { getPageFramePmScreenRectForPos } from './screen-rect';

interface FloatingToolbarProps {
  view: EditorView;
}

type TextFormattingStrings = Messages['canvas']['textFormatting'];

type ToggleMark = {
  key: 'bold' | 'italic' | 'underline' | 'strikethrough';
  icon: React.FC<{ className?: string }>;
  mark: MarkType;
};

const TOGGLE_MARKS: ToggleMark[] = [
  { key: 'bold', icon: Bold, mark: schema.marks.bold },
  { key: 'italic', icon: Italic, mark: schema.marks.italic },
  { key: 'underline', icon: Underline, mark: schema.marks.underline },
  {
    key: 'strikethrough',
    icon: Strikethrough,
    mark: schema.marks.strikethrough,
  },
];

const FONTS: { key: 'sans' | 'serif' | 'mono'; value: string | null }[] = [
  { key: 'sans', value: null },
  { key: 'serif', value: 'ui-serif, Georgia, "Times New Roman", serif' },
  {
    key: 'mono',
    value: 'ui-monospace, SFMono-Regular, Menlo, "JetBrains Mono", monospace',
  },
];

const MIN_FONT_PT = 6;
const MAX_FONT_PT = 96;
const PT_PER_PX = 0.75;

const EDGE_MARGIN = 8;
const SELECTION_GAP = 8;

// Clear + optionally re-apply an attributed mark over the current selection.
function setAttributedMark(
  view: EditorView,
  markType: MarkType,
  attrs: Record<string, unknown> | null,
): void {
  const { selection, tr } = view.state;
  if (selection.empty) {
    return;
  }
  // A CellSelection holds one range per cell; from..to covers only the first.
  for (const { $from, $to } of selection.ranges) {
    tr.removeMark($from.pos, $to.pos, markType);
    if (attrs) {
      tr.addMark($from.pos, $to.pos, markType.create(attrs));
    }
  }
  view.dispatch(tr);
  view.focus();
}

function documentLineSpacing(view: EditorView): LineSpacing {
  return (
    normalizeLineSpacing(
      view.dom
        .closest(`.${PM_EDITOR_CLASS}`)
        ?.getAttribute(LINE_SPACING_ATTRIBUTE),
    ) ?? DEFAULT_LINE_SPACING
  );
}

// Anchored on the editor's own frame DOM so it tracks the page frame's zoom/scale regardless of
// where the canvas sits in the window.
function selectionScreenRect(
  view: EditorView,
): { centerX: number; top: number; bottom: number } | null {
  const { from, to, empty, $from, $to } = view.state.selection;
  // Code blocks allow no marks, so every toolbar action would be a no-op.
  if (empty || ($from.sameParent($to) && $from.parent.type.spec.code)) {
    return null;
  }
  const start = getPageFramePmScreenRectForPos(view, from);
  const end = getPageFramePmScreenRectForPos(view, to);
  if (!(start && end)) {
    return null;
  }
  return {
    centerX: (start.left + end.right) / 2,
    top: Math.min(start.top, end.top),
    bottom: Math.max(start.bottom, end.bottom),
  };
}

function setsEqual(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) {
    return false;
  }
  for (const value of a) {
    if (!b.has(value)) {
      return false;
    }
  }
  return true;
}

function attrsEqual(
  a: Record<string, unknown> | null,
  b: Record<string, unknown> | null,
): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

function styleEqual(a: CSSProperties, b: CSSProperties): boolean {
  return a.left === b.left && a.top === b.top;
}

export function FloatingToolbar({ view }: FloatingToolbarProps) {
  const {
    colors: customColors,
    canAddColor,
    promptAddColor,
    removeColor,
    pickerOpen,
  } = useCustomColors('text');
  const strings = useMessages().canvas.textFormatting;
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [style, setStyle] = useState<CSSProperties>({});
  const [openMenu, setOpenMenu] = useState<'font' | 'color' | 'spacing' | null>(
    null,
  );
  const [swatchMenuOpen, setSwatchMenuOpen] = useState(false);
  // Tracked marks re-computed on every PM update so button states stay in sync.
  const [active, setActive] = useState<Set<string>>(new Set());
  const [fontAttrs, setFontAttrs] = useState<Record<string, unknown> | null>(
    null,
  );
  const [colorAttrs, setColorAttrs] = useState<Record<string, unknown> | null>(
    null,
  );
  const [fontSizePt, setFontSizePt] = useState(12);
  const [lineSpacing, setLineSpacing] = useState<LineSpacing | null>(null);
  // Selection range the toolbar was last placed for. Restyling text (size, bold, font) shifts the
  // selection's rect; re-placing on that would move the button out from under repeated clicks.
  const placedForRef = useRef<string | null>(null);
  // Hidden while a drag-select is in progress: shown mid-drag, it sits above the selection and
  // swallows the pointer on an upward drag.
  const pointerSelectingRef = useRef(false);

  const sync = useEffectEvent(() => {
    const rect = pointerSelectingRef.current ? null : selectionScreenRect(view);
    if (!rect) {
      placedForRef.current = null;
      setVisible(false);
      setOpenMenu(null);
      return;
    }
    const nextActive = new Set<string>();
    for (const t of TOGGLE_MARKS) {
      if (selectionHasMark(view.state, t.mark)) {
        nextActive.add(t.key);
      }
    }
    setActive((current) =>
      setsEqual(current, nextActive) ? current : nextActive,
    );
    const nextFontAttrs = uniformSelectionMarkAttrs(
      view.state,
      schema.marks.fontFamily,
    );
    const nextColorAttrs = uniformSelectionMarkAttrs(
      view.state,
      schema.marks.textColor,
    );
    setFontAttrs((current) =>
      attrsEqual(current, nextFontAttrs) ? current : nextFontAttrs,
    );
    setColorAttrs((current) =>
      attrsEqual(current, nextColorAttrs) ? current : nextColorAttrs,
    );
    setLineSpacing(selectionLineSpacing(view.state, documentLineSpacing(view)));

    // Without a uniform size mark, show the size of the text at the selection start.
    const sizeMark = uniformSelectionMarkAttrs(
      view.state,
      schema.marks.fontSize,
    );
    const startDom = view.domAtPos(view.state.selection.from).node;
    const startElement =
      startDom instanceof Element ? startDom : startDom.parentElement;
    setFontSizePt(
      (sizeMark?.size as number | undefined) ??
        (startElement
          ? Math.round(
              Number.parseFloat(getComputedStyle(startElement).fontSize) *
                PT_PER_PX,
            )
          : 12),
    );

    setVisible(true);
    const toolbar = ref.current;
    const { from, to } = view.state.selection;
    const placementKey = `${from}:${to}`;
    if (toolbar && placedForRef.current === placementKey) {
      return;
    }
    // Only lock once placed with the real toolbar size, not the fallback below.
    placedForRef.current = toolbar ? placementKey : null;
    const width = toolbar?.offsetWidth ?? 260;
    const height = toolbar?.offsetHeight ?? 40;

    const visible = getVisibleViewportBounds();
    let left = rect.centerX - width / 2;
    left = Math.max(
      visible.left + EDGE_MARGIN,
      Math.min(left, visible.right - width - EDGE_MARGIN),
    );

    const above = rect.top - height - SELECTION_GAP;
    const below = rect.bottom + SELECTION_GAP;
    const top =
      above >= visible.top + EDGE_MARGIN
        ? above
        : Math.min(below, visible.bottom - height - EDGE_MARGIN);

    const nextStyle = { left, top };
    setStyle((current) =>
      styleEqual(current, nextStyle) ? current : nextStyle,
    );
  });
  const handleDocumentPointerDown = useEffectEvent((event: PointerEvent) => {
    if (pickerOpen || swatchMenuOpen) {
      return;
    }
    const target = event.target as Node | null;
    if (!target) {
      return;
    }
    if (ref.current?.contains(target)) {
      return;
    }
    if (view.dom.contains(target)) {
      pointerSelectingRef.current = true;
      sync();
      return;
    }
    placedForRef.current = null;
    setOpenMenu(null);
    setVisible(false);
  });

  // Re-sync on every PM transaction (covers typing, selection, mark toggles).
  useEffect(() => {
    let raf = 0;
    const schedule = () => {
      if (raf !== 0) {
        return;
      }
      raf = requestAnimationFrame(() => {
        raf = 0;
        sync();
      });
    };
    view.dom.addEventListener(PM_UPDATE_EVENT, schedule);
    schedule();
    return () => {
      view.dom.removeEventListener(PM_UPDATE_EVENT, schedule);
      if (raf !== 0) {
        cancelAnimationFrame(raf);
      }
    };
  }, [view]);

  useLayoutEffect(() => {
    const toolbar = ref.current;
    if (!(visible && toolbar)) {
      return;
    }

    sync();
    const observer = new ResizeObserver(() => {
      sync();
    });

    observer.observe(toolbar);
    return () => {
      observer.disconnect();
    };
  }, [visible]);

  // Native listener, not React's: the toolbar is portaled to document.body, so the native event
  // reaches document through the DOM rather than React's fiber tree and synthetic stopPropagation
  // won't hold. Without it the canvas's document-level exit-edit handler tears down edit mode (and
  // unmounts this toolbar) before a button's click fires.
  useEffect(() => {
    if (!visible) {
      return;
    }

    const el = ref.current;
    if (!el) {
      return;
    }
    const block = (e: PointerEvent) => {
      e.stopPropagation();
    };
    el.addEventListener('pointerdown', block);
    return () => el.removeEventListener('pointerdown', block);
  }, [visible]);

  // Suspended while the custom-color picker or a swatch's delete menu is open — both portal outside
  // the toolbar's subtree, so clicks inside them would otherwise trigger dismiss.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      handleDocumentPointerDown(event);
    };
    let raf = 0;
    // Deferred a frame so PM has read the drag's final DOM selection before we measure it.
    const onPointerUp = () => {
      if (!pointerSelectingRef.current) {
        return;
      }
      pointerSelectingRef.current = false;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        sync();
      });
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('pointerup', onPointerUp, true);
    document.addEventListener('pointercancel', onPointerUp, true);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('pointerup', onPointerUp, true);
      document.removeEventListener('pointercancel', onPointerUp, true);
    };
  }, []);

  if (!visible) {
    return null;
  }

  const currentFont = fontAttrs?.family as string | undefined;
  const currentColor = colorAttrs?.color as string | undefined;

  const onToggle = (markType: MarkType) => {
    const cmd = toggleMark(markType);
    cmd(view.state, view.dispatch);
    view.focus();
  };

  const onPickFont = (value: string | null) => {
    setAttributedMark(
      view,
      schema.marks.fontFamily,
      value ? { family: value } : null,
    );
    setOpenMenu(null);
  };

  // Re-selecting the active color clears the mark — matches toggle UX and
  // removes the need for a separate "Default" swatch.
  const onPickColor = (value: string) => {
    setAttributedMark(
      view,
      schema.marks.textColor,
      currentColor === value ? null : { color: value },
    );
    setOpenMenu(null);
  };

  const onPickLineSpacing = (spacing: LineSpacing) => {
    view.dispatch(
      setSelectionLineSpacing(view.state, spacing, documentLineSpacing(view)),
    );
    view.focus();
    setOpenMenu(null);
  };

  return createPortal(
    <div
      ref={ref}
      data-page-frame-preserve-focus
      className="fade-in-0 zoom-in-95 fixed z-50 flex w-max max-w-[calc(100vw-1rem)] animate-in flex-wrap items-center gap-1 rounded-xl bg-card/80 p-1 shadow-ambient backdrop-blur-[24px] duration-150"
      style={{
        ...style,
        border: '1px solid var(--border-ghost)',
      }}
      onPointerDown={(e) => {
        // Keep PM selection intact when interacting with the toolbar. Inputs still need focus to type.
        if (!(e.target instanceof HTMLInputElement)) {
          e.preventDefault();
        }
      }}
    >
      {TOGGLE_MARKS.map(({ key, icon: Icon, mark }) => (
        <ToolbarButton
          key={key}
          label={strings[key]}
          active={active.has(key)}
          onClick={() => onToggle(mark)}
        >
          <Icon className="size-4" />
        </ToolbarButton>
      ))}

      <Divider />

      <div className="relative">
        <ToolbarButton
          label={strings.font}
          active={openMenu === 'font' || !!currentFont}
          onClick={() => setOpenMenu(openMenu === 'font' ? null : 'font')}
          wide
        >
          <Type className="size-4" />
          <span className="max-w-[64px] truncate text-xs">
            {fontLabelFor(currentFont, strings)}
          </span>
          <ChevronDown className="size-3 opacity-60" />
        </ToolbarButton>
        {openMenu === 'font' && (
          <Popover>
            {FONTS.map((f) => (
              <button
                key={f.key}
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => onPickFont(f.value)}
                className={`flex w-full cursor-pointer items-center justify-between rounded-md border-none bg-transparent px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-hover-tint ${
                  (f.value ?? null) === (currentFont ?? null)
                    ? 'text-text-primary'
                    : 'text-text-secondary'
                }`}
                style={{ fontFamily: f.value ?? undefined }}
              >
                {strings[f.key]}
              </button>
            ))}
          </Popover>
        )}
      </div>

      <FontSizeField
        value={fontSizePt}
        min={MIN_FONT_PT}
        max={MAX_FONT_PT}
        step={1}
        preserveFocus
        touchTargets
        onChange={(size) =>
          setAttributedMark(view, schema.marks.fontSize, { size })
        }
      />

      <div className="relative">
        <ToolbarButton
          label={strings.color}
          onClick={() => setOpenMenu(openMenu === 'color' ? null : 'color')}
        >
          <div className="flex size-4 flex-col items-center justify-center">
            <span className="font-semibold text-[11px] leading-none">A</span>
            <span
              className="mt-0.5 block h-[3px] w-3 rounded-[1px]"
              style={{ background: currentColor ?? 'currentColor' }}
            />
          </div>
        </ToolbarButton>
        {openMenu === 'color' && (
          <Popover>
            <div className="flex max-w-[280px] flex-wrap items-center gap-1.5 p-1">
              {PEN_COLORS.map((color) => (
                <ColorSwatch
                  key={color}
                  color={color}
                  active={currentColor === color}
                  onClick={() => onPickColor(color)}
                  onPointerDown={(e) => e.preventDefault()}
                />
              ))}
              {customColors.map((color) => (
                <CustomColorSwatch
                  key={color}
                  color={color}
                  active={currentColor === color}
                  onClick={() => onPickColor(color)}
                  onDelete={() => {
                    if (currentColor === color) {
                      setAttributedMark(view, schema.marks.textColor, null);
                    }
                    void removeColor(color);
                  }}
                  onPointerDown={(e) => e.preventDefault()}
                  onMenuOpenChange={setSwatchMenuOpen}
                />
              ))}
              {canAddColor && (
                <AddColorSwatch
                  onClick={() => {
                    setOpenMenu(null);
                    promptAddColor();
                  }}
                  onPointerDown={(e) => e.preventDefault()}
                />
              )}
            </div>
          </Popover>
        )}
      </div>

      <div className="relative">
        <ToolbarButton
          label={strings.lineSpacing}
          active={openMenu === 'spacing'}
          onClick={() => setOpenMenu(openMenu === 'spacing' ? null : 'spacing')}
        >
          <ListChevronsUpDown className="size-4" />
        </ToolbarButton>
        {openMenu === 'spacing' && (
          <Popover>
            {LINE_SPACINGS.map((spacing) => (
              <button
                key={spacing}
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => onPickLineSpacing(spacing)}
                className={`flex w-full cursor-pointer items-center justify-between rounded-md border-none bg-transparent px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-hover-tint ${
                  spacing === lineSpacing
                    ? 'text-text-primary'
                    : 'text-text-secondary'
                }`}
              >
                {strings[LINE_SPACING_LABEL_KEYS[spacing]]}
                {spacing === lineSpacing && <Check className="size-3.5" />}
              </button>
            ))}
          </Popover>
        )}
      </div>
    </div>,
    document.body,
  );
}

function fontLabelFor(
  family: string | undefined,
  strings: TextFormattingStrings,
): string {
  if (!family) {
    return strings.sans;
  }
  const match = FONTS.find((f) => f.value === family);
  return match ? strings[match.key] : strings.custom;
}

interface ToolbarButtonProps {
  children: React.ReactNode;
  label: string;
  active?: boolean;
  wide?: boolean;
  onClick: () => void;
}

function ToolbarButton({
  children,
  label,
  active,
  wide,
  onClick,
}: ToolbarButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onPointerDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`flex h-8 cursor-pointer items-center justify-center gap-1 rounded-lg border-none px-2 transition-colors duration-100 ${
        wide ? '' : 'w-8'
      } ${
        active
          ? 'bg-accent-dark text-text-on-dark'
          : 'bg-transparent text-text-secondary hover:bg-hover-tint hover:text-text-primary'
      }`}
    >
      {children}
    </button>
  );
}

function Divider() {
  return <div className="mx-0.5 h-5 w-px bg-border-ghost" />;
}

function Popover({ children }: { children: React.ReactNode }) {
  const popoverRef = useRef<HTMLDivElement>(null);
  useKeepPopoverOnScreen(popoverRef);
  return (
    <div
      ref={popoverRef}
      className="fade-in-0 zoom-in-95 absolute top-full left-1/2 z-[51] mt-1 min-w-[180px] animate-in overflow-hidden rounded-xl bg-popover/95 p-1 shadow-ambient backdrop-blur-2xl duration-100"
      style={{
        transform: 'translateX(-50%)',
        border: '0.5px solid var(--border-ghost)',
      }}
    >
      {children}
    </div>
  );
}
