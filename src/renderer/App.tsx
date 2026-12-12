import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { Bot, X } from 'lucide-react';
import type { BotConfig } from '@shared/bot';
import { BotPanel } from './components/BotPanel';
import { useBotInbox } from './components/BotInbox';
import { BotHome } from './components/BotHome';
import { botMention, scheduleDraft, visibleRequest, type BotTaskLink } from './bot-jobs';
import type {
  ExtensionUiRequest,
  ExtensionUiResponsePayload,
  GeneratedContentItem,
  ImageAttachment,
  PiCommandInfo,
  PiModelInfo,
  SessionEvent,
  SessionMeta,
  SessionQueue,
  SessionStats,
  SessionTreeResult,
  TranscriptItem,
  WorkspaceDiffResult,
  WorkspaceFileEntry,
} from '@shared/types';
import { useChatDrafts } from './drafts';
import { HOME, navigate } from './navigation';
import { getPi } from './api';
import { extractGeneratedFromTranscript } from './artifacts';
import BranchTreeModal from './components/BranchTreeModal';
import Composer from './components/Composer';
import type { ComposerHandle } from './components/Composer';
import { TaskBoard } from './components/TaskBoard';
import { MediaStudio } from './components/MediaStudio';
import ExtensionUiModal from './components/ExtensionUiModal';
import HomeView from './components/HomeView';
import type { PreviewSnippetPayload } from './components/Markdown';
import PackagesModal from './components/PackagesModal';
import RightSidebar from './components/RightSidebar';
import SettingsModal from './components/SettingsModal';
import Sidebar from './components/Sidebar';
import type { WorkspaceEntry } from './components/Sidebar';
import Titlebar from './components/Titlebar';
import Transcript from './components/Transcript';
import type { EditResendPayload } from './components/Transcript';
import UsageBar from './components/UsageBar';
import { loadLocale, MESSAGES, saveLocale } from './i18n';
import type { Locale } from './i18n';
import {
  finalizeStreaming,
  mergeTranscript,
  normalizeItem,
  normalizeMeta,
  upsertItem,
} from './state';
import { useTheme } from './theme';
import { DEFAULT_APP_PREFS, DEFAULT_SIDEBAR_CONFIG } from './ui-types';
import type {
  AppPrefs,
  BannerMessage,
  DraftImage,
  ModelMenuState,
  PendingMessage,
  PinnedEntry,
  RecentsFilter,
  RuntimeInfo,
  SessionTelemetry,
  SidebarConfig,
  SidebarNavItemId,
  StudioPage,
  SidebarSectionId,
} from './ui-types';
import { basename, errorText, isRecord, modelRef, normalizeCwdKey } from './utils';

const THINKING_FALLBACK = ['off', 'minimal', 'low', 'medium', 'high', 'max'];
const EMPTY_ITEMS: TranscriptItem[] = [];
const EMPTY_PENDING: PendingMessage[] = [];
const EMPTY_QUEUE: SessionQueue = { steering: [], followUp: [] };
const WORKSPACES_KEY = 'pi-studio:workspaces';
const HIDDEN_SCOPES_KEY = 'pi-studio:hidden-workspaces';
const RAIL_WIDTH_KEY = 'pi-studio:rail-width';
const PREFS_KEY = 'pi-studio:prefs-v2';
const SIDEBAR_CONFIG_KEY = 'pi-studio:sidebar-config-v2';
const PINNED_KEY = 'pi-studio:pinned-v1';
const MIN_RAIL = 212;
const MAX_CACHED_INACTIVE_TRANSCRIPTS = 10;

const VALID_SECTIONS: SidebarSectionId[] = ['nav', 'pinned', 'projects', 'sessions'];
const VALID_NAV_ITEMS = DEFAULT_SIDEBAR_CONFIG.navOrder;

function loadSidebarConfig(): SidebarConfig {
  try {
    const raw = window.localStorage.getItem(SIDEBAR_CONFIG_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isRecord(parsed)) {
        const rawSecOrder = Array.isArray(parsed.sectionOrder)
          ? parsed.sectionOrder.filter((s): s is SidebarSectionId =>
              VALID_SECTIONS.includes(s as SidebarSectionId),
            )
          : [];
        const sectionOrder: SidebarSectionId[] = [
          ...new Set([...rawSecOrder, ...DEFAULT_SIDEBAR_CONFIG.sectionOrder]),
        ];

        const rawNavOrder = Array.isArray(parsed.navOrder)
          ? parsed.navOrder.filter((s): s is SidebarNavItemId =>
              VALID_NAV_ITEMS.includes(s as SidebarNavItemId),
            )
          : [];
        if (!rawNavOrder.some((id) => ['board', 'schedule', 'media'].includes(id))) {
          rawNavOrder.splice(rawNavOrder.indexOf('newChat') + 1, 0, 'board', 'schedule', 'media');
        }
        if (!rawNavOrder.includes('bot') && rawNavOrder.includes('more')) {
          rawNavOrder.splice(rawNavOrder.indexOf('more'), 0, 'bot');
        }
        const navOrder: SidebarNavItemId[] = [
          ...new Set([...rawNavOrder, ...DEFAULT_SIDEBAR_CONFIG.navOrder]),
        ];

        const visSec = isRecord(parsed.visibleSections) ? parsed.visibleSections : {};
        const visNav = isRecord(parsed.visibleNavItems) ? parsed.visibleNavItems : {};
        const recentsLimit =
          parsed.recentsLimit === 6 ||
          parsed.recentsLimit === 10 ||
          parsed.recentsLimit === 15 ||
          parsed.recentsLimit === 50
            ? parsed.recentsLimit
            : DEFAULT_SIDEBAR_CONFIG.recentsLimit;

        return {
          sectionOrder,
          visibleSections: {
            nav:
              typeof visSec.nav === 'boolean'
                ? visSec.nav
                : DEFAULT_SIDEBAR_CONFIG.visibleSections.nav,
            pinned:
              typeof visSec.pinned === 'boolean'
                ? visSec.pinned
                : DEFAULT_SIDEBAR_CONFIG.visibleSections.pinned,
            projects:
              typeof visSec.projects === 'boolean'
                ? visSec.projects
                : DEFAULT_SIDEBAR_CONFIG.visibleSections.projects,
            sessions:
              typeof visSec.sessions === 'boolean'
                ? visSec.sessions
                : DEFAULT_SIDEBAR_CONFIG.visibleSections.sessions,
          },
          navOrder,
          visibleNavItems: {
            board: visNav.board !== false,
            schedule: visNav.schedule !== false,
            media: visNav.media !== false,
            bot: visNav.bot !== false,
            newChat:
              typeof visNav.newChat === 'boolean'
                ? visNav.newChat
                : DEFAULT_SIDEBAR_CONFIG.visibleNavItems.newChat,
            packages:
              typeof visNav.packages === 'boolean'
                ? visNav.packages
                : DEFAULT_SIDEBAR_CONFIG.visibleNavItems.packages,
            more:
              typeof visNav.more === 'boolean'
                ? visNav.more
                : DEFAULT_SIDEBAR_CONFIG.visibleNavItems.more,
          },
          includeGeneratedInRecents:
            typeof parsed.includeGeneratedInRecents === 'boolean'
              ? parsed.includeGeneratedInRecents
              : DEFAULT_SIDEBAR_CONFIG.includeGeneratedInRecents,
          recentsLimit,
          density:
            parsed.density === 'compact' || parsed.density === 'comfortable'
              ? parsed.density
              : DEFAULT_SIDEBAR_CONFIG.density,
          showItemBadges:
            typeof parsed.showItemBadges === 'boolean'
              ? parsed.showItemBadges
              : DEFAULT_SIDEBAR_CONFIG.showItemBadges,
          showFooter:
            typeof parsed.showFooter === 'boolean'
              ? parsed.showFooter
              : DEFAULT_SIDEBAR_CONFIG.showFooter,
        };
      }
    }
  } catch {
    /* ignore */
  }
  return {
    ...DEFAULT_SIDEBAR_CONFIG,
    sectionOrder: [...DEFAULT_SIDEBAR_CONFIG.sectionOrder],
    visibleSections: { ...DEFAULT_SIDEBAR_CONFIG.visibleSections },
    navOrder: [...DEFAULT_SIDEBAR_CONFIG.navOrder],
    visibleNavItems: { ...DEFAULT_SIDEBAR_CONFIG.visibleNavItems },
  };
}

function saveSidebarConfig(cfg: SidebarConfig): void {
  try {
    window.localStorage.setItem(SIDEBAR_CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    /* ignore */
  }
}

function loadPinnedEntries(): PinnedEntry[] {
  try {
    const raw = window.localStorage.getItem(PINNED_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PinnedEntry =>
        isRecord(item) &&
        (item.kind === 'session' || item.kind === 'generated') &&
        typeof item.id === 'string' &&
        item.id.length > 0,
    );
  } catch {
    return [];
  }
}

function savePinnedEntries(list: PinnedEntry[]): void {
  try {
    window.localStorage.setItem(PINNED_KEY, JSON.stringify(list.slice(0, 64)));
  } catch {
    /* ignore */
  }
}

function loadAppPrefs(): AppPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isRecord(parsed)) {
        return {
          ...DEFAULT_APP_PREFS,
          ...(typeof parsed.homeHeroFx === 'boolean' ? { homeHeroFx: parsed.homeHeroFx } : {}),
          ...(typeof parsed.composerRimGlow === 'boolean'
            ? { composerRimGlow: parsed.composerRimGlow }
            : {}),
          ...(parsed.rimSpeed === 'gentle' ||
          parsed.rimSpeed === 'medium' ||
          parsed.rimSpeed === 'brisk'
            ? { rimSpeed: parsed.rimSpeed }
            : {}),
          ...(parsed.chatFontSize === 'compact' ||
          parsed.chatFontSize === 'standard' ||
          parsed.chatFontSize === 'relaxed'
            ? { chatFontSize: parsed.chatFontSize }
            : {}),
          ...(parsed.sendKey === 'enter' || parsed.sendKey === 'ctrl-enter'
            ? { sendKey: parsed.sendKey }
            : {}),
          ...(parsed.runningSubmit === 'steer' || parsed.runningSubmit === 'follow-up'
            ? { runningSubmit: parsed.runningSubmit }
            : {}),
          ...(typeof parsed.editorCmd === 'string' && parsed.editorCmd.trim()
            ? { editorCmd: parsed.editorCmd.trim() }
            : {}),
          ...(typeof parsed.prewarmEnabled === 'boolean'
            ? { prewarmEnabled: parsed.prewarmEnabled }
            : {}),
          ...(typeof parsed.desktopNotify === 'boolean'
            ? { desktopNotify: parsed.desktopNotify }
            : {}),
        };
      }
    }
  } catch {
    /* ignore */
  }
  return { ...DEFAULT_APP_PREFS };
}

function saveAppPrefs(prefs: AppPrefs): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore */
  }
}

function computeAvgTokPerSecFromItems(items: TranscriptItem[]): number | undefined {
  let out = 0;
  let ms = 0;
  for (const item of items) {
    if (item.kind === 'message' && item.turnStats?.outputTokens && item.turnStats?.durationMs) {
      out += item.turnStats.outputTokens;
      ms += item.turnStats.durationMs;
    }
  }
  if (ms < 150 || out <= 0) return undefined;
  return Math.max(1, Math.round((out / ms) * 1000));
}
const MAX_RAIL = 360;
const DEFAULT_RAIL = 248;
const MAX_IMAGES = 8;

function loadStringArray(key: string): string[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0);
    }
  } catch {
    /* ignore */
  }
  return [];
}

function saveStringArray(key: string, list: string[], limit = 64): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(list.slice(0, limit)));
  } catch {
    /* ignore */
  }
}

function loadRailWidth(): number {
  try {
    const raw = Number(window.localStorage.getItem(RAIL_WIDTH_KEY));
    if (Number.isFinite(raw) && raw >= MIN_RAIL && raw <= MAX_RAIL) return raw;
  } catch {
    /* ignore */
  }
  return DEFAULT_RAIL;
}

function normalizeModelInfo(raw: unknown): PiModelInfo | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === 'string' ? raw.id : '';
  const name = typeof raw.name === 'string' ? raw.name : '';
  if (!id && !name) return null;
  const provider = typeof raw.provider === 'string' ? raw.provider : '';
  const thinkingLevels = Array.isArray(raw.thinkingLevels)
    ? raw.thinkingLevels.filter(
        (level): level is string => typeof level === 'string' && level.length > 0,
      )
    : undefined;
  return { id: id || name, name: name || id, provider, thinkingLevels };
}

let imageCounter = 0;

function inferImageMime(file: File): string | null {
  if (file.type && file.type.startsWith('image/')) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  return null;
}

function readImageFiles(files: File[]): Promise<DraftImage[]> {
  const imageFiles = files
    .map((file) => ({ file, mimeType: inferImageMime(file) }))
    .filter((entry): entry is { file: File; mimeType: string } => entry.mimeType !== null)
    .slice(0, MAX_IMAGES);
  return Promise.all(
    imageFiles.map(
      ({ file, mimeType }) =>
        new Promise<DraftImage | null>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => {
            const result = typeof reader.result === 'string' ? reader.result : '';
            const comma = result.indexOf(',');
            if (comma < 0) {
              resolve(null);
              return;
            }
            const data = result.slice(comma + 1);
            imageCounter += 1;
            resolve({
              id: `img-${Date.now()}-${imageCounter}`,
              data,
              mimeType,
              previewUrl: `data:${mimeType};base64,${data}`,
              name: file.name || 'pasted-image.png',
            });
          };
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(file);
        }),
    ),
  ).then((items) => items.filter((item): item is DraftImage => item !== null));
}

