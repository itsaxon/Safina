import { memo, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronRight,
  Clock,
  Copy,
  FileCode2,
  FilePlus2,
  FileText,
  Lightbulb,
  Loader2,
  Pencil,
  Search,
  Terminal,
  Wrench,
} from 'lucide-react';
import type { ToolCall } from '@shared/types';
import { localizeNotice, MESSAGES, type Dict } from '../i18n';
import type { ProcessStep } from '../transcript';
import './WorkTimeline.css';
import {
  basename,
  computeEditDiff,
  extractEditPair,
  extractInputPath,
  prettyValue,
  safeText,
  summarizeInput,
} from '../utils';

type ToolCategory = 'read' | 'search' | 'edit' | 'write' | 'bash' | 'other';
type ToolStatus = 'pending' | 'running' | 'ok' | 'error';

function classifyTool(name: string): ToolCategory {
  const n = name.toLowerCase();
  if (n === 'read' || n.includes('read_file') || n.includes('view_file')) return 'read';
  if (
    n === 'grep' ||
    n === 'glob' ||
    n === 'find' ||
    n === 'ls' ||
    n.includes('search') ||
    n.includes('list')
  ) {
    return 'search';
  }
  if (n === 'edit' || n.includes('edit') || n.includes('patch') || n.includes('replace')) {
    return 'edit';
  }
  if (n === 'write' || n.includes('write_file') || n.includes('create')) return 'write';
  if (
    n === 'bash' ||
    n === 'shell' ||
    n === 'exec' ||
    n.includes('command') ||
    n.includes('terminal')
  ) {
    return 'bash';
  }
  return 'other';
}

function resolveStatus(call: ToolCall): ToolStatus {
  if (
    call.status === 'pending' ||
    call.status === 'running' ||
    call.status === 'ok' ||
    call.status === 'error'
  ) {
    return call.status;
  }
  if (call.error) return 'error';
  if (call.output) return 'ok';
  return 'pending';
}

function categoryVerb(cat: ToolCategory, fallbackName: string, dict: Dict): string {
  switch (cat) {
    case 'read':
      return dict.toolRead;
    case 'search':
      return dict.toolSearch;
    case 'edit':
      return dict.toolEdit;
    case 'write':
      return dict.toolWrite;
    case 'bash':
      return dict.toolBash;
    default:
      return fallbackName || dict.toolGeneric;
  }
}

function shortToolTarget(call: ToolCall, cat: ToolCategory): { display: string; full: string } {
  const filePath = extractInputPath(call.input);
  if (filePath) {
    return { display: basename(filePath) || filePath, full: filePath };
  }
  const summary = summarizeInput(call.input);
  if (cat === 'bash' && summary.length > 64) {
    return { display: `${summary.slice(0, 63).trimEnd()}…`, full: summary };
  }
  return { display: summary, full: summary };
}

function CategoryIcon({ cat, status }: { cat: ToolCategory; status: ToolStatus }) {
  if (status === 'running' || status === 'pending') {
    return <Loader2 size={12} className="spin" />;
  }
  if (status === 'error') {
    return <AlertCircle size={12} />;
  }
  switch (cat) {
    case 'read':
      return <FileText size={12} />;
    case 'search':
      return <Search size={12} />;
    case 'edit':
      return <Pencil size={12} />;
    case 'write':
      return <FilePlus2 size={12} />;
    case 'bash':
      return <Terminal size={12} />;
    default:
      return <Wrench size={12} />;
  }
}

function buildProcessSummary(steps: ProcessStep[], dict: Dict): string {
  const isEn = dict === MESSAGES.en;

  // Active live state takes priority with a crisp 1-line description
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const step = steps[i];
    if (step.kind === 'tool') {
      const st = resolveStatus(step.call);
      if (st === 'running' || st === 'pending') {
        const cat = classifyTool(step.call.name);
        const target = shortToolTarget(step.call, cat).display;
        const verb = categoryVerb(cat, step.call.name, dict);
        if (target) {
          const suffix = target.endsWith('…') ? '' : '…';
          return isEn ? `${verb} ${target}${suffix}` : `正在${verb} ${target}${suffix}`;
        }
        return dict.summaryRunning(step.call.name || 'tool');
      }
    } else if (step.kind === 'thinking' && step.streaming) {
      return dict.thinkingInProgress;
    }
  }

  let hasThinking = false;
  let totalThinkMs = 0;
  const counts: Record<ToolCategory, number> = {
    read: 0,
    search: 0,
    edit: 0,
    write: 0,
    bash: 0,
    other: 0,
  };
  let totalTools = 0;

  for (const step of steps) {
    if (step.kind === 'thinking') {
      hasThinking = true;
      if (step.thinkingMs && step.thinkingMs > 0) totalThinkMs += step.thinkingMs;
    } else if (step.kind === 'tool') {
      counts[classifyTool(step.call.name)] += 1;
      totalTools += 1;
    }
  }

  const toolParts: string[] = [];
  if (counts.read) toolParts.push(dict.summaryRead(counts.read));
  if (counts.search) toolParts.push(dict.summarySearch(counts.search));
  if (counts.edit) toolParts.push(dict.summaryEdit(counts.edit));
  if (counts.write) toolParts.push(dict.summaryWrite(counts.write));
  if (counts.bash) toolParts.push(dict.summaryBash(counts.bash));
  if (counts.other) toolParts.push(dict.summaryOther(counts.other));

  const thinkSec = totalThinkMs > 0 ? Math.max(1, Math.round(totalThinkMs / 1000)) : 0;
  const segments: string[] = [];
  if (hasThinking) {
    if (thinkSec > 0) {
      segments.push(dict.thoughtDone(thinkSec));
    } else if (totalTools === 0) {
      segments.push(dict.thoughtDone(0));
    }
  }
  if (toolParts.length > 0) {
    segments.push(toolParts.join(isEn ? ', ' : '、'));
  }

  return segments.join(' · ') || dict.thoughtDone(0);
}

