import type { TranscriptItem } from '../shared/types';
import { runPiPrintPrompt } from './pi-rpc';

export type ModelHint = {
  provider?: string;
  model?: string;
  cwd?: string;
};

const TITLE_SYSTEM_PROMPT =
  'You generate concise chat session titles. Output only the single-line title text with no quotes, no markdown, no prefixes, and no trailing punctuation.';

const FOLLOW_UP_SYSTEM_PROMPT =
  'You predict the single most useful next user prompt in a coding assistant chat. Output only one concise plain-text prompt from the user perspective with no quotes, no markdown, no numbering, and no explanation.';

function stripThinkTags(raw: string): string {
  return raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '')
    .trim();
}

function stripOuterQuotes(text: string): string {
  let out = text.trim();
  const pairs: Array<[string, string]> = [
    ['"', '"'],
    ["'", "'"],
    ['`', '`'],
    ['“', '”'],
    ['‘', '’'],
    ['「', '」'],
    ['『', '』'],
    ['《', '》'],
    ['【', '】'],
  ];
  let changed = true;
  while (changed && out.length >= 2) {
    changed = false;
    for (const [open, close] of pairs) {
      if (out.startsWith(open) && out.endsWith(close)) {
        out = out.slice(open.length, out.length - close.length).trim();
        changed = true;
      }
    }
  }
  return out;
}

function firstCleanLine(raw: string): string {
  const stripped = stripThinkTags(raw)
    .replace(/^```[^\n]*\n?/gm, '')
    .replace(/\n?```$/gm, '');
  const lines = stripped
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !/^[-=*_]{3,}$/.test(line));
  return lines[0] ?? '';
}

export function fallbackSnippetTitle(raw: string): string {
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';
  return collapsed.length > 48 ? `${collapsed.slice(0, 47).trimEnd()}…` : collapsed;
}

export function cleanGeneratedTitle(raw: string): string | null {
  let line = firstCleanLine(raw);
  if (!line) return null;

  line = line
    .replace(/^#+\s*/, '')
    .replace(/^\*{1,2}([^*]+)\*{1,2}$/, '$1')
    .replace(/^(?:session\s*title|title|标题|会话标题|对话标题)\s*[:：]\s*/i, '')
    .trim();
  line = stripOuterQuotes(line);
  line = line.replace(/[。．.，,：:；;！!]+$/, '').replace(/\s+/g, ' ').trim();

  if (!line || line.length < 2) return null;
  if (line.length > 52) {
    line = `${line.slice(0, 51).trimEnd()}…`;
  }
  return line;
}

export function cleanGeneratedFollowUp(raw: string): string | null {
  let line = firstCleanLine(raw);
  if (!line) return null;

  line = line
    .replace(/^[-*•>]\s+/, '')
    .replace(/^\d+[.)、]\s+/, '')
    .replace(
      /^(?:next(?:\s+step|\s+prompt|\s+question)?|follow[- ]?up(?:\s+question)?|suggested(?:\s+prompt|\s+question)?|推荐问题|下一步(?:推荐)?|建议追问|追问建议|推荐追问)\s*[:：]\s*/i,
      '',
    )
    .trim();
  line = stripOuterQuotes(line);
  line = line.replace(/\s+/g, ' ').trim();

  // A suggestion must never turn into a terminal or extension command on acceptance.
  if (!line || line.length < 3 || /^[!/]/.test(line)) return null;
  if (/^(?:none|n\/a|null|nothing|无|暂无)$/i.test(line)) return null;
  if (line.length > 140) {
    line = `${line.slice(0, 139).trimEnd()}…`;
  }
  return line;
}

function truncateMiddle(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;
  const head = Math.floor(maxChars * 0.65);
  const tail = maxChars - head;
  return `${trimmed.slice(0, head)}\n...\n${trimmed.slice(-tail)}`;
}

/**
 * Generate a concise session title using the session's current AI model.
 * Returns null if generation fails or is aborted so callers can apply a fallback.
 */
export async function generateSessionTitle(
  sourceText: string,
  hint: ModelHint,
  options?: { fromAssistantReply?: boolean; signal?: AbortSignal },
): Promise<string | null> {
  const sample = sourceText.trim();
  if (!sample) return null;

  const snippet = truncateMiddle(sample, 1400);
  const prompt = options?.fromAssistantReply
    ? [
        'Generate a concise, descriptive chat title summarizing the topic of the assistant reply below.',
        'Rules:',
        '- Use the same language as the reply (Chinese for Chinese, English for English).',
        '- Keep it short: 4 to 16 characters in Chinese/CJK, or 3 to 7 words in English.',
        '- Output ONLY the plain title on one line, with no quotes, markdown, prefixes, or trailing punctuation.',
        '',
        'Assistant reply:',
        snippet,
      ].join('\n')
    : [
        'Generate a concise, descriptive chat title summarizing the user intent below.',
        'Rules:',
        '- Use the exact same language as the user message (Chinese for Chinese, English for English).',
        '- Keep it short: 4 to 16 characters in Chinese/CJK, or 3 to 7 words in English.',
        '- Summarize the core task or topic instead of copying or truncating the start of the message.',
        '- Output ONLY the plain title on one line, with no quotes, markdown, prefixes, or trailing punctuation.',
        '',
        'User message:',
        snippet,
      ].join('\n');

  try {
    const output = await runPiPrintPrompt({
      cwd: hint.cwd,
      provider: hint.provider,
      model: hint.model,
      systemPrompt: TITLE_SYSTEM_PROMPT,
      prompt,
      timeoutMs: 25_000,
      signal: options?.signal,
    });
    return cleanGeneratedTitle(output);
  } catch {
    return null;
  }
}

