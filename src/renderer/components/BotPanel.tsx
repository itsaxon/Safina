import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AlarmClock, ArrowUpRight, CalendarClock, ChevronDown, Circle, CircleCheck,
  CircleDot, FileText, FolderOpen, Inbox, ListTodo, LoaderCircle, MessageSquare,
  Pause, Play, Plug, Plus, Search, Settings2, SquarePen, X,
} from 'lucide-react';
import type { BotConfig } from '@shared/bot';
import type { Task } from '@shared/tasks';
import type { ExtensionUiRequest, SessionMeta, WorkspaceFileEntry } from '@shared/types';
import { getPi } from '../api';
import { basename, errorText } from '../utils';
import type { BotTaskLink } from '../bot-jobs';
import { BotAvatar, BotProfile } from './BotProfile';
import { BotInbox, type useBotInbox } from './BotInbox';
import './BotPanel.css';

type Props = {
  config: BotConfig;
  inbox: ReturnType<typeof useBotInbox>;
  zh: boolean;
  cwd: string;
  sessions: SessionMeta[];
  requests: ExtensionUiRequest[];
  current?: string;
  onConfig(next: BotConfig): void;
  onTask(link: BotTaskLink): void;
  onChat(id: string): void;
  onNew(): void;
  onClose(): void;
};

function Section({ title, count, children, action }: {
  title: string; count?: number; children: ReactNode; action?: ReactNode;
}) {
  const [open, setOpen] = useState(true);
  return <section className="bot-section">
    <div>
      <button type="button" className="bot-group" onClick={() => setOpen(!open)} aria-expanded={open}>
        <ChevronDown size={13}/>{title}{count !== undefined && <small>{count}</small>}
      </button>{action}
    </div>
    {open && children}
  </section>;
}

function BotFiles({ cwd, zh }: { cwd: string; zh: boolean }) {
  const [files, setFiles] = useState<WorkspaceFileEntry[]>();
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let valid = true;
    const load = async () => {
      try {
        const data = await getPi().listWorkspaceFiles?.(cwd) ?? [];
        if (valid) setFiles(data);
      } catch (err) { if (valid) setError(errorText(err)); }
    };
    void load();
    return () => { valid = false; };
  }, [cwd]);
  const matches = files?.filter(f => f.path.toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <button className="bot-row" title={cwd} onClick={() => void getPi().openInExplorer?.(cwd).catch(e => setError(errorText(e)))}>
      <FolderOpen size={16}/><span>{basename(cwd) || cwd}<small>{cwd}</small></span><ArrowUpRight size={14}/>
    </button>
    <label className="bot-search"><Search size={14}/>
      <input type="search" placeholder={zh ? '查找文件' : 'Find files'} value={query} onChange={e => setQuery(e.target.value)}/>
    </label>
    {error && <p role="alert">{error}</p>}
    {!matches && !error && <LoaderCircle size={17} className="bot-spin"/>}
    {matches?.length === 0 && <p className="bot-note">{zh ? '没有找到文件' : 'No files found'}</p>}
    {matches?.slice(0,100).map(file => <button key={file.path} className="bot-row" title={file.path}
      onClick={() => void getPi().openWorkspaceFile?.(cwd,file.path).catch(e => setError(errorText(e)))}>
      <FileText size={14}/><span>{file.name}{file.dir && <small>{file.dir}</small>}</span>
    </button>)}
    {matches && matches.length > 100 && <p className="bot-note">{zh ? '仅显示前 100 项，请输入文件名缩小范围。' : 'Showing 100 results. Refine your search for more.'}</p>}
  </>;
}

