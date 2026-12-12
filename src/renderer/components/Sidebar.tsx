import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { DragEvent as ReactDragEvent, MouseEvent as ReactMouseEvent } from 'react';
import {
  CalendarClock,
  Columns3,
  Images,
  ArrowDown,
  ArrowUp,
  Check,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Globe,
  GripVertical,
  LayoutGrid,
  MessageSquare,
  Package,
  PanelLeft,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Presentation,
  Bot, ChevronRight, Image, WandSparkles,
  RotateCcw,
  Search,
  Settings,
  Shapes,
  SlidersHorizontal,
  SquarePen,
  Trash2,
  X,
} from 'lucide-react';
import type { GeneratedContentItem, GeneratedContentKind, SessionMeta } from '@shared/types';
import type { Dict } from '../i18n';
import SafinaLogo from './SafinaLogo';
import type {
  PinnedEntry,
  RecentsFilter,
  SidebarConfig,
  SidebarNavItemId,
  StudioPage,
  SidebarSectionId,
} from '../ui-types';
import { basename, formatElapsed, normalizeCwdKey } from '../utils';

export type WorkspaceEntry = {
  key: string;
  cwd: string;
  label: string;
  count: number;
};

type FeedEntry =
  | {
      kind: 'session';
      key: string;
      id: string;
      title: string;
      cwd: string;
      timestamp: number;
      session: SessionMeta;
    }
  | {
      kind: 'generated';
      key: string;
      id: string;
      title: string;
      cwd: string;
      timestamp: number;
      artifact: GeneratedContentItem;
    };

