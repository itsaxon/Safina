import assert from 'node:assert/strict';
import test from 'node:test';
import type { PiRpc } from '../src/main/pi-rpc';
import { availableModels, parseState, startupState } from '../src/main/session-utils';

function fakeRpc(handler: (command: { type: string; [key: string]: unknown }) => unknown): PiRpc {
  return { send: async (command: { type: string; [key: string]: unknown }) => handler(command) } as unknown as PiRpc;
}

test('get_state responses are reduced to the fields the desktop uses', () => {
  assert.deepEqual(parseState({
    model: { provider: 'openai', id: 'gpt-test', headers: { Authorization: 'secret' } },
    thinkingLevel: 'high',
    sessionName: ' Contract test ',
    sessionFile: '/tmp/session.jsonl',
    sessionId: 'session-1',
    isStreaming: false,
    extra: 'ignored',
  }), {
    model: 'gpt-test', provider: 'openai', thinking: 'high', sessionName: 'Contract test',
    sessionFile: '/tmp/session.jsonl', sessionId: 'session-1', isStreaming: false,
  });
  assert.deepEqual(parseState('not an object'), {});
});

test('get_available_models rejects malformed replies and strips provider-private fields', async () => {
  await assert.rejects(availableModels(fakeRpc(() => ({ models: 'wrong' }))), /invalid get_available_models response/);
  const models = await availableModels(fakeRpc(() => ({ models: [
    { provider: 'openai', id: 'gpt-test', name: 'GPT Test', contextWindow: 128000,
      thinkingLevels: ['low', 'high'], headers: { Authorization: 'secret' }, baseUrl: 'https://internal.example' },
    { provider: 'bad' },
  ] })));
  assert.deepEqual(models, [{
    provider: 'openai', id: 'gpt-test', name: 'GPT Test', contextWindow: 128000, thinkingLevels: ['low', 'high'],
  }]);
  assert.equal(JSON.stringify(models).includes('secret'), false);
});

test('startupState reapplies a requested thinking level only for patched descriptors', async () => {
  const calls: string[] = [];
  const model = { provider: 'openai', id: 'gpt-test', reasoning: true, thinkingLevels: ['low', 'high'],
    safineThinkingPatched: true };
  let thinkingLevel = 'low';
  const rpc = fakeRpc((command) => {
    calls.push(command.type);
    if (command.type === 'get_state') return { model, thinkingLevel, isStreaming: false };
    if (command.type === 'set_thinking_level') {
      thinkingLevel = String(command.level);
      return { ok: true };
    }
    throw new Error(`Unexpected RPC command ${command.type}`);
  });
  const state = await startupState(rpc, 'high');
  assert.equal(state.thinking, 'high');
  assert.deepEqual(calls, ['get_state', 'set_thinking_level', 'get_state']);

  const unpatched = fakeRpc((command) => {
    calls.push('unpatched:' + command.type);
    return { model: { ...model, safineThinkingPatched: false }, thinkingLevel: 'low', isStreaming: false };
  });
  assert.equal((await startupState(unpatched, 'high')).thinking, 'low');
});
