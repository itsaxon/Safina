import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { KeyStore } from '../src/main/key-store';

async function fixture(t: test.TestContext) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'safine-vault-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const cipher = {
    isAsyncEncryptionAvailable: async () => true,
    getSelectedStorageBackend: () => 'kwallet' as const,
    encryptStringAsync: async (text: string) => Buffer.from(text).reverse(),
    decryptStringAsync: async (data: Buffer) => ({ result: Buffer.from(data).reverse().toString(), shouldReEncrypt: false }),
  };
  const create = () => new KeyStore(root, { demo: 'SAFINE_TEST_VAULT_KEY' }, cipher);
  return { root, cipher, create };
}

test('key store serializes changes and reopens without exposing the value in status', async t => {
  const { root, create } = await fixture(t);
  const store = create();
  await Promise.all([store.update('demo', 'old'), store.update('demo', null), store.update('demo', ' new-token ')]);
  assert.deepEqual(await fs.readdir(root), ['demo.enc']);
  const next = create();
  await next.load();
  assert.equal(next.keys.get('demo'), 'new-token');
  assert.deepEqual(next.state(), { providers: { demo: 'stored' }, encryptedStorage: true });
  await next.update('demo', null);
  assert.deepEqual(await fs.readdir(root), []);
});

test('key store rejects invalid input and fails closed when encryption is unavailable', async t => {
  const { root, cipher, create } = await fixture(t);
  const store = create();
  await assert.rejects(store.update('../other', 'token'));
  for (const value of ['', 'a\nb', 1, 'a'.repeat(4097)]) await assert.rejects(store.update('demo', value));
  await store.update('demo', 'keep');
  cipher.isAsyncEncryptionAvailable = async () => false;
  await assert.rejects(store.update('demo', 'replacement'));
  const locked = create();
  await locked.load();
  assert.equal(locked.state().providers.demo, 'unavailable');
  assert.equal(locked.keys.size, 0);
  assert.deepEqual(await fs.readdir(root), ['demo.enc']);
  cipher.isAsyncEncryptionAvailable = async () => true;
  const unlocked = create();
  await unlocked.load();
  assert.equal(unlocked.keys.get('demo'), 'keep');
});

test('key store registers and unregisters providers discovered at runtime', async t => {
  const { root, cipher } = await fixture(t);
  const previous = process.env.SAFINE_TEST_CUSTOM_KEY;
  process.env.SAFINE_TEST_CUSTOM_KEY = 'from-environment';
  t.after(() => {
    if (previous === undefined) delete process.env.SAFINE_TEST_CUSTOM_KEY;
    else process.env.SAFINE_TEST_CUSTOM_KEY = previous;
  });
  const store = new KeyStore<string>(root, { demo: 'SAFINE_TEST_VAULT_KEY' }, cipher);
  await store.load();
  await store.register('custom-route', 'SAFINE_TEST_CUSTOM_KEY');
  assert.equal(store.state().providers['custom-route'], 'environment');
  await assert.rejects(store.register('custom-route', 'OTHER_VARIABLE'));
  await store.update('custom-route', 'custom-token');
  assert.equal(store.keys.get('custom-route'), 'custom-token');
  assert.equal(store.state().providers['custom-route'], 'stored');
  assert.deepEqual(await fs.readdir(root), ['custom-route.enc']);
  const reopened = new KeyStore<string>(root, {
    demo: 'SAFINE_TEST_VAULT_KEY',
    'custom-route': 'SAFINE_TEST_CUSTOM_KEY',
  }, cipher);
  await reopened.load();
  assert.equal(reopened.keys.get('custom-route'), 'custom-token');
  reopened.unregister('custom-route');
  assert.equal('custom-route' in reopened.state().providers, false);
  await assert.rejects(reopened.update('custom-route', 'again'));
  await reopened.register('custom-route', 'SAFINE_TEST_OTHER_KEY');
  assert.equal(reopened.state().providers['custom-route'], 'stored');
  assert.equal(reopened.keys.get('custom-route'), 'custom-token');
  await reopened.register('fresh-route', 'SAFINE_TEST_OTHER_KEY');
  assert.equal(reopened.state().providers['fresh-route'], 'none');
});
