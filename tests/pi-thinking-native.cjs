// Optional integration test for the managed pi installation. No prompts or HTTP.
// npm run build:main && node tests/pi-thinking-native.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');

const main = path.resolve(process.argv[2] || path.join(__dirname, '../dist/main'));
const root = path.join(os.homedir(), '.pi/agent');
const version = fs.readFileSync(path.join(root, 'install/current-version'), 'utf8').trim();
const piAi = path.join(root, 'install/releases', version, 'node_modules/@earendil-works/pi-ai/dist');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'safina-pi-effort-'));
const plan = 'qwen-token-plan-individual-cn';
const env = {
  PI_CODING_AGENT_DIR: dir, PI_CODING_AGENT_SESSION_DIR: path.join(dir, 'sessions'), PI_OFFLINE: '1',
  QWEN_TOKEN_PLAN_INDIVIDUAL_CN_API_KEY: 'synthetic', QWEN_TOKEN_PLAN_TEAM_CN_API_KEY: 'synthetic',
  DEEPSEEK_API_KEY: 'synthetic', OPENAI_API_KEY: 'synthetic', ZAI_API_KEY: 'synthetic',
};
for (const key of ['SystemRoot', 'TEMP', 'TMP', 'PATH', 'HOME', 'USERPROFILE', 'APPDATA',
  'LOCALAPPDATA', 'ComSpec', 'PATHEXT']) {
  if (process.env[key]) env[key] = process.env[key];
}

async function payloadFor(model, reasoning) {
  assert.ok(['openai-completions', 'openai-responses'].includes(model.api));
  const adapter = await import(pathToFileURL(path.join(piAi, 'api', model.api + '.js')).href);
  let payload;
  const stream = adapter.streamSimple(model, {
    messages: [{ role: 'user', content: 'offline fixture', timestamp: Date.now() }],
  }, {
    apiKey: 'synthetic', reasoning,
    fetch: async () => { throw new Error('Network forbidden'); },
    onPayload(p) {
      payload = { enabled: p.enable_thinking ?? p.thinking?.type, effort: p.reasoning_effort ?? p.reasoning?.effort };
      throw new Error('Stop before HTTP');
    },
  });
  await stream.result();
  assert.ok(payload, model.id + ' never reached onPayload');
  return payload;
}

async function verify() {
  // Exercise the packaged path and the external CommonJS extension, without
  // Electron or access to the application's credential store.
  const packaged = path.join(dir, 'app.asar/dist/main');
  process.resourcesPath = dir;
  fs.mkdirSync(packaged, { recursive: true });
  fs.copyFileSync(path.join(main, 'pi-thinking.js'), path.join(dir, 'pi-thinking.cjs'));
  for (const file of ['pi-rpc.js', 'text-credentials.js', 'key-store.js']) {
    fs.copyFileSync(path.join(main, file), path.join(packaged, file));
  }
  fs.cpSync(path.join(main, '../shared'), path.join(packaged, '../shared'), { recursive: true });
  const { PiRpc } = require(path.join(packaged, 'pi-rpc.js'));
  const { modelThinking } = require(path.join(main, 'session-manager.js'));
  const rpc = new PiRpc({ cwd: dir, env, noSession: true,
    binaryPath: path.join(root, 'bin', process.platform === 'win32' ? 'pi.cmd' : 'pi') });
  try {
    await rpc.start();
    const { models } = await rpc.send({ type: 'get_available_models' });
    const find = (provider, id) => {
      const model = models.find(m => m.provider === provider && m.id === id);
      assert.ok(model, 'Missing ' + provider + '/' + id);
      return model;
    };
    assert.deepEqual(modelThinking(find(plan, 'qwen4-max')).thinkingLevels, ['off', 'low', 'high', 'xhigh']);
    assert.deepEqual(modelThinking(find(plan, 'glm-5.3')).thinkingLevels, ['low', 'high', 'max']);
    for (const id of ['deepseek-v4.1-flash', 'deepseek-v4.1-flash-1017']) {
      assert.deepEqual(modelThinking(find(plan, id)).thinkingLevels, ['off', 'low', 'high', 'max']);
    }
    let checked = 0;
    for (const model of models.filter(m => [plan, 'qwen-token-plan-cn', 'openai', 'deepseek', 'zai'].includes(m.provider))) {
      const { thinkingLevels = [], thinkingToggle } = modelThinking(model);
      if (thinkingLevels.length === 0 || model.reasoning === false) continue;
      for (const level of thinkingLevels) {
        const qwen = model.provider.startsWith('qwen-token-plan');
        const openai = model.provider === 'openai';
        const off = level === 'off';
        const enabled = openai ? undefined : qwen ? !off : off ? 'disabled' : 'enabled';
        const effort = off ? (openai ? 'none' : undefined) : thinkingToggle ? undefined : level;
        assert.deepEqual(await payloadFor(model, level), { enabled, effort }, model.provider + '/' + model.id + '/' + level);
        checked++;
      }
    }
    for (const [provider, modelId, level, expected] of [
      [plan, 'deepseek-v4.1-flash-1017', 'off', 'off'],
      [plan, 'deepseek-v4.1-flash-1017', 'high', 'high'],
      [plan, 'deepseek-v4.1-flash', 'off', 'off'],
      [plan, 'qwen4-max', 'xhigh', 'xhigh'],
      [plan, 'glm-5.3', 'off', 'low'],
      ['openai', 'gpt-5.3-codex', 'off', 'low'],
    ]) {
      await rpc.send({ type: 'set_model', provider, modelId });
      await rpc.send({ type: 'set_thinking_level', level });
      const state = await rpc.send({ type: 'get_state' });
      assert.equal(state.thinkingLevel, expected, modelId);
      console.log(modelId, level, '=>', expected, await payloadFor(state.model, state.thinkingLevel));
    }
    console.log('pi', version, 'verified', checked, 'offline request payloads');
  } finally {
    await rpc.close();
  }
}

verify().finally(() => {
  assert.equal(path.dirname(dir), path.resolve(os.tmpdir()));
  assert.ok(path.basename(dir).startsWith('safina-pi-effort-'));
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
});
