import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { loadPiBuiltinProviders, resolvePiAiModulePath } from '../src/main/pi-provider-catalog';

test('built-in provider metadata comes from the installed pi package', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'safina-pi-package-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const packageRoot = path.join(root, 'node_modules', '@earendil-works', 'pi-ai');
  const providersDir = path.join(packageRoot, 'dist', 'providers');
  await fs.mkdir(providersDir, { recursive: true });
  await fs.writeFile(path.join(packageRoot, 'package.json'), JSON.stringify({ type: 'module' }));
  await fs.writeFile(path.join(providersDir, 'all.js'), `export function builtinProviders() {
    return [
      { id: 'zeta', name: 'Zeta', auth: { oauth: true }, getModels: () => [{}, {}, {}] },
      { id: 'alpha', name: 'Alpha', getModels: () => [{}] },
    ];
  }`);
  await fs.writeFile(path.join(packageRoot, 'dist', 'env-api-keys.js'), `export function findEnvKeys(id) {
    if (id === 'alpha') return ['ALPHA_ALT_TOKEN', 'ALPHA_API_KEY'];
    return undefined;
  }`);

  const previous = process.env.PI_PACKAGE_DIR;
  process.env.PI_PACKAGE_DIR = root;
  t.after(() => {
    if (previous === undefined) delete process.env.PI_PACKAGE_DIR;
    else process.env.PI_PACKAGE_DIR = previous;
  });

  assert.equal(resolvePiAiModulePath(), path.join(providersDir, 'all.js'));
  assert.deepEqual(await loadPiBuiltinProviders(), [
    { id: 'alpha', name: 'Alpha', envVars: ['ALPHA_API_KEY', 'ALPHA_ALT_TOKEN'], oauth: false, modelCount: 1 },
    { id: 'zeta', name: 'Zeta', envVars: [], oauth: true, modelCount: 3 },
  ]);
});
