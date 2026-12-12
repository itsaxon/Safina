import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Dict } from '../i18n';

/** Keep deep histories cheap, including when "all" is selected. The active
 * row stays addressable without instantiating every row above it. */
export function SidebarRows<T>({ items, dict, limit, current, auto, children }: {
  items: T[];
  dict: Dict;
  limit: number;
  current?: T;
  auto?: boolean;
  children: (item: T) => ReactNode;
}) {
  const [extra, setExtra] = useState(0);
  const more = useRef<HTMLButtonElement>(null);
  const rows = items.slice(0, limit + extra);
  if (current && !rows.includes(current)) rows.push(current);
  const remaining = items.length - rows.length;
  useEffect(() => {
    if (!auto || !remaining || !more.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setExtra(n => n + 40);
    }, { root: more.current.closest('.side-scroll'), rootMargin: '120px' });
    observer.observe(more.current);
    return () => observer.disconnect();
  }, [auto, remaining]);

  return (
    <>
      {rows.map(children)}
      {(remaining > 0 || (extra > 0 && items.length > limit && !auto)) && (
        <button type="button" className="side-show-more" ref={more}
          aria-expanded={remaining === 0}
          onClick={() => setExtra(n => remaining ? n + 40 : 0)}>
          {remaining ? dict.showMore : dict.showLess}
          {remaining > 0 && <span>{remaining}</span>}
        </button>
      )}
    </>
  );
}
