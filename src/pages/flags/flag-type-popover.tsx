import { useRef, useState } from 'react';
import { Flag } from 'lucide-react';
import { Popover } from '@base-ui/react/popover';
import { ColorSwatch } from '@myelin/editor/components/color-swatch';
import { FLAG_COLORS } from '@myelin/editor/flag-types';
import { useMessages } from '@myelin/editor/i18n';
import type { FlagType } from '@myelin/editor/sync/repo/types';
import { getSafeCollisionPadding } from '@myelin/shared/visible-viewport';

export function FlagTypePopover({
  type,
  anchor,
  onChange,
  onClose,
}: {
  type: FlagType;
  anchor: Element | null;
  onChange: (changes: Partial<FlagType>) => void;
  onClose: () => void;
}) {
  const strings = useMessages();
  const labels = strings.canvas.flagTypes;
  const [name, setName] = useState(type.name);
  const inputRef = useRef<HTMLInputElement>(null);

  const close = () => {
    const trimmed = name.trim();
    if (trimmed && trimmed !== type.name) {
      onChange({ name: trimmed });
    }
    onClose();
  };

  return (
    <Popover.Root
      open
      onOpenChange={(open) => {
        if (!open) {
          close();
        }
      }}
    >
      <Popover.Portal>
        <Popover.Positioner
          anchor={anchor}
          side="bottom"
          align="start"
          sideOffset={8}
          collisionPadding={getSafeCollisionPadding()}
          className="isolate z-50 outline-none"
        >
          <Popover.Popup
            initialFocus={inputRef}
            className="data-open:fade-in-0 data-open:zoom-in-95 data-closed:fade-out-0 data-closed:zoom-out-95 flex w-64 origin-(--transform-origin) flex-col gap-3 rounded-xl bg-popover/95 p-3 shadow-ambient outline-none backdrop-blur-md duration-100 data-closed:animate-out data-open:animate-in"
          >
            <div className="flex h-9 items-center gap-2 rounded-lg bg-card px-2.5 ring-1 ring-border-subtle/70 focus-within:ring-accent-dark/20">
              <Flag
                className="size-3.5 shrink-0 transition-colors"
                style={{ color: type.color, fill: type.color }}
              />
              <input
                ref={inputRef}
                value={name}
                onChange={(event) => setName(event.target.value)}
                onFocus={(event) => event.target.select()}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    close();
                  }
                }}
                aria-label={labels.name}
                placeholder={labels.name}
                className="w-full min-w-0 bg-transparent text-sm text-text-primary outline-none placeholder:text-text-muted"
              />
            </div>
            <div className="flex items-center justify-between gap-1">
              {FLAG_COLORS.map((color) => (
                <ColorSwatch
                  key={color}
                  color={color}
                  active={type.color === color}
                  onClick={() => onChange({ color })}
                  size="md"
                />
              ))}
            </div>
            <button
              type="button"
              onClick={close}
              className="flex h-8 cursor-pointer items-center justify-center rounded-lg bg-accent-dark font-medium text-text-on-dark text-xs transition-opacity hover:opacity-90"
            >
              {strings.common.done}
            </button>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
