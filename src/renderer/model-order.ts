import type { PiModelInfo } from '@shared/types';

/**
 * Qwen Token Plan's current model list, newest to oldest inside each series.
 * The ordering follows the official Token Plan model tables (checked 2026-12-18):
 * https://platform.qianwenai.com/docs/token-plan/personal/token-plan-personal-overview
 *
 * Add new series in this table when their providers publish an ordered list.
 * Unknown models keep their original relative order after the listed models.
 */
const KNOWN_SERIES_ORDER: Record<string, readonly string[]> = {
  qwen: ['qwen4-max', 'qwen3.8-max', 'qwen3.8-flash', 'qwen3.7-max', 'qwen3.7-plus', 'qwen3.6-flash'],
  deepseek: [
    'deepseek-v4.1-flash-1214', 'deepseek-v4.1-flash-1017', 'deepseek-v4.1-flash',
    'deepseek-v4-pro', 'deepseek-v4-pro-0813', 'deepseek-v4-flash-0731',
  ],
  glm: ['glm-5.4', 'glm-5.3', 'glm-5.2'],
};

const SERIES_BY_ID = new Map<string, string>();
const ORDER_BY_ID = new Map<string, number>();
for (const [series, ids] of Object.entries(KNOWN_SERIES_ORDER)) {
  ids.forEach((id, index) => {
    SERIES_BY_ID.set(id, series);
    ORDER_BY_ID.set(id, index);
  });
}

/** Series family of a model, e.g. Qwen, DeepSeek or GLM. */
export function modelSeries(model: PiModelInfo): string {
  const known = SERIES_BY_ID.get(model.id);
  if (known) return known;
  const lower = model.id.toLowerCase();
  if (lower.startsWith('qwen') || lower.startsWith('qwq')) return 'qwen';
  if (lower.startsWith('deepseek')) return 'deepseek';
  if (lower.startsWith('glm') || lower.startsWith('zhipu')) return 'glm';
  if (lower.startsWith('gpt') || lower.startsWith('chatgpt') || /^o\d/.test(lower)) return 'gpt';
  if (lower.startsWith('claude')) return 'claude';
  if (lower.startsWith('gemini')) return 'gemini';
  if (lower.startsWith('grok')) return 'grok';
  if (lower.startsWith('kimi') || lower.startsWith('moonshot')) return 'kimi';
  if (lower.startsWith('minimax')) return 'minimax';
  if (lower.startsWith('llama')) return 'llama';
  if (/^(?:mistral|mixtral|codestral|devstral|magistral)/.test(lower)) return 'mistral';
  const word = /^[a-z0-9]+/.exec(lower)?.[0] ?? lower;
  return word.replace(/\d.*$/, '') || word;
}

/**
 * Group models by series (preserving the order in which each series first appears),
 * then sort each series from newest to oldest. Models without a researched rank
 * keep their supplied order, which also keeps provider catalogs without rules intact.
 */
export function sortModelsBySeries(models: PiModelInfo[]): PiModelInfo[] {
  if (!models.some((model) => ORDER_BY_ID.has(model.id))) return models;
  const groups = new Map<string, PiModelInfo[]>();
  for (const model of models) {
    const series = modelSeries(model);
    const group = groups.get(series);
    if (group) group.push(model); else groups.set(series, [model]);
  }
  const sorted: PiModelInfo[] = [];
  for (const group of groups.values()) {
    group.sort((a, b) => {
      const ar = ORDER_BY_ID.get(a.id);
      const br = ORDER_BY_ID.get(b.id);
      if (ar === undefined && br === undefined) return 0;
      if (ar === undefined) return 1;
      if (br === undefined) return -1;
      return ar - br;
    });
    sorted.push(...group);
  }
  return sorted;
}

/** The newest model of each series (one per series), ordered like sortModelsBySeries. */
export function latestModelPerSeries(models: PiModelInfo[]): PiModelInfo[] {
  const seen = new Set<string>();
  return sortModelsBySeries(models).filter((model) => {
    const series = modelSeries(model);
    if (seen.has(series)) return false;
    seen.add(series);
    return true;
  });
}
