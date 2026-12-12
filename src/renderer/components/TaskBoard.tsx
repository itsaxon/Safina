import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  ArrowUpRight, CalendarClock, ChevronDown, CircleCheck, CircleDashed, CircleDot,
  Clock3, Folder, FolderOpen, Info, Kanban, Loader2, Pause, Pencil, Play, Plus, RotateCw,
  Search, ShieldCheck, Square, Trash2, X,
} from 'lucide-react';
import type { Task, TaskInput, TaskRun, TaskSchedule, TaskStatus, TasksApi } from '@shared/tasks';
import type { PiModelInfo } from '@shared/types';
import { getPi } from '../api';
import { MESSAGES, thinkingLabel, type Dict } from '../i18n';
import { basename, errorText, formatElapsed, formatModelName, modelRef } from '../utils';
import './TaskBoard.css';

type View = 'board' | 'schedule';
type TaskBoardProps = {
  view: View;
  onView(view: View): void;
  cwd: string;
  dict: Dict;
  onOpenSession(id: string, sessionFile?: string): void;
};

const columns: TaskStatus[] = ['todo', 'doing', 'done'];
const columnIcons = { todo: CircleDashed, doing: CircleDot, done: CircleCheck };
const weekdays = [1, 2, 3, 4, 5, 6, 0];
const running = (task?: Task) => task?.lastRun?.status === 'running';
const consumed = (task: Task) => task.schedule?.kind === 'once' && !task.paused && !task.nextRunAt;
const expired = (task: Task) => task.schedule?.kind === 'once' && task.paused && task.schedule.at <= Date.now();

function labels(dict: Dict) {
  const zh = dict === MESSAGES.zh;
  const t = (cn: string, en: string) => zh ? cn : en;
  const days = zh ? ['日', '一', '二', '三', '四', '五', '六'] : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const date = (stamp: number) => {
    const d = new Date(stamp);
    return d.toLocaleString(zh ? 'zh-CN' : 'en-US', {
      year: d.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined,
      month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    });
  };
  const frequency = {
    none: t('仅手动运行', 'Manual only'), once: t('仅一次', 'Once'),
    daily: t('每天', 'Daily'), weekly: t('每周', 'Weekly'),
  };
  const describe = (schedule: TaskSchedule) => {
    if (schedule.kind === 'once') return `${frequency.once} · ${date(schedule.at)}`;
    if (schedule.kind === 'daily') return `${frequency.daily} ${schedule.time}`;
    const names = weekdays.filter((i) => schedule.weekdays.includes(i)).map((i) => days[i]);
    return zh ? `每周${names.join('、')} ${schedule.time}` : `${names.join(', ')} · ${schedule.time}`;
  };
  return {
    dict, t, date, days, frequency, describe,
    board: dict.taskBoard, schedule: dict.schedules,
    columns: { todo: t('待办', 'To do'), doing: t('进行中', 'In progress'), done: t('已完成', 'Done') },
    runs: {
      running: t('运行中', 'Running'), success: t('运行成功', 'Succeeded'),
      cancelled: t('已取消', 'Cancelled'), failed: t('运行失败', 'Failed'),
      interrupted: t('运行中断', 'Interrupted'),
    },
    create: t('新建任务', 'New task'), edit: t('编辑任务', 'Edit task'),
    add: t('添加任务', 'Add task'), remove: t('删除任务', 'Delete task'),
    run: t('立即运行', 'Run now'), cancel: t('停止运行', 'Stop run'),
    pause: t('暂停定时', 'Pause schedule'), resume: t('恢复定时', 'Resume schedule'),
    paused: t('已暂停', 'Paused'), ended: t('计划已结束', 'Schedule ended'),
    reschedule: t('时间已过，请重新设置', 'Past due. Choose a new time.'),
    next: t('下次运行', 'Next run'),
    result: t('运行详情', 'Run details'), chat: t('打开对话', 'Open chat'),
    title: t('任务名称', 'Task name'), prompt: t('任务指令', 'Instructions'),
    status: t('看板状态', 'Board status'), timing: t('执行频率', 'Frequency'),
    unavailable: t('无法连接本地任务服务，请重启 Safina 后重试。', 'Restart Safina to reconnect to the local task service.'),
    permission: t(
      '任务沿用本机 pi 权限，可读写文件、运行命令。需要人工确认的操作不会自动批准。每次运行最长 30 分钟。',
      'Tasks use local pi permissions to edit files and run commands for up to 30 minutes. Safina never approves requests for you.',
    ),
    scheduleNote: t(
      'Safina 运行时按本机时间自动执行。退出期间错过的计划会在下次启动时补跑一次。',
      'Leave Safina running for local-time schedules. Missed runs are combined into one at the next launch.',
    ),
  };
}

