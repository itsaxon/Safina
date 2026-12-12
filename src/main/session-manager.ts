import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  CreateSessionInput,
  ExtensionUiRequest,
  ExtensionUiResponsePayload,
  ForkableMessage,
  ImageAttachment,
  PiCommandInfo,
  PiDefaults,
  PiEvent,
  PiModelInfo,
  SessionEvent,
  SessionMeta,
  SessionQueue,
  SessionStats,
  SessionStatus,
  SessionTreeResult,
  ToolCall,
  TranscriptItem,
  TranscriptRole,
} from '../shared/types';
import {
  fallbackSnippetTitle,
  generateFollowUpSuggestion,
  generateSessionTitle,
} from './ai-helper';
import { PiRpc, runPiListModels } from './pi-rpc';
import {
  appendRenameToDiskSession,
  assistantMetadata,
  buildPiDefaults,
  parseListModelsOutput,
  readDiskSessionDetail,
  readDiskSessionTree,
  readGitBranchCached,
  readPiSettingsDefaults,
  scanDiskSessions,
  type DiskSessionDetail,
  type DiskSessionMeta,
} from './session-store';
import { scanLocalCommands } from './workspace-tools';

type MessageItem = Extract<TranscriptItem, { kind: 'message' }>;
type ToolItem = Extract<TranscriptItem, { kind: 'tool' }>;
type NoticeItem = Extract<TranscriptItem, { kind: 'notice' }>;

