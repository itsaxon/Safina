// Optional real pi integration test. Run "npm test" first, then "node tests/bot-cli.cjs".
// Uses an isolated pi profile and an OpenAI-compatible model stub bound only to loopback.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const { test } = require('node:test');
const { BotStore, botSessionDir } = require('../.test-build/src/main/bot');
const { SessionManager } = require('../.test-build/src/main/session-manager');
const { TaskController } = require('../.test-build/src/main/tasks');

test('local pi loads bot memory, refreshes the active chat and isolates ordinary chats', async (t) => {
  const base = path.resolve(__dirname, '../.test-build');
  const root = await fs.mkdtemp(path.join(base, 'bot cli 测试-'));
  const agent = path.join(root, 'agent');
  const requests = [];
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push(JSON.parse(body).messages);
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    for (const delta of [{ role: 'assistant', content: 'fixture-ok' }, { content: '' }]) {
      const event = {
        id: 'local-fixture', model: 'fixture-model', created: Math.floor(Date.now() / 1000),
        object: 'chat.completion.chunk',
        choices: [{ index: 0, delta, finish_reason: delta.role ? null : 'stop' }],
      };
      res.write('data: ' + JSON.stringify(event) + '\n\n');
    }
    res.end('data: [DONE]\n\n');
  });
  const store = new BotStore(path.join(root, 'profile'));
  const settled = new Set();
  let tasks;
  const manager = new SessionManager(event => {
    tasks?.onSessionEvent(event);
    if (event.kind === 'raw' && event.event.type === 'agent_settled') settled.add(event.sessionId);
  }, store);
  t.after(async () => {
    await tasks?.close();
    await manager.closeAll();
    server.closeAllConnections();
    server.close();
    assert.equal(path.dirname(root), base);
    await fs.rm(root, { recursive: true, force: true, maxRetries: 3 });
  });

  for (const key of Object.keys(process.env)) {
    if (/(?:TOKEN|API_KEY|SECRET|PASSWORD|PROXY)/i.test(key)) delete process.env[key];
  }
  Object.assign(process.env, {
    PI_CODING_AGENT_DIR: agent, PI_CODING_AGENT_SESSION_DIR: path.join(root, 'sessions'),
    PI_OFFLINE: '1', NO_PROXY: '127.0.0.1,localhost',
  });
  await fs.mkdir(agent, { recursive: true });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const baseUrl = 'http://127.0.0.1:' + server.address().port + '/v1';
  await fs.writeFile(path.join(agent, 'models.json'), JSON.stringify({
    providers: {
      fixture: { baseUrl, api: 'openai-completions', apiKey: 'dummy-local-key', models: [{ id: 'fixture-model' }] },
    },
  }));
  await fs.writeFile(path.join(agent, 'settings.json'), JSON.stringify({
    defaultProvider: 'fixture', defaultModel: 'fixture-model', retry: { enabled: false },
  }));
  const options = { cwd: root, name: 'Fixture', model: 'fixture/fixture-model' };
  async function turn(session, prompt) {
    assert.equal(session.model, options.model);
    settled.delete(session.id);
    await manager.prompt(session.id, prompt);
    for (let i = 0; i < 200 && !settled.has(session.id); i++) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.ok(settled.has(session.id));
    const messages = requests.find(chat => chat.some(m => m.role === 'user' && JSON.stringify(m).includes(prompt)));
    assert.ok(messages);
    return {
      context: JSON.stringify(messages.filter(m => ['system', 'developer'].includes(m.role))),
      history: JSON.stringify(messages.filter(m => m.role === 'user')),
    };
  }

  await store.save({ cwd: root, memory: 'bot-memory-100% \n 测试', purpose: 'bot-purpose-100%' });
  const bot = await manager.create({ ...options, botId: 'pi' });
  assert.equal(path.dirname(bot.sessionFile), botSessionDir());
  const first = await turn(bot, 'fixture-query');
  assert.match(first.context, /bot-memory-100%/);
  assert.match(first.context, /bot-purpose-100%/);
  await store.save({ purpose: 'revised-purpose', memory: 'revised-memory' });
  const next = await turn(bot, 'verify-updates');
  assert.match(next.context, /revised-purpose/);
  assert.match(next.context, /revised-memory/);
  assert.doesNotMatch(next.context, /bot-memory-100%/);
  assert.match(next.history, /fixture-query/);
  const clone = await manager.cloneSession(bot.id);
  assert.equal(clone.meta.botId, 'pi');
  assert.notEqual(clone.meta.sessionFile, bot.sessionFile);
  assert.equal(path.dirname(clone.meta.sessionFile), botSessionDir());
  await manager.closeSession(bot.id);
  const normal = await turn(await manager.create(options), 'ordinary-query');
  assert.doesNotMatch(normal.context, /bot-memory-100%|revised-memory|revised-purpose/);

  // Exercise the same creation, terminal-event and disk history path used by the app.
  tasks = new TaskController(manager, {file:path.join(root,'test-tasks.json'),autoSchedule:false});
  const task = await tasks.save({ ...options, title:'Board task', status:'todo', schedule:null,
    botId:'pi', prompt:'verify-board-task', checklist:[{text:'proof of completion',done:false}] });
  await tasks.run(task.id);
  for (let i=0; i<300 && tasks.running; i++) await new Promise(resolve => setTimeout(resolve, 50));
  const [saved] = await tasks.list();
  assert.equal(saved.lastRun.status, 'success', JSON.stringify(saved.lastRun));
  assert.equal(saved.status,'review');
  assert.equal(saved.lastRun.result,'fixture-ok');
  const jobRequest = requests.find(messages => messages.some(m => m.role === 'user' && JSON.stringify(m).includes('verify-board-task')));
  assert.match(JSON.stringify(jobRequest), /revised-memory/);
  assert.match(JSON.stringify(jobRequest), /proof of completion/);
  const job = (await manager.listSessions(true)).find(s => s.sessionFile === saved.lastRun.sessionFile);
  assert.equal(job?.botId,'pi');
  assert.ok((await manager.getTranscript(job.id)).some(item => item.role === 'assistant' && item.text.includes('fixture-ok')));
});
