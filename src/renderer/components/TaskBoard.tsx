import { useEffect, useRef, useState } from 'react';
import {
  ArrowDownWideNarrow, CalendarClock, CircleCheck, CircleDashed, CircleDot, CircleEllipsis,
  ClipboardCheck, Flag, Folder, Info, Loader2, Plus, Search, X,
} from 'lucide-react';
import {
  boardColumns, taskPriorities, type Task, type TaskInput, type TaskPriority, type TaskSchedule, type TaskStatus, type TasksApi,
} from '@shared/tasks';
import { getPi } from '../api';
import type { Dict } from '../i18n';
import { basename, errorText, normalizeCwdKey } from '../utils';
import { TaskCard } from './TaskBoardCards';
import { TaskDetails } from './TaskBoardDetails';
import { TaskEditor, type EditorDefaults } from './TaskBoardEditor';
import { labels, running, taskError, type TaskIntent, type View } from './TaskBoardUi';
import './TaskBoard.css';

type TaskBoardProps = {
  view: View;
  cwd: string;
  projects?: string[];
  dict: Dict;
  botOnly?: boolean;
  botEnabled?: boolean;
  initialNewBotTask?: boolean;
  initialNewBotSchedule?: boolean;
  initialTaskId?: string;
  initialPrompt?: string;
  initialSchedule?: TaskSchedule;
  onCreated?(): void;
  onOpenSession(id: string, sessionFile?: string): void;
};

const columnIcons = { planning: CircleEllipsis, todo: CircleDashed, doing: CircleDot, review: ClipboardCheck, done: CircleCheck };
type DialogState = { kind: 'new'; status: TaskStatus; defaults?: EditorDefaults } | { kind: TaskIntent; id: string };

