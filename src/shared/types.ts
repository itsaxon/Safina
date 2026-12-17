/**
 * Safina — shared contract between main, preload and renderer.
 *
 * OWNERSHIP: this file is owned by the integrator. Workers must not change the
 * shape of what is already here; if something is missing, ask for it.
 */

/* ------------------------------------------------------------------ *
 * pi RPC records (subset we rely on; see pi's docs/json.md)
 * ------------------------------------------------------------------ */

export type PiRecord = Record<string, unknown> & { type?: string; id?: string };

export type PiEvent = {
  type: string;
  [key: string]: unknown;
};

/** Where the pi runtime used for this instance came from. */
export type PiRuntimeSource = 'pi-bin' | 'local' | 'bundled';

/* ------------------------------------------------------------------ *
 * Sessions
 * ------------------------------------------------------------------ */

export type SessionStatus = 'idle' | 'running' | 'error' | 'closed';

export type ThemeAppearance = 'dark' | 'light';

export type WindowState = {
  /** True while the native window is in fullscreen; macOS hides its window controls. */
  fullscreen: boolean;
};

export type GeneratedContentKind = 'page' | 'slides' | 'doc' | 'diagram';

export type GeneratedContentItem = {
  /** Stable deterministic id (`${sessionId}:${key}`). */
  id: string;
  sessionId: string;
  cwd: string;
  kind: GeneratedContentKind;
  title: string;
  createdAt: number;
  /** Inline HTML / Markdown / SVG payload when available. */
  content?: string;
  /** Optional generated file path on disk (from write tool). */
  filePath?: string;
  language?: string;
  /** Slide count when kind === 'slides'. */
  slideCount?: number;
};

export type SessionMeta = {
  /** Stable id for this session inside the app. */
  id: string;
  /** Working directory pi runs in. */
  cwd: string;
  /** Display name shown in the sidebar. */
  name: string;
  /** Wall-clock creation time (ms). */
  createdAt: number;
  /** Last activity timestamp (ms). */
  lastActiveAt?: number;
  /** Path to the persisted pi .jsonl session file on disk, if any. */
  sessionFile?: string;
  /** True when backed by a live pi --mode rpc child process; false when dormant on disk. */
  live?: boolean;
  /** Git branch detected in cwd, if any. */
  gitBranch?: string;
  /** Current model id as reported by pi (`provider/model`). */
  model?: string;
  /** Current thinking level as reported by pi. */
  thinking?: string;
  /** Process state. */
  status: SessionStatus;
  /** True while an AI-generated title is being computed for this session. */
  titleGenerating?: boolean;
  /** Lightweight summaries of generated pages/slides/docs discovered in this session. */
  artifacts?: GeneratedContentItem[];
  /** Last error message, if the process died. */
  error?: string;
};

export type SessionQueue = {
  steering: string[];
  followUp: string[];
};

export type SessionStats = {
  userMessages: number;
  assistantMessages: number;
  toolCalls: number;
  toolResults: number;
  totalMessages: number;
  tokens: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    total: number;
  };
  cost: number;
  /** Average generation speed reconstructed from persisted turn timings. */
  avgTokPerSec?: number;
  contextUsage?: {
    tokens: number | null;
    contextWindow: number;
    percent: number | null;
  };
};

/** Aggregated pi token usage per local calendar day. */
export type TokenActivity = {
  days: { date: string; tokens: number }[];
  partial?: boolean;
};

export type CreateSessionInput = {
  cwd: string;
  name?: string;
  model?: string;
  thinking?: string;
};

/* ------------------------------------------------------------------ *
 * Transcript
 * ------------------------------------------------------------------ */

export type TranscriptRole = 'user' | 'assistant' | 'system';

export type ImageAttachment = {
  /** Base64-encoded image bytes (without data: URI prefix). */
  data: string;
  /** Image MIME type, e.g. image/png, image/jpeg, image/webp. */
  mimeType: string;
};

