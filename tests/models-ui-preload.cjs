// Deliberately mixed model families under two pi providers. No real API calls.
const { contextBridge } = require('electron');
const model = 'openai/gpt-test';
const qwen = 'qwen-token-plan-individual-cn';
const models = [
  { provider: 'openai', id: 'gpt-test', name: 'GPT Test', contextWindow: 128000, thinkingLevels: ['low', 'high'] },
  ...Array.from({ length: 40 }, (_, i) => ({
    provider: 'openai', id: 'model-' + i, contextWindow: 64000,
  })),
  { provider: qwen, id: 'qwen-plus', name: 'Qwen Plus', contextWindow: 128000, thinkingLevels: ['off'] },
  { provider: qwen, id: 'deepseek/x', name: 'DeepSeek X', contextWindow: 256000, thinkingLevels: ['high', 'max'] },
  ...Array.from({ length: 11 }, (_, i) => ({
    provider: qwen, id: 'qwen-test-' + i, contextWindow: 128000,
  })),
];
const actions = [];
const session = {
  id: 'chat', name: '模型测试', cwd: 'C:/Demo', createdAt: Date.now(), model, thinking: 'high', status: 'idle',
};
let receiveEvent;
let failRefresh = false;
function update(sessionId, key, value) {
  actions.push([sessionId, value]);
  session[key] = value;
  receiveEvent({ sessionId, kind: 'meta', meta: { ...session } });
}
localStorage.setItem('pi-studio:theme', 'dark');
contextBridge.exposeInMainWorld('pi', {
  info: async () => ({ platform: 'win32', homeDir: 'C:/Demo' }),
  tasks: { list: async () => [], onChange: () => () => {} },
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
  setModel: async (id, value) => update(id, 'model', value),
  setThinking: async (id, value) => update(id, 'thinking', value),
});
contextBridge.exposeInMainWorld('modelActions', () => actions);
contextBridge.exposeInMainWorld('failNextRefresh', () => { failRefresh = true; });
