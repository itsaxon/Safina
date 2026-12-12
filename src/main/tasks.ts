import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { app, BrowserWindow, ipcMain } from 'electron';
import {
  boardColumns, maxTaskChecks, taskChannels, taskHistoryLimit, taskInstructions, taskPriorities,
  type Task, type TaskInput, type TaskRun, type TaskSchedule, type TaskStatus,
} from '../shared/tasks';
import type { SessionEvent } from '../shared/types';
import type { SessionManager } from './session-manager';

type TaskSessions = Pick<SessionManager,
  'create' | 'prompt' | 'abort' | 'closeSession' | 'getTranscript' | 'listSessions'> &
  Partial<Pick<SessionManager, 'botEnabled'>>;

type Options = {
  file: string;
  onChange?: (tasks: Task[]) => void;
  now?: () => number;
  timeoutMs?: number;
  autoSchedule?: boolean;
};

type ActiveRun = {
  taskId: string;
  sessionId?: string;
  timeout?: NodeJS.Timeout;
  accepted?: boolean;
  settled?: boolean;
  finishing?: Promise<Task>;
};

const RUN_TIMEOUT = 30 * 60_000;
const SCHEDULE_CONCURRENCY = 3;
const MAX_RESULT = 4000;
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);

function valid(condition: unknown, field: string): asserts condition {
  if (!condition) throw new Error(`Invalid task ${field}`);
}

function timestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 &&
    Number.isFinite(new Date(value).getTime());
}

function checkStatus(status: unknown): asserts status is TaskStatus {
  valid(boardColumns.some(column => column === status), 'status');
}

function text(value: unknown, field: string, limit: number): string {
  valid(typeof value === 'string' && value.trim() && !value.includes('\0') && value.length <= limit, field);
  return value.trim();
}

function scheduleOf(schedule: TaskSchedule | null): TaskSchedule | null {
  if (schedule === null) return null;
  valid(schedule && typeof schedule === 'object', 'schedule');
  if (schedule.kind === 'once') {
    valid(timestamp(schedule.at), 'date');
    return { kind: 'once', at: schedule.at };
  }
  valid(typeof schedule.time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(schedule.time), 'time');
  if (schedule.kind === 'daily') return { kind: 'daily', time: schedule.time };
  valid(schedule.kind === 'weekly' && Array.isArray(schedule.weekdays) &&
    schedule.weekdays.length > 0 && schedule.weekdays.length <= 7 &&
    schedule.weekdays.every(day => Number.isInteger(day) && day >= 0 && day <= 6), 'weekdays');
  return { kind: 'weekly', time: schedule.time, weekdays: [...new Set(schedule.weekdays)].sort() };
}

function parseInput(input: TaskInput): TaskInput {
  valid(input && typeof input === 'object', 'input');
  checkStatus(input.status);
  const cwd = text(input.cwd, 'folder', 32767);
  valid(path.isAbsolute(cwd), 'folder');
  const schedule = scheduleOf(input.schedule);
  valid(input.botId === undefined || input.botId === 'pi', 'bot');
  valid(input.priority === undefined || taskPriorities.includes(input.priority), 'priority');
  valid(input.checklist === undefined || (Array.isArray(input.checklist) && input.checklist.length <= maxTaskChecks), 'checklist');
  const checklist = input.checklist?.map(item => {
    valid(item && typeof item.done === 'boolean', 'checklist');
    return { text: text(item.text, 'checklist item', 500), done: item.done };
  });
  if (schedule) {
    valid(!input.priority && !checklist && !input.feedback &&
      input.status !== 'planning' && input.status !== 'review', 'schedule fields');
  } else if (input.status === 'done') {
    valid(!checklist?.some(item => !item.done), 'incomplete checklist');
  }
  return {
    id: input.id === undefined ? undefined : text(input.id, 'id', 128),
    title: text(input.title, 'title', 120),
    prompt: text(input.prompt, 'prompt', 32000),
    cwd: path.normalize(cwd),
    status: input.status,
    schedule,
    botId: input.botId,
    priority: schedule ? undefined : (input.priority ?? 'normal'),
    checklist,
    feedback: input.feedback === undefined ? undefined : text(input.feedback, 'feedback', 4000),
    model: input.model ? text(input.model, 'model', 512) : undefined,
    thinking: input.thinking ? text(input.thinking, 'thinking level', 64) : undefined,
  };
}

