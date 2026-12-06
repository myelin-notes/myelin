import { type CSSProperties, useLayoutEffect, useRef, useState } from 'react';

const BULB_SLOT_PX = 56;

const FLAKE_RADII = [
  '50%',
  '60% 40% 55% 45% / 50% 60% 40% 50%',
  '45% 55% 40% 60% / 60% 45% 55% 40%',
  '50% 50% 45% 55% / 40% 60% 40% 60%',
];

// Index-derived scatter so every snow layer shows the same flakes in the same places.
const FLAKES = Array.from({ length: 36 }, (_, i) => {
  const r = (k: number) => ((i * k + 7) % 101) / 101;
  const size = 3 + Math.round(r(37) * r(37) * 12);
  const near = size > 10;
  const kind = i % 6 === 0 ? 'crystal' : i % 9 === 4 ? 'spark' : 'blob';
  return {
    kind,
    radius: FLAKE_RADII[i % 4],
    style: {
      left: `${(-15 + r(53) * 115).toFixed(1)}vw`,
      animationDuration: `${(near ? 11 + r(71) * 3 : 16 + r(71) * 10).toFixed(1)}s`,
      animationDelay: `${(-r(29) * 26).toFixed(1)}s`,
    },
    inner: {
      width: `${kind === 'blob' ? size : size + 5}px`,
      height: `${kind === 'blob' ? size : size + 5}px`,
      opacity: 0.55 + r(17) * 0.4,
      filter: near ? 'blur(1px)' : undefined,
      animationDuration: `${(4 + r(43) * 6).toFixed(1)}s`,
    },
  };
});

/**
 * Snowfall laid out in window coordinates and clipped to the parent's box, so the sidebar and every
 * tab bar look like windows onto one snowfall. The parent must be positioned.
 */
export function ChristmasSnow() {
  return (
    <div aria-hidden className="xmas-snow">
      {FLAKES.map((flake, i) => (
        <span key={i} className="xmas-flake" style={flake.style}>
          <span className="xmas-tumble" style={flake.inner}>
            {flake.kind === 'blob' && (
              <span
                className="xmas-blob"
                style={{ borderRadius: flake.radius }}
              />
            )}
            {flake.kind === 'crystal' && (
              <svg
                className="xmas-ice"
                width="100%"
                height="100%"
                viewBox="0 0 12 12"
                fill="none"
                stroke="#fdfaf3"
                strokeWidth="1.2"
                strokeLinecap="round"
              >
                <path d="M6 .8v10.4M1.5 3.4l9 5.2M1.5 8.6l9-5.2M4.6 1.8 6 3l1.4-1.2M4.6 10.2 6 9l1.4 1.2" />
              </svg>
            )}
            {flake.kind === 'spark' && (
              <svg
                className="xmas-ice"
                width="100%"
                height="100%"
                viewBox="0 0 10 10"
              >
                <path
                  d="M5 0l1.1 3.9L10 5 6.1 6.1 5 10 3.9 6.1 0 5l3.9-1.1z"
                  fill="#fdfaf3"
                />
              </svg>
            )}
          </span>
        </span>
      ))}
    </div>
  );
}

/** String lights behind a tab bar's content. */
export function ChristmasLights() {
  const stringRef = useRef<HTMLDivElement>(null);
  const [bulbCount, setBulbCount] = useState(0);

  // Only as many bulbs as the bar shows, so narrow split panes don't animate clipped ones.
  // Layout effect so the first paint already has bulbs.
  useLayoutEffect(() => {
    const string = stringRef.current;
    if (!string) {
      return;
    }
    const fitBulbs = (width: number) =>
      setBulbCount(Math.ceil(width / BULB_SLOT_PX));
    fitBulbs(string.clientWidth);
    const observer = new ResizeObserver(([entry]) =>
      fitBulbs(entry.contentRect.width),
    );
    observer.observe(string);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={stringRef}
      aria-hidden
      className="xmas-lights"
      style={{ '--slot': `${BULB_SLOT_PX}px` } as CSSProperties}
    >
      {Array.from({ length: bulbCount }, (_, i) => (
        <span
          key={i}
          className="xmas-light"
          style={{ '--i': i } as CSSProperties}
        >
          <span className="xmas-bulb" />
        </span>
      ))}
    </div>
  );
}
