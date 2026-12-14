import type { ToolCall, TranscriptItem, TurnStats } from '@shared/types';

type Message = Extract<TranscriptItem, { kind: 'message' }>;
type ReplyItem = Exclude<TranscriptItem, { kind: 'notice' }>;

export type ProcessStep =
  | { kind: 'thinking'; key: string; text: string; streaming?: boolean; thinkingMs?: number }
  | { kind: 'progress'; key: string; text: string }
  | { kind: 'tool'; key: string; call: ToolCall };

export type RenderEntry =
  | { kind: 'item'; item: Exclude<TranscriptItem, { kind: 'tool' }> }
  | {
      kind: 'reply';
      key: string;
      steps: ProcessStep[];
      text: string;
      timestamp?: number;
      turnStats?: TurnStats;
      streaming: boolean;
    };

// Older snapshots can contain measured counts and durations without a precomputed rate.
export function turnSpeed(stats?: TurnStats): number | undefined {
  if (!stats) return;
  const { tokPerSec, outputTokens, durationMs } = stats;
  if (tokPerSec && tokPerSec > 0 && Number.isFinite(tokPerSec)) return tokPerSec;
  if (outputTokens && durationMs && outputTokens > 0 && durationMs > 0) {
    const rate = (outputTokens * 1000) / durationMs;
    if (Number.isFinite(rate) && rate > 0) return rate;
  }
}

// pi reports usage per assistant message, including the messages that request tools.
function combineStats(stats: TurnStats[]): TurnStats | undefined {
  if (stats.length < 2) return stats[0];
  const total: TurnStats = {};
  let timedTokens = 0;
  let timedMs = 0;
  for (const part of stats) {
    if (part.model) total.model = part.model;
    for (const key of ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cost'] as const) {
      if (part[key]) total[key] = (total[key] ?? 0) + part[key];
    }
    if (part.outputTokens && part.durationMs && part.outputTokens > 0 && part.durationMs > 0 &&
        Number.isFinite(part.outputTokens) && Number.isFinite(part.durationMs)) {
      timedTokens += part.outputTokens;
      timedMs += part.durationMs;
    }
  }
  // Keep durations paired with counts. A time from one request and an
  // output count from another must never produce a synthetic speed.
  if (timedMs > 0) total.durationMs = timedMs;
  const rate = timedMs > 0 ? (timedTokens * 1000) / timedMs : turnSpeed(stats.at(-1));
  if (rate) total.tokPerSec = rate;
  // cachePercent includes cache writes, unavailable here. Don't show the last
  // request's hit rate as the hit rate for the whole turn.
  return total;
}

function hasText(item: ReplyItem): item is Message {
  return item.kind === 'message' && Boolean(item.text.trim());
}

// Preambles lead into tool calls with a colon; the timeline shows them as
// complete sentences instead of a dangling colon.
function completeSentence(text: string): string {
  const trimmed = text.trimEnd();
  if (!/[：:]$/.test(trimmed)) return trimmed;
  const body = trimmed.slice(0, -1).trimEnd();
  return body + (/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(body) ? '。' : '.');
}

function buildReply(items: ReplyItem[], active: boolean): RenderEntry {
  const steps: ProcessStep[] = [];
  const paragraphs: string[] = [];
  const stats: TurnStats[] = [];
  let lastText = items.length - 1;
  while (lastText >= 0 && !hasText(items[lastText])) lastText -= 1;

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (item.kind === 'tool') {
      steps.push({ kind: 'tool', key: `tool-${item.seq}`, call: item.call });
      continue;
    }
    if (!active && item.turnStats) stats.push(item.turnStats);
    if (item.thinking || item.thinkingStreaming) {
      steps.push({
        kind: 'thinking',
        key: `think-${item.seq}`,
        text: item.thinking ?? '',
        streaming: item.thinkingStreaming,
        thinkingMs: item.thinkingMs,
      });
    }
    if (!hasText(item)) continue;
    // Fold single-line tool preambles into the timeline. While the turn is
    // running this happens immediately so a dangling colon never shows as
    // provisional answer text; after a stop without an answer the last
    // preamble stays visible as the only output of the turn.
    if ((active || i < lastText) && items[i + 1]?.kind === 'tool' &&
        !/[\r\n]/.test(item.text.trim()) && !/^(?: {4}|\t|`{3}|~{3})/.test(item.text)) {
      steps.push({ kind: 'progress', key: `progress-${item.seq}`, text: completeSentence(item.text) });
    } else {
      const shown = completeSentence(item.text);
      if (paragraphs.at(-1) !== shown) paragraphs.push(shown);
    }
  }
  const latest = items[lastText];
  return {
    kind: 'reply',
    key: `reply-${items[0].seq}`,
    steps,
    text: paragraphs.join('\n\n'),
    timestamp: latest?.kind === 'message' ? latest.timestamp : undefined,
    turnStats: combineStats(stats),
    streaming: active || (latest?.kind === 'message' && Boolean(latest.streaming)),
  };
}

/** Preserve the raw sequence for editing/forking. Only the display groups a
 * run of assistant messages and tool results into one answer per user turn. */
export function groupTranscript(items: TranscriptItem[], active = false): RenderEntry[] {
  const entries: RenderEntry[] = [];
  let reply: ReplyItem[] = [];
  let replyIndex = 0;
  let lastNotice = '';

  const flush = (running: boolean) => {
    if (!reply.length) return;
    entries.splice(replyIndex, 0, buildReply(reply, running));
    reply = [];
  };

  for (const item of items) {
    if (item.kind === 'notice') {
      const text = item.text.trim();
      if (!text) continue;
      const signature = `${item.level}:${item.code ?? ''}:${text}`;
      if (signature === lastNotice) continue;
      lastNotice = signature;
      entries.push({ kind: 'item', item });
      continue;
    }
    lastNotice = '';
    if (item.kind === 'message' && item.role !== 'assistant') {
      if (item.role === 'user') flush(false);
      entries.push({ kind: 'item', item });
      continue;
    }
    // Keep retry/compaction notices before the resumed message and final
    // errors or abort controls after it, without splitting the answer.
    if (!reply.length || item.kind === 'message') replyIndex = entries.length;
    reply.push(item);
  }
  flush(active);
  return entries;
}

/** One selector per mounted transcript. Deltas replace the current item
 * immutably. Reuse the completed history until a source item changes, e.g.
 * after a fork, a history refresh or a late update of a user entry id. */
export function createTranscriptSelector() {
  let prefix: TranscriptItem[] = [];
  let completed: RenderEntry[] = [];
  return (items: TranscriptItem[], active: boolean): RenderEntry[] => {
    let start = items.length;
    while (start > 0) {
      const item = items[start - 1];
      if (item.kind === 'message' && item.role === 'user') break;
      start -= 1;
    }
    if (prefix.length !== start || !prefix.every((item, i) => items[i] === item)) {
      prefix = items.slice(0, start);
      completed = groupTranscript(prefix);
    }
    return completed.concat(groupTranscript(items.slice(start), active));
  };
}
