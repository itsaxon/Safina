import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { PiRpc, type PiRpcOptions, type RpcCommand } from '../src/main/pi-rpc';
import { SessionManager } from '../src/main/session-manager';
import {
  appendRenameToDiskSession, buildPiDefaults, readDiskSessionDetail, readDiskSessionTree,
  readPiConfigSnapshot, updatePiConfigFile,
} from '../src/main/session-store';
import { mergeTranscript, normalizeMeta, upsertItem } from '../src/renderer/state';
import type { SessionEvent, TranscriptItem } from '../src/shared/types';

async function fixture(t: TestContext) {
  const root = await fs.mkdtemp(path.join(__dirname, 'session-'));
  const file = path.join(root, 'history.jsonl');
  const fork = path.join(root, 'branch.jsonl');
  const env = {
    PI_CODING_AGENT_DIR: root,
    PI_CODING_AGENT_SESSION_DIR: root,
    PI_BIN: path.join(root, 'no-real-cli'),
  };
  for (const [key, value] of Object.entries(env)) {
    const original = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (original === undefined) delete process.env[key];
      else process.env[key] = original;
    });
  }
  t.after(async () => {
    assert.equal(path.dirname(root), __dirname);
    await fs.rm(root, { recursive: true, force: true });
  });
  const header = { type: 'session', version: 3, id: 'original', cwd: root };
  const user = { type: 'message', id: 'q', parentId: null, message: { role: 'user', content: 'hello' } };
  const model = { type: 'model_change', id: 'm', parentId: 'q', provider: 'gateway', modelId: 'org/model' };
  const reply = { type: 'message', id: 'a', parentId: 'm', message: { role: 'assistant', content: 'hi' } };
  const save = (entries: unknown[], dest = file) =>
    fs.writeFile(dest, entries.map((entry) => JSON.stringify(entry)).join('\n'));
  await save([header, user, model, reply]);
  return { root, file, fork, header, user, model, reply, save };
}

async function mockSession(t: TestContext) {
  const files = await fixture(t);
  const events: SessionEvent[] = [];
  const launched: PiRpcOptions[] = [];
  const commands: RpcCommand[] = [];
  let currentFile = files.file;
  t.mock.method(PiRpc.prototype, 'start', async function (this: PiRpc) {
    launched.push((this as unknown as { options: PiRpcOptions }).options);
  });
  t.mock.method(PiRpc.prototype, 'send', async (command: RpcCommand) => {
    commands.push(command);
    switch (command.type) {
      case 'get_state':
        return { sessionFile: currentFile, model: { provider: 'gateway', id: 'org/model' } };
      case 'get_available_models':
        return { models: [
          { provider: 'other', id: 'gateway/org/model' },
          { provider: 'gateway', id: 'org/model' },
        ] };
      case 'get_fork_messages':
        return { messages: [{ entryId: 'q', text: 'hello' }] };
      case 'fork':
        currentFile = files.fork;
        return { cancelled: false };
      case 'switch_session':
        currentFile = String(command.sessionPath);
        return { cancelled: false };
      case 'prompt':
        if (command.message === 'reject') throw new Error('prompt rejected');
        return { disposition: command.message === '/handled' ? 'handled' : 'started' };
      default:
        return {};
    }
  });
  const manager = new SessionManager((event) => events.push(event));
  t.after(() => manager.closeAll());
  await manager.listSessions();
  return { ...files, manager, events, launched, commands };
}

test('renaming preserves large final entries and hidden parents, even without a final newline', async (t) => {
  const { file, header, user, model, reply, save } = await fixture(t);
  const text = '长'.repeat(70_000);
  await save([header, user, model, { ...reply, message: { role: 'assistant', content: text } }]);
  await appendRenameToDiskSession(file, 'new title');
  const detail = await readDiskSessionDetail(file);
  assert.equal(detail.name, 'new title');
  assert.equal(detail.model, 'gateway/org/model');
  assert.deepEqual(detail.transcript.map((it) => it.kind === 'message' && it.text), ['hello', text]);
  const tree = await readDiskSessionTree(file);
  assert.equal(tree.leafId, 'a');
  assert.equal(tree.roots.length, 1);
  assert.equal(tree.roots[0].isActiveBranch, true);
  assert.equal(tree.roots[0].children[0].id, 'a');
});

test('pi settings preserve nested options, serialize concurrent patches and reject broken JSON', async (t) => {
  const { root } = await fixture(t);
  const settings = path.join(root, 'settings.json');
  await fs.writeFile(settings, JSON.stringify({
    autoRetry: true, retry: { enabled: false, maxRetries: 4 }, compaction: { keepRecentTokens: 200 },
  }));
  assert.equal((await readPiConfigSnapshot()).autoRetry, false);
  await Promise.all([updatePiConfigFile({ autoRetry: true }), updatePiConfigFile({ autoCompaction: false })]);
  const saved = JSON.parse(await fs.readFile(settings, 'utf8'));
  assert.deepEqual(saved.retry, { enabled: true, maxRetries: 4 });
  assert.deepEqual(saved.compaction, { enabled: false, keepRecentTokens: 200 });
  await fs.writeFile(settings, '{"incomplete"');
  await assert.rejects(updatePiConfigFile({ autoRetry: true }), /JSON/);
  assert.equal(await fs.readFile(settings, 'utf8'), '{"incomplete"');
});

