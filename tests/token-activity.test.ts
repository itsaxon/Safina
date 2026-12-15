import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { readTokenActivity } from '../src/main/token-activity';

const local = (day: number, hour = 0, minute = 1) => new Date(2026, 9, day, hour, minute).toISOString();
const lines = (...entries: unknown[]) => entries.map(entry => JSON.stringify(entry)).join('\n');
const date = '2026-10-01';
const second = '2026-10-02';
const day = (tokens: number, name = date) => ({ date: name, tokens });
const message = (id: string, tokens: number) => ({
  type: 'message', id, timestamp: local(1),
  message: { role: 'assistant', content: [{ type: 'text', text: 'do not expose me' }], usage: { totalTokens: tokens } },
});

async function fixture(t: TestContext) {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'safina-usage-'));
  t.after(async () => {
    assert.equal(path.dirname(home), path.resolve(os.tmpdir()));
    await fs.rm(home, { recursive: true, force: true });
  });
  const write = async (name: string, text: string) => {
    const file = path.join(home, name);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, text);
    return file;
  };
  const workspace = path.join(home, 'Documents');
  await fs.mkdir(workspace, { recursive: true });
  const previousWorkspace = process.env.SAFINA_DEFAULT_WORKSPACE;
  process.env.SAFINA_DEFAULT_WORKSPACE = workspace;
  t.after(() => {
    if (previousWorkspace === undefined) delete process.env.SAFINA_DEFAULT_WORKSPACE;
    else process.env.SAFINA_DEFAULT_WORKSPACE = previousWorkspace;
  });
  return { home, workspace, write };
}

test('reads only pi assistant usage, deduplicates entries and exposes no content', async t => {
  const { home, write } = await fixture(t);
  const sessions = path.join(home, 'pi-sessions');
  assert.deepEqual(await readTokenActivity({ sessionsDir: sessions }), { days: [] });
  await write('pi-sessions/project/a.jsonl', lines(
    { type: 'session', id: 'session1' },
    { type: 'message', timestamp: local(1), message: { role: 'user', usage: { totalTokens: 999 } } },
    { type: 'message', message: { role: 'assistant', timestamp: Date.parse(local(2)),
      usage: { input: 10, output: 11, cacheRead: 12, cacheWrite: 13, cost: { total: 0.07 } } } },
    { type: 'usage', timestamp: local(1), usage: { totalTokens: 19, input: 21 } },
    { type: 'compaction', timestamp: local(1), usage: { input: 1, output: 2 } },
    message('assistant', 17),
  ));
  await write('pi-sessions/branch.jsonl', lines(message('assistant', 17)));
  await write('pi-sessions/session.json', lines(message('ignored', 9999)));
  await write('pi-sessions/notes.txt', lines(message('ignored', 9999)));
  const result = await readTokenActivity({ sessionsDir: sessions });
  assert.deepEqual(result, { days: [day(39), day(46, second)] });
  assert.equal(JSON.stringify(result).includes(home), false);
  assert.equal(JSON.stringify(result).includes('do not expose me'), false);
});

test('defaults to the configured pi sessions directory', async t => {
  const { home, write } = await fixture(t);
  const sessions = path.join(home, 'pi-env');
  await write('pi-env/env.jsonl', lines(message('env', 12)));
  const key = 'PI_CODING_AGENT_SESSION_DIR';
  const previous = process.env[key];
  process.env[key] = sessions;
  t.after(() => {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
  });
  assert.deepEqual(await readTokenActivity(), { days: [day(12)] });
});

test('includes dated default-workspace sessions without scanning other Documents folders', async t => {
  const { home, write } = await fixture(t);
  const sessions = path.join(home, 'pi-empty');
  const key = 'PI_CODING_AGENT_SESSION_DIR';
  const previous = process.env[key];
  process.env[key] = sessions;
  t.after(() => {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
  });
  await write('Documents/2026-12-15/--Users-demo-Documents--/chat.jsonl', lines(message('dated', 9)));
  await write('Documents/not-a-date/--private--/chat.jsonl', lines(message('ignored', 900)));
  assert.deepEqual(await readTokenActivity(), { days: [day(9)] });
});

test('refreshes a growing file including a partial tail, replacement and removal', async t => {
  const { home, write } = await fixture(t);
  const sessions = path.join(home, 'pi-grow');
  const get = () => readTokenActivity({ sessionsDir: sessions });
  assert.deepEqual(await get(), { days: [] });
  const file = await write('pi-grow/a.jsonl', lines(message('a', 1)) + '\r\n' + lines(message('b', 2)));
  assert.deepEqual((await get()).days, [day(3)]);
  const next = lines(message('c', 7));
  await fs.appendFile(file, '\n' + next.slice(0, -3));
  assert.deepEqual(await get(), { days: [day(3)], partial: true });
  await fs.appendFile(file, next.slice(-3) + '\n');
  const loaded = await Promise.all([get(), get(), get()]);
  for (const result of loaded) assert.deepEqual(result, { days: [day(10)] });
  await fs.writeFile(file, lines(message('d', 11), message('e', 20), message('f', 21), message('g', 13)) + '\n');
  assert.deepEqual((await get()).days, [day(65)]);
  await fs.writeFile(file, lines(message('a', 5)));
  assert.deepEqual((await get()).days, [day(5)]);
  await fs.unlink(file);
  assert.deepEqual((await get()).days, []);
});

test('damaged usage and untrusted content cannot override other rows', async t => {
  const { home, write } = await fixture(t);
  const sessions = path.join(home, 'pi-corrupt');
  await write('pi-corrupt/corrupt.jsonl', [
    '{"type":"message","usage":',
    lines({ type: 'message', timestamp: local(1), message: { role: 'assistant', content: [
      { usage: { totalTokens: 9000 }, text: JSON.stringify(message('fake', 9000)) },
    ] } }),
    lines(message('legit', 4)), lines(message('negative', -9)), '',
  ].join('\n'));
  assert.deepEqual(await readTokenActivity({ sessionsDir: sessions }),
    { days: [day(4)], partial: true });
});
