import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isLinkedTokenPlanTextProvider,
  LINKED_TOKEN_PLAN_TEXT_PROVIDERS,
  syncTokenPlanKey,
  TOKEN_PLAN_MEDIA_PROVIDER,
  type TokenPlanKeyVault,
} from '../src/main/token-plan-link';

function memoryVault(initial: Record<string, string> = {}) {
  const keys = new Map(Object.entries(initial));
  const updates: Array<[string, string | null]> = [];
  const vault: TokenPlanKeyVault = {
    keys,
    async update(provider, value) {
      const id = String(provider);
      const next = value === null ? null : String(value);
      updates.push([id, next]);
      if (next === null) keys.delete(id);
      else keys.set(id, next);
    },
  };
  return { vault, keys, updates };
}

test('only CN Token Plan text providers share their credential with media', () => {
  assert.deepEqual([...LINKED_TOKEN_PLAN_TEXT_PROVIDERS], ['qwen-token-plan-individual-cn', 'qwen-token-plan-cn']);
  assert.equal(isLinkedTokenPlanTextProvider('qwen-token-plan-individual-cn'), true);
  assert.equal(isLinkedTokenPlanTextProvider('qwen-token-plan-cn'), true);
  assert.equal(TOKEN_PLAN_MEDIA_PROVIDER, 'bailian-token-plan');
  for (const provider of ['qwen-token-plan-individual', 'qwen-token-plan', 'openai']) {
    assert.equal(isLinkedTokenPlanTextProvider(provider), false);
  }
});

test('a saved Token Plan text key is copied once to the image/video provider', async () => {
  const { vault, keys, updates } = memoryVault();
  await syncTokenPlanKey(vault, TOKEN_PLAN_MEDIA_PROVIDER, 'token-plan-key');
  assert.equal(keys.get(TOKEN_PLAN_MEDIA_PROVIDER), 'token-plan-key');
  assert.deepEqual(updates, [[TOKEN_PLAN_MEDIA_PROVIDER, 'token-plan-key']]);

  await syncTokenPlanKey(vault, TOKEN_PLAN_MEDIA_PROVIDER, 'token-plan-key');
  assert.equal(updates.length, 1, 'an unchanged key is not written again');

  await syncTokenPlanKey(vault, TOKEN_PLAN_MEDIA_PROVIDER, 'replacement-key', 'token-plan-key');
  assert.equal(keys.get(TOKEN_PLAN_MEDIA_PROVIDER), 'replacement-key');
  assert.equal(updates.length, 2);
});

test('a changed text key replaces a previously entered media key', async () => {
  const { vault, keys } = memoryVault({ [TOKEN_PLAN_MEDIA_PROVIDER]: 'older-media-key' });
  await syncTokenPlanKey(vault, TOKEN_PLAN_MEDIA_PROVIDER, 'new-text-key', 'old-text-key');
  assert.equal(keys.get(TOKEN_PLAN_MEDIA_PROVIDER), 'new-text-key');
});

test('clearing the text key clears the mirrored copy, not an independently entered key', async () => {
  const linked = memoryVault({ [TOKEN_PLAN_MEDIA_PROVIDER]: 'old-text-key' });
  await syncTokenPlanKey(linked.vault, TOKEN_PLAN_MEDIA_PROVIDER, null, 'old-text-key');
  assert.equal(linked.keys.has(TOKEN_PLAN_MEDIA_PROVIDER), false);
  assert.deepEqual(linked.updates, [[TOKEN_PLAN_MEDIA_PROVIDER, null]]);

  const independent = memoryVault({ [TOKEN_PLAN_MEDIA_PROVIDER]: 'image-only-key' });
  await syncTokenPlanKey(independent.vault, TOKEN_PLAN_MEDIA_PROVIDER, null, 'old-text-key');
  assert.equal(independent.keys.get(TOKEN_PLAN_MEDIA_PROVIDER), 'image-only-key');
  assert.deepEqual(independent.updates, []);

  const untouched = memoryVault({ [TOKEN_PLAN_MEDIA_PROVIDER]: 'image-only-key' });
  await syncTokenPlanKey(untouched.vault, TOKEN_PLAN_MEDIA_PROVIDER, null, undefined);
  assert.equal(untouched.keys.get(TOKEN_PLAN_MEDIA_PROVIDER), 'image-only-key');
  assert.deepEqual(untouched.updates, []);
});
