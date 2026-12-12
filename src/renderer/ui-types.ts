import type { ImageAttachment, PiModelInfo, SessionStats } from '@shared/types';

export type ModelMenuState = {
  status: 'idle' | 'loading' | 'ready' | 'error' | 'unavailable';
  items: PiModelInfo[];
  message?: string;
};

export type DraftImage = ImageAttachment & {
  id: string;
  previewUrl: string;
  name?: string;
};

export type PendingMessage = {
  id: string;
  text: string;
  images?: ImageAttachment[];
};

export type BannerMessage = {
  level: 'info' | 'warn' | 'error';
  text: string;
};

export type RuntimeInfo = {
  version: string;
  piVersion?: string;
  piPath?: string;
  platform: string;
  homeDir?: string;
};

export type SessionTelemetry = {
  stats: SessionStats | null;
  lastTokPerSec?: number;
  avgTokPerSec?: number;
};

export type RimSpeed = 'gentle' | 'medium' | 'brisk';
export type ChatFontSize = 'compact' | 'standard' | 'relaxed';
export type SendKeyMode = 'enter' | 'ctrl-enter';
export type RunningSubmitMode = 'steer' | 'follow-up';

export type AppPrefs = {
  homeHeroFx: boolean;
  composerRimGlow: boolean;
  rimSpeed: RimSpeed;
  chatFontSize: ChatFontSize;
  sendKey: SendKeyMode;
  runningSubmit: RunningSubmitMode;
  editorCmd: string;
  prewarmEnabled: boolean;
  desktopNotify: boolean;
};

export const DEFAULT_APP_PREFS: AppPrefs = {
  homeHeroFx: false,
  composerRimGlow: typeof matchMedia !== 'function' || !matchMedia('(prefers-reduced-motion: reduce)').matches,
  rimSpeed: 'gentle',
  chatFontSize: 'standard',
  sendKey: 'enter',
  runningSubmit: 'steer',
  editorCmd: 'code',
  prewarmEnabled: true,
  desktopNotify: true,
};

export type SidebarSectionId = 'nav' | 'pinned' | 'projects' | 'sessions';
export type StudioPage = 'board' | 'schedule' | 'media';
export type SidebarNavItemId = 'newChat' | 'packages' | 'more' | StudioPage;
export type SidebarDensity = 'compact' | 'comfortable';
export type RecentsFilter = 'all' | 'chats' | 'generated';

export type SidebarConfig = {
  sectionOrder: SidebarSectionId[];
  visibleSections: Record<SidebarSectionId, boolean>;
  navOrder: SidebarNavItemId[];
  visibleNavItems: Record<SidebarNavItemId, boolean>;
  includeGeneratedInRecents: boolean;
  recentsLimit: 6 | 10 | 15 | 50;
  density: SidebarDensity;
  showItemBadges: boolean;
  showFooter: boolean;
};

export const DEFAULT_SIDEBAR_CONFIG: SidebarConfig = {
  sectionOrder: ['nav', 'pinned', 'projects', 'sessions'],
  visibleSections: {
    nav: true,
    pinned: true,
    projects: true,
    sessions: true,
  },
  navOrder: ['newChat', 'board', 'schedule', 'media', 'packages', 'more'],
  visibleNavItems: {
    newChat: true,
    board: true,
    schedule: true,
    media: true,
    packages: false,
    more: true,
  },
  includeGeneratedInRecents: true,
  recentsLimit: 10,
  density: 'comfortable',
  showItemBadges: true,
  showFooter: true,
};

export type PinnedEntry =
  | { kind: 'session'; id: string }
  | { kind: 'generated'; id: string };
