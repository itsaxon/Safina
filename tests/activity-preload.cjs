// A private home renderer with deterministic pi token usage and no filesystem access.
const { contextBridge } = require('electron');
const homeDir = 'C:/Demo';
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

localStorage.setItem('safina:theme', process.argv.includes('--dark-test') ? 'dark' : 'light');
localStorage.setItem('safina:locale', process.argv.includes('--en-test') ? 'en' : 'zh');
localStorage.setItem('safina:rail-width', '320');
localStorage.setItem('safina:prefs-v2', JSON.stringify({ prewarmEnabled: false }));

const two = n => String(n).padStart(2, '0');
const dateKey = date => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;

function fixture() {
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 1);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = [];
  let index = 0;
  for (const cursor = new Date(start); cursor <= today; cursor.setDate(cursor.getDate() + 1), index++) {
    const weekday = cursor.getDay();
    const seed = (index * 2654435761 + 97) >>> 0;
    const quiet = index % 11 === 0 || (weekday === 0 && index % 3 === 0);
    if (quiet) continue;
    const weekend = weekday === 0 || weekday === 6;
    days.push({
      date: dateKey(cursor),
      tokens: (weekend ? 40000 : 120000) + (seed % 880000),
    });
  }
  const todayKey = dateKey(today);
  if (!days.some(day => day.date === todayKey)) days.push({ date: todayKey, tokens: 43210 });
  return days;
}

const usage = fixture();
contextBridge.exposeInMainWorld('pi', {
  tokenActivity: async () => ({ days: usage }),
  info: async () => ({
    platform: 'win32', homeDir, version: '0.1.0',
    piPath: 'C:/Demo/pi.cmd', piVersion: '0.42.0',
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
