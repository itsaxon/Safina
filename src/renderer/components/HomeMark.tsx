import { memo, useId } from 'react';
import SafinaLogo from './SafinaLogo';

// The curves form a single horizon around Safina. The middle fades to clear
// so the transparent portrait stays legible against any custom background.
export const HomeMark = memo(function HomeMark({ name }: { name: string }) {
  const gradient = useId();
  return (
    <h1 className="home-avatar-wrap">
      <svg className="home-horizon" aria-hidden="true" viewBox="0 0 640 200" fill="none">
        <defs>
          <linearGradient id={gradient}>
            <stop stopColor="currentColor" stopOpacity="0" />
            <stop offset=".26" stopColor="currentColor" stopOpacity=".42" />
            <stop offset=".345" stopColor="currentColor" stopOpacity=".19" />
            <stop offset=".415" stopColor="currentColor" stopOpacity="0" />
            <stop offset=".585" stopColor="currentColor" stopOpacity="0" />
            <stop offset=".655" stopColor="currentColor" stopOpacity=".2" />
            <stop offset=".74" stopColor="currentColor" stopOpacity=".42" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        <g stroke={`url(#${gradient})`} strokeWidth=".85">
          {Array.from({ length: 9 }, (_, i) => (
            <path key={i} d={`M0 110 C102 ${145 - i * 5} 135 ${53 + i * 8} 208 ${103 + i * 3}
              S311 143 376 ${112 + i * 4} C445 ${58 + i * 7} 486 ${145 - i * 8} 540 ${112 - i * 2} S615 90 640 102`} />
          ))}
        </g>
        <g fill="currentColor">
          <path opacity=".8" d="M220 63 Q221 74 231 75 Q221 76 220 87 Q219 76 209 75 Q219 74 220 63" />
          <path opacity=".64" d="M414 132 Q415 141 424 142 Q415 143 414 152 Q413 143 404 142 Q413 141 414 132" />
          <path opacity=".55" d="M469 54 Q470 60 476 61 Q470 62 469 68 Q468 62 462 61 Q468 60 469 54" />
          <circle cx="164" cy="129" r="2" opacity=".55" />
          <circle cx="192" cy="58" r="1.5" opacity=".5" />
          <circle cx="249" cy="151" r="1.6" opacity=".36" />
          <circle cx="397" cy="69" r="2.2" opacity=".45" />
          <circle cx="506" cy="135" r="1.6" opacity=".4" />
        </g>
      </svg>
      <SafinaLogo className="home-avatar" alt={name} />
    </h1>
  );
});
