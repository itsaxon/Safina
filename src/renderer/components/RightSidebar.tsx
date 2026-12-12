import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import {
  ArrowUpRight, Bot, Check, ChevronDown, ChevronRight, CircleAlert, CircleCheck,
  Code2, Copy, ExternalLink, FileCode2, FileDiff, FileText, Folder, FolderOpen,
  GitBranch, Globe, Images, LayoutGrid, Loader2, Maximize2,
  Minimize2, PanelRightClose, Plus, Presentation, RefreshCw, Search, Shapes,
  Terminal, WrapText, X,
} from 'lucide-react';
import type {
  GeneratedContentItem, SessionMeta, ThemeAppearance, ToolCall, TranscriptItem,
  WorkspaceDiffResult, WorkspaceFileEntry,
} from '@shared/types';
import { getPi } from '../api';
import { MESSAGES, type Dict } from '../i18n';
import type { PinnedEntry } from '../ui-types';
import { basename, extractInputPath, isRecord, summarizeInput } from '../utils';
import ContentViewerDrawer from './ContentViewerDrawer';
import DiffDrawer from './DiffDrawer';
import './RightSidebar.css';

type RightSidebarProps = {
  dict: Dict;
  theme: ThemeAppearance;
  session?: SessionMeta | null;
  activeCwd?: string | null;
  items: TranscriptItem[];
  generatedItems: GeneratedContentItem[];
  diffSummary?: WorkspaceDiffResult | null;
  diffLoading: boolean;
  diffOpen: boolean;
  activeContent: GeneratedContentItem | null;
  pinnedEntries: PinnedEntry[];
  onOpenGenerated(item: GeneratedContentItem): void;
  onTogglePin(item: GeneratedContentItem): void;
  onToggleDiff(): void;
  onRefreshDiff(): void;
  onReviewDiff(diff: WorkspaceDiffResult): void;
  onOpenEditor(cwd: string): void;
  onOpenExplorer(cwd: string): void;
  onPickFolder(): void;
  onOpenMedia(): void;
  onOpenTree(): void;
  onOverview(): void;
  onClose(): void;
};

const labels = {
  zh: {
    start: '新标签页', closeTab: '关闭标签页', expand: '放大工作台', shrink: '还原工作台',
    search: '搜索项目文件或输入网址', url: '输入网址', external: '在浏览器中打开',
    invalidUrl: '请输入有效的 http 或 https 网址。', noMatch: '没有找到匹配的文件',
    noFiles: '未找到项目文件', open: '快捷打开', files: '项目文件',
    terminal: '打开终端', sources: '来源', all: '查看全部',
    noSources: '对话中附加的图片和读取的项目文件会显示在这里。', image: '图片',
    subagents: '子智能体任务', activity: '工具调用', lastTurn: '最近一轮',
    done: (n: number) => `完成 ${n} 次`, live: (n: number) => `${n} 个进行中`,
    unknown: '状态未知', unavailable: '暂不支持预览此文件，可在编辑器中打开。',
    openFailed: '无法打开，请检查路径或应用设置。', previewFailed: '无法读取项目文件，请检查文件是否存在。',
    listFailed: '无法加载项目文件。', copyFailed: '复制失败，请重试。', wrap: '自动换行',
    zoom: '查看原图', fit: '适应窗口', changes: (n: number) => `${n} 个文件有变更`,
    clean: '无待提交变更', loading: '正在加载…', choose: '选择项目文件夹',
  },
  en: {
    start: 'New tab', closeTab: 'Close tab', expand: 'Expand workspace', shrink: 'Restore workspace',
    search: 'Search project files or enter a URL', url: 'Enter a URL', external: 'Open in browser',
    invalidUrl: 'Enter a valid http or https URL.', noMatch: 'No matching files',
    noFiles: 'No project files found', open: 'Quick access', files: 'Project files',
    terminal: 'Open terminal', sources: 'Sources', all: 'View all',
    noSources: 'Attached images and files read in this chat will appear here.', image: 'Image',
    subagents: 'Subagents', activity: 'Tool calls', lastTurn: 'Latest turn',
    done: (n: number) => `${n} completed`, live: (n: number) => `${n} running`,
    unknown: 'Unknown status', unavailable: 'Preview unavailable. Open this file in your editor.',
    openFailed: 'Could not open. Check the path or app settings.', previewFailed: 'Could not read this project file.',
    listFailed: 'Could not load project files.', copyFailed: 'Could not copy. Try again.', wrap: 'Wrap lines',
    zoom: 'Actual size', fit: 'Fit to window', changes: (n: number) => `${n} changed file${n === 1 ? '' : 's'}`,
    clean: 'No pending changes', loading: 'Loading…', choose: 'Choose a project folder',
  },
};
type Labels = typeof labels.zh;

