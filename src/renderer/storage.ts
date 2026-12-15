import { DEFAULT_APP_PREFS, DEFAULT_SIDEBAR_CONFIG } from './ui-types';
import type { AppPrefs, PinnedEntry, SidebarConfig, SidebarNavItemId } from './ui-types';
import { isRecord } from './utils';

const VALID_NAV_ITEMS = DEFAULT_SIDEBAR_CONFIG.navOrder;

export const WORKSPACES_KEY = 'safine:workspaces';
export const HIDDEN_SCOPES_KEY = 'safine:hidden-workspaces';
export const RAIL_WIDTH_KEY = 'safine:rail-width-v2';
export const PREFS_KEY = 'safine:prefs-v2';
export const SIDEBAR_CONFIG_KEY = 'safine:sidebar-config-v3';
export const PINNED_KEY = 'safine:pinned-v1';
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
        const navOrder: SidebarNavItemId[] = [
          ...new Set([...rawNavOrder, ...DEFAULT_SIDEBAR_CONFIG.navOrder]),
        ];

        const visNav = isRecord(parsed.visibleNavItems) ? parsed.visibleNavItems : {};

        return {
          navOrder,
          visibleNavItems: {
            board:
              typeof visNav.board === 'boolean'
                ? visNav.board
                : DEFAULT_SIDEBAR_CONFIG.visibleNavItems.board,
            schedule:
              typeof visNav.schedule === 'boolean'
                ? visNav.schedule
                : DEFAULT_SIDEBAR_CONFIG.visibleNavItems.schedule,
            media:
              typeof visNav.media === 'boolean'
                ? visNav.media
                : DEFAULT_SIDEBAR_CONFIG.visibleNavItems.media,
            video:
              typeof visNav.video === 'boolean'
                ? visNav.video
                : DEFAULT_SIDEBAR_CONFIG.visibleNavItems.video,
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
