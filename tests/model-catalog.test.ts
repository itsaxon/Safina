import test from 'node:test';
import assert from 'node:assert/strict';
import { findModel, firstModelOfFirstProvider, groupModels, modelLabel } from '../src/renderer/model-catalog';

const open = { provider: 'openai', id: 'gpt-a', name: 'GPT A' };
const qwen = { provider: 'qwen-token-plan-individual-cn', id: 'qwen-a', name: 'Qwen A' };
const otherBrand = { provider: qwen.provider, id: 'deepseek/x', name: 'DeepSeek X' };
const mirrored = { ...open, provider: 'openai-compatible-local' };
const catalog = [open, qwen, otherBrand, mirrored, { ...open }];

test('provider groups preserve pi order and nested identifiers, removing repeated full refs only', () => {
  const groups = groupModels(catalog, '', true);
  assert.deepEqual(groups.map((group) => group.provider), [open.provider, qwen.provider, mirrored.provider]);
  assert.deepEqual(groups.map((group) => group.models), [[open], [qwen, otherBrand], [mirrored]]);
  assert.deepEqual(groups.map((group) => group.label), ['OpenAI', '千问', mirrored.provider]);
});

test('search matches raw id, provider and display names, including Chinese labels', () => {
  for (const query of ['千问 DeepSeek', ' Qwen-token-plan   deepseek/x ', 'DeepSeek X']) {
    const [group] = groupModels(catalog, query, true);
    assert.deepEqual(group.models, [otherBrand]);
  }
  assert.deepEqual(groupModels(catalog, 'no-such-provider', true), []);
  assert.equal(groupModels([qwen], '', false)[0].label, 'Qwen');
  assert.equal(modelLabel({ ...open, name: open.id }), 'GPT A');
});

test('exact model refs win over legacy names, ambiguous bare ids never switch provider', () => {
  assert.equal(findModel(catalog, qwen.provider + '/deepseek/x'), otherBrand);
  assert.equal(findModel(catalog, 'openai/gpt-a'), open);
  assert.equal(findModel(catalog, 'gpt-a'), undefined);
  assert.equal(findModel([open, { ...open }], 'gpt-a'), open);
  assert.equal(findModel(catalog, 'GPT A'), undefined);
  assert.equal(findModel(catalog, 'Qwen A'), qwen);
  assert.equal(findModel(catalog, 'deepseek/x'), otherBrand);
  assert.equal(findModel(catalog, ''), undefined);
});

test('the automatic default is the first model of the first provider in catalog order', () => {
  const tokenOld = { provider: 'qwen-token-plan-individual-cn', id: 'deepseek-v4.1-flash-1017', name: 'Old' };
  const tokenNew = { provider: 'qwen-token-plan-individual-cn', id: 'deepseek-v4.1-flash-1214', name: 'New' };
  assert.equal(firstModelOfFirstProvider([open, tokenOld, tokenNew]), open);
  assert.equal(firstModelOfFirstProvider([tokenOld, tokenNew, mirrored]), tokenNew,
    'the first provider keeps its series ordering after provider order is chosen');
  assert.equal(firstModelOfFirstProvider([tokenOld, open]), tokenOld);
  assert.equal(firstModelOfFirstProvider([]), undefined);
});
