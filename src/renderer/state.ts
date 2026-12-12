import type {
  GeneratedContentItem,
  ImageAttachment,
  SessionMeta,
  SessionStatus,
  ToolCall,
  TranscriptItem,
  TranscriptRole,
  TurnStats,
} from '@shared/types';
import { basename, isRecord, safeText } from './utils';

const SESSION_STATUSES: string[] = ['idle', 'running', 'error', 'closed'];
const TRANSCRIPT_ROLES: string[] = ['user', 'assistant', 'system'];
const TOOL_STATUSES: string[] = ['pending', 'running', 'ok', 'error'];

export function isSessionStatus(value: unknown): value is SessionStatus {
  return typeof value === 'string' && SESSION_STATUSES.includes(value);
}

function isRole(value: unknown): value is TranscriptRole {
  return typeof value === 'string' && TRANSCRIPT_ROLES.includes(value);
}

function isToolStatus(value: unknown): value is ToolCall['status'] {
  return typeof value === 'string' && TOOL_STATUSES.includes(value);
}

function numericOr(value: unknown, fallback: () => number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback();
}

/**
 * Build a complete SessionMeta from a possibly partial event payload.
 * Every field is defaulted so the rest of the UI can render without
 * `undefined` checks; `base` supplies values a delta-style meta omits.
 */
export function normalizeMeta(raw: unknown, sessionId: string, base?: SessionMeta): SessionMeta {
  const record = isRecord(raw) ? raw : {};
  const cwd = typeof record.cwd === 'string' ? record.cwd : base?.cwd ?? '';
  const rawName = typeof record.name === 'string' ? record.name.trim() : '';
  const name = rawName || base?.name || basename(cwd) || 'Session';
  const createdAt =
    typeof record.createdAt === 'number' && Number.isFinite(record.createdAt)
      ? record.createdAt
      : base?.createdAt ?? Date.now();
  const lastActiveAt =
    typeof record.lastActiveAt === 'number' && Number.isFinite(record.lastActiveAt)
      ? record.lastActiveAt
      : base?.lastActiveAt ?? createdAt;
  const gitBranch =
    typeof record.gitBranch === 'string' && record.gitBranch.trim()
      ? record.gitBranch.trim()
      : base?.gitBranch;
  const sessionFile =
    typeof record.sessionFile === 'string' && record.sessionFile.trim()
      ? record.sessionFile.trim()
      : base?.sessionFile;
  const live = typeof record.live === 'boolean' ? record.live : base?.live;
  const model =
    typeof record.model === 'string' && record.model.trim() ? record.model : base?.model;
  const thinking =
    typeof record.thinking === 'string' && record.thinking.trim()
      ? record.thinking
      : base?.thinking;
  const status = isSessionStatus(record.status) ? record.status : base?.status ?? 'idle';
  const titleGenerating =
    typeof record.titleGenerating === 'boolean' ? record.titleGenerating : base?.titleGenerating;
  const artifacts = Array.isArray(record.artifacts)
    ? (record.artifacts as GeneratedContentItem[])
    : base?.artifacts;

  let error = base?.error;
  if (typeof record.error === 'string' && record.error.trim()) error = record.error;
  else if (record.error === null || (isSessionStatus(record.status) && status !== 'error')) error = undefined;

  return {
    id: sessionId,
    ...((record.botId === 'pi' || base?.botId === 'pi') ? { botId: 'pi' as const } : {}),
    cwd,
    name,
    createdAt,
    lastActiveAt,
    sessionFile,
    live,
    gitBranch,
    model,
    thinking,
    status,
    ...(titleGenerating ? { titleGenerating: true } : {}),
    ...(artifacts && artifacts.length > 0 ? { artifacts } : {}),
    error,
  };
}

function normalizeToolCall(raw: unknown): ToolCall {
  const record = isRecord(raw) ? raw : {};
  const id = typeof record.id === 'string' ? record.id : '';
  const name = typeof record.name === 'string' && record.name ? record.name : 'tool';
  const output =
    typeof record.output === 'string'
      ? record.output
      : record.output === undefined
        ? undefined
        : safeText(record.output);
  return {
    id,
    name,
    input: record.input,
    output,
    status: isToolStatus(record.status) ? record.status : undefined,
    error:
      typeof record.error === 'string'
        ? record.error
        : record.error === undefined
          ? undefined
          : safeText(record.error),
  };
}

