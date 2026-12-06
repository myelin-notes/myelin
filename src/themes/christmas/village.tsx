import { type ReactNode, useId, useState } from 'react';
import { useMessages } from '@myelin/editor/i18n';

function daysUntilChristmas(): number {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let christmas = new Date(now.getFullYear(), 11, 25);
  if (today > christmas) {
    christmas = new Date(now.getFullYear() + 1, 11, 25);
  }
  return Math.round((christmas.getTime() - today.getTime()) / 86_400_000);
}

const ROLL_END = (
  <svg className="xmas-roll-end" width="30" height="30" viewBox="0 0 28 28">
    <circle cx="14" cy="14" r="13" fill="#9a3b2e" />
    <path
      d="M14 14m-2 0a2 2 0 1 1 4 0 4.5 4.5 0 1 1-9 0 7 7 0 1 1 14 0 9.5 9.5 0 1 1-19 0"
      fill="none"
      stroke="#f4ead9"
      strokeWidth="1.6"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * Snowy village that sits above the sidebar's tags bar and rolls up like a knitted scroll to reveal
 * `children` (the tag list) while `open`. Both share one height that scales with the window.
 */
export function ChristmasTagsStage({
  open,
  children,
}: {
  open: boolean;
  children: ReactNode;
}) {
  // useId's punctuation isn't safe inside url(#…).
  const knitId = `xmas-knit${useId().replace(/[^\w-]/g, '')}`;
  return (
    <div className="xmas-stage" data-open={open}>
      <div className="xmas-stage-tags" inert={!open}>
        {children}
      </div>
      <div className="xmas-stage-scene" inert={open}>
        <Scene />
      </div>
      <div aria-hidden className="xmas-roll">
        <div className="xmas-roll-body">
          <svg width="100%" height="100%">
            <defs>
              <pattern
                id={knitId}
                width="10"
                height="30"
                patternUnits="userSpaceOnUse"
              >
                <path
                  d="M0 8l5 4 5-4M0 22l5-4 5 4"
                  stroke="#f4ead9"
                  strokeWidth="1.6"
                  fill="none"
                />
                <circle cx="5" cy="15" r="1" fill="#f6a957" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="#9a3b2e" />
            <rect width="100%" height="100%" fill={`url(#${knitId})`} />
          </svg>
        </div>
        {ROLL_END}
        {ROLL_END}
      </div>
    </div>
  );
}

// Each piece is drawn in the scene's shared 260×234 art units (`--u` px each) and pinned to the
// left edge, centre or right edge, so the village spans any explorer width without stretching.
function Scene() {
  const strings = useMessages().sidebar.christmas;
  // 0 bare → 1 garland → 2 baubles → 3 lights, then wraps.
  const [level, setLevel] = useState(3);
  const [litHouses, setLitHouses] = useState<[boolean, boolean]>([
    false,
    false,
  ]);
  const days = daysUntilChristmas();
  const toggleHouse = (index: 0 | 1) =>
    setLitHouses((lit) =>
      index === 0 ? [!lit[0], lit[1]] : [lit[0], !lit[1]],
    );

  return (
    <div
      className="xmas-scene"
      data-level={level}
      title={days > 0 ? strings.daysUntil(days) : undefined}
    >
      <button
        type="button"
        className="xmas-piece-left"
        aria-label={strings.lightHouse}
        aria-pressed={litHouses[0]}
        data-lit={litHouses[0]}
        onClick={() => toggleHouse(0)}
      >
        <svg aria-hidden viewBox="4 238 80 62">
          <path d="M8 296 22 254 36 296z" fill="#4f7459" />
          <path d="M12 278 22 244 32 278z" fill="#5f8466" />
          <path d="M19 250 22 240 25 250z" fill="#fbf6ee" />
          <path d="M36 296v-24l20-16 20 16v24z" fill="#b5754b" />
          <path
            d="M31 274 56 253l25 21"
            fill="none"
            stroke="#fbf6ee"
            strokeWidth="6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect
            className="xmas-win"
            x="43"
            y="276"
            width="8"
            height="8"
            rx="1.5"
          />
          <rect
            className="xmas-win"
            x="61"
            y="276"
            width="8"
            height="8"
            rx="1.5"
          />
        </svg>
      </button>
      <button
        type="button"
        className="xmas-piece-right"
        aria-label={strings.lightHouse}
        aria-pressed={litHouses[1]}
        data-lit={litHouses[1]}
        onClick={() => toggleHouse(1)}
      >
        <svg aria-hidden viewBox="186 238 74 62">
          <path d="M196 296v-28l24-20 24 20v28z" fill="#c8693f" />
          <path
            d="M190 270 220 244l30 26"
            fill="none"
            stroke="#fbf6ee"
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect
            className="xmas-win"
            x="206"
            y="272"
            width="9"
            height="11"
            rx="4.5"
          />
          <rect
            className="xmas-win"
            x="226"
            y="272"
            width="9"
            height="11"
            rx="4.5"
          />
          <path d="M244 296 252 270 260 296z" fill="#5f8466" />
        </svg>
      </button>
      <button
        type="button"
        className="xmas-piece-tree"
        aria-label={strings.decorateTree}
        onClick={() => setLevel((l) => (l + 1) % 4)}
      >
        <svg aria-hidden viewBox="72 108 116 192">
          <g transform="translate(130 292) scale(0.7143) translate(-130 -292)">
            <g className="xmas-treeg">
              <rect
                x="121"
                y="262"
                width="18"
                height="30"
                rx="2"
                fill="#6b3a24"
              />
              <path
                d="M130 158 52 266c26 10 52 6 78 2 26 4 52 8 78-2z"
                fill="#4f7459"
              />
              <path
                d="M130 120 72 210c20 8 40 5 58 1 18 4 38 7 58-1z"
                fill="#5f8466"
              />
              <path
                d="M130 90 92 160c14 6 26 4 38 1 12 3 24 5 38-1z"
                fill="#6f9474"
              />
              <path
                d="M84 206c16 6 30 2 46 4s30 2 46-4M66 260c22 8 44 2 64 4s42 4 64-4"
                fill="none"
                stroke="#fbf6ee"
                strokeWidth="3"
                strokeLinecap="round"
                opacity=".85"
              />
              <path
                className="xmas-gar"
                d="M100 150c14 10 40 10 58-4M84 196c20 12 64 12 92-6M66 248c30 14 92 14 128-6"
                fill="none"
                stroke="#f6d08a"
                strokeWidth="2.6"
                strokeDasharray=".5 5"
                strokeLinecap="round"
              />
              {BAUBLES.map(([cx, cy, r, fill], i) => (
                <circle
                  key={i}
                  className="xmas-bau"
                  cx={cx}
                  cy={cy}
                  r={r}
                  fill={fill}
                  style={{ transitionDelay: `${i * 0.06}s` }}
                />
              ))}
              {TREE_LIGHTS.map(([cx, cy], i) => (
                <circle
                  key={i}
                  className="xmas-tl"
                  cx={cx}
                  cy={cy}
                  r="2.4"
                  style={{ animationDelay: `${-((i * 7) % 11) * 0.2}s` }}
                />
              ))}
              {/* Star's inner bottom notch (50, 72.8) sits on the apex (130, 90). */}
              <g
                className="xmas-star"
                transform="translate(95 39.04) scale(0.7)"
              >
                <path
                  d="M50 3l13.6 28.4 31.2 4-22.8 21.6 5.8 30.8L50 72.8 22.2 87.8 28 57 5.2 35.4l31.2-4z"
                  fill="#f6a957"
                  stroke="#fbd9a8"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
                {days > 0 && (
                  <text
                    x="50"
                    y="50"
                    textAnchor="middle"
                    dominantBaseline="central"
                    style={{ fontFamily: 'var(--font-heading)' }}
                    fontWeight="600"
                    fontSize={days > 99 ? 20 : 26}
                    fill="#5a2a14"
                  >
                    {days}
                  </text>
                )}
              </g>
            </g>
            <rect x="94" y="276" width="20" height="16" rx="2" fill="#9a3b2e" />
            <rect x="102" y="276" width="4" height="16" fill="#f4ead9" />
            <rect
              x="144"
              y="280"
              width="22"
              height="12"
              rx="2"
              fill="#c8693f"
            />
            <rect x="153" y="280" width="4" height="12" fill="#fbf6ee" />
          </g>
        </svg>
      </button>
      {/* A gentle wave, so stretching it to the explorer's width is invisible. */}
      <svg
        aria-hidden
        className="xmas-ground"
        viewBox="0 284 260 39"
        preserveAspectRatio="none"
      >
        <path
          d="M0 292c30-6 60 3 90-1s60-5 90 0 60 4 80-2v31H0z"
          fill="#f4ead9"
        />
      </svg>
      <div aria-hidden className="xmas-scallops" />
    </div>
  );
}

const BAUBLES: [number, number, number, string][] = [
  [150, 134, 5, '#9a3b2e'],
  [116, 178, 6, '#c8693f'],
  [146, 232, 7, '#9a3b2e'],
  [98, 234, 6, '#f4ead9'],
  [170, 240, 5, '#c8693f'],
];

const TREE_LIGHTS: [number, number][] = [
  [108, 155],
  [128, 159],
  [148, 155],
  [96, 201],
  [118, 207],
  [142, 207],
  [164, 201],
  [80, 253],
  [104, 259],
  [130, 261],
  [156, 259],
  [180, 253],
];
