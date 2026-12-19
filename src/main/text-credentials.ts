import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { IpcMainInvokeEvent } from 'electron';
import {
  CH,
  type CustomProviderApi,
  type CustomProviderInput,
  type CustomProviderModel,
  type TextKeyState,
  type TextProviderCatalog,
  type TextProviderEntry,
} from '../shared/types';
import { KeyStore } from './key-store';
import { loadPiBuiltinProviders } from './pi-provider-catalog';
import { isQwenTokenPlanProvider } from './qwen-token-plan-sync';
import { isLinkedTokenPlanTextProvider, LINKED_TOKEN_PLAN_TEXT_PROVIDERS } from './token-plan-link';
import {
  customProviderConfig,
  customProviderExtensionSource,
  normalizeBuiltinProviders,
  normalizeStoredCustomProvider,
  selectProviderKeyEnv,
  validateCustomProviderInput,
  type CustomProviderRecord,
  type PiBuiltinProviderInfo,
} from './text-provider-config';
import { fetchCustomProviderModels } from './text-provider-models';

// Only pi child processes receive stored values. Never overwrite the desktop
// environment for other tools, the image service or the editor.
const FALLBACK_VARIABLES: Record<string, string> = {
  openai: 'OPENAI_API_KEY',
  'qwen-token-plan-individual-cn': 'QWEN_TOKEN_PLAN_INDIVIDUAL_CN_API_KEY',
  'qwen-token-plan-cn': 'QWEN_TOKEN_PLAN_TEAM_CN_API_KEY',
  'qwen-token-plan-individual': 'QWEN_TOKEN_PLAN_INDIVIDUAL_API_KEY',
  'qwen-token-plan': 'QWEN_TOKEN_PLAN_TEAM_API_KEY',
  deepseek: 'DEEPSEEK_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  google: 'GEMINI_API_KEY',
  'zai-coding-cn': 'ZAI_CODING_CN_API_KEY',
  zai: 'ZAI_API_KEY',
  'moonshotai-cn': 'MOONSHOT_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
};

const FALLBACK_NAMES: Record<string, string> = {
  openai: 'OpenAI',
  'qwen-token-plan-individual-cn': 'Qwen Token Plan Individual CN',
  'qwen-token-plan-cn': 'Qwen Token Plan Team CN',
  'qwen-token-plan-individual': 'Qwen Token Plan Individual',
  'qwen-token-plan': 'Qwen Token Plan Team',
  deepseek: 'DeepSeek',
  anthropic: 'Anthropic',
  google: 'Google',
  'zai-coding-cn': 'Z.AI Coding CN',
  zai: 'Z.AI',
  'moonshotai-cn': 'Moonshot AI CN',
  openrouter: 'OpenRouter',
};

const FALLBACK_PROVIDERS: PiBuiltinProviderInfo[] = Object.entries(FALLBACK_VARIABLES).map(([id, env]) => ({
  id,
  name: FALLBACK_NAMES[id] ?? id,
  envVars: [env],
  oauth: id === 'openai' || id === 'anthropic',
  modelCount: 0,
}));

const CUSTOM_CONFIG_FILE = 'custom-providers.json';
const CUSTOM_EXTENSION_FILE = 'custom-providers.extension.cjs';

const BASE_ENVIRONMENT_KEYS = [
  'ARK_API_KEY', 'DASHSCOPE_API_KEY', 'MINIMAX_API_KEY', 'DASHSCOPE_WORKSPACE_ID',
  'PI_BIN', 'PI_CODING_AGENT_DIR', 'PI_CODING_AGENT_SESSION_DIR',
  'FFMPEG_PATH', 'FFPROBE_PATH',
];
const environmentKeys = new Set(BASE_ENVIRONMENT_KEYS.map((name) => name.toUpperCase()));

function addEnvironmentKey(name: string | undefined): void {
  if (name) environmentKeys.add(name.toUpperCase());
}

/** Parse `reg query HKCU\Environment` output without relying on localized headers. */
export function parseWindowsEnvironmentOutput(output: string, source: NodeJS.ProcessEnv = process.env): Map<string, string> {
  const values = new Map<string, string>();
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s+(\S+)\s+(REG_SZ|REG_EXPAND_SZ)\s*(.*)$/.exec(line);
    if (!match) continue;
    let value = match[3].trim();
    if (match[2] === 'REG_EXPAND_SZ') {
      value = value.replace(/%([^%]+)%/g, (whole, name: string) => source[name] ?? whole);
    }
    values.set(match[1], value);
  }
  return values;
}

