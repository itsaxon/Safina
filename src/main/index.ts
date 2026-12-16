import {
  app,
  BrowserWindow,
  clipboard,
  ClipboardItem,
  dialog,
  ipcMain,
  nativeImage,
  shell,
  type IpcMainInvokeEvent,
  type OpenDialogOptions,
} from 'electron';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  CreateSessionInput,
  ExtensionUiResponsePayload,
  ImageAttachment,
  PackageCatalogQuery,
  PiApi,
  PiConfigPatch,
} from '../shared/types';
import { CH } from '../shared/types';
import {
  fetchPackageCatalog,
  installPackage,
  listInstalledPackages,
  removePackage,
  updatePackages,
} from './packages';
import { findOnPath, getPiVersion, resolvePiBinary, resolvePiRuntime } from './pi-rpc';
import { SessionManager } from './session-manager';
import {
  readPiConfigSnapshot,
  updatePiConfigFile,
  writeGlobalInstructions,
} from './session-store';
import { getWorkspaceDiff, listWorkspaceFiles, previewWorkspaceFile, resolveWorkspaceFile } from './workspace-tools';
import { registerTasks, type TaskController } from './tasks';
import { registerTextCredentials } from './text-credentials';
import { hasConfiguredQwenTokenPlanKey, qwenTokenPlanExtensionPath } from './qwen-token-plan-sync';
import { registerMedia, registerMediaScheme } from './media';
import { registerVideo } from './video';
import { readTokenActivity } from './token-activity';
import { defaultWorkspaceDir } from './default-workspace';

registerMediaScheme();
let video: ReturnType<typeof registerVideo> | undefined;
let taskController: TaskController | undefined;
let media: ReturnType<typeof registerMedia> | undefined;

const isDev = process.env.SAFINA_DEV === '1';

type RuntimeInfo = Awaited<ReturnType<PiApi['info']>>;

const sessionManager = new SessionManager((event) => {
  taskController?.onSessionEvent(event);
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed() || win.webContents.isDestroyed()) continue;
    try {
      win.webContents.send(CH.event, event);
    } catch {
      // A window can close between the checks above and this send.
    }
  }
});

let runtimeInfoPromise: Promise<RuntimeInfo> | undefined;
let ipcRegistered = false;
let quitting = false;

function rendererUrl(): string {
  return isDev ? 'http://localhost:5273' : '';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requiredString(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`${name} must be a non-empty string`);
  }
  return value;
}

function optionalString(value: unknown, name: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new Error(`${name} must be a string`);
  return value;
}

function parseImages(value: unknown): ImageAttachment[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const out: ImageAttachment[] = [];
  for (const item of value) {
    if (
      isRecord(item) &&
      typeof item.data === 'string' &&
      item.data.length > 0 &&
      typeof item.mimeType === 'string' &&
      item.mimeType.startsWith('image/')
    ) {
      out.push({ data: item.data, mimeType: item.mimeType });
    }
  }
  return out.length > 0 ? out : undefined;
}

const MAX_CLIPBOARD_IMAGE_BYTES = 15 * 1024 * 1024;

function mimeFromImageExt(filePath: string): string | undefined {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    case '.bmp':
      return 'image/bmp';
    default:
      return undefined;
  }
}

async function readClipboardPayload(format: string): Promise<Buffer | undefined> {
  try {
    for (const item of await clipboard.read()) {
      const type = item.types.find(t => t === format || t.toLowerCase() === format.toLowerCase());
      if (!type) continue;
      const payload = await item.getType(type);
      if (typeof payload === 'string') return Buffer.from(payload, 'utf8');
      if (payload && typeof (payload as Blob).arrayBuffer === 'function') {
        return Buffer.from(await (payload as Blob).arrayBuffer());
      }
    }
  } catch {
    /* Ignore unavailable or unsupported clipboard formats. */
  }
  return undefined;
}

