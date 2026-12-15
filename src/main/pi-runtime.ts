import fs from 'node:fs';
import path from 'node:path';

const BUNDLED_DIR_NAME = 'pi-runtime';
const DEV_CACHE_DIR = '.pi-cache';
const MAX_MODULE_ANCESTORS = 8;

export type BundledPiSearch = {
  platform?: NodeJS.Platform;
  arch?: string;
  resourcesPath?: string;
  moduleDir?: string;
};

export type BundledPiRuntime = {
  runtimeDir: string;
  binaryPath: string;
};

function isExecutableFile(filePath: string): boolean {
  try {
    if (!fs.statSync(filePath).isFile()) return false;
    if (process.platform !== 'win32') fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function processResourcesPath(): string | undefined {
  return typeof process.resourcesPath === 'string' ? process.resourcesPath : undefined;
}

export function piRuntimeExecutableName(platform: NodeJS.Platform = process.platform): string {
  return platform === 'win32' ? 'pi.exe' : 'pi';
}

/**
 * Candidate directories for the bundled runtime, newest source first:
 * the packaged app resources, then a development checkout's .pi-cache.
 */
export function bundledPiRuntimeDirs(options: BundledPiSearch = {}): string[] {
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  const directories: string[] = [];
  const add = (directory: string): void => {
    const resolved = path.resolve(directory);
    if (!directories.includes(resolved)) directories.push(resolved);
  };

  const resources = options.resourcesPath ?? processResourcesPath();
  if (resources) add(path.join(resources, BUNDLED_DIR_NAME));

  let ancestor = path.resolve(options.moduleDir ?? __dirname);
  for (let depth = 0; depth < MAX_MODULE_ANCESTORS; depth += 1) {
    add(path.join(ancestor, DEV_CACHE_DIR, 'runtime', `${platform}-${arch}`, 'pi'));
    const parent = path.dirname(ancestor);
    if (parent === ancestor) break;
    ancestor = parent;
  }
  return directories;
}

export function findBundledPiRuntime(options: BundledPiSearch = {}): BundledPiRuntime | undefined {
  const executable = piRuntimeExecutableName(options.platform ?? process.platform);
  for (const runtimeDir of bundledPiRuntimeDirs(options)) {
    const binaryPath = path.join(runtimeDir, executable);
    if (isExecutableFile(binaryPath)) return { runtimeDir, binaryPath };
  }
  return undefined;
}

export function findBundledPiCatalog(options: BundledPiSearch = {}): string | undefined {
  for (const runtimeDir of bundledPiRuntimeDirs(options)) {
    const catalog = path.join(runtimeDir, 'provider-catalog.json');
    if (fs.existsSync(catalog) && fs.statSync(catalog).isFile()) return catalog;
  }
  return undefined;
}
