import type { SVGProps } from 'react';

// SVG sources for the five sidebar shortcut icons; geometry and stroke width
// follow the supplied originals, with the task board glyph flipped vertically
// to match its taller-left / shorter-right presentation.
export function BoardNavIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth={1.5} {...props}>
      <rect x="4.5" y="4" width="6" height="16" rx="1.5" />
      <rect x="13.5" y="9.5" width="6" height="10.5" rx="1.5" />
    </svg>
  );
}

export function MarketNavIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth={1.5} {...props}>
      <rect x="4" y="4" width="6" height="6" rx="1.5" />
      <rect x="4" y="14" width="6" height="6" rx="1.5" />
      <rect x="14" y="14" width="6" height="6" rx="1.5" />
      <rect x="14.25" y="4.25" width="5.5" height="5.5" rx="1.2" transform="rotate(45 17 7)" />
    </svg>
  );
}

export function ScheduleNavIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth={1.5} {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5v4.5l3 1.8" />
    </svg>
  );
}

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
