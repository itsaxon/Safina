// Deliberately mixed model families under two pi providers. No real API calls.
const { contextBridge } = require('electron');
const model = 'openai/gpt-test';
const qwen = 'qwen-token-plan-individual-cn';
const models = [
  { provider: 'openai', id: 'gpt-test', name: 'GPT Test', contextWindow: 128000, thinkingLevels: ['low', 'high'] },
  { provider: 'openai', id: 'gpt-fixed', name: 'GPT Fixed', thinkingLevels: ['high'] },
  ...Array.from({ length: 39 }, (_, i) => ({
    provider: 'openai', id: 'model-' + i, contextWindow: 64000,
  })),
  { provider: qwen, id: 'qwen-plus', name: 'Qwen Plus', contextWindow: 128000, thinkingLevels: ['off'] },
  { provider: qwen, id: 'deepseek/x', name: 'DeepSeek X', contextWindow: 256000, thinkingLevels: ['high', 'max'] },
  ...['claude', 'gemini', 'glm', 'grok', 'kimi', 'llama', 'minimax', 'mistral', 'qwen-a', 'qwen-b', 'qwen-c']
    .map(id => ({ id, provider: qwen, contextWindow: 128000, thinkingLevels: ['off', 'low', 'medium', 'high'] })),
];
const actions = [];
const session = {
  id: 'chat', name: '模型测试', cwd: 'C:/Demo', createdAt: Date.now(), model, thinking: 'high', status: 'idle',
};
let receiveEvent;
let failRefresh = false;
let resumeSwitch;
function update(sessionId, key, value) {
  actions.push([sessionId, value]);
  session[key] = value;
  receiveEvent({ sessionId, kind: 'meta', meta: { ...session } });
}
localStorage.setItem('safina:theme', process.argv.includes('--models-light') ? 'light' : 'dark');
contextBridge.exposeInMainWorld('pi', {
  info: async () => ({ platform: 'win32', homeDir: 'C:/Demo', piPath: 'C:/Demo/pi.cmd', piVersion: '0.42.0' }),
  listSessions: async () => [session],
  listGlobalModels: async () => {
    if (failRefresh) {
      failRefresh = false;
      throw Error('Synthetic offline refresh');
    }
    return { model, thinking: 'high', models };
  },
  listModels: async () => models,
  getTranscript: async () => [{ seq: 1, kind: 'message', role: 'user', text: '测试' }],
  onEvent: (listener) => { receiveEvent = listener; return () => { receiveEvent = undefined; }; },
  setModel: async (id, value) => {
    await new Promise(resolve => { resumeSwitch = resolve; });
    update(id, 'model', value);
  },
  setThinking: async (id, value) => update(id, 'thinking', value),
});
contextBridge.exposeInMainWorld('setChatThinking', (value) => {
  session.thinking = value;
  receiveEvent({ sessionId: 'chat', kind: 'meta', meta: { ...session } });
});
contextBridge.exposeInMainWorld('modelActions', () => actions);
contextBridge.exposeInMainWorld('finishSwitch', () => resumeSwitch());
contextBridge.exposeInMainWorld('failNextRefresh', () => { failRefresh = true; });
contextBridge.exposeInMainWorld('growCatalog', () => {
  for (let i = 0; i < 500; i++) {
    models.push({ provider: qwen, id: 'qwen-test-' + i, thinkingLevels: ['off', 'low', 'high'] });
  }
});
