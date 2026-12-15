import { forwardRef } from 'react';
import type { LucideProps } from 'lucide-react';

/** Image creation mark: a framed landscape with a sun and two peaks. */
export const ImageStudioIcon = forwardRef<SVGSVGElement, LucideProps>(function ImageStudioIcon(
  { size = 24, strokeWidth = 1.8, ...props }, ref,
) {
  return (
    <svg ref={ref} xmlns="http://www.w3.org/2000/svg" width={size} height={size}
      viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <rect x="2" y="4.25" width="20" height="15.5" rx="2" />
      <circle cx="14.76" cy="8.62" r="1.72" />
      <path d="M2 15.49 L8.26 10.17 L13.88 15.49 L16.84 12.45 L22 17.94" />
    </svg>
  );
});