async function readNativeClipboardImage(): Promise<(ImageAttachment & { name?: string }) | null> {
  try {
    for (const item of await clipboard.read()) {
      const type = item.types.find(t => /^image\/(?:png|jpe?g|webp|gif|bmp)$/i.test(t));
      if (!type) continue;
      const payload = await item.getType(type);
      if (!payload || typeof payload === 'string') continue;
      const bytes = Buffer.from(await (payload as Blob).arrayBuffer());
      if (!bytes.length || bytes.length > MAX_CLIPBOARD_IMAGE_BYTES) continue;
      const nativeImg = nativeImage.createFromBuffer(bytes);
      const png = nativeImg.isEmpty() ? bytes : nativeImg.toPNG();
      if (png.length > 0 && png.length <= MAX_CLIPBOARD_IMAGE_BYTES) {
        return { data: png.toString('base64'), mimeType: 'image/png', name: 'clipboard.png' };
      }
    }
  } catch {
    /* ignore and try file-path fallback */
  }

  // Windows File Explorer Ctrl+C on an image file populates FileNameW (UTF-16LE null-terminated path).
  if (process.platform === 'win32') {
    try {
      const buf = await readClipboardPayload('electron application/osclipboard;format="FileNameW"');
      if (buf && buf.length >= 2) {
        const rawPath = buf.toString('utf16le').replace(/\0.*$/, '').trim();
        const mimeType = rawPath ? mimeFromImageExt(rawPath) : undefined;
        if (rawPath && mimeType && fs.existsSync(rawPath)) {
          const stat = fs.statSync(rawPath);
          if (stat.isFile() && stat.size > 0 && stat.size <= MAX_CLIPBOARD_IMAGE_BYTES) {
            const bytes = fs.readFileSync(rawPath);
            return {
              data: bytes.toString('base64'),
              mimeType,
              name: path.basename(rawPath),
            };
          }
        }
      }
    } catch {
      /* ignore */
    }
  }

  return null;
}

function parseCreateInput(value: unknown): CreateSessionInput {
  if (!isRecord(value)) throw new Error('createSession input must be an object');
  const rawCwd = optionalString(value.cwd, 'cwd');
  return {
    cwd: rawCwd && rawCwd.trim() ? rawCwd.trim() : defaultWorkspaceDir(),
    name: optionalString(value.name, 'name'),
    model: optionalString(value.model, 'model'),
    thinking: optionalString(value.thinking, 'thinking'),
  };
}

function runtimeInfo(): Promise<RuntimeInfo> {
  runtimeInfoPromise ??= (async () => {
    const homeDir = os.homedir();
    try {
      const runtime = resolvePiRuntime();
      const piPath = runtime.binaryPath;
      const piVersion = await getPiVersion(piPath);
      return {
        version: app.getVersion(),
        platform: process.platform,
        homeDir,
        defaultWorkspaceDir: defaultWorkspaceDir(),
        piPath,
        piSource: runtime.source,
        ...(piVersion ? { piVersion } : {}),
      };
    } catch (error) {
      console.warn('Could not inspect the pi runtime:', error);
      return {
        version: app.getVersion(),
        platform: process.platform,
        homeDir,
        defaultWorkspaceDir: defaultWorkspaceDir(),
      };
    }
  })();
  return runtimeInfoPromise;
}

/** Only the main document's preload bridge may invoke desktop IPC. */
function handleIpc<A extends unknown[]>(channel: string, listener: (event: IpcMainInvokeEvent, ...args: A) => unknown): void {
  ipcMain.handle(channel, (event, ...args) => {
    if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame) {
      throw new Error('Invalid IPC request');
    }
    return listener(event, ...(args as A));
  });
}

