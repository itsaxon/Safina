import assert from 'node:assert/strict';
import test from 'node:test';
import type { PiModelInfo } from '../src/shared/types';
import { groupModels } from '../src/renderer/model-catalog';
import { latestModelPerSeries, modelSeries, sortModelsBySeries } from '../src/renderer/model-order';

const provider = 'qwen-token-plan-individual-cn';
const raw = [
  'deepseek-v4-flash-0731', 'deepseek-v4-pro', 'deepseek-v4-pro-0813', 'deepseek-v4.1-flash',
  'deepseek-v4.1-flash-1214', 'deepseek-v4.1-flash-1017', 'glm-5.2', 'glm-5.3', 'glm-5.4',
  'qwen3.6-flash', 'qwen3.7-max', 'qwen3.7-plus', 'qwen3.8-flash', 'qwen3.8-max', 'qwen4-max',
];
const models: PiModelInfo[] = raw.map((id) => ({ provider, id, name: id }));
const expected = [
  'deepseek-v4.1-flash-1214', 'deepseek-v4.1-flash-1017', 'deepseek-v4.1-flash',
  'deepseek-v4-pro', 'deepseek-v4-pro-0813', 'deepseek-v4-flash-0731',
  'glm-5.4', 'glm-5.3', 'glm-5.2',
  'qwen4-max', 'qwen3.8-max', 'qwen3.8-flash', 'qwen3.7-max', 'qwen3.7-plus', 'qwen3.6-flash',
];

test('Token Plan models group by series and sort newest to oldest from the sourced order', () => {
  assert.deepEqual(sortModelsBySeries(models).map((model) => model.id), expected);
  const group = groupModels(models, '', true)[0];
  assert.deepEqual(group.models.map((model) => model.id), expected,
    'the home model picker uses the same ordering');
  assert.deepEqual(latestModelPerSeries(models).map((model) => model.id),
    ['deepseek-v4.1-flash-1214', 'glm-5.4', 'qwen4-max']);
  assert.equal(modelSeries(models[0]), 'deepseek');
  assert.equal(modelSeries(models.at(-1)!), 'qwen');
});

test('providers without a researched order keep their supplied model order', () => {
  const generic: PiModelInfo[] = [
    { provider: 'local', id: 'alpha-b', name: 'alpha-b' }, { provider: 'local', id: 'beta-a', name: 'beta-a' },
  ];
  assert.deepEqual(sortModelsBySeries(generic), generic);
  assert.equal(latestModelPerSeries(generic).length, 2);
});
