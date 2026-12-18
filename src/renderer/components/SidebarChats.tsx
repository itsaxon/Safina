import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { CalendarPlus, Clock3, Files } from 'lucide-react';
import { MESSAGES, type Dict } from '../i18n';
import type { FeedEntry } from './Sidebar';
import { SidebarRows } from './SidebarRows';
import { SidebarSectionHeader } from './SidebarMenu';

const STORAGE_KEY = 'safina:chat-list-v1';
const labels = {
  zh: { options: '对话选项', recent: '最近更新', created: '创建时间', generated: '显示生成内容' },
  en: { options: 'Chat options', recent: 'Last updated', created: 'Date created', generated: 'Show generated content' },
};

function readPreferences() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return {
      folded: value.folded === true,
      byCreation: value.byCreation === true,
      foldTouched: value.foldTouched === true,
    };
  } catch {
    return { folded: false, byCreation: false, foldTouched: false };
  }
}

type Props = {
  items: FeedEntry[];
  dict: Dict;
  visible: boolean;
  query: string;
  autoFold: boolean;
  limit: number;
  current: string | null;
  showGenerated: boolean;
  onToggleGenerated(): void;
  onNew(): void;
  renderThread(item: FeedEntry): ReactNode;
};

export function SidebarChats({
  items, dict, visible, query, autoFold, limit, current, showGenerated, onToggleGenerated, onNew, renderThread,
}: Props) {
  const text = dict === MESSAGES.zh ? labels.zh : labels.en;
  const [prefs, setPrefs] = useState(readPreferences);
  const [searchFolded, setSearchFolded] = useState(false);
  const searching = Boolean(query);
  // Until the user folds the section themselves, an empty chat list folds as
  // soon as the project list has sessions (and opens again if it gains some).
  const folded = searching
    ? searchFolded
    : prefs.foldTouched ? prefs.folded : (prefs.folded || autoFold);
  const { byCreation } = prefs;
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs)); } catch { /* Keep in memory. */ }
  }, [prefs]);
  // Searching temporarily reveals all matching rows, preserving the normal list.
  useEffect(() => setSearchFolded(false), [query]);

  const sorted = useMemo(() => {
    const date = (item: FeedEntry) => byCreation && item.kind === 'session' ? item.session.createdAt : item.timestamp;
    // Keep in-flight chats visible above the recent-items cutoff in the default view.
    const running = (item: FeedEntry) => Number(item.kind === 'session' && item.session.status === 'running');
    return [...items].sort((a, b) =>
      (!byCreation && running(b) - running(a)) || date(b) - date(a) || b.timestamp - a.timestamp,
    );
  }, [items, byCreation]);
  if (searching && !sorted.length) return null;
  const createChat = () => {
    setPrefs({ ...prefs, folded: false, foldTouched: true });
    onNew();
  };

  return (
    <div className="side-sec">
      <SidebarSectionHeader section="chat" label={dict.sectionSessions}
        visible={visible} searching={searching} folded={folded}
        menuLabel={text.options} createLabel={dict.newSession}
        onToggle={() => searching ? setSearchFolded(!folded) : setPrefs({ ...prefs, folded: !folded, foldTouched: true })}
        onCreate={createChat}
        items={[
          { id: 'chat-recent', label: text.recent, icon: <Clock3 size={16} />, checked: !byCreation,
            onSelect: () => setPrefs({ ...prefs, byCreation: false }) },
          { id: 'chat-created', label: text.created, icon: <CalendarPlus size={16} />, checked: byCreation,
            onSelect: () => setPrefs({ ...prefs, byCreation: true }) },
          { id: 'chat-generated', label: text.generated, icon: <Files size={16} />, divider: true,
            checkbox: true, checked: showGenerated, onSelect: onToggleGenerated },
        ]}
      />
      {!folded && (
        <div className="sec-list chat-list">
          {sorted.length === 0 ? (
            <div className="side-empty">{dict.noSessions}</div>
          ) : (
            <SidebarRows key={query || limit} items={sorted} dict={dict}
              limit={searching ? 30 : limit} auto={!searching && limit === 50}
              current={current ? sorted.find(item => item.key === current) : undefined}>
              {item => renderThread(item)}
            </SidebarRows>
          )}
        </div>
      )}
    </div>
  );
}
