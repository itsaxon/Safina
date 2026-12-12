import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { nextTaskTime, TaskController } from '../src/main/tasks';
import { taskHistoryLimit, type Task, type TaskInput } from '../src/shared/tasks';
import type { CreateSessionInput, SessionMeta, TranscriptItem } from '../src/shared/types';

const local = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();

async function until(check: () => boolean | Promise<boolean>): Promise<void> {
  const deadline = Date.now() + 3000;
  while (!(await check())) {
    assert.ok(Date.now() < deadline, 'timed out waiting for task state');
    await delay(5);
  }
}

async function fixture(t: TestContext) {
  const cwd = await fs.mkdtemp(path.join(__dirname, 'tasks-'));
  const file = path.join(cwd, 'board.json');
  const clock = { now: local(14, 8) };
  const sessions: SessionMeta[] = [];
  const created: CreateSessionInput[] = [];
  const prompts: string[] = [];
  const closed: string[] = [];
  const stopped: string[] = [];
  const items: TranscriptItem[] = [
    { kind: 'message', seq: 1, role: 'user', text: 'task' },
    { kind: 'message', seq: 2, role: 'assistant', text: 'progress' },
    { kind: 'message', seq: 3, role: 'assistant', text: 'finished' },
  ];
  const changes: Task[][] = [];
  const host = {
    async create(input: CreateSessionInput) {
      created.push(input);
      const id = 'chat-' + sessions.length;
      const session: SessionMeta = {
        id, cwd: input.cwd, name: input.name!, createdAt: clock.now, status: 'idle',
        sessionFile: path.join(cwd, id + '.jsonl'),
      };
      sessions.push(session);
      return session;
    },
    async prompt(_id: string, text: string) { prompts.push(text); },
    async getTranscript() { return items; },
    async closeSession(id: string) { closed.push(id); },
    async abort(id: string) { stopped.push(id); },
    async listSessions() { return sessions; },
  };
  const boards: TaskController[] = [];
  const open = (options: { timeoutMs?: number; autoSchedule?: boolean } = {}) => {
    const board = new TaskController(host, {
      file, now: () => clock.now, autoSchedule: false, onChange: tasks => changes.push(tasks), ...options,
    });
    boards.push(board);
    return board;
  };
  t.after(async () => {
    await Promise.all(boards.map(board => board.close()));
    assert.equal(path.dirname(cwd), __dirname);
    await fs.rm(cwd, { recursive: true, force: true });
  });
  const input: TaskInput = { cwd, title: 'Review', prompt: 'task', status: 'todo', schedule: null };
  return { cwd, file, clock, host, open, input, sessions, created, prompts, closed, stopped, items, changes };
}

test('task schedules use local weekdays and advance past the claimed minute', () => {
  assert.equal(nextTaskTime({ kind: 'weekly', weekdays: [1, 3], time: '09:00' }, local(14, 9)), local(16, 9));
  assert.equal(nextTaskTime({ kind: 'weekly', weekdays: [0], time: '10:05' }, local(13, 11)), local(20, 10, 5));
  assert.equal(nextTaskTime({ kind: 'daily', time: '00:01' }, local(31, 23)), local(32, 0, 1));
  assert.equal(nextTaskTime({ kind: 'once', at: local(14, 8) }, local(14, 8)), undefined);
});

test('existing v1 manual cards and schedules retain their status, pause state, and identity', async t => {
  const { open, input, file, clock } = await fixture(t);
  const old = { ...input, createdAt: clock.now, updatedAt: clock.now };
  await fs.writeFile(file, JSON.stringify({ version: 1, tasks: [
    { ...old, id: 'manual', status: 'done', paused: false },
    { ...old, id: 'recurring', schedule: { kind: 'daily', time: '08:00' }, paused: true },
  ] }));
  const board = open();
  const [manual, scheduled] = await board.list();
  assert.equal(manual.id, 'manual');
  assert.equal(manual.priority, 'normal');
  assert.equal(manual.status, 'done');
  assert.equal(manual.schedule, null);
  assert.equal(scheduled.priority, undefined);
  await board.save({...scheduled, title: 'Updated'});
  const [, restored] = await open().list();
  assert.equal(restored.id, 'recurring');
  assert.equal(restored.paused, true);
  assert.equal(restored.nextRunAt, undefined);
  assert.equal(restored.schedule?.kind, 'daily');
});

