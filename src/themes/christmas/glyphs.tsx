import type { CSSProperties } from 'react';

/** Folder icon as a little house whose window glows while the folder is open. */
export function HouseGlyph({
  lit,
  style,
  className,
}: {
  lit: boolean;
  style?: CSSProperties;
  className?: string;
}) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 18 16"
      className={className}
      style={{ color: '#b5754b', ...style }}
    >
      <path d="M2 7 9 1.5 16 7v8H2z" fill="currentColor" />
      <path
        d="M1 7.4 9 1 17 7.4"
        fill="none"
        stroke="#fbf6ee"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect
        className="xmas-house-win"
        data-lit={lit}
        x="7"
        y="8.5"
        width="4"
        height="4"
        rx=".8"
      />
    </svg>
  );
}

/** Rule with a four-point star, set under the home page title. */
export function ChristmasDivider() {
  return (
    <svg
      aria-hidden
      width="180"
      height="12"
      viewBox="0 0 180 12"
      className="mt-3.5 block"
    >
      <path d="M0 6h78M102 6h78" stroke="#c8693f" strokeWidth="1.2" />
      <path
        d="M90 1l1.5 3.5L95 6l-3.5 1.5L90 11l-1.5-3.5L85 6l3.5-1.5z"
        fill="#c8693f"
      />
    </svg>
  );
}