test('a failed trash operation preserves both the original file and its sidebar entry', async (t) => {
  const { manager, file, events } = await mockSession(t);
  await manager.listModels('original');
  await assert.rejects(manager.deleteSession('original', async () => { throw new Error('trash unavailable'); }));
  assert.equal((await manager.listSessions())[0].live, false);
  assert.equal((await manager.getTranscript('original')).length, 2);
  assert.equal(events.some((event) => event.kind === 'meta' && event.meta.status === 'closed'), false);
  await fs.access(file);
});

test('concurrent resume, model selection and crash recovery use one pi writer at a time', async (t) => {
  const { manager, launched, events, commands } = await mockSession(t);
  await Promise.all([manager.listModels('original'), manager.setModel('original', 'gateway/org/model')]);
  assert.equal(launched.length, 1);
  assert.deepEqual(commands.find((cmd) => cmd.type === 'set_model'), {
    type: 'set_model', provider: 'gateway', modelId: 'org/model',
  });
  const defaults = buildPiDefaults({ provider: 'gateway', model: 'org/model' }, []);
  assert.equal((await manager.listSessions())[0].model, defaults.model);
  launched[0].onExit?.(new Error('offline'));
  assert.equal((await manager.listSessions())[0].status, 'error');
  await manager.prompt('original', '/handled');
  assert.equal(launched.length, 2);
  assert.equal((await manager.listSessions())[0].status, 'idle');
  assert.ok(events.some((event) => event.kind === 'raw' && event.event.type === 'prompt_handled'));
  assert.ok(events.some((event) => event.kind === 'transcript_reset' && event.items.length === 2));
});

test('streaming snapshots flush the buffered text once and preserve incomplete responses on abort', async (t) => {
  const { manager, launched, events } = await mockSession(t);
  await manager.listModels('original');
  const emit = launched[0].onEvent!;
  emit({ type: 'agent_start' });
  emit({ type: 'message_start', message: { role: 'assistant' } });
  emit({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: 'partial' } });
  await manager.getTranscript('original');
  assert.equal(events.filter((e) => e.kind === 'delta').length, 1);
  emit({ type: 'message_update', assistantMessageEvent: { type: 'text_end' } });
  emit({ type: 'message_end', message: { role: 'assistant', stopReason: 'aborted', content: [] } });
  const transcript = await manager.getTranscript('original');
  const response = transcript.at(-2);
  assert.equal(response?.kind === 'message' && response.text, 'partial');
  assert.equal(events.filter((e) => e.kind === 'delta').length, 1);
});

test('edit rejection restores the old conversation, and a missing replacement file never triggers trash', async (t) => {
  const { manager, file } = await mockSession(t);
  let attempts = 0;
  const trash = async () => { attempts++; };
  const input = { entryId: 'q', userIndex: 0, text: 'reject' };
  await assert.rejects(manager.editAndResend('original', input, trash), /prompt rejected/);
  assert.equal((await manager.listSessions())[0].sessionFile, file);
  assert.equal((await manager.getTranscript('original')).length, 2);
  await manager.editAndResend('original', { ...input, text: 'ok' }, trash);
  assert.equal(attempts, 0);
  await fs.access(file);
});

test('forking a reopened chat keeps the original accessible under a distinct sidebar entry', async (t) => {
  const { manager, file, fork } = await mockSession(t);
  await manager.forkSession('original', 'q');
  const all = await manager.listSessions(true);
  const previous = all.find((session) => session.sessionFile === file);
  const current = all.find((session) => session.sessionFile === fork);
  assert.ok(previous && current);
  assert.notEqual(current.id, previous.id);
  assert.equal((await manager.getTranscript(previous.id)).length, 2);
  assert.equal((await manager.getTranscript(current.id)).length, 0);
});

test('tool-only usage and interrupted tool results agree in live and saved history', async (t) => {
  const { manager, launched, file, save, header, user, model } = await mockSession(t);
  await manager.listModels('original');
  const message = {
    role: 'assistant', content: [{ type: 'toolCall', id: 'call', name: 'read' }],
    usage: { input: 43, output: 2 }, stopReason: 'aborted',
  };
  const emit = launched[0].onEvent!;
  emit({ type: 'agent_start' });
  emit({ type: 'message_start', message: { role: 'assistant' } });
  emit({ type: 'message_end', message });
  emit({ type: 'agent_settled' });
  await save([header, user, model, { type: 'message', id: 'a', parentId: 'm', message }]);
  for (const history of [await manager.getTranscript('original'), (await readDiskSessionDetail(file)).transcript]) {
    const tool = history.find((item) => item.kind === 'tool');
    assert.equal(tool?.call.status, 'error');
    assert.ok(history.some((item) => item.kind === 'message' && item.turnStats?.inputTokens === 43));
  }
});

test('shorter final responses and tool results replace stale partial content', () => {
  const draft: TranscriptItem = { kind: 'message', seq: 1, role: 'assistant', text: 'old long draft', streaming: true };
  const final = { ...draft, text: 'final', streaming: false };
  const [resolved] = upsertItem([draft], final);
  assert.equal(resolved.kind === 'message' && resolved.text, 'final');
  assert.equal(resolved.kind === 'message' && resolved.streaming, false);
  assert.deepEqual(mergeTranscript([final], [draft]), [final]);
  const tool: TranscriptItem = { kind: 'tool', seq: 2, call: { id: 'a', name: 'read', output: 'working' } };
  const [result] = upsertItem([tool], { ...tool, call: { ...tool.call, status: 'ok', output: 'ok' } });
  assert.equal(result.kind === 'tool' && result.call.output, 'ok');
  const broken = normalizeMeta({ status: 'error', error: 'offline' }, 'same');
  assert.equal(normalizeMeta({ status: 'idle' }, 'same', broken).error, undefined);
});