function toDraftImage(img: ImageAttachment & { name?: string }): DraftImage {
  imageCounter += 1;
  return {
    id: `img-${Date.now()}-${imageCounter}`,
    data: img.data,
    mimeType: img.mimeType,
    previewUrl: `data:${img.mimeType};base64,${img.data}`,
    name: img.name || 'clipboard.png',
  };
}

function stripDraftImages(list: DraftImage[]): ImageAttachment[] | undefined {
  if (list.length === 0) return undefined;
  return list.map(({ data, mimeType }) => ({ data, mimeType }));
}

function omitKey<T>(items: Record<string, T>, key: string): Record<string, T> {
  if (!(key in items)) return items;
  const copy = { ...items };
  delete copy[key];
  return copy;
}

type BufferedDelta = {
  sessionId: string;
  seq: number;
  text: string;
  thinking: string;
};

export default function App() {
  const { mode: themeMode, resolved: resolvedTheme, setMode: setThemeMode, palette, appearance, setAppearance } = useTheme();
  const [locale, setLocaleState] = useState<Locale>(() => loadLocale());
  const dict = MESSAGES[locale];

  const [runtimeInfo, setRuntimeInfo] = useState<RuntimeInfo | null>(null);
  const [sessions, setSessions] = useState<SessionMeta[]>([]);
  const [savedFolders, setSavedFolders] = useState<string[]>(() => loadStringArray(WORKSPACES_KEY));
  const [hiddenScopes, setHiddenScopes] = useState<string[]>(() =>
    loadStringArray(HIDDEN_SCOPES_KEY),
  );
  const [{ entries: navHistory, index: navIndex }, dispatchNav] = useReducer(navigate, HOME);
  const activeId = navHistory[navIndex];
  const [loadError, setLoadError] = useState<{ id: string; message: string } | null>(null);
  const [loadAttempt, retryLoad] = useReducer((n: number) => n + 1, 0);
  const [homeCwd, setHomeCwd] = useState<string | null>(null);
  const [homeModel, setHomeModel] = useState<string | undefined>(undefined);
  const [homeThinking, setHomeThinking] = useState<string | undefined>(undefined);
  const [globalModelMenu, setGlobalModelMenu] = useState<ModelMenuState>({
    status: 'idle',
    items: [],
  });

  const [transcripts, setTranscripts] = useState<Record<string, TranscriptItem[]>>({});
  const [promptErrors, setPromptErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<Record<string, PendingMessage[]>>({});
  const [queues, setQueues] = useState<Record<string, SessionQueue>>({});
  const [suggestions, setSuggestions] = useState<Record<string, string>>({});
  const [telemetry, setTelemetry] = useState<Record<string, SessionTelemetry>>({});
  const [runningSince, setRunningSince] = useState<Record<string, number>>({});
  const [modelMenus, setModelMenus] = useState<Record<string, ModelMenuState>>({});

  const [page, setPage] = useState<StudioPage | 'packages' | null>(null);
  const [bot, setBot] = useState<BotConfig>();
  const [botError, setBotError] = useState('');
  const [botPanelOpen, setBotPanelOpen] = useState(true);
  const mainRef = useRef<HTMLElement>(null);
  const widePanel = () => (mainRef.current?.clientWidth ?? 1000) > 780;
  useEffect(() => {
    if (!mainRef.current) return;
    let wide = widePanel();
    const observer = new ResizeObserver(() => {
      const next = widePanel();
      if (wide && !next) setBotPanelOpen(false);
      wide = next;
    });
    observer.observe(mainRef.current);
    return () => observer.disconnect();
  }, []);
  const [botFolder, setBotFolder] = useState<string>();
  const [taskLink, setTaskLink] = useState<BotTaskLink>();
  const [galleryRequest, requestGallery] = useReducer((count: number) => count + 1, 0);
  const inbox = useBotInbox();
  const botDraft = page === 'bot';
  const draftId = botDraft ? 'draft:pi' : activeId;
  const { currentDraft, setDraft, setText, updateDraft, removeImage, clearDraft, recoverDraft } =
    useChatDrafts(draftId);
  const { text: draft, images: draftImages } = currentDraft;

  const [railOpen, setRailOpen] = useState(true);
  const [rightRailOpen, setRightRailOpen] = useState(false);
  const [railWidth, setRailWidth] = useState<number>(() => loadRailWidth());
  const [isResizing, setIsResizing] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mediaLoaded, setMediaLoaded] = useState(false);
  const openPage = useCallback((next: StudioPage) => {
    setBanner(null);
    if (next === 'media') setMediaLoaded(true);
    if (next === 'bot') setBotPanelOpen(widePanel());
    setTaskLink(undefined);
    setPage(next);
    setSearchOpen(false);
    setSearchQuery('');
  }, []);
  const [diffOpen, setDiffOpen] = useState(false);
  const [diffByCwd, setDiffByCwd] = useState<Record<string, WorkspaceDiffResult>>({});
  const [diffLoading, setDiffLoading] = useState(false);
  const [treeOpen, setTreeOpen] = useState(false);
  const [treeData, setTreeData] = useState<SessionTreeResult | null>(null);
  const [treeLoading, setTreeLoading] = useState(false);
  const [treeBusy, setTreeBusy] = useState(false);
  const [commands, setCommands] = useState<PiCommandInfo[]>([]);
  const commandRequest = useRef(0);
  const [workspaceFilesByCwd, setWorkspaceFilesByCwd] = useState<
    Record<string, WorkspaceFileEntry[]>
  >({});
  const [extUiQueue, setExtUiQueue] = useState<ExtensionUiRequest[]>([]);
  const request = settingsOpen ? undefined : visibleRequest(extUiQueue, sessions, page ? null : activeId);
  const botRequests = extUiQueue.filter(req => sessions.some(s => s.id === req.sessionId && s.botId));
  const [extStatusBySession, setExtStatusBySession] = useState<
    Record<string, Record<string, string>>
  >({});
  const [extWidgetsBySession, setExtWidgetsBySession] = useState<
    Record<string, Record<string, string[]>>
  >({});
  const [prefs, setPrefs] = useState<AppPrefs>(() => loadAppPrefs());
  const [sidebarConfig, setSidebarConfig] = useState<SidebarConfig>(() => loadSidebarConfig());
  const [pinnedEntries, setPinnedEntries] = useState<PinnedEntry[]>(() => loadPinnedEntries());
  const [recentsFilter, setRecentsFilter] = useState<RecentsFilter>('all');
  const [generatedBySession, setGeneratedBySession] = useState<
    Record<string, GeneratedContentItem[]>
  >({});
  const [activeContent, setActiveContent] = useState<GeneratedContentItem | null>(null);
  const [banner, setBanner] = useState<BannerMessage | null>(null);

  const runningSinceRef = useRef<Record<string, number>>({});
  const modalsOpenRef = useRef(false);
  const desktopNotifyRef = useRef(prefs.desktopNotify);
  const editorCmdRef = useRef(prefs.editorCmd);
  const sessionsRef = useRef<SessionMeta[]>([]);
  useEffect(() => {
    runningSinceRef.current = runningSince;
  }, [runningSince]);
  useEffect(() => {
    modalsOpenRef.current = settingsOpen || treeOpen || !!request;
  }, [settingsOpen, treeOpen, request]);
  useEffect(() => {
    desktopNotifyRef.current = prefs.desktopNotify;
    editorCmdRef.current = prefs.editorCmd;
  }, [prefs.desktopNotify, prefs.editorCmd]);
  useEffect(() => {
    sessionsRef.current = sessions;
  }, [sessions]);

  useEffect(() => {
    const size =
      prefs.chatFontSize === 'compact'
        ? '14px'
        : prefs.chatFontSize === 'relaxed'
          ? '16px'
          : '15px';
    document.documentElement.style.setProperty('--chat-font-size', size);
  }, [prefs.chatFontSize]);

  const updatePrefs = useCallback((patch: Partial<AppPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveAppPrefs(next);
      return next;
    });
  }, []);

  const updateSidebarConfig = useCallback((patch: Partial<SidebarConfig>) => {
    setSidebarConfig((prev) => {
      const next: SidebarConfig = {
        ...prev,
        ...patch,
        visibleSections: patch.visibleSections
          ? { ...prev.visibleSections, ...patch.visibleSections }
          : prev.visibleSections,
        visibleNavItems: patch.visibleNavItems
          ? { ...prev.visibleNavItems, ...patch.visibleNavItems }
          : prev.visibleNavItems,
      };
      saveSidebarConfig(next);
      return next;
    });
  }, []);

  const resetSidebarConfig = useCallback(() => {
    const fresh: SidebarConfig = {
      ...DEFAULT_SIDEBAR_CONFIG,
      sectionOrder: [...DEFAULT_SIDEBAR_CONFIG.sectionOrder],
      visibleSections: { ...DEFAULT_SIDEBAR_CONFIG.visibleSections },
      navOrder: [...DEFAULT_SIDEBAR_CONFIG.navOrder],
      visibleNavItems: { ...DEFAULT_SIDEBAR_CONFIG.visibleNavItems },
    };
    setSidebarConfig(fresh);
    saveSidebarConfig(fresh);
  }, []);

  const togglePinEntry = useCallback((entry: PinnedEntry) => {
    setPinnedEntries((prev) => {
      const exists = prev.some((p) => p.kind === entry.kind && p.id === entry.id);
      const next = exists
        ? prev.filter((p) => !(p.kind === entry.kind && p.id === entry.id))
        : [entry, ...prev];
      savePinnedEntries(next);
      return next;
    });
  }, []);

  const movePinnedEntry = useCallback((index: number, delta: -1 | 1) => {
    setPinnedEntries((prev) => {
      const target = index + delta;
      if (index < 0 || target < 0 || target >= prev.length) return prev;
      const next = prev.slice();
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      savePinnedEntries(next);
      return next;
    });
  }, []);

  const navigateTo = useCallback((id: string | null) => dispatchNav({ type: 'open', id }), []);
  const goBackHistory = useCallback(() => {
    dispatchNav({ type: 'step', by: -1 });
    setActiveContent(null);
  }, []);
  const goForwardHistory = useCallback(() => {
    dispatchNav({ type: 'step', by: 1 });
    setActiveContent(null);
  }, []);

  const canGoBack = navIndex > 0;
  const canGoForward = navIndex < navHistory.length - 1;

  const composerRef = useRef<ComposerHandle>(null);
  const homeComposerRef = useRef<ComposerHandle>(null);
  const activeIdRef = useRef<string | null>(null);
  const draftImagesRef = useRef<DraftImage[]>([]);
  const sending = useRef(new Set<string>());
  const creations = useRef(new Map<string, () => void>());
  const dictRef = useRef(dict);
  const seqRef = useRef(1_000_000_000);
  const pendingSeqRef = useRef(0);
  const loadedTranscripts = useRef<Set<string>>(new Set());
  const loadedModels = useRef<Set<string>>(new Set());
  const loadedStats = useRef<Set<string>>(new Set());
  const transcriptAccessOrderRef = useRef<string[]>([]);

  // RAF batching buffer for streaming text_delta & thinking_delta (60fps smooth, zero React flood)
  const deltaBufferRef = useRef<Map<string, BufferedDelta>>(new Map());
  const deltaRafRef = useRef<number | null>(null);

  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);

  useEffect(() => {
    draftImagesRef.current = draftImages;
  }, [draftImages]);

  useEffect(() => {
    dictRef.current = dict;
  }, [dict]);

  useEffect(() => {
    document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
  }, [locale]);

  useEffect(() => {
    setActiveContent((cur) => (cur && cur.sessionId === activeId ? cur : null));

    // Renderer memory LRU: keep at most MAX_CACHED_INACTIVE_TRANSCRIPTS inactive session transcripts in RAM
    if (activeId && !activeId.startsWith('optimistic-')) {
      const order = transcriptAccessOrderRef.current.filter((id) => id !== activeId);
      order.push(activeId);
      transcriptAccessOrderRef.current = order;

      if (order.length > MAX_CACHED_INACTIVE_TRANSCRIPTS + 2) {
        const runningIds = new Set(
          sessionsRef.current.filter((s) => s.status === 'running').map((s) => s.id),
        );
        const toEvict: string[] = [];
        const kept: string[] = [];
        for (const id of order) {
          if (
            id !== activeId &&
            !runningIds.has(id) &&
            order.length - toEvict.length > MAX_CACHED_INACTIVE_TRANSCRIPTS
          ) {
            toEvict.push(id);
          } else {
            kept.push(id);
          }
        }
        transcriptAccessOrderRef.current = kept;
        if (toEvict.length > 0) {
          for (const id of toEvict) loadedTranscripts.current.delete(id);
          setTranscripts((prevMap) => {
            let changed = false;
            const nextMap = { ...prevMap };
            for (const id of toEvict) {
              if (id in nextMap) {
                delete nextMap[id];
                changed = true;
              }
            }
            return changed ? nextMap : prevMap;
          });
        }
      }
    }
  }, [activeId]);

  // Pre-warm a hot pi --mode rpc process in the background whenever the user is on Home
  useEffect(() => {
    if (!prefs.prewarmEnabled || activeId !== null || !homeCwd) return;
    const timer = window.setTimeout(() => {
      void getPi().warmWorkspace?.(homeCwd);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [activeId, homeCwd, prefs.prewarmEnabled]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    saveLocale(next);
  }, []);

  const rememberFolder = useCallback((cwd: string) => {
    if (!cwd) return;
    const key = normalizeCwdKey(cwd);
    setSavedFolders((prev) => {
      const next = [cwd, ...prev.filter((item) => normalizeCwdKey(item) !== key)].slice(0, 24);
      saveStringArray(WORKSPACES_KEY, next, 24);
      return next;
    });
  }, []);

  const toggleHiddenScope = useCallback((key: string) => {
    setHiddenScopes((prev) => {
      const exists = prev.includes(key);
      const next = exists ? prev.filter((item) => item !== key) : [...prev, key];
      saveStringArray(HIDDEN_SCOPES_KEY, next, 128);
      return next;
    });
  }, []);

  const showAllScopes = useCallback(() => {
    setHiddenScopes([]);
    saveStringArray(HIDDEN_SCOPES_KEY, [], 128);
  }, []);

  const nextLocalSeq = useCallback(() => {
    seqRef.current += 1;
    return seqRef.current;
  }, []);

  const ensureSession = useCallback((sessionId: string) => {
    setSessions((prev) =>
      prev.some((session) => session.id === sessionId)
        ? prev
        : [normalizeMeta({}, sessionId), ...prev],
    );
  }, []);

  const applySessionList = useCallback((raw: unknown) => {
    const list: SessionMeta[] = Array.isArray(raw)
      ? raw.map((entry, idx) => {
          const record: Record<string, unknown> = isRecord(entry) ? entry : {};
          const id =
            typeof record.id === 'string' && record.id ? record.id : `session-${idx + 1}`;
          return normalizeMeta(record, id);
        })
      : [];
    list.sort((a, b) => (b.lastActiveAt ?? b.createdAt) - (a.lastActiveAt ?? a.createdAt));
    setSessions((prev) => [
      ...prev.filter((s) => s.id.startsWith('optimistic-') && creations.current.has(s.id)),
      ...list,
    ]);
  }, []);

  const loadGlobalModels = useCallback(async () => {
    const api = getPi();
    if (typeof api.listGlobalModels !== 'function') return;
    setGlobalModelMenu((prev) =>
      prev.status === 'ready' ? prev : { status: 'loading', items: prev.items },
    );
    try {
      const defaults = await api.listGlobalModels();
      const items: PiModelInfo[] = Array.isArray(defaults?.models)
        ? defaults.models
            .map((entry) => normalizeModelInfo(entry))
            .filter((entry): entry is PiModelInfo => entry !== null)
        : [];
      setGlobalModelMenu({ status: 'ready', items });
      if (defaults?.model) setHomeModel((cur) => cur ?? defaults.model);
      if (defaults?.thinking) setHomeThinking((cur) => cur ?? defaults.thinking);
    } catch (error) {
      setGlobalModelMenu((prev) => ({
        status: 'error',
        items: prev.items,
        message: errorText(error),
      }));
    }
  }, []);

  const reloadBot = useCallback(async () => {
    try {
      const api = getPi().bot;
      if (!api) throw new Error('Pi Bot API unavailable');
      setBot(await api.get());
      setBotError('');
    } catch (error) { setBotError(errorText(error)); }
  }, []);
  useEffect(() => { void reloadBot(); }, [reloadBot, botDraft]);

  // Boot: load runtime info, global pi models/defaults, & auto-pull all local pi sessions
  useEffect(() => {
    let alive = true;
    const api = getPi();

    void loadGlobalModels();

    void (async () => {
      try {
        if (typeof api.info === 'function') {
          const info = await api.info();
          if (alive) setRuntimeInfo(info);
        }
      } catch {
        /* non-fatal */
      }

      try {
        if (typeof api.listSessions === 'function') {
          const raw = await api.listSessions();
          if (!alive) return;
          applySessionList(raw);
        }
      } catch (error) {
        if (alive) {
          setBanner({ level: 'error', text: dictRef.current.errLoadSessions(errorText(error)) });
        }
      }
    })();

    return () => {
      alive = false;
    };
  }, [applySessionList, loadGlobalModels]);

  const refreshSessions = useCallback(async () => {
    const api = getPi();
    const fn = api.refreshSessions ?? api.listSessions;
    if (typeof fn !== 'function') return false;
    try {
      const raw = await fn();
      applySessionList(raw);
      return true;
    } catch (error) {
      setBanner({ level: 'error', text: dictRef.current.errLoadSessions(errorText(error)) });
      return false;
    }
  }, [applySessionList]);

  const attachImages = useCallback(async (files?: File[]) => {
    const id = botDraft ? 'draft:pi' : activeIdRef.current;
    if (id?.startsWith('optimistic-')) return;
    try {
      let loaded: DraftImage[];
      if (files) {
        loaded = await readImageFiles(files);
      } else {
        const img = await getPi().readClipboardImage?.();
        loaded = img ? [toDraftImage(img)] : [];
      }
      if (!loaded.length || (files && loaded.length < Math.min(files.length, MAX_IMAGES))) {
        setBanner({ level: 'warn', text: dictRef.current.imageReadError });
      }
      if (!loaded.length) return;
      if ((files?.length ?? loaded.length) + (botDraft || activeIdRef.current === id ? draftImagesRef.current.length : 0) > MAX_IMAGES) {
        setBanner({ level: 'warn', text: dictRef.current.tooManyImages(MAX_IMAGES) });
      }
      updateDraft(id, (cur) => ({
        ...cur,
        images: [...cur.images, ...loaded.slice(0, Math.max(0, MAX_IMAGES - cur.images.length))],
      }));
    } catch {
      setBanner({ level: 'warn', text: dictRef.current.imageReadError });
    }
  }, [updateDraft, botDraft]);
  const addDraftImages = useCallback((files: File[]) => void attachImages(files), [attachImages]);
  const pasteNativeDraftImage = useCallback(() => void attachImages(), [attachImages]);

  // Drag-to-resize sidebar
  const onResizeStart = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = railWidth;
      setIsResizing(true);

      const onMove = (moveEvent: MouseEvent) => {
        const next = Math.max(
          MIN_RAIL,
          Math.min(MAX_RAIL, startWidth + (moveEvent.clientX - startX)),
        );
        setRailWidth(next);
      };

      const onUp = (upEvent: MouseEvent) => {
        const finalWidth = Math.max(
          MIN_RAIL,
          Math.min(MAX_RAIL, startWidth + (upEvent.clientX - startX)),
        );
        setIsResizing(false);
        try {
          window.localStorage.setItem(RAIL_WIDTH_KEY, String(Math.round(finalWidth)));
        } catch {
          /* ignore */
        }
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [railWidth],
  );

  const refreshStats = useCallback(async (sessionId: string) => {
    const api = getPi();
    if (typeof api.getStats !== 'function') return;
    try {
      const stats = await api.getStats(sessionId);
      if (stats) {
        setTelemetry((prev) => ({
          ...prev,
          [sessionId]: { ...prev[sessionId], stats },
        }));
      }
    } catch {
      /* ignore transient stats failure */
    }
  }, []);

  // Flush batched text & thinking deltas once per animation frame
  const flushBufferedDeltas = useCallback(() => {
    deltaRafRef.current = null;
    const buffer = deltaBufferRef.current;
    if (buffer.size === 0) return;
    const batch = [...buffer.values()];
    buffer.clear();

    setTranscripts((prev) => {
      let changed = false;
      const nextMap = { ...prev };
      for (const entry of batch) {
        const list = nextMap[entry.sessionId] ?? EMPTY_ITEMS;
        const idx = list.findIndex((it) => it.kind === 'message' && it.seq === entry.seq);
        if (idx >= 0) {
          const current = list[idx];
          if (current.kind !== 'message') continue;
          const nextList = list.slice();
          nextList[idx] = {
            ...current,
            text: entry.text ? `${current.text ?? ''}${entry.text}` : current.text,
            thinking: entry.thinking ? `${current.thinking ?? ''}${entry.thinking}` : current.thinking,
            thinkingStreaming: entry.thinking
              ? true
              : entry.text
                ? false
                : current.thinkingStreaming,
            streaming: true,
          };
          nextMap[entry.sessionId] = nextList;
          changed = true;
        } else {
          nextMap[entry.sessionId] = upsertItem(list, {
            kind: 'message',
            seq: entry.seq,
            role: 'assistant',
            text: entry.text,
            ...(entry.thinking ? { thinking: entry.thinking, thinkingStreaming: true } : {}),
            streaming: true,
          });
          changed = true;
        }
      }
      return changed ? nextMap : prev;
    });
  }, []);

  const scheduleDeltaFlush = useCallback(() => {
    if (deltaRafRef.current !== null) return;
    deltaRafRef.current = window.requestAnimationFrame(flushBufferedDeltas);
  }, [flushBufferedDeltas]);

  useEffect(() => {
    return () => {
      if (deltaRafRef.current !== null) {
        window.cancelAnimationFrame(deltaRafRef.current);
      }
    };
  }, []);

  // Live session event reducer
  const handleEvent = useCallback(
    (event: SessionEvent) => {
      if (!event || typeof event !== 'object') return;
      const sessionId = event.sessionId;
      if (!sessionId) return;

      if (event.kind === 'delta' || event.kind === 'thinking_delta') {
        const chunk = event.text;
        if (!chunk) return;
        const seq = Number.isFinite(event.seq) ? event.seq : nextLocalSeq();
        const key = `${sessionId}:${seq}`;
        const existing = deltaBufferRef.current.get(key);
        if (existing) {
          if (event.kind === 'delta') existing.text += chunk;
          else existing.thinking += chunk;
        } else {
          deltaBufferRef.current.set(key, {
            sessionId,
            seq,
            text: event.kind === 'delta' ? chunk : '',
            thinking: event.kind === 'thinking_delta' ? chunk : '',
          });
        }
        scheduleDeltaFlush();
        return;
      }

      if (event.kind === 'speed') {
        setTelemetry((prev) => ({
          ...prev,
          [sessionId]: {
            stats: prev[sessionId]?.stats ?? null,
            lastTokPerSec: event.tokPerSec,
            avgTokPerSec: event.avgTokPerSec ?? prev[sessionId]?.avgTokPerSec,
          },
        }));
        return;
      }

      if (event.kind === 'extension_ui') {
        const req = event.request;
        if (['select', 'confirm', 'input', 'editor'].includes(req.method)) {
          setExtUiQueue((prev) => [...prev, req]);
        } else if (req.method === 'set_editor_text' && typeof req.text === 'string') {
          setText(sessionId, req.text);
        } else if (req.method === 'setStatus' && req.statusKey) {
          setExtStatusBySession((prev) => {
            const cur = { ...(prev[sessionId] ?? {}) };
            if (req.statusText) cur[req.statusKey!] = req.statusText;
            else delete cur[req.statusKey!];
            return { ...prev, [sessionId]: cur };
          });
        } else if (req.method === 'setWidget' && req.widgetKey) {
          setExtWidgetsBySession((prev) => {
            const cur = { ...(prev[sessionId] ?? {}) };
            if (req.widgetLines && req.widgetLines.length > 0) cur[req.widgetKey!] = req.widgetLines;
            else delete cur[req.widgetKey!];
            return { ...prev, [sessionId]: cur };
          });
        } else if (req.method === 'notify' && req.message) {
          setBanner({
            level:
              req.notifyType === 'error' ? 'error' : req.notifyType === 'warning' ? 'warn' : 'info',
            text: req.message,
          });
        }
        return;
      }

      // Flush any buffered deltas before applying structural events so ordering stays exact
      if (deltaBufferRef.current.size > 0) {
        if (deltaRafRef.current !== null) {
          window.cancelAnimationFrame(deltaRafRef.current);
          deltaRafRef.current = null;
        }
        flushBufferedDeltas();
      }

      if (event.kind === 'meta') {
        if (event.meta.status === 'closed' || event.meta.status === 'error' || event.meta.status === 'idle') {
          setExtUiQueue(prev => prev.some(req => req.sessionId === sessionId) ? prev.filter(req => req.sessionId !== sessionId) : prev);
        }
        if (event.meta.status === 'closed') {
          setSessions((prev) => prev.filter((s) => s.id !== sessionId));
          setSuggestions((prev) => {
            if (!(sessionId in prev)) return prev;
            const next = { ...prev };
            delete next[sessionId];
            return next;
          });
          dispatchNav({ type: 'remove', id: sessionId });
          return;
        }
        setSessions((prev) => {
          const index = prev.findIndex((s) => s.id === sessionId);
          if (index === -1) return [normalizeMeta(event.meta, sessionId), ...prev];
          const next = prev.slice();
          next[index] = normalizeMeta(event.meta, sessionId, prev[index]);
          return next;
        });
        if (event.meta.status === 'running') {
          setSuggestions((prev) => {
            if (!(sessionId in prev)) return prev;
            const next = { ...prev };
            delete next[sessionId];
            return next;
          });
          setRunningSince((prev) => (prev[sessionId] ? prev : { ...prev, [sessionId]: Date.now() }));
        } else {
          setRunningSince((prev) => {
            if (!(sessionId in prev)) return prev;
            const next = { ...prev };
            delete next[sessionId];
            return next;
          });
          setTranscripts((prev) =>
            prev[sessionId]
              ? { ...prev, [sessionId]: finalizeStreaming(prev[sessionId]) }
              : prev,
          );
        }
        return;
      }

      if (event.kind === 'stats') {
        const stats: SessionStats = event.stats;
        setTelemetry((prev) => ({
          ...prev,
          [sessionId]: { ...prev[sessionId], stats },
        }));
        return;
      }

      if (event.kind === 'queue') {
        setQueues((prev) => ({
          ...prev,
          [sessionId]: event.queue,
        }));
        return;
      }

      if (event.kind === 'suggestion') {
        const nextText = typeof event.text === 'string' ? event.text.trim() : '';
        setSuggestions((prev) => {
          if (!nextText) {
            if (!(sessionId in prev)) return prev;
            const next = { ...prev };
            delete next[sessionId];
            return next;
          }
          if (prev[sessionId] === nextText) return prev;
          return { ...prev, [sessionId]: nextText };
        });
        return;
      }

      if (event.kind === 'transcript_reset') {
        const nextItems = Array.isArray(event.items)
          ? event.items
              .map((entry) => normalizeItem(entry, nextLocalSeq))
              .filter((entry): entry is TranscriptItem => entry !== null)
          : [];
        ensureSession(sessionId);
        loadedTranscripts.current.add(sessionId);
        setTranscripts((prev) => ({
          ...prev,
          [sessionId]: nextItems,
        }));
        setPending((prev) => (prev[sessionId]?.length ? { ...prev, [sessionId]: [] } : prev));
        return;
      }

      if (event.kind === 'transcript') {
        const item = normalizeItem(event.item, nextLocalSeq);
        if (!item) return;
        ensureSession(sessionId);
        setTranscripts((prev) => ({
          ...prev,
          [sessionId]: upsertItem(prev[sessionId] ?? EMPTY_ITEMS, item),
        }));
        if (item.kind === 'message' && item.role === 'user') {
          const text = item.text.trim();
          const hasImgs = Boolean(item.images && item.images.length > 0);
          setPending((prev) => {
            const list = prev[sessionId];
            if (!list || list.length === 0) return prev;
            let index = list.findIndex(
              (entry) =>
                entry.text.trim() === text ||
                (hasImgs && entry.images && entry.images.length === item.images?.length && !text),
            );
            if (index === -1 && text) {
              index = list.findIndex(
                (entry) =>
                  entry.text.trim().length > 0 &&
                  (text.startsWith(entry.text.trim()) || entry.text.trim().startsWith(text)),
              );
            }
            if (index === -1 && hasImgs) {
              index = list.findIndex((entry) => Boolean(entry.images && entry.images.length > 0));
            }
            if (index === -1) index = 0;
            const next = list.slice();
            next.splice(index, 1);
            return { ...prev, [sessionId]: next };
          });
        }
        return;
      }

      if (event.kind === 'error') {
        setPending((prev) => omitKey(prev, sessionId));
        setRunningSince((prev) => omitKey(prev, sessionId));
        const message = event.message || dictRef.current.chatError;
        ensureSession(sessionId);
        setSessions((prev) =>
          prev.map((s) => (s.id === sessionId ? { ...s, status: 'error', error: message } : s)),
        );
        setTranscripts((prev) =>
          prev[sessionId]
            ? { ...prev, [sessionId]: finalizeStreaming(prev[sessionId]) }
            : prev,
        );
        return;
      }

      if (event.kind === 'raw') {
        const raw = event.event;
        const type = isRecord(raw) && typeof raw.type === 'string' ? raw.type : '';
        if (type === 'agent_settled' || type === 'prompt_handled') {
          setRunningSince((prev) => omitKey(prev, sessionId));
          // Desktop notification if a long turn (>15s) finished while the window is in background
          const startedAt = runningSinceRef.current[sessionId];
          if (
            type === 'agent_settled' &&
            desktopNotifyRef.current &&
            startedAt &&
            Date.now() - startedAt >= 15_000 &&
            typeof document !== 'undefined' &&
            document.hidden &&
            typeof Notification !== 'undefined'
          ) {
            const meta = sessionsRef.current.find((s) => s.id === sessionId);
            try {
              const title = meta?.name ? `${dictRef.current.appName} · ${meta.name}` : dictRef.current.appName;
              new Notification(title, { body: dictRef.current.taskCompleted });
            } catch {
              /* ignore notification restrictions */
            }
          }

          setQueues((prev) => (prev[sessionId] ? { ...prev, [sessionId]: EMPTY_QUEUE } : prev));
          setPending((prev) => (prev[sessionId]?.length ? { ...prev, [sessionId]: [] } : prev));
          setSessions((prev) =>
            prev.map((s) =>
              s.id === sessionId && s.status === 'running' ? { ...s, status: 'idle' } : s,
            ),
          );
          setTranscripts((prev) =>
            prev[sessionId]
              ? { ...prev, [sessionId]: finalizeStreaming(prev[sessionId]) }
              : prev,
          );
          if (type === 'prompt_handled') return;
          const settledMeta = sessionsRef.current.find((s) => s.id === sessionId);
          if (settledMeta?.cwd) {
            void getPi()
              .getWorkspaceDiff?.(settledMeta.cwd)
              .then((res) => {
                if (res) setDiffByCwd((prev) => ({ ...prev, [settledMeta.cwd]: res }));
              })
              .catch(() => undefined);
          }
        }
      }
    },
    [ensureSession, flushBufferedDeltas, nextLocalSeq, scheduleDeltaFlush, setText],
  );

  useEffect(() => {
    const api = getPi();
    if (typeof api.onEvent !== 'function') return;
    const unsubscribe = api.onEvent(handleEvent);
    return () => {
      try {
        unsubscribe();
      } catch {
        /* ignore */
      }
    };
  }, [handleEvent]);

  // Lazy-load transcript & stats on session selection (skip optimistic temp ids)
  useEffect(() => {
    if (!activeId || activeId.startsWith('optimistic-')) return;
    const api = getPi();
    let alive = true;

    if (!loadedStats.current.has(activeId)) {
      loadedStats.current.add(activeId);
      void refreshStats(activeId);
    }

    if (!loadedTranscripts.current.has(activeId) && api.getTranscript) {
      setLoadError(null);
      void api.getTranscript(activeId).then((raw) => {
        if (!alive || loadedTranscripts.current.has(activeId)) return;
        // Deltas already present in a snapshot must not be appended again next frame.
        if (deltaRafRef.current !== null) window.cancelAnimationFrame(deltaRafRef.current);
        flushBufferedDeltas();
        const items = (Array.isArray(raw) ? raw : [])
          .map((entry) => normalizeItem(entry, nextLocalSeq))
          .filter((entry): entry is TranscriptItem => entry !== null);
        loadedTranscripts.current.add(activeId);
        setTranscripts((prev) => ({ ...prev, [activeId]: mergeTranscript(items, prev[activeId]) }));
        const avg = computeAvgTokPerSecFromItems(items);
        if (avg) {
          setTelemetry((prev) => ({
            ...prev,
            [activeId]: {
              stats: prev[activeId]?.stats ?? null,
              lastTokPerSec: prev[activeId]?.lastTokPerSec,
              avgTokPerSec: prev[activeId]?.avgTokPerSec ?? avg,
            },
          }));
        }
      }).catch((error) => {
        if (alive) setLoadError({ id: activeId, message: errorText(error) });
      });
    }

    return () => {
      alive = false;
    };
  }, [activeId, nextLocalSeq, refreshStats, loadAttempt, flushBufferedDeltas]);

  const homeDirKey = useMemo(
    () => (runtimeInfo?.homeDir ? normalizeCwdKey(runtimeInfo.homeDir) : ''),
    [runtimeInfo?.homeDir],
  );

  // Project entries with session counts (explicitly added folders first, then project sessions; excludes homeDir)
  const workspaces = useMemo<WorkspaceEntry[]>(() => {
    const counts = new Map<string, number>();
    for (const s of sessions) {
      if (!s.cwd) continue;
      const key = normalizeCwdKey(s.cwd);
      if (homeDirKey && key === homeDirKey) continue;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const map = new Map<string, WorkspaceEntry>();
    for (const cwd of savedFolders) {
      const key = normalizeCwdKey(cwd);
      if (homeDirKey && key === homeDirKey) continue;
      if (!map.has(key)) {
        map.set(key, { key, cwd, label: basename(cwd) || cwd, count: counts.get(key) ?? 0 });
      }
    }
    for (const s of sessions) {
      if (!s.cwd) continue;
      const key = normalizeCwdKey(s.cwd);
      if (homeDirKey && key === homeDirKey) continue;
      if (!map.has(key)) {
        map.set(key, {
          key,
          cwd: s.cwd,
          label: basename(s.cwd) || s.cwd,
          count: counts.get(key) ?? 1,
        });
      }
    }
    return [...map.values()];
  }, [sessions, savedFolders, homeDirKey]);

  const visibleWorkspaces = useMemo(() => {
    const hidden = new Set(hiddenScopes);
    return workspaces.filter((ws) => !hidden.has(ws.key));
  }, [workspaces, hiddenScopes]);

  const browseFolder = useCallback(async (): Promise<string | null> => {
    const api = getPi();
    if (typeof api.pickFolder !== 'function') return null;
    try {
      const folder = await api.pickFolder();
      if (folder) {
        rememberFolder(folder);
        setHomeCwd(folder);
        const key = normalizeCwdKey(folder);
        setHiddenScopes((prev) => {
          if (!prev.includes(key)) return prev;
          const next = prev.filter((item) => item !== key);
          saveStringArray(HIDDEN_SCOPES_KEY, next, 128);
          return next;
        });
      }
      return folder;
    } catch (error) {
      setBanner({ level: 'error', text: dictRef.current.errPickFolder(errorText(error)) });
      return null;
    }
  }, [rememberFolder]);

  const addWorkspace = useCallback(async () => {
    const folder = await browseFolder();
    if (!folder) return;
    setPage(null);
    setActiveContent(null);
    navigateTo(null);
    window.requestAnimationFrame(() => homeComposerRef.current?.focus());
  }, [browseFolder, navigateTo]);

  const goNewChat = useCallback(() => {
    setPage(null);
    setHomeCwd(null);
    setSearchOpen(false);
    setSearchQuery('');
    setActiveContent(null);
    navigateTo(null);
    setBanner(null);
    window.requestAnimationFrame(() => homeComposerRef.current?.focus());
  }, [navigateTo]);

  const handleNewChatInProject = useCallback(
    (cwd: string) => {
      setPage(null);
      setHomeCwd(cwd);
      setSearchOpen(false);
      setSearchQuery('');
      setActiveContent(null);
      navigateTo(null);
      setBanner(null);
      window.requestAnimationFrame(() => homeComposerRef.current?.focus());
    },
    [navigateTo],
  );

  const loadModels = useCallback(async (sessionId: string) => {
    if (sessionId.startsWith('optimistic-') || loadedModels.current.has(sessionId)) return;
    loadedModels.current.add(sessionId);
    const api = getPi();
    if (typeof api.listModels !== 'function') {
      loadedModels.current.delete(sessionId);
      return;
    }
    setModelMenus((prev) => ({
      ...prev,
      [sessionId]: { status: 'loading', items: prev[sessionId]?.items ?? [] },
    }));
    try {
      const raw = await api.listModels(sessionId);
      const items: PiModelInfo[] = Array.isArray(raw)
        ? raw
            .map((entry) => normalizeModelInfo(entry))
            .filter((entry): entry is PiModelInfo => entry !== null)
        : [];
      setModelMenus((prev) => ({ ...prev, [sessionId]: { status: 'ready', items } }));
    } catch (error) {
      loadedModels.current.delete(sessionId);
      setModelMenus((prev) => ({
        ...prev,
        [sessionId]: {
          status: 'error',
          items: prev[sessionId]?.items ?? [],
          message: errorText(error),
        },
      }));
    }
  }, []);

  const openModelMenu = useCallback(() => {
    const sessionId = activeIdRef.current;
    if (sessionId) void loadModels(sessionId);
  }, [loadModels]);

  const selectModel = useCallback(async (model: string) => {
    const sessionId = activeIdRef.current;
    const api = getPi();
    if (!sessionId || sessionId.startsWith('optimistic-') || !model || typeof api.setModel !== 'function') return;
    try {
      await api.setModel(sessionId, model);
      setSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, model } : s)));
      setBanner(null);
    } catch (error) {
      setBanner({ level: 'error', text: dictRef.current.errSwitchModel(errorText(error)) });
    }
  }, []);

  const selectThinking = useCallback(async (level: string) => {
    const sessionId = activeIdRef.current;
    const api = getPi();
    if (!sessionId || sessionId.startsWith('optimistic-') || !level || typeof api.setThinking !== 'function') return;
    try {
      await api.setThinking(sessionId, level);
      setSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, thinking: level } : s)));
      setBanner(null);
    } catch (error) {
      setBanner({ level: 'error', text: dictRef.current.errSwitchThinking(errorText(error)) });
    }
  }, []);

  const sendMessageToSession = useCallback(
    async (sessionId: string, text: string, draftFiles: DraftImage[], existingPendingId?: string) => {
      const trimmed = text.trim();
      const images = stripDraftImages(draftFiles);
      const api = getPi();
      if ((!trimmed && !images) || !api.prompt || sending.current.has(sessionId)) return;
      sending.current.add(sessionId);
      setPromptErrors((prev) => omitKey(prev, sessionId));
      const pendingId = existingPendingId ?? `pending-${++pendingSeqRef.current}`;
      if (!existingPendingId) {
        clearDraft(sessionId);
        setPending((prev) => ({
          ...prev,
          [sessionId]: [...(prev[sessionId] ?? []), { id: pendingId, text: trimmed, images }],
        }));
      }
      setSuggestions((prev) => omitKey(prev, sessionId));
      setRunningSince((prev) => (prev[sessionId] ? prev : { ...prev, [sessionId]: Date.now() }));
      setBanner(null);
      setSessions((prev) =>
        prev.map((s) => s.id === sessionId
          ? { ...s, status: 'running', lastActiveAt: Date.now(), error: undefined }
          : s),
      );
      try {
        await api.prompt(sessionId, trimmed, images);
      } catch (error) {
        const message = errorText(error);
        setPending((prev) => ({
          ...prev,
          [sessionId]: (prev[sessionId] ?? []).filter((e) => e.id !== pendingId),
        }));
        setRunningSince((prev) => omitKey(prev, sessionId));
        recoverDraft(sessionId, text, draftFiles);
        setSessions((prev) =>
          prev.map((s) => s.id === sessionId
            ? { ...s, status: 'error', titleGenerating: false, error: message }
            : s),
        );
        // A client-side error has no pi sequence number. Keep it separate from history
        // so it won't move below future turns or be exported as a model reply.
        setPromptErrors((prev) => ({ ...prev, [sessionId]: message }));
      } finally {
        sending.current.delete(sessionId);
      }
    },
    [clearDraft, recoverDraft],
  );

  const sendMessage = useCallback((text: string) => {
    const id = activeIdRef.current;
    if (!id || id.startsWith('optimistic-')) return;
    return sendMessageToSession(id, text, draftImagesRef.current);
  }, [sendMessageToSession]);

  const queueMessage = useCallback(async (mode: 'steer' | 'followUp', text: string) => {
    const id = activeIdRef.current;
    const files = draftImagesRef.current;
    const submit = getPi()[mode];
    if (!id || id.startsWith('optimistic-') || !submit || (!text.trim() && !files.length)) return;
    clearDraft(id);
    setBanner(null);
    try {
      await submit(id, text.trim(), stripDraftImages(files));
    } catch (error) {
      recoverDraft(id, text, files);
      setBanner({ level: 'error', text: dictRef.current.errPrompt(errorText(error)) });
    }
  }, [clearDraft, recoverDraft]);

  const clearQueue = useCallback(async () => {
    const sessionId = activeIdRef.current;
    const api = getPi();
    if (!sessionId || typeof api.clearQueue !== 'function') return;
    try {
      const cleared = await api.clearQueue(sessionId);
      setQueues((prev) => ({ ...prev, [sessionId]: EMPTY_QUEUE }));
      const restored = [...cleared.steering, ...cleared.followUp].join('\n').trim();
      if (restored) {
        recoverDraft(sessionId, restored);
        if (activeIdRef.current === sessionId) composerRef.current?.focus();
      }
    } catch (error) {
      setBanner({ level: 'error', text: errorText(error) });
    }
  }, [recoverDraft]);

  const openBotTask = useCallback((link: BotTaskLink) => {
    setBanner(null);
    setTaskLink({ ...link, fromBotHome: botDraft });
    setPage(link.view);
  }, [botDraft]);

  // A fresh bot job follows the normal chat startup and cancellation path.
  const submitFromHome = useCallback(
    async (original: string) => {
      const mention = botMention(original);
      const toBot = botDraft || mention !== undefined;
      const text = mention ?? original;
      const trimmed = text.trim();
      if (!toBot && activeIdRef.current !== null) return;
      if (toBot && !bot?.enabled) {
        setBanner({ level: 'warn', text: locale === 'zh' ? '请先在智能体设置中启用 Pi。' : 'Enable Pi in Bot settings first.' });
        return;
      }
      const capturedDraftImages = draftImagesRef.current;
      const attachments = stripDraftImages(capturedDraftImages);
      if (!trimmed && !attachments) {
        if (!botDraft && toBot) {
          clearDraft(draftId);
          setBotFolder(sessionsRef.current.find(s => s.id === draftId)?.cwd || homeCwd || undefined);
          openPage('bot');
        }
        return;
      }
      const api = getPi();
      if (typeof api.createSession !== 'function') return;

      const isProjectChat = !toBot && Boolean(homeCwd);
      const current = sessionsRef.current.find(s => s.id === activeIdRef.current);
      const cwd = (botDraft ? botFolder || bot?.cwd : toBot ? current?.cwd || homeCwd || bot?.cwd : homeCwd) || runtimeInfo?.homeDir || '';
      const schedule = toBot && !attachments && scheduleDraft(trimmed);
      if (schedule) {
        openBotTask({ view: 'schedule', cwd, ...schedule, sourceDraft: { id: draftId, text: original } });
        return;
      }
      const botId = toBot ? 'pi' as const : undefined;
      const model = !botDraft && current ? current.model : homeModel;
      const thinking = !botDraft && current ? current.thinking : homeThinking;
      if (toBot) {
        setPage(null);
        setBotPanelOpen(widePanel());
        setRightRailOpen(false);
        setActiveContent(null);
        setDiffOpen(false);
      }

      const now = Date.now();
      const tempId = `optimistic-${now}-${pendingSeqRef.current}`;
      pendingSeqRef.current += 1;
      const pendingId = `pending-${pendingSeqRef.current}`;

      const optimisticMeta: SessionMeta = {
        id: tempId,
        cwd,
        name: dictRef.current.generatingTitle,
        createdAt: now,
        lastActiveAt: now,
        model, thinking, botId,
        live: true,
        status: 'running',
        titleGenerating: true,
      };

      if (isProjectChat && cwd) rememberFolder(cwd);
      setSessions((prev) => [optimisticMeta, ...prev]);
      setTranscripts((prev) => ({ ...prev, [tempId]: EMPTY_ITEMS }));
      setPending((prev) => ({
        ...prev,
        [tempId]: [{ id: pendingId, text: trimmed, images: attachments }],
      }));
      setRunningSince((prev) => ({ ...prev, [tempId]: now }));
      navigateTo(tempId);
      clearDraft(draftId);
      creations.current.set(tempId, () => {
        creations.current.delete(tempId);
        setSessions((prev) => prev.filter((s) => s.id !== tempId));
        setPending((prev) => omitKey(prev, tempId));
        setTranscripts((prev) => omitKey(prev, tempId));
        setRunningSince((prev) => omitKey(prev, tempId));
        if (activeIdRef.current === tempId && draftId && !botDraft) {
          dispatchNav({ type: 'step', by: -1 });
        }
        dispatchNav({ type: 'remove', id: tempId });
        recoverDraft(draftId, original, capturedDraftImages);
        if (botDraft && activeIdRef.current === tempId) setPage('bot');
      });
      setBanner(null);

      try {
        const raw = await api.createSession({
          cwd,
          model, thinking, botId,
        });
        if (!creations.current.has(tempId)) {
          // Stop was pressed during startup. Never submit the cancelled prompt.
          await api.closeSession?.(raw.id);
          return;
        }
        const meta = normalizeMeta(
          { ...raw, status: 'running', lastActiveAt: now, titleGenerating: true },
          raw.id,
        );
        creations.current.delete(tempId);
        loadedTranscripts.current.add(meta.id);
        loadedModels.current.delete(meta.id);

        // Atomically swap optimistic tempId -> real session id
        setSessions((prev) => {
          const withoutBoth = prev.filter((s) => s.id !== tempId && s.id !== meta.id);
          return [meta, ...withoutBoth];
        });
        setTranscripts((prev) => {
          const next = { ...prev, [meta.id]: prev[meta.id] ?? prev[tempId] ?? EMPTY_ITEMS };
          delete next[tempId];
          return next;
        });
        setPending((prev) => {
          const carried = prev[tempId] ?? [{ id: pendingId, text: trimmed, images: attachments }];
          const next = { ...prev, [meta.id]: carried };
          delete next[tempId];
          return next;
        });
        setRunningSince((prev) => {
          const next = { ...prev, [meta.id]: prev[tempId] ?? now };
          delete next[tempId];
          return next;
        });
        dispatchNav({ type: 'replace', id: tempId, nextId: meta.id });
        await sendMessageToSession(meta.id, text, capturedDraftImages, pendingId);
      } catch (error) {
        const rollBack = creations.current.get(tempId);
        if (!rollBack) return;
        rollBack();
        setBanner({ level: 'error', text: dictRef.current.errCreateSession(errorText(error)) });
      }
    },
    [botDraft, bot, botFolder, draftId, openPage, locale, openBotTask, clearDraft, recoverDraft, homeCwd, homeModel, homeThinking, navigateTo, rememberFolder, runtimeInfo?.homeDir, sendMessageToSession],
  );

  const abortTurn = useCallback(async () => {
    const sessionId = activeIdRef.current;
    if (sessionId && creations.current.has(sessionId)) {
      creations.current.get(sessionId)?.();
      return;
    }
    const api = getPi();
    if (!sessionId || sessionId.startsWith('optimistic-') || typeof api.abort !== 'function') return;
    try {
      const queue = queues[sessionId];
      if (queue && (queue.steering.length || queue.followUp.length) && api.clearQueue) {
        const cleared = await api.clearQueue(sessionId).catch(() => EMPTY_QUEUE);
        const restored = [...cleared.steering, ...cleared.followUp].join('\n').trim();
        if (restored) {
          recoverDraft(sessionId, restored);
        }
        setQueues((prev) => ({ ...prev, [sessionId]: EMPTY_QUEUE }));
      }
      await api.abort(sessionId);
      setPending((prev) => (prev[sessionId]?.length ? { ...prev, [sessionId]: [] } : prev));
      setSessions((prev) =>
        prev.map((s) => (s.id === sessionId && s.status === 'running' ? { ...s, status: 'idle' } : s)),
      );
      setTranscripts((prev) =>
        prev[sessionId] ? { ...prev, [sessionId]: finalizeStreaming(prev[sessionId]) } : prev,
      );
    } catch (error) {
      setBanner({ level: 'error', text: dictRef.current.errAbort(errorText(error)) });
    }
  }, [queues, recoverDraft]);

  const renameSession = useCallback(async (id: string, name: string) => {
    const api = getPi();
    if (id.startsWith('optimistic-') || typeof api.renameSession !== 'function') return;
    try {
      const updated = await api.renameSession(id, name);
      setSessions((prev) => prev.map((s) => (s.id === id ? normalizeMeta(updated, id, s) : s)));
    } catch (error) {
      setBanner({ level: 'error', text: dictRef.current.errRenameSession(errorText(error)) });
    }
  }, []);

  const deleteSession = useCallback(async (id: string) => {
    const api = getPi();
    const target = sessionsRef.current.find((s) => s.id === id);
    if (!target || !api.deleteSession || id.startsWith('optimistic-')) return;
    if (!window.confirm(dictRef.current.deleteChatConfirm(target.name || basename(target.cwd)))) return;
    try {
      await api.deleteSession(id);
      clearDraft(id);
      setPromptErrors((prev) => omitKey(prev, id));
      setTranscripts((prev) => omitKey(prev, id));
      setPending((prev) => omitKey(prev, id));
      setQueues((prev) => omitKey(prev, id));
      setRunningSince((prev) => omitKey(prev, id));
      setTelemetry((prev) => omitKey(prev, id));
      setModelMenus((prev) => omitKey(prev, id));
      setExtStatusBySession((prev) => omitKey(prev, id));
      setExtWidgetsBySession((prev) => omitKey(prev, id));
      setExtUiQueue((prev) => prev.filter((req) => req.sessionId !== id));
      setSessions((prev) => prev.filter((s) => s.id !== id));
      setPinnedEntries((prev) => {
        const next = prev.filter(
          (p) => !(p.kind === 'session' && p.id === id) && !(p.kind === 'generated' && p.id.startsWith(`${id}:`)),
        );
        if (next.length !== prev.length) savePinnedEntries(next);
        return next;
      });
      setGeneratedBySession((prev) => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      setActiveContent((cur) => (cur?.sessionId === id ? null : cur));
      setSuggestions((prev) => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      dispatchNav({ type: 'remove', id });
      loadedTranscripts.current.delete(id);
      loadedModels.current.delete(id);
      loadedStats.current.delete(id);
    } catch (error) {
      setBanner({ level: 'error', text: dictRef.current.errDeleteSession(errorText(error)) });
    }
  }, [clearDraft]);

  const compactSession = useCallback(async () => {
    const sessionId = activeIdRef.current;
    const api = getPi();
    if (!sessionId || sessionId.startsWith('optimistic-') || typeof api.compact !== 'function') return;
    try {
      await api.compact(sessionId);
      void refreshStats(sessionId);
    } catch (error) {
      setBanner({ level: 'error', text: dictRef.current.errCompact(errorText(error)) });
    }
  }, [refreshStats]);

  const openEditor = useCallback((cwd: string) => {
    void getPi().openInEditor?.(cwd, editorCmdRef.current).catch((error) => {
      setBanner({ level: 'error', text: dictRef.current.errOpenEditor(errorText(error)) });
    });
  }, []);

  const openExplorer = useCallback((cwd: string) => {
    void getPi().openInExplorer?.(cwd).catch((error) => {
      setBanner({ level: 'error', text: dictRef.current.errOpenFolder(errorText(error)) });
    });
  }, []);

  const toggleRail = useCallback(() => setRailOpen((v) => !v), []);
  const toggleSearch = useCallback(() => {
    setSearchOpen((v) => !v);
    setSearchQuery('');
  }, []);
  const openSettings = useCallback(() => setSettingsOpen(true), []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const openPackages = useCallback(() => setPage('packages'), []);
  const returnToChat = useCallback(() => {
    setPage(taskLink?.fromBotHome && (page === 'board' || page === 'schedule') ? 'bot' : null);
    setTaskLink(undefined);
  }, [taskLink, page]);

  const refreshDiff = useCallback(async (cwd?: string | null) => {
    if (!cwd) return;
    const api = getPi();
    if (typeof api.getWorkspaceDiff !== 'function') return;
    setDiffLoading(true);
    try {
      const res = await api.getWorkspaceDiff(cwd);
      setDiffByCwd((prev) => ({ ...prev, [cwd]: res }));
    } catch {
      /* ignore */
    } finally {
      setDiffLoading(false);
    }
  }, []);

  const loadCommands = useCallback(async (sessionId?: string | null, cwd?: string | null) => {
    const api = getPi();
    if (typeof api.listCommands !== 'function') return;
    try {
      const id = sessionId && !sessionId.startsWith('optimistic-') ? sessionId : undefined;
      const request = ++commandRequest.current;
      const list = await api.listCommands(id, cwd || undefined);
      if (request !== commandRequest.current || activeIdRef.current !== (sessionId ?? null)) return;
      setCommands(Array.isArray(list) ? list : []);
    } catch {
      /* ignore */
    }
  }, []);

  const loadWorkspaceFiles = useCallback(async (cwd?: string | null) => {
    if (!cwd) return;
    const api = getPi();
    if (typeof api.listWorkspaceFiles !== 'function') return;
    try {
      const list = await api.listWorkspaceFiles(cwd);
      setWorkspaceFilesByCwd((prev) => ({ ...prev, [cwd]: Array.isArray(list) ? list : [] }));
    } catch {
      /* ignore */
    }
  }, []);

  const handleOpenTree = useCallback(async () => {
    const sessionId = activeIdRef.current;
    if (!sessionId || sessionId.startsWith('optimistic-')) return;
    const api = getPi();
    if (typeof api.getSessionTree !== 'function') return;
    setTreeOpen(true);
    setTreeLoading(true);
    try {
      const res = await api.getSessionTree(sessionId);
      setTreeData(res);
    } catch (error) {
      setBanner({ level: 'error', text: errorText(error) });
    } finally {
      setTreeLoading(false);
    }
  }, []);

  const handleEditAndResend = useCallback(async (payload: EditResendPayload) => {
    const sessionId = activeIdRef.current;
    const trimmed = payload.text.trim();
    if (!sessionId || sessionId.startsWith('optimistic-')) return;
    if (!trimmed && (!payload.images || payload.images.length === 0)) return;
    const api = getPi();
    if (typeof api.editAndResend !== 'function') return;

    setBanner(null);
    setSuggestions((prev) => {
      if (!(sessionId in prev)) return prev;
      const next = { ...prev };
      delete next[sessionId];
      return next;
    });
    setRunningSince((prev) => ({ ...prev, [sessionId]: Date.now() }));
    setSessions((prev) =>
      prev.map((s) =>
        s.id === sessionId
          ? { ...s, status: 'running', lastActiveAt: Date.now(), error: undefined }
          : s,
      ),
    );
    try {
      const res = await api.editAndResend(sessionId, {
        entryId: payload.entryId,
        userIndex: payload.userIndex,
        text: trimmed,
        images: payload.images,
      });
      if (res?.meta) {
        setSessions((prev) =>
          prev.map((s) => (s.id === sessionId ? normalizeMeta(res.meta, sessionId, s) : s)),
        );
      }
    } catch (error) {
      setSessions((prev) =>
        prev.map((s) =>
          s.id === sessionId && s.status === 'running' ? { ...s, status: 'idle' } : s,
        ),
      );
      setBanner({ level: 'error', text: dictRef.current.errPrompt(errorText(error)) });
    }
  }, []);

  const handleForkFromEntry = useCallback(
    async (entryId: string) => {
      const sessionId = activeIdRef.current;
      if (!sessionId || sessionId.startsWith('optimistic-')) return;
      const api = getPi();
      if (typeof api.forkSession !== 'function') return;
      setTreeBusy(true);
      try {
        const res = await api.forkSession(sessionId, entryId);
        if (!res.cancelled) {
          setTreeOpen(false);
          await refreshSessions();
          const fresh = await api.getTranscript?.(sessionId);
          if (Array.isArray(fresh)) {
            const items = fresh
              .map((entry) => normalizeItem(entry, nextLocalSeq))
              .filter((entry): entry is TranscriptItem => entry !== null);
            setTranscripts((prev) => ({ ...prev, [sessionId]: items }));
          }
          if (res.text) recoverDraft(sessionId, res.text);
          setBanner({ level: 'info', text: dictRef.current.branchForkedHint });
          window.requestAnimationFrame(() => composerRef.current?.focus());
        }
      } catch (error) {
        setBanner({ level: 'error', text: errorText(error) });
      } finally {
        setTreeBusy(false);
      }
    },
    [nextLocalSeq, refreshSessions, recoverDraft],
  );

  const handleCloneBranch = useCallback(async () => {
    const sessionId = activeIdRef.current;
    if (!sessionId || sessionId.startsWith('optimistic-')) return;
    const api = getPi();
    if (typeof api.cloneSession !== 'function') return;
    setTreeBusy(true);
    try {
      const res = await api.cloneSession(sessionId);
      if (!res.cancelled) {
        setTreeOpen(false);
        await refreshSessions();
      }
    } catch (error) {
      setBanner({ level: 'error', text: errorText(error) });
    } finally {
      setTreeBusy(false);
    }
  }, [refreshSessions]);

  const handleRunBash = useCallback(async (command: string) => {
    const sessionId = activeIdRef.current;
    if (!sessionId || sessionId.startsWith('optimistic-')) return;
    const api = getPi();
    if (typeof api.runBash !== 'function') return;
    try {
      await api.runBash(sessionId, command);
    } catch (error) {
      updateDraft(sessionId, (current) => current.text || current.images.length
        ? current : { ...current, text: `!${command}` });
      setBanner({ level: 'error', text: errorText(error) });
    }
  }, [updateDraft]);

  const handleExport = useCallback(async (format: 'html' | 'markdown') => {
    const sessionId = activeIdRef.current;
    if (!sessionId || sessionId.startsWith('optimistic-')) return;
    const api = getPi();
    if (typeof api.exportSession !== 'function') return;
    try {
      const res = await api.exportSession(sessionId, format);
      if (res.path && !res.cancelled) {
        setBanner({ level: 'info', text: dictRef.current.exportedOk(res.path) });
      }
    } catch (error) {
      setBanner({ level: 'error', text: errorText(error) });
    }
  }, []);

  const handleRespondExtensionUi = useCallback(
    async (response: ExtensionUiResponsePayload) => {
      const current = request;
      if (!current || response.id !== current.id) return;
      try {
        await getPi().respondExtensionUi?.(current.sessionId, response);
        setExtUiQueue(prev => prev.filter(req => req !== current));
      } catch (error) {
        setBanner({ level: 'error', text: errorText(error) });
      }
    },
    [request],
  );

  const handleStudioCommand = useCallback(
    (name: string) => {
      switch (name) {
        case 'packages':
          setPage('packages');
          break;
        case 'diff':
          setActiveContent(null);
          setDiffOpen((v) => !v);
          break;
        case 'tree':
          void handleOpenTree();
          break;
        case 'compact':
          void compactSession();
          break;
        case 'export':
          void handleExport('markdown');
          break;
        case 'new':
          goNewChat();
          break;
        default:
          break;
      }
    },
    [compactSession, goNewChat, handleExport, handleOpenTree],
  );
  const handleAddWorkspace = useCallback(() => void addWorkspace(), [addWorkspace]);
  const handleRenameSession = useCallback(
    (id: string, name: string) => void renameSession(id, name),
    [renameSession],
  );
  const handleDeleteSession = useCallback(
    (id: string) => void deleteSession(id),
    [deleteSession],
  );
  const handleCompact = useCallback(() => void compactSession(), [compactSession]);
  const handleSend = useCallback((text: string) => {
    const session = sessionsRef.current.find(s => s.id === activeIdRef.current);
    if (!session?.botId && botMention(text) !== undefined) {
      void submitFromHome(text);
      return;
    }
    const suggestion = session?.botId && !draftImagesRef.current.length && scheduleDraft(text);
    if (suggestion) openBotTask({view:'schedule', cwd:session.cwd, ...suggestion, sourceDraft:{id:session.id, text}});
    else void sendMessage(text);
  }, [sendMessage, submitFromHome, openBotTask]);
  const handleSteer = useCallback((text: string) => void queueMessage('steer', text), [queueMessage]);
  const handleFollowUp = useCallback((text: string) => void queueMessage('followUp', text), [queueMessage]);
  const handleClearQueue = useCallback(() => void clearQueue(), [clearQueue]);
  const handleAbort = useCallback(() => void abortTurn(), [abortTurn]);
  const handleSelectModel = useCallback((m: string) => void selectModel(m), [selectModel]);
  const handleSelectThinking = useCallback(
    (lvl: string) => void selectThinking(lvl),
    [selectThinking],
  );
  const handleRefreshActiveStats = useCallback(() => {
    if (activeIdRef.current && !activeIdRef.current.startsWith('optimistic-')) {
      void refreshStats(activeIdRef.current);
    }
  }, [refreshStats]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeId) ?? null,
    [sessions, activeId],
  );
  const activeCwd = activeSession?.cwd || homeCwd || null;
  const scopeCwd = botDraft ? botFolder || bot?.cwd : activeCwd;
  const projectCwd = scopeCwd && normalizeCwdKey(scopeCwd) !== homeDirKey ? scopeCwd : null;
  const newInScope = useCallback(() => {
    if (projectCwd) handleNewChatInProject(projectCwd);
    else goNewChat();
  }, [projectCwd, handleNewChatInProject, goNewChat]);
  const activeDiff = activeCwd ? diffByCwd[activeCwd] ?? null : null;
  const activeWorkspaceFiles = activeCwd ? workspaceFilesByCwd[activeCwd] : undefined;
  const activeExtStatus = useMemo(
    () => (activeId && extStatusBySession[activeId] ? Object.values(extStatusBySession[activeId]) : []),
    [activeId, extStatusBySession],
  );
  const activeExtWidgets = useMemo(
    () =>
      activeId && extWidgetsBySession[activeId]
        ? Object.values(extWidgetsBySession[activeId]).flat()
        : [],
    [activeId, extWidgetsBySession],
  );

  useEffect(() => {
    if (!activeCwd || (!activeSession && !rightRailOpen && !diffOpen)) return;
    void refreshDiff(activeCwd);
  }, [activeCwd, activeSession?.id, rightRailOpen, diffOpen, refreshDiff]);

  const handleToggleDiff = useCallback(() => {
    if (!diffOpen) {
      setActiveContent(null);
    }
    setDiffOpen(!diffOpen);
  }, [diffOpen]);

  const handleSelectSession = useCallback(
    (id: string) => {
      setPage(null);
      setSearchOpen(false);
      setSearchQuery('');
      setActiveContent(null);
      navigateTo(id);
      window.requestAnimationFrame(() => composerRef.current?.focus());
    },
    [navigateTo],
  );

  const openTaskSession = useCallback(async (id: string, file?: string) => {
    const match = (session: SessionMeta) => session.id === id || Boolean(file && session.sessionFile &&
      normalizeCwdKey(session.sessionFile) === normalizeCwdKey(file));
    const existing = sessionsRef.current.find(match);
    if (existing) return handleSelectSession(existing.id);
    try {
      const fresh = await getPi().listSessions?.() ?? [];
      const target = fresh.find(match);
      applySessionList(fresh);
      if (target) return handleSelectSession(target.id);
      setBanner({ level: 'warn', text: dictRef.current === MESSAGES.zh
        ? '此任务的对话已不存在，仍可在任务中查看运行结果。'
        : 'The chat is no longer available. You can still review the result in the task.' });
    } catch (error) {
      setBanner({ level: 'error', text: dictRef.current.errLoadSessions(errorText(error)) });
    }
  }, [applySessionList, handleSelectSession]);

  const handleOpenGenerated = useCallback(
    (item: GeneratedContentItem) => {
      setPage(null);
      setDiffOpen(false);
      navigateTo(item.sessionId);
      setActiveContent(item);
    },
    [navigateTo],
  );

  const handlePreviewSnippet = useCallback((payload: PreviewSnippetPayload) => {
    const sessionId = activeIdRef.current;
    if (!sessionId) return;
    const session = sessionsRef.current.find((s) => s.id === sessionId);
    const id = `${sessionId}:snippet:${payload.kind}:${payload.title.slice(0, 24)}:${payload.content.length}`;
    const item: GeneratedContentItem = {
      id,
      sessionId,
      cwd: session?.cwd ?? '',
      kind: payload.kind,
      title: payload.title,
      createdAt: Date.now(),
      content: payload.content,
      language: payload.language,
    };
    setDiffOpen(false);
    setActiveContent(item);
    setGeneratedBySession((prev) => {
      const list = prev[sessionId] ?? [];
      if (list.some((x) => x.id === id)) return prev;
      return { ...prev, [sessionId]: [...list, item].slice(-6) };
    });
  }, []);

  const handleRequestFiles = useCallback(() => {
    if (activeCwd) void loadWorkspaceFiles(activeCwd);
  }, [activeCwd, loadWorkspaceFiles]);

  useEffect(() => {
    commandRequest.current++;
    setCommands([]);
  }, [activeId, activeCwd]);

  const handleRequestCommands = useCallback(() => {
    void loadCommands(activeIdRef.current, activeCwd);
  }, [activeCwd, loadCommands]);

  const handleReviewDiffWithAi = useCallback((diff: WorkspaceDiffResult) => {
    const fileList = diff.files
      .slice(0, 12)
      .map((f) => `@${f.path} (${f.status}, +${f.additions}/-${f.deletions})`)
      .join('\n');
    const promptText = dictRef.current.reviewDiffPrompt(fileList);
    setDiffOpen(false);
    const id = activeIdRef.current;
    recoverDraft(id, promptText);
    window.requestAnimationFrame(() => (id ? composerRef : homeComposerRef).current?.focus());
  }, [recoverDraft]);
  const handleAcceptSuggestion = useCallback((text: string) => {
    const sessionId = activeIdRef.current;
    setText(sessionId, text);
    if (sessionId) {
      setSuggestions((prev) => {
        if (!(sessionId in prev)) return prev;
        const next = { ...prev };
        delete next[sessionId];
        return next;
      });
    }
  }, [setText]);

  const handleDismissSuggestion = useCallback(() => {
    const sessionId = activeIdRef.current;
    if (!sessionId) return;
    setSuggestions((prev) => {
      if (!(sessionId in prev)) return prev;
      const next = { ...prev };
      delete next[sessionId];
      return next;
    });
  }, []);

  const activeItems = activeId ? transcripts[activeId] ?? EMPTY_ITEMS : EMPTY_ITEMS;
  const promptError = activeId ? promptErrors[activeId] : undefined;
  const lastItem = activeItems.at(-1);
  const hasErrorNotice = lastItem?.kind === 'notice' && lastItem.level === 'error';
  const activePending = activeId ? pending[activeId] ?? EMPTY_PENDING : EMPTY_PENDING;
  const activeQueue = activeId ? queues[activeId] ?? EMPTY_QUEUE : EMPTY_QUEUE;
  const activeTelemetry = activeId ? telemetry[activeId] : undefined;
  const creating = Boolean(activeId?.startsWith('optimistic-'));
  const running = activeSession?.status === 'running' || creating || activePending.length > 0;
  const loading = Boolean(activeId && !creating && !loadedTranscripts.current.has(activeId) && !activeItems.length);
  const failedLoad = loadError && loadError.id === activeId ? loadError.message : null;
  const activeSuggestion = activeId && !running ? suggestions[activeId] ?? null : null;

  // Keep generated pages/slides/docs synced whenever the active session finishes a turn or loads its transcript
  useEffect(() => {
    if (!activeSession || running || activeItems.length === 0) return;
    const extracted = extractGeneratedFromTranscript(activeSession, activeItems);
    if (extracted.length === 0) return;
    setGeneratedBySession((prev) => {
      const existing = prev[activeSession.id] ?? [];
      const same =
        existing.length === extracted.length &&
        existing.every(
          (e, i) =>
            e.id === extracted[i].id &&
            e.title === extracted[i].title &&
            e.content === extracted[i].content,
        );
      if (same) return prev;
      return { ...prev, [activeSession.id]: extracted };
    });
    // Hydrate activeContent if user opened a disk-indexed generated item before its transcript loaded
    setActiveContent((cur) => {
      if (!cur || cur.sessionId !== activeSession.id || cur.content) return cur;
      const exact =
        extracted.find((e) => e.id === cur.id) ??
        extracted.find((e) => e.title === cur.title && e.kind === cur.kind);
      return exact ?? cur;
    });
  }, [activeSession, activeItems, running]);

  const allGeneratedItems = useMemo<GeneratedContentItem[]>(() => {
    const byId = new Map<string, GeneratedContentItem>();
    for (const s of sessions) {
      if (s.artifacts) {
        for (const art of s.artifacts) byId.set(art.id, art);
      }
    }
    for (const list of Object.values(generatedBySession)) {
      for (const art of list) byId.set(art.id, art);
    }
    return [...byId.values()].sort((a, b) => b.createdAt - a.createdAt);
  }, [sessions, generatedBySession]);

  const totalCostAllSessions = useMemo(() => {
    let total = 0;
    for (const entry of Object.values(telemetry)) {
      if (entry.stats?.cost) total += entry.stats.cost;
    }
    return total;
  }, [telemetry]);

  const runningRef = useRef(false);
  useEffect(() => {
    runningRef.current = running;
  }, [running]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || modalsOpenRef.current || document.querySelector('dialog[open]')) return;
      const modifier = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (modifier && key === 'n') {
        event.preventDefault();
        if (!railOpen) newInScope();
        else goNewChat();
        return;
      }
      if (modifier && key === 'b') {
        event.preventDefault();
        setRailOpen((v) => !v);
        return;
      }
      if (modifier && key === 'k') {
        event.preventDefault();
        setRailOpen(true);
        if (railOpen || !searchOpen) toggleSearch();
        return;
      }
      if (page) return;
      if (event.altKey && event.key === 'ArrowLeft') {
        event.preventDefault();
        goBackHistory();
        return;
      }
      if (event.altKey && event.key === 'ArrowRight') {
        event.preventDefault();
        goForwardHistory();
        return;
      }
      if (event.key === 'Escape' && searchOpen && railOpen) {
        event.preventDefault();
        toggleSearch();
        return;
      }
      if (event.key === 'Escape' && (rightRailOpen || activeContent || diffOpen)) {
        event.preventDefault();
        setActiveContent(null);
        setRightRailOpen(false);
        setDiffOpen(false);
        return;
      }
      if (event.key === 'Escape' && runningRef.current && !event.repeat) {
        event.preventDefault();
        void abortTurn();
        return;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goNewChat, newInScope, page, abortTurn, goBackHistory, goForwardHistory, railOpen, searchOpen, toggleSearch, rightRailOpen, activeContent, diffOpen]);

  // Global paste listener so Ctrl+V pastes screenshots/copied image files even if textarea isn't focused yet
  useEffect(() => {
    const onWindowPaste = (event: ClipboardEvent) => {
      if (event.defaultPrevented || modalsOpenRef.current || page || document.querySelector('dialog[open]')) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'TEXTAREA' ||
          target.tagName === 'INPUT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const cd = event.clipboardData;
      const imageFiles: File[] = [];
      if (cd) {
        for (const item of Array.from(cd.items)) {
          if (item.kind === 'file') {
            const file = item.getAsFile();
            if (file && inferImageMime(file)) imageFiles.push(file);
          }
        }
        if (imageFiles.length === 0 && cd.files.length > 0) {
          for (const file of Array.from(cd.files)) {
            if (inferImageMime(file)) imageFiles.push(file);
          }
        }
      }

      if (imageFiles.length) {
        event.preventDefault();
        addDraftImages(imageFiles);
      } else if (!cd?.getData('text/plain')) {
        pasteNativeDraftImage();
      } else return;
      (activeIdRef.current ? composerRef : homeComposerRef).current?.focus();
    };
    window.addEventListener('paste', onWindowPaste);
    return () => window.removeEventListener('paste', onWindowPaste);
  }, [addDraftImages, pasteNativeDraftImage, page]);

  const homeThinkingLevels = useMemo(() => {
    const levels = [...THINKING_FALLBACK];
    const match = globalModelMenu.items.find((model) => {
      const ref = modelRef(model);
      return ref === homeModel || model.id === homeModel || model.name === homeModel;
    });
    const source = match?.thinkingLevels?.length ? [...match.thinkingLevels] : levels;
    if (homeThinking && !source.includes(homeThinking)) {
      source.unshift(homeThinking);
    }
    return source;
  }, [globalModelMenu.items, homeModel, homeThinking]);

  const thinkingLevels = useMemo(() => {
    const levels = [...THINKING_FALLBACK];
    if (!activeSession) return levels;
    const menu = activeId ? modelMenus[activeId] ?? globalModelMenu : undefined;
    const match = menu?.items.find((model) => {
      const ref = modelRef(model);
      return (
        ref === activeSession.model ||
        model.id === activeSession.model ||
        model.name === activeSession.model
      );
    });
    const source = match?.thinkingLevels?.length ? [...match.thinkingLevels] : levels;
    if (activeSession.thinking && !source.includes(activeSession.thinking)) {
      source.unshift(activeSession.thinking);
    }
    return source;
  }, [activeId, activeSession, modelMenus, globalModelMenu]);

  const isMac =
    runtimeInfo?.platform === 'darwin' ||
    (!runtimeInfo && typeof navigator !== 'undefined' && /mac/i.test(navigator.userAgent));

  const appClasses = [
    'app',
    railOpen ? '' : 'rail-collapsed',
    isResizing ? 'is-resizing' : '',
    isMac ? 'platform-mac' : 'has-win-overlay',
  ]
    .filter(Boolean)
    .join(' ');

  const rightSidebarVisible = Boolean(
    activeContent || (activeCwd && diffOpen) || rightRailOpen,
  );

  const closeWorkspace = useCallback(() => {
    setActiveContent(null);
    setDiffOpen(false);
    setRightRailOpen(false);
  }, []);
  const handleToggleRightSidebar = useCallback(() => {
    if (rightSidebarVisible) closeWorkspace();
    else setRightRailOpen(true);
  }, [closeWorkspace, rightSidebarVisible]);

  const showBot = botDraft || (!page && activeSession?.botId === 'pi');
  const botCwd = (botDraft ? botFolder : activeSession?.cwd) || bot?.cwd || runtimeInfo?.homeDir || '';
  const requestBotFiles = useCallback(() => void loadWorkspaceFiles(botCwd), [loadWorkspaceFiles, botCwd]);
  const botPanel = showBot && bot && botPanelOpen && (botDraft || !rightSidebarVisible) && (
    <BotPanel inbox={inbox} config={bot} zh={locale === 'zh'} cwd={botCwd}
      current={botDraft ? undefined : activeSession?.id} sessions={sessions} requests={botRequests}
      onConfig={config => { if (bot.cwd !== config.cwd) setBotFolder(undefined); setBot(config); }}
      onTask={openBotTask} onClose={() => setBotPanelOpen(false)}
      onChat={id => { handleSelectSession(id); closeWorkspace(); setBotPanelOpen(widePanel()); }}
      onNew={() => { setBotFolder(botCwd); openPage('bot'); homeComposerRef.current?.focus(); }}/>
  );
  const toggleBotPanel = () => {
    closeWorkspace();
    setBotPanelOpen(!botPanel);
  };
  const workspace = rightSidebarVisible && (
    <RightSidebar
      key={activeSession?.id ?? homeCwd ?? 'home'}
      dict={dict}
      activeCwd={activeCwd}
      session={activeSession}
      items={activeItems}
      generatedItems={allGeneratedItems}
      diffSummary={activeDiff}
      diffLoading={diffLoading}
      theme={resolvedTheme}
      activeContent={activeContent}
      diffOpen={diffOpen}
      pinnedEntries={pinnedEntries}
      onTogglePin={(item) => togglePinEntry({ kind: 'generated', id: item.id })}
      onOpenGenerated={handleOpenGenerated}
      onToggleDiff={handleToggleDiff}
      onRefreshDiff={() => activeCwd && void refreshDiff(activeCwd)}
      onReviewDiff={handleReviewDiffWithAi}
      onOpenTree={() => void handleOpenTree()}
      onOpenEditor={openEditor}
      onOpenExplorer={openExplorer}
      onPickFolder={() => void browseFolder()}
      onOpenMedia={() => openPage('media')}
      onClose={closeWorkspace}
      onOverview={() => {
        setRightRailOpen(true);
        setActiveContent(null);
        setDiffOpen(false);
      }}
    />
  );

  return (
    <div className={appClasses}>
      <Sidebar
        width={railWidth}
        visible={railOpen}
        onAddProject={handleAddWorkspace}
        sessions={sessions}
        generatedItems={allGeneratedItems}
        workspaces={workspaces}
        homeDir={runtimeInfo?.homeDir}
        hiddenScopes={hiddenScopes}
        page={page}
        onOpenPage={openPage}
        activeId={page ? null : activeId}
        activeContentId={page ? null : activeContent?.id ?? null}
        runningSince={runningSince}
        searchOpen={searchOpen}
        searchQuery={searchQuery}
        sidebarConfig={sidebarConfig}
        pinnedEntries={pinnedEntries}
        recentsFilter={recentsFilter}
        dict={dict}
        onResizeStart={onResizeStart}
        botPending={botRequests.length + (inbox.state?.items.length ?? 0)}
        onGallery={() => { requestGallery(); openPage('media'); }}
        onSelectSession={handleSelectSession}
        onOpenGenerated={handleOpenGenerated}
        onRenameSession={handleRenameSession}
        onDeleteSession={handleDeleteSession}
        onTogglePin={togglePinEntry}
        onMovePinned={movePinnedEntry}
        onUpdateSidebarConfig={updateSidebarConfig}
        onResetSidebarConfig={resetSidebarConfig}
        onRecentsFilterChange={setRecentsFilter}
        onNewChat={goNewChat}
        onNewChatInProject={handleNewChatInProject}
        onToggleRail={toggleRail}
        onToggleSearch={toggleSearch}
        onSearchChange={setSearchQuery}
        onOpenPackages={openPackages}
        onOpenSettings={openSettings}
      />

      <main className="main" ref={mainRef}>
        <Titlebar
          session={page ? null : activeSession}
          botTools={showBot && bot ? <button className="icon-btn tb-nodrag" type="button" aria-pressed={!!botPanel}
            aria-label={dict.bot} title={dict.bot} onClick={toggleBotPanel}><Bot size={16}/></button> : undefined}
          pageTitle={page === 'media' ? dict.mediaStudio : page === 'bot' ? dict.bot : undefined}
          onReturnChat={page && page !== 'media' && page !== 'bot' ? returnToChat : undefined}
          onNewChat={newInScope}
          projectName={projectCwd ? basename(projectCwd) : undefined}
          railOpen={railOpen}
          rightSidebarOpen={rightSidebarVisible}
          canGoBack={!page && canGoBack}
          canGoForward={!page && canGoForward}
          dict={dict}
          onToggleRail={toggleRail}
          onToggleRightSidebar={page || creating ? undefined : handleToggleRightSidebar}
          onGoBack={page ? undefined : goBackHistory}
          onGoForward={page ? undefined : goForwardHistory}
          onRenameSession={handleRenameSession}
          pinned={pinnedEntries.some((p) => p.kind === 'session' && p.id === activeSession?.id)}
          onTogglePin={() => {
            if (activeSession) togglePinEntry({ kind: 'session', id: activeSession.id });
          }}
          onClone={() => void handleCloneBranch()}
          onCompact={handleCompact}
          onExport={(fmt) => void handleExport(fmt)}
          onOpenEditor={openEditor}
          onOpenExplorer={openExplorer}
          onDeleteSession={handleDeleteSession}
        />

        {banner ? (
          <div
            className={`banner banner-${banner.level}`}
            role={banner.level === 'error' ? 'alert' : 'status'}
          >
            <span className="banner-text">{banner.text}</span>
            <button
              type="button"
              className="icon-btn sm"
              onClick={() => setBanner(null)}
              aria-label={dict.dismiss}
            >
              <X size={13} />
            </button>
          </div>
        ) : null}

        {mediaLoaded && (
          <MediaStudio visible={page === 'media'} dict={dict} theme={resolvedTheme} palette={palette} galleryRequest={galleryRequest}
            onAttach={(file) => {
              setPage(null);
              addDraftImages([file]);
              window.requestAnimationFrame(() => (activeId ? composerRef : homeComposerRef).current?.focus());
            }}
          />
        )}
        {page === 'media' ? null : page === 'board' || page === 'schedule' ? (
          <TaskBoard key={page + (taskLink?.id || (taskLink ? '-pi' : ''))} view={page} dict={dict}
            projects={visibleWorkspaces.map(project => project.cwd)}
            initialTaskId={taskLink?.id} botEnabled={bot?.enabled ?? true}
            onCreated={() => {
              const sent = taskLink?.sourceDraft;
              if (sent) updateDraft(sent.id, current => current.text === sent.text ? { ...current, text: '' } : current);
            }}
            initialNewBotTask={!!taskLink && page === 'board' && !taskLink.id}
            initialNewBotSchedule={!!taskLink && page === 'schedule' && !taskLink.id}
            initialPrompt={taskLink?.prompt} initialSchedule={taskLink?.schedule}
            cwd={taskLink?.cwd || activeCwd || runtimeInfo?.homeDir || ''} onOpenSession={openTaskSession} />
        ) : page === 'bot' ? (
          <div className="bot-workspace">
            {bot ? <BotHome config={bot} cwd={botCwd} dict={dict} onFolder={setBotFolder}
              onTask={link => {
                if (draftImages.length) {
                  setBanner({level: 'warn', text: locale === 'zh' ? '任务只支持文字，请移除附件或直接发送给智能体。' :
                    'Tasks accept text only. Remove attachments or send them in chat.'});
                  return;
                }
                const proposal = link.view === 'schedule' ? scheduleDraft(draft) : undefined;
                openBotTask({ ...link, prompt: draft, ...proposal, sourceDraft: { id: draftId, text: draft } });
              }} onPanel={() => setBotPanelOpen(true)}
              composer={<Composer key="bot-home" ref={homeComposerRef} value={draft} images={draftImages}
                onChange={setDraft} onAddImages={addDraftImages} onPasteNativeClipboard={pasteNativeDraftImage}
                onRemoveImage={removeImage} disabled={!bot.enabled} onSend={text => void submitFromHome(text)}
                placeholder={locale === 'zh' ? `给 ${bot.name} 分配任务…` : `Give ${bot.name} a job…`}
                dict={dict} modelValue={homeModel} modelState={globalModelMenu} showModelPicker
                onOpenModels={() => void loadGlobalModels()} onSelectModel={setHomeModel}
                thinkingValue={homeThinking} thinkingLevels={homeThinkingLevels} onSelectThinking={setHomeThinking}
                workspaceFiles={workspaceFilesByCwd[botCwd]} onRequestFiles={requestBotFiles}
                variant="home-card" theme={resolvedTheme} sendKeyMode={prefs.sendKey}/>}/>
              : <div className="bot-loading">{botError ? <><p role="alert">{botError}</p>
                <button className="bot-primary" onClick={() => void reloadBot()}>{locale === 'zh' ? '重试' : 'Retry'}</button></> : '…'}</div>}
            {botPanel}
          </div>
        ) : page === 'packages' ? (
          <PackagesModal
            open
            cwd={activeCwd}
            dict={dict}
            onClose={returnToChat}
            onPackagesChanged={() => void loadCommands(activeIdRef.current, activeCwd)}
          />
        ) : activeSession ? (
          <div className="chat-workspace">
            <div className="chat-column">
              {loading ? (
                <div className="transcript-empty" role={failedLoad ? 'alert' : 'status'}>
                  <p className="empty-hint">{failedLoad ? dict.errTranscript(failedLoad) : dict.loadingChat}</p>
                  {failedLoad ? (
                    <button className="btn-ghost sm" type="button" onClick={retryLoad}>
                      {dict.retryLoad}
                    </button>
                  ) : null}
                </div>
              ) : (
                <Transcript
                  key={activeSession.id}
                  session={activeSession}
                  items={activeItems}
                  pending={activePending}
                  theme={resolvedTheme}
                  sendKeyMode={prefs.sendKey}
                  dict={dict}
                  onForkFromEntry={running ? undefined : handleForkFromEntry}
                  onEditAndResend={running ? undefined : handleEditAndResend}
                  onPreviewSnippet={handlePreviewSnippet}
                />
              )}
              <div className="dock">
                <div className="dock-inner">
                  {promptError && !hasErrorNotice ? (
                    <div className="notice notice-error prompt-error" role="alert">
                      <span>{dict.errPrompt(promptError)}</span>
                      <button className="icon-btn sm" type="button"
                        onClick={() => setPromptErrors((prev) => omitKey(prev, activeSession.id))}
                        aria-label={dict.dismiss}>
                        <X size={13} />
                      </button>
                    </div>
                  ) : null}
                  <Composer
                    key={activeSession.id}
                    ref={composerRef}
                    mentionBot={!activeSession.botId && bot?.enabled}
                    disabled={creating || loading || Boolean(activeSession.botId && bot && !bot.enabled)}
                    value={draft}
                    images={draftImages}
                    onChange={setDraft}
                    onAddImages={addDraftImages}
                    onPasteNativeClipboard={pasteNativeDraftImage}
                    onRemoveImage={removeImage}
                    onSend={handleSend}
                    onRunBash={(cmd) => void handleRunBash(cmd)}
                    onSteer={handleSteer}
                    onFollowUp={handleFollowUp}
                    onClearQueue={handleClearQueue}
                    onAbort={handleAbort}
                    queue={activeQueue}
                    extensionStatus={activeExtStatus}
                    extensionWidgets={activeExtWidgets}
                    running={running}
                    placeholder={
                      activeSession.botId && bot && !bot.enabled ? (locale === 'zh' ? '智能体已停用' : 'Bot disabled') :
                      creating ? dict.composerStarting : loading ? dict.loadingChat :
                        running ? dict.composerRunningPlaceholder : dict.composerPlaceholder
                    }
                    dict={dict}
                    showModelPicker
                    modelValue={activeSession.model}
                    modelState={
                      activeId
                        ? modelMenus[activeId] ??
                          (globalModelMenu.status === 'ready' ? globalModelMenu : undefined)
                        : undefined
                    }
                    onOpenModels={openModelMenu}
                    onSelectModel={handleSelectModel}
                    thinkingValue={activeSession.thinking}
                    thinkingLevels={thinkingLevels}
                    onSelectThinking={handleSelectThinking}
                    commands={commands}
                    workspaceFiles={activeWorkspaceFiles}
                    onRequestFiles={handleRequestFiles}
                    onRequestCommands={handleRequestCommands}
                    onStudioCommand={handleStudioCommand}
                    theme={resolvedTheme}
                    rimGlowEnabled={prefs.composerRimGlow}
                    rimSpeed={prefs.rimSpeed}
                    sendKeyMode={prefs.sendKey}
                    runningSubmitMode={prefs.runningSubmit}
                    suggestion={activeSuggestion}
                    onAcceptSuggestion={handleAcceptSuggestion}
                    onDismissSuggestion={handleDismissSuggestion}
                    bottomSlot={
                      <UsageBar
                        stats={activeTelemetry?.stats ?? null}
                        tokPerSec={activeTelemetry?.lastTokPerSec}
                        avgTokPerSec={activeTelemetry?.avgTokPerSec}
                        totalCostAllSessions={totalCostAllSessions}
                        running={running}
                        dict={dict}
                        onCompact={handleCompact}
                        onRefreshStats={handleRefreshActiveStats}
                      />
                    }
                  />
                </div>
              </div>
            </div>

            {botPanel}
            {workspace}
          </div>
        ) : (
          <div className="home-workspace">
            <HomeView
              mentionBot={bot?.enabled}
              composerRef={homeComposerRef}
              onOpenPage={openPage}
              draft={draft}
              images={draftImages}
              selectedCwd={homeCwd}
              workspaces={visibleWorkspaces}
              modelValue={homeModel}
              modelState={globalModelMenu}
              thinkingValue={homeThinking}
              thinkingLevels={homeThinkingLevels}
              commands={commands}
              workspaceFiles={activeWorkspaceFiles}
              theme={resolvedTheme}
              prefs={prefs}
              dict={dict}
              onDraftChange={setDraft}
              onAddImages={addDraftImages}
              onPasteNativeClipboard={pasteNativeDraftImage}
              onRemoveImage={removeImage}
              onSelectCwd={setHomeCwd}
              onBrowseFolder={() => void browseFolder()}
              onOpenModels={() => void loadGlobalModels()}
              onSelectModel={setHomeModel}
              onSelectThinking={setHomeThinking}
              onRequestFiles={handleRequestFiles}
              onRequestCommands={handleRequestCommands}
              onStudioCommand={handleStudioCommand}
              onSubmit={(text) => void submitFromHome(text)}
            />
            {workspace}
          </div>
        )}
      </main>

      <SettingsModal
        open={settingsOpen}
        themeMode={themeMode}
        locale={locale}
        prefs={prefs}
        runtimeInfo={runtimeInfo}
        globalModels={globalModelMenu.items}
        workspaces={workspaces}
        hiddenScopes={hiddenScopes}
        sessionCount={sessions.length}
        dict={dict}
        onThemeChange={setThemeMode}
        onLocaleChange={setLocale}
        onPrefsChange={updatePrefs}
        onDefaultModelChange={setHomeModel}
        onDefaultThinkingChange={setHomeThinking}
        onToggleHiddenScope={toggleHiddenScope}
        onShowAllScopes={showAllScopes}
        onAddWorkspace={handleAddWorkspace}
        onRefreshSessions={refreshSessions}
        appearance={appearance}
        onAppearanceChange={setAppearance}
        onOpenPackages={openPackages}
        onClose={closeSettings}
      />

      <BranchTreeModal
        open={treeOpen}
        tree={treeData}
        loading={treeLoading}
        busy={treeBusy}
        dict={dict}
        onClose={() => setTreeOpen(false)}
        onFork={(entryId) => void handleForkFromEntry(entryId)}
        onClone={() => void handleCloneBranch()}
      />

      <ExtensionUiModal
        request={request ?? null}
        dict={dict}
        onRespond={(res) => void handleRespondExtensionUi(res)}
      />
    </div>
  );
}