function parseStored(task: Task): Task {
  const input = parseInput(task);
  valid(input.id && timestamp(task.createdAt) && timestamp(task.updatedAt) &&
    typeof task.paused === 'boolean', 'file');
  if (task.nextRunAt !== undefined) {
    valid(input.schedule && !task.paused && timestamp(task.nextRunAt) &&
      (input.schedule.kind !== 'once' || input.schedule.at === task.nextRunAt), 'next run');
  }
  valid(task.history === undefined || (Array.isArray(task.history) && task.history.length < taskHistoryLimit), 'history');
  for (const run of [...(task.lastRun !== undefined ? [task.lastRun] : []), ...(task.history ?? [])]) {
    valid(run && ['running', 'success', 'failed', 'cancelled', 'interrupted'].includes(run.status) &&
      (run.trigger === 'manual' || run.trigger === 'schedule') && timestamp(run.startedAt) &&
      (run.finishedAt === undefined || timestamp(run.finishedAt)), 'run');
    for (const value of [run.error, run.result, run.sessionId, run.sessionFile]) {
      valid(value === undefined || typeof value === 'string', 'run data');
    }
    valid(run === task.lastRun || run.status !== 'running', 'history');
  }
  return {
    ...input, id: input.id, createdAt: task.createdAt, updatedAt: task.updatedAt, paused: task.paused,
    nextRunAt: task.nextRunAt, lastRun: task.lastRun, history: task.history,
  };
}

/** Advance by local calendar dates, not fixed 24-hour intervals across DST changes. */
export function nextTaskTime(schedule: TaskSchedule | null, after: number): number | undefined {
  if (!schedule) return undefined;
  if (schedule.kind === 'once') return schedule.at > after ? schedule.at : undefined;
  const [hours, minutes] = schedule.time.split(':').map(Number);
  const local = new Date(after);
  for (let offset = 0; offset <= 7; offset++) {
    const day = new Date(local.getFullYear(), local.getMonth(), local.getDate() + offset, hours, minutes);
    if (day.getTime() <= after) continue;
    if (schedule.kind === 'weekly' && !schedule.weekdays.includes(day.getDay())) continue;
    return day.getTime();
  }
  return undefined;
}

