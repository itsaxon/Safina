import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { PiRpc, type PiRpcOptions, type RpcCommand } from '../src/main/pi-rpc';
import { SessionManager } from '../src/main/session-manager';
import {
  appendRenameToDiskSession, buildPiDefaults, parseListModelsOutput, readDiskSessionDetail, readDiskSessionTree,
  readPiConfigSnapshot, scanDiskSessions, updatePiConfigFile,
} from '../src/main/session-store';
import { localDateKey } from '../src/main/default-workspace';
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
    SAFINA_DEFAULT_WORKSPACE: path.join(root, 'Documents'),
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
  const documents = path.join(root, 'Documents');
  await fs.mkdir(documents, { recursive: true });
  return { root, documents, file, fork, header, user, model, reply, save };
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

test('global catalog defaults to the first available model, preserves providers and refreshes after sign-in changes', async t => {
  await fixture(t);
  const first = { provider: 'openai', id: 'shared', reasoning: false, headers: { private: 'omit' } };
  const second = {
    provider: 'qwen-token-plan-individual-cn', id: 'shared', name: 'Qwen', contextWindow: 200000,
    reasoning: true, thinkingLevelMap: { off: null, minimal: null, low: null, medium: null, high: 'high', max: 'max' },
  };
  let models = [first, second, first];
  const launched: PiRpcOptions[] = [];
  const close = t.mock.method(PiRpc.prototype, 'close', async () => {});
  t.mock.method(PiRpc.prototype, 'start', async function (this: PiRpc) {
    launched.push((this as unknown as { options: PiRpcOptions }).options);
  });
  t.mock.method(PiRpc.prototype, 'send', async (command: RpcCommand) => {
    if (command.type === 'get_state') return { model: second, thinkingLevel: 'high' };
    assert.equal(command.type, 'get_available_models');
    return { models };
  });
  const manager = new SessionManager(() => assert.fail('catalog must not emit chat events'));
  const [a, b] = await Promise.all([manager.listGlobalModels(), manager.listGlobalModels()]);
  assert.equal(launched.length, 1);
  assert.equal(launched[0].noSession, true);
  assert.equal(close.mock.callCount(), 1);
  assert.deepEqual(a, b);
  assert.deepEqual(a, {
    provider: first.provider, model: first.provider + '/shared', thinking: undefined,
    models: [
      { provider: 'openai', id: 'shared', name: 'shared', thinkingLevels: ['off'] },
      { provider: second.provider, id: 'shared', name: 'Qwen', contextWindow: 200000, thinkingLevels: ['high', 'max'] },
    ],
  });
  models = [second];
  assert.deepEqual((await manager.listGlobalModels()).models, [a.models[1]]);
  assert.equal(close.mock.callCount(), 2);
});

test('global catalog honors configured defaultProvider and defaultModel over pi fallback state', async t => {
  const { root } = await fixture(t);
  const openaiModel = { provider: 'openai', id: 'gpt-5', reasoning: true };
  const customModel = { provider: 'qwen-token-plan-individual-cn', id: 'qwen3.5-plus', reasoning: true };
  await fs.writeFile(path.join(root, 'settings.json'), JSON.stringify({
    defaultProvider: customModel.provider,
    defaultModel: customModel.id,
    defaultThinkingLevel: 'high',
  }));
  t.mock.method(PiRpc.prototype, 'start', async () => {});
  t.mock.method(PiRpc.prototype, 'close', async () => {});
  t.mock.method(PiRpc.prototype, 'send', async (command: RpcCommand) => {
    if (command.type === 'get_state') return { model: openaiModel, thinkingLevel: 'medium' };
    return { models: [openaiModel, customModel] };
  });
  const manager = new SessionManager(() => {});
  const defaults = await manager.listGlobalModels();
  assert.equal(defaults.provider, customModel.provider);
  assert.equal(defaults.model, `${customModel.provider}/${customModel.id}`);
  assert.equal(defaults.thinking, 'high');
});

test('selecting a model uses the provider plus full id and reports the effective thinking level', async t => {
  const { file } = await fixture(t);
  const models = ['first', 'second'].map(provider => ({ provider, id: 'org/model', reasoning: true }));
  let model = models[0];
  t.mock.method(PiRpc.prototype, 'start', async () => {});
  t.mock.method(PiRpc.prototype, 'send', async (command: RpcCommand) => {
    if (command.type === 'get_state') return { sessionFile: file, model, thinkingLevel: model === models[0] ? 'low' : 'high' };
    if (command.type === 'get_available_models') return { models };
    if (command.type === 'set_model') {
      assert.deepEqual(command, { type: 'set_model', provider: 'second', modelId: 'org/model' });
      return model = models[1];
    }
    assert.equal(command.type, 'set_thinking_level');
    return {};
  });
  const manager = new SessionManager(() => {});
  t.after(() => manager.closeAll());
  const choices = await manager.listModels('original');
  assert.equal(choices[0].thinkingLevels, undefined);
  await manager.setModel('original', 'second/org/model');
  assert.equal((await manager.listSessions())[0].model, 'second/org/model');
  assert.equal((await manager.listSessions())[0].thinking, 'high');
  await manager.setThinking('original', 'low');
  assert.equal((await manager.listSessions())[0].thinking, 'high');
});

