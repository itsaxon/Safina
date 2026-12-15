import { contextBridge, ipcRenderer } from 'electron';
import type {
  CreateSessionInput,
  ExtensionUiResponsePayload,
  ImageAttachment,
  PackageCatalogQuery,
  PiApi,
  PiConfigPatch,
  SessionEvent,
  ThemeAppearance,
  WindowState,
} from '../shared/types';
import { CH } from '../shared/types';

import { video } from './video';
import { createTasksApi } from './tasks';

const api: PiApi = {
  video,
  tasks: createTasksApi(),
  previewWorkspaceFile: (cwd, file) => ipcRenderer.invoke(CH.previewWorkspaceFile, cwd, file),
  openWorkspaceFile: (cwd, file) => ipcRenderer.invoke(CH.openWorkspaceFile, cwd, file),
  openTerminal: (cwd) => ipcRenderer.invoke(CH.openTerminal, cwd),
  textKeys: (provider, key) => ipcRenderer.invoke(CH.textKeys, provider, key),
  textProviders: () => ipcRenderer.invoke(CH.textProviders),
  syncTokenPlanModels: () => ipcRenderer.invoke(CH.syncTokenPlanModels),
  saveTextProvider: (provider, key) => ipcRenderer.invoke(CH.textProviderSave, provider, key),
  deleteTextProvider: (id) => ipcRenderer.invoke(CH.textProviderDelete, id),
  mediaSettings: (patch) => ipcRenderer.invoke(CH.mediaSettings, patch),
  mediaKeys: (provider, key) => ipcRenderer.invoke(CH.mediaKeys, provider, key),
  importMedia: (kind) => ipcRenderer.invoke(CH.importMedia, kind),
  openMediaFolder: () => ipcRenderer.invoke(CH.openMediaFolder),
  info: () => ipcRenderer.invoke(CH.info),
  onWindowState: (listener: (state: WindowState) => void) => {
    const handler = (_event: unknown, payload: WindowState): void => listener(payload);
    ipcRenderer.on(CH.windowState, handler);
    return () => {
      ipcRenderer.removeListener(CH.windowState, handler);
    };
  },
  pickFolder: () => ipcRenderer.invoke(CH.pickFolder),
  readClipboardImage: () => ipcRenderer.invoke(CH.readClipboardImage),
  writeClipboardImage: (buffer: ArrayBuffer) => ipcRenderer.invoke(CH.writeClipboardImage, buffer),
  createSession: (input: CreateSessionInput) => ipcRenderer.invoke(CH.createSession, input),
  warmWorkspace: (cwd: string) => ipcRenderer.invoke(CH.warmWorkspace, cwd),
  listSessions: () => ipcRenderer.invoke(CH.listSessions),
  tokenActivity: () => ipcRenderer.invoke(CH.tokenActivity),
  refreshSessions: () => ipcRenderer.invoke(CH.refreshSessions),
  closeSession: (id: string) => ipcRenderer.invoke(CH.closeSession, id),
  deleteSession: (id: string) => ipcRenderer.invoke(CH.deleteSession, id),
  renameSession: (id: string, name: string) => ipcRenderer.invoke(CH.renameSession, id, name),
  prompt: (id: string, text: string, images?: ImageAttachment[]) =>
    ipcRenderer.invoke(CH.prompt, id, text, images),
  steer: (id: string, text: string, images?: ImageAttachment[]) =>
    ipcRenderer.invoke(CH.steer, id, text, images),
  followUp: (id: string, text: string, images?: ImageAttachment[]) =>
    ipcRenderer.invoke(CH.followUp, id, text, images),
  clearQueue: (id: string) => ipcRenderer.invoke(CH.clearQueue, id),
  abort: (id: string) => ipcRenderer.invoke(CH.abort, id),
  getTranscript: (id: string) => ipcRenderer.invoke(CH.transcript, id),
  getStats: (id: string) => ipcRenderer.invoke(CH.stats, id),
  listModels: (id: string) => ipcRenderer.invoke(CH.listModels, id),
  listGlobalModels: () => ipcRenderer.invoke(CH.globalModels),
  setModel: (id: string, model: string) => ipcRenderer.invoke(CH.setModel, id, model),
  setThinking: (id: string, level: string) => ipcRenderer.invoke(CH.setThinking, id, level),
  compact: (id: string) => ipcRenderer.invoke(CH.compact, id),
  setTitlebarTheme: (theme: ThemeAppearance, background?: string, foreground?: string) =>
    ipcRenderer.invoke(CH.titlebarTheme, theme, background, foreground),
  openInExplorer: (cwd: string) => ipcRenderer.invoke(CH.openExplorer, cwd),
  openInEditor: (cwd: string, editorCmd?: string) => ipcRenderer.invoke(CH.openEditor, cwd, editorCmd),
  readPiConfig: () => ipcRenderer.invoke(CH.readPiConfig),
  updatePiConfig: (patch: PiConfigPatch) => ipcRenderer.invoke(CH.updatePiConfig, patch),
  saveGlobalInstructions: (content: string) => ipcRenderer.invoke(CH.saveGlobalInstructions, content),
  openExternal: (url: string) => ipcRenderer.invoke(CH.openExternal, url),
  fetchPackageCatalog: (query?: PackageCatalogQuery) => ipcRenderer.invoke(CH.packagesCatalog, query),
  listInstalledPackages: (cwd?: string) => ipcRenderer.invoke(CH.packagesInstalled, cwd),
  installPackage: (source: string, options?: { local?: boolean; cwd?: string }) =>
    ipcRenderer.invoke(CH.packagesInstall, source, options),
  removePackage: (source: string, options?: { local?: boolean; cwd?: string }) =>
    ipcRenderer.invoke(CH.packagesRemove, source, options),
  updatePackages: () => ipcRenderer.invoke(CH.packagesUpdate),
  listCommands: (sessionId?: string, cwd?: string) => ipcRenderer.invoke(CH.listCommands, sessionId, cwd),
  runBash: (sessionId: string, command: string) => ipcRenderer.invoke(CH.runBash, sessionId, command),
  listWorkspaceFiles: (cwd: string) => ipcRenderer.invoke(CH.workspaceFiles, cwd),
  getWorkspaceDiff: (cwd: string) => ipcRenderer.invoke(CH.workspaceDiff, cwd),
  getSessionTree: (sessionId: string) => ipcRenderer.invoke(CH.sessionTree, sessionId),
  forkSession: (sessionId: string, entryId: string) => ipcRenderer.invoke(CH.forkSession, sessionId, entryId),
  editAndResend: (
    sessionId: string,
    input: { entryId?: string; userIndex: number; text: string; images?: ImageAttachment[] },
  ) => ipcRenderer.invoke(CH.editAndResend, sessionId, input),
  cloneSession: (sessionId: string) => ipcRenderer.invoke(CH.cloneSession, sessionId),
  exportSession: (sessionId: string, format: 'html' | 'markdown') =>
    ipcRenderer.invoke(CH.exportSession, sessionId, format),
  respondExtensionUi: (sessionId: string, response: ExtensionUiResponsePayload) =>
    ipcRenderer.invoke(CH.extensionUiResponse, sessionId, response),
  onEvent: (listener: (e: SessionEvent) => void) => {
    const handler = (_event: unknown, payload: SessionEvent): void => listener(payload);
    ipcRenderer.on(CH.event, handler);
    return () => {
      ipcRenderer.removeListener(CH.event, handler);
    };
  },
};

contextBridge.exposeInMainWorld('pi', api);