const ThinkingSubStep = memo(function ThinkingSubStep({
  text,
  streaming,
  thinkingMs,
  dict,
}: {
  text: string;
  streaming?: boolean;
  thinkingMs?: number;
  dict: Dict;
}) {
  const [open, setOpen] = useState(false);
  const sec = thinkingMs ? Math.max(1, Math.round(thinkingMs / 1000)) : 0;
  const label = streaming ? dict.thinkingInProgress : dict.thoughtDone(sec);

  return (
    <div className="wstep-wrap">
      <button
        type="button"
        className="wstep wstep-think"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span className={`wstep-ico${streaming ? ' is-live' : ''}`}>
          {streaming ? <Loader2 size={12} className="spin" /> : <Lightbulb size={12} />}
        </span>
        <span className="wstep-arg wstep-think-label">{label}</span>
        {text ? (
          <ChevronRight size={11.5} className={`wstep-sub-chev${open ? ' is-open' : ''}`} />
        ) : null}
      </button>
      {open && text ? <div className="thinking-body thinking-body-nested">{text}</div> : null}
    </div>
  );
});

const ToolStep = memo(function ToolStep({ call, dict }: { call: ToolCall; dict: Dict }) {
  const cat = classifyTool(call.name);
  const status = resolveStatus(call);
  const editPair = useMemo(
    () => (cat === 'edit' ? extractEditPair(call.input) : null),
    [cat, call.input],
  );
  const diff = useMemo(
    () => (editPair ? computeEditDiff(editPair.oldText, editPair.newText) : null),
    [editPair],
  );
  // Always start collapsed so expanded work timeline remains clean and scannable
  const [stepOpen, setStepOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const filePath = extractInputPath(call.input);
  const target = shortToolTarget(call, cat);
  const output = typeof call.output === 'string' ? call.output : safeText(call.output);
  const inputPretty = stepOpen && !diff ? prettyValue(call.input) : '';
  const error = status === 'error' ? safeText(call.error) || output : '';
  const lineCount =
    cat === 'read' && output ? output.replace(/\r\n/g, '\n').split('\n').length : null;

  const copyDiff = () => {
    if (!editPair) return;
    void navigator.clipboard?.writeText(editPair.newText).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div className="wstep-wrap">
      <button
        type="button"
        className="wstep"
        onClick={() => setStepOpen((v) => !v)}
        aria-expanded={stepOpen}
        title={target.full || call.name}
      >
        <span className={`wstep-ico ${status}`}>
          <CategoryIcon cat={cat} status={status} />
        </span>
        <span className="wstep-verb">{categoryVerb(cat, call.name, dict)}</span>
        {target.display ? <span className="wstep-arg">{target.display}</span> : null}
        <span className="wstep-rt num">
          {status === 'error' ? (
            <span className="wstep-error-label">{dict.statusError}</span>
          ) : diff ? (
            <>
              {diff.added > 0 ? <span className="diff-plus">+{diff.added}</span> : null}
              {diff.removed > 0 ? <span className="diff-minus">−{diff.removed}</span> : null}
            </>
          ) : lineCount !== null ? (
            <span>{dict.linesCount(lineCount)}</span>
          ) : status === 'ok' ? (
            <Check size={11.5} />
          ) : null}
        </span>
        <ChevronRight size={11.5} className={`wstep-sub-chev${stepOpen ? ' is-open' : ''}`} />
      </button>

      {stepOpen && diff ? (
        <div className="diff-box">
          <div className="diff-top">
            <FileCode2 size={12} />
            <span className="mono">{basename(filePath) || filePath || call.name}</span>
            <span className="sp" />
            <button
              type="button"
              className="icon-btn sm"
              onClick={copyDiff}
              title={copied ? dict.copied : dict.copy}
              aria-label={copied ? dict.copied : dict.copy}
            >
              {copied ? <Check size={11} /> : <Copy size={11} />}
            </button>
          </div>
          <pre className="diff-pre">
            {diff.lines.map((line, index) => (
              <div key={index} className={`diff-ln ${line.type}`}>
                <span className="diff-sg">
                  {line.type === 'add' ? '+' : line.type === 'del' ? '−' : ' '}
                </span>
                <span>{line.text || ' '}</span>
              </div>
            ))}
          </pre>
        </div>
      ) : null}

      {stepOpen && (!diff || error) ? (
        <div className="tool-pane">
          {inputPretty ? (
            <div className="tool-pane-section">
              <div className="tool-pane-label">{dict.toolInput}</div>
              <pre>{inputPretty}</pre>
            </div>
          ) : null}
          {error ? (
            <div className="tool-pane-section">
              <div className="tool-pane-label wstep-error-label">{dict.statusError}</div>
              <pre>{error === 'Tool execution failed' ? localizeNotice(error, dict) : error}</pre>
            </div>
          ) : null}
          {output && output !== error ? (
            <div className="tool-pane-section">
              <div className="tool-pane-label">{dict.toolOutput}</div>
              <pre>{output}</pre>
            </div>
          ) : null}
          {!inputPretty && !output && !error ? (
            <div className="tool-pane-section">
              <div className="tool-pane-label">{dict.toolNoDetails}</div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
});

type WorkTimelineProps = {
  steps: ProcessStep[];
  dict: Dict;
  onInspect(): void;
  durationMs?: number;
  streaming?: boolean;
};

// Wall-clock turn length, shown alone once the answer has finished.
function formatDuration(ms: number): string {
  const total = Math.max(1, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${s}s`;
  return `${s}s`;
}

// Text deltas in the answer do not change completed timeline steps.
function sameTimeline(prev: WorkTimelineProps, next: WorkTimelineProps): boolean {
  if (prev.dict !== next.dict || prev.onInspect !== next.onInspect) return false;
  if (prev.durationMs !== next.durationMs || prev.streaming !== next.streaming) return false;
  if (prev.steps.length !== next.steps.length) return false;
  return prev.steps.every((a, index) => {
    const b = next.steps[index];
    if (a.key !== b.key) return false;
    if (a.kind === 'tool') return b.kind === 'tool' && a.call === b.call;
    if (a.kind === 'progress') return b.kind === 'progress' && a.text === b.text;
    return b.kind === 'thinking' && a.text === b.text &&
      a.streaming === b.streaming && a.thinkingMs === b.thinkingMs;
  });
}

const WorkTimeline = memo(function WorkTimeline({ steps, dict, onInspect, durationMs, streaming }: WorkTimelineProps) {
  const [expanded, setExpanded] = useState(false);
  const summary = buildProcessSummary(steps, dict);
  const only = steps.length === 1 && steps[0].kind === 'thinking' ? steps[0] : null;
  const isRunning = steps.some((step) => {
    if (step.kind === 'thinking') return step.streaming;
    if (step.kind !== 'tool') return false;
    const status = resolveStatus(step.call);
    return status === 'running' || status === 'pending';
  });
  const failed = steps.filter((step) =>
    step.kind === 'tool' && resolveStatus(step.call) === 'error',
  ).length;
  const done = !streaming && durationMs !== undefined && durationMs > 0;
  const label = done ? dict.turnDuration(formatDuration(durationMs)) : summary;

  return (
    <div className="work-group" onClickCapture={onInspect}>
      <button
        type="button"
        className={`work-toggle${isRunning && !done ? ' is-live' : ''}`}
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        title={label}
      >
        {done ? (
          <Clock size={13} className="work-ico-muted" />
        ) : isRunning ? (
          <Loader2 size={13} className="spin work-ico-live" />
        ) : only ? (
          <Lightbulb size={13} className="work-ico-muted" />
        ) : (
          <Wrench size={13} className="work-ico-muted" />
        )}
        <span className="work-summary-text">{label}</span>
        {failed > 0 && !done ? (
          <span className="work-errors">
            <AlertCircle size={12} />
            {dict.toolErrors(failed)}
          </span>
        ) : null}
        <ChevronRight size={12.5} className={`work-chev${expanded ? ' is-open' : ''}`} />
      </button>

      {expanded && only?.text ? <div className="thinking-body">{only.text}</div> : null}
      {expanded && !only ? (
        <div className="work-spine">
          {steps.map((step) => {
            if (step.kind === 'progress') {
              return <div key={step.key} className="work-progress">{step.text}</div>;
            }
            if (step.kind === 'tool') {
              return <ToolStep key={step.key} call={step.call} dict={dict} />;
            }
            return (
              <ThinkingSubStep
                key={step.key}
                text={step.text}
                streaming={step.streaming}
                thinkingMs={step.thinkingMs}
                dict={dict}
              />
            );
          })}
        </div>
      ) : null}
    </div>
  );
}, sameTimeline);

export default WorkTimeline;
