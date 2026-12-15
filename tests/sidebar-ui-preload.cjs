const { contextBridge } = require('electron');
const homeDir = 'C:/Demo';
localStorage.setItem('safine:workspaces', JSON.stringify([homeDir + '/safine']));
const stamp = minute => Date.now() - (1000 - minute) * 60_000;
const session = (id, cwd, name, lastActiveAt, createdAt = 1) => ({
  id, name, cwd: cwd ? homeDir + '/' + cwd : homeDir,
  createdAt: stamp(createdAt), lastActiveAt: stamp(lastActiveAt), status: 'idle',
});
const chats = localStorage.getItem('fixture-chats') ? [
  session('e', '', '对比两种设计方案', 900, 100),
  { ...session('f', '', '整理旅行计划', 800, 500), artifacts: [
    { id: 'f:plan', sessionId: 'f', cwd: homeDir, title: '行程表', kind: 'doc', createdAt: stamp(700) },
  ] },
  session('g', '', '每周阅读摘要', 600, 400),
] : [];
const large = localStorage.getItem('fixture-large') === '1';
const titles = ['设计规范与组件库', '冬季主题配色', '设计图导出格式', '移动端留白', '侧栏设计评审', '夜间阅读模式'];
const history = large ? Array.from({ length: 1600 }, (_, i) => ({
  ...session('history-' + i, i % 2 ? '' : 'safine',
    titles[i] || (i === 1598 ? '设计稿归档 [v2]' : '阅读笔记 · ' + i), 980 - i * 10, -16000),
  model: 'qwen/qwen3-coder-plus',
})) : [];

localStorage.setItem('safine:theme', 'dark');
localStorage.setItem('safine:locale', 'zh');
localStorage.setItem('safine:rail-width', '260');
localStorage.setItem('safine:prefs-v2', JSON.stringify({ prewarmEnabled: false }));
if (!sessionStorage.getItem('safine-sidebar-fixture')) {
  localStorage.removeItem('safine:sidebar-config-v3');
  sessionStorage.setItem('safine-sidebar-fixture', '1');
}
contextBridge.exposeInMainWorld('pi', {
  info: async () => ({ platform: 'win32', homeDir, piPath: 'C:/Demo/pi.cmd', piVersion: '0.42.0' }),
  getTranscript: async () => [
    { kind: 'message', role: 'user', seq: 1, text: '这次设计评审需要准备什么？' },
    { kind: 'message', role: 'assistant', seq: 2, text: '建议准备三份材料。\n\n- 标注关键变化的前后对比图\n- 交互原型和键盘操作路径\n- 需要评审确认的问题清单' },
  ],
  listGlobalModels: async () => ({
    model: 'qwen/qwen3-coder-plus',
    models: [{ provider: 'qwen', id: 'qwen3-coder-plus', name: 'Qwen3 Coder Plus', thinkingLevels: [] }],
  }),
  listSessions: async () => new Promise(resolve => setTimeout(() => resolve([
    session('a', 'safine', '梳理交互流程', 500),
    session('b', 'daily-chat', '阅读清单', 200),
    session('c', 'safine', '准备发布日志', 100),
    session('d', 'gallery', '整理摄影素材', 300),
    ...chats,
    ...history,
  ]), 75)),
  pickFolder: async () => homeDir + '/sketchbook',
  onEvent: () => () => {},
});
