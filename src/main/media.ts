import { app, BrowserWindow, dialog, ipcMain, nativeImage, protocol, safeStorage, shell } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { CH, type MediaSettings, type MediaProvider } from '../shared/types';
import { KeyStore } from './key-store';
import { syncTokenPlanKey as syncLinkedTokenPlanKey, TOKEN_PLAN_MEDIA_PROVIDER } from './token-plan-link';

type Studio = {
  settings(patch?: unknown): MediaSettings;
  finishArchiveWrites(): Promise<unknown>;
  jobStats(): { activeCount: number; queued: number };
  request(request: Request): Promise<Response>;
  importFiles(kind: 'gallery' | 'images', files: string[], thumbnail: (file: string) => Promise<Buffer>): Promise<{
    imported: number;
    skipped: number;
  }>;
};

export function registerMediaScheme() {
  protocol.registerSchemesAsPrivileged([{
    scheme: 'safina-media',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  }, {
    scheme: 'safina-video',
    privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true },
  }]);
}

// Use a stable, separate origin for IndexedDB, generative history and preferences.
// This frame has neither a Node context nor the desktop's preload bridge.
export function registerMedia(resources = path.join(app.isPackaged ? process.resourcesPath :
  path.join(app.getAppPath(), 'resources'), 'real-media'), storage = path.join(app.getPath('userData'), 'image-studio')) {
  const vault = new KeyStore<MediaProvider>(storage, {
    ark: 'ARK_API_KEY',
    openai: 'OPENAI_API_KEY',
    bailian: 'DASHSCOPE_API_KEY',
    'bailian-token-plan': 'QWEN_TOKEN_PLAN_INDIVIDUAL_CN_API_KEY',
  }, safeStorage);
  let current: Studio | undefined;
  let studio: Promise<Studio> | undefined;
  let loaded: Promise<void> | undefined;
  let importing = 0;
  const loadVault = () => loaded ??= vault.load().catch((error) => {
    loaded = undefined;
    throw error;
  });
  const getStudio = () => {
    if (!studio) {
      const { openStudio } = require(path.join(resources, 'desktop.cjs')) as { openStudio(root: string, keys: ReadonlyMap<MediaProvider, string>): Promise<Studio> };
      studio = loadVault().then(() => openStudio(storage, vault.keys))
        .then((service) => current = service)
        .catch((error) => { studio = undefined; throw error; });
    }
    return studio;
  };
  protocol.handle('safina-media', async (request) => {
    try {
      return await (await getStudio()).request(request);
    } catch {
      return new Response('Cannot open image tools. Check local storage.', { status: 500 });
    }
  });

  ipcMain.handle(CH.mediaKeys, async (event, id?: unknown, value?: unknown) => {
    if (event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid request');
    await getStudio();
    if (id !== undefined) await vault.update(id, value);
    return vault.state();
  });
  ipcMain.handle(CH.mediaSettings, async (event, patch?: unknown) => {
    if (event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid request');
    return (await getStudio()).settings(patch);
  });
  ipcMain.handle(CH.openMediaFolder, async (event) => {
    if (event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid request');
    await getStudio();
    const error = await shell.openPath(storage);
    if (error) throw new Error(error);
  });
  ipcMain.handle(CH.revealMediaFile, async (event, file: unknown) => {
    if (event.senderFrame !== event.sender.mainFrame || typeof file !== 'string') {
      throw new Error('Invalid media request');
    }
    const relName = file.replace(/^\/+/, '');
    if (!/^media\/prompt\/(?:thumbs\/(?:sm\/)?|images\/)[\w-]+\.(?:webp|jpg|jpeg|png)$/i.test(relName)) {
      throw new Error('Invalid media path');
    }
    await getStudio();
    const realRoot = await fs.realpath(storage);
    const realTarget = await fs.realpath(path.join(storage, relName));
    const rel = path.relative(realRoot, realTarget);
    if (path.isAbsolute(rel) || rel.startsWith('..')) {
      throw new Error('Invalid media path');
    }
    shell.showItemInFolder(realTarget);
  });
  ipcMain.handle(CH.importMedia, async (event, kind: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || event.senderFrame !== event.sender.mainFrame || (kind !== 'gallery' && kind !== 'images')) {
      throw new Error('Invalid media request');
    }
    const result = await dialog.showOpenDialog(win, kind === 'gallery' ? {
      properties: ['openDirectory'], title: '导入图库 · 选择包含 works.js 的文件夹',
    } : {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'PNG, JPEG, WebP', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    });
    if (result.canceled || !result.filePaths.length) return null;
    importing++;
    try {
      return await (await getStudio()).importFiles(kind, result.filePaths, async (file) => {
        const thumb = await nativeImage.createThumbnailFromPath(file, { width: 640, height: 640 });
        return thumb.toPNG();
      });
    } finally { importing--; }
  });

  return {
    async request(req: Request) { return (await getStudio()).request(req); },
    busy() {
      const stats = current?.jobStats();
      return Boolean(importing || stats?.activeCount || stats?.queued);
    },
    flush() { return current?.finishArchiveWrites(); },
    async syncTokenPlanKey(key: string | null, previousKey?: string) {
      await loadVault();
      await syncLinkedTokenPlanKey(vault, TOKEN_PLAN_MEDIA_PROVIDER, key, previousKey);
    },
  };
}
