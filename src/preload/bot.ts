import { ipcRenderer } from 'electron';
import { botChannels, type BotApi } from '../shared/bot';

export function createBotApi(): BotApi {
  return {
    get: () => ipcRenderer.invoke(botChannels.get),
    save: (patch) => ipcRenderer.invoke(botChannels.save, patch),
    createWorker: (cwd) => ipcRenderer.invoke(botChannels.createWorker, cwd),
  };
}
