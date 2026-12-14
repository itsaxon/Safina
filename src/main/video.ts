import { app, BrowserWindow, dialog, ipcMain, protocol, safeStorage, shell } from 'electron';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { ensureUserPath, findOnPath } from './pi-rpc';
import { KeyStore } from './key-store';
import { videoChannels as ch, videoModels, type JobResult, type VideoJob, type VideoProvider, type VideoApi } from '../shared/video';
import { extensions, mediaType, newFile, VideoStorage } from './video-storage';
import { makeStill } from './video-images';
import { writeDrama } from './video-writer';
import { startVideo, waitVideo, type VideoRequest } from './video-providers';
import { exportVideo } from './video-export';
import type { registerMedia } from './media';

function executable(tool: 'ffmpeg' | 'ffprobe') {
  const configured = process.env[tool === 'ffmpeg' ? 'FFMPEG_PATH' : 'FFPROBE_PATH'];
  if (configured) return configured;

  const name = process.platform === 'win32' ? tool + '.exe' : tool;
  const bundled = path.join(process.resourcesPath, 'video', name);
  if (app.isPackaged && existsSync(bundled)) return bundled;

  const localInstall = path.join(app.getAppPath(), 'node_modules', '@' + tool + '-installer',
    process.platform + '-' + process.arch, name);
  if (existsSync(localInstall)) return localInstall;

  ensureUserPath();
  const onPath = findOnPath(tool);
  if (onPath) return onPath;
  for (const directory of ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin']) {
    const candidate = path.join(directory, name);
    if (existsSync(candidate)) return candidate;
  }

  throw new Error(`未找到 ${tool}。请先安装：brew install ffmpeg，或设置 ${
    tool === 'ffmpeg' ? 'FFMPEG_PATH' : 'FFPROBE_PATH'} 指向可执行文件`);
}
function mainWindow(event: Electron.IpcMainInvokeEvent) {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || event.senderFrame !== event.sender.mainFrame) throw Error('Invalid video request');
  return win;
}

