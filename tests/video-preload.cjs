// In-memory single-shot video fixture for the production renderer UI test.
// No application IPC, project files, provider keys or network endpoints are used.
const { contextBridge } = require('electron');

const en = process.argv.includes('--video-en');
const homeDir = 'C:/Demo';
const model = 'demo/deepseek-v4.1-flash';
const image = { modelId: 'gpt-image-2.5-flare', tier: '1K', quality: 'low' };
const keyStatus = { ark: 'stored', wan: 'stored', minimax: 'none' };
const keys = providers => ({ encryptedStorage: true, providers });
const read = (key, fallback) => JSON.parse(localStorage.getItem('fixture:' + key)) ?? fallback;
const write = (key, value) => localStorage.setItem('fixture:' + key, JSON.stringify(value));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

localStorage.setItem('safina:theme', en ? 'dark' : 'light');
localStorage.setItem('safina:locale', en ? 'en' : 'zh');
localStorage.setItem('safina:prefs-v2', JSON.stringify({ prewarmEnabled: false }));

const listeners = new Set();
const active = new Map();

function imageFile() {
  return {
    id: crypto.randomUUID() + '.png',
    name: en ? 'first-frame.png' : '首帧示例.png',
    kind: 'image',
    created: Date.now(),
  };
}

async function generate(id, input) {
  write('jobs', [...read('jobs', []), { ...input, id }]);
  const entry = { canceled: false };
  active.set(id, entry);
  const taskId = 'task-' + id.slice(0, 8);
  const notify = percent => listeners.forEach(listener => listener({ id, percent, taskId }));
  try {
    notify(3);
    await pause(20);
    notify(5);
    await pause(20);
    notify(35);
    while (localStorage.getItem('fixture:hold') === 'movie' && !entry.canceled) await pause(25);
    if (entry.canceled) throw Error('视频任务已停止');
    await pause(35);
    notify(85);
    if (localStorage.getItem('fixture:failMovie') === '1') {
      localStorage.removeItem('fixture:failMovie');
      throw Error('内容审核未通过');
    }
    await pause(35);
    notify(100);
    return {
      file: {
        id: crypto.randomUUID() + '.webm',
        name: input.prompt.slice(0, 40) || 'clip',
        kind: 'video',
        created: Date.now(),
      },
      taskId,
    };
  } finally {
    active.delete(id);
  }
}

contextBridge.exposeInMainWorld('pi', {
  info: async () => ({ platform: 'win32', homeDir, piPath: 'C:/Demo/pi.cmd', piVersion: '0.42.0' }),
  listSessions: async () => [],
  listGlobalModels: async () => ({ model, models: [{ provider: 'demo', id: model.split('/')[1] }] }),
  readPiConfig: async () => ({ globalInstructions: '', agentDir: homeDir, sessionsDir: homeDir }),
  mediaSettings: async () => ({
    defaultProvider: 'openai', defaultModel: image.modelId, spend: { cny: 0, limitCny: 0 },
    providers: [{ id: 'openai', label: 'OpenAI', models: [{ id: image.modelId, label: 'GPT Image 2.5 Flare' }] }],
  }),
  mediaKeys: async () => keys({ openai: 'stored', ark: 'none' }),
  textKeys: async () => keys({}),
  onEvent: () => () => {},
  video: {
    load: async () => read('library', { takes: [] }),
    save: async data => write('library', data),
    keys: async (provider, value) => {
      if (provider) keyStatus[provider] = value ? 'stored' : 'none';
      return keys(keyStatus);
    },
    pickImage: async () => {
      write('picked', (read('picked', 0)) + 1);
      return imageFile();
    },
    saveCopy: async (id, name) => {
      write('saved', { id, name });
      return 'C:/Demo/' + (name || 'Safina') + '.mp4';
    },
    generate,
    cancel: async id => {
      const entry = active.get(id);
      if (entry) entry.canceled = true;
      write('cancelled', id);
    },
    onProgress: listener => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  },
});
