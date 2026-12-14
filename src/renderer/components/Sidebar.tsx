import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, DragEvent as ReactDragEvent, MouseEvent as ReactMouseEvent } from 'react';
import {
  CalendarClock,
  Columns3,
  Images,
  Clapperboard,
  ArrowDown,
  ArrowUp,
  Check,
  FileText,
  Globe,
  GripVertical,
  LayoutGrid,
  MessageSquare,
  Package,
  PanelLeft,
  Presentation,
  Image,
  RotateCcw,
  Search,
  Settings,
  Shapes,
  SlidersHorizontal,
  SquarePen,
  X,
} from 'lucide-react';
import type { GeneratedContentItem, GeneratedContentKind, SessionMeta } from '@shared/types';
import { MESSAGES, type Dict } from '../i18n';
import { SidebarThread } from './SidebarThread';
import { SidebarChats } from './SidebarChats';
import { SidebarMenu } from './SidebarMenu';
import { SidebarProjects, type ProjectMovement } from './SidebarProjects';
import type {
  PinnedEntry,
  RecentsFilter,
  SidebarConfig,
  SidebarNavItemId,
  StudioPage,
  SidebarSectionId,
} from '../ui-types';
import { basename, formatElapsed, formatSessionTime, modKey, normalizeCwdKey } from '../utils';

const fold = (text: string) => text.normalize('NFKC').toLowerCase().replaceAll('\\', '/');
const resultSelector = '.thread, .proj-row:not([aria-expanded]), .side-show-more';
type Scope = Exclude<SidebarSectionId, 'nav'> | 'all';

export type WorkspaceEntry = {
  key: string;
  cwd: string;
  label: string;
  count: number;
};