export function registerVideo(media: ReturnType<typeof registerMedia>) {
  const root = path.join(app.getPath('userData'), 'video-studio');
  const storage = new VideoStorage(root);
  const vault = new KeyStore<VideoProvider>(root, {
    ark: videoModels.ark.env, wan: videoModels.wan.env, minimax: videoModels.minimax.env,
  }, safeStorage);
  let loaded: Promise<void> | undefined;
  const loadKeys = () => loaded ??= vault.load();
  const active = new Map<string, { abort: AbortController; done: Promise<JobResult> }>();
  protocol.handle('safina-video', req => storage.response(req));

  function handle<K extends Exclude<keyof VideoApi, 'onProgress'>>(key: K,
    handler: (win: BrowserWindow, ...args: Parameters<VideoApi[K]>) => ReturnType<VideoApi[K]>) {
    ipcMain.handle(ch[key], (event, ...args: Parameters<VideoApi[K]>) => handler(mainWindow(event), ...args));
  }
  handle('keys', async (_, provider, value) => {
    await loadKeys();
    if (provider !== undefined) await vault.update(provider, value);
    return vault.state();
  });
  handle('load', () => storage.load());
  handle('save', (_, library) => storage.save(library));
  handle('importText', async win => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      properties: ['openFile'], filters: [{ name: '剧本', extensions: ['txt', 'md', 'srt'] }],
    });
    if (canceled) return null;
    const file = filePaths[0];
    if (!/\.(txt|md|srt)$/i.test(file) || (await fs.stat(file)).size > 4 * 1024 * 1024) throw Error('请使用 4 MB 以内的文本');
    return (await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, '');
  });
  handle('importMedia', async (win, kind) => {
    const allowed = extensions(kind);
    if (!allowed.length) throw Error('无效的素材类型');
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      properties: ['openFile', ...(kind === 'all' ? ['multiSelections' as const] : [])],
      filters: [{ name: '素材', extensions: allowed }],
    });
    return canceled ? [] : storage.import(filePaths, kind);
  });
  handle('reveal', async (_, id) => shell.showItemInFolder(await storage.existing(id)));

  async function run(win: BrowserWindow, id: string, job: VideoJob, signal: AbortSignal): Promise<JobResult> {
    function progress(percent: number, taskId?: string) {
      if (!win.isDestroyed()) win.webContents.send(ch.progress, { id, percent, taskId });
    }
    await storage.ready();
    signal.throwIfAborted();
    switch (job.kind) {
      case 'write':
        return { text: await writeDrama(job.input, signal) };
      case 'image':
        return { file: await makeStill(job, storage, media.request, signal, progress) };
      case 'movie': {
        const input = job.input;
        if (!Object.hasOwn(videoModels, input.provider)) throw Error('视频供应商不存在');
        const model = videoModels[input.provider];
        await loadKeys();
        const key = vault.keys.get(input.provider) || process.env[model.env]?.trim();
        if (!key) throw Error('请在设置中配置 ' + model.name + ' 的密钥');
        const references = job.taskId ? [] : await Promise.all(input.references.map(ref => storage.existing(ref, 'image')));
        const request: VideoRequest = { provider: input.provider, prompt: input.prompt, ratio: input.ratio,
          audio: input.audio, mode: input.mode, duration: input.duration, resolution: input.resolution,
          model: model.id, references };
        const file = newFile(input.prompt.slice(0, 40), 'mp4');
        const taskId = job.taskId || await startVideo(request, key, signal);
        progress(3, taskId);
        await waitVideo(request, key, taskId, storage.file(file.id), signal, progress);
        return { file };
      }
      case 'render': {
        const { clips, title, ratio, subtitles, format, music } = job.input;
        if (!['mp4','srt','ass','jianying'].includes(format) || !Array.isArray(clips) || !clips.length) throw Error('无可导出的镜头');
        const caption = format === 'srt' || format === 'ass';
        const resolved = await Promise.all(clips.map(async clip => {
          if (!caption && mediaType(clip.path).startsWith('audio/')) throw Error('镜头缺少画面');
          return {
            duration: clip.duration, start: clip.start, subtitle: clip.subtitle, muted: clip.muted,
            path: caption ? '' : await storage.existing(clip.path),
            voice: clip.voice && !caption ? await storage.existing(clip.voice, 'audio') : undefined,
          };
        }));
        const name = title.replace(/[^\p{L}\p{N}_ -]/gu, '').trim().slice(0, 80) || 'Safina';
        let target: string;
        if (format === 'jianying') {
          const pick = await dialog.showOpenDialog(win, { properties: ['openDirectory'], title: '选择剪映草稿目录' });
          if (pick.canceled) return {};
          target = path.join(pick.filePaths[0], name + '-' + Date.now());
        } else {
          const pick = await dialog.showSaveDialog(win, {
            defaultPath: name + '.' + format, filters: [{ name: format.toUpperCase(), extensions: [format] }],
          });
          if (pick.canceled || !pick.filePath) return {};
          if (!pick.filePath.toLowerCase().endsWith('.' + format)) throw Error('导出扩展名与格式不匹配');
          target = pick.filePath;
        }
        await exportVideo({
          clips: resolved, format, ratio, subtitles, ffmpeg: executable('ffmpeg'), ffprobe: executable('ffprobe'),
          music: music && !caption ? await storage.existing(music, 'audio') : undefined,
        }, target, signal, progress);
        shell.showItemInFolder(target);
        return { saved: true };
      }
      default: throw Error('无效的视频任务');
    }
  }

  handle('run', async (win, id, job) => {
    if (!/^[\da-f-]{36}$/.test(id) || active.has(id) || active.size >= 4) throw Error('任务繁忙');
    const abort = new AbortController();
    const done = run(win, id, job, abort.signal);
    active.set(id, { abort, done });
    try { return await done; } finally { active.delete(id); }
  });
  handle('cancel', async (_, id) => active.get(id)?.abort.abort());
  return {
    busy: () => active.size > 0,
    async close() {
      const pending = Array.from(active.values());
      for (const task of pending) task.abort.abort();
      await Promise.allSettled([storage.flush(), ...pending.map(task => task.done)]);
    },
  };
}