let environmentHydrated = false;
let hydratedValues: Map<string, string> | undefined;

/**
 * Windows GUI processes can inherit a stale environment block after the user
 * adds provider keys. Fill missing provider variables from the registry so a
 * normal app restart sees the same keys as a newly opened terminal.
 */
export function hydrateUserEnvironment(): void {
  if (environmentHydrated) return;
  environmentHydrated = true;
  if (process.platform !== 'win32') return;
  try {
    const reg = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe');
    const output = execFileSync(reg, ['query', 'HKCU\\Environment'], {
      encoding: 'utf8',
      timeout: 3_000,
      windowsHide: true,
      maxBuffer: 1024 * 1024,
    });
    const values = new Map<string, string>();
    for (const [name, value] of parseWindowsEnvironmentOutput(output)) {
      const key = name.toUpperCase();
      if (!environmentKeys.has(key) || process.env[key] !== undefined || !value) continue;
      process.env[key] = value;
      values.set(key, value);
    }
    hydratedValues = values;
  } catch {
    /* registry lookup is best-effort; inherited variables still work */
  }
}

let store: KeyStore<string> | undefined;
let activeDirectory = '';
let builtinProviders: PiBuiltinProviderInfo[] = [];
let customProviders: CustomProviderRecord[] = [];
let catalogError: string | undefined;
const providerEnv = new Map<string, string>();

export type TextCredentialsOptions = {
  catalog?: PiBuiltinProviderInfo[];
  resolvePiBinary?: () => string;
  onSyncTokenPlan?: () => Promise<boolean>;
  onLinkedTokenPlanKey?: (key: string | null, previousKey: string | undefined) => Promise<void> | void;
};

export function piEnvironment(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  hydrateUserEnvironment();
  const env = { ...base };
  if (hydratedValues) {
    for (const [name, value] of hydratedValues) {
      if (env[name] === undefined) env[name] = value;
    }
  }
  if (store) {
    for (const [providerId, key] of store.keys) {
      const name = providerEnv.get(providerId);
      if (name) env[name] = key;
    }
  }
  return env;
}

export function textModelsDirectory(): string {
  return activeDirectory;
}

/** The Token Plan text key Safina holds, used to mirror it into image/video. */
export function storedTokenPlanKey(): string | undefined {
  if (!store) return undefined;
  for (const provider of LINKED_TOKEN_PLAN_TEXT_PROVIDERS) {
    const key = store.keys.get(provider);
    if (key) return key;
  }
  return undefined;
}

/** Extra `--extension` file for custom providers, only while Safina has any. */
export function customProviderExtensionPath(): string | undefined {
  if (!activeDirectory || customProviders.length === 0) return undefined;
  const target = path.join(activeDirectory, CUSTOM_EXTENSION_FILE);
  return existsSync(target) ? target : undefined;
}

