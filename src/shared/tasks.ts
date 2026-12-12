export const boardColumns = ['planning', 'todo', 'doing', 'review', 'done'] as const;
export type TaskStatus = typeof boardColumns[number];
export const taskPriorities = ['high', 'normal', 'low'] as const;
export type TaskPriority = typeof taskPriorities[number];
export type TaskCheck = { text: string; done: boolean };
export const maxTaskChecks = 30;
export const taskHistoryLimit = 10;

/** Local wall clock HH:mm, with Sunday represented by 0 as in Date.getDay(). */
export type TaskSchedule =
  | { kind: 'once'; at: number }
  | { kind: 'daily'; time: string }
  | { kind: 'weekly'; time: string; weekdays: number[] };

export type TaskInput = {
  id?: string;
  title: string;
  prompt: string;
  cwd: string;
  model?: string;
  thinking?: string;
  botId?: 'pi';
  priority?: TaskPriority;
  checklist?: TaskCheck[];
  feedback?: string;
  status: TaskStatus;
  schedule: TaskSchedule | null;
};

export type TaskRun = {
  status: 'running' | 'success' | 'failed' | 'cancelled' | 'interrupted';
  trigger: 'manual' | 'schedule';
  startedAt: number;
  finishedAt?: number;
  sessionId?: string;
  sessionFile?: string;
  result?: string;
  error?: string;
};

export type Task = TaskInput & {
  id: string;
  paused: boolean;
  createdAt: number;
  updatedAt: number;
  nextRunAt?: number;
  lastRun?: TaskRun;
  history?: TaskRun[];
};

/** Keep the confirmation preview identical to the instructions sent to pi. */
export function taskInstructions(task: TaskInput): string {
  if (task.schedule) return task.prompt;
  const zh = /\p{Script=Han}/u.test(task.title + task.prompt + (task.feedback ?? ''));
  const sections = [task.prompt];
  if (task.checklist?.length) {
    const items = task.checklist.map(item => '- ' + item.text);
    sections.push([zh ? '验收清单' : 'Acceptance criteria', ...items].join('\n'));
  }
  if (task.feedback) sections.push((zh ? '退回意见' : 'Review feedback') + '\n' + task.feedback);
  return sections.join('\n\n');
}

export type TasksApi = {
  list(): Promise<Task[]>;
  save(input: TaskInput): Promise<Task>;
  move(id: string, status: TaskStatus): Promise<Task>;
  remove(id: string): Promise<void>;
  run(id: string): Promise<Task>;
  cancel(id: string): Promise<Task>;
  setPaused(id: string, paused: boolean): Promise<Task>;
  onChange(listener: (tasks: Task[]) => void): () => void;
};

export const taskChannels = {
  list: 'tasks:list',
  save: 'tasks:save',
  move: 'tasks:move',
  remove: 'tasks:remove',
  run: 'tasks:run',
  cancel: 'tasks:cancel',
  setPaused: 'tasks:set-paused',
  change: 'tasks:change',
} as const;
