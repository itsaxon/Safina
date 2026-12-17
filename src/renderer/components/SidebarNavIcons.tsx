import type { SVGProps } from 'react';

// SVG sources for the sidebar shortcut icons; geometry and stroke width
// follow the supplied originals.
export function VideoNavIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth={1.5} {...props}>
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <path d="M10.2 9.2 15 12l-4.8 2.8V9.2Z" />
    </svg>
  );
}

export function SlidersNavIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth={1.5} {...props}>
      <path d="M4 8.5h3" />
      <circle cx="9" cy="8.5" r="2" />
      <path d="M11 8.5h9" />
      <path d="M4 15.5h9" />
      <circle cx="15" cy="15.5" r="2" />
      <path d="M17 15.5h3" />
    </svg>
  );
}
