import test from 'node:test';
import assert from 'node:assert/strict';
import { modelBrand } from '../src/renderer/model-brand';

test('a gateway does not mask the actual model family', () => {
  const qwen = 'qwen-token-plan-individual-cn';
  assert.equal(modelBrand(qwen, 'deepseek-v4.1-flash-1017'), 'deepseek');
  assert.equal(modelBrand(qwen, 'glm-5.3'), 'glm');
  assert.equal(modelBrand(qwen, 'internal', 'Kimi K2'), 'kimi');
  assert.equal(modelBrand(qwen, 'qwen3.7-max'), 'qwen');
  assert.equal(modelBrand('openrouter', 'gateway/deepseek/r1'), 'deepseek');
  assert.equal(modelBrand('openai', 'vendor/claude-sonnet'), 'claude');
  assert.equal(modelBrand('openai-compatible', 'local/unknown'), undefined);
});

test('model references work before the catalog has loaded', () => {
  for (const [id, brand] of Object.entries({
    'openai/gpt-6.2-sol': 'openai', 'o3-mini': 'openai', 'google/gemini-pro': 'gemini',
    'anthropic/claude-opus': 'claude', 'moonshotai/kimi': 'kimi', 'zai/chatglm': 'glm',
    'x-ai/grok': 'grok', 'meta-llama/Llama-4': 'meta', 'mistralai/codestral': 'mistral',
    'vendor/MiniMax-M2': 'minimax', 'QwQ-32B': 'qwen', 'DeepSeek_R1': 'deepseek',
  })) assert.equal(modelBrand(undefined, id), brand, id);
});

test('known providers support aliases while unrecognized models keep the generic mark', () => {
  assert.equal(modelBrand('openai-codex', 'alpha'), 'openai');
  assert.equal(modelBrand('anthropic', 'beta'), 'claude');
  assert.equal(modelBrand('ollama', 'demo3'), undefined);
  assert.equal(modelBrand('unknown', 'mygpt'), undefined);
  assert.equal(modelBrand('toString', 'constructor'), undefined);
  assert.equal(modelBrand(), undefined);
});
