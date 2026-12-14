import { memo, useEffect, useId, useRef, useState } from 'react';
import { Database, Minimize2 } from 'lucide-react';
import type { SessionStats } from '@shared/types';
import type { Dict } from '../i18n';
import { formatCost, formatTokens } from '../utils';

// One speed readout: live while streaming, then an eased glide to the average
// of the finished run. Reduced motion slows the glide instead of removing it.
function useSmoothedSpeed(live: number, target: number, running: boolean): number {
  const [display, setDisplay] = useState(running ? live : target);
  const current = useRef(display);
  current.current = display;
  useEffect(() => {
    if (running) {
      setDisplay(live);
      return;
    }
    const from = current.current;
    if (from === target) {
      setDisplay(target);
      return;
    }
    const slow = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duration = slow ? 1200 : 600;
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - k, 3);
      setDisplay(Math.round(from + (target - from) * eased));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [running, live, target]);
  return display;
}

function ContextRing({ percent }: { percent: number }) {
  const clamped = Math.max(0, Math.min(100, percent));
  const r = 5.5;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - clamped / 100);
  const strokeColor =
    clamped >= 88 ? 'var(--err)' : clamped >= 70 ? 'var(--warn)' : 'var(--run)';
  return (
    <svg width="12" height="12" viewBox="0 0 15 15" aria-hidden="true">
      <circle
        cx="7.5"
        cy="7.5"
        r={r}
        fill="none"
        stroke="var(--border-strong)"
        strokeWidth="1.7"
      />
      <circle
        cx="7.5"
        cy="7.5"
        r={r}
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={offset}
        transform="rotate(-90 7.5 7.5)"
      />
    </svg>
  );
}

type UsageBarProps = {
  stats: SessionStats | null;
  tokPerSec?: number;
  avgTokPerSec?: number;
  totalCostAllSessions: number;
  running: boolean;
  dict: Dict;
  onCompact(): void;
  onRefreshStats(): void;
};

