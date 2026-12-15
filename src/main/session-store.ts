import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { stripVTControlCharacters } from 'node:util';
import { DATE_FOLDER_NAME, defaultWorkspaceDir } from './default-workspace';
import type {
  ForkableMessage,
  GeneratedContentItem,
  GeneratedContentKind,
  ImageAttachment,
  PiConfigPatch,
  PiConfigSnapshot,
  PiDefaults,
  PiModelInfo,
  SessionMeta,
  SessionStats,
  SessionTreeNode,
  SessionTreeResult,
  ToolCall,
  TranscriptItem,
  TurnStats,
} from '../shared/types';

export type DiskSessionMeta = SessionMeta & {
  sessionFile: string;
  fileSize: number;
};

export type DiskSessionDetail = {
  transcript: TranscriptItem[];
  stats: SessionStats;
  model?: string;
  thinking?: string;
  name?: string;
};

const HEAD_BYTES = 64 * 1024;
const TAIL_BYTES = 48 * 1024;
const MAX_TRANSCRIPT_ITEMS = 400;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

export function resolveAgentDir(): string {
  const explicit = process.env.PI_CODING_AGENT_DIR?.trim();
  return path.resolve(explicit || path.join(os.homedir(), '.pi', 'agent'));
}

export function resolveSessionsRoot(): string {
  const explicit = process.env.PI_CODING_AGENT_SESSION_DIR?.trim();
  if (explicit) return path.resolve(explicit);
  return path.join(resolveAgentDir(), 'sessions');
}

/**
 * Dated folders written with `--session-dir` for default-workspace chats.
 * Only YYYY-MM-DD folders are read; other Documents content is never scanned.
 */
export async function defaultWorkspaceSessionRoots(): Promise<string[]> {
  const workspace = path.resolve(defaultWorkspaceDir());
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(workspace, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.isDirectory() && DATE_FOLDER_NAME.test(entry.name))
    .map((entry) => path.join(workspace, entry.name));
}

export async function sessionScanRoots(): Promise<string[]> {
  const roots = [path.resolve(resolveSessionsRoot()), ...await defaultWorkspaceSessionRoots()];
  return [...new Set(roots)];
}

