import { ipcRenderer } from 'electron';
import { inboxChannels, type BotInboxApi, type BotInboxState } from '../shared/bot-inbox';

export function createBotInboxApi(): BotInboxApi {
  return {
    get: () => ipcRenderer.invoke(inboxChannels.get),
    setEnabled: (enabled) => ipcRenderer.invoke(inboxChannels.enabled, enabled),
    rotateKey: () => ipcRenderer.invoke(inboxChannels.rotate),
    remove: (id) => ipcRenderer.invoke(inboxChannels.remove, id),
    onChange(listener) {
      const receive = (_event: unknown, state: BotInboxState) => listener(state);
      ipcRenderer.on(inboxChannels.change, receive);
      return () => { ipcRenderer.removeListener(inboxChannels.change, receive); };
    },
  };
}