type Source =
  | { kind: 'image'; id: string; title: string; src: string; detail: string }
  | { kind: 'file'; id: string; title: string; path: string; detail: string };

type Tab =
  | { kind: 'overview' | 'start' | 'files' | 'sources' | 'generated' | 'changes'; id: string }
  | { kind: 'source'; id: string; source: Source }
  | { kind: 'content'; id: string; item: GeneratedContentItem };

const overview: Tab = { id: 'overview', kind: 'overview' };
const changes: Tab = { id: 'changes', kind: 'changes' };
const contentTab = (item: GeneratedContentItem): Tab => ({ kind: 'content', id: 'content:' + item.id, item });
const kindIcons = { page: Globe, slides: Presentation, doc: FileText, diagram: Shapes };

function fileSource(path: string): Source {
  return { kind: 'file', id: 'file:' + path, path, title: basename(path), detail: path };
}

// Only expose files in this workspace. The main process also verifies the final
// resolved path before previewing or opening any file.
function relativeFile(path: string, cwd: string): string | null {
  if (!cwd || !path) return null;
  const root = cwd.replace(/\\/g, '/').replace(/\/+$/, '') + '/';
  let relative = path.replace(/\\/g, '/').replace(/^\.\//, '');
  const windows = /^(?:[a-z]:|\/\/)/i.test(root);
  if (windows ? relative.toLowerCase().startsWith(root.toLowerCase()) : relative.startsWith(root)) {
    relative = relative.slice(root.length);
  }
  if (!relative || /^\/|[\0\r\n:]/.test(relative) || relative.split('/').some((part) =>
    part === '..' || part.toLowerCase() === '.git')) return null;
  return relative;
}

function collectContext(items: TranscriptItem[], cwd: string, t: Labels) {
  const sources = new Map<string, Source>();
  const tools: ToolCall[] = [];
  const agents: ToolCall[] = [];
  let imageNumber = 0;
  for (const item of items) {
    if (item.kind === 'message' && item.role === 'user') {
      tools.length = agents.length = 0;
      item.images?.forEach((attachment, i) => {
        const id = `image:${item.seq}:${i}`;
        sources.set(id, {
          kind: 'image', id, title: `${t.image} ${++imageNumber}`,
          src: `data:${attachment.mimeType};base64,${attachment.data}`,
          detail: attachment.mimeType.split('/').at(-1)?.toUpperCase() ?? '',
        });
      });
    }
    if (item.kind !== 'tool') continue;
    const call = item.call;
    if (/^(?:sub[_-]?agent|agent|spawn[_-]?agent|delegate[_-]?task)$/i.test(call.name)) {
      agents.push(call);
    } else {
      tools.push(call);
    }
    if (!/^(?:read|read_file|view_file|readfile)$/i.test(call.name) || call.status !== 'ok') continue;
    const path = relativeFile(extractInputPath(call.input), cwd);
    if (path) {
      const source = fileSource(path);
      sources.delete(source.id);
      sources.set(source.id, source);
    }
  }
  return { sources: [...sources.values()].reverse(), tools, agents };
}

// Streaming replaces the tail assistant message on each token. Skip rebuilding
// image URIs, source paths and activity groups until a user or tool item changes.
function createContextSelector(cwd: string, t: Labels) {
  let previous: TranscriptItem[] = [];
  let context = collectContext(previous, cwd, t);
  const relevant = (item: TranscriptItem) =>
    item.kind === 'tool' || (item.kind === 'message' && item.role === 'user');
  return (items: TranscriptItem[]) => {
    let index = 0;
    for (const item of items) {
      if (!relevant(item)) continue;
      if (previous[index] !== item) { index = -1; break; }
      index++;
    }
    if (index !== previous.length) {
      previous = items.filter(relevant);
      context = collectContext(previous, cwd, t);
    }
    return context;
  };
}

const Activity = memo(function Activity({ calls, agents, dict, t }: {
  calls: ToolCall[]; agents?: boolean; dict: Dict; t: Labels;
}) {
  const [open, setOpen] = useState(false);
  if (!calls.length) return null;
  const done = calls.filter((call) => call.status === 'ok').length;
  const failed = calls.filter((call) => call.status === 'error').length;
  const live = calls.filter((call) => call.status === 'running' || call.status === 'pending').length;
  const totals = [live && t.live(live), done && t.done(done), failed && dict.toolErrors(failed)].filter(Boolean);
  return (
    <details className="wb-activity" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary title={t.lastTurn}>
        {agents ? <Bot size={15} /> : <Terminal size={15} />}
        <span>{agents ? t.subagents : t.activity}</span>
        <span className="wb-state">{totals.join(' · ') || t.unknown}</span>
        <ChevronDown size={13} />
      </summary>
      {open ? <ul>
        {calls.map((call, index) => {
          const input = isRecord(call.input) ? call.input : {};
          const label = agents ? [input.agent, input.task ?? input.description]
            .filter((x): x is string => typeof x === 'string').join(' · ') : '';
          const title = label || summarizeInput(call.input) || call.name;
          return (
            <li key={call.id || index} title={title}>
              {call.status === 'error' ? <CircleAlert className="wb-failed" size={13} aria-label={dict.statusError} />
                : call.status === 'ok' ? <CircleCheck className="wb-ok" size={13} aria-label={t.done(1)} />
                : call.status ? <Loader2 className="spin" size={13} aria-label={dict.statusWorking} />
                : <span>·</span>}
              <span className="wb-ellipsis">{title}</span>
            </li>
          );
        })}
      </ul> : null}
    </details>
  );
});

function ImagePreview({ src, title, t }: { src: string; title: string; t: Labels }) {
  const [zoom, setZoom] = useState(false);
  return (
    <button type="button" className={`wb-image${zoom ? ' is-zoomed' : ''}`}
      title={zoom ? t.fit : t.zoom} onClick={() => setZoom((v) => !v)}>
      <img src={src} alt={title} />
    </button>
  );
}

function FilePreview({ cwd, path, dict, t, onError }: {
  cwd: string; path: string; dict: Dict; t: Labels; onError(message: string): void;
}) {
  const [preview, setPreview] = useState<{ kind: 'text' | 'image' | 'unsupported' | 'error'; content: string }>();
  const [wrap, setWrap] = useState(false);
  const [copied, setCopied] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    setPreview(undefined);
    const read = getPi().previewWorkspaceFile;
    if (!read) setPreview({ kind: 'unsupported', content: '' });
    else void read(cwd, path).then((result) => {
      if (current) setPreview(result);
    }, () => {
      if (current) setPreview({ kind: 'error', content: '' });
    });
    return () => { current = false; };
  }, [cwd, path, attempt]);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const open = async () => {
    try {
      const fn = getPi().openWorkspaceFile;
      if (!fn) throw Error();
      await fn(cwd, path);
    } catch { onError(t.openFailed); }
  };
  const copy = async () => {
    if (!preview) return;
    try {
      await navigator.clipboard.writeText(preview.content);
      setCopied(true);
    } catch { onError(t.copyFailed); }
  };

  return (
    <section className="wb-preview">
      <div className="wb-preview-bar">
        <span className="wb-ellipsis mono" title={path}>{path}</span>
        {preview?.kind === 'text' ? (
          <>
            <button type="button" className="icon-btn sm" title={t.wrap} aria-label={t.wrap}
              aria-pressed={wrap} onClick={() => setWrap((v) => !v)}><WrapText size={14} /></button>
            <button type="button" className="icon-btn sm" title={copied ? dict.copied : dict.copy}
              aria-label={copied ? dict.copied : dict.copy} onClick={copy}>
              {copied ? <Check size={14} /> : <Copy size={14} />}
            </button>
          </>
        ) : null}
        <button type="button" className="icon-btn sm" title={dict.retryLoad} aria-label={dict.retryLoad}
          onClick={() => setAttempt((n) => n + 1)}><RefreshCw size={14} /></button>
        <button type="button" className="icon-btn sm" title={dict.openInEditor} aria-label={dict.openInEditor}
          onClick={open}><ExternalLink size={14} /></button>
      </div>
      {!preview ? <div className="wb-empty" role="status">{t.loading}</div>
        : preview.kind === 'text' ? <pre className={`wb-text mono${wrap ? ' is-wrapped' : ''}`}>{preview.content}</pre>
        : preview.kind === 'image' ? <ImagePreview src={preview.content} title={path} t={t} />
        : <div className="wb-empty">{preview.kind === 'error' ? t.previewFailed : t.unavailable}</div>}
    </section>
  );
}