async function writeFileAtomic(target: string, data: string): Promise<void> {
  await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  const tmp = `${target}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(tmp, data, { flag: 'wx', mode: 0o600 });
    await fs.rename(tmp, target);
  } finally {
    await fs.unlink(tmp).catch(() => undefined);
  }
}

async function readCustomProviders(directory: string, builtinIds: ReadonlySet<string>): Promise<CustomProviderRecord[]> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await fs.readFile(path.join(directory, CUSTOM_CONFIG_FILE), 'utf8'));
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const usedIds = new Set<string>();
  const usedEnvNames = new Set<string>();
  for (const provider of builtinProviders) {
    for (const env of provider.envVars) usedEnvNames.add(env);
  }
  const records: CustomProviderRecord[] = [];
  for (const raw of parsed) {
    const record = normalizeStoredCustomProvider(raw, { builtinIds, usedIds, usedEnvNames });
    if (!record) continue;
    usedIds.add(record.id);
    usedEnvNames.add(record.keyEnv);
    records.push(record);
  }
  return records;
}

async function persistCustomProviders(records: CustomProviderRecord[]): Promise<void> {
  if (!activeDirectory) throw new Error('Text credential directory is not initialized');
  await writeFileAtomic(path.join(activeDirectory, CUSTOM_CONFIG_FILE), JSON.stringify(records, null, 2));
}

async function writeCustomExtension(records: readonly CustomProviderRecord[]): Promise<void> {
  if (!activeDirectory) return;
  const target = path.join(activeDirectory, CUSTOM_EXTENSION_FILE);
  if (records.length === 0) {
    await fs.rm(target, { force: true });
    return;
  }
  await writeFileAtomic(target, customProviderExtensionSource(records));
}

function syncProviderEnvironment(): void {
  providerEnv.clear();
  for (const provider of builtinProviders) {
    const primary = selectProviderKeyEnv(provider.envVars);
    if (primary) providerEnv.set(provider.id, primary);
    for (const env of provider.envVars) addEnvironmentKey(env);
  }
  for (const record of customProviders) {
    providerEnv.set(record.id, record.keyEnv);
    addEnvironmentKey(record.keyEnv);
  }
}

function buildCatalog(): TextProviderCatalog {
  const state = store?.state() ?? { encryptedStorage: false, providers: {} };
  const entries: TextProviderEntry[] = [];
  for (const provider of builtinProviders) {
    const primary = selectProviderKeyEnv(provider.envVars);
    entries.push({
      id: provider.id,
      name: provider.name,
      kind: 'builtin',
      envVars: primary ? [primary, ...provider.envVars.filter((env) => env !== primary)] : [],
      oauth: provider.oauth,
      modelCount: provider.modelCount,
      keyState: primary ? state.providers[provider.id] ?? 'none' : 'none',
    });
  }
  for (const record of customProviders) {
    entries.push({
      id: record.id,
      name: record.name,
      kind: 'custom',
      envVars: [record.keyEnv],
      oauth: false,
      modelCount: record.models.filter((model) => model.enabled !== false).length,
      keyState: state.providers[record.id] ?? 'none',
      custom: customProviderConfig(record),
    });
  }
  return {
    providers: entries,
    encryptedStorage: state.encryptedStorage,
    ...(catalogError ? { error: catalogError } : {}),
  };
}

function validSender(event: IpcMainInvokeEvent): void {
  if (event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid request');
}

function assertKeyValue(value: string): string {
  const trimmed = value.trim();
  if (!/^[\x21-\x7e]{1,4096}$/.test(trimmed)) throw new Error('Cannot store provider key');
  return trimmed;
}

async function saveCustomProvider(
  raw: unknown,
  key: string | null | undefined,
): Promise<CustomProviderRecord[]> {
  if (!store) throw new Error('Text credentials are not ready');
  const builtinIds = new Set(builtinProviders.map((provider) => provider.id));
  const rawId = typeof raw === 'object' && raw !== null && !Array.isArray(raw) &&
    typeof (raw as Record<string, unknown>).id === 'string'
    ? String((raw as Record<string, unknown>).id).trim()
    : '';
  const existing = customProviders.find((record) => record.id === rawId);
  const usedEnvNames = new Set<string>();
  for (const provider of builtinProviders) {
    for (const env of provider.envVars) usedEnvNames.add(env);
  }
  for (const record of customProviders) {
    if (record.id !== rawId) usedEnvNames.add(record.keyEnv);
  }
  const record = validateCustomProviderInput(raw, { builtinIds, existing, usedEnvNames });
  let keyValue: string | null | undefined;
  if (key === null) keyValue = null;
  else if (typeof key === 'string') keyValue = assertKeyValue(key);
  if (!existing) await store.register(record.id, record.keyEnv);
  if (keyValue === null) await store.update(record.id, null);
  else if (typeof keyValue === 'string') await store.update(record.id, keyValue);
  const next = existing
    ? customProviders.map((item) => (item.id === record.id ? record : item))
    : [...customProviders, record];
  await persistCustomProviders(next);
  await writeCustomExtension(next);
  customProviders = next;
  syncProviderEnvironment();
  return next;
}

async function deleteCustomProvider(id: string): Promise<CustomProviderRecord[]> {
  if (!store) throw new Error('Text credentials are not ready');
  if (!customProviders.some((record) => record.id === id)) throw new Error('Unknown provider');
  await store.update(id, null);
  store.unregister(id);
  const next = customProviders.filter((record) => record.id !== id);
  await persistCustomProviders(next);
  await writeCustomExtension(next);
  customProviders = next;
  syncProviderEnvironment();
  return next;
}

export async function registerTextCredentials(
  directory: string,
  changed: () => Promise<void>,
  options: TextCredentialsOptions = {},
) {
  activeDirectory = directory;
  catalogError = undefined;

  let loaded: PiBuiltinProviderInfo[] = [];
  if (options.catalog) {
    loaded = normalizeBuiltinProviders(options.catalog);
  } else {
    try {
      const binaryPath = options.resolvePiBinary?.();
      loaded = await loadPiBuiltinProviders(binaryPath);
    } catch (error) {
      catalogError = error instanceof Error ? error.message : String(error);
    }
    if (loaded.length === 0) loaded = normalizeBuiltinProviders(FALLBACK_PROVIDERS);
  }
  builtinProviders = loaded;

  await fs.mkdir(directory, { recursive: true, mode: 0o700 }).catch(() => undefined);
  const builtinIds = new Set(builtinProviders.map((provider) => provider.id));
  customProviders = await readCustomProviders(directory, builtinIds);
  syncProviderEnvironment();
  hydrateUserEnvironment();

  const variables: Record<string, string> = {};
  for (const [id, env] of providerEnv) variables[id] = env;
  const { ipcMain, safeStorage } = await import('electron');
  const vault = new KeyStore(directory, variables, safeStorage);
  await vault.load();
  store = vault;
  await writeCustomExtension(customProviders);

  ipcMain.handle(CH.textKeys, async (event, provider?: unknown, value?: unknown): Promise<TextKeyState> => {
    validSender(event);
    if (provider !== undefined) {
      if (typeof provider !== 'string') throw new Error('Invalid provider');
      const previousKey = vault.keys.get(provider);
      await vault.update(provider, value);
      await changed();
      if (typeof value === 'string' && value.trim() && isQwenTokenPlanProvider(provider)) {
        await options.onSyncTokenPlan?.().catch(() => undefined);
      }
      if (isLinkedTokenPlanTextProvider(provider) && (value === null || typeof value === 'string')) {
        // The image and video studios use the same Token Plan account. Keep
        // them in step without letting a mirror failure reject the text key.
        try {
          await options.onLinkedTokenPlanKey?.(vault.keys.get(provider) ?? null, previousKey);
        } catch (error) {
          console.warn('Could not sync the linked Token Plan media key:', error);
        }
      }
    }
    return vault.state();
  });
  ipcMain.handle(CH.textProviders, async (event): Promise<TextProviderCatalog> => {
    validSender(event);
    return buildCatalog();
  });
  ipcMain.handle(CH.textProviderSave, async (event, provider?: unknown, key?: unknown): Promise<TextProviderCatalog> => {
    validSender(event);
    if (key !== undefined && key !== null && typeof key !== 'string') throw new Error('Invalid key');
    await saveCustomProvider(provider as CustomProviderInput, key as string | null | undefined);
    await changed();
    return buildCatalog();
  });
  ipcMain.handle(CH.textProviderDelete, async (event, id?: unknown): Promise<TextProviderCatalog> => {
    validSender(event);
    if (typeof id !== 'string' || !id.trim()) throw new Error('Invalid provider');
    await deleteCustomProvider(id.trim());
    await changed();
    return buildCatalog();
  });
  ipcMain.handle(CH.textProviderFetchModels, async (event, raw?: unknown): Promise<CustomProviderModel[]> => {
    validSender(event);
    const input = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
    if (typeof input.api !== 'string' || typeof input.baseUrl !== 'string') throw new Error('Invalid model list request');
    let key = typeof input.key === 'string' ? input.key.trim() : '';
    const providerId = typeof input.providerId === 'string' ? input.providerId.trim() : '';
    if (!key && providerId) {
      const record = customProviders.find((item) => item.id === providerId);
      if (record) key = vault.keys.get(record.id) ?? process.env[record.keyEnv]?.trim() ?? '';
    }
    return fetchCustomProviderModels({
      api: input.api as CustomProviderApi,
      baseUrl: input.baseUrl,
      key,
    });
  });
}
