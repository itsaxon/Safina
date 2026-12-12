// Only the task API uses real IPC. These fake chat methods cannot send a prompt to pi.
const { contextBridge, ipcRenderer } = require('electron');
const { createTasksApi } = require('../dist/preload/tasks.js');
const dark = process.argv.includes('--tasks-dark');
localStorage.setItem('pi-studio:theme', dark ? 'dark' : 'light');
localStorage.setItem('pi-studio:locale', dark ? 'en' : 'zh');
localStorage.setItem('pi-studio:prefs-v2', JSON.stringify({ homeHeroFx: false }));
contextBridge.exposeInMainWorld('pi', {
  tasks: createTasksApi(),
  info: async () => ({ platform: 'win32', version: '0.1.0', homeDir: await ipcRenderer.invoke('fixture:folder') }),
  pickFolder: () => ipcRenderer.invoke('fixture:folder'),
  listGlobalModels: async () => ({ models: [] }),
  listSessions: async () => [{ id: 'chat-1', cwd: await ipcRenderer.invoke('fixture:folder'),
    name: '项目进展周报', status: 'idle', createdAt: Date.now() }],
  getTranscript: (id) => ipcRenderer.invoke('fixture:transcript', id),
  onEvent: () => () => {},
});
