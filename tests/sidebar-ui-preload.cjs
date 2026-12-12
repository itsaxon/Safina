const { contextBridge } = require('electron');
const homeDir = 'C:/Demo';
localStorage.setItem('pi-studio:workspaces', JSON.stringify([homeDir + '/safina']));
const session = (id, cwd, name, lastActiveAt, createdAt = 1) => ({
  id, name, cwd: cwd ? homeDir + '/' + cwd : homeDir, createdAt, lastActiveAt, status: 'idle',
});
const chats = localStorage.getItem('fixture-chats') ? [
  session('e', '', '对比两种设计方案', 900, 100),
  { ...session('f', '', '整理旅行计划', 800, 500), artifacts: [
    { id: 'f:plan', sessionId: 'f', cwd: homeDir, title: '行程表', kind: 'doc', createdAt: 700 },
  ] },
  session('g', '', '每周阅读摘要', 600, 400),
] : [];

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
    ...chats,
  ]), 75)),
  pickFolder: async () => homeDir + '/sketchbook',
  onEvent: () => () => {},
});