function RunStatus({ run, text }: { run: TaskRun; text: Labels }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (run.status !== 'running') return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [run.status]);
  return (
    <span className={`task-run-status is-${run.status}`}>
      {run.status === 'running' ? <Loader2 size={12} className="spin" /> : <i />}
      {text.runs[run.status]}
      {run.status === 'running' && <span className="num">{formatElapsed(now - run.startedAt)}</span>}
    </span>
  );
}

function TaskTiming({ task, text }: { task: Task; text: Labels }) {
  if (!task.schedule) return null;
  const next = expired(task) ? text.reschedule : task.paused ? text.paused :
    consumed(task) ? text.ended : task.nextRunAt ? `${text.next} · ${text.date(task.nextRunAt)}` : '';
  return (
    <div className="task-timing">
      <div><Clock3 size={13} />{text.describe(task.schedule)}</div>
      {next && <span className={expired(task) ? 'task-expired' : ''}>{next}</span>}
    </div>
  );
}

type TaskIntent = 'edit' | 'run' | 'result';

function TaskCard({ task, view, text, busy, onMove, onDrag, onDialog, onCancel, onPause, onChat }: {
  task: Task; view: View; text: Labels; busy: boolean;
  onMove(status: TaskStatus): void; onDrag(id: string | null): void; onDialog(kind: TaskIntent): void;
  onCancel(): void; onPause(): void; onChat(id: string, sessionFile?: string): void;
}) {
  const active = running(task);
  const movable = !active && !busy;
  const run = task.lastRun;
  const draggable = movable && view === 'board';
  const label = (name: string) => `${name} · ${task.title}`;
  return (
    <article
      className={`${view === 'board' ? 'task-card' : 'task-schedule-row'}${active ? ' is-active' : ''}`}
      aria-label={task.title}
      draggable={draggable}
      onDragStart={(event) => {
        if (!draggable) return;
        event.dataTransfer.setData('application/x-safina-task', task.id);
        event.dataTransfer.effectAllowed = 'move';
        onDrag(task.id);
      }}
      onDragEnd={() => onDrag(null)}
    >
      <div className="task-main">
        <button type="button" className="task-title" title={task.title}
          onClick={() => onDialog(active ? 'result' : 'edit')}>{task.title}</button>
        <p title={task.prompt}>{task.prompt}</p>
        <div className="task-folder" title={task.cwd}><Folder size={13} /><span>{basename(task.cwd) || task.cwd}</span></div>
      </div>
      <TaskTiming task={task} text={text} />
      {run && (
        <div className="task-recent">
          <button type="button" className="task-result" title={text.result}
            aria-label={label(text.result)} onClick={() => onDialog('result')}>
            <RunStatus run={run} text={text} />
            {!active && <span className="num">{text.date(run.finishedAt ?? run.startedAt)}</span>}
          </button>
          {run.sessionId && (
            <button type="button" className="task-open-chat" onClick={() => onChat(run.sessionId!, run.sessionFile)}
              title={text.chat} aria-label={label(text.chat)}>{text.chat}<ArrowUpRight size={12} /></button>
          )}
        </div>
      )}
      <div className="task-actions">
        {view === 'board' && (
          <div className="task-status-picker">
            <select className="task-move" disabled={!movable} value={task.status} title={text.status}
              aria-label={label(text.status)} onChange={(e) => onMove(e.target.value as TaskStatus)}>
              {columns.map((s) => <option key={s} value={s}>{text.columns[s]}</option>)}
            </select>
            <ChevronDown size={12} />
          </div>
        )}
        {busy && <Loader2 size={14} className="spin" />}
        {task.schedule && !consumed(task) && (
          <button type="button" className="icon-btn task-pause" disabled={busy || active}
            title={expired(task) ? text.reschedule : task.paused ? text.resume : text.pause}
            aria-label={label(expired(task) ? text.reschedule : task.paused ? text.resume : text.pause)}
            onClick={() => expired(task) ? onDialog('edit') : onPause()}>
            {expired(task) ? <CalendarClock size={15} /> : task.paused ? <RotateCw size={14} /> : <Pause size={14} />}
          </button>
        )}
        {!active && (
          <button type="button" className="icon-btn task-edit" disabled={busy} title={text.edit}
            aria-label={label(text.edit)} onClick={() => onDialog('edit')}><Pencil size={14} /></button>
        )}
        {active ? (
          <button type="button" className="task-button task-cancel" disabled={busy} title={text.cancel}
            aria-label={label(text.cancel)} onClick={onCancel}><Square size={11} fill="currentColor" />{text.dict.stop}</button>
        ) : (
          <button type="button" className="task-button task-run" disabled={busy} title={text.run}
            aria-label={label(text.run)} onClick={() => onDialog('run')}><Play size={12} />{text.t('运行', 'Run')}</button>
        )}
      </div>
    </article>
  );
}

