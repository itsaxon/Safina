import type { PiModelInfo } from '@shared/types';
import type { Dict } from './i18n';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Last path segment of a Windows or POSIX path. */
export function basename(filePath: string | null | undefined): string {
  const raw = typeof filePath === 'string' ? filePath : '';
  const trimmed = raw.replace(/[\\/]+$/, '');
  if (!trimmed) return '';
  const parts = trimmed.split(/[\\/]/);
  return parts[parts.length - 1] || trimmed;
}

const MODEL_BRANDS: Array<[string, string]> = [
  ['deepseek', 'DeepSeek'],
  ['qwen', 'Qwen'],
  ['glm', 'GLM'],
  ['gpt', 'GPT'],
  ['chatgpt', 'ChatGPT'],
  ['claude', 'Claude'],
  ['gemini', 'Gemini'],
  ['llama', 'Llama'],
  ['mistral', 'Mistral'],
  ['kimi', 'Kimi'],
  ['minimax', 'MiniMax'],
  ['grok', 'Grok'],
  ['ernie', 'ERNIE'],
  ['hunyuan', 'Hunyuan'],
  ['doubao', 'Doubao'],
];

/** Brand family of a model id (DeepSeek / Qwen / GLM / ...), or null. */
export function modelBrand(id: string | null | undefined): string | null {
  if (typeof id !== 'string' || !id) return null;
  const base = id.includes('/') ? id.slice(id.lastIndexOf('/') + 1) : id;
  const first = base.toLowerCase().split('-')[0];
  const alpha = first.replace(/[^a-z].*$/, '');
  const hit = MODEL_BRANDS.find(([key]) => key === alpha);
  return hit ? hit[1] : null;
}

/** Unified display name: `deepseek-v4-pro` -> `DeepSeek V4 Pro`. */
export function formatModelName(model: string | null | undefined): string {
  if (typeof model !== 'string' || !model) return '';
  const base = model.includes('/') ? model.slice(model.lastIndexOf('/') + 1) : model;
  const tokens = base.split('-').filter(Boolean);
  if (tokens.length === 0) return base;
  const out: string[] = [];
  tokens.forEach((tok, i) => {
    const lower = tok.toLowerCase();
    if (i === 0) {
      const alpha = lower.replace(/[^a-z].*$/, '');
      const brand = MODEL_BRANDS.find(([key]) => key === alpha);
      if (brand) {
        out.push(brand[1] + tok.slice(alpha.length));
        return;
      }
    }
    out.push(lower.charAt(0).toUpperCase() + lower.slice(1));
  });
  return out.join(' ');
}

/** Readable provider heading; aggregator ids collapse to their brand. */
export function formatProviderName(provider: string | null | undefined): string {
  if (typeof provider !== 'string' || !provider) return '';
  const brand = modelBrand(provider);
  if (brand) return brand;
  const first = provider.split(/[-_]/)[0];
  return first.charAt(0).toUpperCase() + first.slice(1);
}

/** `provider/model` -> unified display name, for tight UI chips. */
export function shortModel(model: string | null | undefined): string {
  return formatModelName(model);
}

/** Consistent reference for a model reported by pi. */
export function modelRef(model: PiModelInfo): string {
  const id = model.id || model.name;
  if (!id) return '';
  if (!model.provider) return id;
  return `${model.provider}/${id}`;
}

export function truncate(text: string, max = 120): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

export function safeText(value: unknown): string {
  if (value === null || value === undefined) return '';
  const kind = typeof value;
  if (kind === 'string') return value as string;
  if (kind === 'number' || kind === 'boolean' || kind === 'bigint') return String(value);
  if (value instanceof Error) return value.message || value.name || 'Error';
  if (Array.isArray(value)) {
    return value
      .map((entry) => safeText(entry))
      .filter((entry) => entry.length > 0)
      .join(', ');
  }
  if (kind === 'object') {
    try {
      const json = JSON.stringify(value);
      return typeof json === 'string' ? json : '';
    } catch {
      return '';
    }
  }
  return '';
}

export function prettyValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  try {
    const json = JSON.stringify(value, null, 2);
    if (typeof json === 'string') return json;
  } catch {
    /* fall through */
  }
  return safeText(value);
}

const SUMMARY_KEYS = [
  'command',
  'cmd',
  'path',
  'file_path',
  'filePath',
  'pattern',
  'query',
  'url',
  'prompt',
  'description',
  'name',
  'target',
  'text',
  'title',
];