test('legacy model tables ignore diagnostics, styling and column padding', () => {
  assert.deepEqual(parseListModelsOutput([
    'Warning:  unrelated extension output',
    'provider  model  context  max-out  thinking  images',
    '\u001b[32mopenai\u001b[0m  model  1.0M  32K  no  yes',
    'qwen\torg/model\t128K\t16K\tyes\tno',
  ].join('\r\n')).map(m => [m.provider, m.id, m.contextWindow, m.thinkingLevels?.length]), [
    ['openai', 'model', 1000000, 1], ['qwen', 'org/model', 128000, undefined],
  ]);
});

test('credential changes reload an idle pi writer from disk, without interrupting a running one', async t => {
  const { manager, launched, file } = await mockSession(t);
  await manager.listModels('original');
  await manager.clearWarmPool(true);
  await manager.listModels('original');
  assert.deepEqual(launched.map(item => item.sessionFile), [file, file]);
  assert.equal((await manager.getTranscript('original')).length, 2);
  launched[1].onEvent?.({ type: 'agent_start' });
  await manager.clearWarmPool(true);
  await manager.listModels('original');
  assert.equal(launched.length, 2);
});

test('a refreshed credential catalog cannot be overwritten by a previous in-flight lookup', async t => {
  await fixture(t);
  const manager = new SessionManager(() => {});
  t.after(() => manager.closeAll());
  const calls = new Set<PiRpc>();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  t.mock.method(PiRpc.prototype, 'start', async function (this: PiRpc) { calls.add(this); });
  t.mock.method(PiRpc.prototype, 'close', async () => {});
  t.mock.method(PiRpc.prototype, 'send', async function (this: PiRpc, command: RpcCommand) {
    const stale = calls.values().next().value === this;
    if (stale) await gate;
    const model = { provider: 'openai', id: stale ? 'removed' : 'added' };
    return command.type === 'get_state' ? { model } : { models: [model] };
  });
  const old = manager.listGlobalModels();
  await manager.clearWarmPool(true);
  const current = await manager.listGlobalModels();
  release();
  await assert.rejects(old, /cancelled/);
  assert.equal(current.model, 'openai/added');
  assert.equal(calls.size, 2);
});