/** Isolated 1s timer so running elapsed time NEVER re-renders the entire Sidebar. */
const ElapsedTimer = memo(function ElapsedTimer({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return <span className="thread-meta live num">{formatElapsed(now - startedAt)}</span>;
});

function ContentKindIcon({ kind, size = 13 }: { kind: GeneratedContentKind; size?: number }) {
  switch (kind) {
    case 'page':
      return <Globe size={size} />;
    case 'slides':
      return <Presentation size={size} />;
    case 'diagram':
      return <Shapes size={size} />;
    default:
      return <FileText size={size} />;
  }
}

type SidebarProps = {
  width: number;
  visible: boolean;
  onAddProject(): void;
  sessions: SessionMeta[];
  generatedItems: GeneratedContentItem[];
  workspaces: WorkspaceEntry[];
  homeDir?: string;
  hiddenScopes: string[];
  activeId: string | null;
  activeContentId: string | null;
  runningSince: Record<string, number>;
  searchOpen: boolean;
  searchQuery: string;
  sidebarConfig: SidebarConfig;
  pinnedEntries: PinnedEntry[];
  recentsFilter: RecentsFilter;
  dict: Dict;
  onResizeStart(event: ReactMouseEvent<HTMLDivElement>): void;
  onGallery(): void;
  botPending: number;
  onSelectSession(id: string): void;
  onOpenGenerated(item: GeneratedContentItem): void;
  onRenameSession(id: string, name: string): void;
  onDeleteSession(id: string): void;
  onTogglePin(entry: PinnedEntry): void;
  onMovePinned(index: number, delta: -1 | 1): void;
  onUpdateSidebarConfig(patch: Partial<SidebarConfig>): void;
  onResetSidebarConfig(): void;
  onRecentsFilterChange(filter: RecentsFilter): void;
  onNewChat(): void;
  onNewChatInProject(cwd: string): void;
  onToggleRail(): void;
  onToggleSearch(): void;
  onSearchChange(query: string): void;
  page: StudioPage | 'packages' | null;
  onOpenPage(page: StudioPage): void;
  onOpenPackages(): void;
  onOpenSettings(): void;
};

const Sidebar = memo(function Sidebar({
  width,
  visible,
  onAddProject,
  sessions,
  generatedItems,
  workspaces,
  homeDir,
  hiddenScopes,
  activeId,
  activeContentId,
  runningSince,
  searchOpen,
  searchQuery,
  sidebarConfig,
  pinnedEntries,
  recentsFilter,
  dict,
  onResizeStart,
  onGallery,
  botPending,
  onSelectSession,
  onOpenGenerated,
  onRenameSession,
  onDeleteSession,
  onTogglePin,
  onMovePinned,
  onUpdateSidebarConfig,
  onResetSidebarConfig,
  onRecentsFilterChange,
  onNewChat,
  onNewChatInProject,
  onToggleRail,
  onToggleSearch,
  onSearchChange,
  page,
  onOpenPage,
  onOpenPackages,
  onOpenSettings,
}: SidebarProps) {
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [more, setMore] = useState<{ left: number; top: number } | null>(null);
  const moreExpanded = Boolean(more);
  const moreRef = useRef<HTMLDivElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!more) return;
    const outside = (event: Event) => {
      const el = event.target;
      if (el instanceof Node && !moreRef.current?.contains(el) && !moreButton.current?.contains(el)) setMore(null);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMore(null);
        moreButton.current?.focus();
      }
    };
    const close = () => setMore(null);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', key, true);
    document.addEventListener('scroll', outside, true);
    window.addEventListener('resize', close);
    moreRef.current?.querySelector('button')?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('scroll', outside, true);
      window.removeEventListener('resize', close);
    };
  }, [more]);
  useEffect(() => setMore(null), [visible, page, searchOpen]);
  const [sessionsExpanded, setSessionsExpanded] = useState(false);
  const [collapsedProjects, setCollapsedProjects] = useState<Record<string, boolean>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [dragSectionId, setDragSectionId] = useState<SidebarSectionId | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const customizeRef = useRef<HTMLDivElement | null>(null);

  const hiddenSet = useMemo(() => new Set(hiddenScopes), [hiddenScopes]);
  const homeDirKey = useMemo(() => (homeDir ? normalizeCwdKey(homeDir) : ''), [homeDir]);

  useEffect(() => {
    if (visible && searchOpen) {
      window.requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [visible, searchOpen]);

  useEffect(() => {
    if (editingId) {
      window.requestAnimationFrame(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      });
    }
  }, [editingId]);

  useEffect(() => {
    if (!customizeOpen) return;
    const onDown = (event: MouseEvent) => {
      if (
        customizeRef.current &&
        event.target instanceof Node &&
        !customizeRef.current.contains(event.target)
      ) {
        setCustomizeOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setCustomizeOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [customizeOpen]);

  const sessionMap = useMemo(() => new Map(sessions.map((s) => [s.id, s])), [sessions]);
  const generatedMap = useMemo(
    () => new Map(generatedItems.map((g) => [g.id, g])),
    [generatedItems],
  );
  const pinnedKeySet = useMemo(
    () => new Set(pinnedEntries.map((p) => `${p.kind}:${p.id}`)),
    [pinnedEntries],
  );

  const matchesQuery = (title: string, cwd: string) => {
    const key = cwd ? normalizeCwdKey(cwd) : '';
    if (key && hiddenSet.has(key)) return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      title.toLowerCase().includes(q) ||
      basename(cwd).toLowerCase().includes(q) ||
      cwd.toLowerCase().includes(q)
    );
  };

  // Determine whether a cwd belongs to a user Project (vs "This Computer" general chat)
  const isProjectCwd = (cwd: string): boolean => {
    if (!cwd) return false;
    const key = normalizeCwdKey(cwd);
    if (!key) return false;
    if (homeDirKey && key === homeDirKey) return false;
    return !hiddenSet.has(key);
  };

  const resolvedPinned = useMemo(() => {
    const out: Array<{ entry: PinnedEntry; index: number; item: FeedEntry }> = [];
    pinnedEntries.forEach((entry, index) => {
      if (entry.kind === 'session') {
        const s = sessionMap.get(entry.id);
        if (!s || !matchesQuery(s.name, s.cwd)) return;
        out.push({
          entry,
          index,
          item: {
            kind: 'session',
            key: `session:${s.id}`,
            id: s.id,
            title: s.name,
            cwd: s.cwd,
            timestamp: s.lastActiveAt ?? s.createdAt,
            session: s,
          },
        });
      } else {
        const g = generatedMap.get(entry.id);
        if (!g || !matchesQuery(g.title, g.cwd)) return;
        out.push({
          entry,
          index,
          item: {
            kind: 'generated',
            key: `generated:${g.id}`,
            id: g.id,
            title: g.title,
            cwd: g.cwd,
            timestamp: g.createdAt,
            artifact: g,
          },
        });
      }
    });
    return out;
  }, [pinnedEntries, sessionMap, generatedMap, hiddenSet, searchQuery]);

  // Distinct Projects section: groups project-bound sessions under each project folder
  const projectGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const groups = new Map<
      string,
      { workspace: WorkspaceEntry; items: FeedEntry[]; latestTs: number; hasRunning: boolean }
    >();

    // Seed from visible project workspaces (excluding homeDir)
    for (const ws of workspaces) {
      if (hiddenSet.has(ws.key)) continue;
      if (homeDirKey && ws.key === homeDirKey) continue;
      groups.set(ws.key, {
        workspace: ws,
        items: [],
        latestTs: 0,
        hasRunning: false,
      });
    }

    for (const s of sessions) {
      if (!isProjectCwd(s.cwd)) continue;
      if (pinnedKeySet.has(`session:${s.id}`) && sidebarConfig.visibleSections.pinned) continue;
      if (!matchesQuery(s.name, s.cwd)) continue;
      const key = normalizeCwdKey(s.cwd);
      let g = groups.get(key);
      if (!g) {
        g = {
          workspace: { key, cwd: s.cwd, label: basename(s.cwd) || s.cwd, count: 0 },
          items: [],
          latestTs: 0,
          hasRunning: false,
        };
        groups.set(key, g);
      }
      const ts = s.lastActiveAt ?? s.createdAt;
      g.items.push({
        kind: 'session',
        key: `session:${s.id}`,
        id: s.id,
        title: s.name,
        cwd: s.cwd,
        timestamp: ts,
        session: s,
      });
      if (ts > g.latestTs) g.latestTs = ts;
      if (s.status === 'running') g.hasRunning = true;
    }

    // Keep projects that have sessions (or match a project-name search)
    const list = [...groups.values()].filter((g) => {
      if (g.items.length > 0) return true;
      if (q) {
        return (
          g.workspace.label.toLowerCase().includes(q) ||
          g.workspace.cwd.toLowerCase().includes(q)
        );
      }
      return true;
    });

    for (const g of list) {
      g.items.sort((a, b) => {
        const aRun = a.kind === 'session' && a.session.status === 'running' ? 1 : 0;
        const bRun = b.kind === 'session' && b.session.status === 'running' ? 1 : 0;
        if (aRun !== bRun) return bRun - aRun;
        return b.timestamp - a.timestamp;
      });
    }

    list.sort((a, b) => {
      if (a.hasRunning !== b.hasRunning) return a.hasRunning ? -1 : 1;
      return b.latestTs - a.latestTs;
    });

    return list;
  }, [
    workspaces,
    sessions,
    homeDirKey,
    hiddenSet,
    pinnedKeySet,
    sidebarConfig.visibleSections.pinned,
    searchQuery,
  ]);

  // Distinct Sessions section: general "This Computer" sessions (not inside a project) + optional generated items
  const standaloneFeed = useMemo<FeedEntry[]>(() => {
    const list: FeedEntry[] = [];
    const includeSessions = recentsFilter !== 'generated';
    const includeGenerated =
      recentsFilter === 'generated' ||
      (recentsFilter === 'all' && sidebarConfig.includeGeneratedInRecents);

    if (includeSessions) {
      for (const s of sessions) {
        if (isProjectCwd(s.cwd) && sidebarConfig.visibleSections.projects) continue;
        if (pinnedKeySet.has(`session:${s.id}`) && sidebarConfig.visibleSections.pinned) continue;
        if (!matchesQuery(s.name, s.cwd)) continue;
        list.push({
          kind: 'session',
          key: `session:${s.id}`,
          id: s.id,
          title: s.name,
          cwd: s.cwd,
          timestamp: s.lastActiveAt ?? s.createdAt,
          session: s,
        });
      }
    }

    if (includeGenerated) {
      for (const g of generatedItems) {
        if (pinnedKeySet.has(`generated:${g.id}`) && sidebarConfig.visibleSections.pinned) continue;
        if (!matchesQuery(g.title, g.cwd)) continue;
        list.push({
          kind: 'generated',
          key: `generated:${g.id}`,
          id: g.id,
          title: g.title,
          cwd: g.cwd,
          timestamp: g.createdAt,
          artifact: g,
        });
      }
    }

    list.sort((a, b) => {
      const aRun = a.kind === 'session' && a.session.status === 'running' ? 1 : 0;
      const bRun = b.kind === 'session' && b.session.status === 'running' ? 1 : 0;
      if (aRun !== bRun) return bRun - aRun;
      return b.timestamp - a.timestamp;
    });
    return list;
  }, [
    sessions,
    generatedItems,
    homeDirKey,
    recentsFilter,
    sidebarConfig.includeGeneratedInRecents,
    sidebarConfig.visibleSections.pinned,
    sidebarConfig.visibleSections.projects,
    pinnedKeySet,
    hiddenSet,
    searchQuery,
  ]);

  const effectiveLimit =
    sessionsExpanded || sidebarConfig.recentsLimit === 50 || searchQuery.trim().length > 0
      ? standaloneFeed.length
      : sidebarConfig.recentsLimit;
  const visibleStandalone = useMemo(
    () => standaloneFeed.slice(0, effectiveLimit),
    [standaloneFeed, effectiveLimit],
  );
  const hasMoreStandalone =
    sidebarConfig.recentsLimit !== 50 && standaloneFeed.length > sidebarConfig.recentsLimit && !searchQuery.trim();

  const startRename = (session: SessionMeta) => {
    setEditingId(session.id);
    setEditingName(session.titleGenerating ? '' : session.name || basename(session.cwd));
  };

  const commitRename = () => {
    if (!editingId) return;
    const trimmed = editingName.trim();
    const targetId = editingId;
    setEditingId(null);
    if (trimmed) onRenameSession(targetId, trimmed);
  };

  const moveSection = (id: SidebarSectionId, delta: -1 | 1) => {
    const order = [...sidebarConfig.sectionOrder];
    const idx = order.indexOf(id);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= order.length) return;
    const [item] = order.splice(idx, 1);
    order.splice(target, 0, item);
    onUpdateSidebarConfig({ sectionOrder: order });
  };

  const dropSectionOn = (targetId: SidebarSectionId) => {
    if (!dragSectionId || dragSectionId === targetId) return;
    const order = [...sidebarConfig.sectionOrder];
    const from = order.indexOf(dragSectionId);
    const to = order.indexOf(targetId);
    if (from < 0 || to < 0) return;
    const [moved] = order.splice(from, 1);
    order.splice(to, 0, moved);
    onUpdateSidebarConfig({ sectionOrder: order });
    setDragSectionId(null);
  };

  const moveNavItem = (id: SidebarNavItemId, delta: -1 | 1) => {
    const order = [...sidebarConfig.navOrder];
    const idx = order.indexOf(id);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= order.length) return;
    const [item] = order.splice(idx, 1);
    order.splice(target, 0, item);
    onUpdateSidebarConfig({ navOrder: order });
  };

  const sectionLabel = (id: SidebarSectionId): string => {
    switch (id) {
      case 'nav':
        return dict.sidebarNavItemsLabel;
      case 'pinned':
        return dict.sectionPinned;
      case 'projects':
        return dict.sectionProjects;
      case 'sessions':
        return dict.sectionSessions;
    }
  };

  const navItemMeta = (id: SidebarNavItemId) => {
    switch (id) {
      case 'newChat':
        return {
          label: dict.newSession,
          icon: <SquarePen size={16} />,
          active: false,
          onClick: () => {
            onRecentsFilterChange('all');
            onNewChat();
          },
        };
      case 'board':
        return { label: dict.taskBoard, icon: <Columns3 size={16} />, active: page === id, onClick: () => onOpenPage(id) };
      case 'schedule':
        return { label: dict.schedules, icon: <CalendarClock size={16} />, active: page === id, onClick: () => onOpenPage(id) };
      case 'bot':
        return { label: dict.bot, icon: <Bot size={16} />, active: page === id, onClick: () => onOpenPage(id) };
      case 'media':
        return { label: dict.mediaStudio, icon: <Images size={16} />, active: page === id, onClick: () => onOpenPage(id) };
      case 'packages':
        return {
          label: dict.packages,
          icon: <Package size={16} />,
          active: page === id,
          onClick: onOpenPackages,
        };
      case 'more':
        return {
          label: dict.navMore,
          icon: <LayoutGrid size={16} />,
          active: moreExpanded,
          onClick: () => {
            const rect = moreButton.current?.getBoundingClientRect();
            setMore((value) => value || !rect ? null : {
              left: Math.min(window.innerWidth - 268, rect.right + 5),
              top: Math.max(10, Math.min(window.innerHeight - 352, rect.top - 9)),
            });
          },
        };
    }
  };

  const renderFeedRow = (
    entry: FeedEntry,
    pinnedMeta?: { index: number; total: number },
    compactChild = false,
  ) => {
    const isPinned = Boolean(pinnedMeta);
    if (entry.kind === 'session') {
      const session = entry.session;
      if (editingId === session.id) {
        return (
          <div className="thread-rename-box" key={entry.key}>
            <input
              ref={renameInputRef}
              type="text"
              value={editingName}
              onChange={(e) => setEditingName(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitRename();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  setEditingId(null);
                }
              }}
            />
            <button
              type="button"
              className="thread-act"
              onMouseDown={(e) => {
                e.preventDefault();
                commitRename();
              }}
              aria-label={dict.renameSession}
            >
              <Check size={12} />
            </button>
          </div>
        );
      }

      const isActive = session.id === activeId && !activeContentId;
      const isRun = session.status === 'running';
      const isErr = session.status === 'error';
      const startedAt = runningSince[session.id] ?? session.lastActiveAt ?? session.createdAt;
      const hasGenerated = Boolean(session.artifacts && session.artifacts.length > 0);
      const primaryArtifactKind = session.artifacts?.[0]?.kind;

      const rowClass = `thread${isActive ? ' active' : ''}${isRun ? ' is-run' : ''}${isErr ? ' is-err' : ''}${isPinned ? ' is-pinned-row' : ''}${compactChild ? ' is-proj-child' : ''}`;

      return (
        <div className="thread-row" key={entry.key}>
          <button
            type="button"
            className={rowClass}
            onClick={() => onSelectSession(session.id)}
            onDoubleClick={() => { if (!session.id.startsWith('optimistic-')) startRename(session); }}
            aria-current={isActive ? 'page' : undefined}
            title={
              session.cwd
                ? `${session.titleGenerating ? dict.generatingTitle : session.name}\n${session.cwd}`
                : session.titleGenerating
                  ? dict.generatingTitle
                  : session.name
            }
          >
            {session.botId ? <Bot size={14} className="thread-lead-ico" aria-label={dict.bot} /> : isPinned ? (
              <span className="thread-lead-ico" aria-hidden="true">
                {hasGenerated && primaryArtifactKind ? (
                  <ContentKindIcon kind={primaryArtifactKind} size={13} />
                ) : (
                  <MessageSquare size={13} />
                )}
              </span>
            ) : null}
            <span className={`thread-title${session.titleGenerating ? ' is-generating' : ''}`}>
              {session.titleGenerating ? dict.generatingTitle : session.name || basename(session.cwd)}
            </span>
            {isRun ? (
              <ElapsedTimer startedAt={startedAt} />
            ) : isErr ? (
              <span className="thread-meta err">{dict.statusError}</span>
            ) : sidebarConfig.showItemBadges && !isPinned && hasGenerated && primaryArtifactKind ? (
              <span className="thread-kind-badge" aria-hidden="true">
                <ContentKindIcon kind={primaryArtifactKind} size={12.5} />
              </span>
            ) : null}
          </button>

          <div className="thread-actions" hidden={session.id.startsWith('optimistic-')}>
            {pinnedMeta && pinnedMeta.total > 1 ? (
              <>
                <button
                  type="button"
                  className="thread-act"
                  disabled={pinnedMeta.index === 0}
                  onClick={(e) => {
                    e.stopPropagation();
                    onMovePinned(pinnedMeta.index, -1);
                  }}
                  title={dict.moveUp}
                  aria-label={dict.moveUp}
                >
                  <ArrowUp size={11.5} />
                </button>
                <button
                  type="button"
                  className="thread-act"
                  disabled={pinnedMeta.index === pinnedMeta.total - 1}
                  onClick={(e) => {
                    e.stopPropagation();
                    onMovePinned(pinnedMeta.index, 1);
                  }}
                  title={dict.moveDown}
                  aria-label={dict.moveDown}
                >
                  <ArrowDown size={11.5} />
                </button>
              </>
            ) : null}
            <button
              type="button"
              className="thread-act"
              onClick={(event) => {
                event.stopPropagation();
                onTogglePin({ kind: 'session', id: session.id });
              }}
              title={isPinned ? dict.unpinItem : dict.pinItem}
              aria-label={isPinned ? dict.unpinItem : dict.pinItem}
            >
              {isPinned ? <PinOff size={12} /> : <Pin size={12} />}
            </button>
            <button
              type="button"
              className="thread-act"
              onClick={(event) => {
                event.stopPropagation();
                startRename(session);
              }}
              title={dict.renameSession}
              aria-label={dict.renameSession}
            >
              <Pencil size={11.5} />
            </button>
            <button
              type="button"
              className="thread-act danger"
              onClick={(event) => {
                event.stopPropagation();
                onDeleteSession(session.id);
              }}
              title={dict.deleteSession}
              aria-label={dict.deleteSession}
            >
              <Trash2 size={11.5} />
            </button>
          </div>
        </div>
      );
    }

    // Generated content entry (Page / Slides / Diagram / Doc)
    const art = entry.artifact;
    const isActive = activeContentId === art.id;
    const kindLabel =
      art.kind === 'page'
        ? dict.contentKindPage
        : art.kind === 'slides'
          ? dict.contentKindSlides
          : art.kind === 'diagram'
            ? dict.contentKindDiagram
            : dict.contentKindDoc;

    return (
      <div className="thread-row" key={entry.key}>
        <button
          type="button"
          className={`thread is-generated${isActive ? ' active' : ''}${isPinned ? ' is-pinned-row' : ''}`}
          onClick={() => onOpenGenerated(art)}
          aria-current={isActive ? 'page' : undefined}
          title={`${art.title} · ${kindLabel}`}
        >
          {isPinned ? (
            <span className="thread-lead-ico" aria-hidden="true">
              <ContentKindIcon kind={art.kind} size={13} />
            </span>
          ) : null}
          <span className="thread-title">{art.title}</span>
          {sidebarConfig.showItemBadges && !isPinned ? (
            <span className="thread-kind-badge" title={kindLabel} aria-hidden="true">
              <ContentKindIcon kind={art.kind} size={12.5} />
            </span>
          ) : null}
        </button>

        <div className="thread-actions">
          {pinnedMeta && pinnedMeta.total > 1 ? (
            <>
              <button
                type="button"
                className="thread-act"
                disabled={pinnedMeta.index === 0}
                onClick={(e) => {
                  e.stopPropagation();
                  onMovePinned(pinnedMeta.index, -1);
                }}
                title={dict.moveUp}
                aria-label={dict.moveUp}
              >
                <ArrowUp size={11.5} />
              </button>
              <button
                type="button"
                className="thread-act"
                disabled={pinnedMeta.index === pinnedMeta.total - 1}
                onClick={(e) => {
                  e.stopPropagation();
                  onMovePinned(pinnedMeta.index, 1);
                }}
                title={dict.moveDown}
                aria-label={dict.moveDown}
              >
                <ArrowDown size={11.5} />
              </button>
            </>
          ) : null}
          <button
            type="button"
            className="thread-act"
            onClick={(event) => {
              event.stopPropagation();
              onTogglePin({ kind: 'generated', id: art.id });
            }}
            title={isPinned ? dict.unpinItem : dict.pinItem}
            aria-label={isPinned ? dict.unpinItem : dict.pinItem}
          >
            {isPinned ? <PinOff size={12} /> : <Pin size={12} />}
          </button>
        </div>
      </div>
    );
  };

  const noSearchMatches =
    searchQuery.trim().length > 0 &&
    resolvedPinned.length === 0 &&
    projectGroups.length === 0 &&
    visibleStandalone.length === 0;

  return (
    <div className="side-wrap" style={{ width }} aria-hidden={!visible}>
      <aside className={`side density-${sidebarConfig.density}`} aria-label={dict.sidebarLabel}>
        <div className="side-top-bar">
          <button
            type="button"
            className="side-brand-btn"
            onClick={() => {
              setCustomizeOpen(false);
              onNewChat();
            }}
            title={dict.newSession}
            aria-label={`${dict.appName} · ${dict.newSession}`}
          >
            <SafinaLogo mark className="side-brand-logo" decorative />
            <span className="side-brand-title">{dict.appName}</span>
          </button>

          <div className="side-head-tools" ref={customizeRef}>
            {!sidebarConfig.showFooter ? (
              <button className="icon-btn sm" type="button" onClick={onOpenSettings}
                title={dict.settings} aria-label={dict.settings}><Settings size={16} /></button>
            ) : null}
            {!sidebarConfig.visibleSections.nav || !sidebarConfig.visibleNavItems.more ? (
              <button className="icon-btn sm" type="button" onClick={() => setCustomizeOpen((v) => !v)}
                title={dict.customizeSidebar} aria-label={dict.customizeSidebar}>
                <SlidersHorizontal size={16} />
              </button>
            ) : null}
            <button
              type="button"
              className={`icon-btn sm${searchOpen ? ' active' : ''}`}
              onClick={onToggleSearch}
              title={`${dict.search} (Ctrl+K)`}
              aria-label={dict.search}
              aria-expanded={searchOpen}
            >
              <Search size={16} />
            </button>
            <button
              type="button"
              className="icon-btn sm"
              onClick={onToggleRail}
              title={`${dict.hideSidebar} (Ctrl+B)`}
              aria-label={dict.hideSidebar}
            >
              <PanelLeft size={16} />
            </button>

            {customizeOpen ? (
              <div className="side-custom-pop" role="dialog" aria-label={dict.customizeSidebar}>
                <div className="side-custom-body is-scroll">
                  <div className="sc-label">{dict.sidebarSectionsLabel}</div>
                  <div className="sc-list">
                    {sidebarConfig.sectionOrder.map((secId, idx) => (
                      <div
                        key={secId}
                        className={`sc-order-row${dragSectionId === secId ? ' is-dragging' : ''}`}
                        draggable
                        onDragStart={() => setDragSectionId(secId)}
                        onDragOver={(e: ReactDragEvent) => e.preventDefault()}
                        onDrop={() => dropSectionOn(secId)}
                        onDragEnd={() => setDragSectionId(null)}
                      >
                        <GripVertical size={12} className="sc-grip" />
                        <label className="sc-check-label">
                          <input
                            type="checkbox"
                            checked={sidebarConfig.visibleSections[secId]}
                            onChange={(e) =>
                              onUpdateSidebarConfig({
                                visibleSections: {
                                  ...sidebarConfig.visibleSections,
                                  [secId]: e.target.checked,
                                },
                              })
                            }
                          />
                          <span>{sectionLabel(secId)}</span>
                        </label>
                        <div className="sc-arrows">
                          <button
                            type="button"
                            className="icon-btn xs"
                            disabled={idx === 0}
                            onClick={() => moveSection(secId, -1)}
                            aria-label={dict.moveUp}
                          >
                            <ArrowUp size={11} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn xs"
                            disabled={idx === sidebarConfig.sectionOrder.length - 1}
                            onClick={() => moveSection(secId, 1)}
                            aria-label={dict.moveDown}
                          >
                            <ArrowDown size={11} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="sc-label">{dict.sidebarNavItemsLabel}</div>
                  <div className="sc-list">
                    {sidebarConfig.navOrder.map((navId, idx) => {
                      const meta = navItemMeta(navId);
                      return (
                        <div key={navId} className="sc-order-row">
                          <label className="sc-check-label">
                            <input
                              type="checkbox"
                              checked={sidebarConfig.visibleNavItems[navId]}
                              onChange={(e) =>
                                onUpdateSidebarConfig({
                                  visibleNavItems: {
                                    ...sidebarConfig.visibleNavItems,
                                    [navId]: e.target.checked,
                                  },
                                })
                              }
                            />
                            <span>{meta.label}</span>
                          </label>
                          <div className="sc-arrows">
                            <button
                              type="button"
                              className="icon-btn xs"
                              disabled={idx === 0}
                              onClick={() => moveNavItem(navId, -1)}
                              aria-label={dict.moveUp}
                            >
                              <ArrowUp size={11} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn xs"
                              disabled={idx === sidebarConfig.navOrder.length - 1}
                              onClick={() => moveNavItem(navId, 1)}
                              aria-label={dict.moveDown}
                            >
                              <ArrowDown size={11} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="sc-label">{dict.sidebarRecentsLimitLabel}</div>
                  <div className="sc-seg">
                    {([6, 10, 15, 50] as const).map((n) => (
                      <button
                        key={n}
                        type="button"
                        className={`sc-seg-btn${sidebarConfig.recentsLimit === n ? ' active' : ''}`}
                        onClick={() => onUpdateSidebarConfig({ recentsLimit: n })}
                      >
                        {n === 50 ? dict.filterAll : n}
                      </button>
                    ))}
                  </div>

                  <div className="sc-label">{dict.sidebarDensityLabel}</div>
                  <div className="sc-seg">
                    <button
                      type="button"
                      className={`sc-seg-btn${sidebarConfig.density === 'compact' ? ' active' : ''}`}
                      onClick={() => onUpdateSidebarConfig({ density: 'compact' })}
                    >
                      {dict.densityCompact}
                    </button>
                    <button
                      type="button"
                      className={`sc-seg-btn${sidebarConfig.density === 'comfortable' ? ' active' : ''}`}
                      onClick={() => onUpdateSidebarConfig({ density: 'comfortable' })}
                    >
                      {dict.densityComfortable}
                    </button>
                  </div>

                  <label className="sc-toggle-row">
                    <span>{dict.includeGeneratedLabel}</span>
                    <input
                      type="checkbox"
                      className="switch-input sm"
                      checked={sidebarConfig.includeGeneratedInRecents}
                      onChange={(e) =>
                        onUpdateSidebarConfig({ includeGeneratedInRecents: e.target.checked })
                      }
                    />
                  </label>

                  <label className="sc-toggle-row">
                    <span>{dict.sidebarShowBadgesLabel}</span>
                    <input
                      type="checkbox"
                      className="switch-input sm"
                      checked={sidebarConfig.showItemBadges}
                      onChange={(e) =>
                        onUpdateSidebarConfig({ showItemBadges: e.target.checked })
                      }
                    />
                  </label>

                  <label className="sc-toggle-row">
                    <span>{dict.sidebarShowFooterLabel}</span>
                    <input
                      type="checkbox"
                      className="switch-input sm"
                      checked={sidebarConfig.showFooter}
                      onChange={(e) => onUpdateSidebarConfig({ showFooter: e.target.checked })}
                    />
                  </label>

                  <button
                    type="button"
                    className="sc-reset-btn"
                    onClick={onResetSidebarConfig}
                  >
                    <RotateCcw size={11.5} />
                    <span>{dict.sidebarResetDefault}</span>
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>

        {/* Inline Quick Search */}
        {searchOpen ? (
          <div className="side-search">
            <div className="side-search-box">
              <Search size={13} />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(event) => onSearchChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.stopPropagation();
                    onSearchChange('');
                    onToggleSearch();
                  }
                }}
                placeholder={dict.searchPlaceholder}
                aria-label={dict.search}
              />
              {searchQuery ? (
                <button
                  type="button"
                  className="icon-btn sm"
                  onClick={() => onSearchChange('')}
                  aria-label={dict.clearSearch}
                >
                  <X size={12} />
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* Customizable Scrollable Body — Sections only render when they have data */}
        <nav className="side-scroll" aria-label={dict.sidebarNavLabel}>
          {sidebarConfig.sectionOrder.map((secId) => {
            if (!sidebarConfig.visibleSections[secId]) return null;

            if (secId === 'nav') {
              const visibleNav = sidebarConfig.navOrder.filter(
                (id) => sidebarConfig.visibleNavItems[id],
              );
              if (visibleNav.length === 0) return null;
              return (
                <div className="side-nav-group" key="nav">
                  {visibleNav.map((navId) => {
                    const meta = navItemMeta(navId);
                    return (
                      <div key={navId}>
                        <button
                          type="button"
                          className={`side-nav-row${meta.active ? ' active' : ''}`}
                          data-page={navId}
                          ref={navId === 'more' ? moreButton : undefined}
                          aria-haspopup={navId === 'more' ? 'dialog' : undefined}
                          aria-current={meta.active && navId !== 'more' ? 'page' : undefined}
                          onClick={meta.onClick}
                          aria-expanded={navId === 'more' ? moreExpanded : undefined}
                          title={navId === 'newChat' ? `${meta.label} (Ctrl+N)` : undefined}
                        >
                          <span className="side-nav-ico">{meta.icon}</span>
                          <span className="side-nav-label">{meta.label}</span>
                          {navId === 'bot' && botPending > 0 && <span className="side-bot-count">{botPending}</span>}
                          {navId === 'more' && <ChevronRight size={13} />}
                        </button>
                      </div>
                    );
                  })}
                </div>
              );
            }

            if (secId === 'pinned') {
              if (resolvedPinned.length === 0) return null;
              return (
                <div className="side-sec" key="pinned">
                  <div className="sec-hdr">{dict.sectionPinned}</div>
                  <div className="sec-list">
                    {resolvedPinned.map(({ item, index }) =>
                      renderFeedRow(item, { index, total: pinnedEntries.length }),
                    )}
                  </div>
                </div>
              );
            }

            if (secId === 'projects') {
              if (searchQuery.trim() && projectGroups.length === 0) return null;
              return (
                <div className="side-sec" key="projects">
                  <div className="sec-hdr-row">
                    <div className="sec-hdr">{dict.sectionProjects}</div>
                    <button type="button" className="icon-btn sm" onClick={onAddProject}
                      title={dict.newProject} aria-label={dict.newProject}>
                      <FolderPlus size={15} />
                    </button>
                  </div>
                  <div className="sec-list proj-list">
                    {projectGroups.map(({ workspace, items }) => {
                      const isCollapsed = Boolean(collapsedProjects[workspace.key]) && !searchQuery.trim();
                      const hasActiveChild = items.some(
                        (it) => it.kind === 'session' && it.id === activeId && !activeContentId,
                      );
                      return (
                        <div className="proj-group" key={workspace.key}>
                          <div className="proj-row-wrap">
                            <button
                              type="button"
                              className={`proj-row${hasActiveChild ? ' has-active' : ''}`}
                              onClick={() => {
                                if (items.length === 0) onNewChatInProject(workspace.cwd);
                                else setCollapsedProjects((prev) => ({
                                  ...prev,
                                  [workspace.key]: !prev[workspace.key],
                                }));
                              }}
                              title={workspace.cwd}
                              aria-expanded={items.length ? !isCollapsed : undefined}
                            >
                              <span className="proj-ico">
                                {!isCollapsed ? <FolderOpen size={13.5} /> : <Folder size={13.5} />}
                              </span>
                              <span className="proj-name">{workspace.label}</span>
                            </button>
                            <button
                              type="button"
                              className="proj-add-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                onNewChatInProject(workspace.cwd);
                              }}
                              title={dict.newChatInProject}
                              aria-label={dict.newChatInProject}
                            >
                              <Plus size={12.5} />
                            </button>
                          </div>

                          {!isCollapsed && items.length > 0 ? (
                            <div className="proj-children">
                              {items.map((item) => renderFeedRow(item, undefined, true))}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            }

            // Standalone Sessions section — only rendered when there is data
            if (visibleStandalone.length === 0) return null;
            return (
              <div className="side-sec" key="sessions">
                <div className="sec-hdr">{dict.sectionSessions}</div>
                <div className="sec-list">
                  {visibleStandalone.map((item) => renderFeedRow(item))}
                  {hasMoreStandalone ? (
                    <button
                      type="button"
                      className="side-show-more"
                      onClick={() => setSessionsExpanded((v) => !v)}
                    >
                      {sessionsExpanded ? dict.showLess : dict.showMore}
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}

          {noSearchMatches ? (
            <div className="side-empty">{dict.noMatchingSessions}</div>
          ) : null}
        </nav>

        {more && createPortal(
          <div role="dialog" aria-label={dict.navMore} className="side-shortcuts" ref={moreRef} style={more}>
            <h3>{dict.navigation}</h3>
            {(['bot', 'board', 'schedule', 'media'] as const).filter(id => !sidebarConfig.visibleNavItems[id]).map((id) => {
              const meta = navItemMeta(id);
              return <button type="button" key={id} onClick={() => { setMore(null); meta.onClick(); }}>
                {id === 'media' ? <WandSparkles size={16} /> : meta.icon}{meta.label}
              </button>;
            })}
            <button type="button" onClick={() => { setMore(null); onGallery(); }}>
              <Image size={16} /><span>{dict.gallery}<small>{dict.openLibrary}</small></span>
            </button>
            {!sidebarConfig.visibleNavItems.packages && <button type="button" onClick={() => { setMore(null); onOpenPackages(); }}>
              <Package size={16} /><span>{dict.packages}<small>{dict.manageExtensions}</small></span>
            </button>}
            <hr />
            <button type="button" onClick={() => { setMore(null); setCustomizeOpen(true); }}>
              <SlidersHorizontal size={16} /><span>{dict.customizeSidebar}<small>{dict.organizeSidebar}</small></span>
            </button>
          </div>, document.body)}
        {/* Minimal Footer: Settings Only on Far Left */}
        {sidebarConfig.showFooter ? (
          <div className="side-foot">
            <button
              type="button"
              className="side-foot-settings"
              onClick={onOpenSettings}
              title={dict.settings}
              aria-label={dict.settings}
            >
              <Settings size={16} />
              <span>{dict.settings}</span>
            </button>
          </div>
        ) : null}
      </aside>
      <div
        className="side-resizer"
        onMouseDown={onResizeStart}
        role="separator"
        aria-orientation="vertical"
      />
    </div>
  );
});

export default Sidebar;