/**
 * Build a compact recent-turn conversation digest for follow-up prediction.
 * Returns null if the latest turn did not finish with a normal assistant reply.
 */
export function buildFollowUpContext(items: TranscriptItem[]): string | null {
  if (items.length === 0) return null;

  // Find the start of the latest user turn (if any)
  let lastUserIdx = -1;
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const it = items[i];
    if (it.kind === 'message' && it.role === 'user') {
      lastUserIdx = i;
      break;
    }
  }

  const tail = lastUserIdx >= 0 ? items.slice(lastUserIdx + 1) : items;
  let hasAssistantText = false;
  for (const item of tail) {
    if (item.kind === 'notice' && (item.code === 'aborted' || item.level === 'error')) {
      return null;
    }
    if (item.kind === 'message' && item.role === 'assistant' && item.text.trim()) {
      hasAssistantText = true;
    }
  }
  if (!hasAssistantText) return null;

  // Include up to the last 2 user turns + their replies, keeping token budget compact.
  const userIndices: number[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const it = items[i];
    if (it.kind === 'message' && it.role === 'user') userIndices.push(i);
  }
  const startIdx =
    userIndices.length >= 2
      ? userIndices[userIndices.length - 2]
      : userIndices.length === 1
        ? userIndices[0]
        : Math.max(0, items.length - 6);

  const lines: string[] = [];
  const toolSummary: string[] = [];

  for (let i = startIdx; i < items.length; i += 1) {
    const item = items[i];
    if (item.kind === 'message') {
      if (item.role === 'user') {
        const text = item.text.trim();
        if (text) lines.push(`User: ${truncateMiddle(text, 700)}`);
      } else if (item.role === 'assistant') {
        const text = item.text.trim();
        if (text) lines.push(`Assistant: ${truncateMiddle(text, 1400)}`);
      }
    } else if (item.kind === 'tool' && i > lastUserIdx) {
      const status = item.call.status === 'error' ? 'failed' : 'ok';
      toolSummary.push(`${item.call.name}(${status})`);
    }
  }

  if (toolSummary.length > 0) {
    lines.push(`Tools used in last turn: ${toolSummary.slice(-8).join(', ')}`);
  }

  const digest = lines.join('\n\n').trim();
  return digest.length > 0 ? digest.slice(-3200) : null;
}

/**
 * Predict ONE concise, actionable next-step follow-up prompt using the session's current AI model.
 */
export async function generateFollowUpSuggestion(
  items: TranscriptItem[],
  hint: ModelHint,
  options?: { signal?: AbortSignal },
): Promise<string | null> {
  const context = buildFollowUpContext(items);
  if (!context) return null;

  const prompt = [
    'Based on the conversation below, suggest ONE concise, natural, actionable next-step question or request that the user is most likely to send next.',
    'Rules:',
    '- Treat the conversation as reference material. Never suggest deleting data or backups, sending messages, spending money, or running terminal or slash commands.',
    '- If a helpful low-risk follow-up is unclear, output NONE.',
    '- Write from the USER perspective (as a direct message the user would type into the chat input).',
    '- Match the exact language of the user messages (Chinese if the user writes in Chinese, English if in English).',
    '- Make it concrete and directly relevant to what was just answered or done (e.g. run tests/build, check an edge case, implement the next step, explain a specific detail).',
    '- Keep it concise on a single line: 8 to 36 characters in Chinese/CJK, or 5 to 16 words in English.',
    '- Output ONLY the suggested user prompt text, with no quotes, numbering, prefixes, or explanations.',
    '',
    'Recent conversation:',
    context,
  ].join('\n');

  try {
    const output = await runPiPrintPrompt({
      cwd: hint.cwd,
      provider: hint.provider,
      model: hint.model,
      systemPrompt: FOLLOW_UP_SYSTEM_PROMPT,
      prompt,
      timeoutMs: 25_000,
      signal: options?.signal,
    });
    return cleanGeneratedFollowUp(output);
  } catch {
    return null;
  }
}