test('board CRUD serializes concurrent saves, validates schedules, and persists only accepted edits', async (t) => {
  const { open, input, cwd, changes } = await fixture(t);
  const board = open();
  const [a, b] = await Promise.all([board.save(input), board.save({ ...input, title: 'Another' })]);
  assert.notEqual(a.id, b.id);
  await assert.rejects(board.save({ ...a, prompt: '   ' }), /prompt/);
  await assert.rejects(board.save({ ...a, schedule: { kind: 'weekly', weekdays: [9], time: '10:30' } }), /weekdays/);
  await assert.rejects(board.save({ ...a, schedule: { kind: 'daily', time: '24:00' } }), /time/);
  await assert.rejects(board.save({ ...input, schedule: { kind: 'once', at: local(13, 12) } }), /future/);
  await board.move(a.id, 'doing');
  await board.remove(b.id);
  assert.equal(changes.length, 4);
  const restored = await open().list();
  assert.equal(restored.length, 1);
  assert.equal(restored[0].id, a.id);
  assert.equal(restored[0].status, 'doing');
  assert.deepEqual(await fs.readdir(cwd), ['board.json']);
});

test('task waits for settlement after prompt acknowledgement, prevents reentry and preserves the chat link', async (t) => {
  const { open, input, sessions, prompts, closed } = await fixture(t);
  const board = open();
  const task = await board.save(input);
  const [first, second] = await Promise.allSettled([board.run(task.id), board.run(task.id)]);
  assert.equal(first.status, 'fulfilled');
  assert.equal(second.status, 'rejected');
  await until(() => prompts.length === 1);
  await assert.rejects(board.move(task.id, 'done'), /running/);
  await assert.rejects(board.remove(task.id), /running/);
  await assert.rejects(board.save(task), /running/);
  board.onSessionEvent({ sessionId: 'unrelated', kind: 'raw', event: { type: 'agent_settled' } });
  assert.equal((await board.list())[0].lastRun?.status, 'running');
  const event = { sessionId: sessions[0].id, kind: 'raw', event: { type: 'agent_settled' } } as const;
  board.onSessionEvent(event);
  board.onSessionEvent(event);
  await until(async () => (await board.list())[0].status === 'review');
  assert.deepEqual(closed, ['chat-0']);
  sessions[0].id = 'disk-id';
  const [reloaded] = await open().list();
  assert.equal(reloaded.lastRun?.sessionId, 'disk-id');
  assert.equal(reloaded.lastRun?.result, 'finished');
  assert.equal(reloaded.lastRun?.status, 'success');
});

test('board runs send criteria and feedback, require review, and keep bounded chat history', async t => {
  const { open, input, prompts, sessions } = await fixture(t);
  const board = open();
  const initial = await board.save({
    ...input, status: 'planning', checklist: [{ text: 'Works offline', done: false }], priority: 'high',
  });
  await assert.rejects(board.move(initial.id, 'done'), /incomplete checklist/);
  await assert.rejects(board.save({ ...initial, status: 'done' }), /incomplete checklist/);
  await assert.rejects(board.save({ ...initial, priority: 'oops' as any }), /priority/);
  await assert.rejects(board.save({ ...initial, checklist: [{ text: '', done: true }] }), /checklist/);
  await board.move(initial.id, 'todo');
  for (let i = 0; i <= taskHistoryLimit; i++) {
    const run = await board.run(initial.id);
    assert.equal(run.status, 'doing');
    await until(() => prompts.length === i + 1);
    assert.match(prompts[i], /Works offline/);
    if (i > 0) assert.match(prompts[i], /Retry on Windows/);
    board.onSessionEvent({ sessionId: sessions[i].id, kind: 'raw', event: { type: 'agent_settled' } });
    await until(async () => (await board.list())[0].status === 'review');
    const [pending] = await board.list();
    if (i < taskHistoryLimit) await board.save({ ...pending, status: 'todo', feedback: 'Retry on Windows' });
    else await board.save({ ...pending, status: 'done', checklist: [{text: 'Works offline', done: true}] });
  }
  sessions[1].id = 'restored';
  const [approved] = await open().list();
  assert.equal(approved.status, 'done');
  assert.equal(approved.priority, 'high');
  assert.equal(approved.checklist?.[0].done, true);
  assert.equal(approved.history?.length, taskHistoryLimit - 1);
  assert.equal(approved.history?.at(-1)?.sessionId, 'restored');
});

test('schedules cannot be moved onto the board or accidentally created from a card', async t => {
  const { open, input, prompts } = await fixture(t);
  const board = open();
  const schedule = { kind: 'daily', time: '09:00' } as const;
  const scheduled = await board.save({ ...input, schedule });
  const manual = await board.save(input);
  await assert.rejects(board.save({ ...input, id: manual.id, schedule }), /type/);
  await assert.rejects(board.save({ ...scheduled, schedule: null }), /type/);
  await assert.rejects(board.move(scheduled.id, 'review'), /type/);
  await board.run(scheduled.id);
  await until(() => prompts.length === 1);
  board.onSessionEvent({ sessionId: 'chat-0', kind: 'raw', event: { type: 'agent_settled' } });
  await until(async () => (await board.list()).some(item => item.id === scheduled.id && item.status === 'done'));
  assert.equal((await board.list()).find(item => item.id === manual.id)?.status, 'todo');
});

