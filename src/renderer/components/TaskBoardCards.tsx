import { ArrowUpRight, Bot, CalendarClock, ChevronDown, Clock3, Folder, ListChecks, Loader2, Pause, Pencil, Play, RotateCw, Square } from 'lucide-react';
import { boardColumns, type Task, type TaskStatus } from '@shared/tasks';
import { basename } from '../utils';
import { RunStatus, consumed, expired, running, type Labels, type TaskIntent, type View } from './TaskBoardUi';

function TaskTiming({ task, text, disabled }: { task: Task; text: Labels; disabled: boolean }) {
  if (!task.schedule) return null;
  const next = expired(task) ? text.reschedule : task.paused ? text.paused :
    consumed(task) ? text.ended : disabled ? text.paused : task.nextRunAt ? `${text.next} · ${text.date(task.nextRunAt)}` : '';
  return (
    <div className="task-timing">
      <div><Clock3 size={13} />{text.describe(task.schedule)}</div>
      {next && <span className={expired(task) ? 'task-expired' : ''}>{next}</span>}
    </div>
  );
}

export function TaskCard({ task, view, text, busy, botEnabled, onMove, onDrag, onDialog, onCancel, onPause, onChat }: {
  task: Task; view: View; text: Labels; busy: boolean; botEnabled: boolean;
  onMove(status: TaskStatus): void; onDrag(id: string | null): void; onDialog(kind: TaskIntent): void;
  onCancel(): void; onPause(): void; onChat(id: string, sessionFile?: string): void;
}) {
  const active = running(task);
  const disabled = !!task.botId && !botEnabled;
  const priority = task.priority ?? 'normal';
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
        {view === 'board' && <div className="task-meta">
          <span title={task.cwd} className="task-folder"><Folder size={12} /><span>{basename(task.cwd) || task.cwd}</span></span>
          <span className="task-priority" data-priority={priority} title={text.priority}>
            <i />{text.priorities[priority]}
          </span>
        </div>}
        <button type="button" className="task-title" title={task.title}
          onClick={() => onDialog(view === 'board' || active || run ? 'result' : 'edit')}>{task.title}</button>
        <p title={task.prompt}>{task.prompt}</p>
        {view === 'schedule' && <div className="task-folder" title={task.cwd}><Folder size={13} /><span>{basename(task.cwd) || task.cwd}</span></div>}
        {(task.botId || !!task.checklist?.length || task.feedback) && <div className="task-badges">
          {task.botId && <span><Bot size={13}/>{disabled ? text.botDisabled : text.dict.bot}</span>}
          {!!task.checklist?.length && <span title={text.checks}><ListChecks size={13}/>
            {task.checklist.filter(item => item.done).length}/{task.checklist.length}
          </span>}
          {task.feedback && task.status === 'todo' && <span className="task-returned" title={task.feedback}>
            {text.t('已退回', 'Returned')}
          </span>}
        </div>}
      </div>
      {task.schedule && <TaskTiming task={task} text={text} disabled={disabled} />}
      {run && (
        <div className="task-recent">
          <button type="button" className="task-result" title={text.result}
            aria-label={label(text.result)} onClick={() => onDialog('result')}>
            <RunStatus run={run} text={text} />
            {!active && view === 'schedule' && <span className="num">{text.date(run.finishedAt ?? run.startedAt)}</span>}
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
              {boardColumns.map((s) => <option key={s} value={s}>{text.columns[s]}</option>)}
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
        ) : task.status === 'review' ? (
          <button type="button" className="task-button task-review" disabled={busy} title={text.accept}
            aria-label={label(text.accept)} onClick={() => onDialog('result')}>{text.t('验收', 'Review')}</button>
        ) : (
          <button type="button" className="task-button task-run" disabled={busy || disabled} title={disabled ? text.botDisabled : text.run}
            aria-label={label(text.run)} onClick={() => onDialog('run')}><Play size={12} />{text.t('运行', 'Run')}</button>
        )}
      </div>
    </article>
  );
}