type AssistantCursor = {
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

type RawState = {
  model?: string;
  provider?: string;
  thinking?: string;
  sessionName?: string;
  sessionFile?: string;
  sessionId?: string;
  isStreaming?: boolean;
};

type ResumedSeed = {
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

type ModelTarget = {
  provider: string;
  modelId: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0);
}

function stripPiImageMeta(text: string): string {
  if (!text || !text.includes('[Image:')) return text;
  return text
    .replace(/\n*\[Image:\s*original\s+\d+\s*[×x]\s*\d+[^\]]*\]/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function textFromContent(content: unknown): string {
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

function imagesFromContent(content: unknown): ImageAttachment[] {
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

function thinkingFromContent(content: unknown): string {
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const block of content) {
    if (isRecord(block) && block.type === 'thinking' && typeof block.thinking === 'string') {
      parts.push(block.thinking);
    }
  }
  return parts.join('\n').trim();
}

function formatRpcImages(images?: ImageAttachment[]): Array<{ type: 'image'; data: string; mimeType: string }> | undefined {
  if (!images || images.length === 0) return undefined;
  return images
    .filter((img) => img && typeof img.data === 'string' && img.data.length > 0 && typeof img.mimeType === 'string')
    .map((img) => ({ type: 'image' as const, data: img.data, mimeType: img.mimeType }));
}

function printable(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === undefined) return '';
  try {
    const serialized = JSON.stringify(value, null, 2);
    return serialized ?? String(value);
  } catch {
    return String(value);
  }
}

const MAX_LIVE_TOOL_OUTPUT_CHARS = 256_000;
const MAX_DISK_DETAIL_CACHE = 20;
const DELTA_COALESCE_MS = 16;

function clampToolOutput(text: string): string {
  if (text.length <= MAX_LIVE_TOOL_OUTPUT_CHARS) return text;
  const head = Math.floor(MAX_LIVE_TOOL_OUTPUT_CHARS * 0.4);
  const tail = MAX_LIVE_TOOL_OUTPUT_CHARS - head;
  const omitted = text.length - MAX_LIVE_TOOL_OUTPUT_CHARS;
  return `${text.slice(0, head)}\n\n... [${omitted.toLocaleString()} characters omitted for memory efficiency] ...\n\n${text.slice(-tail)}`;
}

function toolOutput(value: unknown): string {
  if (value === undefined) return '';
  if (typeof value === 'string') return clampToolOutput(value);
  if (!isRecord(value)) return clampToolOutput(printable(value));

  const contentText = textFromContent(value.content);
  if (contentText) return clampToolOutput(contentText);
  if (typeof value.text === 'string') return clampToolOutput(value.text);
  if (value.details !== undefined) return clampToolOutput(printable(value.details));
  return clampToolOutput(printable(value));
}

function modelIdFromState(model: Record<string, unknown>): string | undefined {
  return stringValue(model.id) ?? stringValue(model.modelId);
}

function parseState(value: unknown): RawState {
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

function mapModelInfo(value: unknown): PiModelInfo | undefined {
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

async function startupState(rpc: PiRpc, requested?: string): Promise<RawState> {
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

async function availableModels(rpc: PiRpc): Promise<PiModelInfo[]> {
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

function normalizePathKey(p: string): string {
  return path.resolve(p).toLowerCase();
}

function defaultSessionName(cwd: string): string {
  return path.basename(cwd) || cwd;
}

function numOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function parseSessionStats(value: unknown): SessionStats | null {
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

function cloneItem(item: TranscriptItem): TranscriptItem {
  return structuredClone(item);
}

class Session {
  readonly id: string;
  readonly cwd: string;
  readonly createdAt: number;

  private readonly rpc: PiRpc;
  private readonly emitEvent: (event: SessionEvent) => void;
  private readonly transcript: TranscriptItem[] = [];
  private readonly itemsBySeq = new Map<number, TranscriptItem>();
  private readonly toolSeqById = new Map<string, number>();
  private readonly manualTools = new Set<string>();
  private readonly isResumed: boolean;
  private readonly initialThinking?: string;
  private readonly meta: SessionMeta;
  private manuallyNamed: boolean;
  private autoTitleAttempted = false;
  private pendingAutoTitleFromReply = false;
  private titleGenId = 0;
  private titleAbort: AbortController | null = null;
  private followUpGenId = 0;
  private followUpAbort: AbortController | null = null;
  private lastSuggestion: string | null = null;

  private sequence = 0;
  private activeAssistant: AssistantCursor | undefined;
  private activeUserSeq: number | undefined;
  private activeRetryNoticeSeq: number | undefined;
  private lastErrorNoticeSeq: number | undefined;
  private currentProvider: string | undefined;
  private modelCache: PiModelInfo[] | undefined;
  private agentActive = false;
  private compacting = false;
  private queuedSteering: string[] = [];
  private queuedFollowUps: string[] = [];
  private lastMetaSignature = '';
  private lastStats: SessionStats | null = null;
  private speedStartMs = 0;
  private speedStartOut = 0;
  private speedLastEmitMs = 0;
  private totalGenTokens = 0;
  private totalGenMs = 0;
  private closed = false;
  private closePromise: Promise<void> | undefined;
  private pendingDelta: { kind: 'delta' | 'thinking_delta'; seq: number; text: string } | null = null;
  private deltaFlushTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    input: CreateSessionInput,
    cwd: string,
    emitEvent: (event: SessionEvent) => void,
    resumed?: ResumedSeed,
    readonly credentialsRevision = 0,
  ) {
    this.id = resumed?.id ?? randomUUID();
    this.cwd = cwd;
    this.createdAt = resumed?.createdAt ?? Date.now();
    this.emitEvent = emitEvent;
    this.isResumed = Boolean(resumed?.sessionFile);
    this.initialThinking = resumed?.thinking ?? input.thinking;
    const resumedHasHistory = Boolean(
      resumed?.transcript?.some((it) => it.kind === 'message' && it.role === 'user'),
    );
    this.manuallyNamed = Boolean(input.name?.trim()) || resumedHasHistory;
    this.autoTitleAttempted = resumedHasHistory;
    this.meta = {
      id: this.id,
      cwd,
      name: input.name?.trim() || resumed?.name || defaultSessionName(cwd),
      createdAt: this.createdAt,
      lastActiveAt: resumed?.lastActiveAt ?? this.createdAt,
      sessionFile: resumed?.sessionFile,
      live: true,
      gitBranch: resumed?.gitBranch ?? readGitBranchCached(cwd),
      model: resumed?.model,
      thinking: resumed?.thinking,
      status: 'idle',
    };

    if (resumed?.transcript) {
      let maxSeq = 0;
      for (const item of resumed.transcript) {
        const cloned = cloneItem(item);
        this.transcript.push(cloned);
        this.itemsBySeq.set(cloned.seq, cloned);
        if (cloned.kind === 'tool' && cloned.call.id) {
          this.toolSeqById.set(cloned.call.id, cloned.seq);
        }
        if (cloned.kind === 'message' && cloned.turnStats?.outputTokens && cloned.turnStats?.durationMs) {
          this.totalGenTokens += cloned.turnStats.outputTokens;
          this.totalGenMs += cloned.turnStats.durationMs;
        }
        if (cloned.seq > maxSeq) maxSeq = cloned.seq;
      }
      this.sequence = maxSeq + 10;
    }
    if (resumed?.stats) {
      this.lastStats = resumed.stats;
    }

    this.rpc = new PiRpc({
      cwd,
      sessionFile: resumed?.sessionFile,
      model: this.isResumed ? undefined : input.model,
      thinking: this.isResumed ? undefined : input.thinking,
      onEvent: (event) => this.handleEvent(event),
      onExit: (error) => this.markProcessFailed(error),
    });
  }

  async start(): Promise<void> {
    await this.rpc.start();
    const state = await startupState(this.rpc, this.initialThinking);
    this.applyState(state);
    this.agentActive = state.isStreaming === true;
    if (this.agentActive) this.refreshStatus();
    if (!this.isResumed && this.manuallyNamed && this.meta.name && state.sessionName !== this.meta.name) {
      // Non-blocking: never delay the first prompt waiting for session naming.
      void this.rpc.send({ type: 'set_session_name', name: this.meta.name }, 15_000).catch(() => undefined);
    } else if (!this.manuallyNamed && state.sessionName) {
      this.meta.name = state.sessionName;
    }
    this.emitMeta();
  }

  /** Reconfigure a pre-warmed idle session before handing it to the user. */
  async adoptForCreate(input: CreateSessionInput): Promise<void> {
    this.meta.createdAt = Date.now();
    this.meta.lastActiveAt = this.meta.createdAt;
    if (input.name?.trim()) {
      this.manuallyNamed = true;
      this.autoTitleAttempted = true;
      this.meta.name = input.name.trim();
      void this.rpc.send({ type: 'set_session_name', name: this.meta.name }, 15_000).catch(() => undefined);
    } else {
      this.manuallyNamed = false;
      this.autoTitleAttempted = false;
      this.pendingAutoTitleFromReply = false;
      this.meta.titleGenerating = false;
    }
    const switchingModel = input.model && input.model !== this.meta.model;
    if (input.model && switchingModel) {
      await this.setModel(input.model);
    }
    if (input.thinking && (switchingModel || input.thinking !== this.meta.thinking)) {
      await this.setThinking(input.thinking);
    }
    this.emitMeta();
  }

  snapshot(): SessionMeta {
    return { ...this.meta };
  }

  canRefreshCredentials(): boolean {
    if (this.meta.status !== 'idle' || this.agentActive || this.compacting || this.rpc.hasPendingRequests ||
        this.queuedSteering.length || this.queuedFollowUps.length || this.manualTools.size || this.pendingDelta) return false;
    // Never recycle an unsaved chat that only exists in the current process.
    return !this.transcript.length || Boolean(this.meta.sessionFile && fs.existsSync(this.meta.sessionFile));
  }

  getTranscript(): TranscriptItem[] {
    // A snapshot already includes buffered deltas. Send them before the
    // snapshot reply so switching to this session cannot append them twice.
    this.flushPendingDelta();
    return this.transcript.map(cloneItem);
  }

  private ensureOpen(): void {
    if (this.closed || this.meta.status === 'closed') {
      throw new Error('Session is closed');
    }
    if (this.meta.status === 'error') {
      throw new Error(this.meta.error ?? 'Session is in an error state');
    }
  }

  async prompt(text: string, images?: ImageAttachment[]): Promise<boolean> {
    this.ensureOpen();
    this.clearSuggestion();
    this.meta.lastActiveAt = Date.now();
    const trimmed = text.trim();
    const shouldAutoTitle = !this.manuallyNamed && !this.autoTitleAttempted;
    if (shouldAutoTitle) {
      this.autoTitleAttempted = true;
      this.meta.titleGenerating = true;
    }
    this.emitMeta();
    const rpcImages = formatRpcImages(images);
    try {
      const result = await this.rpc.send(
        {
          type: 'prompt',
          message: text,
          ...(rpcImages ? { images: rpcImages } : {}),
        },
        60_000,
      );
      // Extension commands can finish during prompt preflight. pi emits
      // neither a user message nor agent_settled for these commands.
      if (isRecord(result) && result.disposition === 'handled') {
        if (shouldAutoTitle) {
          this.autoTitleAttempted = false;
          this.cancelAutoTitle();
        }
        this.emit({ sessionId: this.id, kind: 'raw', event: { type: 'prompt_handled' } });
        return false;
      }
    } catch (error) {
      if (shouldAutoTitle) {
        this.autoTitleAttempted = false;
        this.meta.titleGenerating = false;
        this.emitMeta();
      }
      throw error;
    }
    if (shouldAutoTitle && !this.manuallyNamed) {
      if (trimmed) {
        void this.runAutoTitle(trimmed, false);
      } else {
        this.pendingAutoTitleFromReply = true;
      }
    }
    return true;
  }

  async steer(text: string, images?: ImageAttachment[]): Promise<void> {
    this.ensureOpen();
    this.clearSuggestion();
    this.meta.lastActiveAt = Date.now();
    this.emitMeta();
    const rpcImages = formatRpcImages(images);
    await this.rpc.send(
      {
        type: 'steer',
        message: text,
        ...(rpcImages ? { images: rpcImages } : {}),
      },
      30_000,
    );
  }

  async followUp(text: string, images?: ImageAttachment[]): Promise<void> {
    this.ensureOpen();
    this.clearSuggestion();
    this.meta.lastActiveAt = Date.now();
    this.emitMeta();
    const rpcImages = formatRpcImages(images);
    await this.rpc.send(
      {
        type: 'follow_up',
        message: text,
        ...(rpcImages ? { images: rpcImages } : {}),
      },
      30_000,
    );
  }

  async clearQueue(): Promise<SessionQueue> {
    this.ensureOpen();
    const data = await this.rpc.send({ type: 'clear_queue' }, 15_000);
    const steering = isRecord(data) ? stringList(data.steering) : [];
    const followUp = isRecord(data) ? stringList(data.followUp) : [];
    this.queuedSteering = [];
    this.queuedFollowUps = [];
    this.emit({ sessionId: this.id, kind: 'queue', queue: { steering: [], followUp: [] } });
    return { steering, followUp };
  }

  async rename(name: string): Promise<SessionMeta> {
    this.ensureOpen();
    const trimmed = name.trim();
    if (!trimmed) throw new Error('Session name cannot be empty');
    this.manuallyNamed = true;
    this.cancelAutoTitle();
    await this.rpc.send({ type: 'set_session_name', name: trimmed }, 15_000);
    this.meta.name = trimmed;
    this.meta.titleGenerating = false;
    this.meta.lastActiveAt = Date.now();
    this.emitMeta();
    return this.snapshot();
  }

  regenerateAutoTitle(promptText: string): void {
    if (this.manuallyNamed) return;
    const trimmed = promptText.trim();
    if (!trimmed) return;
    this.autoTitleAttempted = true;
    void this.runAutoTitle(trimmed, false);
  }

  async abort(): Promise<void> {
    this.ensureOpen();
    this.clearSuggestion();
    await this.rpc.send({ type: 'abort' }, 180_000);
  }

  async listModels(): Promise<PiModelInfo[]> {
    this.ensureOpen();
    const models = await availableModels(this.rpc);
    this.modelCache = models;
    this.currentProvider ??= models.find((model) => model.id === this.meta.model)?.provider;
    return structuredClone(models);
  }

  async setModel(model: string): Promise<void> {
    this.ensureOpen();
    const target = await this.resolveModelTarget(model);
    const data = await this.rpc.send(
      {
        type: 'set_model',
        provider: target.provider,
        modelId: target.modelId,
      },
      30_000,
    );
    const modelRecord = isRecord(data) ? data : undefined;
    const appliedId = modelRecord ? modelIdFromState(modelRecord) : undefined;
    this.currentProvider = modelRecord ? stringValue(modelRecord.provider) ?? target.provider : target.provider;
    this.meta.model = `${this.currentProvider}/${appliedId ?? target.modelId}`;
    await this.syncThinkingLevel();
    this.emitMeta();
  }

  async setThinking(level: string): Promise<void> {
    this.ensureOpen();
    await this.rpc.send({ type: 'set_thinking_level', level }, 30_000);
    await this.syncThinkingLevel(level);
    this.emitMeta();
  }

  private async syncThinkingLevel(fallback = this.meta.thinking): Promise<void> {
    // The RPC acknowledges the request even if pi clamps it to another level.
    const state = await this.rpc.send({ type: 'get_state' }, 5_000).then(parseState, () => undefined);
    this.meta.thinking = state?.thinking ?? fallback;
  }

  async compact(): Promise<void> {
    this.ensureOpen();
    this.compacting = true;
    this.refreshStatus();
    try {
      await this.rpc.send({ type: 'compact' }, 300_000);
    } finally {
      this.compacting = false;
      this.refreshStatus();
      void this.refreshStats();
    }
  }

  async getStats(): Promise<SessionStats | null> {
    if (this.closed || this.meta.status === 'closed' || this.meta.status === 'error') {
      return this.lastStats;
    }
    try {
      const raw = await this.rpc.send({ type: 'get_session_stats' }, 15_000);
      const stats = parseSessionStats(raw);
      if (stats) this.lastStats = stats;
      return stats;
    } catch {
      return this.lastStats;
    }
  }

  async listCommands(): Promise<PiCommandInfo[]> {
    this.ensureOpen();
    const raw = await this.rpc.send({ type: 'get_commands' }, 15_000);
    if (!isRecord(raw) || !Array.isArray(raw.commands)) return [];
    const out: PiCommandInfo[] = [];
    for (const entry of raw.commands) {
      if (!isRecord(entry)) continue;
      const name = stringValue(entry.name);
      if (!name) continue;
      const src = stringValue(entry.source);
      const source: PiCommandInfo['source'] =
        src === 'skill' || src === 'prompt' || src === 'extension' ? src : 'extension';
      const info = isRecord(entry.sourceInfo) ? entry.sourceInfo : undefined;
      out.push({
        name,
        description: stringValue(entry.description),
        source,
        scope: info ? stringValue(info.scope) : undefined,
        path: info ? stringValue(info.path) : undefined,
      });
    }
    return out;
  }

  async runBash(command: string): Promise<{ output: string; exitCode: number; cancelled?: boolean }> {
    this.ensureOpen();
    const trimmed = command.trim();
    if (!trimmed) throw new Error('Command cannot be empty');
    const callId = `bash-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const tool = this.getItemForTool(callId, 'bash');
    this.manualTools.add(callId);
    tool.call.input = { command: trimmed };
    tool.call.status = 'running';
    this.emitTranscript(tool);
    try {
      const raw = await this.rpc.send({ type: 'bash', command: trimmed }, 180_000);
      const rec = isRecord(raw) ? raw : {};
      const output = typeof rec.output === 'string' ? rec.output : '';
      const exitCode = typeof rec.exitCode === 'number' ? rec.exitCode : 0;
      const cancelled = rec.cancelled === true;
      tool.call.output = output || (exitCode === 0 ? '(no output)' : `Exit code ${exitCode}`);
      tool.call.status = exitCode === 0 && !cancelled ? 'ok' : 'error';
      tool.call.error = exitCode !== 0 ? `Exit code ${exitCode}` : undefined;
      this.emitTranscript(tool);
      return { output, exitCode, cancelled };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      tool.call.status = 'error';
      tool.call.error = message;
      tool.call.output = message;
      this.emitTranscript(tool);
      throw error;
    } finally {
      this.manualTools.delete(callId);
    }
  }

  async getForkMessages(): Promise<ForkableMessage[]> {
    this.ensureOpen();
    const raw = await this.rpc.send({ type: 'get_fork_messages' }, 15_000);
    if (!isRecord(raw) || !Array.isArray(raw.messages)) return [];
    const out: ForkableMessage[] = [];
    for (const m of raw.messages) {
      if (!isRecord(m)) continue;
      const entryId = stringValue(m.entryId);
      const text = typeof m.text === 'string' ? m.text : '';
      if (entryId) out.push({ entryId, text });
    }
    return out;
  }

  async fork(entryId: string): Promise<{ text: string; cancelled: boolean; state?: RawState; previousSessionFile?: string }> {
    this.ensureOpen();
    this.clearSuggestion();
    const previousSessionFile = this.meta.sessionFile;
    const prevModel = this.meta.model;
    const prevThinking = this.meta.thinking;
    const raw = await this.rpc.send({ type: 'fork', entryId }, 30_000);
    const rec = isRecord(raw) ? raw : {};
    const cancelled = rec.cancelled === true;
    const text = typeof rec.text === 'string' ? rec.text : '';
    if (cancelled) return { text, cancelled: true };
    const state = parseState(await this.rpc.send({ type: 'get_state' }, 15_000));
    this.applyState(state);
    await this.reloadTranscriptFromFile(state.sessionFile);
    if (prevModel && this.meta.model !== prevModel) {
      await this.setModel(prevModel).catch(() => undefined);
    }
    if (prevThinking && this.meta.thinking !== prevThinking) {
      await this.setThinking(prevThinking).catch(() => undefined);
    }
    this.emitMeta();
    return { text, cancelled: false, state, previousSessionFile };
  }

  async rewindBefore(
    entryId: string | undefined,
    userIndex: number,
  ): Promise<{ previousSessionFile?: string; isLastTurn: boolean }> {
    this.ensureOpen();
    this.clearSuggestion();
    if (this.agentActive) {
      await this.abort().catch(() => undefined);
      this.agentActive = false;
      this.finalizeAssistant(false);
    }
    const previousSessionFile = this.meta.sessionFile;
    const users = this.transcript.filter(
      (it): it is MessageItem => it.kind === 'message' && it.role === 'user',
    );
    const target = users[userIndex];
    if (!target || (entryId && target.entryId && entryId !== target.entryId)) {
      throw new Error('This message has changed. Reload the conversation before editing.');
    }
    const forkMsgs = await this.getForkMessages();
    if (!target.entryId) this.matchUserEntries(users, forkMsgs);
    const targetEntryId = target.entryId;
    // get_fork_messages contains hidden branches too, and can omit image-only
    // messages. Only a fully matched, linear session is safe to replace.
    const isLastTurn = userIndex === users.length - 1 && users.length === forkMsgs.length
      && users.every((user, index) => user.entryId === forkMsgs[index].entryId);

    if (targetEntryId) {
      const res = await this.fork(targetEntryId);
      if (res.cancelled) throw new Error('Rewind cancelled');
      return { previousSessionFile: res.previousSessionFile ?? previousSessionFile, isLastTurn };
    }

    // Fallback when rewinding the very first aborted turn before pi persisted any forkable entry
    if (users.length !== 1 || forkMsgs.length || (previousSessionFile && fs.existsSync(previousSessionFile))) {
      throw new Error('Cannot locate the original message. Reload the conversation before editing.');
    }
    const prevModel = this.meta.model;
    const prevThinking = this.meta.thinking;
    const result = await this.rpc.send({ type: 'new_session' }, 30_000);
    if (isRecord(result) && result.cancelled) throw new Error('Rewind cancelled');
    const state = parseState(await this.rpc.send({ type: 'get_state' }, 15_000));
    this.applyState(state);
    await this.reloadTranscriptFromFile(undefined);
    if (prevModel && this.meta.model !== prevModel) {
      await this.setModel(prevModel).catch(() => undefined);
    }
    if (prevThinking && this.meta.thinking !== prevThinking) {
      await this.setThinking(prevThinking).catch(() => undefined);
    }
    this.emitMeta();
    return { previousSessionFile, isLastTurn: true };
  }

  private async reloadTranscriptFromFile(sessionFile?: string): Promise<void> {
    this.transcript.length = 0;
    this.itemsBySeq.clear();
    this.toolSeqById.clear();
    this.activeAssistant = undefined;
    this.activeUserSeq = undefined;
    this.activeRetryNoticeSeq = undefined;
    this.lastErrorNoticeSeq = undefined;
    this.sequence = 0;
    this.lastStats = null;
    this.totalGenTokens = 0;
    this.totalGenMs = 0;

    if (sessionFile && fs.existsSync(sessionFile)) {
      try {
        const detail = await readDiskSessionDetail(sessionFile);
        let maxSeq = 0;
        for (const item of detail.transcript) {
          const cloned = cloneItem(item);
          this.transcript.push(cloned);
          this.itemsBySeq.set(cloned.seq, cloned);
          if (cloned.kind === 'tool' && cloned.call.id) {
            this.toolSeqById.set(cloned.call.id, cloned.seq);
          }
          if (cloned.kind === 'message' && cloned.turnStats?.outputTokens && cloned.turnStats.durationMs) {
            this.totalGenTokens += cloned.turnStats.outputTokens;
            this.totalGenMs += cloned.turnStats.durationMs;
          }
          if (cloned.seq > maxSeq) maxSeq = cloned.seq;
        }
        this.sequence = maxSeq + 10;
        this.lastStats = detail.stats;
      } catch {
        /* start with empty transcript if file unreadable */
      }
    }

    this.emit({
      sessionId: this.id,
      kind: 'transcript_reset',
      items: this.transcript.map(cloneItem),
    });
  }

  private async syncUserEntryIds(): Promise<void> {
    if (this.closed || this.meta.status === 'closed' || this.meta.status === 'error') return;
    try {
      const forkMsgs = await this.getForkMessages();
      if (forkMsgs.length === 0) return;
      const userItems = this.transcript.filter(
        (it): it is MessageItem => it.kind === 'message' && it.role === 'user',
      );
      this.matchUserEntries(userItems, forkMsgs);
    } catch {
      /* ignore transient rpc failure */
    }
  }

  private matchUserEntries(users: MessageItem[], messages: ForkableMessage[]): void {
    // Older entries may have been clipped by the transcript limit. Match
    // the newly appended suffix from the end, never by absolute row index.
    let index = messages.length - 1;
    for (let i = users.length - 1; i >= 0 && index >= 0; i--) {
      const user = users[i];
      if (user.entryId) break;
      const candidate = messages[index];
      if (stripPiImageMeta(candidate.text).trim() !== user.text.trim()) {
        if (!user.text.trim() && user.images?.length) continue;
        break;
      }
      index--;
      user.entryId = candidate.entryId;
      this.emitTranscript(user);
    }
  }

  async restoreAfterFailedEdit(previousFile: string): Promise<void> {
    if (previousFile === this.meta.sessionFile || !fs.existsSync(previousFile)) return;
    const result = await this.rpc.send({ type: 'switch_session', sessionPath: previousFile }, 30_000);
    if (isRecord(result) && result.cancelled) throw new Error('Restoring the conversation was cancelled');
    const state = parseState(await this.rpc.send({ type: 'get_state' }, 15_000));
    this.applyState(state);
    await this.reloadTranscriptFromFile(state.sessionFile);
    this.emitMeta();
  }

  async clone(): Promise<{ cancelled: boolean; state?: RawState }> {
    this.ensureOpen();
    const raw = await this.rpc.send({ type: 'clone' }, 30_000);
    const rec = isRecord(raw) ? raw : {};
    if (rec.cancelled === true) return { cancelled: true };
    const state = parseState(await this.rpc.send({ type: 'get_state' }, 15_000));
    this.applyState(state);
    this.emitMeta();
    return { cancelled: false, state };
  }

  async exportHtml(outputPath?: string): Promise<string | undefined> {
    this.ensureOpen();
    const raw = await this.rpc.send(
      outputPath ? { type: 'export_html', outputPath } : { type: 'export_html' },
      30_000,
    );
    return isRecord(raw) ? stringValue(raw.path) : undefined;
  }

  async respondExtensionUi(response: ExtensionUiResponsePayload): Promise<void> {
    this.ensureOpen();
    await this.rpc.sendUnchecked({
      type: 'extension_ui_response',
      id: response.id,
      ...(response.cancelled ? { cancelled: true } : {}),
      ...(response.value !== undefined ? { value: response.value } : {}),
      ...(response.confirmed !== undefined ? { confirmed: response.confirmed } : {}),
    });
  }

  getAverageTokPerSec(): number | undefined {
    if (this.totalGenMs < 150 || this.totalGenTokens <= 0) return undefined;
    return Math.max(1, Math.round((this.totalGenTokens / this.totalGenMs) * 1000));
  }

  private async refreshStats(): Promise<void> {
    if (this.closed || this.meta.status === 'closed' || this.meta.status === 'error') return;
    const stats = await this.getStats();
    if (stats && !this.closed) {
      this.emit({ sessionId: this.id, kind: 'stats', stats });
    }
  }

  private getModelHint(): { provider?: string; model?: string; cwd: string } {
    return {
      ...(this.currentProvider ? { provider: this.currentProvider } : {}),
      ...(this.meta.model ? { model: this.meta.model } : {}),
      cwd: this.cwd,
    };
  }

  private cancelAutoTitle(): void {
    this.titleGenId += 1;
    this.titleAbort?.abort();
    this.titleAbort = null;
    this.pendingAutoTitleFromReply = false;
    if (this.meta.titleGenerating) {
      this.meta.titleGenerating = false;
      this.emitMeta();
    }
  }

  private async runAutoTitle(sourceText: string, fromAssistantReply: boolean): Promise<void> {
    this.titleAbort?.abort();
    const genId = ++this.titleGenId;
    const controller = new AbortController();
    this.titleAbort = controller;

    if (!this.meta.titleGenerating) {
      this.meta.titleGenerating = true;
      this.emitMeta();
    }

    let generated: string | null = null;
    try {
      generated = await generateSessionTitle(sourceText, this.getModelHint(), {
        fromAssistantReply,
        signal: controller.signal,
      });
    } catch {
      generated = null;
    } finally {
      if (this.titleAbort === controller) {
        this.titleAbort = null;
      }
    }

    if (this.closed || this.manuallyNamed || genId !== this.titleGenId) {
      return;
    }

    const finalTitle = generated || fallbackSnippetTitle(sourceText);
    this.meta.titleGenerating = false;
    if (finalTitle) {
      this.meta.name = finalTitle;
      this.emitMeta();
      try {
        await this.rpc.send({ type: 'set_session_name', name: finalTitle }, 15_000);
      } catch {
        /* best-effort persistence */
      }
    } else {
      this.emitMeta();
    }
  }

  private clearSuggestion(): void {
    this.followUpGenId += 1;
    this.followUpAbort?.abort();
    this.followUpAbort = null;
    if (this.lastSuggestion !== null) {
      this.lastSuggestion = null;
      this.emit({ sessionId: this.id, kind: 'suggestion', text: null });
    }
  }

  private async runFollowUpSuggestion(): Promise<void> {
    this.followUpAbort?.abort();
    const genId = ++this.followUpGenId;
    const controller = new AbortController();
    this.followUpAbort = controller;

    const snapshotItems = this.transcript.map(cloneItem);
    let suggested: string | null = null;
    try {
      suggested = await generateFollowUpSuggestion(snapshotItems, this.getModelHint(), {
        signal: controller.signal,
      });
    } catch {
      suggested = null;
    } finally {
      if (this.followUpAbort === controller) {
        this.followUpAbort = null;
      }
    }

    if (this.closed || this.agentActive || genId !== this.followUpGenId) {
      return;
    }

    if (suggested) {
      this.lastSuggestion = suggested;
      this.emit({ sessionId: this.id, kind: 'suggestion', text: suggested });
    }
  }

  async close(notifyClosed = true): Promise<void> {
    if (this.closePromise) return this.closePromise;
    this.closePromise = (async () => {
      this.closed = true;
      this.agentActive = false;
      this.compacting = false;
      this.flushPendingDelta();
      this.cancelAutoTitle();
      this.clearSuggestion();
      this.finalizeInterruptedItems('Session closed');
      try {
        await this.rpc.close();
      } finally {
        this.meta.status = 'closed';
        this.meta.error = undefined;
        if (notifyClosed) this.emitMeta();
      }
    })();
    return this.closePromise;
  }

  private async resolveModelTarget(requested: string): Promise<ModelTarget> {
    const requestedValue = requested.trim();
    if (!requestedValue) throw new Error('A model id is required');

    const models = this.modelCache ??= await availableModels(this.rpc);
    const fullyQualified = models.find((model) => `${model.provider}/${model.id}` === requestedValue);
    if (fullyQualified) return { provider: fullyQualified.provider, modelId: fullyQualified.id };

    const preferred =
      models.find(
        (model) => model.id === requestedValue && (!this.currentProvider || model.provider === this.currentProvider),
      ) ?? models.find((model) => model.id === requestedValue);
    if (preferred) return { provider: preferred.provider, modelId: preferred.id };

    const slashIndex = requestedValue.indexOf('/');
    if (slashIndex > 0 && slashIndex < requestedValue.length - 1) {
      return {
        provider: requestedValue.slice(0, slashIndex),
        modelId: requestedValue.slice(slashIndex + 1),
      };
    }

    if (this.currentProvider) {
      return { provider: this.currentProvider, modelId: requestedValue };
    }

    throw new Error(`Could not determine a provider for model: ${requestedValue}`);
  }

  private applyState(state: RawState): void {
    if (state.provider) this.currentProvider = state.provider;
    if (state.model) {
      this.meta.model = this.currentProvider ? `${this.currentProvider}/${state.model}` : state.model;
    }
    if (state.thinking) this.meta.thinking = state.thinking;
    if (state.sessionFile) this.meta.sessionFile = state.sessionFile;
    if (!this.manuallyNamed && state.sessionName) this.meta.name = state.sessionName;
  }

  private refreshStatus(): void {
    if (this.closed || this.meta.status === 'error') return;
    const status: SessionStatus = this.agentActive || this.compacting ? 'running' : 'idle';
    if (this.meta.status !== status) {
      this.meta.status = status;
      this.emitMeta();
    }
  }

  private emitMeta(): void {
    const meta = this.snapshot();
    const signature = JSON.stringify(meta);
    if (signature === this.lastMetaSignature) return;
    this.lastMetaSignature = signature;
    this.emit({ sessionId: this.id, kind: 'meta', meta });
  }

  private flushPendingDelta(): void {
    if (this.deltaFlushTimer !== null) {
      clearTimeout(this.deltaFlushTimer);
      this.deltaFlushTimer = null;
    }
    const pending = this.pendingDelta;
    if (!pending) return;
    this.pendingDelta = null;
    try {
      this.emitEvent({
        sessionId: this.id,
        kind: pending.kind,
        seq: pending.seq,
        text: pending.text,
      });
    } catch {
      // A renderer listener must not break protocol handling.
    }
  }

  private emit(event: SessionEvent): void {
    if (event.kind === 'delta' || event.kind === 'thinking_delta') {
      if (
        this.pendingDelta &&
        this.pendingDelta.kind === event.kind &&
        this.pendingDelta.seq === event.seq
      ) {
        this.pendingDelta.text += event.text;
      } else {
        this.flushPendingDelta();
        this.pendingDelta = { kind: event.kind, seq: event.seq, text: event.text };
      }
      if (this.deltaFlushTimer === null) {
        this.deltaFlushTimer = setTimeout(() => this.flushPendingDelta(), DELTA_COALESCE_MS);
      }
      return;
    }

    // Flush buffered deltas before any structural event so event ordering stays exact.
    this.flushPendingDelta();
    try {
      this.emitEvent(event);
    } catch {
      // A renderer listener must not break protocol handling.
    }
  }

  private handleEvent(event: PiEvent): void {
    if (this.closed) return;
    try {
      this.reduceEvent(event);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.addNotice('error', `Could not process pi event ${event.type}: ${message}`);
    }
    // Never forward high-frequency message_update / tool_execution_update payloads over IPC:
    // they carry full partial message snapshots (tens of KB per token) and are already reduced above.
    if (event.type === 'agent_settled') {
      this.emit({ sessionId: this.id, kind: 'raw', event: { type: 'agent_settled' } });
    }
  }

  private reduceEvent(event: PiEvent): void {
    switch (event.type) {
      case 'agent_start':
        this.agentActive = true;
        this.clearSuggestion();
        this.speedStartMs = 0;
        this.speedStartOut = 0;
        this.speedLastEmitMs = 0;
        this.refreshStatus();
        break;
      case 'agent_settled':
        this.agentActive = false;
        this.meta.lastActiveAt = Date.now();
        this.finalizeInterruptedItems('Tool execution failed', true);
        this.refreshStatus();
        this.emitMeta();
        void this.refreshStats();
        void this.syncUserEntryIds();
        if (this.pendingAutoTitleFromReply && !this.manuallyNamed) {
          this.pendingAutoTitleFromReply = false;
          const lastAssistant = [...this.transcript]
            .reverse()
            .find(
              (it): it is MessageItem =>
                it.kind === 'message' && it.role === 'assistant' && Boolean(it.text.trim()),
            );
          if (lastAssistant) {
            void this.runAutoTitle(lastAssistant.text, true);
          } else if (this.meta.titleGenerating) {
            this.meta.titleGenerating = false;
            this.emitMeta();
          }
        }
        void this.runFollowUpSuggestion();
        break;
      case 'message_start':
        this.handleMessageStart(event.message);
        break;
      case 'message_update': {
        const msgUsage = isRecord(event.message) ? event.message.usage : event.usage;
        this.trackStreamingSpeed(msgUsage);
        this.handleMessageUpdate(event.assistantMessageEvent);
        break;
      }
      case 'message_end':
        this.handleMessageEnd(event.message);
        break;
      case 'tool_execution_start':
        this.handleToolStart(event);
        break;
      case 'tool_execution_update':
        this.handleToolUpdate(event);
        break;
      case 'tool_execution_end':
        this.handleToolEnd(event);
        break;
      case 'queue_update':
        this.handleQueueUpdate(event);
        break;
      case 'compaction_start':
        this.compacting = true;
        this.refreshStatus();
        this.addNotice('info', `Compacting context (${stringValue(event.reason) ?? 'manual'})...`);
        break;
      case 'compaction_end':
        this.handleCompactionEnd(event);
        break;
      case 'auto_retry_start': {
        const notice = this.upsertNotice(
          this.activeRetryNoticeSeq ?? this.lastErrorNoticeSeq,
          'warn',
          this.retryStartText(event),
        );
        this.activeRetryNoticeSeq = notice.seq;
        this.lastErrorNoticeSeq = undefined;
        break;
      }
      case 'auto_retry_end':
        if (event.success === true) {
          this.clearNotice(this.activeRetryNoticeSeq);
          this.activeRetryNoticeSeq = undefined;
          this.lastErrorNoticeSeq = undefined;
        } else {
          const msg = `Retry failed${event.finalError ? `: ${String(event.finalError)}` : ''}`;
          const notice = this.upsertNotice(
            this.activeRetryNoticeSeq ?? this.lastErrorNoticeSeq,
            'error',
            msg,
          );
          this.activeRetryNoticeSeq = undefined;
          this.lastErrorNoticeSeq = notice.seq;
        }
        break;
      case 'summarization_retry_scheduled': {
        const notice = this.upsertNotice(
          this.activeRetryNoticeSeq,
          'warn',
          this.retryStartText(event, 'Summarization'),
        );
        this.activeRetryNoticeSeq = notice.seq;
        break;
      }
      case 'summarization_retry_finished':
        this.clearNotice(this.activeRetryNoticeSeq);
        this.activeRetryNoticeSeq = undefined;
        break;
      case 'thinking_level_changed': {
        const level = stringValue(event.level);
        if (level) {
          this.meta.thinking = level;
          this.emitMeta();
        }
        break;
      }
      case 'session_info_changed': {
        const name = stringValue(event.name);
        if (name) {
          this.meta.name = name;
          this.emitMeta();
        }
        break;
      }
      case 'extension_error':
        this.addNotice(
          'error',
          `Extension error${event.event ? ` in ${String(event.event)}` : ''}: ${
            stringValue(event.error) ?? 'Unknown extension failure'
          }`,
        );
        break;
      case 'extension_ui_request':
        this.handleExtensionUi(event);
        break;
      default:
        break;
    }
  }

  private trackStreamingSpeed(usage: unknown): void {
    const now = Date.now();
    if (isRecord(usage)) {
      const out = typeof usage.output === 'number' && Number.isFinite(usage.output) ? usage.output : 0;
      if (out > 0) {
        if (this.speedStartMs === 0) {
          this.speedStartMs = now;
          this.speedStartOut = out;
          return;
        }
        if (now - this.speedLastEmitMs < 400) return;
        const elapsedSec = (now - this.speedStartMs) / 1000;
        const deltaOut = out - this.speedStartOut;
        if (elapsedSec >= 0.35 && deltaOut > 1) {
          this.speedLastEmitMs = now;
          const live = Math.max(1, Math.round(deltaOut / elapsedSec));
          this.emit({
            sessionId: this.id,
            kind: 'speed',
            tokPerSec: live,
            avgTokPerSec: this.getAverageTokPerSec() ?? live,
          });
        }
        return;
      }
    }

    // Fallback live estimate from streamed characters when provider only reports usage at message_end
    const cur = this.activeAssistant;
    if (!cur || !cur.firstDeltaAt || cur.deltaChars < 12) return;
    if (now - this.speedLastEmitMs < 400) return;
    const elapsedSec = (now - cur.firstDeltaAt) / 1000;
    if (elapsedSec >= 0.35) {
      this.speedLastEmitMs = now;
      const estTokens = cur.deltaChars / 3.2;
      const live = Math.max(1, Math.round(estTokens / elapsedSec));
      this.emit({
        sessionId: this.id,
        kind: 'speed',
        tokPerSec: live,
        avgTokPerSec: this.getAverageTokPerSec() ?? live,
      });
    }
  }

  private handleMessageStart(messageValue: unknown): void {
    if (!isRecord(messageValue)) return;
    const role = stringValue(messageValue.role);
    if (role === 'user') {
      const text = stripPiImageMeta(textFromContent(messageValue.content));
      const images = imagesFromContent(messageValue.content);
      if (!text && images.length === 0) return;
      this.clearNotice(this.activeRetryNoticeSeq);
      this.activeRetryNoticeSeq = undefined;
      this.lastErrorNoticeSeq = undefined;
      const item = this.addMessage('user', text, false, images);
      this.activeUserSeq = item.seq;
      return;
    }

    if (role === 'assistant') {
      this.activeAssistant = {
        seq: 0,
        text: '',
        thinking: '',
        startedAt: numOrZero(messageValue.timestamp) || Date.now(),
        model: stringValue(messageValue.model) ?? this.meta.model,
        deltaChars: 0,
        blocks: new Map(),
        thinkingBlocks: new Map(),
      };
      this.syncToolCallsFromMessage(messageValue);
      return;
    }

    if (role === 'toolResult') {
      this.finalizeToolFromResultMessage(messageValue);
    }
  }

  private handleMessageUpdate(updateValue: unknown): void {
    if (!isRecord(updateValue)) return;
    const updateType = stringValue(updateValue.type);
    if (!updateType) return;

    if (updateType === 'thinking_start') {
      const index = this.contentIndex(updateValue);
      const item = this.ensureAssistantMessage();
      if (this.activeAssistant) {
        if (!this.activeAssistant.thinkingStartedAt) {
          this.activeAssistant.thinkingStartedAt = Date.now();
        }
        if (!this.activeAssistant.thinkingBlocks.has(index)) {
          this.activeAssistant.thinkingBlocks.set(index, '');
        }
      }
      item.thinkingStreaming = true;
      this.emitTranscript(item);
      return;
    }

    if (updateType === 'thinking_delta') {
      const delta = typeof updateValue.delta === 'string' ? updateValue.delta : '';
      if (!delta) return;
      const item = this.ensureAssistantMessage();
      if (this.activeAssistant) {
        const now = Date.now();
        if (!this.activeAssistant.thinkingStartedAt) this.activeAssistant.thinkingStartedAt = now;
        if (!this.activeAssistant.firstDeltaAt) this.activeAssistant.firstDeltaAt = now;
        this.activeAssistant.deltaChars += delta.length;
      }
      this.applyThinkingBlock(this.contentIndex(updateValue), delta, true);
      item.thinking = this.activeAssistant?.thinking ?? item.thinking;
      item.thinkingStreaming = true;
      this.emit({ sessionId: this.id, kind: 'thinking_delta', seq: item.seq, text: delta });
      this.trackStreamingSpeed(undefined);
      return;
    }

    if (updateType === 'thinking_end') {
      const content =
        typeof updateValue.content === 'string'
          ? updateValue.content
          : typeof updateValue.thinking === 'string'
            ? updateValue.thinking
            : '';
      const item = this.ensureAssistantMessage();
      if (content) {
        this.applyThinkingBlock(this.contentIndex(updateValue), content, false);
      }
      item.thinking = this.activeAssistant?.thinking ?? item.thinking;
      item.thinkingStreaming = false;
      if (this.activeAssistant?.thinkingStartedAt) {
        item.thinkingMs = Math.max(0, Date.now() - this.activeAssistant.thinkingStartedAt);
      }
      this.emitTranscript(item);
      return;
    }

    if (updateType === 'text_start') {
      const index = this.contentIndex(updateValue);
      const item = this.ensureAssistantMessage();
      if (item.thinkingStreaming) {
        item.thinkingStreaming = false;
        if (this.activeAssistant?.thinkingStartedAt && !item.thinkingMs) {
          item.thinkingMs = Math.max(0, Date.now() - this.activeAssistant.thinkingStartedAt);
        }
      }
      if (this.activeAssistant && !this.activeAssistant.blocks.has(index)) {
        this.activeAssistant.blocks.set(index, '');
      }
      item.text = this.activeAssistant?.text ?? item.text;
      return;
    }

    if (updateType === 'text_delta') {
      const delta = typeof updateValue.delta === 'string' ? updateValue.delta : '';
      const item = this.ensureAssistantMessage();
      if (this.activeAssistant && delta) {
        if (!this.activeAssistant.firstDeltaAt) this.activeAssistant.firstDeltaAt = Date.now();
        this.activeAssistant.deltaChars += delta.length;
      }
      this.applyAssistantBlock(this.contentIndex(updateValue), delta, true);
      item.text = this.activeAssistant?.text ?? item.text;
      this.emit({ sessionId: this.id, kind: 'delta', seq: item.seq, text: delta });
      this.trackStreamingSpeed(undefined);
      return;
    }

    if (updateType === 'text_end') {
      const text = typeof updateValue.content === 'string' ? updateValue.content : '';
      const item = this.ensureAssistantMessage();
      if (text) this.applyAssistantBlock(this.contentIndex(updateValue), text, false);
      item.text = this.activeAssistant?.text ?? text;
      this.emitTranscript(item);
      return;
    }

    if (updateType === 'toolcall_start') {
      const id = stringValue(updateValue.id);
      const name = stringValue(updateValue.toolName) ?? 'tool';
      if (!id) return;
      const tool = this.ensureToolItem(id, name);
      if (tool.call.status !== 'running') {
        tool.call.status = 'pending';
        this.emitTranscript(tool);
      }
      return;
    }

    if (updateType === 'toolcall_end') {
      const call = isRecord(updateValue.toolCall) ? updateValue.toolCall : undefined;
      if (!call) return;
      const id = stringValue(call.id);
      if (!id) return;
      const tool = this.ensureToolItem(id, stringValue(call.name) ?? 'tool');
      tool.call.name = stringValue(call.name) ?? tool.call.name;
      tool.call.input = call.arguments;
      if (tool.call.status !== 'running') tool.call.status = 'pending';
      this.emitTranscript(tool);
    }
  }

  private handleMessageEnd(messageValue: unknown): void {
    if (!isRecord(messageValue)) return;
    const role = stringValue(messageValue.role);

    if (role === 'user') {
      const text = stripPiImageMeta(textFromContent(messageValue.content));
      const images = imagesFromContent(messageValue.content);
      const existing = this.activeUserSeq ? this.itemsBySeq.get(this.activeUserSeq) : undefined;
      if (existing?.kind === 'message') {
        existing.text = text;
        if (images.length > 0) existing.images = images;
        this.emitTranscript(existing);
      } else if (text || images.length > 0) {
        this.addMessage('user', text, false, images);
      }
      this.activeUserSeq = undefined;
      return;
    }

    if (role === 'assistant') {
      // Some providers send only the stop reason when aborting a response.
      // Keep any text that already reached the renderer in the live history.
      const text = textFromContent(messageValue.content) || this.activeAssistant?.text || '';
      const thinking = thinkingFromContent(messageValue.content) || this.activeAssistant?.thinking || '';
      const toolUsage = isRecord(messageValue.usage) && Array.isArray(messageValue.content)
        && messageValue.content.some((block) => isRecord(block) && block.type === 'toolCall');
      const hasMessage = Boolean(this.activeAssistant?.seq) || text.length > 0 || thinking.length > 0 || toolUsage;
      if (hasMessage) {
        const item = this.ensureAssistantMessage();
        const now = Date.now();
        item.text = text;
        if (thinking) item.thinking = thinking;
        item.thinkingStreaming = false;
        if (this.activeAssistant?.thinkingStartedAt && !item.thinkingMs) {
          item.thinkingMs = Math.max(0, now - this.activeAssistant.thinkingStartedAt);
        }
        item.streaming = false;

        const metadata = assistantMetadata(
          messageValue, now, this.activeAssistant?.model ?? this.meta.model, this.activeAssistant?.startedAt,
        );
        Object.assign(item, metadata);
        const stats = metadata.turnStats;
        if (stats?.outputTokens && stats.durationMs && stats.tokPerSec) {
          this.totalGenTokens += stats.outputTokens;
          this.totalGenMs += stats.durationMs;
          this.emit({
            sessionId: this.id,
            kind: 'speed',
            tokPerSec: stats.tokPerSec,
            avgTokPerSec: this.getAverageTokPerSec(),
          });
        }

        if (this.activeAssistant) {
          this.activeAssistant.text = text;
          this.activeAssistant.thinking = thinking;
        }
        this.emitTranscript(item);
      }

      const stopReason = stringValue(messageValue.stopReason);
      const errorMessage = stringValue(messageValue.errorMessage);
      if (stopReason === 'error') {
        const notice = this.upsertNotice(
          this.activeRetryNoticeSeq ?? this.lastErrorNoticeSeq,
          'error',
          errorMessage ?? 'Assistant response failed',
        );
        this.lastErrorNoticeSeq = notice.seq;
      } else if (stopReason === 'aborted') {
        this.clearNotice(this.activeRetryNoticeSeq);
        this.activeRetryNoticeSeq = undefined;
        this.lastErrorNoticeSeq = undefined;
        this.addNotice('info', 'Assistant response aborted', 'aborted');
      } else {
        this.clearNotice(this.activeRetryNoticeSeq);
        this.activeRetryNoticeSeq = undefined;
        this.lastErrorNoticeSeq = undefined;
      }

      this.syncToolCallsFromMessage(messageValue);
      this.activeAssistant = undefined;
      return;
    }

    if (role === 'toolResult') {
      this.finalizeToolFromResultMessage(messageValue);
    }
  }

  private handleToolStart(event: PiEvent): void {
    const id = stringValue(event.toolCallId);
    if (!id) return;
    const name = stringValue(event.toolName) ?? 'tool';
    const item = this.getItemForTool(id, name);
    item.call.name = name;
    item.call.input = event.args ?? item.call.input;
    item.call.status = 'running';
    item.call.error = undefined;
    this.emitTranscript(item);
  }

  private handleToolUpdate(event: PiEvent): void {
    const id = stringValue(event.toolCallId);
    if (!id) return;
    const item = this.getItemForTool(id, stringValue(event.toolName) ?? 'tool');
    item.call.name = stringValue(event.toolName) ?? item.call.name;
    item.call.input = event.args ?? item.call.input;
    item.call.status = 'running';
    item.call.output = toolOutput(event.partialResult);
    this.emitTranscript(item);
  }

  private handleToolEnd(event: PiEvent): void {
    const id = stringValue(event.toolCallId);
    if (!id) return;
    const item = this.getItemForTool(id, stringValue(event.toolName) ?? 'tool');
    item.call.name = stringValue(event.toolName) ?? item.call.name;
    const output = toolOutput(event.result);
    if (output) item.call.output = output;
    const isError = event.isError === true;
    item.call.status = isError ? 'error' : 'ok';
    item.call.error = isError ? item.call.output || 'Tool execution failed' : undefined;
    this.emitTranscript(item);
  }

  private finalizeToolFromResultMessage(messageValue: Record<string, unknown>): void {
    const id = stringValue(messageValue.toolCallId);
    if (!id) return;
    const item = this.getItemForTool(id, stringValue(messageValue.toolName) ?? 'tool');
    item.call.name = stringValue(messageValue.toolName) ?? item.call.name;
    const output = textFromContent(messageValue.content);
    if (output) item.call.output = clampToolOutput(output);
    const isError = messageValue.isError === true;
    item.call.status = isError ? 'error' : 'ok';
    item.call.error = isError ? item.call.output || 'Tool execution failed' : undefined;
    this.emitTranscript(item);
  }

  private syncToolCallsFromMessage(messageValue: Record<string, unknown>): void {
    if (!Array.isArray(messageValue.content)) return;
    for (const block of messageValue.content) {
      if (!isRecord(block) || block.type !== 'toolCall') continue;
      const id = stringValue(block.id);
      if (!id) continue;
      const item = this.ensureToolItem(id, stringValue(block.name) ?? 'tool');
      item.call.name = stringValue(block.name) ?? item.call.name;
      item.call.input = block.arguments ?? item.call.input;
      this.emitTranscript(item);
    }
  }

  private handleQueueUpdate(event: PiEvent): void {
    const steering = stringList(event.steering);
    const followUp = stringList(event.followUp);
    this.queuedSteering = steering;
    this.queuedFollowUps = followUp;
    this.emit({
      sessionId: this.id,
      kind: 'queue',
      queue: { steering: [...steering], followUp: [...followUp] },
    });
  }

  private handleCompactionEnd(event: PiEvent): void {
    this.compacting = false;
    const result = isRecord(event.result) ? event.result : undefined;
    const errorMessage = stringValue(event.errorMessage);
    if (errorMessage) {
      const detail = errorMessage.replace(/^compaction failed:\s*/i, '');
      this.addNotice('error', `Compaction failed: ${detail}`);
    } else if (event.aborted === true) {
      this.addNotice('warn', 'Compaction aborted');
    } else {
      const tokensBefore = typeof result?.tokensBefore === 'number' ? result.tokensBefore : undefined;
      const tokensAfter =
        typeof result?.estimatedTokensAfter === 'number' ? result.estimatedTokensAfter : undefined;
      const detail =
        tokensBefore !== undefined && tokensAfter !== undefined
          ? ` (${tokensBefore.toLocaleString()} -> ${tokensAfter.toLocaleString()} tokens)`
          : '';
      this.addNotice('info', `Context compacted${detail}`);
    }
    this.refreshStatus();
    void this.refreshStats();
  }

  private retryStartText(event: PiEvent, prefix = 'Retrying'): string {
    const attempt = event.attempt !== undefined ? String(event.attempt) : '?';
    const maxAttempts = event.maxAttempts !== undefined ? String(event.maxAttempts) : '?';
    const delay =
      typeof event.delayMs === 'number' ? ` in ${Math.max(0, Math.round(event.delayMs / 1000))}s` : '';
    const error = stringValue(event.errorMessage);
    return `${prefix} (attempt ${attempt}/${maxAttempts})${delay}${error ? `: ${error}` : ''}`;
  }

  private addedMessages(previous: string[], next: string[]): number {
    const remaining = new Map<string, number>();
    for (const message of previous) {
      remaining.set(message, (remaining.get(message) ?? 0) + 1);
    }

    let added = 0;
    for (const message of next) {
      const count = remaining.get(message) ?? 0;
      if (count > 0) remaining.set(message, count - 1);
      else added += 1;
    }
    return added;
  }

  private handleExtensionUi(event: PiEvent): void {
    const id = stringValue(event.id) ?? `ext-${Date.now()}`;
    const method = stringValue(event.method);
    if (!method) return;

    const supported = new Set<ExtensionUiRequest['method']>([
      'select',
      'confirm',
      'input',
      'editor',
      'notify',
      'setStatus',
      'setWidget',
      'setTitle',
      'set_editor_text',
    ]);
    if (!supported.has(method as ExtensionUiRequest['method'])) return;

    if (method === 'notify') {
      const message = stringValue(event.message) ?? 'Extension notification';
      const notifyType = stringValue(event.notifyType);
      const level = notifyType === 'error' ? 'error' : notifyType === 'warning' ? 'warn' : 'info';
      this.addNotice(level, message);
    }

    const request: ExtensionUiRequest = {
      sessionId: this.id,
      id,
      method: method as ExtensionUiRequest['method'],
      title: stringValue(event.title),
      message: stringValue(event.message),
      options: Array.isArray(event.options) ? stringList(event.options) : undefined,
      placeholder: stringValue(event.placeholder),
      prefill: typeof event.prefill === 'string' ? event.prefill : undefined,
      notifyType:
        event.notifyType === 'warning' || event.notifyType === 'error' ? event.notifyType : 'info',
      statusKey: stringValue(event.statusKey),
      statusText: typeof event.statusText === 'string' ? event.statusText : undefined,
      widgetKey: stringValue(event.widgetKey),
      widgetLines: Array.isArray(event.widgetLines) ? stringList(event.widgetLines) : undefined,
      widgetPlacement: event.widgetPlacement === 'belowEditor' ? 'belowEditor' : 'aboveEditor',
      text: typeof event.text === 'string' ? event.text : undefined,
      timeout: typeof event.timeout === 'number' ? event.timeout : undefined,
    };
    this.emit({ sessionId: this.id, kind: 'extension_ui', request });
  }

  private ensureAssistantMessage(): MessageItem {
    if (this.activeAssistant?.seq) {
      const existing = this.itemsBySeq.get(this.activeAssistant.seq);
      if (existing?.kind === 'message') return existing;
    }

    const item = this.addMessage('assistant', this.activeAssistant?.text ?? '', true);
    this.activeAssistant = {
      seq: item.seq,
      text: item.text,
      thinking: this.activeAssistant?.thinking ?? '',
      startedAt: this.activeAssistant?.startedAt,
      model: this.activeAssistant?.model,
      firstDeltaAt: this.activeAssistant?.firstDeltaAt,
      deltaChars: this.activeAssistant?.deltaChars ?? 0,
      thinkingStartedAt: this.activeAssistant?.thinkingStartedAt,
      blocks: this.activeAssistant?.blocks ?? new Map(),
      thinkingBlocks: this.activeAssistant?.thinkingBlocks ?? new Map(),
    };
    return item;
  }

  private contentIndex(update: Record<string, unknown>): number {
    return typeof update.contentIndex === 'number' && Number.isFinite(update.contentIndex)
      ? update.contentIndex
      : 0;
  }

  private applyAssistantBlock(index: number, value: string, append: boolean): void {
    if (!this.activeAssistant) return;
    const previous = this.activeAssistant.blocks.get(index) ?? '';
    this.activeAssistant.blocks.set(index, append ? previous + value : value);
    this.activeAssistant.text = [...this.activeAssistant.blocks.entries()]
      .sort(([left], [right]) => left - right)
      .map(([, text]) => text)
      .join('');
  }

  private applyThinkingBlock(index: number, value: string, append: boolean): void {
    if (!this.activeAssistant) return;
    const previous = this.activeAssistant.thinkingBlocks.get(index) ?? '';
    this.activeAssistant.thinkingBlocks.set(index, append ? previous + value : value);
    this.activeAssistant.thinking = [...this.activeAssistant.thinkingBlocks.entries()]
      .sort(([left], [right]) => left - right)
      .map(([, text]) => text)
      .join('\n');
  }

  private finalizeAssistant(force: boolean): void {
    if (!this.activeAssistant?.seq) return;
    const existing = this.itemsBySeq.get(this.activeAssistant.seq);
    if (existing?.kind === 'message' && (existing.streaming || existing.thinkingStreaming || force)) {
      existing.text = this.activeAssistant.text;
      if (this.activeAssistant.thinking) existing.thinking = this.activeAssistant.thinking;
      existing.streaming = false;
      existing.thinkingStreaming = false;
      this.emitTranscript(existing);
    }
  }

  private ensureToolItem(id: string, name: string): ToolItem {
    const existingSeq = this.toolSeqById.get(id);
    if (existingSeq) {
      const existing = this.itemsBySeq.get(existingSeq);
      if (existing?.kind === 'tool') return existing;
    }

    const call: ToolCall = {
      id,
      name,
      status: 'pending',
    };
    const item: ToolItem = { kind: 'tool', seq: this.nextSequence(), call };
    this.transcript.push(item);
    this.itemsBySeq.set(item.seq, item);
    this.toolSeqById.set(id, item.seq);
    this.emitTranscript(item);
    return item;
  }

  private getItemForTool(id: string, name: string): ToolItem {
    const existingSeq = this.toolSeqById.get(id);
    const existing = existingSeq ? this.itemsBySeq.get(existingSeq) : undefined;
    if (existing?.kind === 'tool') return existing;
    return this.ensureToolItem(id, name);
  }

  private addMessage(
    role: TranscriptRole,
    text: string,
    streaming: boolean,
    images?: ImageAttachment[],
  ): MessageItem {
    const item: MessageItem = {
      kind: 'message',
      seq: this.nextSequence(),
      role,
      text,
      timestamp: Date.now(),
      ...(images && images.length > 0 ? { images } : {}),
      ...(streaming ? { streaming: true } : {}),
    };
    this.transcript.push(item);
    this.itemsBySeq.set(item.seq, item);
    this.emitTranscript(item);
    return item;
  }

  private addNotice(
    level: NoticeItem['level'],
    text: string,
    code?: NoticeItem['code'],
  ): NoticeItem {
    const item: NoticeItem = {
      kind: 'notice',
      seq: this.nextSequence(),
      level,
      text,
      ...(code ? { code } : {}),
    };
    this.transcript.push(item);
    this.itemsBySeq.set(item.seq, item);
    this.emitTranscript(item);
    return item;
  }

  private upsertNotice(
    seq: number | undefined,
    level: NoticeItem['level'],
    text: string,
  ): NoticeItem {
    if (seq !== undefined) {
      const existing = this.itemsBySeq.get(seq);
      if (existing?.kind === 'notice') {
        existing.level = level;
        existing.text = text;
        this.emitTranscript(existing);
        return existing;
      }
    }
    return this.addNotice(level, text);
  }

  private clearNotice(seq: number | undefined): void {
    if (seq === undefined) return;
    const existing = this.itemsBySeq.get(seq);
    if (!existing || existing.kind !== 'notice') return;
    existing.text = '';
    this.itemsBySeq.delete(seq);
    const idx = this.transcript.findIndex((it) => it.kind === 'notice' && it.seq === seq);
    if (idx >= 0) this.transcript.splice(idx, 1);
    this.emitTranscript(existing);
  }

  private nextSequence(): number {
    this.sequence += 1;
    return this.sequence;
  }

  private emitTranscript(item: TranscriptItem): void {
    this.emit({ sessionId: this.id, kind: 'transcript', item: cloneItem(item) });
  }

  private finalizeInterruptedItems(reason: string, agentOnly = false): void {
    for (const item of this.transcript) {
      if (item.kind === 'message' && (item.streaming || item.thinkingStreaming)) {
        item.streaming = false;
        item.thinkingStreaming = false;
        this.emitTranscript(item);
      } else if (item.kind === 'tool' && (item.call.status === 'pending' || item.call.status === 'running')) {
        if (agentOnly && this.manualTools.has(item.call.id)) continue;
        item.call.status = 'error';
        item.call.error = reason;
        this.emitTranscript(item);
      }
    }
    this.activeAssistant = undefined;
    this.activeUserSeq = undefined;
  }

  markProcessFailed(error: Error): void {
    if (this.closed || this.meta.status === 'error') return;
    this.agentActive = false;
    this.compacting = false;
    this.cancelAutoTitle();
    this.clearSuggestion();
    this.finalizeInterruptedItems(error.message);
    this.meta.status = 'error';
    this.meta.error = error.message;
    this.emitMeta();
    this.emit({ sessionId: this.id, kind: 'error', message: error.message });
    this.addNotice('error', error.message);
  }
}

export class SessionManager {
  private readonly liveSessions = new Map<string, Session>();
  private readonly diskSessions = new Map<string, DiskSessionMeta>();
  private readonly diskDetailCache = new Map<string, { mtimeMs: number; detail: DiskSessionDetail }>();
  private readonly startingSessions = new Map<string, Promise<Session>>();
  private readonly emitEvent: (event: SessionEvent) => void;
  private warmSlot: { cwdKey: string; promise: Promise<Session | null> } | null = null;
  private diskLoaded = false;
  private catalog?: { rpc: PiRpc; request: Promise<PiDefaults> };
  private statsModels?: PiModelInfo[];
  private credentialsRevision = 0;

  constructor(emitEvent: (event: SessionEvent) => void) {
    this.emitEvent = (event) => {
      if (event.kind === 'meta') {
        const disk = this.diskSessions.get(event.sessionId);
        if (disk) {
          disk.name = event.meta.name;
          disk.lastActiveAt = event.meta.lastActiveAt ?? disk.lastActiveAt;
          if (event.meta.model) disk.model = event.meta.model;
          if (event.meta.thinking) disk.thinking = event.meta.thinking;
        }
      }
      try {
        emitEvent(event);
      } catch {
        // The main process must keep running if a renderer has already gone away.
      }
    };
  }

  /** Quietly pre-warm 1 idle pi RPC process for a workspace so Home -> Chat start is ~1ms. */
  async warmWorkspace(cwdInput: string): Promise<void> {
    let cwd: string;
    try {
      cwd = path.resolve(cwdInput);
      const st = await fs.promises.stat(cwd);
      if (!st.isDirectory()) return;
    } catch {
      return;
    }

    const cwdKey = normalizePathKey(cwd);
    if (this.warmSlot?.cwdKey === cwdKey) return;

    const previous = this.warmSlot;
    this.warmSlot = null;
    if (previous) {
      void previous.promise.then((s) => s?.close()).catch(() => undefined);
    }

    // Hold events from the warm session until it is claimed by create().
    let active = false;
    const warmSession = new Session({ cwd }, cwd, (event) => {
      if (active) this.emitEvent(event);
    }, undefined, this.credentialsRevision);
    const promise = warmSession
      .start()
      .then(() => {
        (warmSession as unknown as { __activate?: () => void }).__activate = () => {
          active = true;
        };
        return warmSession;
      })
      .catch(async () => {
        await warmSession.close().catch(() => undefined);
        return null;
      });
    this.warmSlot = { cwdKey, promise };
    await promise;
  }

  private async loadDiskSessions(force = false): Promise<void> {
    if (this.diskLoaded && !force) return;
    const scanned = await scanDiskSessions();
    this.diskSessions.clear();
    for (const meta of scanned) {
      // A resumed chat keeps its UI id when pi switches to a new fork file.
      // Keep the original file independently accessible until the next boot.
      let id = meta.id;
      while (this.liveSessions.has(id) &&
          this.liveSessions.get(id)?.snapshot().sessionFile !== meta.sessionFile) {
        id = `${id}-source`;
      }
      if (id !== meta.id) {
        meta.artifacts = meta.artifacts?.map((item) => ({
          ...item, sessionId: id, id: `${id}${item.id.slice(meta.id.length)}`,
        }));
        meta.id = id;
      }
      this.diskSessions.set(id, meta);
    }
    this.diskLoaded = true;
  }

  async create(input: CreateSessionInput): Promise<SessionMeta> {
    const cwd = path.resolve(input.cwd);
    const stats = await fs.promises.stat(cwd);
    if (!stats.isDirectory()) throw new Error(`Session cwd is not a directory: ${cwd}`);

    const cwdKey = normalizePathKey(cwd);
    let session: Session | null = null;

    if (this.warmSlot?.cwdKey === cwdKey) {
      const slot = this.warmSlot;
      this.warmSlot = null;
      const candidate = await slot.promise;
      if (candidate && candidate.snapshot().status === 'idle') {
        try {
          await candidate.adoptForCreate(input);
        } catch (error) {
          await candidate.close();
          throw error;
        }
        (candidate as unknown as { __activate?: () => void }).__activate?.();
        session = candidate;
      } else if (candidate) {
        await candidate.close();
      }
    }

    if (!session) {
      session = new Session(input, cwd, this.emitEvent, undefined, this.credentialsRevision);
      try {
        await session.start();
      } catch (error) {
        await session.close();
        throw error;
      }
    }

    const snap = session.snapshot();
    this.liveSessions.set(session.id, session);
    if (snap.sessionFile) {
      this.diskSessions.set(session.id, {
        ...snap,
        sessionFile: snap.sessionFile,
        fileSize: 0,
        live: false,
      });
    }
    return snap;
  }

  async listSessions(forceRefresh = false): Promise<SessionMeta[]> {
    await this.loadDiskSessions(forceRefresh);

    const byId = new Map<string, SessionMeta>();
    const liveFiles = new Set<string>();

    for (const session of this.liveSessions.values()) {
      const snap = session.snapshot();
      byId.set(snap.id, snap);
      if (snap.sessionFile) liveFiles.add(normalizePathKey(snap.sessionFile));
    }

    for (const disk of this.diskSessions.values()) {
      if (byId.has(disk.id)) continue;
      if (liveFiles.has(normalizePathKey(disk.sessionFile))) continue;
      byId.set(disk.id, { ...disk, live: false });
    }

    return [...byId.values()].sort(
      (a, b) => (b.lastActiveAt ?? b.createdAt) - (a.lastActiveAt ?? a.createdAt),
    );
  }

  async closeSession(id: string): Promise<void> {
    await this.startingSessions.get(id)?.catch(() => undefined);
    const live = this.liveSessions.get(id);
    if (!live) return;
    const snap = live.snapshot();
    try {
      // A completed background task releases its process but keeps its chat.
      await live.close(false);
    } finally {
      this.liveSessions.delete(id);
    }
    if (snap.sessionFile && fs.existsSync(snap.sessionFile)) {
      const dormant: DiskSessionMeta = {
        ...snap,
        sessionFile: snap.sessionFile,
        fileSize: 0,
        live: false,
        status: 'idle',
        error: undefined,
        titleGenerating: false,
      };
      this.removeDiskFile(snap.sessionFile);
      this.diskSessions.set(id, dormant);
      this.emitEvent({ sessionId: id, kind: 'meta', meta: { ...dormant } });
    } else {
      this.diskSessions.delete(id);
      this.emitEvent({ sessionId: id, kind: 'meta', meta: { ...snap, live: false, status: 'closed' } });
    }
  }

  async deleteSession(id: string, trashFile: (filePath: string) => Promise<void>): Promise<void> {
    await this.startingSessions.get(id)?.catch(() => undefined);
    const live = this.liveSessions.get(id);
    const disk = this.diskSessions.get(id);
    const sessionFile = live?.snapshot().sessionFile ?? disk?.sessionFile;
    const fallbackMeta = live?.snapshot() ?? disk;

    if (live) {
      try {
        // Do not tell the renderer the session is gone until trashing succeeds.
        await live.close(false);
      } finally {
        this.liveSessions.delete(id);
      }
    }

    if (sessionFile) {
      this.diskDetailCache.delete(sessionFile);
      try {
        // A just-opened chat may never have written a session file.
        const stat = await fs.promises.stat(sessionFile).catch((error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return null;
          throw error;
        });
        if (stat) await trashFile(sessionFile);
      } catch (error) {
        if (fallbackMeta) {
          const restored: DiskSessionMeta = {
            ...fallbackMeta, sessionFile, fileSize: disk?.fileSize ?? 0,
            live: false, status: 'idle', error: undefined, titleGenerating: false,
          };
          this.removeDiskFile(sessionFile);
          this.diskSessions.set(id, restored);
          this.emitEvent({ sessionId: id, kind: 'meta', meta: restored });
        }
        throw error;
      }
      this.removeDiskFile(sessionFile);
    }

    this.diskSessions.delete(id);
    if (fallbackMeta) {
      this.emitEvent({
        sessionId: id,
        kind: 'meta',
        meta: { ...fallbackMeta, live: false, status: 'closed' },
      });
    }
  }

  private removeDiskFile(sessionFile: string): void {
    const key = normalizePathKey(sessionFile);
    this.diskDetailCache.delete(sessionFile);
    for (const [diskId, disk] of this.diskSessions) {
      if (normalizePathKey(disk.sessionFile) === key) this.diskSessions.delete(diskId);
    }
  }

  async renameSession(id: string, name: string): Promise<SessionMeta> {
    const trimmed = name.trim();
    if (!trimmed) throw new Error('Session name cannot be empty');

    const live = this.liveSessions.get(id);
    if (live) {
      const updated = await live.rename(trimmed);
      const disk = this.diskSessions.get(id);
      if (disk) {
        disk.name = trimmed;
        disk.lastActiveAt = updated.lastActiveAt;
      }
      return updated;
    }

    await this.loadDiskSessions();
    const disk = this.diskSessions.get(id);
    if (!disk) throw new Error(`Unknown session: ${id}`);

    await appendRenameToDiskSession(disk.sessionFile, trimmed);
    disk.name = trimmed;
    disk.lastActiveAt = Date.now();
    this.diskDetailCache.delete(disk.sessionFile);
    const snapshot: SessionMeta = { ...disk, live: false };
    this.emitEvent({ sessionId: id, kind: 'meta', meta: snapshot });
    return snapshot;
  }

  async closeAll(): Promise<void> {
    const warm = this.warmSlot;
    this.warmSlot = null;
    const catalog = this.catalog;
    this.catalog = undefined;
    if (catalog) await catalog.rpc.close().catch(() => undefined);
    await Promise.allSettled(this.startingSessions.values());
    const sessions = [...this.liveSessions.values()];
    this.liveSessions.clear();
    const closers = sessions.map((session) => session.close());
    if (warm) {
      closers.push(warm.promise.then((s) => s?.close()).then(() => undefined));
    }
    await Promise.allSettled(closers);
  }

  async prompt(id: string, text: string, images?: ImageAttachment[]): Promise<void> {
    const session = await this.ensureLive(id);
    await session.prompt(text, images);
  }

  async steer(id: string, text: string, images?: ImageAttachment[]): Promise<void> {
    const session = await this.ensureLive(id);
    await session.steer(text, images);
  }

  async followUp(id: string, text: string, images?: ImageAttachment[]): Promise<void> {
    const session = await this.ensureLive(id);
    await session.followUp(text, images);
  }

  async clearQueue(id: string): Promise<SessionQueue> {
    const live = this.liveSessions.get(id);
    if (!live) return { steering: [], followUp: [] };
    return live.clearQueue();
  }

  async abort(id: string): Promise<void> {
    const live = this.liveSessions.get(id);
    if (!live) return;
    await live.abort();
  }

  async getTranscript(id: string): Promise<TranscriptItem[]> {
    const live = this.liveSessions.get(id);
    if (live) return live.getTranscript();

    await this.loadDiskSessions();
    const disk = this.diskSessions.get(id);
    if (!disk) throw new Error(`Unknown session: ${id}`);
    const detail = await this.readDiskDetailCached(disk);
    return detail.transcript.map(cloneItem);
  }

  async getStats(id: string): Promise<SessionStats | null> {
    const live = this.liveSessions.get(id);
    if (live) return live.getStats();

    await this.loadDiskSessions();
    const disk = this.diskSessions.get(id);
    if (!disk) return null;
    const detail = await this.readDiskDetailCached(disk);
    const stats = structuredClone(detail.stats);
    const ctx = stats.contextUsage;
    if (ctx && ctx.percent === null && ctx.tokens !== null && ctx.tokens > 0) {
      const models = this.statsModels ?? await this.listGlobalModels().then(result => result.models, () => []);
      const key = (disk.model ?? detail.model ?? '').toLowerCase();
      const match = models.find(
        (m) => `${m.provider}/${m.id}`.toLowerCase() === key || m.id.toLowerCase() === key,
      );
      if (match?.contextWindow && match.contextWindow > 0) {
        ctx.contextWindow = match.contextWindow;
        ctx.percent = Math.min(100, (ctx.tokens / match.contextWindow) * 100);
      }
    }
    return stats;
  }

  async listGlobalModels(): Promise<PiDefaults> {
    // Coalesce simultaneous requests while letting the next menu opening see
    // sign-ins, sign-outs and extensions changed outside Safina.
    if (!this.catalog) {
      const rpc = new PiRpc({
        cwd: os.homedir(), noSession: true, env: { ...process.env, PI_OFFLINE: '1' },
      });
      const request = this.readGlobalModels(rpc).finally(() => {
        if (this.catalog?.rpc === rpc) this.catalog = undefined;
      });
      this.catalog = { rpc, request };
    }
    const revision = this.credentialsRevision;
    const result = await this.catalog.request;
    if (revision !== this.credentialsRevision) throw new Error('Model lookup cancelled');
    this.statsModels = result.models;
    return structuredClone(result);
  }

  private async readGlobalModels(rpc: PiRpc): Promise<PiDefaults> {
    try {
      await rpc.start();
      // get_state resolves the effective default even without a settings file.
      const [state, models] = await Promise.all([
        startupState(rpc),
        availableModels(rpc),
      ]);
      return buildPiDefaults(state, models);
    } catch {
      if (this.catalog?.rpc !== rpc) throw new Error('Model lookup cancelled');
      // Older clients may only expose the formatted CLI table.
      const [settings, stdout] = await Promise.all([readPiSettingsDefaults(), runPiListModels()]);
      return buildPiDefaults(settings, parseListModelsOutput(stdout));
    } finally {
      await rpc.close();
    }
  }

  async listModels(id: string): Promise<PiModelInfo[]> {
    // A project can register its own models. Always ask the same process
    // that will handle set_model, and keep its catalog scoped to the session.
    return (await this.ensureLive(id)).listModels();
  }

  async setModel(id: string, model: string): Promise<void> {
    const session = await this.ensureLive(id);
    await session.setModel(model);
  }

  async setThinking(id: string, level: string): Promise<void> {
    const session = await this.ensureLive(id);
    await session.setThinking(level);
  }

  async compact(id: string): Promise<void> {
    const session = await this.ensureLive(id);
    await session.compact();
  }

  async clearWarmPool(credentialsChanged = false): Promise<void> {
    this.statsModels = undefined;
    if (credentialsChanged) {
      this.credentialsRevision++;
      const previous = this.catalog;
      this.catalog = undefined;
      if (previous) void previous.rpc.close().catch(() => undefined);
    }
    const warm = this.warmSlot;
    this.warmSlot = null;
    if (warm) {
      try {
        const s = await warm.promise;
        await s?.close();
      } catch {
        /* ignore */
      }
    }
  }

  async listCommands(sessionId?: string, cwd?: string): Promise<PiCommandInfo[]> {
    const local = scanLocalCommands(cwd);
    if (sessionId) {
      const live = this.liveSessions.get(sessionId);
      if (live) {
        try {
          const fromRpc = await live.listCommands();
          const map = new Map<string, PiCommandInfo>();
          for (const c of local) map.set(c.name, c);
          for (const c of fromRpc) map.set(c.name, c);
          return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
        } catch {
          /* fall back to local scan */
        }
      }
    }
    return local;
  }

  async runBash(
    id: string,
    command: string,
  ): Promise<{ output: string; exitCode: number; cancelled?: boolean }> {
    const session = await this.ensureLive(id);
    return session.runBash(command);
  }

  async getSessionTree(id: string): Promise<SessionTreeResult> {
    const live = this.liveSessions.get(id);
    const disk = this.diskSessions.get(id);
    const sessionFile = live?.snapshot().sessionFile ?? disk?.sessionFile;
    const tree = sessionFile
      ? await readDiskSessionTree(sessionFile)
      : { roots: [], leafId: null, totalNodes: 0, forkMessages: [] };

    if (live) {
      try {
        const forkMessages = await live.getForkMessages();
        if (forkMessages.length > 0) {
          const entries = new Map(tree.forkMessages.map((message) => [message.entryId, message]));
          for (const message of forkMessages) entries.set(message.entryId, message);
          tree.forkMessages = [...entries.values()];
        }
      } catch {
        /* keep disk forkMessages */
      }
    }
    return tree;
  }

  async forkSession(
    id: string,
    entryId: string,
  ): Promise<{ text: string; cancelled: boolean; meta?: SessionMeta }> {
    const session = await this.ensureLive(id);
    const res = await session.fork(entryId);
    if (res.cancelled) return { text: res.text, cancelled: true };
    await this.listSessions(true);
    return { text: res.text, cancelled: false, meta: session.snapshot() };
  }

  async editAndResend(
    id: string,
    input: { entryId?: string; userIndex: number; text: string; images?: ImageAttachment[] },
    trashFile?: (filePath: string) => Promise<void>,
  ): Promise<{ meta: SessionMeta }> {
    const session = await this.ensureLive(id);
    const { previousSessionFile, isLastTurn } = await session.rewindBefore(
      input.entryId,
      input.userIndex,
    );
    let started: boolean;
    try {
      started = await session.prompt(input.text, input.images);
    } catch (error) {
      // A rejected prompt (e.g. a missing API key) must leave the old chat
      // intact. The original file stays untouched even if pi also exits.
      if (previousSessionFile) await session.restoreAfterFailedEdit(previousSessionFile).catch(() => undefined);
      throw error;
    }
    if (!started) {
      if (previousSessionFile) await session.restoreAfterFailedEdit(previousSessionFile);
      return { meta: session.snapshot() };
    }
    const snap = session.snapshot();

    if (snap.sessionFile) {
      this.diskDetailCache.delete(snap.sessionFile);
      this.diskSessions.set(id, {
        ...snap,
        sessionFile: snap.sessionFile,
        fileSize: 0,
        live: false,
      });
    }

    // An accepted prompt can precede persistence. Only recycle a superseded
    // file when the replacement user turn is already on disk.
    if (isLastTurn && trashFile && previousSessionFile && snap.sessionFile
      && normalizePathKey(previousSessionFile) !== normalizePathKey(snap.sessionFile)) {
      try {
        const detail = await readDiskSessionDetail(snap.sessionFile);
        const users = detail.transcript.filter(
          (item): item is MessageItem => item.kind === 'message' && item.role === 'user',
        );
        const replacement = users[input.userIndex];
        if (replacement && replacement.text.trim() === input.text.trim()
          && (replacement.images?.length ?? 0) === (input.images?.length ?? 0)) {
          await trashFile(previousSessionFile);
          this.removeDiskFile(previousSessionFile);
        }
      } catch {
        // Keep the old history if the new file is unavailable or trashing fails.
      }
    }

    // If editing the very first user turn, regenerate the AI session title to match the new prompt
    if (input.userIndex === 0 && input.text.trim()) {
      session.regenerateAutoTitle(input.text);
    }

    return { meta: session.snapshot() };
  }

  async cloneSession(id: string): Promise<{ cancelled: boolean; meta?: SessionMeta }> {
    const session = await this.ensureLive(id);
    const res = await session.clone();
    if (res.cancelled) return { cancelled: true };
    await this.listSessions(true);
    return { cancelled: false, meta: session.snapshot() };
  }

  async exportHtml(id: string, outputPath?: string): Promise<string | undefined> {
    const session = await this.ensureLive(id);
    return session.exportHtml(outputPath);
  }

  async respondExtensionUi(id: string, response: ExtensionUiResponsePayload): Promise<void> {
    const live = this.liveSessions.get(id);
    if (!live) return;
    await live.respondExtensionUi(response);
  }

  private async readDiskDetailCached(disk: DiskSessionMeta): Promise<DiskSessionDetail> {
    let mtimeMs = 0;
    try {
      mtimeMs = (await fs.promises.stat(disk.sessionFile)).mtimeMs;
    } catch {
      /* ignore */
    }
    const cached = this.diskDetailCache.get(disk.sessionFile);
    if (cached && cached.mtimeMs === mtimeMs) {
      // Refresh LRU recency order
      this.diskDetailCache.delete(disk.sessionFile);
      this.diskDetailCache.set(disk.sessionFile, cached);
      return cached.detail;
    }

    const detail = await readDiskSessionDetail(disk.sessionFile);
    this.diskDetailCache.delete(disk.sessionFile);
    this.diskDetailCache.set(disk.sessionFile, { mtimeMs, detail });
    while (this.diskDetailCache.size > MAX_DISK_DETAIL_CACHE) {
      const oldestKey = this.diskDetailCache.keys().next().value;
      if (!oldestKey) break;
      this.diskDetailCache.delete(oldestKey);
    }
    if (detail.model) disk.model = detail.model;
    if (detail.thinking) disk.thinking = detail.thinking;
    if (detail.name) disk.name = detail.name;
    return detail;
  }

  private async ensureLive(id: string): Promise<Session> {
    const inflight = this.startingSessions.get(id);
    if (inflight) return inflight;

    const existing = this.liveSessions.get(id);
    const status = existing?.snapshot().status;
    const refresh = existing && existing.credentialsRevision !== this.credentialsRevision &&
      existing.canRefreshCredentials();
    if (existing && status !== 'error' && status !== 'closed' && !refresh) return existing;

    // Reserve the slot before the first await. A model lookup and a prompt
    // issued together must never open two writers for the same .jsonl file.
    const startPromise = (async () => {
      await this.loadDiskSessions();
      const source = existing?.snapshot() ?? this.diskSessions.get(id);
      if (!source) throw new Error(`Unknown session: ${id}`);
      const { cwd, sessionFile } = source;
      if (!cwd || !(await fs.promises.stat(cwd)).isDirectory()) {
        throw new Error(`Project folder is unavailable: ${cwd}`);
      }

      // Retry a crashed child only on the next user action. Never restart an
      // interrupted prompt automatically or silently forget a missing history.
      const fresh = existing && (!sessionFile || !fs.existsSync(sessionFile))
        && !existing.getTranscript().some((item) => item.kind === 'message');
      const detail = sessionFile && !fresh
        ? await this.readDiskDetailCached({ ...source, sessionFile, fileSize: 0 })
        : undefined;
      if (refresh && existing) {
        if (!existing.canRefreshCredentials()) return existing;
        // Never discard an in-memory turn while waiting for pi to flush its log.
        const sent = (items: TranscriptItem[]) =>
          items.filter(item => item.kind === 'message' && item.role === 'user').length;
        if (sent(detail?.transcript ?? []) < sent(existing.getTranscript())) return existing;
      }
      await existing?.close(false);
      const session = new Session(
        { cwd, model: source.model, thinking: source.thinking },
        cwd,
        this.emitEvent,
        {
          ...source,
          sessionFile: fresh ? undefined : sessionFile,
          transcript: detail?.transcript,
          stats: detail?.stats,
          model: detail?.model ?? source.model,
          thinking: detail?.thinking ?? source.thinking,
          name: detail?.name ?? source.name,
        },
        this.credentialsRevision,
      );
      try {
        await session.start();
        this.liveSessions.set(id, session);
        if (existing) {
          this.emitEvent({ sessionId: id, kind: 'transcript_reset', items: session.getTranscript() });
        }
        return session;
      } catch (error) {
        await session.close(false);
        throw error;
      }
    })();

    this.startingSessions.set(id, startPromise);
    try {
      return await startPromise;
    } finally {
      this.startingSessions.delete(id);
    }
  }
}
