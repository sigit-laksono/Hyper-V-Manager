const SERVER_UNIT =
  'M1.93 0H30.26A1.93 1.93 0 0 1 32.19 1.93V9.38A1.93 1.93 0 0 1 30.26 11.31H1.93A1.93 1.93 0 0 1 0 9.38V1.93A1.93 1.93 0 0 1 1.93 0Z' +
  'M4.35 4.79H12.96A0.77 0.77 0 0 1 13.73 5.56A0.77 0.77 0 0 1 12.96 6.33H4.35A0.77 0.77 0 0 1 3.58 5.56A0.77 0.77 0 0 1 4.35 4.79Z' +
  'M18.48 5.56a1.48 1.48 0 1 0 2.96 0a1.48 1.48 0 1 0 -2.96 0Z' +
  'M24.76 5.56a1.48 1.48 0 1 0 2.96 0a1.48 1.48 0 1 0 -2.96 0Z';

function CloudShape() {
  return (
    <>
      <circle cx="31.71" cy="41.25" r="6.64" />
      <circle cx="43.63" cy="40.08" r="8.81" />
      <circle cx="52.39" cy="46.35" r="5.63" />
      <circle cx="24.5" cy="46.07" r="5.98" />
      <rect x="24.5" y="45" width="27.9" height="7.05" />
    </>
  );
}

export default function BrandMark({ size = 32 }) {
  return (
    <svg
      className="brand-mark"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
    >
      <rect width="64" height="64" rx="18" fill="var(--color-tile-orange)" />
      <g fill="var(--color-brand-glyph)" fillRule="evenodd">
        <path d={SERVER_UNIT} transform="translate(6 12.09)" />
        <path d={SERVER_UNIT} transform="translate(6 24.85)" />
        <path d={SERVER_UNIT} transform="translate(6 37.61)" />
      </g>
      <g
        fill="var(--color-tile-orange)"
        stroke="var(--color-tile-orange)"
        strokeWidth="2.9"
        strokeLinejoin="round"
      >
        <CloudShape />
      </g>
      <g fill="var(--color-brand-glyph)">
        <CloudShape />
      </g>
      <path
        d="M39.51 38.14A4.48 4.48 0 0 1 47.79 40.5"
        fill="none"
        stroke="var(--color-tile-orange)"
        strokeWidth="1.64"
        strokeLinecap="round"
      />
    </svg>
  );
}