function stripPiImageMeta(text: string): string {
  if (!text || !text.includes('[Image:')) return text;
  return text
    .replace(/\n*\[Image:\s*original\s+\d+\s*[×x]\s*\d+[^\]]*\]/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Coerce any event/snapshot item into the strict TranscriptItem shape. */
export function normalizeItem(raw: unknown, nextSeq: () => number): TranscriptItem | null {
  if (!isRecord(raw)) return null;
  const kind = raw.kind;
  if (kind === 'message') {
    const role: TranscriptRole = isRole(raw.role) ? raw.role : 'assistant';
    const rawText = typeof raw.text === 'string' ? raw.text : safeText(raw.text);
    const text = role === 'user' ? stripPiImageMeta(rawText) : rawText;
    const images: ImageAttachment[] | undefined = Array.isArray(raw.images)
      ? raw.images.filter(
          (img): img is ImageAttachment =>
            isRecord(img) &&
            typeof img.data === 'string' &&
            img.data.length > 0 &&
            typeof img.mimeType === 'string',
        )
      : undefined;
    const thinking = typeof raw.thinking === 'string' ? raw.thinking : undefined;
    const thinkingStreaming =
      typeof raw.thinkingStreaming === 'boolean' ? raw.thinkingStreaming : undefined;
    const thinkingMs =
      typeof raw.thinkingMs === 'number' && Number.isFinite(raw.thinkingMs)
        ? raw.thinkingMs
        : undefined;
    const entryId = typeof raw.entryId === 'string' && raw.entryId ? raw.entryId : undefined;
    const timestamp =
      typeof raw.timestamp === 'number' && Number.isFinite(raw.timestamp)
        ? raw.timestamp
        : undefined;
    const turnStats: TurnStats | undefined = isRecord(raw.turnStats)
      ? {
          ...(typeof raw.turnStats.model === 'string' ? { model: raw.turnStats.model } : {}),
          ...(typeof raw.turnStats.inputTokens === 'number'
            ? { inputTokens: raw.turnStats.inputTokens }
            : {}),
          ...(typeof raw.turnStats.outputTokens === 'number'
            ? { outputTokens: raw.turnStats.outputTokens }
            : {}),
          ...(typeof raw.turnStats.cacheReadTokens === 'number'
            ? { cacheReadTokens: raw.turnStats.cacheReadTokens }
            : {}),
          ...(typeof raw.turnStats.cachePercent === 'number'
            ? { cachePercent: raw.turnStats.cachePercent }
            : {}),
          ...(typeof raw.turnStats.durationMs === 'number'
            ? { durationMs: raw.turnStats.durationMs }
            : {}),
          ...(typeof raw.turnStats.tokPerSec === 'number'
            ? { tokPerSec: raw.turnStats.tokPerSec }
            : {}),
          ...(typeof raw.turnStats.cost === 'number' ? { cost: raw.turnStats.cost } : {}),
        }
      : undefined;
    return {
      kind: 'message',
      seq: numericOr(raw.seq, nextSeq),
      role,
      text,
      ...(images && images.length > 0 ? { images } : {}),
      ...(thinking !== undefined ? { thinking } : {}),
      ...(thinkingStreaming !== undefined ? { thinkingStreaming } : {}),
      ...(thinkingMs !== undefined ? { thinkingMs } : {}),
      ...(turnStats ? { turnStats } : {}),
      ...(entryId ? { entryId } : {}),
      ...(timestamp !== undefined ? { timestamp } : {}),
      streaming: raw.streaming === true,
    };
  }
  if (kind === 'tool') {
    return {
      kind: 'tool',
      seq: numericOr(raw.seq, nextSeq),
      call: normalizeToolCall(raw.call),
    };
  }
  if (kind === 'notice') {
    const level = raw.level === 'warn' || raw.level === 'error' ? raw.level : 'info';
    const text = typeof raw.text === 'string' ? raw.text : safeText(raw.text);
    const code = raw.code === 'aborted' || text === 'Assistant response aborted' ? 'aborted' : undefined;
    return {
      kind: 'notice',
      seq: numericOr(raw.seq, nextSeq),
      level,
      text,
      ...(code ? { code } : {}),
    };
  }
  return null;
}

function mergeToolCalls(oldCall: ToolCall, nextCall: ToolCall): ToolCall {
  return {
    id: nextCall.id || oldCall.id,
    name: nextCall.name && nextCall.name !== 'tool' ? nextCall.name : oldCall.name,
    input: nextCall.input !== undefined ? nextCall.input : oldCall.input,
    output: nextCall.output ?? oldCall.output,
    status: nextCall.status ?? oldCall.status,
    error: nextCall.status && nextCall.status !== 'error' ? undefined : nextCall.error ?? oldCall.error,
  };
}

/** Structural events are full replacements. A final response can be shorter than its draft. */
export function mergeItem(oldItem: TranscriptItem, nextItem: TranscriptItem): TranscriptItem {
  if (oldItem.kind === 'message' && nextItem.kind === 'message') {
    return {
      ...oldItem,
      ...nextItem,
      thinking: nextItem.thinking ?? oldItem.thinking,
      images: nextItem.images?.length ? nextItem.images : oldItem.images,
      role: nextItem.role || oldItem.role,
      thinkingStreaming:
        typeof nextItem.thinkingStreaming === 'boolean'
          ? nextItem.thinkingStreaming
          : oldItem.thinkingStreaming,
      thinkingMs: nextItem.thinkingMs ?? oldItem.thinkingMs,
      turnStats: nextItem.turnStats ?? oldItem.turnStats,
      entryId: nextItem.entryId ?? oldItem.entryId,
      streaming:
        typeof nextItem.streaming === 'boolean' ? nextItem.streaming : oldItem.streaming,
    };
  }
  if (oldItem.kind === 'tool' && nextItem.kind === 'tool') {
    return { ...nextItem, call: mergeToolCalls(oldItem.call, nextItem.call) };
  }
  return nextItem;
}

/** Insert or replace by (kind, seq), keeping the list sorted by sequence. */
export function upsertItem(list: TranscriptItem[], item: TranscriptItem): TranscriptItem[] {
  const index = list.findIndex((entry) => entry.kind === item.kind && entry.seq === item.seq);
  if (item.kind === 'notice' && !item.text.trim()) {
    if (index >= 0) {
      const next = list.slice();
      next.splice(index, 1);
      return next;
    }
    return list;
  }
  if (index >= 0) {
    const next = list.slice();
    next[index] = mergeItem(list[index], item);
    return next;
  }
  const next = list.slice();
  let at = next.length;
  while (at > 0 && next[at - 1].seq > item.seq) at -= 1;
  next.splice(at, 0, item);
  return next;
}

export function finalizeStreaming(list: TranscriptItem[]): TranscriptItem[] {
  let changed = false;
  const next = list.map((item) => {
    if (item.kind === 'message' && (item.streaming || item.thinkingStreaming)) {
      changed = true;
      return { ...item, streaming: false, thinkingStreaming: false };
    }
    return item;
  });
  return changed ? next : list;
}

/** Prefer the live transcript (it may hold deltas the snapshot lacks). */
export function mergeTranscript(
  snapshot: TranscriptItem[],
  current: TranscriptItem[] | undefined,
): TranscriptItem[] {
  if (!current || current.length === 0) return snapshot;
  const keyOf = (item: TranscriptItem): string => `${item.kind}:${item.seq}`;
  const byKey = new Map<string, TranscriptItem>();
  for (const item of snapshot) byKey.set(keyOf(item), item);
  for (const item of current) {
    const key = keyOf(item);
    const existing = byKey.get(key);
    if (existing?.kind === 'message' && item.kind === 'message' && item.streaming) {
      // On first load, live events can start halfway through a stream. Prefer
      // the full snapshot to a suffix, but never roll a completed message back.
      if (!existing.streaming) continue;
      const merged = mergeItem(existing, item);
      if (merged.kind === 'message') {
        if (existing.text.length > item.text.length) merged.text = existing.text;
        if ((existing.thinking?.length ?? 0) > (item.thinking?.length ?? 0)) {
          merged.thinking = existing.thinking;
        }
      }
      byKey.set(key, merged);
    } else {
      byKey.set(key, existing ? mergeItem(existing, item) : item);
    }
  }
  return [...byKey.values()].sort((a, b) => a.seq - b.seq);
}