function SearchBox({ cwd, t, dict, filesTab, focusSearch, query, onChange, onSelect, onError }: {
  cwd: string; t: Labels; dict: Dict; filesTab: boolean; focusSearch: boolean; query: string;
  onChange(value: string): void; onSelect(source: Source): void; onError(message: string): void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<WorkspaceFileEntry[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState(0);
  const [limit, setLimit] = useState(50);
  const list = useRef<HTMLDivElement>(null);
  const value = query.trim();
  const looksLikeUrl = /^(?:[a-z][a-z0-9+.-]*:\/\/|www\.)/i.test(value);
  let url = '';
  if (looksLikeUrl) {
    try {
      const candidate = new URL(/^www\./i.test(value) ? 'https://' + value : value);
      if (/^https?:$/.test(candidate.protocol) && !candidate.username && !candidate.password) url = candidate.href;
    } catch { /* show invalid URL message */ }
  }
  const showList = Boolean(cwd && !looksLikeUrl && (filesTab || value));
  useEffect(() => {
    if (!showList) return;
    let current = true;
    setFailed(false);
    const fn = getPi().listWorkspaceFiles;
    if (!fn) setFailed(true);
    else void fn(cwd).then((results) => {
      if (current) setFiles(results);
    }, () => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [cwd, showList, attempt]);

  const matches = useMemo(() => {
    const q = value.toLowerCase().replace(/\\/g, '/');
    if (!files) return [];
    if (!q) return files;
    const rank = (file: WorkspaceFileEntry) => file.name.toLowerCase() === q ? 0 :
      file.name.toLowerCase().startsWith(q) ? 1 : 2;
    return files.filter((file) => file.path.toLowerCase().includes(q)).sort((a, b) => rank(a) - rank(b));
  }, [value, files]);

  const openUrl = async () => {
    if (!url) return;
    try {
      const open = getPi().openExternal;
      if (!open) throw Error();
      await open(url);
    } catch { onError(t.openFailed); }
  };
  const update = (v: string) => { setSelected(0); setLimit(50); onChange(v); };
  const handleKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (event.key === 'Escape' && query) {
      event.preventDefault();
      event.stopPropagation();
      update('');
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (url) void openUrl();
      else if (showList && matches[selected]) onSelect(fileSource(matches[selected].path));
    } else if (showList && matches.length && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault();
      const next = Math.max(0, Math.min(selected + (event.key === 'ArrowUp' ? -1 : 1), matches.length - 1));
      setSelected(next);
      if (next >= limit) setLimit((n) => n + 50);
      window.requestAnimationFrame(() => list.current?.children[next]?.scrollIntoView({ block: 'nearest' }));
    }
  };
  return (
    <>
      <div className="wb-search">
        <Search size={15} />
        <input ref={input} type="text" autoFocus={focusSearch} spellCheck={false}
          value={query} onChange={(e) => update(e.target.value)} onKeyDown={handleKey}
          aria-label={cwd ? t.search : t.url} placeholder={cwd ? t.search : t.url} />
        {query ? <button type="button" className="icon-btn sm" title={dict.clearSearch}
          aria-label={dict.clearSearch} onClick={() => { update(''); input.current?.focus(); }}><X size={13} /></button> : null}
      </div>
      {url ? (
        <button type="button" className="wb-row wb-result" onClick={openUrl} title={url}>
          <Globe size={15} /><span className="wb-row-title">{t.external}<small>{url}</small></span>
          <ArrowUpRight size={14} />
        </button>
      ) : looksLikeUrl || (!cwd && value) ? <div className="wb-empty">{t.invalidUrl}</div>
        : !showList ? null
        : failed ? <div className="wb-empty">{t.listFailed} <button type="button" className="wb-link" onClick={() => setAttempt((n) => n + 1)}>{dict.retryLoad}</button></div>
        : !files ? <div className="wb-empty" role="status">{t.loading}</div>
        : !matches.length ? <div className="wb-empty">{value ? t.noMatch : t.noFiles}</div>
        : (
          <div className="wb-results" ref={list}>
            {matches.slice(0, limit).map((file, idx) => (
              <button key={file.path} type="button" title={file.path} onClick={() => onSelect(fileSource(file.path))}
                className={`wb-row wb-result${selected === idx ? ' is-selected' : ''}`}>
                <FileCode2 size={15} />
                <span className="wb-row-title">{file.name}<small>{file.dir || basename(cwd)}</small></span>
                <ChevronRight size={13} />
              </button>
            ))}
            {limit < matches.length ? <button type="button" className="wb-link" onClick={() => setLimit((n) => n + 50)}>{dict.showMore}</button> : null}
          </div>
        )}
    </>
  );
}

const RightSidebar = memo(function RightSidebar({
  activeCwd, session, items, generatedItems, dict, theme, diffSummary: diff, diffLoading, diffOpen,
  activeContent, pinnedEntries, onOpenGenerated, onTogglePin, onToggleDiff, onRefreshDiff, onReviewDiff,
  onOpenEditor, onOpenExplorer, onOpenMedia, onOpenTree, onPickFolder, onOverview, onClose,
}: RightSidebarProps) {
  const t = dict === MESSAGES.zh ? labels.zh : labels.en;
  const cwd = activeCwd ?? '';
  const [expanded, setExpanded] = useState(false);
  const [tabs, setTabs] = useState<Tab[]>([overview]);
  const [localId, setLocalId] = useState(overview.id);
  const [queries, setQueries] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const sequence = useRef(0);
  const tabBar = useRef<HTMLDivElement>(null);
  const selectContext = useMemo(() => createContextSelector(cwd, t), [cwd, t]);
  const { sources, tools, agents } = useMemo(() => selectContext(items), [items, selectContext]);
  const generated = useMemo(() => generatedItems.filter((entry) =>
    session ? entry.sessionId === session.id : !cwd || entry.cwd === cwd,
  ), [generatedItems, session?.id, cwd]);

  // The title bar, /diff and inline previews can open a tab from outside the rail.
  const current: Tab = activeContent ? contentTab(activeContent) : diffOpen && cwd ? changes :
    tabs.find((tab) => tab.id === localId) ?? overview;
  const addTab = useCallback((tab: Tab) => {
    setTabs((prev) => {
      const existing = prev.find((entry) => entry.id === tab.id);
      if (!existing) return [...prev, tab];
      if (tab.kind === 'content' && existing.kind === 'content' && existing.item !== tab.item) {
        return prev.map((entry) => entry.id === tab.id ? tab : entry);
      }
      return prev;
    });
  }, []);
  useEffect(() => {
    if (activeContent) addTab(contentTab(activeContent));
    else if (diffOpen && cwd) addTab(changes);
  }, [activeContent, diffOpen, cwd, addTab]);
  useEffect(() => {
    setError('');
    tabBar.current?.querySelector('.wb-tab-slot.is-active')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [tabs, current.id]);

  const activate = (tab: Tab) => {
    addTab(tab);
    if (tab.kind === 'changes') {
      if (!diffOpen) onToggleDiff();
    } else if (tab.kind === 'content') {
      if (activeContent?.id !== tab.item.id) onOpenGenerated(tab.item);
    } else {
      setLocalId(tab.id);
      if (activeContent || diffOpen) onOverview();
    }
  };
  const openSource = (source: Source) => activate({ kind: 'source', id: source.id, source });
  const closeTab = (tab: Tab) => {
    if (tab.id === 'overview') return;
    const index = tabs.findIndex((entry) => entry.id === tab.id);
    setTabs((prev) => prev.filter((entry) => entry.id !== tab.id));
    setQueries((prev) => {
      const next = { ...prev };
      delete next[tab.id];
      return next;
    });
    if (tab.id === localId) setLocalId('overview');
    if (tab.id === current.id) activate(tabs[index - 1] ?? overview);
  };
  const tabLabel = (tab: Tab): string => {
    switch (tab.kind) {
      case 'overview': return dict.rightSidebarTitle;
      case 'changes': return dict.changesLabel;
      case 'generated': return dict.navGenerated;
      case 'content': return tab.item.title;
      case 'source': return tab.source.title;
      default: return t[tab.kind];
    }
  };
  const tabKey = (event: KeyboardEvent, tab: Tab, index: number) => {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.key === 'Delete') {
      event.preventDefault();
      closeTab(tab);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const next = (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      activate(tabs[next]);
      tabBar.current?.querySelectorAll<HTMLButtonElement>('.wb-tab')[next]?.focus();
    }
  };
  const openTerminal = async () => {
    try {
      const fn = getPi().openTerminal;
      if (!fn || !cwd) throw Error();
      await fn(cwd);
    } catch { setError(t.openFailed); }
  };
  const query = queries[current.id] ?? '';
  const search = current.kind === 'start' || current.kind === 'overview' || current.kind === 'files';
  const landing = current.kind === 'overview' || current.kind === 'start';
  const previewing = ['changes', 'source', 'content'].includes(current.kind);
  const branch = diff?.branch ?? session?.gitBranch;
  const toggleLabel = expanded ? t.shrink : t.expand;

  const sourcesList = (all: boolean) => (
    <section className="wb-section">
      <div className="wb-heading">
        <h3>{t.sources}</h3><span className="wb-count">{sources.length}</span>
        {!all && sources.length > 3 ? <button type="button" className="wb-link"
          onClick={() => activate({ kind: 'sources', id: 'sources' })}>{t.all} <ChevronRight size={12} /></button> : null}
      </div>
      {!sources.length ? <p className="wb-hint">{t.noSources}</p> : null}
      {(all ? sources : sources.slice(0, 3)).map((source) => (
        <button type="button" className="wb-row wb-source" key={source.id}
          title={source.detail} onClick={() => openSource(source)}>
          {source.kind === 'image' ? <img src={source.src} alt="" loading="lazy" /> : <FileText size={15} />}
          <span className="wb-row-title">{source.title}
            {source.kind === 'file' && source.path !== source.title ? <small>{source.path}</small> : null}
          </span>
          {source.kind === 'image' ? <span className="wb-meta">{source.detail}</span> : null}
          <ChevronRight size={13} />
        </button>
      ))}
    </section>
  );

  const generatedList = (all: boolean) => (
    <section className="wb-section">
      <div className="wb-heading">
        <h3>{dict.navGenerated}</h3><span className="wb-count">{generated.length}</span>
        {!all && generated.length > 3 ? <button type="button" className="wb-link"
          onClick={() => activate({ kind: 'generated', id: 'generated' })}>{t.all} <ChevronRight size={12} /></button> : null}
      </div>
      {!generated.length ? <p className="wb-hint">{dict.noGeneratedYet}</p> : null}
      {(all ? generated : generated.slice(0, 3)).map((item) => {
        const Icon = kindIcons[item.kind];
        return (
          <button type="button" className="wb-row" key={item.id} onClick={() => activate(contentTab(item))} title={item.title}>
            <Icon size={15} /><span className="wb-row-title">{item.title}</span><ChevronRight size={13} />
          </button>
        );
      })}
    </section>
  );

  const overviewCard = (
    <div className="wb-card">
      {cwd ? (
        <section className="wb-section">
          <div className="wb-heading">
            <h3>{dict.workingDirectory}</h3>
            <button type="button" className="icon-btn sm" title={dict.openInEditor}
              aria-label={dict.openInEditor} onClick={() => onOpenEditor(cwd)}><Code2 size={15} /></button>
            <button type="button" className="icon-btn sm" title={dict.openInExplorer}
              aria-label={dict.openInExplorer} onClick={() => onOpenExplorer(cwd)}><FolderOpen size={15} /></button>
          </div>
          <button type="button" className="wb-row wb-project" onClick={() => activate(changes)}
            title={cwd + (branch ? ` · ${branch}` : '')}>
            {branch ? <GitBranch size={16} /> : <Folder size={16} />}
            <span className="wb-row-title">
              {basename(cwd) || cwd}{branch ? <span className="wb-branch"> · {branch}</span> : null}
              <small>{diffLoading ? t.loading : !diff ? dict.diffUnavailable : !diff.isGitRepo ? dict.diffNotGit
                : diff.files.length ? t.changes(diff.files.length) : t.clean}</small>
            </span>
            {diff && diff.files.length > 0 ? (
              <span className="wb-counts num"><span className="dc-add">+{diff.totalAdditions}</span>
                <span className="dc-del">−{diff.totalDeletions}</span></span>
            ) : null}
            <ChevronRight size={13} />
          </button>
        </section>
      ) : null}
      {agents.length || tools.length ? (
        <section className="wb-section">
          <div className="wb-heading"><h3>{t.lastTurn}</h3></div>
          <Activity calls={agents} agents dict={dict} t={t} />
          <Activity calls={tools} dict={dict} t={t} />
        </section>
      ) : null}
      {session ? sourcesList(false) : null}
      {generated.length ? generatedList(false) : null}
    </div>
  );

  const actions = (
    <section className="wb-tools">
      <div className="wb-heading"><h3>{t.open}</h3></div>
      <div className="wb-action-grid">
        {cwd ? (
          <>
            <button type="button" className="wb-action" data-tool="files" onClick={() => activate({ kind: 'files', id: 'files' })}>
              <Folder size={17} />{t.files}
            </button>
            <button type="button" className="wb-action" data-tool="changes" onClick={() => activate(changes)}>
              <FileDiff size={17} />{dict.changesLabel}
            </button>
            <button type="button" className="wb-action" data-tool="terminal" onClick={openTerminal}>
              <Terminal size={17} />{t.terminal}<ArrowUpRight className="wb-out" size={12} />
            </button>
          </>
        ) : (
          <button type="button" className="wb-action" data-tool="folder" onClick={onPickFolder}>
            <FolderOpen size={17} />{t.choose}
          </button>
        )}
        <button type="button" className="wb-action" data-tool="media" onClick={onOpenMedia}>
          <Images size={17} />{dict.mediaStudio}
        </button>
        {session ? <button type="button" className="wb-action" data-tool="tree" onClick={onOpenTree}>
          <GitBranch size={17} />{dict.branchTreeTitle}
        </button> : null}
        <button type="button" className="wb-action" data-tool="generated" onClick={() => activate({ kind: 'generated', id: 'generated' })}>
          <Shapes size={17} />{dict.navGenerated}
        </button>
      </div>
    </section>
  );

  return (
    <aside className={`right-rail wb${expanded ? ' is-expanded' : ''}${previewing ? ' is-preview' : ''}`}
      aria-label={dict.rightSidebarTitle}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && expanded && !e.defaultPrevented && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.stopPropagation();
          setExpanded(false);
        }
      }}>
      <header className="wb-bar">
        <div className="wb-tabs" role="tablist" ref={tabBar} aria-label={dict.rightSidebarTitle}
          onWheel={(e) => { if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY; }}>
          {tabs.map((tab, index) => {
            const selected = tab.id === current.id;
            const title = tabLabel(tab);
            return (
              <div key={tab.id} className={`wb-tab-slot${selected ? ' is-active' : ''}`}>
                <button type="button" className="wb-tab" role="tab" title={title}
                  aria-selected={selected} tabIndex={selected ? 0 : -1} aria-label={title}
                  onClick={() => activate(tab)} onKeyDown={(e) => tabKey(e, tab, index)}>
                  {tab.kind === 'overview' ? <LayoutGrid size={14} /> : null}
                  {tab.kind !== 'overview' || selected || tabs.length === 1 ? <span className="wb-ellipsis">{title}</span> : null}
                </button>
                {tab.kind !== 'overview' ? (
                  <button type="button" className="wb-tab-close" title={t.closeTab}
                    aria-label={`${t.closeTab} · ${title}`} onClick={() => closeTab(tab)}><X size={12} /></button>
                ) : null}
              </div>
            );
          })}
        </div>
        <button type="button" className="icon-btn wb-tab-add" title={t.start} aria-label={t.start}
          onClick={() => activate({ kind: 'start', id: 'new:' + (++sequence.current) })}><Plus size={16} /></button>
        <button type="button" className="icon-btn wb-expand" aria-expanded={expanded}
          title={toggleLabel} aria-label={toggleLabel} onClick={() => setExpanded((v) => !v)}>
          {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
        </button>
        <button type="button" className="icon-btn wb-close" title={dict.close} aria-label={dict.close} onClick={onClose}>
          <PanelRightClose size={16} />
        </button>
      </header>
      {error ? <div className="wb-error" role="alert">
        <CircleAlert size={14} /><span>{error}</span>
        <button type="button" className="icon-btn sm" aria-label={dict.dismiss} onClick={() => setError('')}><X size={12} /></button>
      </div> : null}

      <div className="wb-panel" role="tabpanel" aria-label={tabLabel(current)} key={current.id}>
        {current.kind === 'changes' ? (
          <DiffDrawer open cwd={cwd} diff={diff ?? null} loading={diffLoading} dict={dict}
            onClose={() => closeTab(changes)} onRefresh={onRefreshDiff} onOpenInEditor={onOpenEditor}
            onReviewWithAi={(value) => { onClose(); onReviewDiff(value); }} />
        ) : current.kind === 'content' ? (
          <ContentViewerDrawer item={current.item} theme={theme} dict={dict}
            pinned={pinnedEntries.some((p) => p.kind === 'generated' && p.id === current.item.id)}
            onTogglePin={() => onTogglePin(current.item)} onClose={() => closeTab(current)} />
        ) : current.kind === 'source' ? (
          current.source.kind === 'image' ? (
            <section className="wb-preview">
              <ImagePreview src={current.source.src} title={current.source.title} t={t} />
            </section>
          ) : <FilePreview cwd={cwd} path={current.source.path} dict={dict} t={t} onError={setError} />
        ) : (
          <div className="wb-scroll">
            <div className={`wb-inner${current.kind === 'start' && !query.trim() ? ' is-new' : ''}`}>
              {search ? <SearchBox cwd={cwd} t={t} dict={dict} filesTab={current.kind === 'files'}
                focusSearch={current.kind !== 'overview'} query={query}
                onChange={(value) => setQueries((prev) => ({ ...prev, [current.id]: value }))}
                onSelect={openSource} onError={setError} /> : null}
              {landing && !query.trim() ? (
                <>
                  {current.kind === 'overview' && (cwd || session || generated.length) ? overviewCard : null}
                  {actions}
                </>
              ) : null}
              {current.kind === 'generated' ? <div className="wb-card">{generatedList(true)}</div> : null}
              {current.kind === 'sources' ? <div className="wb-card">{sourcesList(true)}</div> : null}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
});

export default RightSidebar;
