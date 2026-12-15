// A private renderer with one project, no filesystem access and no pi process.
const { contextBridge } = require('electron');
const homeDir = 'C:/Demo';
const defaultWorkspaceDir = homeDir + '/Documents';
const cwd = homeDir + '/safina';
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

localStorage.setItem('safina:theme', 'dark');
localStorage.setItem('safina:locale', 'zh');
localStorage.setItem('safina:rail-width', '320');
localStorage.setItem('safina:prefs-v2', JSON.stringify({ prewarmEnabled: false }));
contextBridge.exposeInMainWorld('pi', {
  info: async () => ({
    platform: 'win32', homeDir, defaultWorkspaceDir, version: '0.1.0',
    ...(missingPi ? {} : { piPath: 'C:/Demo/pi.cmd', piVersion: '0.42.0' }),
  }),
  listGlobalModels: async () => ({
    model, thinking: 'high',
    models: [{ provider, id, name: 'Qwen3 Coder Plus', thinkingLevels: ['low', 'medium', 'high'] }],
  }),
  listSessions: async () => [
    { id: 'project', cwd, name: '优化首页布局', createdAt: Date.now(), status: 'idle' },
    { id: 'chat', cwd: homeDir, name: '整理设计文档', createdAt: Date.now(), status: 'idle' },
    { id: 'docs-chat', cwd: defaultWorkspaceDir, name: '默认工作区对话', createdAt: Date.now(), status: 'idle' },
  ],
  listWorkspaceFiles: async path => path === cwd ? files : [],
  getWorkspaceDiff: async () => ({
    cwd, isGitRepo: true, branch: 'main', totalAdditions: 0, totalDeletions: 0, files: [],
  }),
  onEvent: () => () => {},
});