test('cold starts restore an explicitly requested or per-model off after pi initially clamped it to low', async t => {
  const { root } = await fixture(t);
  const manager = new SessionManager(() => {});
  t.after(() => manager.closeAll());
  const model = { provider: 'qwen-token-plan-individual-cn', id: 'deepseek-v4.1-flash-1017',
    safinaThinkingPatched: true, thinkingLevelMap: { off: 'none', low: 'low', high: 'high', max: 'max' } };
  const ref = model.provider + '/' + model.id;
  const levels = new Map<PiRpc, unknown>();
  t.mock.method(PiRpc.prototype, 'start', async () => {});
  t.mock.method(PiRpc.prototype, 'send', async function (this: PiRpc, command: RpcCommand) {
    if (command.type === 'get_state') return { model, thinkingLevel: levels.get(this) ?? 'low' };
    if (command.type === 'set_thinking_level') levels.set(this, command.level);
    if (command.type === 'get_available_models') return { models: [model] };
    return {};
  });
  assert.equal((await manager.create({ cwd: root, model: ref, thinking: 'off' })).thinking, 'off');
  await fs.writeFile(path.join(root, 'settings.json'), JSON.stringify({
    defaultThinkingLevel: 'max', modelThinkingLevels: { [ref]: 'off' },
  }));
  assert.equal((await manager.listGlobalModels()).thinking, 'off');
  assert.deepEqual([...levels.values()], ['off', 'off']);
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

test('live and persisted pi replies use the same measured duration and completion time', async t => {
  const { manager, launched, file, save, header, user, model } = await mockSession(t);
  await manager.listModels('original');
  const start = Date.parse('2026-02-02T07:54:59Z');
  const message = {
    role: 'assistant', content: [{ type: 'text', text: 'done' }], model: 'test-model',
    timestamp: start, durationMs: 2_000, usage: { input: 10, output: 90 }, stopReason: 'stop',
  };
  const emit = launched[0].onEvent!;
  emit({ type: 'message_start', message: { role: 'assistant', timestamp: start } });
  emit({ type: 'message_end', message });
  const live = await manager.getTranscript('original');
  // Delayed persistence must not inflate the duration of generation.
  await save([header, user, model, {
    type: 'message', id: 'a', parentId: 'm', timestamp: new Date(start + 10_000).toISOString(), message,
  }]);
  const disk = await readDiskSessionDetail(file);
  for (const history of [live, disk.transcript]) {
    const reply = history.at(-1);
    assert.ok(reply?.kind === 'message');
    assert.equal(reply.timestamp, start + 2_000);
    assert.equal(reply.turnStats?.model, 'test-model');
    assert.equal(reply.turnStats?.tokPerSec, 45);
    assert.equal(reply.turnStats?.durationMs, 2_000);
  }
  assert.equal(disk.stats.avgTokPerSec, 45);
});

test('legacy history only uses the assistant’s own timing and preserves model without usage', async t => {
  const { file, save, header, user, model, reply } = await fixture(t);
  const start = Date.parse('2026-02-02T07:54:59Z');
  const finish = start + 1_200;
  const load = async (fields: Record<string, unknown>) => {
    await save([header, { ...user, timestamp: new Date(start - 30_000).toISOString() }, model, {
      ...reply, timestamp: new Date(finish).toISOString(), message: { ...reply.message, ...fields },
    }]);
    const item = (await readDiskSessionDetail(file)).transcript.at(-1);
    assert.ok(item?.kind === 'message');
    assert.equal(item.timestamp, finish);
    return item.turnStats;
  };
  assert.equal((await load({}))?.model, 'gateway/org/model');
  const usage = { output: 60 };
  assert.equal((await load({ timestamp: start, usage }))?.tokPerSec, 50);
  assert.equal((await load({ usage }))?.tokPerSec, undefined);
  assert.equal((await load({ timestamp: start, durationMs: 0, usage }))?.tokPerSec, undefined);
  assert.equal((await load({ timestamp: start, stopReason: 'deferred', usage }))?.tokPerSec, undefined);
});

test('finished responses do not present streamed character estimates as measured token rates', async t => {
  const { manager, launched } = await mockSession(t);
  await manager.listModels('original');
  const emit = launched[0].onEvent!;
  const text = 'A short answer with no usage data';
  emit({ type: 'message_start', message: { role: 'assistant', model: 'from-start' } });
  emit({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: text } });
  emit({ type: 'message_end', message: { role: 'assistant', content: text, durationMs: 1_000 } });
  const item = (await manager.getTranscript('original')).at(-1);
  assert.ok(item?.kind === 'message');
  assert.equal(item.text, text);
  assert.equal(item.turnStats?.model, 'from-start');
  assert.equal(item.turnStats?.outputTokens, undefined);
  assert.equal(item.turnStats?.tokPerSec, undefined);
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

test('date folders use the local calendar day', () => {
  assert.equal(localDateKey(new Date(2026, 11, 15, 23, 59, 59)), '2026-12-15');
  assert.equal(localDateKey(new Date(2027, 0, 1, 0, 0, 1)), '2027-01-01');
});

test('default workspace sessions use a dated session directory while projects keep the pi default', async (t) => {
  const { root, documents } = await fixture(t);
  const launched: PiRpcOptions[] = [];
  t.mock.method(PiRpc.prototype, 'start', async function (this: PiRpc) {
    launched.push((this as unknown as { options: PiRpcOptions }).options);
  });
  t.mock.method(PiRpc.prototype, 'send', async (command: RpcCommand) => {
    if (command.type === 'get_state') {
      return { model: { provider: 'gateway', id: 'org/model', thinkingLevel: 'low' } };
    }
    return {};
  });
  const manager = new SessionManager(() => {});
  t.after(() => manager.closeAll());
  await manager.create({ cwd: documents });
  await manager.create({ cwd: root });
  const dated = path.join(documents, localDateKey());
  assert.equal(launched[0].sessionDir, dated);
  assert.equal(launched[1].sessionDir, undefined);
  assert.equal((await fs.stat(dated)).isDirectory(), true);
});

test('dated workspace sessions are listed with the normal local chats', async (t) => {
  const { documents } = await fixture(t);
  const sessionFile = (dir: string, id: string, cwd: string) => fs.mkdir(dir, { recursive: true })
    .then(() => fs.writeFile(path.join(dir, 'session.jsonl'),
      JSON.stringify({ type: 'session', version: 3, id, cwd, timestamp: '2026-12-15T08:00:00.000Z' }) + '\n'));
  await sessionFile(path.join(documents, '2026-12-15'), 'dated-1', documents);
  await sessionFile(path.join(documents, '2026-12-16'), 'dated-2', documents);
  await sessionFile(path.join(documents, 'notes'), 'not-a-date', documents);
  const sessions = await scanDiskSessions();
  const ids = sessions.map((session) => session.id);
  assert.ok(ids.includes('dated-1') && ids.includes('dated-2'));
  assert.equal(ids.includes('not-a-date'), false);
});