export function BotPanel({ config, inbox, zh, cwd, sessions, requests, current, onConfig, onTask, onChat, onNew, onClose }: Props) {
  const [tab, setTab] = useState<'home'|'chats'|'files'|'inbox'>('home');
  const [editing, setEditing] = useState(false);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [error, setError] = useState('');
  const [pending, setPending] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    const api = getPi().tasks;
    if (!api) return;
    let valid = true;
    let changed = false;
    const apply = (items: Task[]) => { if (valid) setTasks(items.filter(t => t.botId === 'pi')); };
    const off = api.onChange(items => { changed = true; apply(items); });
    void api.list().then(items => { if (!changed) apply(items); }).catch(err => { if (valid) setError(errorText(err)); });
    return () => { valid = false; off(); };
  }, []);
  const chats = useMemo(() => sessions.filter(s => s.botId === 'pi')
    .sort((a,b) => (b.lastActiveAt || b.createdAt) - (a.lastActiveAt || a.createdAt)), [sessions]);
  const ask = requests.filter(req => chats.some(chat => chat.id === req.sessionId));
  const working = chats.filter(c => c.status === 'running' && !ask.some(r => r.sessionId === c.id));
  const schedules = tasks.filter(t => t.schedule);
  const planned = tasks.filter(t => !t.schedule && (t.status === 'planning' || t.status === 'todo' ||
    (t.status === 'doing' && !working.some(c => c.id === t.lastRun?.sessionId))));
  const review = tasks.filter(t => !t.schedule && t.status === 'review');
  const needs = ask.length + review.length;
  const unread = inbox.state?.items.length ?? 0;
  const finished = tasks.filter(t => !t.schedule && t.status === 'done');
  const filtered = chats.filter(chat => (chat.name + ' ' + chat.cwd).toLowerCase().includes(query.trim().toLowerCase()));
  const date = (at: number) => new Date(at).toLocaleString(zh ? 'zh-CN' : 'en', {month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'});
  const newChat = zh ? '新建智能体对话' : 'New bot chat';
  const toggle = async (task: Task) => {
    setPending(task.id);
    setError('');
    try { await getPi().tasks!.setPaused(task.id, !task.paused); }
    catch (err) { setError(errorText(err)); }
    finally { setPending(''); }
  };
  function chatRow(chat: SessionMeta) {
    return <button className="bot-row" key={chat.id} aria-current={chat.id === current ? 'page' : undefined}
      onClick={() => onChat(chat.id)} title={chat.name + '\n' + chat.cwd}>
      {chat.status === 'running' ? <LoaderCircle className="bot-spin" size={14}/> : <MessageSquare size={14}/>}
      <span>{chat.name}<small>{basename(chat.cwd)} · {date(chat.lastActiveAt || chat.createdAt)}</small></span>
    </button>;
  }
  function taskRow(task: Task) {
    const isOnceDone = task.schedule?.kind === 'once' && !task.paused && !task.nextRunAt;
    const pause = task.paused ? (zh ? '恢复' : 'Resume') : (zh ? '暂停' : 'Pause');
    const icon = task.schedule ? <AlarmClock size={15}/> : task.status === 'review' ? <CircleDot className="bot-ask" size={14}/>
      : task.status === 'done' ? <CircleCheck size={14}/> : <Circle size={13}/>;
    return <div className="bot-action" key={task.id}>
      <button className="bot-row" title={task.title} onClick={() => onTask({view: task.schedule ? 'schedule' : 'board', cwd: task.cwd, id: task.id})}>
        {icon}<span>{task.title}{task.schedule && <small>{!config.enabled || task.paused ? (zh ? '已暂停' : 'Paused')
          : task.nextRunAt ? date(task.nextRunAt) : (zh ? '无后续计划' : 'No upcoming run')}</small>}</span>
      </button>
      {task.schedule && !isOnceDone && <button className="icon-btn" disabled={!!pending || !config.enabled}
        aria-label={pause} title={pause} onClick={() => void toggle(task)}>
        {task.paused ? <Play size={13}/> : <Pause size={13}/>}
      </button>}
    </div>;
  }
  const add = (view: BotTaskLink['view']) => {
    const title = view === 'schedule' ? (zh ? '新建自动化' : 'New automation') : (zh ? '新建任务' : 'New task');
    return <button className="icon-btn sm" disabled={!config.enabled} title={title}
      aria-label={title} data-create={view} onClick={() => onTask({view, cwd})}><Plus size={15}/></button>;
  };
  return <aside className="bot-panel" aria-label={zh ? '智能体面板' : 'Bot panel'}>
    <nav>{([['home', Inbox, zh ? '概览' : 'Home'], ['chats', MessageSquare, zh ? '对话' : 'Chats'],
      ['files', FolderOpen, zh ? '文件' : 'Files'], ['inbox', Plug, zh ? '连接' : 'Connect']] as const).map(([id, Icon, label]) =>
      <button key={id} data-tab={id} aria-pressed={tab === id} onClick={() => setTab(id)}>
        <Icon size={14}/><span>{label}</span>{id === 'home' && needs > 0 && <small>{needs}</small>}
        {id === 'inbox' && unread > 0 && <small>{unread}</small>}
      </button>)}
      <button className="icon-btn bot-panel-close" onClick={onClose} aria-label={zh ? '收起面板' : 'Close panel'}><X size={14}/></button>
    </nav>
    <div className="bot-panel-body">
      <header>
        <BotAvatar avatar={config.avatar}/>
        <div><strong>{config.name}</strong><small>{!config.enabled ? (zh ? '已停用' : 'Disabled') :
          zh ? `${needs} 待处理 · ${working.length} 进行中` : `${needs} need you · ${working.length} working`}</small></div>
        <button className="icon-btn bot-new" title={newChat} aria-label={newChat} disabled={!config.enabled} onClick={onNew}><SquarePen size={16}/></button>
        <button className="icon-btn bot-settings" onClick={() => setEditing(true)} title={zh ? '智能体设置' : 'Bot settings'}
          aria-label={zh ? '智能体设置' : 'Bot settings'}><Settings2 size={16}/></button>
      </header>
      {error && <p role="alert">{error}</p>}
      {tab === 'inbox' ? <BotInbox inbox={inbox} zh={zh} enabled={config.enabled}
        onPlan={prompt => onTask({view: 'board', cwd, prompt})}/> : tab === 'home' ? <>
        {unread > 0 && <button className="bot-row" onClick={() => setTab('inbox')}>
          <Inbox size={14}/><span>{zh ? '外部请求待审阅' : 'Requests to review'}</span>{unread}</button>}
        {needs > 0 && <Section title={zh ? '需要你处理' : 'Needs you'} count={needs}>
          {ask.map(r => <button key={r.sessionId + r.id} className="bot-row" onClick={() => onChat(r.sessionId)}>
            <CircleDot size={14} className="bot-ask"/><span>{r.title || r.message || (zh ? '等待确认' : 'Waiting for input')}</span>
          </button>)}
          {review.map(taskRow)}
        </Section>}
        {working.length > 0 && <Section title={zh ? '进行中' : 'In progress'} count={working.length}>{working.map(chatRow)}</Section>}
        <Section title={zh ? '计划中' : 'Planned'} count={planned.length} action={add('board')}>
          {planned.length ? planned.map(taskRow) : <button className="bot-row bot-empty" disabled={!config.enabled}
            onClick={() => onTask({view:'board',cwd})}><ListTodo size={15}/>{zh ? '分配一个任务' : 'Assign a task'}</button>}
        </Section>
        {finished.length > 0 && <Section title={zh ? '已完成' : 'Completed'} count={finished.length}>{finished.map(taskRow)}</Section>}
        <Section title={zh ? '自动化' : 'Automations'} count={schedules.length} action={add('schedule')}>
          {schedules.length ? schedules.map(taskRow) : <button className="bot-row bot-empty" disabled={!config.enabled}
            onClick={() => onTask({view:'schedule',cwd})}><CalendarClock size={15}/>{zh ? '安排周期任务' : 'Schedule a job'}</button>}
        </Section>
        {chats.length > 0 && <Section title={zh ? '最近对话' : 'Recent chats'}>
          {chats.slice(0,4).map(chatRow)}
          {chats.length > 4 && <button className="bot-row bot-empty" onClick={() => setTab('chats')}>{zh ? '查看全部' : 'View all'}</button>}
        </Section>}
        <button className="bot-memory-link" onClick={() => setEditing(true)}><span>{zh ? '长期记忆' : 'Memory'}</span>
          <small>{config.memory.trim() ? (zh ? '已设置' : 'Configured') : (zh ? '添加偏好' : 'Add preferences')}</small><ArrowUpRight size={13}/></button>
      </> : tab === 'chats' ? <>
        <label className="bot-search"><Search size={14}/><input type="search"
          placeholder={zh ? '搜索对话或项目' : 'Search chats or projects'} value={query} onChange={e => setQuery(e.target.value)}/></label>
        {filtered.length ? filtered.map(chatRow) : <p className="bot-note">{zh ? '没有匹配的对话' : 'No matching chats'}</p>}
      </> : <BotFiles cwd={cwd} key={cwd} zh={zh}/>}
    </div>
    {editing && <BotProfile config={config} zh={zh} close={() => setEditing(false)} save={onConfig}/>}
  </aside>;
}
