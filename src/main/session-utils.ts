import path from 'node:path';
import type { ImageAttachment, PiModelInfo, SessionStats, TranscriptItem } from '../shared/types';
import type { PiRpc } from './pi-rpc';
import { readPiSettingsDefaults } from './session-store';

export type MessageItem = Extract<TranscriptItem, { kind: 'message' }>;
export type ToolItem = Extract<TranscriptItem, { kind: 'tool' }>;
export type NoticeItem = Extract<TranscriptItem, { kind: 'notice' }>;

export type AssistantCursor = {
  seq: number;
  text: string;
  thinking: string;
  startedAt?: number;
  model?: string;
  firstDeltaAt?: number;
  deltaChars: number;
  thinkingStartedAt?: number;
  blocks: Map<number, string>;
  thinkingBlocks: Map<number, string>;
};

export type RawState = {
  model?: string;
  provider?: string;
  thinking?: string;
  sessionName?: string;
  sessionFile?: string;
  sessionId?: string;
  isStreaming?: boolean;
};

export type ResumedSeed = {
  id: string;
  sessionFile?: string;
  createdAt: number;
  lastActiveAt?: number;
  name?: string;
  model?: string;
  thinking?: string;
  gitBranch?: string;
  transcript?: TranscriptItem[];
  stats?: SessionStats;
};

export type ModelTarget = {
  provider: string;
  modelId: string;
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

export function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0);
}

export function stripPiImageMeta(text: string): string {
  if (!text || !text.includes('[Image:')) return text;
  return text
    .replace(/\n*\[Image:\s*original\s+\d+\s*[×x]\s*\d+[^\]]*\]/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function textFromContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';

  const parts: string[] = [];
  for (const block of content) {
    if (typeof block === 'string') {
      parts.push(block);
      continue;
    }
    if (!isRecord(block)) continue;
    if (block.type === 'text' && typeof block.text === 'string') {
      parts.push(block.text);
    }
  }
  return parts.join('');
}

export function imagesFromContent(content: unknown): ImageAttachment[] {
  if (!Array.isArray(content)) return [];
  const out: ImageAttachment[] = [];
  for (const block of content) {
    if (
      isRecord(block) &&
      block.type === 'image' &&
      typeof block.data === 'string' &&
      block.data.length > 0 &&
      typeof block.mimeType === 'string' &&
      block.mimeType.startsWith('image/')
    ) {
      out.push({ data: block.data, mimeType: block.mimeType });
    }
  }
  return out;
}

export function thinkingFromContent(content: unknown): string {
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const block of content) {
    if (isRecord(block) && block.type === 'thinking' && typeof block.thinking === 'string') {
      parts.push(block.thinking);
    }
  }
  return parts.join('\n').trim();
}

export function formatRpcImages(images?: ImageAttachment[]): Array<{ type: 'image'; data: string; mimeType: string }> | undefined {
  if (!images || images.length === 0) return undefined;
  return images
    .filter((img) => img && typeof img.data === 'string' && img.data.length > 0 && typeof img.mimeType === 'string')
    .map((img) => ({ type: 'image' as const, data: img.data, mimeType: img.mimeType }));
}

export function printable(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === undefined) return '';
  try {
    const serialized = JSON.stringify(value, null, 2);
    return serialized ?? String(value);
  } catch {
    return String(value);
  }
}

export const MAX_LIVE_TOOL_OUTPUT_CHARS = 256_000;
export const MAX_DISK_DETAIL_CACHE = 20;
export const DELTA_COALESCE_MS = 16;

export function clampToolOutput(text: string): string {
  if (text.length <= MAX_LIVE_TOOL_OUTPUT_CHARS) return text;
  const head = Math.floor(MAX_LIVE_TOOL_OUTPUT_CHARS * 0.4);
  const tail = MAX_LIVE_TOOL_OUTPUT_CHARS - head;
  const omitted = text.length - MAX_LIVE_TOOL_OUTPUT_CHARS;
  return `${text.slice(0, head)}\n\n... [${omitted.toLocaleString()} characters omitted for memory efficiency] ...\n\n${text.slice(-tail)}`;
}

export function toolOutput(value: unknown): string {
  if (value === undefined) return '';
  if (typeof value === 'string') return clampToolOutput(value);
  if (!isRecord(value)) return clampToolOutput(printable(value));

  const contentText = textFromContent(value.content);
  if (contentText) return clampToolOutput(contentText);
  if (typeof value.text === 'string') return clampToolOutput(value.text);
  if (value.details !== undefined) return clampToolOutput(printable(value.details));
  return clampToolOutput(printable(value));
}

export function modelIdFromState(model: Record<string, unknown>): string | undefined {
  return stringValue(model.id) ?? stringValue(model.modelId);
}

export function parseState(value: unknown): RawState {
  if (!isRecord(value)) return {};
  const model = isRecord(value.model) ? value.model : undefined;
  return {
    model: model ? modelIdFromState(model) : undefined,
    provider: model ? stringValue(model.provider) : undefined,
    thinking: stringValue(value.thinkingLevel),
    sessionName: stringValue(value.sessionName),
    sessionFile: stringValue(value.sessionFile),
    sessionId: stringValue(value.sessionId),
    isStreaming: typeof value.isStreaming === 'boolean' ? value.isStreaming : undefined,
  };
}

const effortOrder = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

