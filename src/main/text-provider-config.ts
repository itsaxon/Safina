import type { CustomProviderApi, CustomProviderInput, CustomProviderModel } from '../shared/types';

export type PiBuiltinProviderInfo = {
  id: string;
  name: string;
  envVars: string[];
  oauth: boolean;
  modelCount: number;
};

export type CustomProviderRecord = {
  id: string;
  name: string;
  baseUrl: string;
  api: CustomProviderApi;
  keyEnv: string;
  models: Required<CustomProviderModel>[];
};

export const CUSTOM_PROVIDER_APIS: readonly CustomProviderApi[] = [
  'openai-completions',
  'openai-responses',
  'anthropic-messages',
  'google-generative-ai',
];

const PROVIDER_ID = /^[a-z0-9][a-z0-9._-]{0,47}$/;
const ENV_NAME = /^[A-Z][A-Z0-9_]{0,80}$/;

export function selectProviderKeyEnv(envVars: readonly string[]): string | undefined {
  return envVars.find((name) => name.endsWith('_API_KEY'))
    ?? envVars.find((name) => !/^(ANTHROPIC_.*TOKEN|.*OAUTH.*)$/.test(name))
    ?? envVars[0];
}

export function normalizeBuiltinProvider(raw: unknown): PiBuiltinProviderInfo | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.id !== 'string' || !PROVIDER_ID.test(rec.id)) return undefined;
  const name = typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim().slice(0, 80) : rec.id;
  const envVars = Array.isArray(rec.envVars)
    ? [...new Set(rec.envVars.filter((v): v is string => typeof v === 'string' && ENV_NAME.test(v)))]
    : [];
  const primary = selectProviderKeyEnv(envVars);
  const ordered = primary ? [primary, ...envVars.filter((v) => v !== primary)] : [];
  const modelCount = typeof rec.modelCount === 'number' && Number.isFinite(rec.modelCount) && rec.modelCount >= 0
    ? Math.floor(rec.modelCount)
    : 0;
  return { id: rec.id, name, envVars: ordered, oauth: rec.oauth === true, modelCount };
}

export function normalizeBuiltinProviders(raw: unknown): PiBuiltinProviderInfo[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: PiBuiltinProviderInfo[] = [];
  for (const entry of raw) {
    const provider = normalizeBuiltinProvider(entry);
    if (!provider || seen.has(provider.id)) continue;
    seen.add(provider.id);
    out.push(provider);
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function customProviderEnvName(id: string, used: ReadonlySet<string>): string {
  const stem = `SAFINA_CUSTOM_${id.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`.slice(0, 70);
  let candidate = `${stem}_API_KEY`;
  let counter = 2;
  while (used.has(candidate)) {
    candidate = `${stem}_${counter}_API_KEY`;
    counter += 1;
  }
  return candidate;
}

function positiveInteger(value: unknown, fallback: number, field: string): number {
  if (value === undefined || value === null || value === '') return fallback;
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(number) || number <= 0 || number > 10_000_000) {
    throw new Error(`Invalid ${field}`);
  }
  return number;
}

function normalizeModels(raw: unknown): Required<CustomProviderModel>[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new Error('At least one model is required');
  if (raw.length > 64) throw new Error('Too many models');
  const seen = new Set<string>();
  const models: Required<CustomProviderModel>[] = [];
  let enabledCount = 0;
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) throw new Error('Invalid model');
    const rec = entry as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    if (!id || id.length > 200 || /[\r\n]/.test(id)) throw new Error('Invalid model id');
    if (seen.has(id)) throw new Error(`Duplicate model id: ${id}`);
    seen.add(id);
    const name = typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim().slice(0, 200) : undefined;
    const input = Array.isArray(rec.input)
      ? [...new Set(rec.input.filter((v): v is 'text' | 'image' => v === 'text' || v === 'image'))]
      : [];
    const enabled = rec.enabled !== false;
    if (enabled) enabledCount += 1;
    models.push({
      id,
      name: name ?? id,
      reasoning: rec.reasoning === true,
      input: input.length > 0 ? input : ['text'],
      contextWindow: positiveInteger(rec.contextWindow, 128_000, 'contextWindow'),
      maxTokens: positiveInteger(rec.maxTokens, 16_384, 'maxTokens'),
      enabled,
    });
  }
  if (enabledCount === 0) throw new Error('At least one enabled model is required');
  return models;
}

