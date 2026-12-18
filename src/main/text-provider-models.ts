import type { CustomProviderApi, CustomProviderModel } from '../shared/types';
import { CUSTOM_PROVIDER_APIS } from './text-provider-config';

const MAX_MODELS = 500;
const MAX_BODY_LENGTH = 5 * 1024 * 1024;

type RawRecord = Record<string, unknown>;

function asRecord(value: unknown): RawRecord | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as RawRecord : undefined;
}

function text(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength || /[\r\n]/.test(trimmed)) return undefined;
  return trimmed;
}

function positiveInteger(value: unknown): number | undefined {
  const number = typeof value === 'number' ? value
    : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN;
  return Number.isInteger(number) && number > 0 && number <= 10_000_000 ? number : undefined;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function modelEndpoint(api: CustomProviderApi, baseUrl: string): URL {
  const url = new URL(baseUrl.trim());
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Base URL must use http or https');
  url.hash = '';
  const path = url.pathname.replace(/\/+$/, '');
  if (!/\/models$/i.test(path)) url.pathname = path + '/models';
  return url;
}

function parseOne(api: CustomProviderApi, raw: unknown): CustomProviderModel | undefined {
  const entry = asRecord(raw);
  if (!entry) return undefined;
  let id = text(entry.id, 200);
  if (!id && api === 'google-generative-ai') {
    const name = text(entry.name, 300);
    if (name) id = name.startsWith('models/') ? name.slice('models/'.length) : name;
  }
  if (!id) return undefined;
  if (api === 'google-generative-ai' && Array.isArray(entry.supportedGenerationMethods)
    && !strings(entry.supportedGenerationMethods).includes('generateContent')) return undefined;

  const displayName = text(entry.display_name, 200) ?? text(entry.displayName, 200)
    ?? (api === 'google-generative-ai' ? undefined : text(entry.name, 200));
  const topProvider = asRecord(entry.top_provider);
  const architecture = asRecord(entry.architecture);
  const capabilities = asRecord(entry.capabilities);
  const contextWindow = positiveInteger(entry.contextWindow) ?? positiveInteger(entry.context_length)
    ?? positiveInteger(entry.context_window) ?? positiveInteger(entry.max_context_length)
    ?? positiveInteger(entry.inputTokenLimit) ?? positiveInteger(topProvider?.context_length);
  const maxTokens = positiveInteger(entry.maxTokens) ?? positiveInteger(entry.max_tokens)
    ?? positiveInteger(entry.max_output_tokens) ?? positiveInteger(entry.max_completion_tokens)
    ?? positiveInteger(entry.outputTokenLimit) ?? positiveInteger(topProvider?.max_completion_tokens);
  const params = strings(entry.supported_parameters);
  const reasoning = entry.reasoning === true || entry.supports_reasoning === true
    || capabilities?.reasoning === true || params.includes('reasoning');
  const modalities = strings(architecture?.input_modalities);
  const vision = strings(entry.input).includes('image') || modalities.includes('image')
    || capabilities?.vision === true;

  return {
    id,
    ...(displayName && displayName !== id ? { name: displayName } : {}),
    ...(contextWindow ? { contextWindow } : {}),
    ...(maxTokens ? { maxTokens } : {}),
    ...(reasoning ? { reasoning: true } : {}),
    ...(vision ? { input: ['text', 'image'] } : {}),
  };
}

/** Fetch a custom provider's model list using its own protocol and API key. */
export async function fetchCustomProviderModels(input: {
  api: CustomProviderApi;
  baseUrl: string;
  key?: string;
}): Promise<CustomProviderModel[]> {
  if (!CUSTOM_PROVIDER_APIS.includes(input.api)) throw new Error('Unsupported API type');
  const key = typeof input.key === 'string' ? input.key.trim() : '';
  const url = modelEndpoint(input.api, input.baseUrl);
  if (input.api === 'google-generative-ai' && key) url.searchParams.set('key', key);
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (input.api === 'anthropic-messages') {
    headers['anthropic-version'] = '2023-06-01';
    if (key) headers['x-api-key'] = key;
  } else if (input.api !== 'google-generative-ai' && key) {
    headers.Authorization = `Bearer ${key}`;
  }

  let response: Response;
  try {
    response = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(20_000) });
  } catch (error) {
    const name = error instanceof Error ? error.name : '';
    throw new Error(name === 'TimeoutError' ? 'Model list request timed out' : 'Could not reach the provider');
  }
  if (!response.ok) throw new Error(`Model list request failed (HTTP ${response.status})`);
  const body = await response.text();
  if (body.length > MAX_BODY_LENGTH) throw new Error('The model list response is too large');
  let parsed: unknown;
  try { parsed = JSON.parse(body); } catch { throw new Error('The provider returned an invalid model list'); }
  const container = asRecord(parsed);
  const list = Array.isArray(parsed) ? parsed
    : Array.isArray(container?.data) ? container.data
      : Array.isArray(container?.models) ? container.models
        : undefined;
  if (!list) throw new Error('The provider returned an invalid model list');

  const seen = new Set<string>();
  const models: CustomProviderModel[] = [];
  for (const raw of list) {
    const model = parseOne(input.api, raw);
    if (!model || seen.has(model.id)) continue;
    seen.add(model.id);
    models.push(model);
    if (models.length >= MAX_MODELS) break;
  }
  if (!models.length) throw new Error('The provider returned no models');
  return models;
}
