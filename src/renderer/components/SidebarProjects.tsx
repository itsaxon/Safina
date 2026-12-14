import { useEffect, useMemo, useRef, useState } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { ArrowUpDown, Calendar, Folder, FolderOpen, GripVertical, Maximize2, Minimize2, Plus } from 'lucide-react';
import { MESSAGES, type Dict } from '../i18n';
import type { WorkspaceEntry } from './Sidebar';
import { SidebarRows } from './SidebarRows';
import { SidebarSectionHeader } from './SidebarMenu';

const STORAGE_KEY = 'safine:project-list-v1';
const labels = {
  zh: {
    options: '项目选项', sort: '聊天排序方式', recent: '最近更新', manual: '手动排序',
    collapse: '折叠所有项目', expand: '展开所有项目', move: '拖动或按 Alt + ↑ / ↓ 调整顺序',
  },
  en: {
    options: 'Project options', sort: 'Sort chats by', recent: 'Last updated', manual: 'Manual',
    collapse: 'Collapse all projects', expand: 'Expand all projects', move: 'Drag or press Alt + ↑ / ↓ to reorder',
  },
};

type Expansion = { folded: boolean; collapsed: string[] };
type Order = Record<string, string[]>;
type Preferences = Expansion & { manual: boolean; order: Order };
const expanded: Expansion = { folded: false, collapsed: [] };

function readPreferences(): Preferences {
  const isList = (v: unknown): v is string[] => Array.isArray(v) && v.every(s => typeof s === 'string');
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return {
      folded: value.folded === true,
      collapsed: isList(value.collapsed) ? value.collapsed : [],
      manual: value.manual === true,
      order: value.order && typeof value.order === 'object' && Object.values(value.order).every(isList) ? value.order : {},
    };
  } catch {
    return { ...expanded, manual: false, order: {} };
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
  onAdd(): void;
  onNew(cwd: string): void;
  renderThread(item: T, movement: ProjectMovement): ReactNode;
};

export function SidebarProjects<T extends { id: string }>({
  groups, dict, activeId, query, visible, onAdd, onNew, renderThread,
}: Props<T>) {
  const searching = Boolean(query);
  const text = dict === MESSAGES.zh ? labels.zh : labels.en;
  const [prefs, setPrefs] = useState(readPreferences);
  const [searchExpansion, setSearchExpansion] = useState(expanded);
  const { folded, collapsed } = searching ? searchExpansion : prefs;
  const dragging = useRef<{ list: string; id: string } | null>(null);
  const [over, setOver] = useState<{ list: string; id: string; before: boolean }>();
  const manual = prefs.manual;

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs)); } catch { /* Session-only if storage is unavailable. */ }
  }, [prefs]);
  useEffect(() => setSearchExpansion(expanded), [visible, query]);

  const rows = useMemo(() => {
    if (!manual) return groups;
    return ordered(groups, prefs.order.projects, g => g.workspace.key).map(({ workspace, items }) => ({
      workspace,
      items: ordered(items, prefs.order[workspace.key], item => item.id),
    }));
  }, [groups, manual, prefs.order]);
  const projects = rows.map(g => g.workspace.key);
  const collapsedKeys = useMemo(() => new Set(collapsed), [collapsed]);
  const allCollapsed = projects.length > 0 && projects.every(key => collapsedKeys.has(key));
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

  function expand(change: Partial<Expansion>) {
    if (searching) setSearchExpansion(prev => ({ ...prev, ...change }));
    else setPrefs(prev => ({ ...prev, ...change }));
  }
  const createProject = () => {
    expand({ folded: false });
    onAdd();
  };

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
        event.dataTransfer.setData('application/x-safine-row', 'move');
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
        menuLabel={text.options} createLabel={dict.newProject}
        onToggle={() => expand({ folded: !folded })}
        onCreate={createProject}
        items={[
          { id: 'sort', icon: <ArrowUpDown size={16} />, label: text.sort, children: [
            { id: 'recent', icon: <Calendar size={16} />, label: text.recent, checked: !manual,
              onSelect: () => setPrefs(prev => ({ ...prev, manual: false })) },
            { id: 'manual', icon: <GripVertical size={16} />, label: text.manual, checked: manual,
              onSelect: () => setPrefs(prev => ({ ...prev, manual: true })) },
          ] },
          { id: 'toggle-projects', divider: true, label: allCollapsed ? text.expand : text.collapse,
            icon: allCollapsed ? <Maximize2 size={16} /> : <Minimize2 size={16} />,
            onSelect: () => expand({ folded: false, collapsed: allCollapsed ? [] : projects }) },
        ]}
      />
      {!folded && (
        <div className="sec-list proj-list">
          {rows.length === 0 ? (
            <div className="side-empty side-empty-action">
              <span>{dict.noProjects}</span>
              <button type="button" className="side-empty-btn" onClick={createProject}>
                {dict.newProject}
              </button>
            </div>
          ) : (
            <SidebarRows key={query} items={rows} dict={dict} limit={14} auto
              current={activeId ? rows.find(row => row.items.some(it => it.id === activeId)) : undefined}>
              {({ workspace, items }) => {
                const { key, cwd } = workspace;
                const isCollapsed = collapsedKeys.has(key);
                const open = () => expand({ collapsed: collapsed.filter(k => k !== key) });
                const active = activeId ? items.find(it => it.id === activeId) : undefined;
                const move = movement('projects', projects, key);
                const chats = manual && !isCollapsed && !searching ? items.map(item => item.id) : [];
                return (
                  <div className="proj-group" key={key}>
                    <div className="proj-row-wrap">
                      <button {...move} className={active ? 'proj-row has-active' : 'proj-row'} type="button"
                        title={move.draggable ? cwd + '\n' + text.move : cwd}
                        aria-expanded={items.length ? !isCollapsed : undefined}
                        onClick={() => {
                          if (!items.length) { open(); onNew(cwd); }
                          else if (isCollapsed) open();
                          else expand({ collapsed: [...collapsed, key] });
                        }}>
                        <span className="proj-ico">
                          {isCollapsed ? <Folder size={16} /> : <FolderOpen size={16} />}
                          {move.draggable && <GripVertical size={14} />}
                        </span>
                        <span className="proj-name">{workspace.label}</span>
                        {isCollapsed && items.length > 0 && <span className="proj-cnt">{items.length}</span>}
                      </button>
                      <button type="button" className="proj-add-btn" title={dict.newChatInProject} aria-label={dict.newChatInProject}
                        onClick={() => { open(); onNew(cwd); }}>
                        <Plus size={13} />
                      </button>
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
