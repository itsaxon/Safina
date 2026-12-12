// Synthetic local dates only. No IPC, filesystem access, or live agents.
const { contextBridge } = require('electron');
const sources = ['pi', 'codex', 'claude', 'gemini'];
const homeDir = 'C:/Demo';
const model = 'demo/deepseek-v4.1-flash';
const now = new Date();
const year = now.getFullYear();
const key = date => [date.getFullYear(), date.getMonth() + 1, date.getDate()]
  .map(value => String(value).padStart(2, '0')).join('-');

function series(index) {
  let seed = 41739 + index * 13579;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const days = [];
  const add = (date, tokens) => days.push({ date: key(date), tokens });
  for (const day of [2, 10, 11, 17, 25]) {
    add(new Date(year - 1, 10, day, 12), Math.round(18000 + random() * 92000));
  }
  for (let ago = 122; ago > 0; ago--) {
    const date = new Date(year, now.getMonth(), now.getDate() - ago, 12);
    if (date.getFullYear() !== year) continue;
    const weekend = date.getDay() === 0 || date.getDay() === 6;
    if (ago > 3 && random() < (weekend ? .42 : .13)) continue;
    const intensity = (.76 + .24 * Math.cos(ago / 8)) * (weekend ? .44 : 1);
    add(date, Math.round(4800 + intensity * (260000 + index * 32000) * random() ** 1.6));
  }
  add(now, [148652, 227401, 79618, 53269][index]);
  return { sources, days };
}

const fixtures = sources.map((_, i) => series(i));
localStorage.setItem('pi-studio:theme', process.argv.includes('--dark-test') ? 'dark' : 'light');
localStorage.setItem('pi-studio:locale', 'zh');
localStorage.setItem('pi-studio:prefs-v2', JSON.stringify({ prewarmEnabled: false }));
contextBridge.exposeInMainWorld('pi', {
  info: async () => ({ platform: 'win32', homeDir }),
  listGlobalModels: async () => ({
    model, thinking: 'high', models: [{ id: model.slice(5), provider: 'demo' }],
  }),
  listSessions: async () => [
    ['优化首页交互', 'safina'],
    ['整理项目文档', 'safina'],
    ['探索城市摄影风格'],
    ['周末徒步路线'],
    ['读书笔记与灵感'],
  ].map(([name, folder], i) => ({
    id: 'demo-' + i, name, model, cwd: folder ? homeDir + '/' + folder : homeDir,
    createdAt: now.getTime() - i * 3600000, status: 'idle',
  })),
  tokenActivity: async source => {
    const fixture = fixtures[sources.indexOf(source)];
    if (!fixture) throw new Error('Unknown token source');
    return fixture;
  },
  onEvent: () => () => {},
});
