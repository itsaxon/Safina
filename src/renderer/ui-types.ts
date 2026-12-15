import type { ImageAttachment, PiModelInfo, PiRuntimeSource, SessionStats } from '@shared/types';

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
  piSource?: PiRuntimeSource;
  platform: string;
  homeDir?: string;
  defaultWorkspaceDir?: string;
  fullscreen?: boolean;
};

export type SessionTelemetry = {
  stats: SessionStats | null;
  lastTokPerSec?: number;
  avgTokPerSec?: number;
};

export type ChatFontSize = 'compact' | 'standard' | 'relaxed';
export type SendKeyMode = 'enter' | 'ctrl-enter';
export type RunningSubmitMode = 'steer' | 'follow-up';

export type AppPrefs = {
  chatFontSize: ChatFontSize;
  sendKey: SendKeyMode;
  runningSubmit: RunningSubmitMode;
  editorCmd: string;
  prewarmEnabled: boolean;
  desktopNotify: boolean;
};

export const DEFAULT_APP_PREFS: AppPrefs = {
  chatFontSize: 'standard',
  sendKey: 'enter',
  runningSubmit: 'steer',
  editorCmd: 'code',
  prewarmEnabled: true,
  desktopNotify: true,
};

export type SidebarSectionId = 'nav' | 'pinned' | 'projects' | 'sessions';
export type StudioPage = 'board' | 'schedule' | 'media' | 'video';
export type SidebarNavItemId = 'packages' | 'more' | StudioPage;
export type RecentsFilter = 'all' | 'chats' | 'generated';

export type SidebarConfig = {
  navOrder: SidebarNavItemId[];
  visibleNavItems: Record<SidebarNavItemId, boolean>;
  includeGeneratedInRecents: boolean;
};

export const DEFAULT_SIDEBAR_CONFIG: SidebarConfig = {
  navOrder: ['media', 'video', 'schedule', 'board', 'packages', 'more'],
  visibleNavItems: {
    board: false,
    schedule: false,
    media: true,
    video: false,
    packages: false,
    more: true,
  },
  includeGeneratedInRecents: true,
};

export type PinnedEntry =
  | { kind: 'session'; id: string }
  | { kind: 'generated'; id: string };
