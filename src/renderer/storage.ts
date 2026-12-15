import { DEFAULT_APP_PREFS, DEFAULT_SIDEBAR_CONFIG } from './ui-types';
import type { AppPrefs, PinnedEntry, SidebarConfig, SidebarNavItemId } from './ui-types';
import { isRecord } from './utils';

const VALID_NAV_ITEMS = DEFAULT_SIDEBAR_CONFIG.navOrder;
const LEGACY_DEFAULT_NAV_ORDER: SidebarNavItemId[] = [
  'board',
  'schedule',
  'media',
  'video',
  'packages',
  'more',
];

export const WORKSPACES_KEY = 'safina:workspaces';
export const HIDDEN_SCOPES_KEY = 'safina:hidden-workspaces';
export const RAIL_WIDTH_KEY = 'safina:rail-width-v2';
export const PREFS_KEY = 'safina:prefs-v2';
export const SIDEBAR_CONFIG_KEY = 'safina:sidebar-config-v3';
export const PINNED_KEY = 'safina:pinned-v1';
export const MIN_RAIL = 212;

export function loadSidebarConfig(): SidebarConfig {
  try {
    const raw = window.localStorage.getItem(SIDEBAR_CONFIG_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isRecord(parsed)) {
        const rawNavOrder = Array.isArray(parsed.navOrder)
          ? parsed.navOrder.filter((s): s is SidebarNavItemId =>
              VALID_NAV_ITEMS.includes(s as SidebarNavItemId),
            )
          : [];
        const visNav = isRecord(parsed.visibleNavItems) ? parsed.visibleNavItems : {};
        const visibleFlag = (id: SidebarNavItemId): boolean =>
          typeof visNav[id] === 'boolean'
            ? (visNav[id] as boolean)
            : DEFAULT_SIDEBAR_CONFIG.visibleNavItems[id];
        const savedVisible: Record<SidebarNavItemId, boolean> = {
          board: visibleFlag('board'),
          schedule: visibleFlag('schedule'),
          media: visibleFlag('media'),
          video: visibleFlag('video'),
          packages: visibleFlag('packages'),
          more: visibleFlag('more'),
        };
        const legacyDefault =
          rawNavOrder.length === LEGACY_DEFAULT_NAV_ORDER.length &&
          rawNavOrder.every((id, index) => id === LEGACY_DEFAULT_NAV_ORDER[index]) &&
          savedVisible.board === false &&
          savedVisible.schedule === false &&
          savedVisible.media === true &&
          savedVisible.video === false &&
          savedVisible.packages === false &&
          savedVisible.more === true;
        if (legacyDefault) {
          return {
            ...DEFAULT_SIDEBAR_CONFIG,
            navOrder: [...DEFAULT_SIDEBAR_CONFIG.navOrder],
            visibleNavItems: { ...DEFAULT_SIDEBAR_CONFIG.visibleNavItems },
          };
        }
        const ordered = [
          ...new Set([...rawNavOrder, ...DEFAULT_SIDEBAR_CONFIG.navOrder]),
        ];
        // More is a fixed entry at the end of the rail; hidden shortcuts belong
        // in its menu instead of being individually configurable.
        const navOrder: SidebarNavItemId[] = [
          ...ordered.filter((id) => id !== 'more'),
          'more',
        ];

        return {
          navOrder,
          visibleNavItems: {
            ...savedVisible,
            more: true,
          },
          includeGeneratedInRecents:
            typeof parsed.includeGeneratedInRecents === 'boolean'
              ? parsed.includeGeneratedInRecents
              : DEFAULT_SIDEBAR_CONFIG.includeGeneratedInRecents,
        };
      }
    }
  } catch {
    /* ignore */
  }
  return {
    ...DEFAULT_SIDEBAR_CONFIG,
    navOrder: [...DEFAULT_SIDEBAR_CONFIG.navOrder],
    visibleNavItems: { ...DEFAULT_SIDEBAR_CONFIG.visibleNavItems },
  };
}

export function saveSidebarConfig(cfg: SidebarConfig): void {
  try {
    window.localStorage.setItem(SIDEBAR_CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    /* ignore */
  }
}

export function loadPinnedEntries(): PinnedEntry[] {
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

export function savePinnedEntries(list: PinnedEntry[]): void {
  try {
    window.localStorage.setItem(PINNED_KEY, JSON.stringify(list.slice(0, 64)));
  } catch {
    /* ignore */
  }
}

export function loadAppPrefs(): AppPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isRecord(parsed)) {
        return {
          ...DEFAULT_APP_PREFS,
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

export function saveAppPrefs(prefs: AppPrefs): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore */
  }
}
export const MAX_RAIL = 360;
export const DEFAULT_RAIL = 232;

export function loadStringArray(key: string): string[] {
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

export function saveStringArray(key: string, list: string[], limit = 64): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(list.slice(0, limit)));
  } catch {
    /* ignore */
  }
}

export function loadRailWidth(): number {
  try {
    const raw = Number(window.localStorage.getItem(RAIL_WIDTH_KEY));
    if (Number.isFinite(raw) && raw >= MIN_RAIL && raw <= MAX_RAIL) return raw;
  } catch {
    /* ignore */
  }
  return DEFAULT_RAIL;
}