test('migration pauses schedules owned by a removed profile and preserves regular tasks', async t => {
  const { open, input, file, clock, created } = await fixture(t);
  const board = open();
  const job = await board.save({ ...input, schedule: { kind: 'daily', time: '09:00' } });
  const regular = await board.save({ ...input, schedule: { kind: 'daily', time: '13:00' } });
  const card = await board.save(input);
  await board.close();
  const doc = JSON.parse(await fs.readFile(file, 'utf8'));
  for (const task of doc.tasks) if (task.id !== regular.id) task.botId = 'pi';
  await fs.writeFile(file, JSON.stringify(doc));
  clock.now = local(14, 10);
  const upgraded = open();
  await upgraded.tick();
  const tasks = await upgraded.list();
  assert.equal(created.length, 0);
  assert.equal(tasks.find(task => task.id === job.id)?.paused, true);
  assert.equal(tasks.find(task => task.id === job.id)?.nextRunAt, undefined);
  assert.deepEqual(tasks.find(task => task.id === regular.id), regular);
  assert.deepEqual(tasks.find(task => task.id === card.id), card);
  assert.doesNotMatch(await fs.readFile(file, 'utf8'), /"botId"/);
});

test('a missed daily schedule runs once at startup, cancellation and pause never duplicate it', async (t) => {
  const { open, input, clock, prompts, stopped } = await fixture(t);
  const board = open();
  const task = await board.save({ ...input, schedule: { kind: 'daily', time: '09:00' } });
  assert.equal(task.nextRunAt, local(14, 9));
  await board.close();
  clock.now = local(18, 12);
  const resumed = open({ autoSchedule: true });
  await until(() => prompts.length === 1);
  await Promise.all([resumed.tick(), resumed.tick()]);
  const cancelled = await resumed.cancel(task.id);
  assert.equal(cancelled.lastRun?.status, 'cancelled');
  assert.deepEqual(stopped, ['chat-0']);
  assert.equal(cancelled.nextRunAt, local(19, 9));
  await resumed.setPaused(task.id, true);
  clock.now = local(23, 13);
  await resumed.tick();
  assert.equal(prompts.length, 1);
  assert.equal((await resumed.setPaused(task.id, false)).nextRunAt, local(24, 9));
});

test('interrupted one-offs are not replayed after a crash or when editing the title', async (t) => {
  const { open, input, clock, prompts } = await fixture(t);
  const board = open();
  const task = await board.save({ ...input, schedule: { kind: 'once', at: local(15, 8) } });
  clock.now = local(15, 9);
  await board.tick();
  await until(() => prompts.length === 1);
  const recovered = open();
  const [stored] = await recovered.list();
  assert.equal(stored.lastRun?.status, 'interrupted');
  assert.equal(stored.nextRunAt, undefined);
  await recovered.save({ ...stored, title: 'Changed' });
  await recovered.tick();
  assert.equal(prompts.length, 1);
  assert.equal((await recovered.list())[0].id, task.id);
});

test('late prompt rejection wins over an early settle event', async (t) => {
  const { open, input, host } = await fixture(t);
  const board = open();
  host.prompt = async (id) => {
    board.onSessionEvent({ sessionId: id, kind: 'raw', event: { type: 'agent_settled' } });
    throw new Error('no model');
  };
  const task = await board.save(input);
  await board.run(task.id);
  await until(async () => (await board.list())[0].lastRun?.status === 'failed');
  assert.equal((await board.list())[0].lastRun?.error, 'no model');
});

test('unresolved extension requests time out without any automatic confirmation', async (t) => {
  const { open, input, prompts, stopped, closed } = await fixture(t);
  const board = open({ timeoutMs: 150 });
  const task = await board.save(input);
  await board.run(task.id);
  await until(() => prompts.length === 1);
  board.onSessionEvent({
    sessionId: 'chat-0', kind: 'extension_ui', request: { sessionId: 'chat-0', id: 'permission', method: 'confirm' },
  });
  await until(async () => (await board.list())[0].lastRun?.status === 'failed');
  assert.equal((await board.list())[0].lastRun?.error, 'Task timed out');
  assert.deepEqual(stopped, ['chat-0']);
  assert.deepEqual(closed, ['chat-0']);
});

test('matched terminal error notices prevent a false task success', async (t) => {
  const { open, input, items, prompts } = await fixture(t);
  const board = open();
  const task = await board.save(input);
  await board.run(task.id);
  await until(() => prompts.length === 1);
  items.push({ kind: 'notice', level: 'error', seq: 4, text: 'provider unavailable' });
  board.onSessionEvent({ sessionId: 'chat-0', kind: 'raw', event: { type: 'agent_settled' } });
  await until(async () => (await board.list())[0].lastRun?.status === 'failed');
  assert.equal((await board.list())[0].lastRun?.error, 'provider unavailable');
});