export function TaskBoard({
  view, cwd, projects = [], dict, botOnly = false, botEnabled = true,
  initialNewBotTask, initialNewBotSchedule, initialTaskId, initialPrompt, initialSchedule, onOpenSession, onCreated,
}: TaskBoardProps) {
  const api = getPi().tasks;
  const text = labels(dict);
  const { t } = text;
  const [tasks, setTasks] = useState<Task[]>([]);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const board = view === 'board';
  const [project, setProject] = useState('');
  const [priority, setPriority] = useState<TaskPriority | ''>('');
  const [sort, setSort] = useState('updated');
  const [dialog, setDialog] = useState<DialogState | null>(() => {
    if (initialTaskId) return { kind: 'result', id: initialTaskId };
    if (board ? initialNewBotTask : initialNewBotSchedule) {
      return { kind: 'new', status: 'todo', defaults: { bot: true, prompt: initialPrompt, schedule: initialSchedule } };
    }
    return null;
  });
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<TaskStatus | null>(null);
  const version = useRef(0);

  // Subscribe before the initial read. A delayed list must never overwrite a newer run event.
  useEffect(() => {
    if (!api) {
      setLoadError(text.unavailable);
      setLoading(false);
      return;
    }
    let cancelled = false;
    const start = version.current;
    setLoading(true);
    setLoadError('');
    const unsubscribe = api.onChange((next) => {
      if (cancelled) return;
      version.current++;
      setTasks(next);
      setLoadError('');
      setLoading(false);
    });
    void api.list().then(
      (list) => { if (!cancelled && version.current === start) setTasks(list); },
      (failure) => { if (!cancelled && version.current === start) setLoadError(errorText(failure)); },
    ).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; unsubscribe(); };
  }, [api, revision, text.unavailable]);

  const open = (next: DialogState | null) => {
    setError('');
    setDialog(next);
  };
  const relevant = tasks.filter(task =>
    (board ? !task.schedule : !!task.schedule) && (!botOnly || task.botId === 'pi'));
  const selected = dialog && dialog.kind !== 'new' ? relevant.find(item => item.id === dialog.id) : undefined;
  useEffect(() => {
    if (!loading && !loadError && dialog && dialog.kind !== 'new' && !selected && !busy.has(dialog.id)) {
      setDialog(null);
      setError(t('此任务已不存在。', 'This task no longer exists.'));
    }
  }, [loading, loadError, dialog, selected, busy, t]);
  const newKey = 'new-task';
  const selectedKey = selected?.id ?? newKey;
  const pending = busy.has(selectedKey);
  const mutate = async (id: string, work: (tasks: TasksApi) => Promise<Task | void>, close = false) => {
    if (!api || busy.has(id)) return;
    setBusy((prev) => new Set(prev).add(id));
    setError('');
    const start = version.current;
    try {
      const next = await work(api);
      if (version.current === start) {
        setTasks((list) => next
          ? [next, ...list.filter((item) => item.id !== next.id)]
          : list.filter((item) => item.id !== id));
      }
      if (close) setDialog(null);
    } catch (e) {
      setError(`${t('操作失败', 'Action failed')} · ${taskError(e, text)}`);
    } finally {
      setBusy((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };
  const move = (task: Task, status: TaskStatus) => {
    if (task.status === status || running(task)) return;
    if (status === 'done' && task.checklist?.some(item => !item.done)) {
      open({ kind: 'result', id: task.id });
      setError(taskError('Invalid task incomplete checklist', text));
      return;
    }
    void mutate(task.id, (service) => service.move(task.id, status));
  };
  const onDrag = (id: string | null) => {
    setDragging(id);
    setDropTarget(null);
  };
  const create = (status: TaskStatus = 'todo') => open({ kind: 'new', status, defaults: { bot: botOnly, priority: priority || undefined } });
  const search = query.trim().toLowerCase();
  const folders = new Map<string, string>();
  for (const path of [cwd, ...projects, ...relevant.map(task => task.cwd)]) {
    if (path) folders.set(normalizeCwdKey(path), path);
  }
  const filters = !!(search || project || priority);
  const reset = () => { setQuery(''); setProject(''); setPriority(''); };
  const shown = relevant.filter(item =>
    (!project || normalizeCwdKey(item.cwd) === project) &&
    (!priority || (item.priority ?? 'normal') === priority) &&
    (!search || [item.id, item.title, item.prompt, item.cwd, item.feedback, item.botId && dict.bot, item.lastRun?.result,
      ...(item.checklist?.map(check => check.text) ?? [])].some(value => value?.toLowerCase().includes(search))));
  shown.sort((a, b) => {
    if (!board) {
      const time = (task: Task) => running(task) ? 0 : task.nextRunAt ?? Infinity;
      if (time(a) !== time(b)) return time(a) - time(b);
    } else if (sort === 'priority') {
      const diff = taskPriorities.indexOf(a.priority ?? 'normal') - taskPriorities.indexOf(b.priority ?? 'normal');
      if (diff) return diff;
    } else if (sort === 'created') return b.createdAt - a.createdAt;
    return b.updatedAt - a.updatedAt;
  });
  const card = (task: Task) => (
    <TaskCard key={task.id} task={task} text={text} view={view} busy={busy.has(task.id)} botEnabled={botEnabled}
      onDrag={onDrag} onMove={(status) => move(task, status)}
      onDialog={(kind) => open({ kind, id: task.id })}
      onChat={onOpenSession}
      onPause={() => void mutate(task.id, (service) => service.setPaused(task.id, !task.paused))}
      onCancel={() => void mutate(task.id, (service) => service.cancel(task.id))}
    />
  );
  const publish = (input: TaskInput) => void mutate(selectedKey, async service => {
    const saved = await service.save(input);
    if (!input.id) onCreated?.();
    return saved;
  }, true);
  const hints = {
    planning: t('收集想法和需求', 'Collect ideas and requests'),
    todo: t('安排下一步工作', 'Plan the next step'),
    doing: t('跟踪执行进度', 'Follow work in progress'),
    review: t('核对 pi 的运行结果', 'Review results from pi'),
    done: t('已验收的任务', 'Completed tasks'),
  };
  const completed = shown.filter(item => item.status === 'done').length;
  return (
    <section className="task-board" aria-label={text[view]} data-view={view}>
      <div className="task-shell">
        <header className="task-toolbar">
          <h1>{text[view]}{botOnly && <small>{dict.bot}</small>}</h1>
          {board && shown.length > 0 && <div className="task-progress">
            <progress max={shown.length} value={completed} aria-label={text.columns.done}/>
            <span>{completed} / {shown.length} {text.columns.done}</span>
          </div>}
          <button type="button" className="task-button is-primary task-new" disabled={!!loadError || loading}
            onClick={() => create()}><Plus size={15} />{board ? text.create : text.newSchedule}</button>
        </header>
        {!board && <div className="task-board-help"><Info size={14} />{text.scheduleNote}</div>}
        {(board || relevant.length > 0 || filters) && <div className="task-filters">
          <div className="task-search">
            <Search size={15} />
            <input value={query} aria-label={t('搜索任务', 'Search tasks')}
              placeholder={t('搜索任务、指令或结果', 'Search tasks, instructions or results')}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => {
                if (!e.nativeEvent.isComposing && e.key === 'Escape' && query) {
                  e.preventDefault();
                  setQuery('');
                }
              }} />
            {query && <button className="icon-btn sm" type="button" aria-label={dict.clearSearch} onClick={() => setQuery('')}><X size={13} /></button>}
          </div>
          <label className="task-filter"><Folder size={14}/>
            <select name="projectFilter" aria-label={t('按项目筛选', 'Filter by project')}
              value={project} onChange={e => setProject(e.target.value)} title={folders.get(project)}>
              <option value="">{t('全部项目', 'All projects')}</option>
              {Array.from(folders).map(([key, path]) =>
                <option key={key} value={key} title={path}>{basename(path) || path} · {path}</option>)}
            </select>
          </label>
          {board && <>
            <label className="task-filter"><Flag size={14}/>
              <select name="priorityFilter" aria-label={text.priority} value={priority}
                onChange={e => setPriority(e.target.value as TaskPriority | '')}>
                <option value="">{t('全部优先级', 'All priorities')}</option>
                {taskPriorities.map(p => <option key={p} value={p}>{text.priorities[p]}</option>)}
              </select>
            </label>
            <label className="task-filter task-sort"><ArrowDownWideNarrow size={15}/>
              <select name="sort" aria-label={t('排序', 'Sort')} value={sort} onChange={e => setSort(e.target.value)}>
                <option value="updated">{t('最近更新', 'Last updated')}</option>
                <option value="priority">{t('优先级从高到低', 'Priority first')}</option>
                <option value="created">{t('最近创建', 'Newest first')}</option>
              </select>
            </label>
          </>}
        </div>}
        {!dialog && error && (
          <div className="task-error" role="alert">
            {error}
            <button type="button" className="icon-btn sm" aria-label={dict.dismiss} onClick={() => setError('')}><X size={14} /></button>
          </div>
        )}
        {loading ? (
          <div className="task-empty" role="status"><Loader2 size={19} className="spin" />{t('正在加载任务…', 'Loading tasks…')}</div>
        ) : loadError ? (
          <div className="task-empty" role="alert">
            <p>{loadError}</p>
            <button className="task-button" type="button" onClick={() => setRevision((v) => v + 1)}>{dict.retryLoad}</button>
          </div>
        ) : filters && !shown.length ? (
          <div className="task-empty">
            <p>{t('没有匹配的任务', 'No matching tasks')}</p>
            <button className="task-button" type="button" onClick={reset}>{t('清除筛选', 'Clear filters')}</button>
          </div>
        ) : view === 'board' ? (
          <div className="task-columns">
            {boardColumns.map((status) => {
              const Icon = columnIcons[status];
              const items = shown.filter((task) => task.status === status);
              return (
                <section className={`task-column${dropTarget === status ? ' is-drop' : ''}`} key={status}
                  data-status={status} aria-label={text.columns[status]}
                  onDragOver={(event) => {
                    if (!dragging) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                    setDropTarget(status);
                  }}
                  onDragLeave={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(null);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    const task = shown.find((item) => item.id === dragging);
                    if (task) move(task, status);
                    onDrag(null);
                  }}
                >
                  <header>
                    <Icon size={15} />
                    <h2>{text.columns[status]}</h2>
                    <span className="num">{items.length}</span>
                    <button type="button" className="icon-btn sm" onClick={() => create(status)}
                      aria-label={`${text.add} · ${text.columns[status]}`} title={text.add}><Plus size={15} /></button>
                  </header>
                  <div className="task-column-body">
                    {items.map(card)}
                    {!items.length && !filters && <button className="task-add" type="button" onClick={() => create(status)}>
                      {hints[status]}
                    </button>}
                  </div>
                </section>
              );
            })}
          </div>
        ) : shown.length ? (
          <div className="task-schedule-list">{shown.map(card)}</div>
        ) : (
          <div className="task-empty">
            <CalendarClock size={32} strokeWidth={1.5} />
            <h2>{t('暂无定时任务', 'No scheduled tasks yet')}</h2>
            <p>{t('创建一次性、每天或每周运行的任务。', 'Create a task that runs once, daily or weekly.')}</p>
            <button type="button" className="task-button" onClick={() => create()}><Plus size={14} />{text.newSchedule}</button>
          </div>
        )}
      </div>
      {dialog && !loadError && !loading && (dialog.kind === 'new' || (dialog.kind === 'edit' && selected)) && (
        <TaskEditor task={selected} status={dialog.kind === 'new' ? dialog.status : selected!.status}
          text={text} cwd={folders.get(project) ?? cwd} projects={Array.from(folders.values())}
          defaults={dialog.kind === 'new' ? dialog.defaults : undefined} botEnabled={botEnabled}
          view={view} busy={pending} error={error} onClose={() => open(null)}
          onSave={publish} onRemove={() => void mutate(selectedKey, (service) => service.remove(selectedKey), true)} />
      )}
      {selected && dialog && dialog.kind !== 'new' && dialog.kind !== 'edit' && (
        <TaskDetails key={dialog.kind} intent={dialog.kind} task={selected} text={text} busy={pending}
          onClose={() => open(null)} onChat={onOpenSession} error={error} botEnabled={botEnabled}
          onDialog={kind => open({ kind, id: selected.id })}
          onRun={() => void mutate(selected.id, service => service.run(selected.id), true)}
          onCancel={() => void mutate(selected.id, service => service.cancel(selected.id))}
          onSave={(task, close) => void mutate(selected.id, service => service.save(task), close)} />
      )}
    </section>
  );
}