type Labels = ReturnType<typeof labels>;

function taskError(error: unknown, { t }: Labels): string {
  const raw = errorText(error).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
  if (/^(ENOENT|ENOTDIR|EACCES|EPERM): .*stat '/.test(raw)) {
    return t('无法访问工作目录。请确认路径或重新选择目录。', raw);
  }
  switch (raw) {
    case 'Invalid task folder': return t('请选择有效的工作目录，或输入绝对路径。', raw);
    case 'Invalid task date, choose a future time': return t('时间已过，请设置将来的时间。', raw);
    case 'Task is running': return t('任务正在运行，请稍后再试。', raw);
    case 'Task is not running': return t('任务已结束。', raw);
    case 'Task not found': return t('任务不存在。', raw);
    case 'Task timed out': return t('任务运行超时', raw);
    case 'Safina closed before the task finished': return t('任务完成前 Safina 已退出', raw);
    case 'The conversation closed unexpectedly': return t('对话意外关闭', raw);
    case 'Task cancelled': return t('任务已取消', raw);
    default: return raw;
  }
}

function localDateTime(stamp: number) {
  const d = new Date(stamp);
  return new Date(stamp - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function TaskDialog({ title, onClose, busy, children, text }: {
  title: string; onClose(): void; busy: boolean; children: ReactNode; text: Labels;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    el.querySelector<HTMLInputElement>('input[name="title"]')?.focus();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="task-dialog"
      aria-labelledby="task-dialog-title"
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
      onKeyDown={(event) => event.stopPropagation()}
      onPaste={(event) => event.stopPropagation()}
    >
      <header className="task-dialog-header">
        <h2 id="task-dialog-title">{title}</h2>
        <button type="button" className="icon-btn" aria-label={text.dict.close} onClick={onClose} disabled={busy}>
          <X size={16} />
        </button>
      </header>
      {children}
    </dialog>
  );
}

function TaskEditor({ task, status, cwd, view, text, busy, error, onClose, onSave, onRemove }: {
  task?: Task; status: TaskStatus; cwd: string; view: View; text: Labels; busy: boolean; error: string;
  onClose(): void; onSave(input: TaskInput): void; onRemove(): void;
}) {
  const { t, dict } = text;
  const plan = task?.schedule;
  const [title, setTitle] = useState(task?.title ?? '');
  const [prompt, setPrompt] = useState(task?.prompt ?? '');
  const [folder, setFolder] = useState(task?.cwd || cwd);
  const [column, setColumn] = useState(status);
  const [kind, setKind] = useState<TaskSchedule['kind'] | 'none'>(
    plan?.kind ?? (!task && view === 'schedule' ? 'daily' : 'none'),
  );
  const [at, setAt] = useState(() => localDateTime(plan?.kind === 'once' ? plan.at : Date.now() + 3600000));
  const [time, setTime] = useState(plan && plan.kind !== 'once' ? plan.time : '09:00');
  const [selected, setSelected] = useState(plan?.kind === 'weekly' ? plan.weekdays : [new Date().getDay()]);
  const [model, setModel] = useState(task?.model ?? '');
  const [thinking, setThinking] = useState(task?.thinking ?? '');
  const [models, setModels] = useState<PiModelInfo[]>([]);
  const [advanced, setAdvanced] = useState(Boolean(task?.model || task?.thinking));
  const [validation, setValidation] = useState('');
  const [deleting, setDeleting] = useState(false);
  const pick = getPi().pickFolder;
  const levels = models.find((m) => modelRef(m) === model)?.thinkingLevels ?? [];
  const locked = busy || running(task);

  useEffect(() => {
    if (!advanced) return;
    let ignore = false;
    void getPi().listGlobalModels?.().then(
      (result) => { if (!ignore) setModels(result.models ?? []); },
      () => { if (!ignore) setModels([]); },
    );
    return () => { ignore = true; };
  }, [advanced]);

  const browse = async () => {
    try {
      const path = await pick?.();
      if (path) setFolder(path);
    } catch (e) {
      setValidation(dict.errPickFolder(errorText(e)));
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (locked || deleting) return;
    setValidation('');
    if (!title.trim() || !prompt.trim() || !folder.trim()) {
      return setValidation(t('请填写名称、指令和工作目录。', 'Enter a task name, instructions and working directory.'));
    }
    let schedule: TaskSchedule | null = null;
    if (kind === 'once') {
      const stamp = new Date(at).getTime();
      const unchanged = plan?.kind === 'once' && localDateTime(plan.at) === at;
      if (!Number.isFinite(stamp) || localDateTime(stamp) !== at ||
        (stamp <= Date.now() && !(unchanged && task && consumed(task)))) {
        return setValidation(text.reschedule);
      }
      schedule = { kind, at: unchanged ? plan.at : stamp };
    } else if (kind === 'weekly') {
      if (!selected.length) return setValidation(t('请至少选择一天。', 'Choose at least one day.'));
      schedule = { kind, time, weekdays: weekdays.filter((i) => selected.includes(i)) };
    } else if (kind === 'daily') {
      schedule = { kind, time };
    }
    onSave({
      id: task?.id, title: title.trim(), prompt: prompt.trim(), cwd: folder.trim(), status: column,
      schedule, model: model || undefined, thinking: thinking || undefined,
    });
  };

  return (
    <TaskDialog title={task ? text.edit : view === 'schedule' ? t('新建定时任务', 'New scheduled task') : text.create}
      text={text} busy={busy} onClose={onClose}>
      <form className="task-editor" onSubmit={submit} onChange={() => setValidation('')}>
        <div className="task-form-scroll">
          <fieldset disabled={locked || deleting} className="task-form-fields">
            <label>{text.title}
              <input required maxLength={120} name="title" value={title} onChange={(e) => setTitle(e.target.value)}
                placeholder={t('例如，整理项目周报', 'e.g. Prepare a weekly project update')} />
            </label>
            <label>{text.prompt}
              <textarea name="prompt" rows={4} required maxLength={32000} value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={t('描述要完成的工作、范围和预期结果…', 'Describe the work, its scope, and the expected result…')} />
            </label>
            <div>
              <label htmlFor="task-cwd">{dict.workingDirectory}</label>
              <div className="task-folder-input">
                <input id="task-cwd" name="cwd" required value={folder} spellCheck={false}
                  placeholder={dict.chooseFolder} onChange={(e) => setFolder(e.target.value)} />
                {pick ? (
                  <button className="icon-btn" type="button" onClick={browse} aria-label={dict.chooseFolder} title={dict.chooseFolder}>
                    <FolderOpen size={15} />
                  </button>
                ) : null}
              </div>
            </div>
            <div className="task-input-pair">
              <label>{text.status}
                <select name="status" value={column} onChange={(e) => setColumn(e.target.value as TaskStatus)}>
                  {columns.map((s) => <option key={s} value={s}>{text.columns[s]}</option>)}
                </select>
              </label>
              <label>{text.timing}
                <select name="schedule" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
                  {Object.entries(text.frequency).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
                </select>
              </label>
            </div>
            {kind === 'weekly' && (
              <div className="task-week" role="group" aria-label={text.frequency.weekly}>
                {weekdays.map((n) => (
                  <button key={n} type="button" aria-pressed={selected.includes(n)} onClick={() => {
                    setValidation('');
                    setSelected((list) => list.includes(n) ? list.filter((v) => v !== n) : [...list, n]);
                  }}>{text.days[n]}</button>
                ))}
              </div>
            )}
            {kind !== 'none' && (
              <label>{t('执行时间（本机时间）', 'Run time (local)')}
                {kind === 'once' ? (
                  <input required type="datetime-local" name="at" value={at} onChange={(e) => setAt(e.target.value)} />
                ) : (
                  <input required type="time" name="time" value={time} onChange={(e) => setTime(e.target.value)} />
                )}
              </label>
            )}
            <details className="task-model-options" open={advanced} onToggle={(e) => setAdvanced(e.currentTarget.open)}>
              <summary>{t('模型与思考强度', 'Model and reasoning')} <ChevronDown size={13} /></summary>
              <div className="task-input-pair">
                <label>{dict.model}
                  <select value={model} name="model" onChange={(e) => { setModel(e.target.value); setThinking(''); }}>
                    <option value="">{dict.defaultLabel}</option>
                    {model && !models.some((m) => modelRef(m) === model) ? <option value={model}>{model}</option> : null}
                    {models.map((m) => (
                      <option value={modelRef(m)} key={modelRef(m)}>{formatModelName(m.id)} · {m.provider}</option>
                    ))}
                  </select>
                </label>
                <label>{dict.thinkingSliderTitle}
                  <select value={thinking} name="thinking" disabled={!levels.length && !thinking} onChange={(e) => setThinking(e.target.value)}>
                    <option value="">{dict.defaultLabel}</option>
                    {Array.from(new Set([...levels, thinking])).filter(Boolean).map((level) => (
                      <option key={level} value={level}>{thinkingLabel(level, dict)}</option>
                    ))}
                  </select>
                </label>
              </div>
            </details>
          </fieldset>
        </div>
        <div className="task-permissions">
          <ShieldCheck size={15} />
          <div>{kind !== 'none' && <p>{text.scheduleNote}</p>}
            {task?.paused && kind !== 'none' && (
              <p>{t('保存新的执行计划会恢复定时运行。', 'Saving a changed schedule resumes automatic runs.')}</p>
            )}
            {kind === 'daily' || kind === 'weekly' ? (
              <p>{t('标为已完成后仍会重复执行，直至暂停或移除定时。', 'Completed tasks still recur until you pause or remove the schedule.')}</p>
            ) : null}
            <p>{text.permission}</p>
          </div>
        </div>
        {(validation || error || running(task)) && (
          <p className="task-dialog-error" role="alert">
            {running(task) ? t('任务已开始运行，停止或完成后可编辑。', 'This task is running. Stop it or wait for it to finish before editing.') : validation || error}
          </p>
        )}
        <footer className="task-dialog-footer">
          {deleting ? (
            <>
              <span>{t('删除任务及其定时计划？已有对话会保留。', 'Delete this task and schedule? Existing chats will be kept.')}</span>
              <button type="button" className="task-button" disabled={busy} onClick={() => setDeleting(false)}>{dict.cancelBtn}</button>
              <button type="button" className="task-button is-danger task-delete-confirm" disabled={locked} onClick={onRemove}>{text.remove}</button>
            </>
          ) : (
            <>
              {task && <button type="button" className="task-delete" disabled={locked} onClick={() => setDeleting(true)}>
                <Trash2 size={14} /> {text.remove}
              </button>}
              <button type="button" className="task-button" disabled={busy} onClick={onClose}>{dict.cancelBtn}</button>
              <button type="submit" className="task-button is-primary task-submit" disabled={locked}>
                {busy && <Loader2 className="spin" size={14} />}
                {task ? t('保存更改', 'Save changes') : kind === 'none' ? t('创建任务', 'Create task') : t('创建定时任务', 'Schedule task')}
              </button>
            </>
          )}
        </footer>
      </form>
    </TaskDialog>
  );
}

type DialogState = { kind: 'new'; status: TaskStatus } | { kind: TaskIntent; id: string };

export function TaskBoard({ view, onView, cwd, dict, onOpenSession }: TaskBoardProps) {
  const api = getPi().tasks;
  const text = labels(dict);
  const { t } = text;
  const [tasks, setTasks] = useState<Task[]>([]);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [dialog, setDialog] = useState<DialogState | null>(null);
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
  const selected = dialog && dialog.kind !== 'new' ? tasks.find((item) => item.id === dialog.id) : undefined;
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
    if (task.status !== status && !running(task)) void mutate(task.id, (service) => service.move(task.id, status));
  };
  const onDrag = (id: string | null) => {
    setDragging(id);
    setDropTarget(null);
  };
  const create = (status: TaskStatus = 'todo') => open({ kind: 'new', status });
  const search = query.trim().toLowerCase();
  const relevant = view === 'board' ? tasks : tasks.filter((item) => item.schedule);
  const shown = relevant.filter((item) => !search ||
    [item.title, item.prompt, item.cwd].some((value) => value.toLowerCase().includes(search)));
  shown.sort((a, b) => {
    if (view === 'schedule') {
      const time = (task: Task) => running(task) ? 0 : task.nextRunAt ?? Infinity;
      if (time(a) !== time(b)) return time(a) - time(b);
    }
    return b.updatedAt - a.updatedAt;
  });
  const card = (task: Task) => (
    <TaskCard key={task.id} task={task} text={text} view={view} busy={busy.has(task.id)}
      onDrag={onDrag} onMove={(status) => move(task, status)}
      onDialog={(kind) => open({ kind, id: task.id })}
      onChat={onOpenSession}
      onPause={() => void mutate(task.id, (service) => service.setPaused(task.id, !task.paused))}
      onCancel={() => void mutate(task.id, (service) => service.cancel(task.id))}
    />
  );
  const publish = (input: TaskInput) => void mutate(selectedKey, (service) => service.save(input), true);
  const latest = selected?.lastRun;
  const confirming = dialog?.kind === 'run' && !running(selected);

  return (
    <section className="task-board" aria-label={text[view]}>
      <div className="task-shell">
        <header className="task-toolbar">
          <div className="task-tabs" role="group" aria-label={t('任务视图', 'Task views')}>
            {(['board', 'schedule'] as const).map((name) => (
              <button key={name} type="button" aria-pressed={view === name} onClick={() => {
                if (view !== name) { setQuery(''); setError(''); onView(name); }
              }}>
                {name === 'board' ? <Kanban size={17} /> : <CalendarClock size={17} />}
                {text[name]}
              </button>
            ))}
          </div>
          <button type="button" className="task-button is-primary task-new" disabled={!!loadError || loading}
            onClick={() => create()}><Plus size={15} />{text.create}</button>
        </header>
        {view === 'schedule' && <div className="task-board-help"><Info size={14} />{text.scheduleNote}</div>}
        {relevant.length > 0 && (
          <div className="task-search">
            <Search size={14} />
            <input value={query} aria-label={t('搜索任务', 'Search tasks')}
              placeholder={t('搜索任务、指令或工作目录', 'Search tasks, instructions or directories')}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (!e.nativeEvent.isComposing && e.key === 'Escape' && query) {
                  e.preventDefault();
                  setQuery('');
                }
              }} />
            {query && <button className="icon-btn sm" type="button" aria-label={dict.clearSearch} onClick={() => setQuery('')}><X size={13} /></button>}
          </div>
        )}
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
        ) : search && relevant.length && !shown.length ? (
          <div className="task-empty">
            <p>{t('没有匹配的任务', 'No matching tasks')}</p>
            <button className="task-button" type="button" onClick={() => setQuery('')}>{dict.clearSearch}</button>
          </div>
        ) : view === 'board' ? (
          <div className="task-columns">
            {columns.map((status) => {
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
                    const task = tasks.find((item) => item.id === dragging);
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
                    {!items.length && !search && (
                      <button className="task-add" type="button" onClick={() => create(status)}>
                        <Plus size={14} />{text.add}
                      </button>
                    )}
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
            <p>{t('为已有任务设置执行时间，或新建一次性、每天或每周运行的任务。', 'Schedule an existing task or create one that runs once, daily or weekly.')}</p>
            <button type="button" className="task-button" onClick={() => create()}><Plus size={14} />{text.create}</button>
          </div>
        )}
      </div>
      {dialog && (dialog.kind === 'new' || (dialog.kind === 'edit' && selected)) && (
        <TaskEditor task={selected} status={dialog.kind === 'new' ? dialog.status : selected!.status}
          text={text} cwd={cwd} view={view} busy={pending} error={error} onClose={() => open(null)}
          onSave={publish} onRemove={() => void mutate(selectedKey, (service) => service.remove(selectedKey), true)} />
      )}
      {selected && (dialog?.kind === 'run' || dialog?.kind === 'result') && (
        <TaskDialog title={confirming ? text.run : text.result} text={text} busy={pending} onClose={() => open(null)}>
          <div className="task-run-body">
            <h3>{selected.title}</h3>
            <div className="task-folder"><Folder size={14} />{selected.cwd}</div>
            {confirming ? (
              <>
                <pre>{selected.prompt}</pre>
                <div className="task-permissions"><ShieldCheck size={15} /><div>
                  <p>{text.permission}</p>
                  {selected.schedule && <p>{t('手动运行不改变原定计划。', 'A manual run leaves the schedule unchanged.')}</p>}
                </div></div>
              </>
            ) : latest ? (
              <>
                <div className="task-recent">
                  <RunStatus run={latest} text={text} />
                  <span>{latest.trigger === 'manual' ? t('手动运行', 'Manual') : text.schedule} · {text.date(latest.startedAt)}</span>
                </div>
                {latest.error && <div className="task-error">{taskError(latest.error, text)}</div>}
                {latest.result && <pre>{latest.result}</pre>}
                {running(selected) && !latest.result && <p>{t('任务正在运行。可在对话中查看进度。', 'Open the chat to follow this run.')}</p>}
              </>
            ) : null}
            {error && <p className="task-error" role="alert">{error}</p>}
          </div>
          <footer className="task-dialog-footer">
            {confirming ? (
              <>
                <button type="button" className="task-button" disabled={pending} onClick={() => open(null)}>{dict.cancelBtn}</button>
                <button type="button" className="task-button is-primary task-run-confirm" disabled={pending}
                  onClick={() => void mutate(selected.id, (service) => service.run(selected.id), true)}>{text.run}</button>
              </>
            ) : (
              <>
                {running(selected) && <button type="button" className="task-button" disabled={pending}
                  onClick={() => void mutate(selected.id, (service) => service.cancel(selected.id))}>{text.cancel}</button>}
                {latest?.sessionId && <button type="button" className="task-button is-primary" onClick={() => onOpenSession(latest.sessionId!, latest.sessionFile)}>{text.chat}<ArrowUpRight size={14} /></button>}
                {!latest?.sessionId && <button type="button" className="task-button" onClick={() => open(null)}>{dict.close}</button>}
              </>
            )}
          </footer>
        </TaskDialog>
      )}
    </section>
  );
}
