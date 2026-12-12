import { ipcRenderer } from 'electron';
import { taskChannels as channels, type Task, type TasksApi } from '../shared/tasks';

export function createTasksApi(): TasksApi {
  return {
    list: () => ipcRenderer.invoke(channels.list),
    save: (input) => ipcRenderer.invoke(channels.save, input),
    move: (id, status) => ipcRenderer.invoke(channels.move, id, status),
    remove: (id) => ipcRenderer.invoke(channels.remove, id),
    run: (id) => ipcRenderer.invoke(channels.run, id),
    cancel: (id) => ipcRenderer.invoke(channels.cancel, id),
    setPaused: (id, paused) => ipcRenderer.invoke(channels.setPaused, id, paused),
    onChange: (listener) => {
      const handler = (_event: unknown, tasks: Task[]) => listener(tasks);
      ipcRenderer.on(channels.change, handler);
      return () => ipcRenderer.removeListener(channels.change, handler);
    },
  };
}
