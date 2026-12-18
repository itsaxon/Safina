// Entirely synthetic data. The desktop smoke test must never spawn pi or open real chats.
const { contextBridge, ipcRenderer } = require('electron');
const homeDir = 'C:/Demo';
const model = 'demo/deepseek-v4.1-flash';
const defaults = { model, thinking: 'high', models: [{ id: model.slice(5), provider: 'demo' }] };
const settingsFixture = process.argv.includes('--settings-fixture');
let modelReads = 0;
const settingsConfig = { agentDir: homeDir, sessionsDir: homeDir };
let settingsModels = [
  { provider: 'openai', id: 'alpha', name: 'Alpha', thinkingLevels: ['low', 'high'] },
  { provider: 'qwen', id: 'beta', name: 'Beta', thinkingLevels: ['off', 'low'] },
];
if (settingsFixture) {
  try {
    const saved = JSON.parse(localStorage.getItem('fixture:settingsModels') || 'null');
    if (Array.isArray(saved)) settingsModels = saved;
  } catch { /* use the initial catalog */ }
}
const chat = (id, name, cwd = homeDir) => ({
  id, name, cwd, model, thinking: 'high', createdAt: Date.now(), status: 'idle',
});
const sessions = [
  chat('chat', '检查项目构建结果'),
  chat('slow', '整理更新说明'),
  chat('retry', '交互设计规范'),
  chat('project', '桌面端性能优化', 'C:/Demo/safina'),
];
const items = [
  { kind: 'message', seq: 1, role: 'user', text: '帮我检查构建结果，告诉我还有哪些问题。', entryId: 'q1',
    timestamp: new Date(2026, 2, 1, 15, 54, 50).getTime() },
  { kind: 'message', seq: 2, role: 'assistant', thinking: '检查项目配置', thinkingMs: 3000,
    text: '我先检查项目配置和构建日志。' },
  { kind: 'tool', seq: 3, call: { id: 'r', name: 'read', status: 'ok', input: { path: 'package.json' } } },
  { kind: 'tool', seq: 4, call: { id: 'b', name: 'bash', status: 'error',
    input: { command: 'npm run lint' }, output: 'Missing script: lint', error: 'Missing script: lint' } },
  { kind: 'tool', seq: 5, call: { id: 'c', name: 'bash', status: 'ok',
    input: { command: 'npm run build' }, output: 'Build succeeded.' } },
  { kind: 'message', seq: 6, role: 'assistant', thinking: '汇总结果', thinkingMs: 1000,
    text: '**构建已通过。** 项目没有配置 `lint` 脚本，代码风格检查没有执行。\n\n- TypeScript 类型检查通过\n- 桌面端已生成可运行的构建产物',
    timestamp: new Date(2026, 2, 1, 15, 55).getTime(),
    turnStats: { inputTokens: 1200, outputTokens: 120, model, tokPerSec: 75, cachePercent: 22 } },
];
let listener, creates = 0, prompts = 0, retries = 0, slowReads = 0;
let tokenPlanSyncs = 0, workspaceValue = '';
const actions = [];
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
if (!settingsFixture || !localStorage.getItem('safina:theme')) {
  localStorage.setItem('safina:theme', process.argv.includes('--dark-test') ? 'dark' : 'light');
}
if (!settingsFixture || !localStorage.getItem('safina:prefs-v2')) {
  localStorage.setItem('safina:prefs-v2', JSON.stringify({ runningSubmit: 'follow-up' }));
}
contextBridge.exposeInMainWorld('pi', {
  mediaSettings: patch => ipcRenderer.invoke('pi:media:settings', patch),
  writeClipboardImage: buffer => ipcRenderer.invoke('pi:clipboard:write-image', buffer),
  textKeys: (provider, key) => ipcRenderer.invoke('pi:text:keys', provider, key),
  textProviders: () => ipcRenderer.invoke('pi:text:providers'),
  saveTextProvider: (provider, key) => ipcRenderer.invoke('pi:text:provider-save', provider, key),
  deleteTextProvider: (id) => ipcRenderer.invoke('pi:text:provider-delete', id),
  fetchTextProviderModels: (input) => ipcRenderer.invoke('pi:text:provider-models', input),
  syncTokenPlanModels: async () => { tokenPlanSyncs += 1; return true; },
  mediaKeys: (provider, key) => ipcRenderer.invoke('pi:media:keys', provider, key),
  importMedia: (kind) => ipcRenderer.invoke('pi:media:import', kind),
  revealMediaFile: (file) => ipcRenderer.invoke('pi:media:reveal', file),
  video: {
    keys: async () => ({
      encryptedStorage: true,
      providers: { ark: 'stored', wan: 'stored', 'bailian-token-plan': 'none' },
    }),
    workspace: async (value) => {
      if (value !== undefined) workspaceValue = value ?? '';
      return { stored: workspaceValue, env: '', effective: workspaceValue };
    },
  },
  info: async () => ({
    platform: 'win32', homeDir, version: process.env.npm_package_version || 'dev',
    ...(settingsFixture
      ? { piPath: 'C:/Program Files/Safina/resources/pi-runtime/pi.exe', piVersion: '1.10.0', piSource: 'bundled' }
      : { piPath: 'C:/Demo/pi.cmd', piVersion: '0.42.0', piSource: 'local' }),
  }),
  getWorkspaceDiff: async (cwd) => ({
    cwd, isGitRepo: true, branch: 'main', totalAdditions: 0, totalDeletions: 0, files: [],
  }),
  listGlobalModels: async () => {
    if (!settingsFixture) return defaults;
    modelReads++;
    const config = await ipcRenderer.invoke('pref:config');
    return { model: config.defaultProvider + '/' + config.defaultModel, thinking: config.defaultThinkingLevel, models: settingsModels };
  },
  listModels: async () => defaults.models,
  listSessions: async () => sessions,
  getTranscript: async (id) => {
    if (id === 'retry' && ++retries === 1) throw Error('Read failed');
    if (id === 'slow') { slowReads++; await delay(200); }
    return items;
  },
  readPiConfig: async () => settingsFixture ? ipcRenderer.invoke('pref:config') : settingsConfig,
  ...(settingsFixture ? {
    updatePiConfig: patch => ipcRenderer.invoke('pref:update', patch),
  } : {}),
  getStats: async () => ({
    userMessages: 1, assistantMessages: 2, toolCalls: 3, cost: 0.001,
    tokens: { total: 1320, input: 1200, output: 120, cacheRead: 0, cacheWrite: 0 },
    contextUsage: { tokens: 1320, contextWindow: 128000, percent: 1 }, avgTokPerSec: 75,
  }),
  onEvent: (fn) => { listener = fn; return () => { listener = null; }; },
  createSession: async () => { const n = ++creates; await delay(180); return chat('new' + n, '新对话'); },
  closeSession: async (id) => actions.push('closed:' + id),
  prompt: async () => { prompts++; throw Error('Offline'); },
  followUp: async () => actions.push('queued'),
  steer: async () => actions.push('steered'),
  abort: async () => actions.push('aborted'),
  deleteSession: async id => {
    const retry = actions.includes('attempt:' + id);
    actions.push('attempt:' + id);
    await delay(100);
    if (!retry) throw Error('File in use');
    actions.push('deleted:' + id);
  },
});
contextBridge.exposeInMainWorld('fixture', {
  state: () => ({ actions, slowReads, prompts, modelReads, tokenPlanSyncs }),
  setSettingsModels: (models) => {
    settingsModels = models;
    localStorage.setItem('fixture:settingsModels', JSON.stringify(models));
  },
  event: (kind, data) => listener({ sessionId: 'chat', kind, ...data }),
});
