import {
  memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState,
  type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent,
} from 'react';
import type { TokenActivity as Activity } from '@shared/types';
import { activityCalendar, activityLevels, localDay } from '@shared/activity-calendar';
import type { Locale } from '../i18n';
import { getPi } from '../api';
import { formatTokens } from '../utils';
import './TokenActivity.css';

type Calendar = ReturnType<typeof activityCalendar>;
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

// Keep the calendar out of the pointer-move render path.
const Series = memo(function Series({
  days, levels, start, weeks,
}: { days: Calendar['days']; levels: number[]; start: number; weeks: number }) {
  return <>
    {Array.from({ length: weeks * 7 }, (_, slot) => {
      const index = slot - start;
      const day = days[index];
      if (!day) return <span key={slot} className="token-heat-cell is-pad" aria-hidden="true" />;
      return <span key={day.date} className="token-heat-cell" data-date={day.date}
        data-tokens={day.tokens} data-level={levels[index]} aria-hidden="true" />;
    })}
  </>;
});

function TokenActivity({ locale }: { locale: Locale }) {
  const { data, today, state } = useActivity();
  const year = Number(today.slice(0, 4));
  const calendar = useMemo(() => activityCalendar(data.days, year, today), [data, year, today]);
  const levels = useMemo(() => activityLevels(calendar.days), [calendar.days]);
  const { days, weeks, start, currentDay, months } = calendar;
  const last = currentDay < 0 ? days.length - 1 : currentDay;
  const [selected, setSelected] = useState<number | null>(null);
  const active = selected != null && selected <= last ? selected : null;
  const day = active != null ? days[active] : null;
  const chart = useRef<HTMLDivElement>(null);
  const readoutId = useId();
  const monthLabels = useMemo(
    () => Array.from({ length: 12 }, (_, month) =>
      new Intl.DateTimeFormat(dateLocales[locale], { month: 'short' })
        .format(new Date(year, month, 1))),
    [locale, year],
  );

  // Mark the existing cell without rebuilding every column on pointer moves.
  useLayoutEffect(() => {
    if (active === null) return;
    const point = chart.current?.children[active + start] as HTMLElement | undefined;
    if (!point) return;
    point.setAttribute('data-active', 'true');
    return () => { point.removeAttribute('data-active'); };
  }, [active, start, days]);

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const host = chart.current;
    if (!host) return;
    const rect = host.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const gap = parseFloat(getComputedStyle(host).columnGap) || 0;
    const column = Math.floor((x + gap / 2) * weeks.length / (rect.width + gap));
    const row = Math.floor((y + gap / 2) * 7 / (rect.height + gap));
    const next = column * 7 + row - start;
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
    ? `Token 活动，${year} 年。使用方向键查看每日用量。`
    : `Token activity for ${year}. Use arrow keys to inspect daily usage.`;
  return (
    <section className="token-activity" data-state={state}
      aria-label={locale === 'zh' ? 'Token 活动' : 'Token activity'}>
      <div
        ref={chart}
        className="token-heat"
        role="group"
        tabIndex={0}
        aria-label={label}
        aria-describedby={day ? readoutId : undefined}
        style={{ '--weeks': weeks.length } as CSSProperties}
        onPointerMove={onPointerMove}
        onPointerLeave={() => setSelected(null)}
        onKeyDown={onKeyDown}
        onFocus={event => {
          if (event.currentTarget.matches(':focus-visible')) setSelected(last);
        }}
        onBlur={() => setSelected(null)}
      >
        <Series days={days} levels={levels} start={start} weeks={weeks.length} />
      </div>
      {day ? (
        <div id={readoutId} className="token-readout" role="status" aria-live="polite">
          <span>{dayLabel(locale, day.date)}</span>
          <strong>{formatTokens(day.tokens)}</strong>
          <span className="token-unit">tokens</span>
        </div>
      ) : null}
      <div className="token-months" aria-hidden="true">
        {months.map((week, month) => (
          <span key={month} className="token-month"
            style={{ left: `${week / weeks.length * 100}%` }}>
            {monthLabels[month]}
          </span>
        ))}
      </div>
    </section>
  );
}

export default memo(TokenActivity);