function registerIpc(): void {
  if (ipcRegistered) return;
  ipcRegistered = true;

  handleIpc(CH.info, async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return {
      ...(await runtimeInfo()),
      fullscreen: Boolean(win && !win.isDestroyed() && win.isFullScreen()),
    };
  });

  handleIpc(CH.pickFolder, async (event) => {
    const options: OpenDialogOptions = { properties: ['openDirectory'] };
    const owner = BrowserWindow.fromWebContents(event.sender);
    const result = owner
      ? await dialog.showOpenDialog(owner, options)
      : await dialog.showOpenDialog(options);
    return result.canceled || !result.filePaths[0] ? null : result.filePaths[0];
  });

  handleIpc(CH.readClipboardImage, async () => readNativeClipboardImage());
  handleIpc(CH.writeClipboardImage, async (_event, buffer: ArrayBuffer) => {
    try {
      const bytes = Buffer.from(new Uint8Array(buffer));
      if (!bytes.length || bytes.length > MAX_CLIPBOARD_IMAGE_BYTES) return false;
      const image = nativeImage.createFromBuffer(bytes);
      if (image.isEmpty()) return false;
      await clipboard.write([
        new ClipboardItem({ 'image/png': new Blob([new Uint8Array(image.toPNG())], { type: 'image/png' }) }),
      ]);
      return true;
    } catch {
      return false;
    }
  });

  handleIpc(CH.createSession, async (_event, input: unknown) => {
    return sessionManager.create(parseCreateInput(input));
  });
  handleIpc(CH.warmWorkspace, async (_event, cwd: unknown) => {
    if (typeof cwd === 'string' && cwd.trim()) {
      void sessionManager.warmWorkspace(cwd);
    }
  });
  handleIpc(CH.listSessions, async () => sessionManager.listSessions(false));
  handleIpc(CH.tokenActivity, async () => readTokenActivity());
  handleIpc(CH.refreshSessions, async () => sessionManager.listSessions(true));
  handleIpc(CH.closeSession, async (_event, id: unknown) => {
    await sessionManager.closeSession(requiredString(id, 'session id'));
  });
  handleIpc(CH.deleteSession, async (_event, id: unknown) => {
    await sessionManager.deleteSession(requiredString(id, 'session id'), (fp) => shell.trashItem(fp));
  });
  handleIpc(CH.renameSession, async (_event, id: unknown, name: unknown) => {
    return sessionManager.renameSession(requiredString(id, 'session id'), requiredString(name, 'name'));
  });
  handleIpc(CH.prompt, async (_event, id: unknown, text: unknown, images?: unknown) => {
    const parsedImages = parseImages(images);
    const msg = typeof text === 'string' ? text : '';
    if (!msg.trim() && !parsedImages) throw new Error('prompt must contain text or images');
    await sessionManager.prompt(requiredString(id, 'session id'), msg, parsedImages);
  });
  handleIpc(CH.steer, async (_event, id: unknown, text: unknown, images?: unknown) => {
    const parsedImages = parseImages(images);
    const msg = typeof text === 'string' ? text : '';
    if (!msg.trim() && !parsedImages) throw new Error('steering message must contain text or images');
    await sessionManager.steer(requiredString(id, 'session id'), msg, parsedImages);
  });
  handleIpc(CH.followUp, async (_event, id: unknown, text: unknown, images?: unknown) => {
    const parsedImages = parseImages(images);
    const msg = typeof text === 'string' ? text : '';
    if (!msg.trim() && !parsedImages) throw new Error('follow-up message must contain text or images');
    await sessionManager.followUp(requiredString(id, 'session id'), msg, parsedImages);
  });
  handleIpc(CH.clearQueue, async (_event, id: unknown) => {
    return sessionManager.clearQueue(requiredString(id, 'session id'));
  });
  handleIpc(CH.abort, async (_event, id: unknown) => {
    await sessionManager.abort(requiredString(id, 'session id'));
  });
  handleIpc(CH.transcript, async (_event, id: unknown) => {
    return sessionManager.getTranscript(requiredString(id, 'session id'));
  });
  handleIpc(CH.stats, async (_event, id: unknown) => {
    return sessionManager.getStats(requiredString(id, 'session id'));
  });
  handleIpc(CH.listModels, async (_event, id: unknown) => {
    return sessionManager.listModels(requiredString(id, 'session id'));
  });
  handleIpc(CH.globalModels, async () => {
    return sessionManager.listGlobalModels();
  });
  handleIpc(CH.syncTokenPlanModels, async () => {
    return sessionManager.syncTokenPlanModels(true);
  });
  handleIpc(CH.setModel, async (_event, id: unknown, model: unknown) => {
    await sessionManager.setModel(requiredString(id, 'session id'), requiredString(model, 'model'));
  });
  handleIpc(CH.setThinking, async (_event, id: unknown, level: unknown) => {
    await sessionManager.setThinking(requiredString(id, 'session id'), requiredString(level, 'thinking level'));
  });
  handleIpc(CH.compact, async (_event, id: unknown) => {
    await sessionManager.compact(requiredString(id, 'session id'));
  });
  handleIpc(CH.titlebarTheme, (event, theme: unknown, background?: unknown, foreground?: unknown) => {
    if (theme !== 'dark' && theme !== 'light') return;
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed()) return;
    const validColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
    win.setBackgroundColor(validColor(background) ? background : theme === 'dark' ? '#181818' : '#ffffff');
    if (process.platform !== 'darwin' && typeof win.setTitleBarOverlay === 'function') {
      try {
        win.setTitleBarOverlay({
          color: '#00000000',
          symbolColor: validColor(foreground) ? foreground : theme === 'dark' ? '#a0a0aa' : '#52525c',
          height: 44,
        });
      } catch {
        /* ignore on platforms without overlay support */
      }
    }
  });
  handleIpc(CH.openExplorer, async (_event, cwd: unknown) => {
    const dir = requiredString(cwd, 'cwd');
    const failure = await shell.openPath(dir);
    if (failure) throw new Error(failure);
  });
  const openEditor = async (dir: string, editorCmd?: unknown) => {
    const editor = typeof editorCmd === 'string' && editorCmd.trim() ? editorCmd.trim() : 'code';
    if (!['code', 'cursor', 'windsurf', 'trae', 'zed'].includes(editor)) throw Error('Unknown editor');
    const bin = findOnPath(editor);
    if (!bin) throw new Error(`${editor} (PATH)`);
    const folder = path.resolve(dir);
    // Treat the path as one argument, including spaces and '&' in Windows paths.
    // Use the actual PATH entry: an editor can ship a native executable or a cmd shim.
    const shim = process.platform === 'win32' && /\.(cmd|bat)$/i.test(bin);
    const executable = shim ? process.env.ComSpec || 'cmd.exe' : bin;
    const args = shim ? ['/d', '/v:off', '/s', '/c', '""%SAFINA_EDITOR%" "%SAFINA_FOLDER%""'] : [folder];
    await new Promise<void>((resolve, reject) => {
      const child = spawn(executable, args, {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        windowsVerbatimArguments: shim,
        env: shim ? { ...process.env, SAFINA_EDITOR: bin, SAFINA_FOLDER: folder } : process.env,
      });
      child.once('error', reject);
      child.once('spawn', () => {
        child.unref();
        resolve();
      });
    });
  };
  handleIpc(CH.openEditor, async (_event, cwd: unknown, editorCmd?: unknown) => {
    const dir = requiredString(cwd, 'cwd');
    if (!(await fs.promises.stat(dir)).isDirectory()) throw new Error(dir);
    await openEditor(dir, editorCmd);
  });
  handleIpc(CH.openWorkspaceFile, async (_event, cwd: unknown, file: unknown) =>
    openEditor(await resolveWorkspaceFile(requiredString(cwd, 'cwd'), requiredString(file, 'file'))));
  handleIpc(CH.previewWorkspaceFile, (_event, cwd: unknown, file: unknown) =>
    previewWorkspaceFile(requiredString(cwd, 'cwd'), requiredString(file, 'file')));
  handleIpc(CH.openTerminal, async (_event, cwd: unknown) => {
    const dir = await fs.promises.realpath(requiredString(cwd, 'cwd'));
    if (!(await fs.promises.stat(dir)).isDirectory()) throw new Error('Invalid working directory');
    const [bin, args]: [string, string[]] = process.platform === 'win32'
      ? [path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoLogo', '-NoProfile', '-NoExit']]
      : process.platform === 'darwin' ? ['/usr/bin/open', ['-a', 'Terminal', dir]]
      : ['x-terminal-emulator', []];
    await new Promise<void>((resolve, reject) => {
      // No shell interpolation, even if the project name contains shell metacharacters.
      const terminal = spawn(bin, args, { cwd: dir, detached: true, stdio: 'ignore', windowsHide: false });
      terminal.once('error', reject);
      terminal.once('spawn', () => { terminal.unref(); resolve(); });
    });
  });

  handleIpc(CH.readPiConfig, async () => readPiConfigSnapshot());

  handleIpc(CH.updatePiConfig, async (_event, patch: unknown) => {
    const rec = isRecord(patch) ? patch : {};
    const clean: PiConfigPatch = {
      ...(typeof rec.defaultProvider === 'string' ? { defaultProvider: rec.defaultProvider } : {}),
      ...(typeof rec.defaultModel === 'string' ? { defaultModel: rec.defaultModel } : {}),
      ...(typeof rec.defaultThinkingLevel === 'string'
        ? { defaultThinkingLevel: rec.defaultThinkingLevel }
        : {}),
      ...(typeof rec.autoCompaction === 'boolean' ? { autoCompaction: rec.autoCompaction } : {}),
      ...(typeof rec.autoRetry === 'boolean' ? { autoRetry: rec.autoRetry } : {}),
      ...(rec.steeringMode === 'one-at-a-time' || rec.steeringMode === 'all'
        ? { steeringMode: rec.steeringMode }
        : {}),
      ...(rec.followUpMode === 'one-at-a-time' || rec.followUpMode === 'all'
        ? { followUpMode: rec.followUpMode }
        : {}),
    };
    const next = await updatePiConfigFile(clean);
    void sessionManager.clearWarmPool();
    return next;
  });

  handleIpc(CH.saveGlobalInstructions, async (_event, content: unknown) => {
    if (typeof content !== 'string') throw new Error('instructions must be a string');
    await writeGlobalInstructions(content);
    void sessionManager.clearWarmPool();
  });

  handleIpc(CH.openExternal, async (_event, url: unknown) => {
    const target = requiredString(url, 'url').trim();
    if (!/^https?:\/\//i.test(target)) {
      throw new Error('Only http(s) URLs can be opened externally');
    }
    await shell.openExternal(target);
  });

  handleIpc(CH.packagesCatalog, async (_event, query?: unknown) => {
    const parsed: PackageCatalogQuery = isRecord(query)
      ? {
          query: typeof query.query === 'string' ? query.query : undefined,
          type:
            query.type === 'extension' ||
            query.type === 'skill' ||
            query.type === 'theme' ||
            query.type === 'prompt' ||
            query.type === ''
              ? query.type
              : undefined,
          sort:
            query.sort === 'downloads' || query.sort === 'recent' || query.sort === 'name'
              ? query.sort
              : undefined,
          page: typeof query.page === 'number' ? query.page : undefined,
        }
      : {};
    return fetchPackageCatalog(parsed);
  });

  handleIpc(CH.packagesInstalled, async (_event, cwd?: unknown) => {
    return listInstalledPackages(typeof cwd === 'string' && cwd.trim() ? cwd.trim() : undefined);
  });

  handleIpc(CH.packagesInstall, async (_event, source: unknown, options?: unknown) => {
    const opts = isRecord(options)
      ? {
          local: options.local === true,
          cwd: typeof options.cwd === 'string' ? options.cwd : undefined,
        }
      : undefined;
    const res = await installPackage(requiredString(source, 'package source'), opts);
    if (res.ok) void sessionManager.clearWarmPool();
    return res;
  });

  handleIpc(CH.packagesRemove, async (_event, source: unknown, options?: unknown) => {
    const opts = isRecord(options)
      ? {
          local: options.local === true,
          cwd: typeof options.cwd === 'string' ? options.cwd : undefined,
        }
      : undefined;
    const res = await removePackage(requiredString(source, 'package source'), opts);
    if (res.ok) void sessionManager.clearWarmPool();
    return res;
  });

  handleIpc(CH.packagesUpdate, async () => {
    const res = await updatePackages();
    if (res.ok) void sessionManager.clearWarmPool();
    return res;
  });

  handleIpc(CH.listCommands, async (_event, sessionId?: unknown, cwd?: unknown) => {
    const id = typeof sessionId === 'string' && sessionId.trim() ? sessionId.trim() : undefined;
    const dir = typeof cwd === 'string' && cwd.trim() ? cwd.trim() : undefined;
    return sessionManager.listCommands(id, dir);
  });

  handleIpc(CH.runBash, async (_event, sessionId: unknown, command: unknown) => {
    return sessionManager.runBash(
      requiredString(sessionId, 'session id'),
      requiredString(command, 'command'),
    );
  });

  handleIpc(CH.workspaceFiles, async (_event, cwd: unknown) => {
    return listWorkspaceFiles(requiredString(cwd, 'cwd'));
  });

  handleIpc(CH.workspaceDiff, async (_event, cwd: unknown) => {
    return getWorkspaceDiff(requiredString(cwd, 'cwd'));
  });

  handleIpc(CH.sessionTree, async (_event, sessionId: unknown) => {
    return sessionManager.getSessionTree(requiredString(sessionId, 'session id'));
  });

  handleIpc(CH.forkSession, async (_event, sessionId: unknown, entryId: unknown) => {
    return sessionManager.forkSession(
      requiredString(sessionId, 'session id'),
      requiredString(entryId, 'entry id'),
    );
  });

  handleIpc(CH.editAndResend, async (_event, sessionId: unknown, input: unknown) => {
    const id = requiredString(sessionId, 'session id');
    if (!isRecord(input)) throw new Error('editAndResend input must be an object');
    const text = typeof input.text === 'string' ? input.text : '';
    const images = parseImages(input.images);
    if (!text.trim() && !images) throw new Error('edited prompt must contain text or images');
    const entryId = optionalString(input.entryId, 'entry id');
    const userIndex =
      typeof input.userIndex === 'number' && Number.isFinite(input.userIndex)
        ? Math.max(0, Math.floor(input.userIndex))
        : 0;
    return sessionManager.editAndResend(
      id,
      { entryId, userIndex, text, images },
      (fp) => shell.trashItem(fp),
    );
  });

  handleIpc(CH.cloneSession, async (_event, sessionId: unknown) => {
    return sessionManager.cloneSession(requiredString(sessionId, 'session id'));
  });

  handleIpc(CH.exportSession, async (event, sessionId: unknown, format: unknown) => {
    const id = requiredString(sessionId, 'session id');
    const fmt = format === 'html' ? 'html' : 'markdown';
    const owner = BrowserWindow.fromWebContents(event.sender);
    const defaultName = `pi-session-${id.slice(0, 8)}.${fmt === 'html' ? 'html' : 'md'}`;
    const saveOpts = {
      defaultPath: defaultName,
      filters:
        fmt === 'html'
          ? [{ name: 'HTML Document', extensions: ['html'] }]
          : [{ name: 'Markdown', extensions: ['md'] }],
    };
    const res = owner
      ? await dialog.showSaveDialog(owner, saveOpts)
      : await dialog.showSaveDialog(saveOpts);
    if (res.canceled || !res.filePath) return { cancelled: true };

    if (fmt === 'html') {
      const exported = await sessionManager.exportHtml(id, res.filePath);
      return { path: exported ?? res.filePath };
    }

    const items = await sessionManager.getTranscript(id);
    const lines: string[] = [];
    for (const item of items) {
      if (item.kind === 'message') {
        lines.push(`## ${item.role === 'user' ? 'User' : item.role === 'assistant' ? 'Assistant' : 'System'}\n`);
        if (item.thinking) {
          lines.push(`<details><summary>Thinking</summary>\n\n${item.thinking}\n\n</details>\n`);
        }
        lines.push(`${item.text}\n`);
      } else if (item.kind === 'tool') {
        lines.push(`### Tool: \`${item.call.name}\` (${item.call.status ?? 'ok'})\n`);
        if (item.call.output) {
          lines.push(`\`\`\`\n${item.call.output.slice(0, 4000)}\n\`\`\`\n`);
        }
      }
    }
    await fs.promises.writeFile(res.filePath, lines.join('\n'), 'utf8');
    return { path: res.filePath };
  });

  handleIpc(CH.extensionUiResponse, async (_event, sessionId: unknown, response: unknown) => {
    if (!isRecord(response) || typeof response.id !== 'string') {
      throw new Error('Invalid extension UI response');
    }
    const payload: ExtensionUiResponsePayload = {
      id: response.id,
      ...(typeof response.value === 'string' ? { value: response.value } : {}),
      ...(typeof response.confirmed === 'boolean' ? { confirmed: response.confirmed } : {}),
      ...(response.cancelled === true ? { cancelled: true } : {}),
    };
    await sessionManager.respondExtensionUi(requiredString(sessionId, 'session id'), payload);
  });
}

