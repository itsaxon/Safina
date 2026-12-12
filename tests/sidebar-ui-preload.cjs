const { contextBridge } = require('electron');
const homeDir = 'C:/Demo';
localStorage.setItem('pi-studio:workspaces', JSON.stringify([homeDir + '/safina']));
const session = (id, cwd, name, lastActiveAt) => ({
  id, name, cwd: homeDir + '/' + cwd, createdAt: 1, lastActiveAt, status: 'idle',
});

localStorage.setItem('pi-studio:theme', 'dark');
localStorage.setItem('pi-studio:locale', 'zh');
localStorage.setItem('pi-studio:rail-width', '260');
localStorage.setItem('pi-studio:prefs-v2', JSON.stringify({ prewarmEnabled: false }));
contextBridge.exposeInMainWorld('pi', {
  info: async () => ({ platform: 'win32', homeDir }),
  listGlobalModels: async () => ({
    model: 'qwen/qwen3-coder-plus',
    models: [{ provider: 'qwen', id: 'qwen3-coder-plus', name: 'Qwen3 Coder Plus', thinkingLevels: [] }],
  }),
  listSessions: async () => new Promise(resolve => setTimeout(() => resolve([
    session('a', 'safina', '梳理交互流程', 500),
    session('b', 'daily-chat', '阅读清单', 200),
    session('c', 'safina', '准备发布日志', 100),
    session('d', 'gallery', '整理摄影素材', 300),
  ]), 75)),
  pickFolder: async () => homeDir + '/sketchbook',
  onEvent: () => () => {},
});