export function modelThinking(model: Record<string, unknown>): Pick<PiModelInfo, 'thinkingLevels' | 'thinkingToggle'> {
  if (model.reasoning === false) return { thinkingLevels: ['off'] };
  const direct = stringList(model.thinkingLevels);
  if (direct.length) return { thinkingLevels: [...new Set(direct)] };
  const map = isRecord(model.thinkingLevelMap) ? model.thinkingLevelMap : {};
  const compat = isRecord(model.compat) ? model.compat : {};
  if (model.reasoning === true && compat.supportsReasoningEffort === false &&
      ['qwen', 'deepseek', 'zai'].includes(String(compat.thinkingFormat))) {
    // pi sends a boolean for these adapters. Different enabled levels produce
    // the same payload, so expose a single enabled choice.
    return { thinkingToggle: true, thinkingLevels: map.off === null ? ['medium'] : ['off', 'medium'] };
  }
  if (!Object.keys(map).length) return {};
  const thinkingLevels = effortOrder.filter(level => {
    if (Object.hasOwn(map, level)) return map[level] !== null && map[level] !== false;
    // Only pi's built-in partial maps are known to inherit these defaults.
    if (model.provider === 'deepseek' && compat.thinkingFormat === 'deepseek') return level === 'off';
    return model.provider === 'anthropic' && model.api === 'anthropic-messages' &&
      level !== 'xhigh' && level !== 'max' && level !== 'minimal';
  });
  return thinkingLevels.length ? { thinkingLevels } : {};
}

export function mapModelInfo(value: unknown): PiModelInfo | undefined {
  if (!isRecord(value)) return undefined;
  const id = modelIdFromState(value);
  const provider = stringValue(value.provider);
  if (!id || !provider) return undefined;
  const name = stringValue(value.name) ?? id;
  const contextWindow =
    typeof value.contextWindow === 'number' &&
    Number.isFinite(value.contextWindow) &&
    value.contextWindow > 0
      ? value.contextWindow
      : undefined;
  return {
    provider,
    id,
    name,
    ...(contextWindow ? { contextWindow } : {}),
    ...modelThinking(value),
  };
}

export async function startupState(rpc: PiRpc, requested?: string): Promise<RawState> {
  const raw = await rpc.send({ type: 'get_state' }, 20_000);
  const state = parseState(raw);
  if (state.isStreaming || !isRecord(raw) || !isRecord(raw.model) || !raw.model.safinaThinkingPatched) {
    return state;
  }
  // pi resolves --thinking and resumed settings before extension session_start.
  // Reapply only for corrected descriptors, after the native adapter is ready.
  const { thinkingLevels: levels = [] } = modelThinking(raw.model);
  const desired = requested ?? (await readPiSettingsDefaults(`${state.provider}/${state.model}`)).thinking;
  const level = desired && levels.includes(desired) ? desired : state.thinking;
  if (level && (level !== state.thinking || !levels.includes(level))) {
    await rpc.send({ type: 'set_thinking_level', level }, 10_000);
    return parseState(await rpc.send({ type: 'get_state' }, 10_000));
  }
  return state;
}

export async function availableModels(rpc: PiRpc): Promise<PiModelInfo[]> {
  const data = await rpc.send({ type: 'get_available_models' }, 15_000);
  if (!isRecord(data) || !Array.isArray(data.models)) {
    throw new Error('pi returned an invalid get_available_models response');
  }
  const models = new Map<string, PiModelInfo>();
  for (const raw of data.models) {
    // Only forward display metadata. Provider models can contain custom headers.
    const model = mapModelInfo(raw);
    if (model) models.set(`${model.provider}/${model.id}`, model);
  }
  return [...models.values()];
}

export function normalizePathKey(p: string): string {
  return path.resolve(p).toLowerCase();
}

export function defaultSessionName(cwd: string): string {
  return path.basename(cwd) || cwd;
}

export function numOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

export function parseSessionStats(value: unknown): SessionStats | null {
  if (!isRecord(value)) return null;
  const rawTokens = isRecord(value.tokens) ? value.tokens : {};
  const input = numOrZero(rawTokens.input);
  const output = numOrZero(rawTokens.output);
  const cacheRead = numOrZero(rawTokens.cacheRead);
  const cacheWrite = numOrZero(rawTokens.cacheWrite);
  const total = numOrZero(rawTokens.total) || input + output + cacheRead + cacheWrite;

  let contextUsage: SessionStats['contextUsage'];
  if (isRecord(value.contextUsage)) {
    const contextWindow = numOrZero(value.contextUsage.contextWindow);
    if (contextWindow > 0) {
      const tokens =
        typeof value.contextUsage.tokens === 'number' && Number.isFinite(value.contextUsage.tokens)
          ? value.contextUsage.tokens
          : null;
      const percent =
        typeof value.contextUsage.percent === 'number' && Number.isFinite(value.contextUsage.percent)
          ? value.contextUsage.percent
          : null;
      contextUsage = { tokens, contextWindow, percent };
    }
  }

  return {
    userMessages: numOrZero(value.userMessages),
    assistantMessages: numOrZero(value.assistantMessages),
    toolCalls: numOrZero(value.toolCalls),
    toolResults: numOrZero(value.toolResults),
    totalMessages: numOrZero(value.totalMessages),
    tokens: { input, output, cacheRead, cacheWrite, total },
    cost: numOrZero(value.cost),
    ...(contextUsage ? { contextUsage } : {}),
  };
}

export function cloneItem(item: TranscriptItem): TranscriptItem {
  return structuredClone(item);
}
