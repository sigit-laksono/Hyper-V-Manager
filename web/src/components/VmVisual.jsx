import { memo } from 'react';
import { stateMeta } from '../constants.js';
import { guestOsKind, vmVisualTone } from '../vmVisual.js';
import { LINUX_TUX_PATH, WINDOWS_LOGO_PATH } from '../vmOsArt.js';

// Monitor illustration traced from the design tile in the 56x56 viewBox.
// The screen above the bezel line is centred on (28, 20.4).
const FRAME_STROKE = 1.8;

function StateGlyph({ state }) {
  switch (state) {
    case 'Running':
      return <path d="M24.6 15.3 34 20.4l-9.4 5.1z" fill="currentColor" />;
    case 'Paused':
    case 'PausedCritical':
      return (
        <>
          <rect x="23.2" y="15" width="3.2" height="10.8" rx="1" fill="currentColor" />
          <rect x="29.6" y="15" width="3.2" height="10.8" rx="1" fill="currentColor" />
        </>
      );
    case 'Saved':
    case 'SavedCritical':
      return <path d="M24.3 15h7.4v11.2l-3.7-2.8-3.7 2.8z" fill="currentColor" />;
    default:
      return (
        <>
          <path d="M28 13.8v5.4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          <path
            d="M23.9 17.6a5.4 5.4 0 1 0 8.2 0"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </>
      );
  }
}

function SpinnerGlyph() {
  return (
    <circle
      className="vm-visual-spinner"
      cx="28"
      cy="20.4"
      r="4.8"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeDasharray="20 10"
    />
  );
}

function WindowsGlyph() {
  return <path d={WINDOWS_LOGO_PATH} fill="currentColor" />;
}

function LinuxGlyph() {
  return <path d={LINUX_TUX_PATH} fill="currentColor" fillRule="evenodd" />;
}

// Small monitor illustration on each VM card. The tile color encodes VM state;
// the screen shows the guest OS glyph when known, otherwise the state glyph.
export const VmVisual = memo(function VmVisual({ state, guestOsType = '' }) {
  const meta = stateMeta(state);
  const tone = vmVisualTone(state);
  const osKind = guestOsKind(guestOsType);

  let glyph;
  if (meta.spin) {
    glyph = <SpinnerGlyph />;
  } else if (osKind === 'windows') {
    glyph = <WindowsGlyph />;
  } else if (osKind === 'linux') {
    glyph = <LinuxGlyph />;
  } else {
    glyph = <StateGlyph state={state} />;
  }

  return (
    <svg
      className={`vm-visual vm-visual--${tone}`}
      viewBox="0 0 56 56"
      width="56"
      height="56"
      aria-hidden="true"
      focusable="false"
    >
      <rect className="vm-visual-bg" width="56" height="56" rx="14" />
      <rect
        x="9.15"
        y="9.13"
        width="37.69"
        height="27.59"
        rx="2.6"
        fill="none"
        stroke="currentColor"
        strokeWidth={FRAME_STROKE}
      />
      <line
        x1="9.9"
        y1="31.16"
        x2="46.1"
        y2="31.16"
        stroke="currentColor"
        strokeWidth={FRAME_STROKE}
      />
      <circle
        cx="28"
        cy="33.95"
        r="0.95"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
      />
      <path
        d="M23.85 37l-1.91 5.9M32.15 37l1.79 5.9M18.13 43.35h19.64"
        fill="none"
        stroke="currentColor"
        strokeWidth={FRAME_STROKE}
        strokeLinecap="round"
      />
      {glyph}
    </svg>
  );
});