export type TurnStats = {
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cachePercent?: number;
  durationMs?: number;
  tokPerSec?: number;
  cost?: number;
};

export type ToolCall = {
  /** pi tool call id. */
  id: string;
  name: string;
  /** Raw JSON input as pi received it. */
  input?: unknown;
  /** Plain-text output, accumulated from tool execution updates. */
  output?: string;
  /** Terminal state. */
  status?: 'pending' | 'running' | 'ok' | 'error';
  error?: string;
};

export type TranscriptItem =
  | {
      kind: 'message';
      /** Monotonic within a session. */
      seq: number;
      role: TranscriptRole;
      text: string;
      /** Attached images on user messages. */
      images?: ImageAttachment[];
      /** Assistant reasoning / thinking text (streamed via thinking_delta). */
      thinking?: string;
      /** True while thinking text is still streaming. */
      thinkingStreaming?: boolean;
      /** Thinking duration in milliseconds. */
      thinkingMs?: number;
      /** Recorded model, usage and timing for this assistant message. */
      turnStats?: TurnStats;
      /** Persisted pi session entry id (used for turn-level fork). */
      entryId?: string;
      /** Wall-clock message time (Unix milliseconds). */
      timestamp?: number;
      /** True while this message is still streaming. */
      streaming?: boolean;
    }
  | {
      kind: 'tool';
      seq: number;
      call: ToolCall;
    }
  | {
      kind: 'notice';
      seq: number;
      level: 'info' | 'warn' | 'error';
      text: string;
      /** Optional semantic code for specialized notice controls (e.g. aborted turn retry/edit). */
      code?: 'aborted';
    };

/* ------------------------------------------------------------------ *
 * Renderer → main (invoke channels)
 * ------------------------------------------------------------------ */

export type PiModelInfo = {
  provider: string;
  id: string;
  name: string;
  /** Context window in tokens, when advertised by the catalog. */
  contextWindow?: number;
  /** Reasoning levels the model advertises, if any. */
  thinkingLevels?: string[];
  /** A boolean provider switch, represented by off/medium in pi. */
  thinkingToggle?: boolean;
};

export type PiDefaults = {
  provider?: string;
  model?: string;
  thinking?: string;
  models: PiModelInfo[];
};

export type PiConfigSnapshot = {
  defaultProvider?: string;
  defaultModel?: string;
  defaultThinkingLevel?: string;
  autoCompaction: boolean;
  autoRetry: boolean;
  steeringMode: 'one-at-a-time' | 'all';
  followUpMode: 'one-at-a-time' | 'all';
  globalInstructions: string;
  agentDir: string;
  sessionsDir: string;
  agentsMdPath: string;
};

export type PiConfigPatch = {
  defaultProvider?: string;
  defaultModel?: string;
  defaultThinkingLevel?: string;
  autoCompaction?: boolean;
  autoRetry?: boolean;
  steeringMode?: 'one-at-a-time' | 'all';
  followUpMode?: 'one-at-a-time' | 'all';
};

/* ------------------------------------------------------------------ *
 * Packages (https://pi.dev/packages)
 * ------------------------------------------------------------------ */

export type PackageResourceType = 'extension' | 'skill' | 'theme' | 'prompt' | 'package';

export type PiCatalogPackage = {
  name: string;
  description: string;
  author: string;
  downloads: number;
  downloadsLabel: string;
  updatedLabel: string;
  types: PackageResourceType[];
  npmUrl: string;
  repoUrl?: string;
  catalogUrl: string;
  installSpec: string;
};

export type PackageCatalogQuery = {
  query?: string;
  type?: '' | 'extension' | 'skill' | 'theme' | 'prompt';
  sort?: 'downloads' | 'recent' | 'name';
  page?: number;
};

export type PackageCatalogResult = {
  items: PiCatalogPackage[];
  page: number;
  totalPages: number;
  source: 'pi.dev' | 'npm';
};

export type InstalledPackage = {
  source: string;
  name: string;
  scope: 'user' | 'project';
  resolvedPath?: string;
};

