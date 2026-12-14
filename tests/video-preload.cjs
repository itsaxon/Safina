// Synthetic project library and deterministic jobs in an in-memory Electron
// partition. This preload does not import the application IPC bridge.
const { contextBridge } = require('electron');
const en = process.argv.includes('--video-en');
const homeDir = 'C:/Demo';
const model = 'demo/deepseek-v4.1-flash';
const image = { modelId: 'gpt-image-2.5-flare', tier: '1K', quality: 'low' };
const keys = providers => ({ encryptedStorage: true, providers });
const keyStatus = { ark: 'stored', wan: 'stored', minimax: 'none' };
const read = (key, fallback) => JSON.parse(localStorage.getItem('fixture:' + key)) ?? fallback;
const write = (key, value) => localStorage.setItem('fixture:' + key, JSON.stringify(value));
localStorage.setItem('safine:theme', en ? 'dark' : 'light');
localStorage.setItem('safine:locale', en ? 'en' : 'zh');
localStorage.setItem('safine:prefs-v2', JSON.stringify({ prewarmEnabled: false }));
const pick = (zh, english) => en ? english : zh;
const idea = pick('停航十年后，守塔人收到了一封没有邮戳的信。', 'Ten years after the last ferry, the lighthouse keeper receives an unstamped letter.');
const script = pick(
  '外景 · 海岬灯塔 · 黄昏\n\n雾从海面升起。林舟从门缝下拾起一封没有邮戳的信。信里只有一行字。\n\n林舟（轻声）\n今晚八点，请再亮一次灯。\n\n他打开布满灰尘的开关。光柱划过海面，远处传来一声汽笛。',
  'EXT. LIGHTHOUSE — DUSK\n\nMist rises over the bay. Lin lifts an unstamped letter from the floor. A single line is written inside.\n\nLIN (softly)\nAt eight tonight, please turn the light on once more.\n\nHe flips the dusty switch. A beam sweeps the water. A distant foghorn answers.',
);
const assets = [
  { kind: 'scene', name: pick('海岬灯塔', 'North Point'), prompt: pick('月亮升上海岬，暖色灯光掠过深蓝海面，远山没入晚霞。', 'Moonrise over a headland, warm light skimming a deep blue sea.') },
  { kind: 'character', name: pick('林舟', 'Lin'), prompt: pick('沉默的守塔人，四十岁，灰色粗针织衫与旧雨衣。', 'A quiet keeper in a weathered coat and a grey wool sweater.') },
  { kind: 'prop', name: pick('旧信封', 'Envelope'), prompt: pick('米白色信封，折痕清晰，边缘沾着干涸的海盐。', 'A folded ivory envelope flecked with sea salt.') },
];
const shots = [
  {
    description: pick('暮色落在海岬上，灯塔旁的屋子亮起一扇窗。', 'As dusk falls over the headland, a window lights up.'),
    prompt: pick('海面远景，镜头从水中月影缓慢上移，露出海岬与灯塔。', 'Start on the reflection of the moon. Tilt slowly up to reveal the lighthouse.'),
    subtitle: pick('今晚八点，请再亮一次灯。', 'At eight tonight, please turn the light on once more.'),
    duration: 5, assets: [assets[0].name, assets[1].name],
  },
  {
    description: pick('光束扫过海面，远处响起汽笛。', 'The beam sweeps the bay. A foghorn answers.'),
    prompt: pick('平移跟随光束，在海平线上停留片刻。', 'Track the beam across the water, then hold on the horizon.'),
    subtitle: pick('原来你还记得。', 'You remembered.'),
    duration: 5, assets: [assets[0].name],
  },
];
const listeners = new Set();
const active = new Set();
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const file = kind => ({
  id: crypto.randomUUID() + ({ image: '.png', video: '.webm', audio: '.wav' })[kind], kind, created: Date.now(),
  name: kind === 'image' ? assets[0].name : kind === 'audio' ? pick('海风', 'Sea breeze') : pick('黄昏的海岬', 'Dusk'),
});

async function run(id, job) {
  if (job.kind === 'image') {
    for (const [field, value] of Object.entries(image)) {
      if (job[field] != null && job[field] !== value) throw Error('Unexpected image fixture');
    }
  }
  write('jobs', [...read('jobs', []), { ...job, id, ...(job.kind === 'image' ? image : {}) }]);
  active.add(id);
  const notify = percent => listeners.forEach(fn => fn({ id, percent,
    taskId: job.kind === 'movie' && percent === 12 ? job.taskId || 'offline-' + id : undefined }));
  try {
    notify(12);
    await pause(60);
    notify(56);
    while (active.has(id) && localStorage.getItem('fixture:hold') === job.kind) await pause(25);
    if (!active.has(id)) throw Error('Cancelled');
    notify(100);
    switch (job.kind) {
      case 'write':
        switch (job.input.action) {
          case 'plan': return { text: { script, shots, assets } };
          case 'rewrite': return { text: { script: script + pick('\n\n灯火继续旋转。', '\n\nThe light keeps turning.') } };
          case 'extract': return { text: { assets } };
          case 'storyboard': return { text: { shots } };
          case 'prompts': return { text: { shots: shots.map(s => ({ ...s, prompt: '35 mm · ' + s.prompt })) } };
        }
        break;
      case 'image': return { file: file('image') };
      case 'movie': return { file: file('video') };
      case 'render': return { saved: true };
    }
    throw Error('Unknown offline job');
  } finally {
    active.delete(id);
    write('finished', [...read('finished', []), id]);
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
    load: async () => read('library', { files: [], projects: [] }),
    save: async data => write('library', data),
    keys: async (provider, value) => {
      if (provider) keyStatus[provider] = value ? 'stored' : 'none';
      return keys(keyStatus);
    },
    importText: async () => idea,
    importMedia: async kind => [file(kind === 'all' ? 'video' : kind)],
    reveal: async id => write('revealed', id),
    run,
    cancel: async id => { active.delete(id); write('cancelled', id); },
    onProgress: fn => { listeners.add(fn); return () => { listeners.delete(fn); }; },
  },
});