export async function readPiSettingsDefaults(modelRef?: string): Promise<{
  provider?: string;
  model?: string;
  thinking?: string;
}> {
  const settingsPath = path.join(resolveAgentDir(), 'settings.json');
  try {
    const raw = await fs.promises.readFile(settingsPath, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return {};
    return {
      provider: str(parsed.defaultProvider),
      model: str(parsed.defaultModel),
      thinking: (modelRef && isRecord(parsed.modelThinkingLevels)
        ? str(parsed.modelThinkingLevels[modelRef]) : undefined) ?? str(parsed.defaultThinkingLevel),
    };
  } catch {
    return {};
  }
}

async function readSettingsObject(settingsPath: string): Promise<Record<string, unknown>> {
  let raw: string;
  try {
    raw = await fs.promises.readFile(settingsPath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (isRecord(parsed)) return parsed;
  } catch {
    // Never replace a malformed or partially written settings file with defaults.
  }
  throw new Error(`Expected a JSON object in ${settingsPath}. No settings were changed.`);
}

export async function readPiConfigSnapshot(): Promise<PiConfigSnapshot> {
  const agentDir = resolveAgentDir();
  const sessionsDir = resolveSessionsRoot();
  const settingsPath = path.join(agentDir, 'settings.json');
  const agentsMdPath = path.join(agentDir, 'AGENTS.md');

  const parsed = await readSettingsObject(settingsPath);

  let globalInstructions = '';
  try {
    globalInstructions = await fs.promises.readFile(agentsMdPath, 'utf8');
  } catch {
    /* optional file */
  }

  const compaction = isRecord(parsed.compaction) ? parsed.compaction : undefined;
  const retry = isRecord(parsed.retry) ? parsed.retry : undefined;
  const autoCompaction =
    typeof compaction?.enabled === 'boolean' ? compaction.enabled : parsed.autoCompaction !== false;
  const autoRetry = typeof retry?.enabled === 'boolean' ? retry.enabled : parsed.autoRetry !== false;

  return {
    defaultProvider: str(parsed.defaultProvider),
    defaultModel: str(parsed.defaultModel),
    defaultThinkingLevel: str(parsed.defaultThinkingLevel),
    autoCompaction,
    autoRetry,
    steeringMode: parsed.steeringMode === 'all' ? 'all' : 'one-at-a-time',
    followUpMode: parsed.followUpMode === 'all' ? 'all' : 'one-at-a-time',
    globalInstructions,
    agentDir,
    sessionsDir,
    agentsMdPath,
  };
}

// Serialise partial updates from separate controls so one write cannot undo another.
let settingsWrite = Promise.resolve();
export function updatePiConfigFile(patch: PiConfigPatch): Promise<PiConfigSnapshot> {
  const result = settingsWrite.then(() => applyPiConfigPatch(patch));
  settingsWrite = result.then(() => undefined, () => undefined);
  return result;
}

async function applyPiConfigPatch(patch: PiConfigPatch): Promise<PiConfigSnapshot> {
  const agentDir = resolveAgentDir();
  const settingsPath = path.join(agentDir, 'settings.json');
  await fs.promises.mkdir(agentDir, { recursive: true });

  const current = await readSettingsObject(settingsPath);

  if (patch.defaultProvider !== undefined) {
    if (patch.defaultProvider) current.defaultProvider = patch.defaultProvider;
    else delete current.defaultProvider;
  }
  if (patch.defaultModel !== undefined) {
    if (patch.defaultModel) current.defaultModel = patch.defaultModel;
    else delete current.defaultModel;
  }
  if (patch.defaultThinkingLevel !== undefined) {
    if (patch.defaultThinkingLevel) current.defaultThinkingLevel = patch.defaultThinkingLevel;
    else delete current.defaultThinkingLevel;
  }
  if (typeof patch.autoCompaction === 'boolean') {
    current.compaction = {
      ...(isRecord(current.compaction) ? current.compaction : {}),
      enabled: patch.autoCompaction,
    };
    delete current.autoCompaction;
  }
  if (typeof patch.autoRetry === 'boolean') {
    current.retry = { ...(isRecord(current.retry) ? current.retry : {}), enabled: patch.autoRetry };
    delete current.autoRetry;
  }
  if (patch.steeringMode === 'one-at-a-time' || patch.steeringMode === 'all') {
    current.steeringMode = patch.steeringMode;
  }
  if (patch.followUpMode === 'one-at-a-time' || patch.followUpMode === 'all') {
    current.followUpMode = patch.followUpMode;
  }

  await fs.promises.writeFile(settingsPath, `${JSON.stringify(current, null, 2)}\n`, 'utf8');
  return readPiConfigSnapshot();
}

export async function writeGlobalInstructions(content: string): Promise<void> {
  const agentDir = resolveAgentDir();
  await fs.promises.mkdir(agentDir, { recursive: true });
  const agentsMdPath = path.join(agentDir, 'AGENTS.md');
  await fs.promises.writeFile(agentsMdPath, content, 'utf8');
}

function parseContextWindow(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const m = /^([\d.]+)\s*([KM]?)$/i.exec(raw.trim());
  if (!m) return undefined;
  const value = Number.parseFloat(m[1]);
  if (!Number.isFinite(value) || value <= 0) return undefined;
  const unit = m[2].toUpperCase();
  const mult = unit === 'M' ? 1_000_000 : unit === 'K' ? 1_000 : 1;
  return Math.round(value * mult);
}

export function parseListModelsOutput(stdout: string): PiModelInfo[] {
  const lines = stripVTControlCharacters(stdout).split(/\r?\n/);
  const models: PiModelInfo[] = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const cols = line.split(/\s+/);
    if (cols.length < 5 || !/^(yes|no)$/i.test(cols[4])) continue;
    const provider = cols[0];
    const id = cols[1];
    if (!provider || !id) continue;
    const supportsThinking = (cols[4] ?? '').toLowerCase() === 'yes';
    const contextWindow = parseContextWindow(cols[2]);
    models.push({
      provider,
      id,
      name: id,
      ...(contextWindow ? { contextWindow } : {}),
      // The legacy table has a yes/no column but no effort-level information.
      ...(supportsThinking ? {} : { thinkingLevels: ['off'] }),
    });
  }
  return models;
}

export function buildPiDefaults(
  settings: { provider?: string; model?: string; thinking?: string },
  models: PiModelInfo[],
): PiDefaults {
  return {
    provider: settings.provider,
    model: settings.model && settings.provider ? `${settings.provider}/${settings.model}` : settings.model,
    thinking: settings.thinking,
    models,
  };
}

export function readGitBranchCached(
  cwd: string,
  cache?: Map<string, string | undefined>,
): string | undefined {
  const key = cwd.replace(/[\\/]+$/, '').toLowerCase();
  if (cache?.has(key)) return cache.get(key);
  let branch: string | undefined;
  try {
    let dir = cwd;
    for (let depth = 0; depth < 6; depth += 1) {
      const dotGit = path.join(dir, '.git');
      if (fs.existsSync(dotGit)) {
        const stat = fs.statSync(dotGit);
        let headPath = path.join(dotGit, 'HEAD');
        if (stat.isFile()) {
          const pointer = fs.readFileSync(dotGit, 'utf8').trim();
          const match = /^gitdir:\s*(.+)$/i.exec(pointer);
          if (!match) break;
          headPath = path.join(path.resolve(dir, match[1].trim()), 'HEAD');
        }
        if (!fs.existsSync(headPath)) break;
        const head = fs.readFileSync(headPath, 'utf8').trim();
        const refMatch = /^ref:\s*refs\/heads\/(.+)$/.exec(head);
        if (refMatch) branch = refMatch[1].trim();
        else if (head.length >= 7) branch = head.slice(0, 7);
        break;
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  } catch {
    branch = undefined;
  }
  cache?.set(key, branch);
  return branch;
}

function stripPiImageMeta(text: string): string {
  if (!text || !text.includes('[Image:')) return text;
  return text
    .replace(/\n*\[Image:\s*original\s+\d+\s*[×x]\s*\d+[^\]]*\]/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function textFromMessageContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const block of content) {
    if (typeof block === 'string') {
      parts.push(block);
    } else if (isRecord(block)) {
      if (block.type === 'text' && typeof block.text === 'string') {
        parts.push(block.text);
      }
    }
  }
  return parts.join('');
}

function imagesFromMessageContent(content: unknown): ImageAttachment[] {
  if (!Array.isArray(content)) return [];
  const images: ImageAttachment[] = [];
  for (const block of content) {
    if (
      isRecord(block) &&
      block.type === 'image' &&
      typeof block.data === 'string' &&
      block.data.length > 0 &&
      typeof block.mimeType === 'string' &&
      block.mimeType.startsWith('image/')
    ) {
      images.push({ data: block.data, mimeType: block.mimeType });
    }
  }
  return images;
}

function thinkingFromMessageContent(content: unknown): string {
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const block of content) {
    if (isRecord(block) && block.type === 'thinking' && typeof block.thinking === 'string') {
      parts.push(block.thinking);
    }
  }
  return parts.join('\n').trim();
}

function cleanSnippetTitle(raw: string): string {
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';
  return collapsed.length > 56 ? `${collapsed.slice(0, 55).trimEnd()}…` : collapsed;
}

function detectHtmlKind(html: string, fileNameHint = ''): { kind: GeneratedContentKind; slideCount?: number } {
  const lowerFile = fileNameHint.toLowerCase();
  const lowerHtml = html.slice(0, 4000).toLowerCase();
  const sectionMatches = html.match(/<section\b/gi);
  const slideClassMatches = html.match(/class=["'][^"']*\bslide\b/gi);
  if (
    /slide|deck|ppt|presentation/.test(lowerFile) ||
    /reveal\.js|slide-deck|presentation/.test(lowerHtml) ||
    (slideClassMatches && slideClassMatches.length >= 2) ||
    (sectionMatches && sectionMatches.length >= 3 && /slide|deck|arrow|keyboard|keydown/i.test(lowerHtml))
  ) {
    const count = Math.max(slideClassMatches?.length ?? 0, sectionMatches?.length ?? 0);
    return { kind: 'slides', ...(count >= 2 ? { slideCount: count } : {}) };
  }
  return { kind: 'page' };
}

function extractTitleFromHtml(html: string, fallback: string): string {
  const titleMatch = /<title[^>]*>([^<]{2,80})<\/title>/i.exec(html);
  if (titleMatch?.[1]?.trim()) return cleanSnippetTitle(titleMatch[1]);
  const h1Match = /<h1[^>]*>([^<]{2,80})<\/h1>/i.exec(html);
  if (h1Match?.[1]?.trim()) return cleanSnippetTitle(h1Match[1]);
  return fallback;
}

function extractTitleFromSvg(svg: string, fallback: string): string {
  const titleMatch = /<title[^>]*>([^<]{2,80})<\/title>/i.exec(svg);
  if (titleMatch?.[1]?.trim()) return cleanSnippetTitle(titleMatch[1]);
  return fallback;
}

function extractArtifactsFromAssistantContent(
  sessionId: string,
  cwd: string,
  content: unknown,
  timestamp: number,
  fallbackSessionTitle: string,
): GeneratedContentItem[] {
  const found: GeneratedContentItem[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (key: string, item: Omit<GeneratedContentItem, 'id'>) => {
    if (seenKeys.has(key) || found.length >= 4) return;
    seenKeys.add(key);
    found.push({ id: `${sessionId}:${key}`, ...item });
  };

  if (Array.isArray(content)) {
    for (const block of content) {
      if (!isRecord(block) || block.type !== 'toolCall') continue;
      const toolName = (str(block.name) ?? '').toLowerCase();
      if (toolName !== 'write' && !toolName.includes('write_file')) continue;
      const args = isRecord(block.arguments) ? block.arguments : undefined;
      const filePath = args ? str(args.path) ?? str(args.file_path) ?? str(args.filePath) : undefined;
      const body = args && typeof args.content === 'string' ? args.content : undefined;
      if (!filePath) continue;
      const ext = path.extname(filePath).toLowerCase();
      const base = path.basename(filePath);
      if (ext === '.html' || ext === '.htm') {
        const det = body ? detectHtmlKind(body, base) : { kind: 'page' as const };
        pushUnique(`file:${base}`, {
          sessionId,
          cwd,
          kind: det.kind,
          title: body ? extractTitleFromHtml(body, base) : base,
          createdAt: timestamp,
          filePath,
          language: 'html',
          ...(det.slideCount ? { slideCount: det.slideCount } : {}),
        });
      } else if (ext === '.svg') {
        pushUnique(`file:${base}`, {
          sessionId,
          cwd,
          kind: 'diagram',
          title: base,
          createdAt: timestamp,
          filePath,
          language: 'svg',
        });
      } else if (ext === '.md' && /slide|deck|ppt|report|guide|doc|plan|spec/i.test(base)) {
        const isSlides = /slide|deck|ppt/i.test(base) || (body ? body.split(/\r?\n---\r?\n/).length >= 3 : false);
        pushUnique(`file:${base}`, {
          sessionId,
          cwd,
          kind: isSlides ? 'slides' : 'doc',
          title: base.replace(/\.md$/i, ''),
          createdAt: timestamp,
          filePath,
          language: 'markdown',
        });
      }
    }
  }

  const text = textFromMessageContent(content);
  if (text.length >= 160) {
    const fenceRe = /```(html|htm|svg|slides|marp|markdown|md)\s*\n([\s\S]*?)```/gi;
    let m: RegExpExecArray | null;
    let idx = 0;
    while ((m = fenceRe.exec(text)) !== null && found.length < 4) {
      idx += 1;
      const lang = m[1].toLowerCase();
      const code = m[2].trim();
      if (code.length < 100) continue;
      if (lang === 'html' || lang === 'htm') {
        const det = detectHtmlKind(code);
        pushUnique(`fence:html:${idx}`, {
          sessionId,
          cwd,
          kind: det.kind,
          title: extractTitleFromHtml(code, fallbackSessionTitle || 'HTML Page'),
          createdAt: timestamp,
          language: 'html',
          ...(det.slideCount ? { slideCount: det.slideCount } : {}),
        });
      } else if (lang === 'svg' && code.includes('<svg')) {
        pushUnique(`fence:svg:${idx}`, {
          sessionId,
          cwd,
          kind: 'diagram',
          title: extractTitleFromSvg(code, fallbackSessionTitle || 'SVG Diagram'),
          createdAt: timestamp,
          language: 'svg',
        });
      } else if (lang === 'slides' || lang === 'marp' || lang === 'markdown' || lang === 'md') {
        const slides = code.split(/\r?\n---\r?\n/).filter((s) => s.trim().length > 0);
        if (lang === 'slides' || lang === 'marp' || slides.length >= 3) {
          const h1 = /^#\s+(.+)$/m.exec(code);
          pushUnique(`fence:slides:${idx}`, {
            sessionId,
            cwd,
            kind: 'slides',
            title: h1 ? cleanSnippetTitle(h1[1]) : fallbackSessionTitle || 'Slides',
            createdAt: timestamp,
            language: 'markdown',
            slideCount: Math.max(1, slides.length),
          });
        }
      }
    }

    // Long well-structured markdown document: it must START with an H1 title.
    // Code fences are stripped first so shell `# comments` inside them can never
    // be mistaken for a document title (phantom sidebar entries).
    if (found.length === 0 && text.length >= 700) {
      const prose = text.replace(/```[\s\S]*?(?:```|$)/g, '').trimStart();
      const firstLine = prose.split(/\r?\n/, 1)[0] ?? '';
      const h1 = /^#\s+([^\n]{3,68})$/.exec(firstLine);
      const h2Count = (prose.match(/^##\s+/gm) ?? []).length;
      if (h1 && h2Count >= 2) {
        const slides = text.split(/\r?\n---\r?\n/).filter((s) => s.trim().length > 0);
        const isSlides = slides.length >= 4 && /slide|ppt|幻灯片|演示/i.test(`${fallbackSessionTitle}\n${h1[1]}`);
        pushUnique('doc:main', {
          sessionId,
          cwd,
          kind: isSlides ? 'slides' : 'doc',
          title: cleanSnippetTitle(h1[1]),
          createdAt: timestamp,
          language: 'markdown',
          ...(isSlides ? { slideCount: slides.length } : {}),
        });
      }
    }
  }

  return found;
}

function parseTimestamp(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    if (Number.isFinite(ms)) return ms;
  }
  return fallback;
}

/** The same pi assistant message arrives over RPC and in the saved JSONL.
 * Its timestamp is the request start. Prefer the monotonic duration measured
 * by pi. Legacy records can use this message's own start and end, never the
 * previous user turn or tool (which can include queueing and idle time). */
export function assistantMetadata(
  msg: Record<string, unknown>,
  completedAt: number,
  fallbackModel?: string,
  observedStart?: number,
): { timestamp?: number; turnStats?: TurnStats } {
  const requestAt = parseTimestamp(msg.timestamp, 0);
  const start = requestAt > 0 ? requestAt : observedStart;
  const elapsed = num(msg.durationMs);
  const legacy = msg.durationMs == null && !msg.deferred && msg.stopReason !== 'deferred';
  const durationMs = legacy && start && completedAt > start ? completedAt - start : elapsed;
  const timestamp = requestAt > 0 && elapsed > 0 ? requestAt + elapsed : completedAt || requestAt;

  const model = str(msg.model) ?? str(msg.responseModel) ?? fallbackModel;
  const usage = isRecord(msg.usage) ? msg.usage : undefined;
  const stats: TurnStats = {};
  if (model) stats.model = model;
  if (usage) {
    const input = num(usage.input);
    const output = num(usage.output);
    const read = num(usage.cacheRead);
    const cacheBase = input + read + num(usage.cacheWrite);
    const cost = isRecord(usage.cost) ? num(usage.cost.total) : 0;
    if (input > 0) stats.inputTokens = input;
    if (output > 0) stats.outputTokens = output;
    if (read > 0) stats.cacheReadTokens = read;
    if (read > 0 && cacheBase > 0) stats.cachePercent = Math.round((read / cacheBase) * 100);
    if (cost > 0) stats.cost = cost;
    if (durationMs > 0) {
      stats.durationMs = durationMs;
      if (output > 0) stats.tokPerSec = (output * 1000) / durationMs;
    }
  }
  return {
    ...(timestamp > 0 ? { timestamp } : {}),
    ...(model || usage ? { turnStats: stats } : {}),
  };
}

function parseSliceLines(text: string, isTail: boolean): Record<string, unknown>[] {
  const lines = text.split(/\r?\n/);
  // Tail slices may start mid-line; head slices may end mid-line.
  const start = isTail ? 1 : 0;
  const end = isTail ? lines.length : Math.max(0, lines.length - 1);
  const records: Record<string, unknown>[] = [];
  for (let i = start; i < end; i += 1) {
    const line = lines[i].trim();
    if (!line || line[0] !== '{') continue;
    try {
      const parsed: unknown = JSON.parse(line);
      if (isRecord(parsed)) records.push(parsed);
    } catch {
      /* partial or malformed line */
    }
  }
  return records;
}

/**
 * Fast metadata extraction from a single .jsonl session file by reading only a small
 * head slice + tail slice, so 100+ sessions (even 20MB+ ones) index in milliseconds.
 */
async function inspectSessionFile(
  filePath: string,
  branchCache: Map<string, string | undefined>,
): Promise<DiskSessionMeta | null> {
  let handle: fs.promises.FileHandle | undefined;
  try {
    const stat = await fs.promises.stat(filePath);
    if (!stat.isFile() || stat.size === 0) return null;

    handle = await fs.promises.open(filePath, 'r');
    const headLen = Math.min(stat.size, HEAD_BYTES);
    const headBuf = Buffer.allocUnsafe(headLen);
    const { bytesRead: headRead } = await handle.read(headBuf, 0, headLen, 0);
    const headText = headBuf.subarray(0, headRead).toString('utf8');

    const nlIdx = headText.indexOf('\n');
    const firstLine = (nlIdx >= 0 ? headText.slice(0, nlIdx) : headText).trim();
    if (!firstLine) return null;

    let header: unknown;
    try {
      header = JSON.parse(firstLine);
    } catch {
      return null;
    }
    if (!isRecord(header) || header.type !== 'session') return null;

    const id = str(header.id) ?? path.basename(filePath, '.jsonl');
    const cwd = str(header.cwd) ?? '';
    const createdAt = parseTimestamp(header.timestamp, stat.birthtimeMs || stat.mtimeMs);
    const lastActiveAt = Math.max(createdAt, stat.mtimeMs);

    let sessionName: string | undefined;
    let firstUserText: string | undefined;
    let model: string | undefined;
    let thinking: string | undefined;
    const artifactMap = new Map<string, GeneratedContentItem>();

    const applyEntry = (entry: Record<string, unknown>, recordFirstUser: boolean) => {
      const type = str(entry.type);
      if (!type) return;
      if (type === 'session_info') {
        const nextName = str(entry.name);
        if (nextName) sessionName = nextName;
      } else if (type === 'model_change') {
        const modelId = str(entry.modelId);
        const provider = str(entry.provider);
        if (modelId) model = provider ? `${provider}/${modelId}` : modelId;
      } else if (type === 'thinking_level_change') {
        const lvl = str(entry.thinkingLevel);
        if (lvl) thinking = lvl;
      } else if (type === 'message' && isRecord(entry.message)) {
        const role = str(entry.message.role);
        if (recordFirstUser && role === 'user' && !firstUserText) {
          const text = cleanSnippetTitle(stripPiImageMeta(textFromMessageContent(entry.message.content)));
          if (text) firstUserText = text;
        } else if (role === 'assistant') {
          const msgModel = str(entry.message.model);
          const msgProvider = str(entry.message.provider);
          if (msgModel) {
            model = msgProvider ? `${msgProvider}/${msgModel}` : msgModel;
          }
          const msgThink = str(entry.message.thinkingLevel);
          if (msgThink) thinking = msgThink;
          const msgTs = parseTimestamp(entry.message.timestamp ?? entry.timestamp, lastActiveAt);
          const discovered = extractArtifactsFromAssistantContent(
            id,
            cwd,
            entry.message.content,
            msgTs,
            sessionName || firstUserText || '',
          );
          for (const art of discovered) {
            artifactMap.set(art.id, art);
          }
        }
      }
    };

    const headRecords =
      stat.size <= HEAD_BYTES
        ? parseSliceLines(`${headText}\n`, false)
        : parseSliceLines(headText, false);
    for (const rec of headRecords) applyEntry(rec, true);

    if (stat.size > HEAD_BYTES) {
      const tailLen = Math.min(stat.size, TAIL_BYTES);
      const tailOffset = Math.max(0, stat.size - tailLen);
      const tailBuf = Buffer.allocUnsafe(tailLen);
      const { bytesRead: tailRead } = await handle.read(tailBuf, 0, tailLen, tailOffset);
      const tailRecords = parseSliceLines(tailBuf.subarray(0, tailRead).toString('utf8'), true);
      for (const rec of tailRecords) applyEntry(rec, false);
    }

    const fallbackName = firstUserText || (cwd ? path.basename(cwd) : '') || id.slice(0, 8);
    const artifacts = artifactMap.size > 0 ? [...artifactMap.values()].slice(-4) : undefined;
    return {
      id,
      cwd,
      name: sessionName || fallbackName,
      createdAt,
      lastActiveAt,
      sessionFile: filePath,
      fileSize: stat.size,
      live: false,
      gitBranch: cwd ? readGitBranchCached(cwd, branchCache) : undefined,
      model,
      thinking,
      status: 'idle',
      ...(artifacts ? { artifacts } : {}),
    };
  } catch {
    return null;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

async function collectSessionFiles(root: string, filePaths: Set<string>): Promise<void> {
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(root, { withFileTypes: true });
  } catch {
    return;
  }
  await Promise.all(
    entries.map(async (entry) => {
      const full = path.join(root, entry.name);
      if (entry.isDirectory()) {
        try {
          const children = await fs.promises.readdir(full, { withFileTypes: true });
          for (const child of children) {
            if (child.isFile() && child.name.endsWith('.jsonl')) {
              filePaths.add(path.join(full, child.name));
            }
          }
        } catch {
          /* unreadable subfolder */
        }
      } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        filePaths.add(full);
      }
    }),
  );
}

export async function scanDiskSessions(): Promise<DiskSessionMeta[]> {
  const roots = await sessionScanRoots();
  const filePaths = new Set<string>();
  await Promise.all(roots.map((root) => collectSessionFiles(root, filePaths)));
  const files = [...filePaths];

  const branchCache = new Map<string, string | undefined>();
  const results: DiskSessionMeta[] = [];
  const CONCURRENCY = 16;

  for (let i = 0; i < files.length; i += CONCURRENCY) {
    const batch = files.slice(i, i + CONCURRENCY);
    const parsed = await Promise.all(batch.map((fp) => inspectSessionFile(fp, branchCache)));
    for (const item of parsed) {
      if (item) results.push(item);
    }
  }

  results.sort((a, b) => (b.lastActiveAt ?? b.createdAt) - (a.lastActiveAt ?? a.createdAt));
  return results;
}

type RawEntry = {
  id?: string;
  parentId?: string | null;
  record: Record<string, unknown>;
};

/**
 * Stream-read a persisted pi .jsonl session file, reconstruct the active branch
 * (following parentId from the latest leaf), and return TranscriptItems + SessionStats.
 */
export async function readDiskSessionDetail(filePath: string): Promise<DiskSessionDetail> {
  const entries: RawEntry[] = [];
  const byId = new Map<string, RawEntry>();

  let tokensInput = 0;
  let tokensOutput = 0;
  let tokensCacheRead = 0;
  let tokensCacheWrite = 0;
  let totalCost = 0;
  let lastContextTokens: number | null = null;
  let model: string | undefined;
  let thinking: string | undefined;
  let name: string | undefined;

  const accumulateUsage = (usageObj: unknown) => {
    if (!isRecord(usageObj)) return;
    const inp = num(usageObj.input);
    const out = num(usageObj.output);
    const cr = num(usageObj.cacheRead);
    const cw = num(usageObj.cacheWrite);
    tokensInput += inp;
    tokensOutput += out;
    tokensCacheRead += cr;
    tokensCacheWrite += cw;
    const total = num(usageObj.totalTokens) || inp + out + cr + cw;
    if (total > 0) lastContextTokens = total;
    if (isRecord(usageObj.cost)) {
      totalCost += num(usageObj.cost.total);
    }
  };

  const stream = fs.createReadStream(filePath, { encoding: 'utf8' });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

  for await (const rawLine of rl) {
    const line = rawLine.trim();
    if (!line || line[0] !== '{') continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isRecord(parsed)) continue;
    const type = str(parsed.type);
    if (!type || type === 'session') continue;

    if (type === 'usage') {
      accumulateUsage(parsed.usage);
    } else if (type === 'compaction') {
      accumulateUsage(parsed.usage);
      lastContextTokens = null;
    } else if (type === 'message' && isRecord(parsed.message) && parsed.message.role === 'assistant') {
      accumulateUsage(parsed.message.usage);
    }

    const entryId = str(parsed.id);
    const parentId = typeof parsed.parentId === 'string' ? parsed.parentId : null;
    const node: RawEntry = { id: entryId, parentId, record: parsed };
    entries.push(node);
    if (entryId) byId.set(entryId, node);
  }

  // Reconstruct active branch from the last entry back to the root
  let branch: Record<string, unknown>[];
  const lastEntry = entries[entries.length - 1];
  if (lastEntry?.id) {
    const chain: Record<string, unknown>[] = [];
    const visited = new Set<string>();
    let cur: RawEntry | undefined = lastEntry;
    while (cur) {
      if (cur.id) {
        if (visited.has(cur.id)) break;
        visited.add(cur.id);
      }
      chain.push(cur.record);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    chain.reverse();
    branch = chain;
  } else {
    branch = entries.map((e) => e.record);
  }

  const allItems: TranscriptItem[] = [];
  const toolById = new Map<string, Extract<TranscriptItem, { kind: 'tool' }>>();
  let seq = 0;
  let userMessages = 0;
  let assistantMessages = 0;
  let toolCalls = 0;
  let toolResults = 0;
  let genMs = 0;
  let genOut = 0;

  for (let branchIdx = 0; branchIdx < branch.length; branchIdx += 1) {
    const entry = branch[branchIdx];
    const type = str(entry.type);
    const entryId = str(entry.id);
    const entryTs = parseTimestamp(entry.timestamp, 0);
    if (type === 'session_info') {
      const nextName = str(entry.name);
      if (nextName) name = nextName;
      continue;
    }
    if (type === 'model_change') {
      const mId = str(entry.modelId);
      const prov = str(entry.provider);
      if (mId) model = prov ? `${prov}/${mId}` : mId;
      continue;
    }
    if (type === 'thinking_level_change') {
      const lvl = str(entry.thinkingLevel);
      if (lvl) thinking = lvl;
      continue;
    }
    if (type === 'compaction') {
      const before = typeof entry.tokensBefore === 'number' ? entry.tokensBefore : undefined;
      allItems.push({
        kind: 'notice',
        seq: ++seq,
        level: 'info',
        text: before
          ? `Context compacted (${before.toLocaleString()} tokens before)`
          : 'Context compacted',
      });
      continue;
    }
    if (type !== 'message' || !isRecord(entry.message)) continue;

    const msg = entry.message;
    const role = str(msg.role);
    if (role === 'user') {
      const msgTs = parseTimestamp(msg.timestamp, entryTs);
      const text = stripPiImageMeta(textFromMessageContent(msg.content)).trim();
      const images = imagesFromMessageContent(msg.content);
      if (!text && images.length === 0) continue;
      userMessages += 1;
      allItems.push({
        kind: 'message',
        seq: ++seq,
        role: 'user',
        text,
        ...(entryId ? { entryId } : {}),
        ...(images.length > 0 ? { images } : {}),
        ...(msgTs > 0 ? { timestamp: msgTs } : {}),
      });
      continue;
    }

    if (role === 'assistant') {
      assistantMessages += 1;
      const msgModel = str(msg.model);
      const msgProv = str(msg.provider);
      if (msgModel) model = msgProv ? `${msgProv}/${msgModel}` : msgModel;
      const msgThink = str(msg.thinkingLevel);
      if (msgThink) thinking = msgThink;

      const metadata = assistantMetadata(msg, entryTs, model);
      const stats = metadata.turnStats;
      if (stats?.durationMs && stats.outputTokens) {
        genMs += stats.durationMs;
        genOut += stats.outputTokens;
      }

      const text = textFromMessageContent(msg.content);
      const thinkingText = thinkingFromMessageContent(msg.content);
      const hasTools = Array.isArray(msg.content) &&
        msg.content.some((block) => isRecord(block) && block.type === 'toolCall');
      if (text.trim() || thinkingText || (hasTools && isRecord(msg.usage))) {
        allItems.push({
          kind: 'message',
          seq: ++seq,
          role: 'assistant',
          text,
          ...(entryId ? { entryId } : {}),
          ...(thinkingText ? { thinking: thinkingText } : {}),
          ...metadata,
        });
      }
      if (Array.isArray(msg.content)) {
        for (const block of msg.content) {
          if (!isRecord(block) || block.type !== 'toolCall') continue;
          const callId = str(block.id) ?? `call-${seq + 1}`;
          const callName = str(block.name) ?? 'tool';
          toolCalls += 1;
          const call: ToolCall = {
            id: callId,
            name: callName,
            input: block.arguments,
            // A missing toolResult means pi exited or was interrupted.
            status: 'error',
            error: 'Tool execution failed',
          };
          const item: Extract<TranscriptItem, { kind: 'tool' }> = {
            kind: 'tool',
            seq: ++seq,
            call,
          };
          allItems.push(item);
          toolById.set(callId, item);
        }
      }
      const stopReason = str(msg.stopReason);
      const errMsg = str(msg.errorMessage);
      if (stopReason === 'error' && errMsg) {
        // Suppress transient retry errors when a subsequent assistant entry in the same turn succeeded or retried again
        let supersededByLater = false;
        for (let j = branchIdx + 1; j < branch.length; j += 1) {
          const later = branch[j];
          if (str(later.type) !== 'message' || !isRecord(later.message)) continue;
          const laterRole = str(later.message.role);
          if (laterRole === 'user') break;
          if (laterRole === 'assistant') {
            supersededByLater = true;
            break;
          }
        }
        if (!supersededByLater) {
          allItems.push({ kind: 'notice', seq: ++seq, level: 'error', text: errMsg });
        }
      } else if (stopReason === 'aborted') {
        allItems.push({
          kind: 'notice',
          seq: ++seq,
          level: 'info',
          text: 'Assistant response aborted',
          code: 'aborted',
        });
      }
      continue;
    }

    if (role === 'toolResult') {
      toolResults += 1;
      const callId = str(msg.toolCallId);
      const output = textFromMessageContent(msg.content);
      const isError = msg.isError === true;
      const existing = callId ? toolById.get(callId) : undefined;
      if (existing) {
        if (output) existing.call.output = output;
        existing.call.status = isError ? 'error' : 'ok';
        existing.call.error = isError ? output || 'Tool execution failed' : undefined;
      }
    }
  }

  let transcript = allItems;
  if (allItems.length > MAX_TRANSCRIPT_ITEMS) {
    const omitted = allItems.length - MAX_TRANSCRIPT_ITEMS;
    transcript = [
      {
        kind: 'notice',
        seq: 0,
        level: 'info',
        text: `Showing latest ${MAX_TRANSCRIPT_ITEMS} items (${omitted.toLocaleString()} earlier entries omitted for speed)`,
      },
      ...allItems.slice(-MAX_TRANSCRIPT_ITEMS),
    ];
  }

  const totalTokens = tokensInput + tokensOutput + tokensCacheRead + tokensCacheWrite;
  const stats: SessionStats = {
    userMessages,
    assistantMessages,
    toolCalls,
    toolResults,
    totalMessages: userMessages + assistantMessages + toolResults,
    tokens: {
      input: tokensInput,
      output: tokensOutput,
      cacheRead: tokensCacheRead,
      cacheWrite: tokensCacheWrite,
      total: totalTokens,
    },
    cost: totalCost,
    ...(genMs >= 150 && genOut > 0
      ? { avgTokPerSec: Math.max(1, Math.round((genOut / genMs) * 1000)) }
      : {}),
    ...(lastContextTokens !== null
      ? { contextUsage: { tokens: lastContextTokens, contextWindow: 200_000, percent: null } }
      : {}),
  };

  return { transcript, stats, model, thinking, name };
}

/**
 * Append a valid pi v3 `session_info` rename entry directly to a dormant .jsonl session file.
 */
export async function appendRenameToDiskSession(filePath: string, name: string): Promise<void> {
  // The last message may be larger than the metadata scanner's entire tail
  // buffer (e.g. an image). A missing parent here would hide the whole branch.
  const before = await fs.promises.stat(filePath);
  const stream = fs.createReadStream(filePath, { encoding: 'utf8' });
  const lines = readline.createInterface({ input: stream, crlfDelay: Infinity });
  let parentId: string | null = null;
  for await (const line of lines) {
    if (!line.trim()) continue;
    const entry: unknown = JSON.parse(line);
    if (!isRecord(entry) || entry.type === 'session') continue;
    parentId = str(entry.id) ?? null;
  }
  if (!parentId) throw new Error('Cannot locate the last session entry');
  const handle = await fs.promises.open(filePath, 'a+');
  try {
    const after = await handle.stat();
    if (after.size !== before.size || after.mtimeMs !== before.mtimeMs) {
      throw new Error('The session was modified while renaming it. Please try again.');
    }
    const lastByte = Buffer.alloc(1);
    await handle.read(lastByte, 0, 1, after.size - 1);
    const entry = {
      type: 'session_info',
      id: randomBytes(4).toString('hex'),
      parentId,
      timestamp: new Date().toISOString(),
      name,
    };
    const separator = lastByte[0] === 0x0a ? '' : '\n';
    await handle.appendFile(`${separator}${JSON.stringify(entry)}\n`, 'utf8');
  } finally {
    await handle.close();
  }
}

/**
 * Build a full branch tree + forkable user messages directly from a .jsonl file
 * without needing to spawn a live pi process.
 */
export async function readDiskSessionTree(filePath: string): Promise<SessionTreeResult> {
  if (!filePath || !fs.existsSync(filePath)) {
    return { roots: [], leafId: null, totalNodes: 0, forkMessages: [] };
  }

  type RawNode = {
    id: string;
    parentId: string | null;
    type: string;
    role?: string;
    preview: string;
    timestamp?: string;
  };

  const nodes: RawNode[] = [];
  const byId = new Map<string, RawNode>();
  const stream = fs.createReadStream(filePath, { encoding: 'utf8' });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

  for await (const rawLine of rl) {
    const line = rawLine.trim();
    if (!line || line[0] !== '{') continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isRecord(parsed)) continue;
    const type = str(parsed.type);
    const id = str(parsed.id);
    if (!type || !id || type === 'session') continue;

    const parentId = typeof parsed.parentId === 'string' && parsed.parentId ? parsed.parentId : null;
    const timestamp = str(parsed.timestamp);
    let role: string | undefined;
    let preview = '';

    if (type === 'message' && isRecord(parsed.message)) {
      role = str(parsed.message.role);
      if (role === 'user' || role === 'assistant') {
        const rawText = textFromMessageContent(parsed.message.content);
        const cleaned = role === 'user' ? stripPiImageMeta(rawText) : rawText;
        preview = cleaned.replace(/\s+/g, ' ').trim().slice(0, 120);
        if (!preview && role === 'assistant' && Array.isArray(parsed.message.content)) {
          const toolNames = parsed.message.content
            .filter((b): b is Record<string, unknown> => isRecord(b) && b.type === 'toolCall')
            .map((b) => str(b.name) ?? 'tool');
          if (toolNames.length > 0) preview = `[Tools: ${toolNames.join(', ')}]`;
        }
      } else if (role === 'toolResult') {
        preview = `Tool result: ${str(parsed.message.toolName) ?? ''}`.trim();
      }
    } else if (type === 'compaction') {
      preview = 'Context compacted';
    } else if (type === 'session_info') {
      preview = `Renamed: ${str(parsed.name) ?? ''}`.trim();
    }

    // Hidden entries (model changes, labels, custom data) still link the
    // preceding and following visible messages in pi's parentId chain.
    const node: RawNode = { id, parentId, type, role, preview, timestamp };
    nodes.push(node);
    byId.set(id, node);
  }

  const lastEntryId = nodes.length > 0 ? nodes[nodes.length - 1].id : null;
  const activeSet = new Set<string>();
  const forkMessages: ForkableMessage[] = [];
  if (lastEntryId) {
    let cur: RawNode | undefined = byId.get(lastEntryId);
    while (cur && !activeSet.has(cur.id)) {
      activeSet.add(cur.id);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
  }

  // Keep user & assistant & compaction nodes in the visual tree, relinking skipped parents upward
  const visibleIds = new Set<string>();
  for (const n of nodes) {
    if (
      (n.type === 'message' && (n.role === 'user' || n.role === 'assistant')) ||
      n.type === 'compaction'
    ) {
      visibleIds.add(n.id);
      if (n.role === 'user') forkMessages.push({ entryId: n.id, text: n.preview });
    }
  }

  const findVisibleParent = (id: string | null): string | null => {
    let cur = id;
    const seen = new Set<string>();
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      if (visibleIds.has(cur)) return cur;
      cur = byId.get(cur)?.parentId ?? null;
    }
    return null;
  };

  const leafId = findVisibleParent(lastEntryId);
  const treeMap = new Map<string, SessionTreeNode>();
  for (const n of nodes) {
    if (!visibleIds.has(n.id)) continue;
    treeMap.set(n.id, {
      id: n.id,
      parentId: findVisibleParent(n.parentId),
      type: n.type,
      role: n.role,
      preview: n.preview || (n.role === 'assistant' ? '(response)' : '(message)'),
      timestamp: n.timestamp,
      isActiveBranch: activeSet.has(n.id),
      isLeaf: n.id === leafId,
      children: [],
    });
  }

  const roots: SessionTreeNode[] = [];
  for (const node of treeMap.values()) {
    if (node.parentId && treeMap.has(node.parentId)) {
      treeMap.get(node.parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }

  return {
    roots,
    leafId,
    totalNodes: treeMap.size,
    forkMessages,
  };
}
