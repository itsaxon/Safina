import { useEffect, useMemo, useRef, useState } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import {
  ArrowUpDown, Calendar, Ellipsis, Folder, FolderOpen, GripVertical,
  Maximize2, Minimize2, Pencil, Pin, PinOff, SquarePen, X,
} from 'lucide-react';
import { MESSAGES, type Dict } from '../i18n';
import type { WorkspaceEntry } from './Sidebar';
import { SidebarRows } from './SidebarRows';
import { SidebarMenu, SidebarSectionHeader } from './SidebarMenu';

const STORAGE_KEY = 'safina:project-list-v1';
const labels = {
  zh: {
    options: '项目选项', create: '新建项目', more: '项目操作', pin: '置顶', unpin: '取消置顶',
    edit: '编辑', remove: '移除', sort: '聊天排序方式', recent: '最近更新', manual: '手动排序',
    collapse: '折叠所有项目', expand: '展开所有项目', move: '拖动或按 Alt + ↑ / ↓ 调整顺序',
  },
  en: {
    options: 'Project options', create: 'New project', more: 'Project actions', pin: 'Pin', unpin: 'Unpin',
    edit: 'Edit', remove: 'Remove', sort: 'Sort chats by', recent: 'Last updated', manual: 'Manual',
    collapse: 'Collapse all projects', expand: 'Expand all projects', move: 'Drag or press Alt + ↑ / ↓ to reorder',
  },
};

type SearchExpansion = { folded: boolean; collapsed: string[] };
type Order = Record<string, string[]>;
type Preferences = {
  folded: boolean;
  foldTouched: boolean;
  expanded: string[];
  pinned: string[];
  names: Record<string, string>;
  manual: boolean;
  order: Order;
};
const searchExpanded: SearchExpansion = { folded: false, collapsed: [] };

function readPreferences(): Preferences {
  const isList = (v: unknown): v is string[] => Array.isArray(v) && v.every(s => typeof s === 'string');
  const isRecord = (v: unknown): v is Record<string, string> =>
    Boolean(v) && typeof v === 'object' && !Array.isArray(v) && Object.values(v as Record<string, unknown>).every(s => typeof s === 'string');
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return {
      folded: value.folded === true,
      foldTouched: value.foldTouched === true,
      expanded: isList(value.expanded) ? value.expanded : [],
      pinned: isList(value.pinned) ? value.pinned : [],
      names: isRecord(value.names) ? value.names : {},
      manual: value.manual === true,
      order: value.order && typeof value.order === 'object' && Object.values(value.order).every(isList) ? value.order : {},
    };
  } catch {
    return { folded: false, foldTouched: false, expanded: [], pinned: [], names: {}, manual: false, order: {} };
  }
}

// New rows start above manually arranged ones. The first appearance of a
// project or chat fixes its place, so incoming messages can't reshuffle it.
function ordered<T>(items: T[], saved: string[] | undefined, id: (item: T) => string): T[] {
  if (!saved?.length) return items;
  const rank = new Map(saved.map((key, index) => [key, index]));
  return [...items].sort((a, b) => (rank.get(id(a)) ?? -1) - (rank.get(id(b)) ?? -1));
}

export type ProjectMovement = ButtonHTMLAttributes<HTMLButtonElement> & { 'data-insert'?: 'before' | 'after' };
type Props<T> = {
  groups: { workspace: WorkspaceEntry; items: T[] }[];
  dict: Dict;
  activeId: string | null;
  query: string;
  visible: boolean;
  autoFold: boolean;
  onNew(cwd: string): void;
  onAddProject?(): void;
  onDeleteProject?(workspace: WorkspaceEntry): void;
  renderThread(item: T, movement: ProjectMovement): ReactNode;
};

