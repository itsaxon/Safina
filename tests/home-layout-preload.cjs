// A private renderer with one project, no filesystem access and no pi process.
const { contextBridge } = require('electron');
const homeDir = 'C:/Demo';
const cwd = homeDir + '/safine';
const provider = 'qwen';
const id = 'qwen3-coder-plus';
const model = provider + '/' + id;
const files = [
  'HomeView', 'Composer', 'Sidebar', 'RightSidebar', 'Titlebar', 'Dropdown',
  'ModelSelect', 'TaskBoard', 'TaskBoardEditor', 'PackagesModal', 'SettingsModal', 'ThemeSettings',
].map(base => {
  const dir = 'src/renderer/components';
  const name = base + '.tsx';
  return { name, dir, path: dir + '/' + name };
});
const missingPi = process.argv.includes('--no-pi');

localStorage.setItem('safine:theme', 'dark');
localStorage.setItem('safine:locale', 'zh');
localStorage.setItem('safine:rail-width', '320');
localStorage.setItem('safine:prefs-v2', JSON.stringify({ prewarmEnabled: false }));
contextBridge.exposeInMainWorld('pi', {
  info: async () => ({
    platform: 'win32', homeDir, version: '0.1.0',
    ...(missingPi ? {} : { piPath: 'C:/Demo/pi.cmd', piVersion: '0.42.0' }),
  }),
  listGlobalModels: async () => ({
    model, thinking: 'high',
    models: [{ provider, id, name: 'Qwen3 Coder Plus', thinkingLevels: ['low', 'medium', 'high'] }],
  }),
  listSessions: async () => [
    { id: 'project', cwd, name: '优化首页布局', createdAt: Date.now(), status: 'idle' },
    { id: 'chat', cwd: homeDir, name: '整理设计文档', createdAt: Date.now(), status: 'idle' },
  ],
  listWorkspaceFiles: async path => path === cwd ? files : [],
  getWorkspaceDiff: async () => ({
    cwd, isGitRepo: true, branch: 'main', totalAdditions: 0, totalDeletions: 0, files: [],
  }),
  onEvent: () => () => {},
});