export type FeedEntry =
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
  onSelectSession(id: string): void;
  onOpenGenerated(item: GeneratedContentItem): void;
  onRenameSession(id: string, name: string): void;
  onDeleteSession(id: string): void;
  onTogglePin(entry: PinnedEntry): void;
  onMovePinned(index: number, delta: -1 | 1): void;
  onUpdateSidebarConfig(patch: Partial<SidebarConfig>): void;
  onResetSidebarConfig(): void;
  onRecentsFilterChange(filter: RecentsFilter): void;
  onNewChatScoped(): void;
  onNewChatInProject(cwd: string): void;
  onToggleRail(): void;
  onToggleSearch(): void;
  onShowSearch(): void;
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
  onSelectSession,
  onOpenGenerated,
  onRenameSession,
  onDeleteSession,
  onTogglePin,
  onMovePinned,
  onUpdateSidebarConfig,
  onResetSidebarConfig,
  onRecentsFilterChange,
  onNewChatScoped,
  onNewChatInProject,
  onToggleRail,
  onToggleSearch,
  onShowSearch,
  onSearchChange,
  page,
  onOpenPage,
  onOpenPackages,
  onOpenSettings,
}: SidebarProps) {
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [moreExpanded, setMoreExpanded] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  const customizeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => setMoreExpanded(false), [visible, page, searchOpen]);
  useEffect(() => { if (!visible) setCustomizeOpen(false); }, [visible]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [dragSectionId, setDragSectionId] = useState<SidebarSectionId | null>(null);

  const [scope, setScope] = useState<Scope>('all');
  const scrollRef = useRef<HTMLElement>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const customizeRef = useRef<HTMLDivElement | null>(null);

  const query = searchQuery.trim();
  const scopeAvailable = (id: Scope) => id === 'all' ||
    (sidebarConfig.visibleSections[id] && (id !== 'pinned' || pinnedEntries.length > 0));
  const searchScope = query && scopeAvailable(scope) ? scope : 'all';
  const zh = dict === MESSAGES.zh;
  const searchTerms = useMemo(() => query ? [...new Set(fold(query).split(/\s+/))] : [], [query]);
  const highlight = useMemo(() => {
    if (!searchTerms.length) return (title: string) => title;
    // Only literal matches, including filenames containing regex punctuation.
    const terms = searchTerms.slice(0, 16).map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const pattern = new RegExp('(' + terms.join('|') + ')', 'iu');
    return (title: string) => title.split(pattern).map((part, i) => i % 2 ? <mark key={i}>{part}</mark> : part);
  }, [searchTerms]);

  useEffect(() => {
    if (searchScope === 'all') setScope('all');
    if (query) scrollRef.current?.scrollTo(0, 0);
  }, [query, searchScope]);

  useEffect(() => {
    if (!visible || query) return;
    const frame = requestAnimationFrame(() => {
      scrollRef.current?.querySelector('.thread.active, .proj-row.has-active[aria-expanded="false"]')
        ?.scrollIntoView({ block: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [visible, activeId, activeContentId, query]);

  const hiddenSet = useMemo(() => new Set(hiddenScopes), [hiddenScopes]);
  const homeDirKey = useMemo(() => (homeDir ? normalizeCwdKey(homeDir) : ''), [homeDir]);

  useEffect(() => {
    if (!visible || !searchOpen) return;
    const frame = requestAnimationFrame(() => searchInputRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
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
    customizeRef.current?.querySelector<HTMLInputElement>('.side-custom-pop input')?.focus({ preventScroll: true });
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
        (moreButton.current || customizeButton.current)?.focus({ preventScroll: true });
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

  const matchesQuery = (title: string, cwd: string, session?: SessionMeta) => {
    if (cwd && hiddenSet.has(normalizeCwdKey(cwd))) return false;
    if (!searchTerms.length) return true;
    const haystack = fold([title, cwd, session?.model, session?.gitBranch].join(' '));
    return searchTerms.every(term => haystack.includes(term));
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
        if (!s || !matchesQuery(s.name, s.cwd, s)) return;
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
    const groups = new Map<
      string,
      { workspace: WorkspaceEntry; items: FeedEntry[]; latestTs: number }
    >();

    // Seed from visible project workspaces (excluding homeDir)
    for (const ws of workspaces) {
      if (hiddenSet.has(ws.key)) continue;
      if (homeDirKey && ws.key === homeDirKey) continue;
      groups.set(ws.key, {
        workspace: ws,
        items: [],
        latestTs: 0,
      });
    }

    for (const s of sessions) {
      if (!isProjectCwd(s.cwd)) continue;
      if (!matchesQuery(s.name, s.cwd, s)) continue;
      const key = normalizeCwdKey(s.cwd);
      let g = groups.get(key);
      if (!g) {
        g = {
          workspace: { key, cwd: s.cwd, label: basename(s.cwd) || s.cwd, count: 0 },
          items: [],
          latestTs: 0,
        };
        groups.set(key, g);
      }
      const ts = s.lastActiveAt ?? s.createdAt;
      if (ts > g.latestTs) g.latestTs = ts;
      if (pinnedKeySet.has(`session:${s.id}`) && sidebarConfig.visibleSections.pinned) continue;
      g.items.push({
        kind: 'session',
        key: `session:${s.id}`,
        id: s.id,
        title: s.name,
        cwd: s.cwd,
        timestamp: ts,
        session: s,
      });
    }

    // Generated pages belong to the project that produced them, next to the
    // sessions, instead of dropping into the standalone chats list.
    const includeGenerated = sidebarConfig.includeGeneratedInRecents;
    if (includeGenerated) {
      for (const g of generatedItems) {
        // Follow the live session's folder: an artifact record written before
        // a session moved must not drop into the standalone list.
        const cwd = sessionMap.get(g.sessionId)?.cwd || g.cwd;
        if (!isProjectCwd(cwd)) continue;
        if (!matchesQuery(g.title, cwd)) continue;
        if (pinnedKeySet.has(`generated:${g.id}`) && sidebarConfig.visibleSections.pinned) continue;
        const key = normalizeCwdKey(cwd);
        let group = groups.get(key);
        if (!group) {
          group = {
            workspace: { key, cwd, label: basename(cwd) || cwd, count: 0 },
            items: [],
            latestTs: 0,
          };
          groups.set(key, group);
        }
        if (g.createdAt > group.latestTs) group.latestTs = g.createdAt;
        group.items.push({
          kind: 'generated',
          key: `generated:${g.id}`,
          id: g.id,
          title: g.title,
          cwd,
          timestamp: g.createdAt,
          artifact: g,
        });
      }
    }

    // Keep projects that have sessions or generated items (or match a name search)
    const list = [...groups.values()].filter((g) => {
      return g.items.length > 0 || matchesQuery(g.workspace.label, g.workspace.cwd);
    });

    for (const g of list) g.items.sort((a, b) => b.timestamp - a.timestamp);
    return list.sort((a, b) => b.latestTs - a.latestTs);
  }, [
    workspaces,
    sessions,
    sessionMap,
    generatedItems,
    homeDirKey,
    hiddenSet,
    pinnedKeySet,
    sidebarConfig.visibleSections.pinned,
    sidebarConfig.includeGeneratedInRecents,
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
        if (!matchesQuery(s.name, s.cwd, s)) continue;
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
        const cwd = sessionMap.get(g.sessionId)?.cwd || g.cwd;
        if (isProjectCwd(cwd) && sidebarConfig.visibleSections.projects
          && sidebarConfig.includeGeneratedInRecents) continue;
        if (!matchesQuery(g.title, cwd)) continue;
        list.push({
          kind: 'generated',
          key: `generated:${g.id}`,
          id: g.id,
          title: g.title,
          cwd,
          timestamp: g.createdAt,
          artifact: g,
        });
      }
    }

    return list;
  }, [
    sessions,
    sessionMap,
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

  const newScopedChat = () => {
    onRecentsFilterChange('all');
    onNewChatScoped();
  };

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
          active: page === null && activeId === null,
          onClick: newScopedChat,
        };
      case 'board':
        return { label: dict.taskBoard, icon: <Columns3 size={16} />, active: page === id, onClick: () => onOpenPage(id) };
      case 'schedule':
        return { label: dict.schedules, icon: <CalendarClock size={16} />, active: page === id, onClick: () => onOpenPage(id) };
      case 'video':
        return { label: dict.videoStudio, icon: <Clapperboard size={16} />, active: page === id, onClick: () => onOpenPage(id) };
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
          onClick: () => setMoreExpanded(value => !value),
        };
    }
  };

  const renderFeedRow = (
    entry: FeedEntry,
    pinnedMeta?: { index: number; total: number },
    movement?: ProjectMovement,
  ) => {
    const isPinned = pinnedKeySet.has(entry.key);
    const context = !movement && isProjectCwd(entry.cwd) ? basename(entry.cwd) : '';
    const stamp = sidebarConfig.showItemBadges && !query
      ? formatSessionTime(entry.timestamp, dict)
      : '';
    const meta = context || stamp;
    const entryTitle = entry.kind === 'session'
      ? (entry.session.titleGenerating
        ? dict.generatingTitle
        : entry.session.name || basename(entry.session.cwd))
      : entry.artifact.title;
    const details = meta && (
      <span className={context ? 'thread-origin' : 'thread-when'} title={context ? entry.cwd : undefined}>
        {context ? highlight(context) : stamp}
      </span>
    );
    const withActions = (row: ReactNode) => {
      if (entry.kind === 'session' && entry.id.startsWith('optimistic-')) {
        return <div className="thread-row" key={entry.key}>{row}</div>;
      }
      return (
        <SidebarThread key={entry.key} visible={visible} dict={dict} pinned={isPinned}
          label={entryTitle}
          position={pinnedMeta} onMove={onMovePinned}
          onPin={() => onTogglePin({ kind: entry.kind, id: entry.id })}
          onRename={entry.kind === 'session' ? () => startRename(entry.session) : undefined}
          onDelete={entry.kind === 'session' ? () => onDeleteSession(entry.id) : undefined}>
          {row}
        </SidebarThread>
      );
    };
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
              className="icon-btn sm"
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
      const statusDescription = isRun ? dict.statusWorking : isErr ? dict.statusError : undefined;
      const startedAt = runningSince[session.id] ?? session.lastActiveAt ?? session.createdAt;
      const hasGenerated = Boolean(session.artifacts && session.artifacts.length > 0);
      const primaryArtifactKind = session.artifacts?.[0]?.kind;

      const rowClass = `thread${isActive ? ' active' : ''}${isRun ? ' is-run' : ''}${isErr ? ' is-err' : ''}${isPinned ? ' is-pinned-row' : ''}${movement ? ' is-proj-child' : ''}`;

      return withActions(
        <button
          type="button"
          {...movement}
          className={rowClass}
          onClick={() => onSelectSession(session.id)}
          onDoubleClick={() => { if (!session.id.startsWith('optimistic-')) startRename(session); }}
          aria-current={isActive ? 'page' : undefined}
          aria-label={entryTitle}
          aria-description={statusDescription ?? (context
            ? dict.projectContextLabel(context)
            : stamp ? dict.updatedAtLabel(stamp) : undefined)}
          title={
            session.cwd
              ? `${session.titleGenerating ? dict.generatingTitle : session.name}\n${session.cwd}`
              : session.titleGenerating
                ? dict.generatingTitle
                : session.name
          }
        >
          {isPinned ? (
            <span className="thread-lead-ico" aria-hidden="true">
              {hasGenerated && primaryArtifactKind ? (
                <ContentKindIcon kind={primaryArtifactKind} size={13} />
              ) : (
                <MessageSquare size={13} />
              )}
            </span>
          ) : null}
          {isRun ? <span className="thread-run-dot" aria-hidden="true" /> : null}
          <span className={`thread-title${session.titleGenerating ? ' is-generating' : ''}`}>
            {session.titleGenerating ? dict.generatingTitle : highlight(session.name || basename(session.cwd))}
          </span>
          {isRun ? (
            <ElapsedTimer startedAt={startedAt} />
          ) : isErr ? (
            <span className="thread-meta err">{dict.statusError}</span>
          ) : sidebarConfig.showItemBadges && !isPinned && hasGenerated && primaryArtifactKind ? (
            <span className="thread-kind-badge" aria-hidden="true">
              <ContentKindIcon kind={primaryArtifactKind} size={12.5} />
            </span>
          ) : details}
        </button>,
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

    return withActions(
      <button
        type="button"
        className={`thread is-generated${isActive ? ' active' : ''}${isPinned ? ' is-pinned-row' : ''}`}
        onClick={() => onOpenGenerated(art)}
        aria-current={isActive ? 'page' : undefined}
        aria-label={art.title}
        aria-description={[kindLabel, context
          ? dict.projectContextLabel(context)
          : stamp ? dict.updatedAtLabel(stamp) : undefined].filter(Boolean).join(' · ') || undefined}
        title={`${art.title} · ${kindLabel}`}
      >
        {isPinned ? (
          <span className="thread-lead-ico" aria-hidden="true">
            <ContentKindIcon kind={art.kind} size={13} />
          </span>
        ) : null}
        <span className="thread-title">{highlight(art.title)}</span>
        {sidebarConfig.showItemBadges && !isPinned ? (
          <span className="thread-kind-badge" title={kindLabel} aria-hidden="true">
            <ContentKindIcon kind={art.kind} size={12.5} />
          </span>
        ) : details}
      </button>,
    );
  };

  const counts = {
    pinned: sidebarConfig.visibleSections.pinned ? resolvedPinned.length : 0,
    projects: sidebarConfig.visibleSections.projects
      ? projectGroups.reduce((sum, group) => sum + Math.max(group.items.length, 1), 0) : 0,
    sessions: sidebarConfig.visibleSections.sessions ? standaloneFeed.length : 0,
  };
  const total = counts.pinned + counts.projects + counts.sessions;
  const resultCount = searchScope === 'all' ? total : counts[searchScope];
  const noSearchMatches = query && !resultCount;
  const scopes: Scope[] = ['all', 'projects', 'sessions', 'pinned'];
  // Settings also makes background panes inert; the collapsed rail stays interactive.

  return (
    <div className="side-wrap" style={{ width }}>
      <aside className={`side density-${sidebarConfig.density}`} aria-label={dict.sidebarLabel}>
        <div className="side-top-bar">
          <div className="side-head-tools" ref={customizeRef}>
            {!sidebarConfig.showFooter ? (
              <button className="icon-btn sm" type="button" onClick={onOpenSettings}
                title={dict.settings} aria-label={dict.settings}><Settings size={16} /></button>
            ) : null}
            {!sidebarConfig.visibleSections.nav || !sidebarConfig.visibleNavItems.more ? (
              <button ref={customizeButton} className="icon-btn sm rail-customize-btn" type="button" onClick={() => setCustomizeOpen((v) => !v)}
                title={dict.customizeSidebar} aria-label={dict.customizeSidebar}>
                <SlidersHorizontal size={16} />
              </button>
            ) : null}
            <button
              type="button"
              className={`icon-btn sm${searchOpen ? ' active' : ''}`}
              onClick={() => (visible ? onToggleSearch() : onShowSearch())}
              title={`${dict.search} (${modKey('K')})`}
              aria-label={dict.search}
              aria-expanded={searchOpen}
            >
              <Search size={17} />
            </button>
            <button
              type="button"
              className="icon-btn sm rail-toggle-btn"
              onClick={onToggleRail}
              title={`${dict.hideSidebar} (${modKey('B')})`}
              aria-label={dict.hideSidebar}
            >
              <PanelLeft size={17} />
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
          <button
            type="button"
            className="side-brand-btn"
            onClick={() => {
              setCustomizeOpen(false);
              newScopedChat();
            }}
            title={dict.newSession}
            aria-label={`${dict.appName} · ${dict.newSession}`}
          >
            <span className="side-brand-title">{dict.appName}</span>
          </button>
        </div>

        {/* Inline Quick Search */}
        {searchOpen ? (
          <div className="side-search">
            <div className="side-search-box">
              <Search size={13} />
              <input
                ref={searchInputRef}
                type="text"
                maxLength={256}
                value={searchQuery}
                onChange={(event) => onSearchChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopPropagation();
                    onToggleSearch();
                  } else if (query && ['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) {
                    event.preventDefault();
                    const results = scrollRef.current?.querySelectorAll<HTMLButtonElement>(resultSelector);
                    if (!results?.length) return;
                    if (event.key === 'Enter') results[0].click();
                    else results[event.key === 'ArrowUp' ? results.length - 1 : 0].focus();
                  }
                }}
                placeholder={zh ? '搜索对话、项目或模型' : 'Chats, projects or models'}
                aria-label={dict.search}
              />
              {query && <span className="side-result-count" role="status">{resultCount}</span>}
              {searchQuery ? (
                <button
                  type="button"
                  className="icon-btn sm"
                  onClick={() => { onSearchChange(''); searchInputRef.current?.focus(); }}
                  aria-label={dict.clearSearch}
                >
                  <X size={12} />
                </button>
              ) : null}
            </div>
            {query && (
              <div className="side-scopes">
                {scopes.map(id => {
                  if (!scopeAvailable(id)) return null;
                  return (
                    <button type="button" key={id} data-scope={id} aria-pressed={id === searchScope}
                      onClick={() => { setScope(id); searchInputRef.current?.focus(); }}>
                      {id === 'all' ? dict.filterAll : sectionLabel(id)}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}

        {/* Keep section actions available even when a list is empty. */}
        <nav className="side-scroll" aria-label={dict.sidebarNavLabel} ref={scrollRef}
          onKeyDown={event => {
            if (!query || event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented ||
                !(event.target instanceof HTMLButtonElement) || !event.target.matches(resultSelector)) return;
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              searchInputRef.current?.focus();
            } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault();
              const results = [...event.currentTarget.querySelectorAll<HTMLButtonElement>(resultSelector)];
              const next = results.indexOf(event.target) + (event.key === 'ArrowDown' ? 1 : -1);
              (results[next] || searchInputRef.current)?.focus();
            }
          }}>
          {sidebarConfig.sectionOrder.map((secId) => {
            if (!sidebarConfig.visibleSections[secId] || (query && secId === 'nav') ||
                (searchScope !== 'all' && secId !== searchScope)) return null;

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
                          aria-haspopup={navId === 'more' ? 'menu' : undefined}
                          onKeyDown={navId === 'more' ? event => {
                            if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                              event.preventDefault();
                              setMoreExpanded(true);
                            }
                          } : undefined}
                          aria-current={meta.active && navId !== 'more' ? 'page' : undefined}
                          onClick={meta.onClick}
                          aria-expanded={navId === 'more' ? moreExpanded : undefined}
                          title={navId === 'newChat' ? `${meta.label} (${modKey('N')})` : meta.label}
                          data-tip={meta.label}
                        >
                          <span className="side-nav-ico">{meta.icon}</span>
                          <span className="side-nav-label">{meta.label}</span>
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
                  <h2 className="sec-hdr">{dict.sectionPinned}</h2>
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
                <SidebarProjects key="projects" dict={dict} groups={projectGroups}
                  activeId={activeContentId ? null : activeId}
                  query={query} visible={visible}
                  onAdd={onAddProject} onNew={onNewChatInProject}
                  renderThread={(item, movement) => renderFeedRow(item, undefined, movement)}
                />
              );
            }

            return (
              <SidebarChats key="sessions" dict={dict} items={standaloneFeed}
                visible={visible} query={query} limit={sidebarConfig.recentsLimit}
                current={activeContentId ? 'generated:' + activeContentId : activeId ? 'session:' + activeId : null}
                showGenerated={sidebarConfig.includeGeneratedInRecents}
                onToggleGenerated={() => {
                  onRecentsFilterChange('all');
                  onUpdateSidebarConfig({ includeGeneratedInRecents: !sidebarConfig.includeGeneratedInRecents });
                }}
                onNew={newScopedChat} renderThread={renderFeedRow}
              />
            );
          })}

          {noSearchMatches ? (
            <div className="side-empty">{dict.noMatchingSessions}</div>
          ) : null}
        </nav>

        {moreExpanded && (
          <SidebarMenu anchor={moreButton} label={dict.navMore} placement="right"
            onClose={() => setMoreExpanded(false)}
            items={[
              ...(['board', 'schedule', 'media', 'video'] as const)
                .filter(id => !sidebarConfig.visibleNavItems[id])
                .map(id => {
                  const { icon, label, onClick } = navItemMeta(id);
                  return { id, icon, label, onSelect: onClick };
                }),
              { id: 'gallery', icon: <Image size={16} />, label: dict.gallery, onSelect: onGallery },
              ...(!sidebarConfig.visibleNavItems.packages
                ? [{ id: 'packages', icon: <Package size={16} />, label: dict.packages, onSelect: onOpenPackages }]
                : []),
              { id: 'customize', divider: true, icon: <SlidersHorizontal size={16} />,
                label: dict.customizeSidebar,
                onSelect: () => setCustomizeOpen(true) },
            ]}
          />
        )}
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