export function SidebarProjects<T extends { id: string }>({
  groups, dict, activeId, query, visible, autoFold, onNew, onAddProject, onDeleteProject, renderThread,
}: Props<T>) {
  const searching = Boolean(query);
  const text = dict === MESSAGES.zh ? labels.zh : labels.en;
  const [prefs, setPrefs] = useState(readPreferences);
  const [searchExpansion, setSearchExpansion] = useState(searchExpanded);
  // Until the user folds the section themselves, an empty project list folds
  // as soon as the chat list has sessions (and opens again if it gains some).
  const folded = searching
    ? searchExpansion.folded
    : prefs.foldTouched ? prefs.folded : (prefs.folded || autoFold);
  const dragging = useRef<{ list: string; id: string } | null>(null);
  const [over, setOver] = useState<{ list: string; id: string; before: boolean }>();
  const [menuKey, setMenuKey] = useState<string | null>(null);
  const menuAnchor = useRef<HTMLButtonElement | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const manual = prefs.manual;

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs)); } catch { /* Session-only if storage is unavailable. */ }
  }, [prefs]);
  useEffect(() => setSearchExpansion(searchExpanded), [visible, query]);
  useEffect(() => { if (!visible) setMenuKey(null); }, [visible]);
  useEffect(() => {
    if (editingKey) {
      requestAnimationFrame(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      });
    }
  }, [editingKey]);

  const pinnedList = prefs.pinned ?? [];
  const customNames = prefs.names ?? {};
  const pinnedSet = useMemo(() => new Set(pinnedList), [pinnedList]);
  const rows = useMemo(() => {
    const base = !manual ? groups : ordered(groups, prefs.order.projects, g => g.workspace.key).map(({ workspace, items }) => ({
      workspace,
      items: ordered(items, prefs.order[workspace.key], item => item.id),
    }));
    if (!pinnedList.length) return base;
    const pinnedRank = new Map(pinnedList.map((key, index) => [key, index]));
    return [...base].sort((a, b) => {
      const ra = pinnedRank.get(a.workspace.key);
      const rb = pinnedRank.get(b.workspace.key);
      if (ra !== undefined && rb !== undefined) return ra - rb;
      if (ra !== undefined) return -1;
      if (rb !== undefined) return 1;
      return 0;
    });
  }, [groups, manual, prefs.order, pinnedList]);
  const projects = rows.map(g => g.workspace.key);
  const expandedKeys = useMemo(() => new Set(prefs.expanded), [prefs.expanded]);
  const searchCollapsedKeys = useMemo(() => new Set(searchExpansion.collapsed), [searchExpansion.collapsed]);
  const isProjectCollapsed = (key: string) => searching ? searchCollapsedKeys.has(key) : !expandedKeys.has(key);
  const allCollapsed = projects.length > 0 && projects.every(isProjectCollapsed);
  useEffect(() => {
    if (!manual || searching || !rows.length) return;
    // Saved folders arrive before their sessions at startup. Merge additions
    // without erasing order for rows that are still loading, pinned or hidden.
    const additions: Order = {};
    const remember = (key: string, ids: string[]) => {
      const saved = prefs.order[key] ?? [];
      const seen = new Set(saved);
      const fresh = ids.filter(id => !seen.has(id));
      if (fresh.length) additions[key] = [...fresh, ...saved];
    };
    remember('projects', rows.map(g => g.workspace.key));
    for (const { workspace, items } of rows) remember(workspace.key, items.map(item => item.id));
    if (Object.keys(additions).length) {
      setPrefs(prev => ({ ...prev, order: { ...prev.order, ...additions } }));
    }
  }, [manual, searching, rows, prefs.order]);

  function setFolded(next: boolean) {
    if (searching) setSearchExpansion(prev => ({ ...prev, folded: next }));
    else setPrefs(prev => ({ ...prev, folded: next, foldTouched: true }));
  }
  function setProjectOpen(key: string, open: boolean) {
    if (searching) {
      setSearchExpansion(prev => ({
        ...prev,
        collapsed: open ? prev.collapsed.filter(k => k !== key) : prev.collapsed.includes(key) ? prev.collapsed : [...prev.collapsed, key],
      }));
    } else {
      setPrefs(prev => ({
        ...prev,
        expanded: open ? (prev.expanded.includes(key) ? prev.expanded : [...prev.expanded, key]) : prev.expanded.filter(k => k !== key),
      }));
    }
  }
  function toggleAllProjects() {
    if (searching) {
      setSearchExpansion({ folded: false, collapsed: allCollapsed ? [] : projects });
    } else {
      setPrefs(prev => ({ ...prev, folded: false, foldTouched: true, expanded: allCollapsed ? projects : [] }));
    }
  }
  function movement(list: string, ids: string[], id: string): ProjectMovement {
    if (!manual || searching || ids.length < 2) return {};
    const reorder = (source: string, index: number) => {
      const from = ids.indexOf(source);
      if (from < 0 || index < 0 || index >= ids.length || from === index) return;
      const next = [...ids];
      next.splice(from, 1);
      next.splice(index, 0, source);
      setPrefs(prev => ({ ...prev, order: { ...prev.order, [list]: next } }));
    };

    return {
      draggable: true,
      'aria-keyshortcuts': 'Alt+ArrowUp Alt+ArrowDown',
      'aria-description': text.move,
      'data-insert': over?.list === list && over.id === id ? (over.before ? 'before' : 'after') : undefined,
      onKeyDown(event) {
        if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        reorder(id, ids.indexOf(id) + (event.key === 'ArrowUp' ? -1 : 1));
        const target = event.currentTarget;
        requestAnimationFrame(() => target.focus());
      },
      onDragStart(event) {
        dragging.current = { list, id };
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('application/x-safina-row', 'move');
      },
      onDragOver(event) {
        const from = dragging.current;
        if (!from || from.list !== list || from.id === id) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        if (over?.list !== list || over.id !== id) setOver({ list, id, before: ids.indexOf(from.id) > ids.indexOf(id) });
      },
      onDragLeave(event) {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setOver(undefined);
      },
      onDrop(event) {
        const from = dragging.current;
        if (!from || from.list !== list) return;
        event.preventDefault();
        reorder(from.id, ids.indexOf(id));
        dragging.current = null;
        setOver(undefined);
      },
      onDragEnd() {
        dragging.current = null;
        setOver(undefined);
      },
    };
  }

  return (
    <div className="side-sec">
      <SidebarSectionHeader section="proj" label={dict.sectionProjects}
        visible={visible} searching={searching} folded={folded}
        menuLabel={text.options} createLabel={text.create}
        onToggle={() => setFolded(!folded)}
        onCreate={onAddProject ? () => { setFolded(false); onAddProject(); } : undefined}
        items={[
          { id: 'sort', icon: <ArrowUpDown size={16} />, label: text.sort, children: [
            { id: 'recent', icon: <Calendar size={16} />, label: text.recent, checked: !manual,
              onSelect: () => setPrefs(prev => ({ ...prev, manual: false })) },
            { id: 'manual', icon: <GripVertical size={16} />, label: text.manual, checked: manual,
              onSelect: () => setPrefs(prev => ({ ...prev, manual: true })) },
          ] },
          { id: 'toggle-projects', divider: true, label: allCollapsed ? text.expand : text.collapse,
            icon: allCollapsed ? <Maximize2 size={16} /> : <Minimize2 size={16} />,
            onSelect: toggleAllProjects },
        ]}
      />
      {!folded && (
        <div className="sec-list proj-list">
          {rows.length === 0 ? (
            <div className="side-empty">{dict.noProjects}</div>
          ) : (
            <SidebarRows key={query} items={rows} dict={dict} limit={14} auto
              current={activeId ? rows.find(row => row.items.some(it => it.id === activeId)) : undefined}>
              {({ workspace, items }) => {
                const { key, cwd } = workspace;
                const displayName = customNames[key] || workspace.label;
                const isPinned = pinnedSet.has(key);
                const isCollapsed = isProjectCollapsed(key);
                const isEditing = editingKey === key;
                const isMenuOpen = menuKey === key;
                const open = () => setProjectOpen(key, true);
                const active = activeId ? items.find(it => it.id === activeId) : undefined;
                const move = movement('projects', projects, key);
                const chats = manual && !isCollapsed && !searching ? items.map(item => item.id) : [];
                const commitRename = () => {
                  const trimmed = editingName.trim();
                  setPrefs(prev => {
                    const names = { ...(prev.names ?? {}) };
                    if (trimmed && trimmed !== workspace.label) names[key] = trimmed;
                    else delete names[key];
                    return { ...prev, names };
                  });
                  setEditingKey(null);
                };
                return (
                  <div className="proj-group" key={key}>
                    <div className="proj-row-wrap" data-menu-open={isMenuOpen || undefined}>
                      {isEditing ? (
                        <div className="proj-row proj-row-editing">
                          <span className="proj-ico">
                            {isCollapsed ? <Folder size={16} /> : <FolderOpen size={16} />}
                          </span>
                          <input
                            ref={renameInputRef}
                            className="proj-rename-input"
                            value={editingName}
                            onChange={e => setEditingName(e.target.value)}
                            onBlur={commitRename}
                            onKeyDown={e => {
                              if (e.key === 'Enter') { e.preventDefault(); commitRename(); }
                              else if (e.key === 'Escape') { e.preventDefault(); setEditingKey(null); }
                            }}
                          />
                        </div>
                      ) : (
                        <>
                          <button {...move} className={active ? 'proj-row has-active' : 'proj-row'} type="button"
                            title={move.draggable ? cwd + '\n' + text.move : cwd}
                            aria-expanded={items.length ? !isCollapsed : undefined}
                            onClick={() => {
                              if (!items.length) { open(); onNew(cwd); }
                              else setProjectOpen(key, isCollapsed);
                            }}>
                            <span className="proj-ico">
                              {isCollapsed ? <Folder size={16} /> : <FolderOpen size={16} />}
                              {move.draggable && <GripVertical size={14} />}
                            </span>
                            <span className="proj-name">{displayName}</span>
                            {isPinned && <Pin size={12} className="proj-pin-ico" aria-hidden="true" />}
                          </button>
                          <div className="proj-row-actions">
                            <button
                              type="button"
                              className="proj-more-btn"
                              title={text.more}
                              aria-label={`${displayName} ${text.more}`}
                              aria-haspopup="menu"
                              aria-expanded={isMenuOpen}
                              onClick={event => {
                                if (isMenuOpen) {
                                  setMenuKey(null);
                                } else {
                                  menuAnchor.current = event.currentTarget;
                                  setMenuKey(key);
                                }
                              }}
                            >
                              <Ellipsis size={15} />
                            </button>
                            <button type="button" className="proj-add-btn" title={dict.newChatInProject} aria-label={dict.newChatInProject}
                              onClick={() => { open(); onNew(cwd); }}>
                              <SquarePen size={14} />
                            </button>
                          </div>
                          {isMenuOpen && (
                            <SidebarMenu
                              anchor={menuAnchor}
                              placement="below"
                              label={`${displayName} ${text.more}`}
                              onClose={() => setMenuKey(null)}
                              items={[
                                {
                                  id: 'pin',
                                  icon: isPinned ? <PinOff size={15} /> : <Pin size={15} />,
                                  label: isPinned ? text.unpin : text.pin,
                                  onSelect: () => setPrefs(prev => {
                                    const current = prev.pinned ?? [];
                                    return {
                                      ...prev,
                                      pinned: current.includes(key) ? current.filter(k => k !== key) : [key, ...current],
                                    };
                                  }),
                                },
                                {
                                  id: 'edit',
                                  icon: <Pencil size={15} />,
                                  label: text.edit,
                                  onSelect: () => {
                                    setEditingName(displayName);
                                    setEditingKey(key);
                                  },
                                },
                                ...(onDeleteProject ? [{
                                  id: 'delete',
                                  divider: true,
                                  icon: <X size={15} />,
                                  label: text.remove,
                                  onSelect: () => onDeleteProject({ ...workspace, label: displayName }),
                                }] : []),
                              ]}
                            />
                          )}
                        </>
                      )}
                    </div>
                    {!isCollapsed && items.length > 0 && (
                      <div className="proj-children">
                        <SidebarRows items={items} current={active} dict={dict} limit={searching ? 20 : 6}>
                          {item => renderThread(item, movement(key, chats, item.id))}
                        </SidebarRows>
                      </div>
                    )}
                  </div>
                );
              }}
            </SidebarRows>
          )}
        </div>
      )}
    </div>
  );
}
