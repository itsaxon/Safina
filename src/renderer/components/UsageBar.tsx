import { memo, useEffect, useRef, useState } from 'react';
import { Database, Gauge, Minimize2 } from 'lucide-react';
import type { SessionStats } from '@shared/types';
import type { Dict } from '../i18n';
import { formatCost, formatTokens } from '../utils';

function ContextRing({ percent }: { percent: number }) {
  const clamped = Math.max(0, Math.min(100, percent));
  const r = 5.5;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - clamped / 100);
  const strokeColor =
    clamped >= 88 ? 'var(--err)' : clamped >= 70 ? 'var(--warn)' : 'var(--text-1)';
  return (
    <svg width="14" height="14" viewBox="0 0 15 15" aria-hidden="true">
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
  totalCostAllSessions,
  running,
  dict,
  onCompact,
  onRefreshStats,
}: UsageBarProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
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
      }
    };
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const liveSpeed = running && tokPerSec && tokPerSec > 0 ? Math.round(tokPerSec) : null;
  const averageSpeed = Math.round(avgTokPerSec || stats?.avgTokPerSec || 0);
  const displaySpeed = liveSpeed || averageSpeed || Math.round(tokPerSec || 0);
  const speedLabel = liveSpeed ? dict.usageLiveSpeed : averageSpeed ? dict.usageAvgSpeed : dict.usageThroughput;

  const hasData =
    stats !== null &&
    (stats.tokens.total > 0 || stats.userMessages > 0 || stats.toolCalls > 0 || stats.cost > 0);

  if (!hasData) {
    return (
      <div className="usage-strip num">
        <span className="usage-quiet">
          {displaySpeed ? `${displaySpeed} tok/s` : dict.usageUnavailable}
        </span>
      </div>
    );
  }

  // A single user turn can contain many assistant messages while tools run.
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

  return (
    <div className="composer-usage" ref={wrapRef}>
      {open ? (
        <div className="usage-pop" role="dialog" aria-label={dict.usageTitle}>
          <div className="pop-head">
            <span className="pop-title">{dict.usageTitle}</span>
            <span className="pop-sub num">{dict.usageTurnsSteps(turns, steps)}</span>
          </div>

          {ctxWindow ? (
            <div className="ctx-box">
              <div className="ctx-row">
                <span>{dict.usageContextWindow}</span>
                <span className="num">
                  <strong>{ctxTokens !== null ? formatTokens(ctxTokens) : '—'}</strong>
                  {` / ${formatTokens(ctxWindow)}`}
                  {ctxPct !== null ? ` · ${ctxPct}%` : ''}
                </span>
              </div>
              <div className="ctx-bar">
                <div className={ctxBarClass} style={{ width: `${Math.min(100, ctxPct ?? 0)}%` }} />
              </div>
              <div className="ctx-foot">
                <span>{dict.usageContextAutoHint}</span>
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
            </div>
          ) : null}

          <div className="tok-grid num">
            <div className="tok-cell">
              <span className="k">{dict.usageInput}</span>
              <span className="v">{formatTokens(stats.tokens.input)}</span>
            </div>
            <div className="tok-cell">
              <span className="k">{dict.usageOutput}</span>
              <span className="v">{formatTokens(stats.tokens.output)}</span>
            </div>
            <div className="tok-cell">
              <span className="k">{dict.usageCacheRead}</span>
              <span className="v">
                {formatTokens(stats.tokens.cacheRead)}
                {cacheHitPct !== null && stats.tokens.cacheRead > 0 ? (
                  <span className="sub">{cacheHitPct}%</span>
                ) : null}
              </span>
            </div>
            <div className="tok-cell">
              <span className="k">{dict.usageCacheWrite}</span>
              <span className="v">{formatTokens(stats.tokens.cacheWrite)}</span>
            </div>
          </div>

          <div className="pop-foot num">
            <span>
              {displaySpeed ? (
                <>
                  {speedLabel}{' '}
                  <strong>{displaySpeed} tok/s</strong>
                  {liveSpeed && averageSpeed > 0 && averageSpeed !== displaySpeed ? (
                    <>
                      {' · '}
                      {dict.usageAvgSpeed} <strong>{averageSpeed} tok/s</strong>
                    </>
                  ) : null}
                </>
              ) : (
                <>
                  {dict.usageTotal} <strong>{formatTokens(stats.tokens.total)}</strong>
                </>
              )}
            </span>
            <span>
              {dict.usageThisSession} <strong>{formatCost(stats.cost)}</strong>
              {totalCostAllSessions > stats.cost ? (
                <>
                  {' · '}
                  {dict.usageAllSessions} <strong>{formatCost(totalCostAllSessions)}</strong>
                </>
              ) : null}
            </span>
          </div>
        </div>
      ) : null}

      <div className="usage-strip num">
        <button
          type="button"
          className={`usage-trigger${open ? ' open' : ''}`}
          onClick={toggle}
          aria-expanded={open}
          aria-label={dict.usageTitle}
          aria-haspopup="dialog"
          title={dict.usageTitle}
        >
          <span className="u-seg">
            <Database size={11} />
            <span>{formatTokens(stats.tokens.total)}</span>
          </span>
          {ctxPct !== null ? (
            <>
              <span className="u-div" aria-hidden="true" />
              <span className="u-seg" title={dict.usageContextWindow}>
                <ContextRing percent={ctxPct} />
                <span className="u-hi">{ctxPct}%</span>
              </span>
            </>
          ) : null}
          {displaySpeed ? (
            <>
              <span className="u-div" aria-hidden="true" />
              <span className="u-seg" title={speedLabel}>
                <Gauge size={11} />
                <span>{displaySpeed} tok/s</span>
              </span>
            </>
          ) : null}
          {stats.cost > 0 ? (
            <>
              <span className="u-div" aria-hidden="true" />
              <span className="u-seg">
                <span className="u-hi">{formatCost(stats.cost)}</span>
              </span>
            </>
          ) : null}
        </button>
      </div>
    </div>
  );
});

export default UsageBar;
