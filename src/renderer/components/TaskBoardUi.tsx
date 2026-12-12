import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Loader2, X } from 'lucide-react';
import type { Task, TaskRun, TaskSchedule } from '@shared/tasks';
import { MESSAGES, type Dict } from '../i18n';
import { errorText, formatElapsed } from '../utils';

export type View = 'board' | 'schedule';
export type TaskIntent = 'edit' | 'run' | 'result' | 'return';
export type Labels = ReturnType<typeof labels>;

export const weekdays = [1, 2, 3, 4, 5, 6, 0];
export const running = (task?: Task) => task?.lastRun?.status === 'running';
export const consumed = (task: Task) => task.schedule?.kind === 'once' && !task.paused && !task.nextRunAt;
export const expired = (task: Task) => task.schedule?.kind === 'once' && task.paused && task.schedule.at <= Date.now();

export function labels(dict: Dict) {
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
    once: t('仅一次', 'Once'),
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
    columns: {
      planning: t('待规划', 'Backlog'), todo: t('待办', 'To do'), doing: t('进行中', 'In progress'),
      review: t('待验收', 'Review'), done: t('已完成', 'Done'),
    },
    priority: t('优先级', 'Priority'), priorities: { high: t('高', 'High'), normal: t('中', 'Medium'), low: t('低', 'Low') },
    checks: t('验收清单', 'Acceptance criteria'), accept: t('验收通过', 'Approve'), reject: t('退回', 'Return'),
    feedback: t('退回意见', 'Review feedback'), details: t('任务详情', 'Task details'),
    newSchedule: t('新建定时任务', 'New schedule'), editSchedule: t('编辑定时任务', 'Edit schedule'),
    botDisabled: t('Pi 智能体已停用', 'Pi Bot is disabled'),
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

export function RunStatus({ run, text }: { run: TaskRun; text: Labels }) {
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

export function taskError(error: unknown, { t }: Labels): string {
  const raw = errorText(error).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
  if (/^(ENOENT|ENOTDIR|EACCES|EPERM): .*stat '/.test(raw)) {
    return t('无法访问工作目录。请确认路径或重新选择目录。', raw);
  }
  switch (raw) {
    case 'Invalid task incomplete checklist': return t('请先核对并勾选全部验收项。', 'Check all acceptance criteria before marking this task done.');
    case 'Pi Bot is disabled': return t('Pi 智能体已停用，请先启用后再运行。', raw);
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

export function TaskDialog({ title, onClose, busy, children, text }: {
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
