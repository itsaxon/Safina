import { app, BrowserWindow, dialog, ipcMain, protocol, safeStorage } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  isValidVideoModel, ratiosByProvider, videoChannels as ch, resolutions, videoModels, videoProviderNames,
  type MovieRequest, type Ratio, type VideoApi, type VideoMode, type VideoProvider, type VideoResult,
  type VideoWorkspaceState,
} from '../shared/video';
import { KeyStore } from './key-store';
import { syncTokenPlanKey as syncLinkedTokenPlanKey, TOKEN_PLAN_MEDIA_PROVIDER } from './token-plan-link';
import { imageFileExtensions, mediaFileExtensions, newFile, VideoStorage } from './video-storage';
import { cancelVideo, normalizeWorkspaceId, startVideo, waitVideo, type VideoRequest } from './video-providers';

type Active = {
  abort: AbortController;
  key?: string;
  providerRequest?: VideoRequest;
  taskId?: string;
  done?: Promise<VideoResult>;
};

function mainWindow(event: Electron.IpcMainInvokeEvent) {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || event.senderFrame !== event.sender.mainFrame) throw Error('Invalid video request');
  return win;
}

function stopped() {
  return new DOMException('视频任务已停止', 'AbortError');
}

function parseRequest(value: unknown): MovieRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('无效的视频请求');
  const data = value as Record<string, unknown>;
  const provider = data.provider;
  if (typeof provider !== 'string' || !Object.hasOwn(videoModels, provider)) throw Error('视频供应商不存在');
  const model = provider as VideoProvider;
  const prompt = data.prompt;
  const max = 20000;
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > max * 2 || [...prompt].length > max) {
    throw Error('请填写有效的视频提示词');
  }
  if (typeof data.ratio !== 'string' || !ratiosByProvider[model].includes(data.ratio as Ratio)) throw Error('视频比例无效');
  if (!Number.isInteger(data.duration)) throw Error('视频时长无效');
  if (typeof data.audio !== 'boolean') throw Error('声音设置无效');
  if (data.mode !== 'text' && data.mode !== 'first' && data.mode !== 'reference') throw Error('视频模式无效');
  const references = data.references;
  if (!Array.isArray(references)
    || (data.mode === 'text' && references.length !== 0)
    || (data.mode === 'first' && references.length !== 1)
    || (data.mode === 'reference' && (references.length < 1 || references.length > 70))
    || references.some(item => typeof item !== 'string')) throw Error('参考媒体数量与模式不匹配');
  const resolution = data.resolution ?? resolutions[model][0];
  if (typeof resolution !== 'string' || !resolutions[model].includes(resolution)) {
    throw Error('此视频模型不支持选择的分辨率');
  }
  const modelId = data.model === undefined ? videoModels[model].id : data.model;
  if (typeof modelId !== 'string' || !isValidVideoModel(model, modelId)) {
    throw Error('视频模型与供应商不匹配');
  }
  return {
    provider: model, model: modelId, ratio: data.ratio as Ratio, duration: data.duration as number, prompt: prompt.trim(),
    references: references as string[], mode: data.mode as VideoMode, audio: data.audio, resolution,
  };
}

