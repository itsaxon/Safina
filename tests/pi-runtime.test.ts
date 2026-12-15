import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  findBundledPiCatalog, findBundledPiRuntime, piRuntimeExecutableName,
} from '../src/main/pi-runtime';
import { loadBundledProviderCatalog, parseBundledProviderCatalog } from '../src/main/pi-provider-catalog';
import { resolvePiRuntime } from '../src/main/pi-rpc';

function makeExecutable(filePath: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, process.platform === 'win32' ? '' : '#!/bin/sh\nexit 0\n');
  if (process.platform !== 'win32') fs.chmodSync(filePath, 0o755);
}

test('bundled pi lookup prefers packaged resources and finds the development cache', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'safina-pi-runtime-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const platform = process.platform;
  const arch = process.arch;
  const executable = piRuntimeExecutableName(platform);
  const resources = path.join(root, 'resources');
  const packaged = path.join(resources, 'pi-runtime');
  const moduleDir = path.join(root, 'app', 'dist', 'main');
  const development = path.join(root, 'app', '.pi-cache', 'runtime', `${platform}-${arch}`, 'pi');

  makeExecutable(path.join(packaged, executable));
  assert.equal(
    findBundledPiRuntime({ platform, arch, resourcesPath: resources, moduleDir })?.binaryPath,
    path.join(packaged, executable),
  );

  fs.rmSync(packaged, { recursive: true, force: true });
  makeExecutable(path.join(development, executable));
  assert.equal(
    findBundledPiRuntime({ platform, arch, resourcesPath: resources, moduleDir })?.binaryPath,
    path.join(development, executable),
  );
});

test('pi runtime resolution prefers PI_BIN, then a local pi, then the bundled runtime', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'safina-pi-resolve-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const previous = process.env.PI_BIN;
  t.after(() => {
    if (previous === undefined) delete process.env.PI_BIN;
    else process.env.PI_BIN = previous;
  });
  delete process.env.PI_BIN;

  const resources = path.join(root, 'resources');
  const bundled = path.join(resources, 'pi-runtime', piRuntimeExecutableName(process.platform));
  const moduleDir = path.join(root, 'app');
  makeExecutable(bundled);

  assert.deepEqual(
    resolvePiRuntime({ findLocal: () => '/local/bin/pi', resourcesPath: resources, moduleDir }),
    { binaryPath: '/local/bin/pi', source: 'local' },
  );
  assert.deepEqual(
    resolvePiRuntime({ findLocal: () => undefined, resourcesPath: resources, moduleDir }),
    { binaryPath: bundled, source: 'bundled' },
  );

  const explicit = path.join(root, 'custom-pi');
  makeExecutable(explicit);
  process.env.PI_BIN = explicit;
  assert.deepEqual(
    resolvePiRuntime({ findLocal: () => '/local/bin/pi', resourcesPath: resources, moduleDir }),
    { binaryPath: explicit, source: 'pi-bin' },
  );
  delete process.env.PI_BIN;

  assert.throws(
    () => resolvePiRuntime({
      findLocal: () => undefined,
      resourcesPath: path.join(root, 'missing-resources'),
      moduleDir,
    }),
    /Could not find a pi runtime/,
  );
});

test('bundled provider catalog metadata is normalized from the generated snapshot', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'safina-pi-catalog-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const resources = path.join(root, 'resources');
  const runtimeDir = path.join(resources, 'pi-runtime');
  fs.mkdirSync(runtimeDir, { recursive: true });
  const catalogFile = path.join(runtimeDir, 'provider-catalog.json');
  fs.writeFileSync(catalogFile, JSON.stringify({
    piVersion: '1.2.3',
    providers: [
      { id: 'zeta', name: 'Zeta', envVars: [], oauth: true, modelCount: 3 },
      { id: 'alpha', name: 'Alpha', envVars: ['ALPHA_ALT_TOKEN', 'ALPHA_API_KEY'], modelCount: 1 },
    ],
  }));
  const options = { resourcesPath: resources, moduleDir: path.join(root, 'app') };
  assert.equal(findBundledPiCatalog(options), catalogFile);
  assert.deepEqual(loadBundledProviderCatalog(options), [
    { id: 'alpha', name: 'Alpha', envVars: ['ALPHA_API_KEY', 'ALPHA_ALT_TOKEN'], oauth: false, modelCount: 1 },
    { id: 'zeta', name: 'Zeta', envVars: [], oauth: true, modelCount: 3 },
  ]);
  assert.deepEqual(parseBundledProviderCatalog(null), []);
  assert.deepEqual(parseBundledProviderCatalog({ providers: 'not-an-array' }), []);
});

test('the checked-in provider catalog matches the pinned pi runtime', () => {
  const manifest = JSON.parse(fs.readFileSync('build/pi-runtime.json', 'utf8')) as {
    version: string;
    assets: Record<string, { file: string; sha256: string }>;
  };
  const catalog = JSON.parse(fs.readFileSync('resources/pi-runtime/provider-catalog.json', 'utf8')) as {
    piVersion: string;
  };
  assert.equal(catalog.piVersion, manifest.version);
  const providers = parseBundledProviderCatalog(catalog);
  assert.ok(providers.length > 30, `expected the full provider catalog, got ${providers.length}`);
  assert.ok(providers.some(provider => provider.id === 'openai' && provider.envVars.includes('OPENAI_API_KEY')));
  assert.ok(providers.some(provider => provider.id === 'anthropic' && provider.oauth));
  for (const [key, asset] of Object.entries(manifest.assets)) {
    assert.match(key, /^(darwin|linux|win32)-(arm64|x64)$/);
    assert.match(asset.file, /^pi-(darwin|linux|windows)-(arm64|x64)\.(tar\.gz|zip)$/);
    assert.match(asset.sha256, /^[0-9a-f]{64}$/);
  }
});
