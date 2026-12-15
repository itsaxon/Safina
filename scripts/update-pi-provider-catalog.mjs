#!/usr/bin/env node
// Regenerate resources/pi-runtime/provider-catalog.json from the pinned official pi runtime.
import { execFileSync } from 'node:child_process';
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(path.join(projectRoot, 'build', 'pi-runtime.json'), 'utf8'));
const prepareScript = path.join(projectRoot, 'scripts', 'prepare-pi-runtime.mjs');
const runtimeDir = path.join(
  projectRoot, '.pi-cache', 'runtime', `${process.platform}-${process.arch}`, 'pi',
);
const binary = path.join(runtimeDir, process.platform === 'win32' ? 'pi.exe' : 'pi');
const target = path.join(projectRoot, 'resources', 'pi-runtime', 'provider-catalog.json');

const extensionSource = `import { writeFileSync } from "node:fs";
import { builtinProviders } from "@earendil-works/pi-ai/providers/all";
import { findEnvKeys } from "@earendil-works/pi-ai/compat";

function collect() {
  const providers = builtinProviders().map((provider: any) => {
    let envVars: string[] = [];
    try {
      const probe = new Proxy({}, {
        get: (_target, key) => (typeof key === "string" ? "probe" : undefined),
        has: () => true,
      });
      envVars = findEnvKeys(provider.id, probe) ?? [];
    } catch {}
    let modelCount = 0;
    try { modelCount = provider.getModels().length; } catch {}
    return {
      id: provider.id,
      name: provider.name,
      envVars,
      oauth: Boolean(provider.auth?.oauth),
      modelCount,
    };
  });
  const out = process.env.SAFINA_PROVIDER_CATALOG_PATH;
  if (out) writeFileSync(out, JSON.stringify(providers));
}

export default function () {
  collect();
}
`;

function commandError(error) {
  if (!error || typeof error !== 'object') return String(error);
  const stderr = error.stderr ? String(error.stderr).trim() : '';
  return stderr || (error instanceof Error ? error.message : String(error));
}

if (!existsSync(binary)) {
  execFileSync(process.execPath, [
    prepareScript, '--platform', process.platform, '--arch', process.arch,
  ], { stdio: 'inherit' });
}
if (!existsSync(binary)) {
  throw new Error(`The bundled pi runtime is not prepared at ${binary}`);
}

const temporary = mkdtempSync(path.join(os.tmpdir(), 'safina-pi-catalog-'));
const agentDir = path.join(temporary, 'agent');
const extensionFile = path.join(temporary, 'provider-catalog-extension.ts');
const generatedFile = path.join(temporary, 'providers.json');
let providers;
try {
  mkdirSync(agentDir, { recursive: true });
  writeFileSync(extensionFile, extensionSource);
  try {
    execFileSync(binary, [
      '--list-models', '--no-session', '--no-extensions', '--offline',
      '--extension', extensionFile,
    ], {
      cwd: temporary,
      env: {
        ...process.env,
        PI_CODING_AGENT_DIR: agentDir,
        PI_OFFLINE: '1',
        SAFINA_PROVIDER_CATALOG_PATH: generatedFile,
      },
      encoding: 'utf8',
      stdio: 'pipe',
      timeout: 60_000,
    });
  } catch (error) {
    throw new Error(`Could not generate the pi provider catalog: ${commandError(error)}`);
  }
  if (!existsSync(generatedFile)) {
    throw new Error('The pi runtime did not write a provider catalog');
  }
  providers = JSON.parse(readFileSync(generatedFile, 'utf8'));
} finally {
  rmSync(temporary, { recursive: true, force: true });
}

if (!Array.isArray(providers) || providers.length === 0) {
  throw new Error('The generated pi provider catalog is empty');
}

const catalog = {
  piVersion: manifest.version,
  providers: providers.sort((left, right) => String(left.name).localeCompare(String(right.name))),
};
mkdirSync(path.dirname(target), { recursive: true });
writeFileSync(target, `${JSON.stringify(catalog, null, 2)}\n`);
copyFileSync(target, path.join(runtimeDir, 'provider-catalog.json'));
console.log(`Wrote ${path.relative(projectRoot, target)} with ${providers.length} providers for pi ${manifest.version}`);
