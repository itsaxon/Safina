import { useState } from 'react';
import { ArrowUpRight, Check, CornerUpLeft, Folder, Pencil, ShieldCheck } from 'lucide-react';
import { taskInstructions, type Task, type TaskRun } from '@shared/tasks';
import { RunStatus, TaskDialog, running, taskError, type Labels, type TaskIntent } from './TaskBoardUi';

function Report({ run, text, onChat }: {
  run: TaskRun; text: Labels; onChat(id: string, file?: string): void;
}) {
  const { t } = text;
  return (
    <div className="task-report">
      <div className="task-recent">
        <RunStatus run={run} text={text} />
        <span>{run.trigger === 'manual' ? t('手动运行', 'Manual') : text.schedule} · {text.date(run.startedAt)}</span>
        {run.sessionId && <button className="task-open-chat" type="button" onClick={() => onChat(run.sessionId!, run.sessionFile)}>
          {text.chat}<ArrowUpRight size={13}/>
        </button>}
      </div>
      {run.error && <div className="task-error">{taskError(run.error, text)}</div>}
      {run.result && <pre>{run.result}</pre>}
      {run.status === 'running' && <p>{t('可在对话中查看运行进度。', 'Open the chat to follow this run.')}</p>}
    </div>
  );
}

export function TaskDetails({ task, intent, text, busy, error, botEnabled, onClose, onDialog, onChat, onRun, onCancel, onSave }: {
  task: Task; intent: Exclude<TaskIntent, 'edit'>; text: Labels; busy: boolean; error: string; botEnabled: boolean;
  onClose(): void; onDialog(intent: TaskIntent): void; onChat(id: string, file?: string): void;
  onRun(): void; onCancel(): void; onSave(task: Task, close: boolean): void;
}) {
  const { dict, t } = text;
  const [feedback, setFeedback] = useState('');
  const active = running(task);
  const confirming = intent === 'run' && !active;
  const returning = intent === 'return' && task.status === 'review' && !active;
  const reviewing = task.status === 'review' && !active;
  const disabled = !!task.botId && !botEnabled;
  const incomplete = task.checklist?.some(item => !item.done);
  const cancel = <button type="button" className="task-button" disabled={busy} onClick={onClose}>{dict.cancelBtn}</button>;
  return (
    <TaskDialog title={confirming ? text.run : returning ? t('退回待办', 'Return to to do') : task.schedule ? text.result : text.details}
      text={text} busy={busy} onClose={onClose}>
      <div className="task-run-body">
        <h3>{task.title}</h3>
        <div className="task-folder"><Folder size={14} />{task.cwd}</div>
        {confirming ? (
          <>
            <pre>{taskInstructions(task)}</pre>
            <div className="task-permissions"><ShieldCheck size={15} /><div>
              <p>{text.permission}</p>
              {task.schedule && <p>{t('手动运行不改变原定计划。', 'A manual run leaves the schedule unchanged.')}</p>}
              {!task.schedule && <p>{t('运行成功后进入待验收。', 'Successful runs go to Review.')}</p>}
            </div></div>
            {disabled && <p className="task-error">{text.botDisabled}</p>}
          </>
        ) : returning ? (
          <label className="task-return-field">
            {text.feedback}
            <textarea autoFocus rows={4} maxLength={4000} value={feedback} onChange={e => setFeedback(e.target.value)}
              placeholder={t('说明需要修改的地方。下次运行时会发送给 pi。', 'Describe what needs changing. This will be sent to pi on the next run.')} />
          </label>
        ) : (
          <>
            <pre>{task.prompt}</pre>
            {task.feedback && <div className="task-feedback"><strong>{text.feedback}</strong><pre>{task.feedback}</pre></div>}
            {!!task.checklist?.length && <div className="task-checks">
              <strong>{text.checks} · {task.checklist.filter(item => item.done).length}/{task.checklist.length}</strong>
              {task.checklist.map((item, index) => (
                <label key={index}>
                  <input type="checkbox" checked={item.done} disabled={busy || active || task.status === 'done'}
                    onChange={() => onSave({ ...task, checklist: task.checklist?.map((other, i) =>
                      i === index ? { ...item, done: !item.done } : other) }, false)} />
                  <span>{item.text}</span>
                </label>
              ))}
            </div>}
            {task.lastRun && <Report run={task.lastRun} text={text} onChat={onChat}/>}
            {!!task.history?.length && <details className="task-history">
              <summary>{t('以往运行', 'Past runs')} · {task.history.length}</summary>
              {task.history.map((run, i) => <Report key={i} run={run} text={text} onChat={onChat}/>)}
            </details>}
          </>
        )}
        {error && <p className="task-error" role="alert">{error}</p>}
      </div>
      <footer className="task-dialog-footer">
        {confirming ? <>
          {cancel}
          <button type="button" className="task-button is-primary task-run-confirm" disabled={busy || disabled} onClick={onRun}>
            {text.run}
          </button>
        </> : returning ? <>
          {cancel}
          <button type="button" className="task-button is-primary task-return-confirm" disabled={busy || !feedback.trim()}
            onClick={() => onSave({ ...task, status: 'todo', feedback: feedback.trim(),
              checklist: task.checklist?.map(item => ({...item, done:false})) }, true)}>
            {t('退回待办', 'Send back')}
          </button>
        </> : active ? (
          <button type="button" className="task-button" disabled={busy} onClick={onCancel}>{text.cancel}</button>
        ) : <>
          <button type="button" className="task-button task-details-edit" disabled={busy} onClick={() => onDialog('edit')}>
            <Pencil size={13}/>{text.edit}
          </button>
          {reviewing ? <>
            <button type="button" className="task-button task-return" disabled={busy} onClick={() => onDialog('return')}>
              <CornerUpLeft size={13}/>{text.reject}
            </button>
            <button type="button" className="task-button is-primary task-approve" disabled={busy || incomplete}
              title={incomplete ? t('请先核对所有验收项。', 'Check all criteria first.') : undefined}
              onClick={() => onSave({...task, status:'done'}, true)}>
              <Check size={14}/>{text.accept}
            </button>
          </> : (
            <button type="button" className="task-button is-primary" disabled={busy || disabled}
              title={disabled ? text.botDisabled : undefined} onClick={() => onDialog('run')}>{text.run}</button>
          )}
        </>}
      </footer>
    </TaskDialog>
  );
}
