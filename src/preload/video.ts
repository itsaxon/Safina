import { ipcRenderer } from 'electron';
import { videoChannels as ch, type VideoApi, type VideoProgress } from '../shared/video';

export const video: VideoApi = {
  load: () => ipcRenderer.invoke(ch.load),
  save: library => ipcRenderer.invoke(ch.save, library),
  keys: (provider, value) => ipcRenderer.invoke(ch.keys, provider, value),
  workspace: value => ipcRenderer.invoke(ch.workspace, value),
  pickImage: () => ipcRenderer.invoke(ch.pickImage),
  pickMedia: () => ipcRenderer.invoke(ch.pickMedia),
  saveCopy: (id, name) => ipcRenderer.invoke(ch.saveCopy, id, name),
  generate: (id, input) => ipcRenderer.invoke(ch.generate, id, input),
  cancel: id => ipcRenderer.invoke(ch.cancel, id),
  onProgress(listener) {
    const handler = (_: Electron.IpcRendererEvent, event: VideoProgress) => listener(event);
    ipcRenderer.on(ch.progress, handler);
    return () => { ipcRenderer.removeListener(ch.progress, handler); };
  },
};