export type PackageActionResult = {
  ok: boolean;
  output: string;
  error?: string;
};

/* ------------------------------------------------------------------ *
 * Phase C: Slash Commands, @Files, Diff Drawer, Branch Tree, Ext UI
 * ------------------------------------------------------------------ */

export type PiCommandInfo = {
  name: string;
  description?: string;
  source: 'extension' | 'prompt' | 'skill' | 'studio';
  scope?: string;
  path?: string;
};

export type WorkspaceFileEntry = {
  path: string;
  name: string;
  dir: string;
};

export type DiffFileEntry = {
  path: string;
  status: 'M' | 'A' | 'D' | 'R' | '?';
  additions: number;
  deletions: number;
  diff: string;
};

export type WorkspaceDiffResult = {
  isGitRepo: boolean;
  branch?: string;
  files: DiffFileEntry[];
  totalAdditions: number;
  totalDeletions: number;
};

export type ForkableMessage = {
  entryId: string;
  text: string;
};

export type SessionTreeNode = {
  id: string;
  parentId: string | null;
  type: string;
  role?: string;
  preview: string;
  timestamp?: string;
  isActiveBranch: boolean;
  isLeaf: boolean;
  children: SessionTreeNode[];
};

export type SessionTreeResult = {
  roots: SessionTreeNode[];
  leafId: string | null;
  totalNodes: number;
  forkMessages: ForkableMessage[];
};

export type ExtensionUiRequest = {
  sessionId: string;
  id: string;
  method:
    | 'select'
    | 'confirm'
    | 'input'
    | 'editor'
    | 'notify'
    | 'setStatus'
    | 'setWidget'
    | 'setTitle'
    | 'set_editor_text';
  title?: string;
  message?: string;
  options?: string[];
  placeholder?: string;
  prefill?: string;
  notifyType?: 'info' | 'warning' | 'error';
  statusKey?: string;
  statusText?: string;
  widgetKey?: string;
  widgetLines?: string[];
  widgetPlacement?: 'aboveEditor' | 'belowEditor';
  text?: string;
  timeout?: number;
};

export type ExtensionUiResponsePayload = {
  id: string;
  value?: string;
  confirmed?: boolean;
  cancelled?: boolean;
};

export type MediaProvider = 'ark' | 'openai' | 'bailian' | 'bailian-token-plan';
export type TextProvider = string;
export type KeyState<P extends string> = {
  encryptedStorage: boolean;
  providers: Record<P, 'stored' | 'environment' | 'none' | 'unavailable'>;
};
export type MediaKeyState = KeyState<MediaProvider>;
export type TextKeyState = KeyState<TextProvider>;
export type CustomProviderApi =
  | 'openai-completions'
  | 'openai-responses'
  | 'anthropic-messages'
  | 'google-generative-ai';
export type CustomProviderModel = {
  id: string;
  name?: string;
  reasoning?: boolean;
  input?: Array<'text' | 'image'>;
  contextWindow?: number;
  maxTokens?: number;
};
export type CustomProviderInput = {
  id: string;
  name: string;
  baseUrl: string;
  api: CustomProviderApi;
  models: CustomProviderModel[];
};
export type TextProviderEntry = {
  id: string;
  name: string;
  kind: 'builtin' | 'custom';
  envVars: string[];
  oauth: boolean;
  modelCount: number;
  keyState: 'stored' | 'environment' | 'none' | 'unavailable';
  custom?: CustomProviderInput;
};
export type TextProviderCatalog = {
  providers: TextProviderEntry[];
  encryptedStorage: boolean;
  error?: string;
};
export type MediaSettingsPatch =
  | { defaultProvider: string; defaultModel: string }
  | { openaiBalanceUsd: number | null };
export type MediaSettings = {
  defaultProvider?: string;
  defaultModel?: string;
  providers: Array<{ id: string; label: string; models: Array<{ id: string; label: string }> }>;
  spend: { cny: number; limitCny: number; openaiBalanceUsd: number | null; openaiUsedUsd: number };
};

