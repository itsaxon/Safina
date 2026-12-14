import { DEFAULT_APP_PREFS, DEFAULT_SIDEBAR_CONFIG } from './ui-types';
import type { AppPrefs, PinnedEntry, SidebarConfig, SidebarNavItemId, SidebarSectionId } from './ui-types';
import { isRecord } from './utils';

const VALID_SECTIONS: SidebarSectionId[] = ['nav', 'pinned', 'projects', 'sessions'];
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
        if (!rawNavOrder.includes('video') && rawNavOrder.includes('media')) {
          rawNavOrder.splice(rawNavOrder.indexOf('media') + 1, 0, 'video');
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
            video: visNav.video !== false,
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
          ...(typeof parsed.composerRimGlow === 'boolean'
            ? { composerRimGlow: parsed.composerRimGlow }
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
