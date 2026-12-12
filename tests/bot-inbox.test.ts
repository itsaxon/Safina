import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import { request } from 'node:http';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { BotInbox } from '../src/main/bot-inbox';
import type { BotInboxState } from '../src/shared/bot-inbox';

async function fixture(t: TestContext) {
  const root = await fs.mkdtemp(path.join(__dirname, 'inbox-'));
  const file = path.join(root, 'inbox.json');
  let active = true;
  const changes: BotInboxState[] = [];
  const instances: BotInbox[] = [];
  const make = (port = 0) => {
    const inbox = new BotInbox(file, () => active, state => changes.push(state), port);
    instances.push(inbox);
    return inbox;
  };
  t.after(async () => {
    await Promise.all(instances.map(item => item.close()));
    assert.equal(path.dirname(root), __dirname);
    await fs.rm(root, { recursive: true, force: true });
  });
  const inbox = make();
  const enable = async () => {
    const key = await inbox.rotateKey();
    const { endpoint, listening } = await inbox.setEnabled(true);
    assert.equal(listening, true);
    return { key, endpoint };
  };
  return { inbox, file, make, enable, changes, pause: () => { active = false; }, resume: () => { active = true; } };
}

const example = { source: 'github', title: 'Issue #7', text: 'Review this', eventId: '7', url: 'https://example.org/7' };
async function submit(endpoint: string, key: string, data: unknown = example, headers: Record<string, string> = {}) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key, ...headers },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(2000),
  });
  await response.text();
  return response.status;
}

test('webhook starts off, persists only a digest, de-duplicates, rotates and stops on bot pause', async t => {
  const { inbox, enable, make, pause, resume, file, changes } = await fixture(t);
  const initial = await inbox.sync();
  assert.equal(initial.enabled, false);
  assert.equal(initial.listening, false);
  await assert.rejects(inbox.setEnabled(true), /key/);
  const { key, endpoint } = await enable();
  assert.equal(new URL(endpoint).hostname, '127.0.0.1');
  assert.equal(key.length, 43);
  assert.deepEqual((await Promise.all([submit(endpoint, key), submit(endpoint, key)])).sort(), [200, 202]);
  assert.equal((await inbox.get()).items.length, 1);
  assert.equal(await submit(endpoint, key, { ...example, source: 'linear' }), 202);
  const replacement = await inbox.rotateKey();
  assert.notEqual(key, replacement);
  assert.equal(await submit(endpoint, key), 401);
  assert.equal(await submit(endpoint, replacement), 200);
  const raw = await fs.readFile(file, 'utf8');
  for (const secret of [key, replacement]) {
    assert.equal(raw.includes(secret), false);
    assert.equal(JSON.stringify(changes).includes(secret), false);
  }
  pause();
  assert.equal(await submit(endpoint, replacement), 403);
  assert.equal((await inbox.sync()).listening, false);
  await assert.rejects(submit(endpoint, replacement));
  resume();
  assert.equal((await inbox.sync()).listening, true);
  await inbox.close();
  const next = make();
  const state = await next.sync();
  assert.equal(state.items.length, 2);
  assert.equal(state.items[0].source, 'linear');
  assert.equal(state.listening, true);
  const remaining = await next.remove(state.items[0].id);
  assert.equal(remaining.items.length, 1);
  assert.equal(await submit(state.endpoint, replacement), 200);
  assert.equal((await next.setEnabled(false)).listening, false);
  assert.equal((await make().sync()).listening, false);
});

test('webhook rejects browser requests, alternate routes, commands, oversized content and bad metadata', async t => {
  const { inbox, enable } = await fixture(t);
  const { key, endpoint } = await enable();
  assert.equal(await submit(endpoint, 'x'.repeat(43)), 401);
  assert.equal(await submit(endpoint + '?key=bad', key), 404);
  assert.equal(await submit(endpoint, key, example, { Origin: 'https://example.org' }), 403);
  assert.equal(await submit(endpoint, key, example, { 'X-Forwarded-For': '192.0.2.4' }), 403);
  assert.equal(await submit(endpoint, key, example, { 'Content-Type': 'text/plain' }), 415);
  assert.equal(await submit(endpoint, key, { ...example, text: 'x'.repeat(33_000) }), 413);
  for (const patch of [
    { source: 'untrusted' }, { text: '' }, { text: 'x'.repeat(8001) }, { sender: '\ninvalid' },
    { command: 'sh' }, { cwd: '/' }, { url: 'javascript:alert(0)' }, { url: 'https://x:y@example.org' },
    { eventId: 1 }, { title: ['wrong'] }, { autoRun: true }, { id: 'fake' },
  ]) assert.equal(await submit(endpoint, key, { ...example, ...patch }), 400);
  assert.equal((await inbox.get()).items.length, 0);
});

test('webhook checks a key again when it rotates during a streaming request', async t => {
  const { inbox, enable } = await fixture(t);
  const { key, endpoint } = await enable();
  const upload = request(endpoint, {
    method: 'POST', signal: AbortSignal.timeout(3000),
    headers: { Expect: '100-continue', Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
  });
  upload.flushHeaders();
  await once(upload, 'continue');
  const response = once(upload, 'response');
  upload.write('{"source":"linear",');
  await inbox.rotateKey();
  upload.end('"text":"test"}');
  const [res] = await response;
  res.resume();
  assert.equal(res.statusCode, 403);
  assert.equal((await inbox.get()).items.length, 0);
});

test('webhook limits request rate, handles bind conflicts and never evicts queued messages', async t => {
  const { inbox, enable, make, file } = await fixture(t);
  const { key, endpoint } = await enable();
  const other = make(Number(new URL(endpoint).port));
  const failed = await other.sync();
  assert.equal(failed.listening, false);
  assert.ok(failed.error);
  await other.close();
  for (let i = 0; i < 30; i++) assert.equal(await submit(endpoint, 'bad'), 401);
  assert.equal(await submit(endpoint, key), 429);
  await inbox.close();
  const saved = JSON.parse(await fs.readFile(file, 'utf8'));
  saved.items = Array.from({ length: 100 }, (_, i) => ({
    ...example, receivedAt: Date.now(), id: randomUUID(), eventId: 'item-' + i,
  }));
  await fs.writeFile(file, JSON.stringify(saved));
  const full = make();
  const state = await full.sync();
  assert.equal(await submit(state.endpoint, key), 429);
  assert.equal((await full.get()).items.length, 100);
  await full.remove(state.items[0].id);
  assert.equal(await submit(state.endpoint, key), 202);
});