const UsageBar = memo(function UsageBar({
  stats,
  tokPerSec,
  avgTokPerSec,
  running,
  dict,
  onCompact,
  onRefreshStats,
}: UsageBarProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const hasData =
    stats !== null &&
    (stats.tokens.total > 0 || stats.userMessages > 0 || stats.toolCalls > 0 || stats.cost > 0);

  useEffect(() => {
    if (!open) return;
    if (!hasData) {
      setOpen(false);
      return;
    }
    const dismissOutside = (event: Event) => {
      if (wrapRef.current && event.target instanceof Node && !wrapRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229 || event.defaultPrevented) return;
      if (event.key === 'Escape' && !document.querySelector('.modal-backdrop')) {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('pointerdown', dismissOutside, true);
    document.addEventListener('focusin', dismissOutside, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside, true);
      document.removeEventListener('focusin', dismissOutside, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open, hasData]);

  const liveSpeed = running && tokPerSec && tokPerSec > 0 ? Math.round(tokPerSec) : null;
  const averageSpeed = Math.round(avgTokPerSec || stats?.avgTokPerSec || 0);
  const displaySpeed = useSmoothedSpeed(liveSpeed ?? 0, averageSpeed, running);
  const speedLabel = running ? dict.usageLiveSpeed : averageSpeed ? dict.usageAvgSpeed : dict.usageThroughput;

  if (!hasData) {
    return displaySpeed ? (
      <span className="composer-usage num" title={speedLabel}>{displaySpeed} tok/s</span>
    ) : null;
  }

  // A single user turn can contain many assistant messages while tools run.
  const total = formatTokens(stats.tokens.total);
  const turns = stats.userMessages;
  const steps = stats.toolCalls;
  const totalIn = stats.tokens.input + stats.tokens.cacheRead + stats.tokens.cacheWrite;
  const cacheHitPct = totalIn > 0 ? Math.round((stats.tokens.cacheRead / totalIn) * 100) : null;
  const ctxPct =
    stats.contextUsage && stats.contextUsage.percent !== null
      ? Math.round(stats.contextUsage.percent)
      : null;
  const ctxTokens = stats.contextUsage?.tokens ?? null;
  const ctxWindow = stats.contextUsage?.contextWindow ?? null;
  const ctxBarClass =
    ctxPct !== null && ctxPct >= 88
      ? 'ctx-fill danger'
      : ctxPct !== null && ctxPct >= 70
        ? 'ctx-fill warn'
        : 'ctx-fill';

  const toggle = () => {
    if (!open) onRefreshStats();
    setOpen((v) => !v);
  };

  const summary = [
    dict.usageTitle,
    `${dict.usageCacheHit} ${cacheHitPct !== null ? `${cacheHitPct}%` : '—'}`,
    ctxPct !== null && `${dict.usageContextWindow} ${ctxPct}%`,
    displaySpeed > 0 && `${speedLabel} ${displaySpeed} tok/s`,
    `${dict.usageThisSession} ${formatCost(stats.cost)}`,
  ].filter(Boolean).join(' · ');

  return (
    <div className="composer-usage" ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        className="usage-trigger num"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={summary}
        aria-haspopup="dialog"
        title={summary}
      >
        <span className="usage-cache" title={dict.usageCacheHit}>
          <Database size={12} aria-hidden="true" />
          <span>{cacheHitPct !== null ? `${cacheHitPct}%` : '—'}</span>
        </span>
        {ctxPct !== null && (
          <span className="usage-context">
            <ContextRing percent={ctxPct} />
            <span>{ctxPct}%</span>
          </span>
        )}
        {displaySpeed > 0 && (
          <span className="usage-speed">
            <svg width="14" height="12" viewBox="0 0 16 14" aria-hidden="true">
              <path d="M2 6v2M5 4v6M8 1.5v11M11 5v4M14 3v8" stroke="currentColor"
                strokeWidth="1.5" strokeLinecap="round" />
            </svg>
            <span>{displaySpeed} <span className="usage-unit">tok/s</span></span>
          </span>
        )}
      </button>
      {open ? (
        <div className="usage-pop" id={panelId} role="dialog" aria-label={dict.usageTitle}>
          {ctxWindow ? (
            <div className="ctx-box">
              <div className="ctx-row">
                <span>{dict.usageContextWindow}</span>
                <button
                  type="button"
                  className="compact-btn"
                  disabled={running}
                  onClick={() => {
                    setOpen(false);
                    onCompact();
                  }}
                >
                  <Minimize2 size={11} />
                  <span>{dict.usageCompactNow}</span>
                </button>
              </div>
              <div className="ctx-main">
                <strong className="ctx-pct num">{ctxPct !== null ? `${ctxPct}%` : '—'}</strong>
                <span className="ctx-tokens num">
                  {ctxTokens !== null ? formatTokens(ctxTokens) : '—'} / {formatTokens(ctxWindow)}
                </span>
              </div>
              <div className="ctx-bar">
                <div className={ctxBarClass} style={{ width: `${Math.min(100, ctxPct ?? 0)}%` }} />
                <i className="ctx-tick" aria-hidden="true" />
              </div>
            </div>
          ) : null}

          <div className="tok-rows num">
            <div className="tok-row">
              <span className="k">{dict.usageTotalTokens}</span>
              <span className="v">{total} <span className="unit">tokens</span></span>
            </div>
            <div className="tok-row">
              <span className="k">{dict.usageInput}</span>
              <span className="v">{formatTokens(stats.tokens.input)}</span>
            </div>
            <div className="tok-row">
              <span className="k">{dict.usageOutput}</span>
              <span className="v">{formatTokens(stats.tokens.output)}</span>
            </div>
            <div className="tok-row">
              <span className="k">{dict.usageCacheRead}</span>
              <span className="v">
                {cacheHitPct !== null && stats.tokens.cacheRead > 0 ? (
                  <span className="hit-pill">{cacheHitPct}%</span>
                ) : null}
                {formatTokens(stats.tokens.cacheRead)}
              </span>
            </div>
          </div>

          <div className="pop-foot num">
            <span>{dict.usageTurnsSteps(turns, steps)}</span>
            {displaySpeed > 0 && <span>{displaySpeed} tok/s</span>}
          </div>
        </div>
      ) : null}
    </div>
  );
});

export default UsageBar;
