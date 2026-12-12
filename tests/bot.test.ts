import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { type TestContext, test } from 'node:test';
import { promisify } from 'node:util';
import { BotStore, botSessionDir } from '../src/main/bot';
import { findOnPath, PiRpc, type PiRpcOptions, type RpcCommand } from '../src/main/pi-rpc';
import { SessionManager } from '../src/main/session-manager';

async function fixture(t: TestContext) {
  const root = await fs.mkdtemp(path.join(__dirname, 'pi bot 测试-'));
  const dir = path.join(root, 'profile');
  const memory = path.join(dir, 'MEMORY.md');
  const env = {
    PI_CODING_AGENT_DIR: root,
    PI_CODING_AGENT_SESSION_DIR: path.join(root, 'sessions'),
    PI_BIN: path.join(root, 'no-real-pi'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: path.join(root, 'empty.gitconfig'),
  };
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  t.after(async () => {
    assert.equal(path.dirname(root), __dirname);
    await fs.rm(root, { recursive: true, force: true });
  });
  return { root, dir, memory, store: new BotStore(dir) };
}

test('bot profile and editable memory survive restart, partial saves and external edits', async (t) => {
  const { root, dir, memory, store } = await fixture(t);
  assert.equal((await store.get()).name, 'Pi');
  const purpose = 'Review "APIs" with 100% coverage\n按需改动';
  await Promise.all([
    store.save({ name: '审阅', purpose, cwd: root }),
    store.save({ memory: '使用中文', avatar: '💡' }),
  ]);
  const config = await new BotStore(dir).get();
  assert.deepEqual(config, { name: '审阅', purpose, cwd: root, memory: '使用中文', avatar: '💡', enabled: true });
  const launch = await store.prepare();
  assert.equal(launch.sessionDir, botSessionDir());
  assert.equal(launch.appendSystemFiles.at(-1), memory);
  assert.ok((await fs.readFile(launch.appendSystemFiles[0], 'utf8')).includes(purpose));
  await fs.writeFile(memory, 'prefer brevity');
  assert.equal((await store.save({ enabled: false })).memory, 'prefer brevity');
  assert.equal(new BotStore(dir).enabled, false);
  await assert.rejects(store.prepare(), /disabled/);
  await assert.rejects(store.save({ avatar: 'data:image/svg+xml;base64,AA==' }));
  await assert.rejects(store.save({ name: '  ' }));
  await assert.rejects(store.save({ cwd: 'relative' }));
  await assert.rejects(store.save({ memory: 'x'.repeat(32_001) }));
  assert.equal(await fs.readFile(memory, 'utf8'), 'prefer brevity');
});

test('an unreadable profile never enables automation or overwrites the bad data', async (t) => {
  const { dir, store } = await fixture(t);
  await fs.mkdir(dir);
  const file = path.join(dir, 'profile.json');
  await fs.writeFile(file, '{bad');
  assert.equal(store.enabled, false);
  await assert.rejects(store.get());
  await assert.rejects(store.save({ enabled: true }));
  assert.equal(await fs.readFile(file, 'utf8'), '{bad');
});

test('bot chats isolate warm processes, resume, fork, reload on edits and respect the off switch', async (t) => {
  const { root, store, memory } = await fixture(t);
  await store.save({ cwd: root, purpose: 'Review the changes' });
  const launches: PiRpcOptions[] = [];
  const commands: RpcCommand[] = [];
  const files = new WeakMap<PiRpc, string>();
  const botDir = botSessionDir();
  const original = path.join(botDir, 'first.jsonl');
  const fork = path.join(botDir, 'fork.jsonl');
  const chat = path.join(root, 'sessions', 'ordinary.jsonl');
  await fs.mkdir(botDir, { recursive: true });
  const history = (id: string) => [
    JSON.stringify({ type: 'session', id, cwd: root, version: 3 }),
    JSON.stringify({ type: 'message', id: 'q', parentId: null, message: { role: 'user', content: 'hi' } }),
  ].join('\n');
  await fs.writeFile(original, history('first'));
  await fs.writeFile(chat, history('ordinary'));
  t.mock.method(PiRpc.prototype, 'start', async function (this: PiRpc) {
    const options = (this as unknown as { options: PiRpcOptions }).options;
    launches.push(options);
    files.set(this, options.sessionFile ?? (options.sessionDir ? original : chat));
  });
  t.mock.method(PiRpc.prototype, 'send', async function (this: PiRpc, cmd: RpcCommand) {
    commands.push(cmd);
    if (cmd.type === 'get_state') return { sessionFile: files.get(this) };
    if (cmd.type === 'fork') {
      await fs.writeFile(fork, history('fork'));
      files.set(this, fork);
      return { text: 'hi', cancelled: false };
    }
    return {};
  });
  const first = new SessionManager(() => {}, store);
  await first.warmWorkspace(root);
  const meta = await first.create({ cwd: root, name: 'Bot test', botId: 'pi' });
  assert.equal(meta.botId, 'pi');
  assert.equal(launches.length, 2);
  assert.equal(launches[0].appendSystemFiles, undefined);
  assert.equal(launches[1].sessionDir, botDir);
  assert.equal((await first.create({ cwd: root })).botId, undefined);
  assert.equal(launches.length, 2);
  await first.closeAll();

  const second = new SessionManager(() => {}, store);
  const list = await second.listSessions();
  assert.equal(list.find(s => s.id === 'first')?.botId, 'pi');
  assert.equal(list.find(s => s.id === 'ordinary')?.botId, undefined);
  await second.prompt('first', 'review');
  assert.equal(launches.at(-1)?.sessionFile, original);
  await store.save({ purpose: 'Audit' });
  await second.prompt('first', 'again');
  assert.equal(launches.length, 4);
  assert.ok((await fs.readFile(launches.at(-1)!.appendSystemFiles![0], 'utf8')).includes('Audit'));
  await fs.writeFile(memory, 'terse replies');
  await second.prompt('first', 'summary');
  assert.equal(launches.at(-1)?.appendSystemFiles?.at(-1), memory);
  assert.equal((await second.forkSession('first', 'q')).meta?.botId, 'pi');
  await second.closeAll();

  const third = new SessionManager(() => {}, store);
  assert.equal((await third.listSessions()).filter(s => s.botId === 'pi').length, 2);
  await third.prompt('fork', 'test');
  await store.save({ enabled: false });
  assert.equal(third.botEnabled(), false);
  const before = commands.length;
  await assert.rejects(third.create({ cwd: root, botId: 'pi' }), /disabled/);
  await assert.rejects(third.prompt('first', 'test'), /disabled/);
  await assert.rejects(third.prompt('fork', 'test'), /disabled/);
  await assert.rejects(third.steer('fork', 'test'), /disabled/);
  await assert.rejects(third.followUp('fork', 'test'), /disabled/);
  await assert.rejects(third.editAndResend('fork', { userIndex: 0, text: 'test' }), /disabled/);
  assert.equal(commands.length, before);
  assert.equal((await third.getTranscript('first')).length, 1);
  await third.prompt('ordinary', 'test');
  assert.equal(launches.at(-1)?.sessionDir, undefined);
  await third.closeAll();
});

test('explicit bot workers branch from committed HEAD without touching source edits', async (t) => {
  const git = findOnPath(process.platform === 'win32' ? 'git.exe' : 'git');
  if (!git) return t.skip('Git unavailable');
  const { root, store } = await fixture(t);
  const repo = path.join(root, 'source & sub');
  await fs.mkdir(repo);
  const env = { ...process.env };
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']) delete env[key];
  const run = async (cwd: string, ...args: string[]) =>
    (await promisify(execFile)(git, args, { cwd, env, windowsHide: true })).stdout.trim();
  await run(repo, 'init', '-q', '-b', 'main');
  await assert.rejects(store.createWorker(repo), /commit/);
  await fs.writeFile(path.join(repo, 'file'), 'initial');
  await run(repo, 'add', 'file');
  await run(repo, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@localhost', 'commit', '-qm', 'initial');
  await fs.writeFile(path.join(repo, 'file'), 'local edits');
  const worker = await store.createWorker(repo);
  assert.equal(path.dirname(worker), path.join(root, 'profile', 'workers'));
  assert.match(await run(worker, 'branch', '--show-current'), /^safina\/pi-/);
  assert.equal(await run(repo, 'branch', '--show-current'), 'main');
  assert.equal(await fs.readFile(path.join(worker, 'file'), 'utf8'), 'initial');
  assert.equal(await fs.readFile(path.join(repo, 'file'), 'utf8'), 'local edits');
  await store.save({ enabled: false });
  await assert.rejects(store.createWorker(repo), /disabled/);
});
