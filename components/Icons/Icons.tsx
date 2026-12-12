import type { JSX } from 'react';

type IconProps = JSX.IntrinsicElements['svg'];

const baseProps: IconProps = {
  viewBox: '0 0 24 24',
  width: 14,
  height: 14,
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.4,
  'aria-hidden': true,
  focusable: false,
};

export function IconReadme() {
  return (
    <svg {...baseProps}>
      <path d="M6 3h9l4 4v14H6z" />
      <path d="M14 3v5h5" />
      <path d="M9 13h7M9 16h7M9 10h3" />
    </svg>
  );
}

export function IconProjects() {
  return (
    <svg {...baseProps}>
      <path d="M3 7l3-3h5l2 3h8v13H3z" />
    </svg>
  );
}

export function IconGitLog() {
  return (
    <svg {...baseProps}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

export function IconShell() {
  return (
    <svg {...baseProps}>
      <path d="M4 4h16v16H4z" />
      <path d="M7 9l3 3-3 3M12 16h5" />
    </svg>
  );
}

export function IconGuitar() {
  return (
    <svg {...baseProps}>
      <path d="M6 3v11a3 3 0 1 0 3 3V6h7V3z" />
    </svg>
  );
}

export function IconHottestTakes() {
  return (
    <svg {...baseProps}>
      <path d="M12 3c2 4-2 5 0 8 2-2 4-1 4 3a6 6 0 1 1-10-3c1 2 3 2 3-1 0-3 1-5 3-7z" />
    </svg>
  );
}

export function IconAiMetrics() {
  return (
    <svg {...baseProps}>
      <path d="M4 14a8 8 0 0 1 16 0" />
      <path d="M12 14l4-3" />
      <path d="M3 18h18" />
    </svg>
  );
}

export function IconContact() {
  return (
    <svg
      viewBox="0 0 24 24"
      width={14}
      height={14}
      fill="currentColor"
      stroke="none"
      aria-hidden
      focusable={false}
    >
      <polygon points="6,4 20,12 6,20" />
    </svg>
  );
}

export function IconMapPin() {
  return (
    <svg {...baseProps}>
      <path d="M12 21s-6-5.6-6-10a6 6 0 1 1 12 0c0 4.4-6 10-6 10z" />
      <circle cx="12" cy="11" r="2" />
    </svg>
  );
}

export function IconWorkRemote() {
  return (
    <svg {...baseProps}>
      <path d="M2 9a15 15 0 0 1 20 0" />
      <path d="M5.5 12.5a10 10 0 0 1 13 0" />
      <path d="M9 16a5 5 0 0 1 6 0" />
      <circle cx="12" cy="19.5" r="1" />
    </svg>
  );
}

export function IconWorkHybrid() {
  return (
    <svg {...baseProps}>
      <path d="M1.5 12L6 7.5l4.5 4.5V21h-9z" />
      <path d="M13 21V4h9v17" />
      <path d="M16 7v2M19 7v2M16 12v2M19 12v2" />
      <path d="M1 21h22" />
    </svg>
  );
}

export function IconWorkOnSite() {
  return (
    <svg {...baseProps}>
      <path d="M4 21V10h6V3h10v18" />
      <path d="M2 21h20" />
      <path d="M13.5 6v2M16.5 6v2M13.5 11v2M16.5 11v2" />
      <path d="M7 14v2M13 21v-3h2v3" />
    </svg>
  );
}
