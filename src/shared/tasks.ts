export type TaskStatus = 'todo' | 'doing' | 'done';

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
};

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