function appIconPath(): string | undefined {
  const candidates = [
    ...(process.platform === 'darwin' && !app.isPackaged
      ? [path.join(__dirname, '../../build/icon-mac.png')]
      : []),
    path.join(process.resourcesPath ?? '', 'icon.png'),
    path.join(__dirname, '../../build/icon.png'),
  ];
  for (const c of candidates) {
    try {
      if (c && fs.existsSync(c)) return c;
    } catch {
      /* ignore */
    }
  }
  return undefined;
}

function applyDevDockIcon(): void {
  // Packaged macOS builds take their icon from Safina.app. The dev launcher
  // brands its Electron bundle too; setting the icon here also covers a plain
  // `electron .` run from an unbranded installation.
  if (process.platform !== 'darwin' || app.isPackaged) return;
  const iconPath = appIconPath();
  if (!iconPath) return;
  try {
    app.dock?.setIcon(iconPath);
  } catch (error) {
    console.warn('Could not set the macOS Dock icon:', error);
  }
}

async function createWindow(): Promise<BrowserWindow> {
  const isMac = process.platform === 'darwin';
  const win = new BrowserWindow({
    icon: appIconPath(),
    title: 'Safina',
    width: 1320,
    height: 860,
    minWidth: 880,
    minHeight: 580,
    show: false,
    backgroundColor: '#181818',
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    ...(isMac
      ? {
          trafficLightPosition: { x: 16, y: 16 },
        }
      : {
          titleBarOverlay: {
            color: '#00000000',
            symbolColor: '#a0a0aa',
            height: 44,
          },
        }),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Never navigate the privileged desktop window to an agent-supplied page.
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  // Native window controls are hidden in fullscreen, so the renderer must stop
  // reserving their inset. Send the initial state through info() as well.
  const sendWindowState = () => {
    if (win.isDestroyed() || win.webContents.isDestroyed()) return;
    win.webContents.send(CH.windowState, { fullscreen: win.isFullScreen() });
  };
  win.on('enter-full-screen', sendWindowState);
  win.on('leave-full-screen', sendWindowState);

  const reveal = () => {
    if (win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  };

  win.on('close', (event) => {
    if (quitting || (!media?.busy() && !video?.busy() && !taskController?.running)) return;
    const zh = app.getLocale().startsWith('zh');
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      title: 'Safina',
      message: zh ? '仍有任务在运行，确定退出吗？' : 'Tasks are still running. Quit Safina?',
      detail: zh ? '退出会中断当前操作。已提交的模型请求可能仍会计费。' :
        'Quitting interrupts active work. Providers may charge for requests already sent.',
      buttons: zh ? ['继续运行', '退出 Safina'] : ['Keep running', 'Quit Safina'],
      defaultId: 0, cancelId: 0,
    });
    if (choice !== 1) event.preventDefault();
  });

  win.once('ready-to-show', reveal);

  if (isDev) {
    await win.loadURL(rendererUrl());
  } else {
    await win.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  if (!win.isDestroyed() && !win.isVisible()) {
    reveal();
  }
  return win;
}

if (process.platform === 'win32') {
  app.setAppUserModelId('dev.itsaxon.safina');
}

// One scheduler owns a profile. A second launch brings the current window forward.
const primary = app.requestSingleInstanceLock();
if (!primary) app.quit();
app.on('second-instance', () => {
  const win = BrowserWindow.getAllWindows()[0];
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
});

if (primary) app
  .whenReady()
  .then(async () => {
    applyDevDockIcon();
    await fs.promises.mkdir(defaultWorkspaceDir(), { recursive: true })
      .catch((error) => console.warn('Could not create the default workspace:', error));
    await registerTextCredentials(
      path.join(app.getPath('userData'), 'text-models'),
      () => sessionManager.clearWarmPool(true),
      {
        resolvePiBinary: () => resolvePiBinary(),
        onSyncTokenPlan: () => sessionManager.syncTokenPlanModels(true),
      },
    );
    if (!qwenTokenPlanExtensionPath() && hasConfiguredQwenTokenPlanKey()) {
      void sessionManager.syncTokenPlanModels(true).catch(() => undefined);
    }
    registerIpc();
    media = registerMedia();
    video = registerVideo();
    taskController = registerTasks(sessionManager);
    await createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        void createWindow().catch((error) => console.error('Could not recreate window:', error));
      }
    });
  })
  .catch((error) => {
    console.error('Could not start Safina:', error);
    app.quit();
  });

app.on('before-quit', (event) => {
  if (quitting || !primary) return;
  event.preventDefault();
  quitting = true;
  void Promise.all([taskController?.close(), media?.flush(), video?.close()])
    .catch(() => console.error('Failed to flush outstanding work'))
    .then(() => sessionManager.closeAll())
    .finally(() => app.quit());
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
