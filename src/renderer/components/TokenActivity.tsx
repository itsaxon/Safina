import {
  memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState,
  type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import type { TokenActivity as Activity } from '@shared/types';
import { ACTIVITY_WEEKS, activityLevels, activityWindow, localDay } from '@shared/activity-calendar';
import {
  TOKEN_HEAT_MAX_WIDTH, placeTokenHeat, type TokenHeatPlacement,
} from '@shared/token-heat-layout';
import type { Locale } from '../i18n';
import { getPi } from '../api';
import { formatTokens } from '../utils';
import './TokenActivity.css';

type Calendar = ReturnType<typeof activityWindow>;
const empty: Activity = { days: [] };
const dateLocales: Record<Locale, string> = { zh: 'zh-CN', en: 'en-US' };

function dayLabel(locale: Locale, date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Intl.DateTimeFormat(dateLocales[locale], { month: 'short', day: 'numeric' })
    .format(new Date(year, month - 1, day, 12));
}

function useActivity() {
  const [snapshot, setSnapshot] = useState<{ data: Activity; today: string }>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let disposed = false;
    let fetching = false;
    let checked = 0;
    async function refresh() {
      if (fetching || disposed || Date.now() - checked < 5000) return;
      fetching = true;
      try {
        const read = getPi().tokenActivity;
        const data = read ? await read() : empty;
        if (disposed) return;
        setSnapshot({ data, today: localDay() });
        setFailed(false);
      } catch {
        if (!disposed) setFailed(true);
      } finally {
        checked = Date.now();
        fetching = false;
      }
    }
    void refresh();
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 60000);
    window.addEventListener('focus', refresh);
    return () => {
      disposed = true;
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  return {
    data: snapshot?.data ?? empty,
    today: snapshot?.today ?? localDay(),
    state: failed ? 'error' : snapshot ? 'ready' : 'loading',
  };
}

const initialPlacement = (): TokenHeatPlacement => placeTokenHeat(
  { left: 0, top: 0, width: TOKEN_HEAT_MAX_WIDTH },
  typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1,
);

function samePlacement(a: TokenHeatPlacement, b: TokenHeatPlacement): boolean {
  return a.layout.cell === b.layout.cell &&
    a.layout.gap === b.layout.gap &&
    a.layout.radius === b.layout.radius &&
    a.layout.width === b.layout.width &&
    a.layout.dpr === b.layout.dpr &&
    Math.abs(a.marginLeftCss - b.marginLeftCss) < 0.001 &&
    Math.abs(a.translateYCss - b.translateYCss) < 0.001 &&
    Math.abs(a.centerCss - b.centerCss) < 0.001;
}

function useHeatPlacement(ref: RefObject<HTMLElement | null>): TokenHeatPlacement {
  const [placement, setPlacement] = useState<TokenHeatPlacement>(initialPlacement);
  useLayoutEffect(() => {
    const host = ref.current;
    if (!host) return;
    let disposed = false;
    let media: MediaQueryList | undefined;
    const measure = () => {
      if (disposed) return;
      const dpr = window.devicePixelRatio || 1;
      const rect = host.getBoundingClientRect();
      const next = placeTokenHeat({ left: rect.left, top: rect.top, width: rect.width }, dpr);
      setPlacement(previous => samePlacement(previous, next) ? previous : next);
      if (media) media.onchange = null;
      media = window.matchMedia(`(resolution: ${dpr}dppx)`);
      media.onchange = () => measure();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    if (host.parentElement) observer.observe(host.parentElement);
    const home = host.closest('.home');
    if (home && home !== host && home !== host.parentElement) observer.observe(home);
    window.addEventListener('resize', measure);
    return () => {
      disposed = true;
      observer.disconnect();
      window.removeEventListener('resize', measure);
      if (media) media.onchange = null;
    };
  }, [ref]);
  return placement;
}

// Keep the calendar out of the pointer-move render path.
const Series = memo(function Series({
  days, levels,
}: { days: Calendar['days']; levels: number[] }) {
  return <>
    {days.map((day, index) => (
      <span key={day.date} className="token-heat-cell" data-date={day.date}
        data-tokens={day.tokens} data-level={levels[index]} aria-hidden="true" />
    ))}
  </>;
});

function TokenActivity({ locale }: { locale: Locale }) {
  const { data, today, state } = useActivity();
  const section = useRef<HTMLElement>(null);
  const placement = useHeatPlacement(section);
  const { layout, marginLeftCss, translateYCss, centerCss } = placement;
  const calendar = useMemo(() => activityWindow(data.days, today), [data, today]);
  const levels = useMemo(() => activityLevels(calendar.days), [calendar.days]);
  const { days, months } = calendar;
  const weeks = layout.weeks;
  const last = days.length - 1;
  const [selected, setSelected] = useState<number | null>(null);
  const active = selected != null && selected <= last ? selected : null;
  const day = active != null ? days[active] : null;
  const chart = useRef<HTMLDivElement>(null);
  const readoutId = useId();

  // Mark the existing cell without rebuilding every column on pointer moves.
  useLayoutEffect(() => {
    if (active === null) return;
    const point = chart.current?.children[active] as HTMLElement | undefined;
    if (!point) return;
    point.setAttribute('data-active', 'true');
    return () => { point.removeAttribute('data-active'); };
  }, [active, days]);

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const host = chart.current;
    if (!host) return;
    const rect = host.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const gap = parseFloat(getComputedStyle(host).columnGap) || 0;
    const column = Math.floor((x + gap / 2) * weeks / (rect.width + gap));
    const row = Math.floor((y + gap / 2) * 7 / (rect.height + gap));
    const next = column * 7 + row;
    setSelected(next >= 0 && next <= last ? next : null);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      if (active != null) event.preventDefault();
      setSelected(null);
      return;
    }
    const base = active ?? last;
    const targets: Record<string, number> = {
      ArrowLeft: base - 7, ArrowRight: base + 7, ArrowUp: base - 1, ArrowDown: base + 1,
      Home: 0, End: last,
    };
    if (!Object.hasOwn(targets, event.key)) return;
    event.preventDefault();
    setSelected(Math.min(last, Math.max(0, targets[event.key])));
  }

  const label = locale === 'zh'
    ? `Token 活动，最近 ${ACTIVITY_WEEKS} 周。使用方向键查看每日用量。`
    : `Token activity for the last ${ACTIVITY_WEEKS} weeks. Use arrow keys to inspect daily usage.`;
  return (
    <section className="token-activity" ref={section} data-state={state}
      aria-label={locale === 'zh' ? 'Token 活动' : 'Token activity'}
      style={{
        '--weeks': weeks,
        '--heat-cell': `${layout.cellCss}px`,
        '--heat-gap': `${layout.gapCss}px`,
        '--heat-radius': `${layout.radiusCss}px`,
        '--heat-width': `${layout.widthCss}px`,
        '--heat-left': `${marginLeftCss}px`,
        '--heat-y': `${translateYCss}px`,
        '--heat-center': `${centerCss}px`,
      } as CSSProperties}>
      <div
        ref={chart}
        className="token-heat"
        role="group"
        tabIndex={0}
        aria-label={label}
        aria-describedby={day ? readoutId : undefined}
        onPointerMove={onPointerMove}
        onPointerLeave={() => setSelected(null)}
        onKeyDown={onKeyDown}
        onFocus={event => {
          if (event.currentTarget.matches(':focus-visible')) setSelected(last);
        }}
        onBlur={() => setSelected(null)}
      >
        <Series days={days} levels={levels} />
      </div>
      {day ? (
        <div id={readoutId} className="token-readout" role="status" aria-live="polite">
          <span>{dayLabel(locale, day.date)}</span>
          <strong>{formatTokens(day.tokens)}</strong>
          <span className="token-unit">tokens</span>
        </div>
      ) : null}
      <div className="token-months" aria-hidden="true">
        {months.map(month => (
          <span key={`${month.year}-${month.month}`} className="token-month"
            style={month.week >= weeks - 2
              ? { right: 0 }
              : { left: `${month.week * (layout.cell + layout.gap) / layout.width * 100}%` }}>
            {new Intl.DateTimeFormat(dateLocales[locale], { month: 'short' })
              .format(new Date(month.year, month.month - 1, 1))}
          </span>
        ))}
      </div>
    </section>
  );
}

export default memo(TokenActivity);
