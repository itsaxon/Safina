import assert from 'node:assert/strict';
import test from 'node:test';
import piThinking = require('../src/main/pi-thinking');
import { modelThinking } from '../src/main/session-utils';
import { defaultThinkingFor, findModel, selectedThinking } from '../src/renderer/model-catalog';
import { MESSAGES, thinkingLabel } from '../src/renderer/i18n';

type Pi = Parameters<typeof piThinking>[0];
type OnStart = Parameters<Pi['on']>[1];
type Descriptor = NonNullable<Parameters<OnStart>[1]['model']>;

function activate(models: Descriptor[], model?: Descriptor) {
  piThinking({ on(event, handler) {
    assert.equal(event, 'session_start');
    handler({}, { modelRegistry: { getAvailable: () => models }, model });
  } });
}

function qwen(id: string, enabled?: string[]): Descriptor {
  const all = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
  return {
    id, reasoning: true, provider: 'qwen-token-plan-individual-cn', api: 'openai-completions',
    baseUrl: 'https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1',
    compat: { thinkingFormat: 'qwen', supportsReasoningEffort: !!enabled },
    thinkingLevelMap: enabled && Object.fromEntries(all.map(k => [k, enabled.includes(k) ? k : null])),
  };
}

test('Token Plan effective levels differ by model and the patch is idempotent', () => {
  for (const [ids, enabled, expected] of [
    [['deepseek-v4.1-flash', 'deepseek-v4.1-flash-1017', 'deepseek-v4-flash-0731', 'deepseek-v4-pro-0813'],
      ['low', 'high', 'max'], ['off', 'low', 'high', 'max']],
    [['deepseek-v4-pro', 'glm-5.2'], ['high', 'max'], ['off', 'high', 'max']],
    [['glm-5.3', 'glm-5.4'], ['low', 'high', 'max'], ['low', 'high', 'max']],
    [['qwen3.8-flash', 'qwen3.8-max'], ['low', 'medium', 'xhigh'], ['off', 'low', 'medium', 'xhigh']],
    [['qwen3.6-flash'], undefined, ['off', 'low', 'medium', 'xhigh']],
    [['qwen3.7-max', 'qwen3.7-plus'], undefined, ['off', 'medium']],
    [['kimi-k2.7-code'], undefined, ['medium']],
  ] as [string[], string[] | undefined, string[]][]) {
    const models = ids.map(id => qwen(id, enabled));
    activate(models);
    activate(models);
    for (const m of models) assert.deepEqual(modelThinking(m).thinkingLevels, expected, m.id);
  }
  const native = qwen('qwen4-max', ['low', 'high', 'xhigh']);
  native.thinkingLevelMap!.off = 'none';
  activate([], native);
  assert.deepEqual(modelThinking(native).thinkingLevels, ['off', 'low', 'high', 'xhigh']);
  assert.equal(native.safinaThinkingPatched, undefined);
});

test('same names at other providers and explicit or new mappings are left alone', () => {
  const original = qwen('deepseek-v4.1-flash-1017', ['low', 'high', 'max']);
  const untouched = [
    { ...original, provider: 'proxy' }, { ...original, baseUrl: 'https://localhost' },
    { ...original, thinkingLevels: ['high'] }, { ...original, api: 'openai-responses' },
    { ...original, thinkingLevelMap: { ...original.thinkingLevelMap, medium: 'medium' } },
    { ...original, id: 'deepseek-v4.1-flash-unknown' },
  ];
  const before = structuredClone(untouched);
  activate(untouched, original);
  assert.deepEqual(untouched, before);
  assert.equal(original.thinkingLevelMap?.off, 'none');
  const models = [original, untouched[0]].map(m => ({
    id: m.id, name: m.id, provider: m.provider, ...modelThinking(m),
  }));
  assert.equal(findModel(models, original.id), undefined);
  assert.equal(selectedThinking(findModel(models, 'proxy/' + original.id), 'off'), undefined);
  assert.equal(selectedThinking(findModel(models, original.provider + '/' + original.id), 'off'), 'off');
});

test('explicit capabilities override defaults, unknown and non-reasoning models offer no invented controls', () => {
  assert.deepEqual(modelThinking({ reasoning: true }), {});
  assert.deepEqual(modelThinking({ reasoning: true, thinkingLevelMap: { high: 'high' } }), { thinkingLevels: ['high'] });
  assert.deepEqual(modelThinking({ reasoning: false }), { thinkingLevels: ['off'] });
  assert.deepEqual(modelThinking({ thinkingLevels: ['high', 'high', 'ultra'] }), { thinkingLevels: ['high', 'ultra'] });
  assert.deepEqual(modelThinking({ provider: 'deepseek', compat: { thinkingFormat: 'deepseek' },
    thinkingLevelMap: { minimal: null, low: 'low', medium: null, high: 'high', max: 'max' } }),
  { thinkingLevels: ['off', 'low', 'high', 'max'] });
});

