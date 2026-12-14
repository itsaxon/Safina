// Synthetic bridge only. Preview, launch and shell actions never reach the host.
const { contextBridge } = require('electron');
const cwd = 'C:/Demo';
const model = 'demo/model';
const models = [{ id: 'model', provider: 'demo' }];
const session = { id: 'demo', name: '工作台测试', status: 'idle', cwd, model, thinking: 'high', createdAt: Date.now() };
const actions = [];
const files = [
  { path: 'src/index.ts', name: 'index.ts', dir: 'src' },
  { path: 'tests/api.ts', name: 'api.ts', dir: 'tests' },
];
const tool = (seq, name, input, status = 'ok') =>
  ({ kind: 'tool', seq, call: { id: 'call-' + seq, name, status, input } });
const transcript = [
  { kind: 'message', seq: 1, role: 'user', text: '检查项目并整理一份摘要。', images: [{
    mimeType: 'image/png',
    data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
  }] },
  tool(2, 'read', { path: 'C:\\Demo\\src\\index.ts' }),
  tool(3, 'read', { path: './src/index.ts' }),
  tool(4, 'read', { path: 'missing.txt' }, 'error'),
  tool(5, 'read', { path: '../other.txt' }),
  tool(6, 'read', { path: 'C:/Demo2/other.txt' }),
  tool(7, 'subagent', { agent: 'review', task: '检查项目' }),
  tool(8, 'write', { path: 'report.md', content: '# 项目摘要\n\n检查完成。' }),
  { kind: 'message', seq: 9, role: 'assistant', text: '已将摘要写入 report.md。' },
];
localStorage.setItem('safine:theme', process.argv.includes('--dark-test') ? 'dark' : 'light');
contextBridge.exposeInMainWorld('pi', {
  info: async () => ({
    platform: 'win32', homeDir: cwd, version: '0.1.0', piPath: 'C:/Demo/pi.cmd', piVersion: '0.42.0',
  }),
  listGlobalModels: async () => ({ model, models, thinking: 'high' }),
  listModels: async () => models,
  listSessions: async () => [session],
  readPiConfig: async () => ({ globalInstructions: '', agentDir: cwd, sessionsDir: cwd }),
  onEvent: () => () => {},
  getTranscript: async () => transcript,
  getStats: async () => ({ tokens: { total: 120 }, contextUsage: { percent: 1 } }),
  listWorkspaceFiles: async () => files,
  getWorkspaceDiff: async () => ({
    cwd, isGitRepo: true, branch: 'feature/demo', totalAdditions: 2, totalDeletions: 2,
    files: files.map((file) => ({ ...file, status: 'M', additions: 1, deletions: 1, diff: '-removed\n+added' })),
  }),
  previewWorkspaceFile: async (root, path) => {
    if (root !== cwd || !files.some((f) => f.path === path)) throw Error('Outside fixture');
    return { kind: 'text', content: path + '\n<script>unsafe()</script>' };
  },
  openWorkspaceFile: async (root, path) => actions.push('editor:' + root + '/' + path),
  openTerminal: async (root) => actions.push('terminal:' + root),
  openExternal: async (url) => actions.push(url),
});
contextBridge.exposeInMainWorld('fixture', { actions: () => actions });
