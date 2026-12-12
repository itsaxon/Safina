import { ipcRenderer } from 'electron';
import { videoChannels as ch, type VideoApi, type VideoProgress } from '../shared/video';

export const video: VideoApi = {
  load: () => ipcRenderer.invoke(ch.load),
  save: library => ipcRenderer.invoke(ch.save, library),
  keys: (provider, value) => ipcRenderer.invoke(ch.keys, provider, value),
  importMedia: kind => ipcRenderer.invoke(ch.importMedia, kind),
  importText: () => ipcRenderer.invoke(ch.importText),
  reveal: id => ipcRenderer.invoke(ch.reveal, id),
  run: (id, job) => ipcRenderer.invoke(ch.run, id, job),
  cancel: id => ipcRenderer.invoke(ch.cancel, id),
  onProgress(listener) {
    const handler = (_: Electron.IpcRendererEvent, event: VideoProgress) => listener(event);
    ipcRenderer.on(ch.progress, handler);
    return () => { ipcRenderer.removeListener(ch.progress, handler); };
  },
};
