import { CH, type TextKeyState, type TextProvider } from '../shared/types';
import { KeyStore } from './key-store';

// Only pi child processes receive these values. Never mutate the desktop
// environment (other tools, the image service and the editor inherit it).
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

let store: KeyStore<TextProvider> | undefined;

export function piEnvironment(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env = { ...base };
  if (store) for (const [name, key] of store.keys) env[variables[name]] = key;
  return env;
}

export async function registerTextCredentials(directory: string, changed: () => Promise<void>) {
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
