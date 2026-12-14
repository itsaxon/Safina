// Only the task API uses real IPC. These fake chat methods cannot send a prompt to pi.
const { contextBridge, ipcRenderer } = require('electron');
const { createTasksApi } = require('../dist/preload/tasks.js');
const dark = process.argv.includes('--tasks-dark');
localStorage.setItem('safine:theme', dark ? 'dark' : 'light');
localStorage.setItem('safine:locale', dark ? 'en' : 'zh');
contextBridge.exposeInMainWorld('pi', {
  tasks: createTasksApi(),
  info: async () => ({
    platform: 'win32', version: '0.1.0', homeDir: await ipcRenderer.invoke('fixture:folder'),
    piPath: 'C:/Demo/pi.cmd', piVersion: '0.42.0',
  }),
  pickFolder: () => ipcRenderer.invoke('fixture:folder'),
  listGlobalModels: async () => ({ models: [] }),
  listSessions: async () => [{ id: 'chat-1', cwd: await ipcRenderer.invoke('fixture:folder'),
    name: '项目进展周报', status: 'idle', createdAt: Date.now() }],
  getTranscript: (id) => ipcRenderer.invoke('fixture:transcript', id),
  onEvent: () => () => {},
});
