import type { PiModelInfo } from '@shared/types';
import { modelRef, shortModel } from './utils';
import { sortModelsBySeries } from './model-order';

/** Drop levels from another provider/model. A boolean adapter treats any
 * native enabled level in an older chat as the same on switch. */
export function selectedThinking(model?: PiModelInfo, level?: string): string | undefined {
  const levels = model?.thinkingLevels;
  if (!levels?.length || !level) return;
  if (levels.includes(level)) return level;
  // pi can persist xhigh after accepting max (and vice versa) for aliased
  // efforts. Show the matching offered option instead of the Default label.
  if (level === 'xhigh' && levels.includes('max')) return 'max';
  if (level === 'max' && levels.includes('xhigh')) return 'xhigh';
  if (model?.thinkingToggle && level !== 'off' && levels.includes('medium')) return 'medium';
}

export function findModel(models: PiModelInfo[], value?: string): PiModelInfo | undefined {
  if (!value) return;
  const exact = models.find((model) => modelRef(model) === value);
  if (exact) return exact;
  // Older session records sometimes contain just the id or display name.
  const byId = models.filter((model) => model.id === value);
  const matches = byId.length ? byId : models.filter((model) => model.name === value);
  return new Set(matches.map(modelRef)).size === 1 ? matches[0] : undefined;
}

export function modelLabel(model: PiModelInfo): string {
  const name = model.name?.trim();
  return name && name !== model.id ? name : shortModel(model.id) || name;
}

function providerTitle(provider: string, zh: boolean) {
  switch (provider) {
    case 'openai': return { label: 'OpenAI' };
    case 'openai-codex': return { label: 'OpenAI Codex' };
    case 'anthropic': return { label: 'Anthropic' };
    case 'google': return { label: 'Google' };
    case 'openrouter': return { label: 'OpenRouter' };
    case 'deepseek': return { label: 'DeepSeek' };
    case 'qwen': return { label: zh ? '千问' : 'Qwen' };
    case 'qwen-token-plan-individual-cn':
      return { label: zh ? '千问' : 'Qwen', detail: zh ? '个人版 · 中国' : 'Individual · CN' };
    default: return { label: provider || (zh ? '其他' : 'Other') };
  }
}

type ModelGroup = {
  provider: string;
  label: string;
  detail?: string;
  models: PiModelInfo[];
};

export function groupModels(models: PiModelInfo[], query: string, zh: boolean): ModelGroup[] {
  const groups = new Map<string, ModelGroup>();
  const seen = new Set<string>();
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  for (const model of models) {
    const ref = modelRef(model);
    if (!ref || seen.has(ref)) continue;
    seen.add(ref);
    // Keep the exact pi provider as the key. A single provider may offer many brands.
    const { provider } = model;
    const group: ModelGroup = groups.get(provider) ?? { provider, ...providerTitle(provider, zh), models: [] };
    if (words.length) {
      const haystack = [ref, model.name, modelLabel(model), group.label, group.detail].join(' ').toLowerCase();
      if (!words.every((word) => haystack.includes(word))) continue;
    }
    group.models.push(model);
    groups.set(provider, group);
  }
  return Array.from(groups.values()).map((group) => ({ ...group, models: sortModelsBySeries(group.models) }));
}
