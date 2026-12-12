import { useEffect, useState, type FormEvent } from 'react';
import { ChevronDown, FolderOpen, Loader2, ShieldCheck, Trash2 } from 'lucide-react';
import { boardColumns, maxTaskChecks, taskPriorities, type Task, type TaskInput, type TaskPriority, type TaskSchedule, type TaskStatus } from '@shared/tasks';
import type { PiModelInfo } from '@shared/types';
import { getPi } from '../api';
import { thinkingDescription, thinkingLabel } from '../i18n';
import { basename, errorText } from '../utils';
import { findModel, selectedThinking } from '../model-catalog';
import { Dropdown } from './Dropdown';
import { ModelSelect } from './ModelSelect';
import { TaskDialog, consumed, running, weekdays, type Labels, type View } from './TaskBoardUi';

function localDateTime(stamp: number) {
  const d = new Date(stamp);
  return new Date(stamp - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function TaskEditor({ task, status, cwd, projects, defaultPriority, view, text, busy, error, onClose, onSave, onRemove }: {
  projects: string[]; defaultPriority?: TaskPriority;
  task?: Task; status: TaskStatus; cwd: string; view: View; text: Labels; busy: boolean; error: string;
  onClose(): void; onSave(input: TaskInput): void; onRemove(): void;
}) {
  const { t, dict } = text;
  const scheduled = view === 'schedule';
  const plan = task?.schedule;
  const [title, setTitle] = useState(task?.title ?? '');
  const [prompt, setPrompt] = useState(task?.prompt ?? '');
  const [priority, setPriority] = useState<TaskPriority>(task?.priority ?? defaultPriority ?? 'normal');
  const [checks, setChecks] = useState(task?.checklist?.map(item => item.text).join('\n') ?? '');
  const [feedback, setFeedback] = useState(task?.feedback ?? '');
  const [folder, setFolder] = useState(task?.cwd || cwd);
  const [column, setColumn] = useState(status);
  const [kind, setKind] = useState<TaskSchedule['kind']>(plan?.kind ?? 'daily');
  const [at, setAt] = useState(() => localDateTime(plan?.kind === 'once' ? plan.at : Date.now() + 3600000));
  const [time, setTime] = useState(plan && plan.kind !== 'once' ? plan.time : '09:00');
  const [selected, setSelected] = useState(plan?.kind === 'weekly' ? plan.weekdays : [new Date().getDay()]);
  const [model, setModel] = useState(task?.model ?? '');
  const [thinking, setThinking] = useState(task?.thinking ?? '');
  const [models, setModels] = useState<PiModelInfo[]>([]);
  const [modelRevision, setModelRevision] = useState(0);
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelError, setModelError] = useState('');
  const [advanced, setAdvanced] = useState(Boolean(task?.model || task?.thinking));
  const [validation, setValidation] = useState('');
  const [deleting, setDeleting] = useState(false);
  const pick = getPi().pickFolder;
  const selectedModel = findModel(models, model);
  const levels = selectedModel?.thinkingLevels ?? [];
  const effort = !selectedModel ? thinking : selectedThinking(selectedModel, thinking) ?? '';
  const locked = busy || running(task);

  useEffect(() => {
    const api = getPi();
    if (!advanced || !api.listGlobalModels) return;
    let ignore = false;
    setLoadingModels(true);
    setModelError('');
    void api.listGlobalModels().then(
      (result) => { if (!ignore) setModels(result.models ?? []); },
      (error) => {
        if (ignore) return;
        setModelError(errorText(error));
      },
    ).finally(() => { if (!ignore) setLoadingModels(false); });
    return () => { ignore = true; };
  }, [advanced, modelRevision]);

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
    if (prompt.length > 32000) return setValidation(t('任务指令最多 32,000 字符。', 'Instructions can have up to 32,000 characters.'));
    const lines = checks.split('\n').map(line => line.trim()).filter(Boolean);
    if (lines.length > maxTaskChecks || lines.some(line => line.length > 500)) {
      return setValidation(t('最多添加 30 条验收项，每条最多 500 字符。', 'Add up to 30 criteria with at most 500 characters each.'));
    }
    if (new Set(lines).size !== lines.length) return setValidation(t('请移除重复的验收项。', 'Remove duplicate criteria.'));
    const checked = new Set(task?.checklist?.filter(item => item.done).map(item => item.text));
    const checklist = lines.map(text => ({ text, done: checked.has(text) }));
    if (!scheduled && column === 'done' && checklist.some(item => !item.done)) {
      return setValidation(t('还有未验收的项目，请先保存至待验收。', 'Save to Review to check the outstanding criteria first.'));
    }
    let schedule: TaskSchedule | null = null;
    if (scheduled && kind === 'once') {
      const stamp = new Date(at).getTime();
      const unchanged = plan?.kind === 'once' && localDateTime(plan.at) === at;
      if (!Number.isFinite(stamp) || localDateTime(stamp) !== at ||
        (stamp <= Date.now() && !(unchanged && task && consumed(task)))) {
        return setValidation(text.reschedule);
      }
      schedule = { kind, at: unchanged ? plan.at : stamp };
    } else if (scheduled && kind === 'weekly') {
      if (!selected.length) return setValidation(t('请至少选择一天。', 'Choose at least one day.'));
      schedule = { kind, time, weekdays: weekdays.filter((i) => selected.includes(i)) };
    } else if (scheduled && kind === 'daily') {
      schedule = { kind, time };
    }
    onSave({
      id: task?.id, title: title.trim(), prompt: prompt.trim(), cwd: folder.trim(), status: column,
      schedule, model: model || undefined, thinking: effort || undefined,
      ...(!scheduled ? { priority, checklist, feedback: feedback.trim() || undefined } : {}),
    });
  };

  return (
    <TaskDialog title={scheduled ? (task ? text.editSchedule : text.newSchedule) : (task ? text.edit : text.create)}
      text={text} busy={busy} onClose={onClose}>
      <form className="task-editor" onSubmit={submit} onChange={() => setValidation('')}>
        <div className="task-form-scroll">
          <fieldset disabled={locked || deleting} className="task-form-fields">
            <label>{text.title}
              <input required maxLength={120} name="title" value={title} onChange={(e) => setTitle(e.target.value)}
                placeholder={t('例如，整理项目文档', 'e.g. Update the project documentation')} />
            </label>
            <label>{text.prompt}
              <textarea name="prompt" rows={4} required maxLength={32000} value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={t('描述要完成的工作、范围和预期结果…', 'Describe the work, its scope, and the expected result…')} />
            </label>
            <div>
              <label htmlFor="task-cwd">{dict.workingDirectory}</label>
              <div className="task-folder-input">
                <input id="task-cwd" name="cwd" autoComplete="off" required value={folder} spellCheck={false}
                  placeholder={dict.chooseFolder} onChange={(e) => setFolder(e.target.value)} />
                {!!projects.length && (
                  <Dropdown className="task-project-list" iconOnly value={folder} minWidth={320} align="right"
                    label={t('从项目中选择目录', 'Choose a project folder')}
                    onChange={path => { setFolder(path); setValidation(''); }}
                    options={projects.map(path => ({ value: path, label: basename(path) || path, detail: path }))} />
                )}
                {pick ? (
                  <button className="icon-btn" type="button" onClick={browse} aria-label={dict.chooseFolder} title={dict.chooseFolder}>
                    <FolderOpen size={15} />
                  </button>
                ) : null}
              </div>
            </div>
            {scheduled ? <>
              <div className="task-input-pair">
                <label>{text.timing}
                  <Dropdown name="schedule" label={text.timing} value={kind}
                    onChange={next => { setKind(next); setValidation(''); }}
                    options={(['once', 'daily', 'weekly'] as const).map(value => ({ value, label: text.frequency[value] }))} />
                </label>
                <label>{t('执行时间（本机时间）', 'Run time (local)')}
                  {kind === 'once' ? (
                    <input required type="datetime-local" name="at" value={at} onChange={(e) => setAt(e.target.value)} />
                  ) : (
                    <input required type="time" name="time" value={time} onChange={(e) => setTime(e.target.value)} />
                  )}
                </label>
              </div>
              {kind === 'weekly' && (
                <div className="task-week" role="group" aria-label={text.frequency.weekly}>
                  {weekdays.map((n) => (
                    <button key={n} type="button" aria-pressed={selected.includes(n)} onClick={() => {
                      setValidation('');
                      setSelected((list) => list.includes(n) ? list.filter(v => v !== n) : [...list, n]);
                    }}>{text.days[n]}</button>
                  ))}
                  <button type="button" className="task-weekdays" onClick={() => {
                    setSelected(weekdays.slice(0,5));
                    setValidation('');
                  }}>{t('工作日', 'Weekdays')}</button>
                </div>
              )}
            </> : <>
              <div className="task-input-pair">
                <label>{text.status}
                  <Dropdown name="status" label={text.status} value={column}
                    onChange={next => { setColumn(next); setValidation(''); }}
                    options={boardColumns.map(value => ({ value, label: text.columns[value] }))} />
                </label>
                <label>{text.priority}
                  <Dropdown name="priority" label={text.priority} value={priority} onChange={setPriority}
                    options={taskPriorities.map(value => ({ value, label: text.priorities[value] }))} />
                </label>
              </div>
              <label>{text.checks}
                <textarea name="checklist" rows={2} value={checks} onChange={e => setChecks(e.target.value)}
                  placeholder={t('选填，每行一项。运行时会一并发送给 pi。', 'Optional, one per line. Included in the task instructions.')} />
              </label>
              {task?.feedback && <label>{text.feedback}
                <textarea name="feedback" rows={2} maxLength={4000} value={feedback} onChange={e => setFeedback(e.target.value)} />
              </label>}
            </>}
            <details className="task-model-options" open={advanced} onToggle={(e) => setAdvanced(e.currentTarget.open)}>
              <summary>{t('模型与思考强度', 'Model and reasoning')} <ChevronDown size={13} /></summary>
              <div className="task-input-pair">
                <div>{dict.model}
                  <ModelSelect name="model" dict={dict} label={dict.model} models={models}
                    value={model} fallback={dict.defaultLabel} loading={loadingModels} error={modelError}
                    onOpen={() => { if (!loadingModels) setModelRevision(revision => revision + 1); }}
                    onChange={next => { setModel(next); setThinking(''); }} />
                </div>
                <label>{dict.thinkingSliderTitle}
                  <Dropdown name="thinking" label={dict.thinkingSliderTitle} value={effort} onChange={setThinking}
                    disabled={!levels.length && !thinking} options={[
                      { value: '', label: dict.defaultLabel },
                      ...(levels.length ? levels : [effort]).filter(Boolean).map(value => ({
                        value, label: thinkingLabel(value, dict, selectedModel), title: thinkingDescription(value, dict, selectedModel),
                      })),
                    ]} />
                </label>
              </div>
            </details>
          </fieldset>
        </div>
        <div className="task-permissions">
          <ShieldCheck size={15} />
          <div>{scheduled && <p>{text.scheduleNote}</p>}
            {task?.paused && (
              <p>{t('保存新的执行计划会恢复定时运行。', 'Saving a changed schedule resumes automatic runs.')}</p>
            )}
            {scheduled && kind !== 'once' ? (
              <p>{t('任务会重复运行，直至暂停或删除。', 'Runs repeat until you pause or delete this schedule.')}</p>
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
              <span>{t('删除此任务？已有对话会保留。', 'Delete this task? Existing chats will be kept.')}</span>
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
                {task ? t('保存更改', 'Save changes') : !scheduled ? t('创建任务', 'Create task') : t('创建定时任务', 'Schedule task')}
              </button>
            </>
          )}
        </footer>
      </form>
    </TaskDialog>
  );
}