export type PiApi = {
  video: import('./video').VideoApi;
  textKeys(provider?: TextProvider, key?: string | null): Promise<TextKeyState>;
  textProviders(): Promise<TextProviderCatalog>;
  syncTokenPlanModels(): Promise<boolean>;
  saveTextProvider(provider: CustomProviderInput, key?: string | null): Promise<TextProviderCatalog>;
  deleteTextProvider(id: string): Promise<TextProviderCatalog>;
  mediaSettings(patch?: MediaSettingsPatch): Promise<MediaSettings>;
  mediaKeys(provider?: MediaProvider, key?: string | null): Promise<MediaKeyState>;
  tasks: import('./tasks').TasksApi;
  previewWorkspaceFile(cwd: string, path: string): Promise<{kind: 'text' | 'image' | 'unsupported'; content: string}>;
  openWorkspaceFile(cwd: string, path: string): Promise<void>;
  openTerminal(cwd: string): Promise<void>;
  importMedia(kind: 'gallery' | 'images'): Promise<{ imported: number; skipped: number } | null>;
  openMediaFolder(): Promise<void>;
  /** App/runtime info for the titlebar. */
  info(): Promise<{
    version: string;
    piVersion?: string;
    piPath?: string;
    piSource?: PiRuntimeSource;
    platform: string;
    homeDir?: string;
    defaultWorkspaceDir?: string;
    fullscreen?: boolean;
  }>;

  /** Native window presentation changes that affect chrome insets. */
  onWindowState(listener: (state: WindowState) => void): () => void;

  /** Pick a folder with the native dialog. */
  pickFolder(): Promise<string | null>;

  /** Read an image from the OS clipboard (supports screenshots and Windows Explorer copied image files). */
  readClipboardImage(): Promise<(ImageAttachment & { name?: string }) | null>;

  /** Write PNG bytes to the OS clipboard (used when a frame cannot write it directly). */
  writeClipboardImage(buffer: ArrayBuffer): Promise<boolean>;

  /** Create a session (spawns `pi --mode rpc`). */
  createSession(input: CreateSessionInput): Promise<SessionMeta>;

  /** All live sessions. */
  listSessions(): Promise<SessionMeta[]>;

  /** Local pi token usage, aggregated by day for the home heatmap. */
  tokenActivity(): Promise<TokenActivity>;

  /** Close a live session process without deleting its disk file. */
  closeSession(id: string): Promise<void>;

  /** Delete a session (stops process if live and moves .jsonl file to Trash). */
  deleteSession(id: string): Promise<void>;

  /** Rename a session (persists to pi session file). */
  renameSession(id: string, name: string): Promise<SessionMeta>;

  /** Rescan local pi disk sessions and return the merged list. */
  refreshSessions(): Promise<SessionMeta[]>;

  /** Pre-warm an idle pi RPC process for a workspace so the next new session starts instantly. */
  warmWorkspace(cwd: string): Promise<void>;

  /** Send a prompt into a session. */
  prompt(id: string, text: string, images?: ImageAttachment[]): Promise<void>;

  /** Steer a running turn. */
  steer(id: string, text: string, images?: ImageAttachment[]): Promise<void>;

  /** Queue a follow-up. */
  followUp(id: string, text: string, images?: ImageAttachment[]): Promise<void>;

  /** Clear queued steering and follow-up messages and return them. */
  clearQueue(id: string): Promise<SessionQueue>;

  /** Abort the current turn. */
  abort(id: string): Promise<void>;

  /** Transcript snapshot for re-rendering after a remount. */
  getTranscript(id: string): Promise<TranscriptItem[]>;

  /** Models available to pi on this machine. */
  listModels(id: string): Promise<PiModelInfo[]>;

  /** Global pi defaults and available models (usable before any session exists, e.g. on Home). */
  listGlobalModels(): Promise<PiDefaults>;

  /** Switch model for a session. */
  setModel(id: string, model: string): Promise<void>;

  /** Thinking level. */
  setThinking(id: string, level: string): Promise<void>;

  /** Compact the session. */
  compact(id: string): Promise<void>;

  /** Token usage, cost, and context-window stats for a session. */
  getStats(id: string): Promise<SessionStats | null>;

  /** Sync native Windows titlebar overlay color with dark/light theme. */
  setTitlebarTheme(theme: ThemeAppearance, background?: string, foreground?: string): Promise<void>;

  /** Reveal a folder in the OS file manager. */
  openInExplorer(cwd: string): Promise<void>;

  /** Open a folder in the user's code editor (VS Code, Cursor, Windsurf, or custom CLI). */
  openInEditor(cwd: string, editorCmd?: string): Promise<void>;

  /** Read local ~/.pi/agent/settings.json & AGENTS.md configuration. */
  readPiConfig(): Promise<PiConfigSnapshot>;

  /** Persist partial updates to ~/.pi/agent/settings.json. */
  updatePiConfig(patch: PiConfigPatch): Promise<PiConfigSnapshot>;

  /** Save global instructions to ~/.pi/agent/AGENTS.md. */
  saveGlobalInstructions(content: string): Promise<void>;

  /** Open an external https URL in the default browser. */
  openExternal(url: string): Promise<void>;

  /** Fetch packages from https://pi.dev/packages (with npm fallback). */
  fetchPackageCatalog(query?: PackageCatalogQuery): Promise<PackageCatalogResult>;

  /** List locally installed pi packages (user + project). */
  listInstalledPackages(cwd?: string): Promise<InstalledPackage[]>;

  /** Install a pi package (`npm:...`, `git:...`, or local path). */
  installPackage(source: string, options?: { local?: boolean; cwd?: string }): Promise<PackageActionResult>;

  /** Remove an installed pi package. */
  removePackage(source: string, options?: { local?: boolean; cwd?: string }): Promise<PackageActionResult>;

  /** Update all installed pi packages (`pi update --extensions`). */
  updatePackages(): Promise<PackageActionResult>;

  /** Discoverable slash commands / skills / prompts for a session or workspace. */
  listCommands(sessionId?: string, cwd?: string): Promise<PiCommandInfo[]>;

  /** Run a direct shell command via pi RPC `bash`. */
  runBash(sessionId: string, command: string): Promise<{ output: string; exitCode: number; cancelled?: boolean }>;

  /** List workspace files for the workbench file search. */
  listWorkspaceFiles(cwd: string): Promise<WorkspaceFileEntry[]>;

  /** Inspect git status & unified diff for a workspace. */
  getWorkspaceDiff(cwd: string): Promise<WorkspaceDiffResult>;

  /** Get the session branch tree and forkable user messages. */
  getSessionTree(sessionId: string): Promise<SessionTreeResult>;

  /** Fork a session from a specific user message entry id. */
  forkSession(sessionId: string, entryId: string): Promise<{ text: string; cancelled: boolean; meta?: SessionMeta }>;

  /** Rewind to before a user turn and immediately resend the edited prompt (clean context). */
  editAndResend(
    sessionId: string,
    input: { entryId?: string; userIndex: number; text: string; images?: ImageAttachment[] },
  ): Promise<{ meta: SessionMeta }>;

  /** Clone the active branch of a session into a new session. */
  cloneSession(sessionId: string): Promise<{ cancelled: boolean; meta?: SessionMeta }>;

  /** Export a session to HTML (via pi export_html) or Markdown via Save Dialog. */
  exportSession(sessionId: string, format: 'html' | 'markdown'): Promise<{ path?: string; cancelled?: boolean }>;

  /** Reply to a pi extension_ui_request dialog (select / confirm / input / editor). */
  respondExtensionUi(sessionId: string, response: ExtensionUiResponsePayload): Promise<void>;

  /** Subscribe to session events. Returns an unsubscribe function. */
  onEvent(listener: (e: SessionEvent) => void): () => void;
};

