import assert from 'node:assert/strict';
import test from 'node:test';
import {
  customProviderConfig,
  customProviderEnvName,
  customProviderExtensionSource,
  normalizeBuiltinProviders,
  normalizeStoredCustomProvider,
  selectProviderKeyEnv,
  validateCustomProviderInput,
  type CustomProviderRecord,
} from '../src/main/text-provider-config';

test('provider key env selection prefers the primary API key variable', () => {
  assert.equal(selectProviderKeyEnv(['ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'ANTHROPIC_OAUTH_TOKEN']), 'ANTHROPIC_API_KEY');
  assert.equal(selectProviderKeyEnv(['DEMO_OAUTH_TOKEN', 'DEMO_AUTH_TOKEN']), 'DEMO_AUTH_TOKEN');
  assert.equal(selectProviderKeyEnv(['DEMO_AUTH_TOKEN', 'DEMO_SECOND_TOKEN']), 'DEMO_AUTH_TOKEN');
  assert.equal(selectProviderKeyEnv([]), undefined);
});

test('builtin provider normalization orders env vars, drops invalid entries and sorts by name', () => {
  const list = normalizeBuiltinProviders([
    { id: 'zeta', name: 'Zeta', envVars: ['ZETA_TOKEN', 'ZETA_API_KEY', 'bad env'], oauth: true, modelCount: 4.9 },
    { id: 'alpha', name: 'Alpha', envVars: ['ALPHA_API_KEY'], modelCount: -1 },
    { id: 'alpha', name: 'Duplicate', envVars: [], modelCount: 1 },
    { id: 'Invalid ID', name: 'Bad', envVars: [], modelCount: 1 },
    { id: 'no-env', envVars: ['lowercase'], modelCount: 'x' },
  ]);
  assert.deepEqual(list.map(item => item.id), ['alpha', 'no-env', 'zeta']);
  assert.deepEqual(list.find(item => item.id === 'zeta')?.envVars, ['ZETA_API_KEY', 'ZETA_TOKEN']);
  assert.equal(list.find(item => item.id === 'zeta')?.modelCount, 4);
  assert.equal(list.find(item => item.id === 'zeta')?.oauth, true);
  assert.equal(list.find(item => item.id === 'alpha')?.modelCount, 0);
  assert.equal(list.find(item => item.id === 'no-env')?.name, 'no-env');
  assert.deepEqual(list.find(item => item.id === 'no-env')?.envVars, []);
});

test('custom provider env names are sanitized and avoid collisions', () => {
  const used = new Set<string>();
  assert.equal(customProviderEnvName('local-gateway', used), 'SAFINA_CUSTOM_LOCAL_GATEWAY_API_KEY');
  used.add('SAFINA_CUSTOM_LOCAL_GATEWAY_API_KEY');
  assert.equal(customProviderEnvName('local.gateway', used), 'SAFINA_CUSTOM_LOCAL_GATEWAY_2_API_KEY');
  assert.equal(customProviderEnvName('a-very-long-provider-id-that-keeps-going-and-going', new Set()),
    'SAFINA_CUSTOM_A_VERY_LONG_PROVIDER_ID_THAT_KEEPS_GOING_AND_GOING_API_KEY');
});

test('custom provider validation rejects unsafe input and fills model defaults', () => {
  const builtinIds = new Set(['openai']);
  const usedEnvNames = new Set(['OPENAI_API_KEY']);
  const base = {
    id: 'local-gateway',
    name: '本地网关',
    baseUrl: 'http://127.0.0.1:8000/v1',
    api: 'openai-completions',
    models: [{ id: 'local-chat' }],
  };
  const record = validateCustomProviderInput(base, { builtinIds, usedEnvNames });
  assert.deepEqual(record, {
    id: 'local-gateway',
    name: '本地网关',
    baseUrl: 'http://127.0.0.1:8000/v1',
    api: 'openai-completions',
    keyEnv: 'SAFINA_CUSTOM_LOCAL_GATEWAY_API_KEY',
    models: [{
      id: 'local-chat',
      name: 'local-chat',
      reasoning: false,
      input: ['text'],
      contextWindow: 128_000,
      maxTokens: 16_384,
      enabled: true,
    }],
  });
  const rejects: Array<Record<string, unknown>> = [
    { ...base, id: 'openai' },
    { ...base, id: 'Bad ID' },
    { ...base, name: '  ' },
    { ...base, baseUrl: 'file:///etc/passwd' },
    { ...base, baseUrl: 'not a url' },
    { ...base, api: 'grpc' },
    { ...base, models: [] },
    { ...base, models: [{ id: 'a' }, { id: 'a' }] },
    { ...base, models: [{ id: 'a', contextWindow: 0 }] },
    { ...base, models: [{ id: 'a', maxTokens: -5 }] },
  ];
  for (const input of rejects) {
    assert.throws(() => validateCustomProviderInput(input, { builtinIds, usedEnvNames }));
  }
});

test('stored custom providers keep their environment name unless it collides', () => {
  const builtinIds = new Set(['openai']);
  const raw = {
    id: 'local-gateway',
    name: 'Local',
    baseUrl: 'https://example.test/v1',
    api: 'anthropic-messages',
    keyEnv: 'SAFINA_CUSTOM_KEEP_API_KEY',
    models: [{ id: 'model-a', reasoning: true, input: ['text', 'image'], contextWindow: 64000, maxTokens: 4096 }],
  };
  const kept = normalizeStoredCustomProvider(raw, {
    builtinIds,
    usedIds: new Set(),
    usedEnvNames: new Set(['OPENAI_API_KEY']),
  });
  assert.equal(kept?.keyEnv, 'SAFINA_CUSTOM_KEEP_API_KEY');
  assert.equal(normalizeStoredCustomProvider(raw, {
    builtinIds,
    usedIds: new Set(),
    usedEnvNames: new Set(['SAFINA_CUSTOM_KEEP_API_KEY']),
  }), undefined);
  assert.equal(normalizeStoredCustomProvider({ ...raw, id: 'openai' }, {
    builtinIds,
    usedIds: new Set(),
    usedEnvNames: new Set(),
  }), undefined);
  assert.equal(normalizeStoredCustomProvider({ ...raw, id: 'local-gateway' }, {
    builtinIds,
    usedIds: new Set(['local-gateway']),
    usedEnvNames: new Set(),
  }), undefined);
  assert.equal(normalizeStoredCustomProvider({ ...raw, keyEnv: 'bad env' }, {
    builtinIds,
    usedIds: new Set(),
    usedEnvNames: new Set(),
  }), undefined);
});

test('generated pi extension registers local custom providers without secrets', () => {
  const record: CustomProviderRecord = {
    id: 'local-gateway',
    name: '本地网关',
    baseUrl: 'http://127.0.0.1:8000/v1',
    api: 'openai-responses',
    keyEnv: 'SAFINA_CUSTOM_LOCAL_GATEWAY_API_KEY',
    models: [
      { id: 'local-chat', name: 'Local Chat', reasoning: true, input: ['text', 'image'], contextWindow: 64000, maxTokens: 4096, enabled: true },
      { id: 'plain', name: '', reasoning: false, input: [], contextWindow: 128000, maxTokens: 16384, enabled: true },
    ],
  };
  const source = customProviderExtensionSource([record]);
  assert.equal(source.includes('local-chat'), true);
  assert.equal(source.includes('SAFINA_CUSTOM_LOCAL_GATEWAY_API_KEY'), true);
  assert.equal(source.includes("apiKey: '$' + p.keyEnv"), true);
  const module = { exports: undefined as ((pi: unknown) => void) | undefined };
  new Function('module', 'exports', source)(module, {});
  const registered: Array<{ id: string; config: Record<string, unknown> }> = [];
  module.exports?.({
    registerProvider(id: string, config: Record<string, unknown>) {
      registered.push({ id, config });
    },
  });
  assert.equal(registered.length, 1);
  assert.equal(registered[0].id, 'local-gateway');
  assert.equal(registered[0].config.name, '本地网关');
  assert.equal(registered[0].config.baseUrl, 'http://127.0.0.1:8000/v1');
  assert.equal(registered[0].config.apiKey, '$SAFINA_CUSTOM_LOCAL_GATEWAY_API_KEY');
  assert.equal(registered[0].config.api, 'openai-responses');
  const models = registered[0].config.models as Array<Record<string, unknown>>;
  assert.equal(models.length, 2);
  assert.deepEqual(models[0], {
    type: 'chat',
    id: 'local-chat',
    name: 'Local Chat',
    api: 'openai-responses',
    baseUrl: 'http://127.0.0.1:8000/v1',
    reasoning: true,
    input: ['text', 'image'],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 64000,
    maxTokens: 4096,
  });
  assert.equal(models[1].name, 'plain');
  assert.deepEqual(models[1].input, ['text']);
  assert.deepEqual(customProviderConfig(record).models[0], {
    id: 'local-chat',
    name: 'Local Chat',
    reasoning: true,
    input: ['text', 'image'],
    contextWindow: 64000,
    maxTokens: 4096,
    enabled: true,
  });
});

test('custom provider models keep their enabled state and disabled models are not registered', () => {
  const record = validateCustomProviderInput({
    id: 'local-gateway', name: 'Local', baseUrl: 'https://example.test/v1', api: 'openai-completions',
    models: [{ id: 'on' }, { id: 'off', enabled: false }],
  }, { builtinIds: new Set(), usedEnvNames: new Set() });
  assert.equal(record.models[0].enabled, true);
  assert.equal(record.models[1].enabled, false);
  const source = customProviderExtensionSource([record]);
  assert.equal(source.includes('"id":"on"'), true);
  assert.equal(source.includes('"id":"off"'), false);
  assert.throws(() => validateCustomProviderInput({
    id: 'local-gateway', name: 'Local', baseUrl: 'https://example.test/v1', api: 'openai-completions',
    models: [{ id: 'off', enabled: false }],
  }, { builtinIds: new Set(), usedEnvNames: new Set() }), /enabled model/);
});
