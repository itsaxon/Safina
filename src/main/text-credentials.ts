import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { CH, type TextKeyState, type TextProvider } from '../shared/types';
import { KeyStore } from './key-store';

// Only pi child processes receive stored values. Never overwrite the desktop
// environment for other tools, the image service or the editor.
const variables: Record<TextProvider, string> = {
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

const ENVIRONMENT_KEYS = new Set([
  ...Object.values(variables),
  'ARK_API_KEY', 'DASHSCOPE_API_KEY', 'MINIMAX_API_KEY', 'DASHSCOPE_WORKSPACE_ID',
  'PI_BIN', 'PI_CODING_AGENT_DIR', 'PI_CODING_AGENT_SESSION_DIR',
  'FFMPEG_PATH', 'FFPROBE_PATH',
].map(name => name.toUpperCase()));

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
      if (!ENVIRONMENT_KEYS.has(key) || process.env[key] !== undefined || !value) continue;
      process.env[key] = value;
      values.set(key, value);
    }
    hydratedValues = values;
  } catch {
    /* registry lookup is best-effort; inherited variables still work */
  }
}

let store: KeyStore<TextProvider> | undefined;

export function piEnvironment(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  hydrateUserEnvironment();
  const env = { ...base };
  if (hydratedValues) {
    for (const [name, value] of hydratedValues) {
      if (env[name] === undefined) env[name] = value;
    }
  }
  if (store) for (const [name, key] of store.keys) env[variables[name]] = key;
  return env;
}

export async function registerTextCredentials(directory: string, changed: () => Promise<void>) {
  hydrateUserEnvironment();
  const { ipcMain, safeStorage } = await import('electron');
  const vault = new KeyStore(directory, variables, safeStorage);
  await vault.load();
  store = vault;
  ipcMain.handle(CH.textKeys, async (event, provider?: unknown, value?: unknown): Promise<TextKeyState> => {
    if (event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid request');
    if (provider !== undefined) {
      await vault.update(provider, value);
      await changed();
    }
    return vault.state();
  });
}