export function registerVideo() {
  const root = path.join(app.getPath('userData'), 'video-studio');
  const storage = new VideoStorage(root);
  const vault = new KeyStore<VideoProvider>(root, Object.fromEntries(
    Object.entries(videoModels).map(([id, model]) => [id, model.env]),
  ) as Record<VideoProvider, string>, safeStorage);
  let loaded: Promise<void> | undefined;
  const loadKeys = () => loaded ??= vault.load();
  const active = new Map<string, Active>();
  protocol.handle('safina-video', req => storage.response(req));

  function handle<K extends Exclude<keyof VideoApi, 'onProgress' | 'workspace' | 'pickMedia'>>(key: K,
    handler: (win: BrowserWindow, ...args: Parameters<VideoApi[K]>) => ReturnType<VideoApi[K]>) {
    ipcMain.handle(ch[key], (event, ...args: Parameters<VideoApi[K]>) => handler(mainWindow(event), ...args));
  }

  const workspaceFile = path.join(root, 'workspace.json');
  let storedWorkspace: string | undefined;
  const loadWorkspace = async (): Promise<string> => {
    if (storedWorkspace !== undefined) return storedWorkspace;
    try {
      const parsed = JSON.parse(await fs.readFile(workspaceFile, 'utf8')) as { workspaceId?: unknown };
      storedWorkspace = typeof parsed?.workspaceId === 'string' ? normalizeWorkspaceId(parsed.workspaceId) : '';
    } catch {
      storedWorkspace = '';
    }
    return storedWorkspace;
  };
  const workspaceState = async (): Promise<VideoWorkspaceState> => {
    const stored = await loadWorkspace();
    const env = normalizeWorkspaceId(process.env.DASHSCOPE_WORKSPACE_ID);
    return { stored, env, effective: stored || env };
  };

  ipcMain.handle(ch.workspace, async (event, value?: unknown): Promise<VideoWorkspaceState> => {
    mainWindow(event);
    if (value !== undefined) {
      if (value === null || value === '') {
        storedWorkspace = '';
        await fs.rm(workspaceFile, { force: true }).catch(() => undefined);
      } else if (typeof value === 'string') {
        const normalized = normalizeWorkspaceId(value);
        if (normalized && !/^[a-zA-Z0-9-]{1,63}$/.test(normalized)) {
          throw Error('百炼业务空间 ID 格式无效');
        }
        storedWorkspace = normalized;
        await fs.mkdir(root, { recursive: true });
        if (normalized) await fs.writeFile(workspaceFile, JSON.stringify({ workspaceId: normalized }, null, 2));
        else await fs.rm(workspaceFile, { force: true }).catch(() => undefined);
      } else {
        throw Error('百炼业务空间 ID 格式无效');
      }
    }
    return workspaceState();
  });

  ipcMain.handle(ch.pickMedia, async (event) => {
    const win = mainWindow(event);
    const picked = await dialog.showOpenDialog(win, {
      title: '选择参考媒体',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: '参考媒体（图片/视频/音频）', extensions: mediaFileExtensions }],
    });
    if (picked.canceled || !picked.filePaths.length) return null;
    const imported = [];
    for (const filePath of picked.filePaths.slice(0, 70)) {
      imported.push(await storage.importMedia(filePath));
    }
    return imported;
  });

  handle('keys', async (_, provider, value) => {
    await loadKeys();
    if (provider !== undefined) await vault.update(provider, value);
    return vault.state();
  });
  handle('load', () => storage.load());
  handle('save', (_, library) => storage.save(library));

  handle('pickImage', async win => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      properties: ['openFile'], filters: [{ name: '首帧图片', extensions: imageFileExtensions }],
    });
    if (canceled || !filePaths[0]) return null;
    return storage.importImage(filePaths[0]);
  });

  handle('saveCopy', async (win, id, name) => {
    const source = await storage.existing(id, 'video');
    const stem = typeof name === 'string'
      ? name.replace(/[^\p{L}\p{N}_ -]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 80)
      : '';
    const picked = await dialog.showSaveDialog(win, {
      defaultPath: (stem || 'Safina') + '.mp4',
      filters: [{ name: 'MP4', extensions: ['mp4'] }],
    });
    if (picked.canceled || !picked.filePath) return null;
    if (!picked.filePath.toLowerCase().endsWith('.mp4')) throw Error('导出扩展名与格式不匹配');
    await fs.copyFile(source, picked.filePath);
    return picked.filePath;
  });

  handle('generate', async (win, id, input) => {
    if (typeof id !== 'string' || !/^[\da-f-]{36}$/.test(id)) throw Error('无效的视频任务');
    if (active.has(id) || active.size >= 4) throw Error('任务繁忙');
    const request = parseRequest(input);
    const model = videoModels[request.provider];
    const entry: Active = { abort: new AbortController() };
    active.set(id, entry);
    const progress = (percent: number) => {
      if (!win.isDestroyed()) {
        win.webContents.send(ch.progress, { id, percent, ...(entry.taskId ? { taskId: entry.taskId } : {}) });
      }
    };
    const task = (async (): Promise<VideoResult> => {
      await loadKeys();
      const key = vault.keys.get(request.provider) || process.env[model.env]?.trim();
      if (!key) throw Error('请在设置中配置「' + videoProviderNames[request.provider].zh + '」的密钥');
      entry.key = key;
      if (entry.abort.signal.aborted) throw stopped();
      const references = await Promise.all(request.references.map(ref => storage.existing(ref, 'image')));
      if (entry.abort.signal.aborted) throw stopped();
      const ws = request.provider === 'wan' ? (await workspaceState()).effective : undefined;
      const providerRequest: VideoRequest = {
        provider: request.provider, prompt: request.prompt, ratio: request.ratio, audio: request.audio,
        mode: request.mode, duration: request.duration, resolution: request.resolution,
        model: request.model ?? model.id, references, ...(ws ? { workspaceId: ws } : {}),
      };
      entry.providerRequest = providerRequest;
      const file = newFile(request.prompt.slice(0, 40), 'mp4');
      const taskId = await startVideo(providerRequest, key, entry.abort.signal);
      entry.taskId = taskId;
      if (entry.abort.signal.aborted) {
        // The user stopped while the billable creation request was in flight.
        await cancelVideo(providerRequest, key, taskId).catch(() => undefined);
        throw stopped();
      }
      progress(3);
      await waitVideo(providerRequest, key, taskId, storage.file(file.id), entry.abort.signal, percent => {
        progress(percent);
      });
      return { file, taskId };
    })();
    entry.done = task;
    try {
      return await task;
    } finally {
      active.delete(id);
    }
  });

  handle('cancel', async (_, id) => {
    const entry = active.get(id);
    if (!entry) return;
    entry.abort.abort();
    if (entry.providerRequest && entry.key && entry.taskId) {
      // Best effort only for queued provider jobs; never block local cancellation on it.
      void cancelVideo(entry.providerRequest, entry.key, entry.taskId).catch(() => undefined);
    }
  });

  return {
    busy: () => active.size > 0,
    async syncTokenPlanKey(key: string | null, previousKey?: string) {
      await loadKeys();
      await syncLinkedTokenPlanKey(vault, TOKEN_PLAN_MEDIA_PROVIDER, key, previousKey);
    },
    async close() {
      const pending = Array.from(active.values());
      for (const task of pending) task.abort.abort();
      await Promise.allSettled(pending.map(task => task.done).filter(Boolean) as Promise<VideoResult>[]);
      await storage.flush();
    },
  };
}