async function persist(file: string, tasks: Task[]): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  const handle = await fs.open(temp, 'wx', 0o600);
  try {
    try {
      await handle.writeFile(JSON.stringify({ version: 1, tasks }), 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.rename(temp, file);
  } catch (error) {
    await fs.unlink(temp).catch(() => undefined);
    throw error;
  }
}

/** One main-process owner. Only metadata transactions run in the queue.
 * A slow pi process must never block editing or cancelling another task. */
export class TaskController {
  private tasks: Task[] = [];
  private readonly active = new Map<string, ActiveRun>();
  private readonly bySession = new Map<string, ActiveRun>();
  private readonly ready: Promise<void>;
  private readonly now: () => number;
  private serial = Promise.resolve();
  private timer?: NodeJS.Timeout;
  private closing = false;

  constructor(private readonly manager: TaskSessions, private readonly options: Options) {
    this.now = options.now ?? Date.now;
    this.ready = this.load();
    void this.ready.then(() => this.arm()).catch(error => console.error('Cannot load tasks', error));
  }

  private async load(): Promise<void> {
    let raw: string;
    try {
      raw = await fs.readFile(this.options.file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    const doc = JSON.parse(raw);
    valid(doc?.version === 1 && Array.isArray(doc.tasks), 'file');
    const tasks: Task[] = doc.tasks.map(parseStored);
    valid(new Set(tasks.map(task => task.id)).size === tasks.length, 'ids');
    const files = new Map<string, string>();
    if (tasks.some(task => task.lastRun?.sessionFile || task.history?.some(run => run.sessionFile))) {
      for (const meta of await this.manager.listSessions()) {
        if (meta.sessionFile) files.set(path.normalize(meta.sessionFile), meta.id);
      }
    }
    let changed = false;
    for (const task of tasks) {
      // The UI session id issued during creation need not equal pi's disk id.
      for (const run of [task.lastRun, ...(task.history ?? [])]) {
        if (!run) continue;
        const id = run.sessionFile ? files.get(path.normalize(run.sessionFile)) : undefined;
        if (run.sessionId !== id) {
          run.sessionId = id;
          changed = true;
        }
      }
      const run = task.lastRun;
      if (run?.status === 'running') {
        run.status = 'interrupted';
        run.finishedAt = task.updatedAt = this.now();
        run.error = 'Safina closed before the task finished';
        task.status = 'todo';
        changed = true;
      }
    }
    if (changed) await persist(this.options.file, tasks);
    this.tasks = tasks;
  }

  private transaction<T>(fn: () => Promise<T> | T): Promise<T> {
    const next = this.serial.then(() => this.ready).then(fn);
    this.serial = next.then(() => undefined, () => undefined);
    return next;
  }

  private async commit(tasks: Task[]): Promise<void> {
    await persist(this.options.file, tasks);
    this.tasks = tasks;
    this.arm();
    try {
      this.options.onChange?.(structuredClone(tasks));
    } catch (error) {
      console.error('Could not update the task board', error);
    }
  }

  private async put(task: Task): Promise<Task> {
    const items = this.tasks.slice();
    const index = items.findIndex(item => item.id === task.id);
    if (index >= 0) items[index] = task;
    else items.unshift(task);
    await this.commit(items);
    return structuredClone(task);
  }

  private get(id: string, editable = true): Task {
    const task = this.tasks.find(item => item.id === id);
    if (!task) throw new Error('Task not found');
    if (editable && this.active.has(id)) throw new Error('Task is running');
    return task;
  }

  list(): Promise<Task[]> {
    return this.transaction(() => structuredClone(this.tasks));
  }

  save(value: TaskInput): Promise<Task> {
    return this.transaction(async () => {
      const input = parseInput(value);
      const previous = input.id ? this.get(input.id) : undefined;
      valid((await fs.stat(input.cwd)).isDirectory(), 'folder');
      const now = this.now();
      const same = previous && JSON.stringify(previous.schedule) === JSON.stringify(input.schedule);
      const nextRunAt = same ? previous.nextRunAt : nextTaskTime(input.schedule, now);
      if (!same && input.schedule?.kind === 'once') valid(nextRunAt, 'date, choose a future time');
      // Board cards and scheduled jobs are separate records. A stale form must
      // never accidentally add or remove an automatic execution plan.
      valid(!previous || Boolean(previous.schedule) === Boolean(input.schedule), 'type');
      return this.put({
        ...input, id: previous?.id ?? randomUUID(), updatedAt: now, createdAt: previous?.createdAt ?? now,
        lastRun: previous?.lastRun, history: previous?.history, paused: same ? previous.paused : false, nextRunAt,
      });
    });
  }

  move(id: string, status: TaskStatus): Promise<Task> {
    return this.transaction(() => {
      checkStatus(status);
      const task = this.get(id);
      valid(!task.schedule, 'type');
      if (status === 'done') valid(!task.checklist?.some(item => !item.done), 'incomplete checklist');
      return this.put({ ...task, status, updatedAt: this.now() });
    });
  }

  remove(id: string): Promise<void> {
    return this.transaction(() => {
      this.get(id);
      return this.commit(this.tasks.filter(task => task.id !== id));
    });
  }

  setPaused(id: string, paused: boolean): Promise<Task> {
    return this.transaction(() => {
      const task = this.get(id);
      valid(typeof paused === 'boolean' && task.schedule, 'schedule');
      if (task.paused === paused) return structuredClone(task);
      const now = this.now();
      const nextRunAt = paused ? undefined : nextTaskTime(task.schedule, now);
      if (!paused || task.schedule.kind === 'once') {
        valid(paused ? task.nextRunAt : nextRunAt, 'date, choose a future time');
      }
      return this.put({ ...task, paused, nextRunAt, updatedAt: now });
    });
  }

  refreshBotSchedules(): void {
    this.arm();
  }

  private canRun(task: Task): boolean {
    return !task.botId || this.manager.botEnabled?.() === true;
  }

  private arm(retryDelay = 0): void {
    clearTimeout(this.timer);
    if (this.closing || this.options.autoSchedule === false || this.active.size >= SCHEDULE_CONCURRENCY) return;
    let earliest = Infinity;
    for (const task of this.tasks) {
      if (!task.paused && task.nextRunAt && !this.active.has(task.id) && this.canRun(task)) {
        earliest = Math.min(earliest, task.nextRunAt);
      }
    }
    if (!Number.isFinite(earliest)) return;
    // Bound the wait to notice wake-up and wall-clock changes, even for a distant one-off.
    this.timer = setTimeout(() => {
      void this.tick().catch(error => {
        console.error('Task dispatch failed', error);
        this.arm(15_000);
      });
    }, Math.max(retryDelay, Math.min(60_000, earliest - this.now())));
    this.timer.unref();
  }

  tick(): Promise<void> {
    return this.transaction(async () => {
      const due = this.tasks.filter(task => !task.paused && task.nextRunAt && task.nextRunAt <= this.now())
        .sort((a, b) => a.nextRunAt! - b.nextRunAt!);
      for (const task of due) {
        if (this.closing || this.active.size >= SCHEDULE_CONCURRENCY) break;
        if (!this.active.has(task.id) && this.canRun(task)) await this.start(task, 'schedule');
      }
      this.arm();
    });
  }

  run(id: string): Promise<Task> {
    return this.transaction(() => this.start(this.get(id), 'manual'));
  }

  private async start(task: Task, trigger: TaskRun['trigger']): Promise<Task> {
    if (this.closing) throw new Error('Safina is closing');
    if (!this.canRun(task)) throw new Error('Pi Bot is disabled');
    const now = this.now();
    const active: ActiveRun = { taskId: task.id };
    // Advance the schedule and claim the run in the same durable write. A
    // restart cannot silently replay a prompt that might already have run.
    const saved = await this.put({
      ...task, status: 'doing', updatedAt: now, lastRun: { status: 'running', startedAt: now, trigger },
      history: task.lastRun ? [task.lastRun, ...(task.history ?? [])].slice(0, taskHistoryLimit - 1) : undefined,
      checklist: task.checklist?.map(item => ({ ...item, done: false })),
      nextRunAt: trigger === 'schedule' ? nextTaskTime(task.schedule, now) : task.nextRunAt,
    });
    this.active.set(task.id, active);
    this.arm();
    active.timeout = setTimeout(() => {
      void this.finish(active, 'failed', 'Task timed out', true).catch(console.error);
    }, this.options.timeoutMs ?? RUN_TIMEOUT);
    active.timeout.unref();
    if (!this.closing) void this.execute(saved, active).catch(console.error);
    return saved;
  }

  private async execute(task: Task, run: ActiveRun): Promise<void> {
    try {
      if (!this.canRun(task)) throw new Error('Pi Bot is disabled');
      const session = await this.manager.create({
        cwd: task.cwd, name: task.title, model: task.model, thinking: task.thinking, botId: task.botId,
      });
      if (run.finishing || this.closing) {
        await this.manager.closeSession(session.id);
        return;
      }
      run.sessionId = session.id;
      this.bySession.set(session.id, run);
      await this.transaction(() => {
        if (run.finishing) return;
        const current = this.get(task.id, false);
        return this.put({
          ...current, lastRun: { ...current.lastRun!, sessionId: session.id, sessionFile: session.sessionFile },
        });
      });
      if (run.finishing || this.closing) return;
      // Use the ordinary pi session, including its permission/extension UI.
      // No extension confirmation or user input is ever answered by the scheduler.
      if (!this.canRun(task)) throw new Error('Pi Bot is disabled');
      await this.manager.prompt(session.id, taskInstructions(task));
      run.accepted = true;
      if (run.settled) await this.finish(run, 'success');
    } catch (error) {
      if (!run.finishing) await this.finish(run, 'failed', errorText(error), true);
    }
  }

  onSessionEvent(event: SessionEvent): void {
    const run = this.bySession.get(event.sessionId);
    if (!run || run.finishing) return;
    if (event.kind === 'error') {
      void this.finish(run, 'failed', event.message).catch(console.error);
    } else if (event.kind === 'meta' && (event.meta.status === 'error' || event.meta.status === 'closed')) {
      void this.finish(run, 'failed', event.meta.error ?? 'The conversation closed unexpectedly').catch(console.error);
    } else if (event.kind === 'raw' &&
        (event.event.type === 'agent_settled' || event.event.type === 'prompt_handled')) {
      run.settled = true;
      if (run.accepted) void this.finish(run, 'success').catch(console.error);
    }
  }

  async cancel(id: string): Promise<Task> {
    const run = await this.transaction(() => this.active.get(id));
    if (!run) throw new Error('Task is not running');
    return this.finish(run, 'cancelled', 'Task cancelled', true);
  }

  private finish(run: ActiveRun, status: TaskRun['status'], error?: string, stop = false): Promise<Task> {
    if (run.finishing) return run.finishing;
    clearTimeout(run.timeout);
    if (run.sessionId) this.bySession.delete(run.sessionId);
    // Publish the promise before abort/close can emit another terminal event.
    run.finishing = Promise.resolve().then(async () => {
      let result: string | undefined;
      if (run.sessionId) {
        const id = run.sessionId;
        if (stop) {
          let timer: NodeJS.Timeout | undefined;
          await Promise.race([
            this.manager.abort(id).catch(() => undefined),
            new Promise(resolve => { timer = setTimeout(resolve, 3000); }),
          ]);
          clearTimeout(timer);
        }
        if (status === 'success') {
          try {
            const items = await this.manager.getTranscript(id);
            for (const item of items) {
              if (item.kind === 'message' && item.role === 'assistant' && item.text.trim()) {
                result = item.text.trim().slice(0, MAX_RESULT);
              } else if (item.kind === 'notice' && item.code === 'aborted') {
                status = 'cancelled';
                error = 'Task cancelled';
              } else if (item.kind === 'notice' && item.level === 'error' && item.text) {
                status = 'failed';
                error = item.text;
              }
            }
          } catch (reason) {
            status = 'failed';
            error = errorText(reason);
          }
        }
        await this.manager.closeSession(id).catch(console.error);
      }
      return this.transaction(async () => {
        const current = this.get(run.taskId, false);
        const now = this.now();
        const next: Task = {
          ...current, updatedAt: now, status: status === 'success' ? (current.schedule ? 'done' : 'review') : 'todo',
          lastRun: { ...current.lastRun!, status, result, error: error?.slice(0, MAX_RESULT), finishedAt: now },
        };
        this.active.delete(run.taskId);
        try {
          return await this.put(next);
        } catch (writeError) {
          // The previous durable record still marks this slot as claimed. Keep
          // the result in memory and retry persisting it on the next board edit.
          this.tasks = this.tasks.map(task => task.id === next.id ? next : task);
          this.arm(15_000);
          this.options.onChange?.(structuredClone(this.tasks));
          throw writeError;
        }
      });
    });
    return run.finishing;
  }

  get running(): boolean { return this.active.size > 0; }

  async close(): Promise<void> {
    this.closing = true;
    clearTimeout(this.timer);
    await this.serial;
    await Promise.allSettled([...this.active.values()].map(run =>
      this.finish(run, 'interrupted', 'Safina closed before the task finished', true)));
  }
}

export function registerTasks(manager: SessionManager): TaskController {
  const controller = new TaskController(manager, {
    file: path.join(app.getPath('userData'), 'tasks.json'),
    onChange: tasks => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(taskChannels.change, tasks);
      }
    },
  });
  for (const key of ['list', 'save', 'move', 'remove', 'run', 'cancel', 'setPaused'] as const) {
    ipcMain.handle(taskChannels[key], (event, ...args) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid task request');
      return Reflect.apply(controller[key], controller, args);
    });
  }
  return controller;
}