export type SessionEvent =
  | { sessionId: string; kind: 'meta'; meta: SessionMeta }
  | { sessionId: string; kind: 'transcript'; item: TranscriptItem }
  | { sessionId: string; kind: 'transcript_reset'; items: TranscriptItem[] }
  | { sessionId: string; kind: 'delta'; seq: number; text: string }
  | { sessionId: string; kind: 'thinking_delta'; seq: number; text: string }
  | { sessionId: string; kind: 'speed'; tokPerSec: number; avgTokPerSec?: number }
  | { sessionId: string; kind: 'stats'; stats: SessionStats }
  | { sessionId: string; kind: 'queue'; queue: SessionQueue }
  | { sessionId: string; kind: 'suggestion'; text: string | null }
  | { sessionId: string; kind: 'extension_ui'; request: ExtensionUiRequest }
  | { sessionId: string; kind: 'raw'; event: PiEvent }
  | { sessionId: string; kind: 'error'; message: string };

/* ------------------------------------------------------------------ *
 * Channel names — main and preload must agree on these exactly.
 * ------------------------------------------------------------------ */

export const CH = {
  info: 'pi:info',
  pickFolder: 'pi:pick-folder',
  readClipboardImage: 'pi:clipboard:read-image',
  writeClipboardImage: 'pi:clipboard:write-image',
  createSession: 'pi:session:create',
  warmWorkspace: 'pi:session:warm',
  listSessions: 'pi:session:list',
  tokenActivity: 'pi:token-activity',
  refreshSessions: 'pi:session:refresh',
  closeSession: 'pi:session:close',
  deleteSession: 'pi:session:delete',
  renameSession: 'pi:session:rename',
  prompt: 'pi:session:prompt',
  steer: 'pi:session:steer',
  followUp: 'pi:session:follow-up',
  clearQueue: 'pi:session:clear-queue',
  abort: 'pi:session:abort',
  transcript: 'pi:session:transcript',
  stats: 'pi:session:stats',
  listModels: 'pi:models:list',
  globalModels: 'pi:models:global',
  setModel: 'pi:model:set',
  setThinking: 'pi:thinking:set',
  compact: 'pi:session:compact',
  titlebarTheme: 'pi:window:titlebar-theme',
  openExplorer: 'pi:shell:open-explorer',
  openEditor: 'pi:shell:open-editor',
  openWorkspaceFile: 'pi:workspace:open-file',
  previewWorkspaceFile: 'pi:workspace:preview',
  openTerminal: 'pi:workspace:terminal',
  textKeys: 'pi:text:keys',
  textProviders: 'pi:text:providers',
  syncTokenPlanModels: 'pi:text:sync-token-plan',
  textProviderSave: 'pi:text:provider-save',
  textProviderDelete: 'pi:text:provider-delete',
  mediaSettings: 'pi:media:settings',
  mediaKeys: 'pi:media:keys',
  importMedia: 'pi:media:import',
  openMediaFolder: 'pi:media:folder',
  readPiConfig: 'pi:config:read',
  updatePiConfig: 'pi:config:update',
  saveGlobalInstructions: 'pi:config:save-instructions',
  openExternal: 'pi:shell:open-external',
  packagesCatalog: 'pi:packages:catalog',
  packagesInstalled: 'pi:packages:installed',
  packagesInstall: 'pi:packages:install',
  packagesRemove: 'pi:packages:remove',
  packagesUpdate: 'pi:packages:update',
  listCommands: 'pi:session:commands',
  runBash: 'pi:session:bash',
  workspaceFiles: 'pi:workspace:files',
  workspaceDiff: 'pi:workspace:diff',
  sessionTree: 'pi:session:tree',
  forkSession: 'pi:session:fork',
  editAndResend: 'pi:session:edit-resend',
  cloneSession: 'pi:session:clone',
  exportSession: 'pi:session:export',
  extensionUiResponse: 'pi:session:extension-ui-response',
  event: 'pi:event',
  windowState: 'pi:window:state',
} as const;

declare global {
  interface Window {
    pi: PiApi;
  }
}