export function validateCustomProviderInput(
  raw: unknown,
  options: {
    builtinIds: ReadonlySet<string>;
    existing?: CustomProviderRecord;
    usedEnvNames: ReadonlySet<string>;
    keyEnv?: string;
  },
): CustomProviderRecord {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('Invalid provider');
  const rec = raw as Record<string, unknown>;
  const id = typeof rec.id === 'string' ? rec.id.trim() : '';
  if (!PROVIDER_ID.test(id)) throw new Error('Invalid provider id');
  if (options.builtinIds.has(id)) throw new Error('Provider id conflicts with pi built-in provider');
  if (options.existing && options.existing.id !== id) throw new Error('Provider id cannot be changed');
  const name = typeof rec.name === 'string' ? rec.name.trim() : '';
  if (!name || name.length > 80 || /[\r\n]/.test(name)) throw new Error('Invalid provider name');
  const baseUrlRaw = typeof rec.baseUrl === 'string' ? rec.baseUrl.trim() : '';
  if (!baseUrlRaw || baseUrlRaw.length > 2048) throw new Error('Invalid base URL');
  let url: URL;
  try {
    url = new URL(baseUrlRaw);
  } catch {
    throw new Error('Invalid base URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Base URL must use http or https');
  if (typeof rec.api !== 'string' || !CUSTOM_PROVIDER_APIS.includes(rec.api as CustomProviderApi)) {
    throw new Error('Unsupported API type');
  }
  const models = normalizeModels(rec.models);
  const used = new Set(options.usedEnvNames);
  if (options.existing) used.delete(options.existing.keyEnv);
  const storedEnv = options.keyEnv && ENV_NAME.test(options.keyEnv) && !used.has(options.keyEnv)
    ? options.keyEnv
    : undefined;
  const keyEnv = options.existing?.keyEnv ?? storedEnv ?? customProviderEnvName(id, used);
  return {
    id,
    name,
    baseUrl: baseUrlRaw,
    api: rec.api as CustomProviderApi,
    keyEnv,
    models,
  };
}

export function normalizeStoredCustomProvider(
  raw: unknown,
  options: { builtinIds: ReadonlySet<string>; usedIds: ReadonlySet<string>; usedEnvNames: ReadonlySet<string> },
): CustomProviderRecord | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.id !== 'string' || !PROVIDER_ID.test(rec.id) || options.builtinIds.has(rec.id) || options.usedIds.has(rec.id)) {
    return undefined;
  }
  if (typeof rec.keyEnv !== 'string' || !ENV_NAME.test(rec.keyEnv) || options.usedEnvNames.has(rec.keyEnv)) {
    return undefined;
  }
  try {
    return validateCustomProviderInput(rec, {
      builtinIds: options.builtinIds,
      usedEnvNames: options.usedEnvNames,
      keyEnv: rec.keyEnv,
    });
  } catch {
    return undefined;
  }
}

/** Serialize one provider config as pi-compatible model metadata. */
export function customProviderConfig(record: CustomProviderRecord): CustomProviderInput {
  return {
    id: record.id,
    name: record.name,
    baseUrl: record.baseUrl,
    api: record.api,
    models: record.models.map((model) => ({
      id: model.id,
      name: model.name,
      reasoning: model.reasoning,
      input: model.input,
      contextWindow: model.contextWindow,
      maxTokens: model.maxTokens,
      enabled: model.enabled !== false,
    })),
  };
}

/** Build the small pi extension that registers only Safina's local custom providers. */
export function customProviderExtensionSource(records: readonly CustomProviderRecord[]): string {
  const payload = records.map((record) => ({
    id: record.id,
    name: record.name,
    baseUrl: record.baseUrl,
    api: record.api,
    keyEnv: record.keyEnv,
    models: record.models.filter((model) => model.enabled !== false).map((model) => ({
      id: model.id,
      name: model.name || model.id,
      reasoning: model.reasoning === true,
      input: model.input.length > 0 ? model.input : ['text'],
      contextWindow: model.contextWindow,
      maxTokens: model.maxTokens,
    })),
  }));
  const json = JSON.stringify(payload).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return `'use strict';
// Generated by Safina for the pi processes Safina launches. No secrets are stored here.
const providers = ${json};
module.exports = function safinaCustomProviders(pi) {
  for (const p of providers) {
    pi.registerProvider(p.id, {
      name: p.name,
      baseUrl: p.baseUrl,
      apiKey: '$' + p.keyEnv,
      api: p.api,
      models: p.models.map(function (m) {
        return {
          type: 'chat',
          id: m.id,
          name: m.name || m.id,
          api: p.api,
          baseUrl: p.baseUrl,
          reasoning: m.reasoning === true,
          input: m.input && m.input.length ? m.input : ['text'],
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          contextWindow: m.contextWindow,
          maxTokens: m.maxTokens,
        };
      }),
    });
  }
};
`;
}