test('OpenAI GPT-5.3-Codex cannot disable reasoning despite a stale pi map', () => {
  const model = { ...qwen('gpt-5.3-codex', ['low', 'medium', 'high', 'xhigh']),
    provider: 'openai', api: 'openai-responses', baseUrl: 'https://api.openai.com/v1' };
  model.thinkingLevelMap!.off = 'none';
  activate([model]);
  assert.deepEqual(modelThinking(model).thinkingLevels, ['low', 'medium', 'high', 'xhigh']);
});

test('binary adapters normalize previously stored levels to an On switch', () => {
  const model = { name: 'Qwen', id: 'qwen3.7-max', provider: 'qwen-token-plan-individual-cn',
    ...modelThinking(qwen('qwen3.7-max')) };
  assert.equal(selectedThinking(model, 'high'), 'medium');
  assert.equal(selectedThinking(model, 'off'), 'off');
  assert.equal(thinkingLabel('medium', MESSAGES.zh, model), '开启');
  assert.equal(thinkingLabel('off', MESSAGES.en, model), 'Off');
});

test('xhigh and max are the same visible effort when only one is offered', () => {
  const maxOnly = { name: 'DeepSeek', id: 'deepseek', provider: 'qwen-token-plan-individual-cn',
    thinkingLevels: ['off', 'low', 'high', 'max'] };
  assert.equal(selectedThinking(maxOnly, 'xhigh'), 'max');
  assert.equal(selectedThinking(maxOnly, 'max'), 'max');
  const xhighOnly = { ...maxOnly, thinkingLevels: ['low', 'medium', 'xhigh'] };
  assert.equal(selectedThinking(xhighOnly, 'max'), 'xhigh');
  assert.equal(selectedThinking(xhighOnly, 'high'), undefined);
});

test('default thinking effort comes from the documented per-model default', () => {
  const levels: Record<string, string[]> = {
    'deepseek-v4.1-flash-1214': ['low', 'high', 'max'],
    'glm-5.4': ['low', 'high', 'max'],
    'glm-5.3': ['low', 'high', 'max'],
    'qwen4-max': ['low', 'high', 'xhigh'],
    'qwen3.8-max': ['low', 'medium', 'xhigh'],
    'qwen3.7-max': ['off', 'medium'],
  };
  const at = (id: string) => ({ name: id, id, provider: 'qwen-token-plan-individual-cn', thinkingLevels: levels[id] });
  assert.equal(defaultThinkingFor(at('deepseek-v4.1-flash-1214')), 'high');
  assert.equal(defaultThinkingFor(at('glm-5.4')), 'max');
  assert.equal(defaultThinkingFor(at('glm-5.3')), 'max');
  assert.equal(defaultThinkingFor(at('qwen4-max')), 'high');
  assert.equal(defaultThinkingFor(at('qwen3.8-max')), 'xhigh');
  assert.equal(defaultThinkingFor(at('qwen3.7-max')), 'medium');
  assert.equal(defaultThinkingFor({ ...at('unknown'), thinkingLevels: ['off', 'low', 'high'] }), 'high');
  assert.equal(defaultThinkingFor({ ...at('unknown'), thinkingLevels: ['low', 'medium', 'xhigh'] }), 'medium');
});

test('pi 1.10 Token Plan snapshot maps are corrected to the official low/high/max levels', () => {
  const stale = (id: string) => ({
    id, reasoning: true, provider: 'qwen-token-plan-individual-cn', api: 'openai-completions',
    baseUrl: 'https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1',
    compat: { thinkingFormat: 'qwen', supportsReasoningEffort: true },
    thinkingLevelMap: { minimal: null, low: 'low', medium: 'medium', high: null, xhigh: 'xhigh', max: null },
  });
  const models = [stale('deepseek-v4.1-flash-1214'), stale('glm-5.4'), stale('glm-5.3')];
  activate(models);
  assert.deepEqual(modelThinking(models[0]).thinkingLevels, ['off', 'low', 'high', 'max']);
  assert.deepEqual(modelThinking(models[1]).thinkingLevels, ['low', 'high', 'max']);
  assert.deepEqual(modelThinking(models[2]).thinkingLevels, ['low', 'high', 'max']);
  // A glm-5.4 snapshot copied from glm-5.2's map (off/high/max) is also corrected.
  const copied = {
    ...stale('glm-5.4'),
    thinkingLevelMap: { off: 'none', minimal: null, low: null, medium: null, high: 'high', xhigh: null, max: 'max' },
  };
  activate([copied]);
  assert.deepEqual(modelThinking(copied).thinkingLevels, ['low', 'high', 'max']);
});
