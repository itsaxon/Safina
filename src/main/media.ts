import { app, BrowserWindow, dialog, ipcMain, nativeImage, protocol, safeStorage, shell } from 'electron';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import { CH, type MediaKeyState, type MediaProvider } from '../shared/types';

type Studio = {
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
  }]);
}

// Use a stable, separate origin for IndexedDB, generative history and preferences.
// This frame has neither a Node context nor the desktop's preload bridge.
export function registerMedia(resources = path.join(app.isPackaged ? process.resourcesPath :
  path.join(app.getAppPath(), 'resources'), 'real-media'), storage = path.join(app.getPath('userData'), 'image-studio')) {
  const keys = new Map<MediaProvider, string>();
  const inaccessible = new Set<MediaProvider>();
  const keyFile = (provider: MediaProvider) => path.join(storage, provider + '.enc');
  const canEncrypt = () => safeStorage.isEncryptionAvailable() &&
    !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text');
  const loadKeys = async () => {
    for (const id of ['ark', 'openai'] as const) {
      try {
        const encrypted = await fs.readFile(keyFile(id));
        if (canEncrypt()) keys.set(id, safeStorage.decryptString(encrypted));
        else inaccessible.add(id);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') inaccessible.add(id);
      }
    }
  };
  const keyState = (): MediaKeyState => {
    const state = (id: MediaProvider, env: string): MediaKeyState['providers'][MediaProvider] =>
      inaccessible.has(id) ? 'unavailable' : keys.has(id) ? 'stored' :
        process.env[env]?.trim() ? 'environment' : 'none';
    return {
      encryptedStorage: canEncrypt(),
      providers: { ark: state('ark', 'ARK_API_KEY'), openai: state('openai', 'OPEN_AI_API_KEY') },
    };
  };
  let current: Studio | undefined;
  let studio: Promise<Studio> | undefined;
  let importing = 0;
  const getStudio = () => {
    if (!studio) {
      const { openStudio } = require(path.join(resources, 'desktop.cjs')) as { openStudio(root: string, keys: ReadonlyMap<MediaProvider, string>): Promise<Studio> };
      studio = loadKeys().then(() => openStudio(storage, keys))
        .then((service) => current = service)
        .catch((error) => { studio = undefined; throw error; });
    }
    return studio;
  };
  protocol.handle('safina-media', async (request) => {
    try {
      return await (await getStudio()).request(request);
    } catch {
      return new Response('Cannot open the image studio. Check local storage.', { status: 500 });
    }
  });

  ipcMain.handle(CH.mediaKeys, async (event, id?: unknown, value?: unknown) => {
    if (event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid request');
    await getStudio();
    if (id === undefined) return keyState();
    if (id !== 'ark' && id !== 'openai') throw new Error('Invalid provider');
    const file = keyFile(id);
    if (value === null) {
      await fs.rm(file, { force: true });
      keys.delete(id);
    } else {
      if (!canEncrypt() || typeof value !== 'string' || !/^[\x21-\x7e]{1,4096}$/.test(value.trim())) {
        throw new Error('Cannot store provider key');
      }
      const tmp = file + '.' + randomUUID() + '.tmp';
      try {
        await fs.writeFile(tmp, safeStorage.encryptString(value.trim()), { flag: 'wx', mode: 0o600 });
        await fs.rename(tmp, file);
      } finally {
        await fs.unlink(tmp).catch(() => undefined);
      }
      keys.set(id, value.trim());
    }
    inaccessible.delete(id);
    return keyState();
  });
  ipcMain.handle(CH.openMediaFolder, async (event) => {
    if (event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid request');
    await getStudio();
    const error = await shell.openPath(storage);
    if (error) throw new Error(error);
  });
  ipcMain.handle(CH.importMedia, async (event, kind: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || event.senderFrame !== event.sender.mainFrame || (kind !== 'gallery' && kind !== 'images')) {
      throw new Error('Invalid media request');
    }
    const result = await dialog.showOpenDialog(win, kind === 'gallery' ? {
      properties: ['openDirectory'], title: 'REAL MEDIA · works.js',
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
    busy() {
      const stats = current?.jobStats();
      return Boolean(importing || stats?.activeCount || stats?.queued);
    },
    flush() { return current?.finishArchiveWrites(); },
  };
}
