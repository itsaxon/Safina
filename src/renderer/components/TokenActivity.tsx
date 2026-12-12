import { memo, useEffect, useId, useMemo, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Bubbles, RefreshCw } from 'lucide-react';
import type { TokenActivity as Activity, TokenSource } from '@shared/types';
import { activityCalendar, activityLevels, localDay } from '@shared/activity-calendar';
import { getPi } from '../api';
import { formatTokens } from '../utils';
import { Dropdown } from './Dropdown';
import BubbleWrap from './BubbleWrap';
import './TokenActivity.css';

const names = { pi: 'pi', codex: 'Codex', claude: 'Claude Code', gemini: 'Gemini CLI' };
const modes = ['daily', 'weekly', 'total'] as const;
type Mode = typeof modes[number];
type Calendar = ReturnType<typeof activityCalendar>;
const empty: Activity = { sources: ['pi'], days: [] };
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function useActivity(source: TokenSource) {
  const [snapshot, setSnapshot] = useState<{ source: TokenSource; data: Activity; today: string }>();
  const [failed, setFailed] = useState(false);
  const [revision, retry] = useState(0);
  useEffect(() => {
    let disposed = false;
    let fetching = false;
    let checked = 0;
    async function refresh() {
      if (fetching || disposed || Date.now() - checked < 5000) return;
      fetching = true;
      try {
        const data = await getPi().tokenActivity?.(source) ?? empty;
        if (disposed) return;
        setSnapshot({ data, source, today: localDay() });
        setFailed(false);
      } catch {
        if (!disposed) setFailed(true);
      } finally {
        checked = Date.now();
        fetching = false;
      }
    }
    setFailed(false);
    void refresh();
    const timer = window.setInterval(() => { if (!document.hidden) void refresh(); }, 60000);
    window.addEventListener('focus', refresh);
    return () => {
      disposed = true;
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [source, revision]);
  const current = snapshot?.source === source ? snapshot : undefined;
  return {
    sources: snapshot?.data.sources ?? empty.sources, data: current?.data ?? empty,
    today: current?.today ?? localDay(), state: failed ? 'error' : current ? 'ready' : 'loading',
    retry: () => retry(n => n + 1),
  };
}

// Keep the calendar out of the pointer-move render path.
const Series = memo(function Series({ mode, calendar }: { mode: Mode; calendar: Calendar }) {
  const gradient = useId();
  const { days, weeks, before, total, currentDay } = calendar;
  if (mode === 'daily') {
    const levels = activityLevels(days);
    return <span className="activity-daily">
      {Array.from({ length: weeks.length * 7 }, (_, slot) => {
        const index = slot - calendar.start;
        const day = days[index];
        if (!day) return <span key={slot} className="activity-padding" aria-hidden="true" />;
        return <span key={day.date} className="activity-day" data-date={day.date} data-tokens={day.tokens}
          data-level={levels[index]} data-current={index === currentDay || undefined} />;
      })}
    </span>;
  }
  if (mode === 'weekly') {
    const peak = Math.max(1, ...weeks.map(week => week.tokens));
    return <span className="activity-weekly">
      {weeks.map(week => (
        <span key={week.from} className="activity-week" data-tokens={week.tokens}
          style={{ '--amount': week.tokens / peak } as CSSProperties} />
      ))}
    </span>;
  }
  // Fit the year's change, preserving the all-time balance for labels and hover.
  const end = currentDay < 0 ? days.length - 1 : currentDay;
  const points = days.slice(0, end + 1).map(({ total: value }, index) =>
    `${(index + 1) / days.length * 1000},${97 - (value - before) / Math.max(1, total - before) * 93}`);
  const path = 'M0,97 L' + points.join(' ');
  return <span className="activity-total">
    <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity=".26" />
          <stop offset="1" stopColor="currentColor" stopOpacity=".02" />
        </linearGradient>
      </defs>
      <path fill={`url(#${gradient})`} d={path + ' V100 H0 Z'} />
      <path fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"
        vectorEffect="non-scaling-stroke" d={path} />
    </svg>
  </span>;
});

function Chart({ calendar, mode, zh, open }: {
  calendar: Calendar; mode: Mode; zh: boolean; open: () => void;
}) {
  const [index, setIndex] = useState<number | null>(null);
  const { weeks, days, start, currentDay, currentWeek } = calendar;
  const daily = mode === 'daily';
  const weekly = mode === 'weekly';
  const last = weekly ? (currentWeek < 0 ? weeks.length - 1 : currentWeek)
    : (currentDay < 0 ? days.length - 1 : currentDay);
  const column = index == null ? 0 : weekly ? index : Math.floor((index + start) / 7);
  const row = daily && index != null ? (index + start) % 7 : 0;
  const pos = !daily && !weekly ? ((index ?? 0) + 1) / days.length : (column + .5) / weeks.length;
  const dateLabel = (day: string) => zh ? Number(day.slice(5, 7)) + '月' + Number(day.slice(-2)) + '日' : day.slice(5);
  let tip = '';
  if (index != null && index <= last) {
    const week = weeks[index];
    const day = days[index];
    const date = weekly ? dateLabel(week.from) + ' – ' + dateLabel(week.to) : dateLabel(day.date);
    const value = weekly ? week.tokens : daily ? day.tokens : day.total;
    tip = date + ' · ' + value.toLocaleString(zh ? 'zh-CN' : 'en-US') + ' tokens';
  }
  function move(event: KeyboardEvent<HTMLButtonElement>) {
    const jump = daily ? 7 : 1;
    const delta = { ArrowLeft: -jump, ArrowRight: jump, ArrowUp: -1, ArrowDown: 1 };
    if (!(event.key in delta)) return;
    event.preventDefault();
    setIndex(Math.min(last, Math.max(0, (index ?? last) + delta[event.key as keyof typeof delta])));
  }
  return <button type="button" className="activity-chart"
    aria-label={zh ? '捏泡泡，方向键查看用量' : 'Pop bubbles, arrow keys to explore usage'}
    onClick={() => { setIndex(null); open(); }} onKeyDown={move}
    onPointerLeave={() => setIndex(null)} onBlur={() => setIndex(null)}
    style={{ '--weeks': weeks.length, '--pos': pos, '--row': row } as CSSProperties}
    onPointerMove={event => {
      const rect = event.currentTarget.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width;
      const y = (event.clientY - rect.top) / rect.height;
      const col = Math.floor(x * weeks.length);
      const next = daily ? col * 7 + Math.floor(y * 7) - start : weekly ? col : Math.floor(x * days.length);
      setIndex(next >= 0 && next <= last ? next : null);
    }}>
    <Series mode={mode} calendar={calendar} />
    {tip && <span className="activity-marker" aria-hidden="true" />}
    <span role="status" className="activity-tooltip">{tip}</span>
  </button>;
}

function TokenActivity({ zh }: { zh: boolean }) {
  const [source, setSource] = useState<TokenSource>('pi');
  const [mode, setMode] = useState<Mode>('daily');
  const [selectedYear, setYear] = useState<number>();
  const [playing, setPlaying] = useState(false);
  const { sources, data, today, state, retry } = useActivity(source);
  const now = Number(today.slice(0, 4));
  const years = useMemo(() => [...new Set([now, ...data.days.map(d => Number(d.date.slice(0, 4)))])]
    .filter(year => year <= now).sort((a, b) => b - a), [data, now]);
  const year = selectedYear && years.includes(selectedYear) ? selectedYear : now;
  const calendar = useMemo(() => activityCalendar(data.days, year, today), [data, year, today]);
  const { currentDay, currentWeek, days, weeks, total, before } = calendar;
  const labels = zh ? ['每天', '每周', '累计总量'] : ['Daily', 'Weekly', 'All time'];
  const title = zh ? 'Token 活动' : 'Token activity';
  const play = zh ? '捏泡泡' : 'Pop bubbles';
  const amount = mode === 'total' ? total : year !== now ? total - before :
    mode === 'weekly' ? weeks[currentWeek].tokens : days[currentDay].tokens;
  const period = mode === 'total' ? (zh ? '累计' : 'Total') : year !== now ? (zh ? '全年' : 'Year') :
    mode === 'weekly' ? (zh ? '本周' : 'This week') : (zh ? '今日' : 'Today');
  return (
    <section className="token-activity" aria-label={title} data-source={source} data-mode={mode} data-state={state}>
      <div className="activity-header">
        <span className="activity-title">{title}</span>
        <Dropdown label={zh ? '本机智能体' : 'Local agent'} minWidth={152} className="activity-source"
          options={sources.map(value => ({ value, label: names[value] }))}
          value={source} onChange={value => { setYear(undefined); setSource(value); }} />
        {years.length > 1 && <Dropdown label={zh ? '年份' : 'Year'} minWidth={100} className="activity-year"
          options={years.map(n => ({ value: String(n), label: String(n) }))}
          value={String(year)} onChange={value => setYear(Number(value))} />}
        {state === 'error' || data.partial ? (
          <button className="activity-retry" type="button" onClick={retry}
            title={zh ? '重新读取' : 'Retry'}>
            <RefreshCw size={12} />{state === 'error' ? zh ? '重试' : 'Retry' : zh ? '部分数据' : 'Partial'}
          </button>
        ) : <span className="activity-number" data-tokens={amount}
          title={state === 'ready' ? period + ' ' + amount.toLocaleString() + ' tokens' : undefined}>
          {state === 'loading' ? '…' : period + ' ' + formatTokens(amount)}
        </span>}
        <div className="activity-modes" role="group" aria-label={zh ? '统计方式' : 'View'}>
          {modes.map((value, i) => <button key={value} type="button" data-mode={value}
            aria-pressed={mode === value} onClick={() => setMode(value)}>{labels[i]}</button>)}
        </div>
        <button className="activity-play" type="button" aria-label={play} title={play}
          onClick={() => setPlaying(true)}><Bubbles size={16} strokeWidth={1.65} /></button>
      </div>
      <Chart key={source + year + mode} mode={mode} calendar={calendar} zh={zh} open={() => setPlaying(true)} />
      <div className="activity-months" aria-hidden="true">
        {calendar.months.map((week, i) => <span key={i}
          style={{ left: (mode === 'total' ? i / 12 : week / weeks.length) * 100 + '%' }}>
          {zh ? i + 1 + '月' : months[i]}
        </span>)}
      </div>
      {playing && <BubbleWrap zh={zh} onClose={() => setPlaying(false)} />}
    </section>
  );
}

export default memo(TokenActivity);
