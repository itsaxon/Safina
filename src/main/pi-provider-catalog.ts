import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  normalizeBuiltinProviders,
  selectProviderKeyEnv,
  type PiBuiltinProviderInfo,
} from './text-provider-config';
import { findBundledPiCatalog, type BundledPiSearch } from './pi-runtime';

const PI_AI_MODULE = ['@earendil-works', 'pi-ai', 'dist', 'providers', 'all.js'];

function isFile(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function candidatesForRoot(root: string): string[] {
  return [
    path.join(root, ...PI_AI_MODULE),
    path.join(root, 'node_modules', ...PI_AI_MODULE),
    path.join(root, '..', 'pi-ai', 'dist', 'providers', 'all.js'),
  ];
}

function managedInstallCandidates(agentDir: string): string[] {
  const out: string[] = [];
  try {
    const version = fs.readFileSync(path.join(agentDir, 'install', 'current-version'), 'utf8').trim();
    if (version && /^[0-9A-Za-z._+-]+$/.test(version)) {
      const nodeModules = path.join(agentDir, 'install', 'releases', version, 'node_modules');
      out.push(path.join(nodeModules, ...PI_AI_MODULE));
    }
  } catch {
    /* managed install metadata may not exist for npm or Homebrew installs */
  }
  const current = path.join(agentDir, 'install', 'current', 'node_modules');
  out.push(path.join(current, ...PI_AI_MODULE));
  return out;
}

function walkPackageCandidates(start: string): string[] {
  const out: string[] = [];
  let directory = path.resolve(start);
  for (let depth = 0; depth < 8; depth += 1) {
    if (path.basename(directory) === '@earendil-works') {
      out.push(path.join(directory, 'pi-ai', 'dist', 'providers', 'all.js'));
    }
    out.push(...candidatesForRoot(directory));
    if (path.basename(directory) === 'bin') {
      out.push(...managedInstallCandidates(path.dirname(directory)));
    }
    const parent = path.dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return out;
}

/** Locate the bundled pi-ai provider module from the installed pi CLI. */
export function resolvePiAiModulePath(binaryPath?: string): string | undefined {
  const candidates: string[] = [];
  const add = (list: string[]) => {
    for (const item of list) if (item && !candidates.includes(item)) candidates.push(item);
  };

  const packageDir = process.env.PI_PACKAGE_DIR?.trim();
  if (packageDir) {
    add(candidatesForRoot(path.resolve(packageDir)));
    add(walkPackageCandidates(path.resolve(packageDir)));
  }

  if (binaryPath) {
    let resolved = path.resolve(binaryPath);
    try {
      resolved = fs.realpathSync(resolved);
    } catch {
      /* keep the supplied path when it cannot be resolved */
    }
    add(walkPackageCandidates(path.dirname(resolved)));
    const launcher = path.join(path.dirname(resolved), 'pi-launcher.js');
    if (isFile(launcher)) add(managedInstallCandidates(path.dirname(path.dirname(resolved))));
  }

  const home = process.env.USERPROFILE || os.homedir();
  add(managedInstallCandidates(path.join(home, '.pi', 'agent')));
  for (const prefix of [
    '/usr/local/lib/node_modules',
    '/opt/homebrew/lib/node_modules',
    path.join(home, '.npm-global', 'lib', 'node_modules'),
    path.join(home, 'AppData', 'Roaming', 'npm', 'node_modules'),
  ]) {
    add(candidatesForRoot(prefix));
  }

  return candidates.find(isFile);
}

async function loadProviderCatalogFromPackage(modulePath: string): Promise<PiBuiltinProviderInfo[]> {
  const imported = await import(pathToFileURL(modulePath).href) as {
    builtinProviders?: () => unknown[];
  };
  if (typeof imported.builtinProviders !== 'function') {
    throw new Error('Installed pi package does not expose its built-in provider catalog');
  }
  const envPath = path.resolve(path.dirname(modulePath), '..', 'env-api-keys.js');
  let findEnvKeys: ((provider: string, env: unknown) => string[] | undefined) | undefined;
  if (isFile(envPath)) {
    const envModule = await import(pathToFileURL(envPath).href) as {
      findEnvKeys?: (provider: string, env: unknown) => string[] | undefined;
    };
    findEnvKeys = envModule.findEnvKeys;
  }
  const providers = imported.builtinProviders().map((raw) => {
    const provider = raw as {
      id?: unknown;
      name?: unknown;
      auth?: { oauth?: unknown };
      getModels?: () => unknown[];
    };
    let envVars: string[] = [];
    if (typeof provider.id === 'string' && findEnvKeys) {
      try {
        const probe = new Proxy({}, {
          get: (_target, key) => (typeof key === 'string' ? 'probe' : undefined),
          has: () => true,
        });
        envVars = findEnvKeys(provider.id, probe) ?? [];
      } catch {
        /* providers without environment-based keys return none */
      }
    }
    let modelCount = 0;
    try {
      modelCount = provider.getModels?.().length ?? 0;
    } catch {
      /* best effort metadata */
    }
    return {
      id: provider.id,
      name: provider.name,
      envVars,
      oauth: Boolean(provider.auth?.oauth),
      modelCount,
    };
  });
  const normalized = normalizeBuiltinProviders(providers);
  if (normalized.length === 0) throw new Error('pi provider catalog is empty');
  return normalized;
}

export function parseBundledProviderCatalog(raw: unknown): PiBuiltinProviderInfo[] {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return [];
  const catalog = raw as { providers?: unknown };
  if (!Array.isArray(catalog.providers)) return [];
  return normalizeBuiltinProviders(catalog.providers);
}

/**
 * Read the provider snapshot generated from the bundled official pi runtime.
 * The snapshot carries ids, display names, credential env vars and model counts
 * without shipping pi-ai's npm dependency tree.
 */
export function loadBundledProviderCatalog(options: BundledPiSearch = {}): PiBuiltinProviderInfo[] {
  const catalogPath = findBundledPiCatalog(options);
  if (!catalogPath) return [];
  const raw: unknown = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  const normalized = parseBundledProviderCatalog(raw);
  if (normalized.length === 0) throw new Error('Bundled pi provider catalog is empty');
  return normalized;
}

/**
 * Ask the installed pi package for its built-in provider list, auth env vars
 * and model counts. When the installed package cannot be read (for example
 * with the standalone bundled runtime), use the snapshot for the pinned
 * runtime instead of maintaining a hard-coded list in Safina.
 */
export async function loadPiBuiltinProviders(binaryPath?: string): Promise<PiBuiltinProviderInfo[]> {
  const modulePath = resolvePiAiModulePath(binaryPath);
  let localError: unknown;
  if (modulePath) {
    try {
      const loaded = await loadProviderCatalogFromPackage(modulePath);
      if (loaded.length > 0) return loaded;
    } catch (error) {
      localError = error;
    }
  }
  try {
    const bundled = loadBundledProviderCatalog();
    if (bundled.length > 0) return bundled;
  } catch (error) {
    if (localError === undefined) localError = error;
  }
  if (localError instanceof Error) throw localError;
  if (localError !== undefined) throw new Error(String(localError));
  throw new Error('Could not locate the installed pi provider catalog');
}

export { selectProviderKeyEnv };
