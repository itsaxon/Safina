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
  return { home, write };
}

test('activity detects local agents but reads only the selected log format', async t => {
  const { home, write } = await fixture(t);
  assert.deepEqual(await readTokenActivity('pi', { home }), { sources: ['pi'], days: [] });
  await write('.codex/archived_sessions/old.jsonl', 'not a valid entry');
  await write('.claude/projects/project/history.jsonl', '');
  await write('.gemini/tmp/irrelevant.json', '{}');
  const pi = path.join(home, 'separate-pi');
  await write('separate-pi/project/a.jsonl', lines(
    { type: 'session', id: 'session1' },
    { type: 'message', timestamp: local(1), message: { role: 'user', usage: { totalTokens: 999 } } },
    { type: 'message', message: { role: 'assistant', timestamp: Date.parse(local(2)),
      usage: { input: 10, output: 11, cacheRead: 12, cacheWrite: 13, cost: { total: 0.07 } } } },
    { type: 'usage', timestamp: local(1), usage: { totalTokens: 19, input: 21 } },
    { type: 'compaction', timestamp: local(1), usage: { input: 1, output: 2 } },
    message('assistant', 17),
  ));
  await write('separate-pi/branch.jsonl', lines(message('assistant', 17)));
  await write('separate-pi/session.json', lines(message('ignored', 9999)));
  const result = await readTokenActivity('pi', { home, pi });
  assert.deepEqual(result, { sources: ['pi', 'codex', 'claude', 'gemini'], days: [day(39), day(46, second)] });
  assert.equal(JSON.stringify(result).includes(home), false);
  assert.equal(JSON.stringify(result).includes('do not expose me'), false);
});

test('Pi refreshes a growing file including a partial tail, replacement and removal', async t => {
  const { home, write } = await fixture(t);
  const get = () => readTokenActivity('pi', { home });
  const file = await write('.pi/agent/sessions/a.jsonl', lines(message('a', 1)) + '\r\n' + lines(message('b', 2)));
  assert.deepEqual((await get()).days, [day(3)]);
  const next = lines(message('c', 7));
  await fs.appendFile(file, '\n' + next.slice(0, -3));
  assert.deepEqual(await get(), { sources: ['pi'], days: [day(3)], partial: true });
  await fs.appendFile(file, next.slice(-3) + '\n');
  const loaded = await Promise.all([get(), get(), get()]);
  for (const result of loaded) assert.deepEqual(result, { sources: ['pi'], days: [day(10)] });
  await fs.writeFile(file, lines(message('d', 11), message('e', 20), message('f', 21), message('g', 13)) + '\n');
  assert.deepEqual((await get()).days, [day(65)]);
  await fs.writeFile(file, lines(message('a', 5)));
  assert.deepEqual((await get()).days, [day(5)]);
  await fs.unlink(file);
  assert.deepEqual((await get()).days, []);
});

test('Codex counts cumulative deltas by local date, across archive duplicates and resets', async t => {
  const { home, write } = await fixture(t);
  const header = { type: 'session_meta', payload: { id: 'unique-session', instructions: 'private instructions' } };
  const event = (timestamp: string, total: number) => ({
    type: 'event_msg', timestamp, payload: {
      type: 'token_count', info: { total_token_usage: { total_tokens: total, cached_input_tokens: 900 }, last_token_usage: { total_tokens: 1 } },
    },
  });
  const first = event(local(1, 23, 57), 80);
  const secondEntry = event(local(2), 115);
  await write('.codex/archived_sessions/archived.jsonl', lines(header, first, secondEntry));
  const file = await write('.codex/sessions/2026/10/01/rollout.jsonl', lines(
    header, first, event(local(1, 23, 58), 80), secondEntry,
    { type: 'event_msg', timestamp: local(2), payload: { type: 'token_count', info: null } },
    { type: 'response_item', timestamp: local(2), payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 999 } } } },
  ) + '\n');
  const get = () => readTokenActivity('codex', { home });
  assert.deepEqual(await get(), { sources: ['pi', 'codex'], days: [day(80), day(35, second)] });
  await fs.appendFile(file, lines(event(local(2, 1), 125), event(local(2, 2), 17), event(local(2, 3), 17)));
  assert.deepEqual((await get()).days, [day(80), day(62, second)]);
  await fs.unlink(file);
  assert.deepEqual((await get()).days, [day(80), day(35, second)]);
});

test('Claude keeps the largest usage per streamed assistant response and includes cache', async t => {
  const { home, write } = await fixture(t);
  const entry = (id: string, output_tokens: number) => ({
    type: 'assistant', timestamp: local(1), uuid: 'block-' + output_tokens, requestId: 'request-' + id,
    message: { id, role: 'assistant', usage: { input_tokens: 2, output_tokens,
      cache_creation_input_tokens: 3, cache_read_input_tokens: 4, cache_creation: { ephemeral_5m_input_tokens: 3 } } },
  });
  await write('.claude/projects/project/log.jsonl', lines(entry('msg-a', 1), entry('msg-a', 6), entry('msg-a', 5)));
  await write('.claude/projects/project/id/subagents/agent-b.jsonl', lines(entry('msg-b', 2), entry('msg-a', 6)));
  assert.deepEqual(await readTokenActivity('claude', { home }), { sources: ['pi', 'claude'], days: [day(26)] });
});

test('Gemini projects only chat usage, including pretty-printed JSON and token fallbacks', async t => {
  const { home, write } = await fixture(t);
  const generated = { type: 'gemini', id: 'g1', timestamp: local(2), tokens: { total: 100, input: 1, output: 9, cached: 5 } };
  const data = { sessionId: 'one', messages: [
    { type: 'user', timestamp: local(1), tokens: { total: 900 } },
    { type: 'gemini', id: 'g2', timestamp: local(1), content: '" } ] \\ '.repeat(100_000),
      toolCalls: [{ type: 'gemini', tokens: { total: 777 } }], tokens: { input: 5, output: 8, thoughts: 2, tool: 1, cached: 2 } },
    generated,
  ] };
  await write('.gemini/tmp/project/chats/session-1.json', JSON.stringify(data, null, 2));
  await write('.gemini/tmp/project/chats/session-2.jsonl', lines(generated));
  await write('.gemini/tmp/project/session-unrelated.json', lines({ ...generated, id: 'unrelated' }));
  assert.deepEqual(await readTokenActivity('gemini', { home }), { sources: ['pi', 'gemini'], days: [day(16), day(100, second)] });
});

test('damaged usage and untrusted content cannot override other rows', async t => {
  const { home, write } = await fixture(t);
  await write('.pi/agent/sessions/corrupt.jsonl', [
    '{"type":"message","usage":',
    lines({ type: 'message', timestamp: local(1), message: { role: 'assistant', content: [
      { usage: { totalTokens: 9000 }, text: JSON.stringify(message('fake', 9000)) },
    ] } }),
    lines(message('legit', 4)), lines(message('negative', -9)), '',
  ].join('\n'));
  assert.deepEqual(await readTokenActivity('pi', { home }), { sources: ['pi'], partial: true, days: [day(4)] });
});