export function summarizeInput(input: unknown): string {
  if (input === null || input === undefined) return '';
  if (typeof input === 'string') return truncate(input);
  if (typeof input === 'number' || typeof input === 'boolean') return String(input);
  if (Array.isArray(input)) {
    if (input.length === 0) return '';
    const strings = input.filter((entry): entry is string => typeof entry === 'string');
    if (strings.length === input.length) return truncate(strings.join(' '));
    return truncate(safeText(input));
  }
  if (isRecord(input)) {
    for (const key of SUMMARY_KEYS) {
      const value = input[key];
      if (typeof value === 'string' && value.trim()) return truncate(value);
      if (typeof value === 'number') return String(value);
    }
    for (const value of Object.values(input)) {
      if (typeof value === 'string' && value.trim()) return truncate(value);
    }
    const json = safeText(input);
    return json && json !== '{}' ? truncate(json) : '';
  }
  return truncate(safeText(input));
}

export function extractInputPath(input: unknown): string {
  if (!isRecord(input)) return '';
  for (const key of ['path', 'file_path', 'filePath', 'target', 'file']) {
    const value = input[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

export function formatTokens(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '0';
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(count >= 10_000_000 ? 1 : 2)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(count >= 100_000 ? 0 : 1)}k`;
  return String(Math.round(count));
}

export function formatCost(cost: number): string {
  if (!Number.isFinite(cost) || cost <= 0) return '$0.00';
  if (cost < 0.01) return `$${cost.toFixed(4)}`;
  return `$${cost.toFixed(2)}`;
}

export function formatElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function isToday(timestamp: number, now = Date.now()): boolean {
  const a = new Date(timestamp);
  const b = new Date(now);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function formatSessionTime(timestamp: number, dict: Dict, now = Date.now()): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return '';
  if (isToday(timestamp, now)) {
    const d = new Date(timestamp);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  const diffDays = Math.floor(Math.max(0, now - timestamp) / 86_400_000);
  if (diffDays <= 1) return dict.yesterday;
  if (diffDays < 7) return dict.daysAgo(diffDays);
  const d = new Date(timestamp);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function errorText(error: unknown): string {
  const text = error instanceof Error ? error.message : safeText(error);
  // Electron prepends an internal IPC channel name to every rejected invocation.
  return text.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') || 'Unknown error';
}

export function statusClass(status: string | null | undefined): 'idle' | 'running' | 'error' {
  return status === 'running' || status === 'error' ? status : 'idle';
}

export type DiffLine = {
  type: 'ctx' | 'add' | 'del';
  text: string;
};

/**
 * Compute a compact line-level diff between oldText and newText for edit tool previews.
 * Falls back cleanly to block remove/add if inputs are very large.
 */
export function computeEditDiff(oldText: string, newText: string): {
  lines: DiffLine[];
  added: number;
  removed: number;
} {
  const a = oldText.replace(/\r\n/g, '\n').split('\n');
  const b = newText.replace(/\r\n/g, '\n').split('\n');

  if (a.length * b.length > 60_000) {
    const lines: DiffLine[] = [
      ...a.slice(0, 40).map((text): DiffLine => ({ type: 'del', text })),
      ...b.slice(0, 40).map((text): DiffLine => ({ type: 'add', text })),
    ];
    return { lines, added: b.length, removed: a.length };
  }

  // Standard LCS DP for clean minimal unified diff
  const m = a.length;
  const n = b.length;
  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let added = 0;
  let removed = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      lines.push({ type: 'ctx', text: a[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({ type: 'del', text: a[i] });
      removed += 1;
      i += 1;
    } else {
      lines.push({ type: 'add', text: b[j] });
      added += 1;
      j += 1;
    }
  }
  while (i < m) {
    lines.push({ type: 'del', text: a[i] });
    removed += 1;
    i += 1;
  }
  while (j < n) {
    lines.push({ type: 'add', text: b[j] });
    added += 1;
    j += 1;
  }
  return { lines, added, removed };
}

export function extractEditPair(input: unknown): { oldText: string; newText: string } | null {
  if (!isRecord(input)) return null;
  const oldCandidates = [input.oldText, input.old_text, input.old_string, input.oldString];
  const newCandidates = [input.newText, input.new_text, input.new_string, input.newString];
  const oldText = oldCandidates.find((v): v is string => typeof v === 'string');
  const newText = newCandidates.find((v): v is string => typeof v === 'string');
  if (oldText !== undefined && newText !== undefined) {
    return { oldText, newText };
  }
  return null;
}

export function normalizeCwdKey(cwd: string): string {
  return cwd.replace(/[\\/]+$/, '').toLowerCase();
}
