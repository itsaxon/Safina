#!/usr/bin/env node
// Download, verify and stage the official pi standalone runtime used by Safina.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  chmodSync, copyFileSync, createReadStream, createWriteStream, existsSync, mkdirSync,
  readFileSync, renameSync, rmSync,
} from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cacheRoot = path.join(projectRoot, '.pi-cache');
const resourceDir = path.join(projectRoot, 'resources', 'pi-runtime');
const manifest = JSON.parse(readFileSync(path.join(projectRoot, 'build', 'pi-runtime.json'), 'utf8'));
const noticeFiles = ['PI-LICENSE.txt', 'BUN-LICENSE.md', 'NOTICE.md'];
const defaultBaseUrl = `https://github.com/earendil-works/pi/releases/download/${manifest.release}`;

function parseArgs(argv) {
  const options = {
    platform: process.platform,
    arches: [],
    force: false,
    optional: false,
    quiet: false,
    requireCatalog: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--platform') {
      const value = argv[++index];
      if (!value) throw new Error('--platform needs a value');
      options.platform = value;
    } else if (arg === '--arch') {
      const value = argv[++index];
      if (!value) throw new Error('--arch needs a value');
      options.arches.push(...value.split(',').filter(Boolean));
    } else if (arg === '--force') {
      options.force = true;
    } else if (arg === '--optional') {
      options.optional = true;
    } else if (arg === '--quiet') {
      options.quiet = true;
    } else if (arg === '--require-catalog') {
      options.requireCatalog = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (options.arches.length === 0) options.arches.push(process.arch);
  options.arches = [...new Set(options.arches)];
  return options;
}

function log(options, message) {
  if (!options.quiet) console.log(message);
}

function executableName(platform) {
  return platform === 'win32' ? 'pi.exe' : 'pi';
}

function assetFor(platform, arch) {
  return manifest.assets[`${platform}-${arch}`];
}

function runtimeRoot(platform, arch) {
  return path.join(cacheRoot, 'runtime', `${platform}-${arch}`);
}

function runtimeDir(platform, arch) {
  return path.join(runtimeRoot(platform, arch), 'pi');
}

function archivePath(asset) {
  return path.join(cacheRoot, 'downloads', manifest.version, asset.file);
}

function hashFile(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const input = createReadStream(filePath);
    input.once('error', reject);
    input.on('data', (chunk) => hash.update(chunk));
    input.once('end', () => resolve(hash.digest('hex')));
  });
}

async function downloadAsset(asset, options) {
  const target = archivePath(asset);
  if (existsSync(target)) {
    if (await hashFile(target) === asset.sha256) return target;
    rmSync(target, { force: true });
  }
  mkdirSync(path.dirname(target), { recursive: true });
  const baseUrl = (process.env.SAFINA_PI_RUNTIME_BASE_URL?.trim() || defaultBaseUrl).replace(/\/$/, '');
  const url = `${baseUrl}/${encodeURIComponent(asset.file)}`;
  const attempts = 3;
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const partial = `${target}.part-${process.pid}-${attempt}`;
    try {
      log(options, `Downloading pi ${manifest.version} (${asset.file})${attempt > 1 ? ` — attempt ${attempt}/${attempts}` : ''}`);
      const response = await fetch(url, { signal: AbortSignal.timeout(5 * 60_000) });
      if (!response.ok || !response.body) {
        throw new Error(`HTTP ${response.status}`);
      }
      await pipeline(Readable.fromWeb(response.body), createWriteStream(partial));
      const actual = await hashFile(partial);
      if (actual !== asset.sha256) {
        throw new Error(`checksum mismatch: expected ${asset.sha256}, got ${actual}`);
      }
      renameSync(partial, target);
      return target;
    } catch (error) {
      rmSync(partial, { force: true });
      lastError = error;
      if (attempt === attempts) break;
      const message = error instanceof Error ? error.message : String(error);
      log(options, `Download failed (${message}); retrying`);
      await new Promise((resolve) => setTimeout(resolve, 1_000 * attempt));
    }
  }
  throw new Error(`Could not download ${url}: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
}

function toolError(error) {
  if (!error || typeof error !== 'object') return String(error);
  const stderr = error.stderr ? String(error.stderr).trim() : '';
  const stdout = error.stdout ? String(error.stdout).trim() : '';
  return stderr || stdout || (error instanceof Error ? error.message : String(error));
}

function extractArchive(archive, destination) {
  mkdirSync(destination, { recursive: true });
  try {
    if (archive.endsWith('.tar.gz')) {
      execFileSync('tar', ['-xzf', archive, '-C', destination], { stdio: 'pipe' });
      return;
    }
    if (!archive.endsWith('.zip')) throw new Error(`Unsupported archive type: ${path.basename(archive)}`);
    if (process.platform === 'win32') {
      const escape = (value) => value.replace(/'/g, "''");
      execFileSync('powershell.exe', [
        '-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
        `Expand-Archive -LiteralPath '${escape(archive)}' -DestinationPath '${escape(destination)}' -Force`,
      ], { stdio: 'pipe' });
    } else {
      execFileSync('unzip', ['-q', '-o', archive, '-d', destination], { stdio: 'pipe' });
    }
  } catch (error) {
    if (error instanceof Error && /Unsupported archive type/.test(error.message)) throw error;
    throw new Error(`Could not extract ${path.basename(archive)}: ${toolError(error)}`);
  }
}

function packageVersion(directory) {
  try {
    const pkg = JSON.parse(readFileSync(path.join(directory, 'package.json'), 'utf8'));
    return typeof pkg.version === 'string' ? pkg.version : undefined;
  } catch {
    return undefined;
  }
}

function validRuntime(directory, platform) {
  return packageVersion(directory) === manifest.version
    && existsSync(path.join(directory, executableName(platform)));
}

function copyRuntimeResources(directory, options) {
  for (const name of noticeFiles) {
    const source = path.join(resourceDir, name);
    if (!existsSync(source)) throw new Error(`Missing runtime resource: ${path.relative(projectRoot, source)}`);
    const destination = path.join(directory, name);
    copyFileSync(source, destination);
    chmodSync(destination, 0o644);
  }

  const catalogSource = path.join(resourceDir, 'provider-catalog.json');
  if (!existsSync(catalogSource)) {
    if (options.requireCatalog) {
      throw new Error('provider-catalog.json is missing. Run npm run pi:catalog, then retry.');
    }
    log(options, 'provider-catalog.json is missing; the bundled pi runtime will use the fallback provider list');
    return;
  }

  let catalog;
  try {
    catalog = JSON.parse(readFileSync(catalogSource, 'utf8'));
  } catch (error) {
    throw new Error(`Could not parse provider-catalog.json: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!Array.isArray(catalog.providers) || catalog.providers.length === 0) {
    throw new Error('provider-catalog.json does not contain any providers');
  }
  if (catalog.piVersion !== manifest.version) {
    const message = `provider-catalog.json is for pi ${catalog.piVersion ?? 'unknown'}, not ${manifest.version}; run npm run pi:catalog`;
    if (options.requireCatalog) throw new Error(message);
    log(options, message);
  }
  const catalogDestination = path.join(directory, 'provider-catalog.json');
  copyFileSync(catalogSource, catalogDestination);
  chmodSync(catalogDestination, 0o644);
}

async function stageTarget(platform, arch, options) {
  const asset = assetFor(platform, arch);
  if (!asset) {
    if (options.optional) {
      log(options, `No bundled pi runtime for ${platform}-${arch}; using a local pi if present`);
      return false;
    }
    throw new Error(`Unsupported pi runtime target: ${platform}-${arch}`);
  }

  const targetRoot = runtimeRoot(platform, arch);
  const targetDir = runtimeDir(platform, arch);
  if (options.force || !validRuntime(targetDir, platform)) {
    const archive = await downloadAsset(asset, options);
    const extraction = path.join(cacheRoot, 'runtime', `.extract-${platform}-${arch}-${process.pid}-${Date.now()}`);
    const staged = path.join(cacheRoot, 'runtime', `.stage-${platform}-${arch}-${process.pid}-${Date.now()}`);
    rmSync(extraction, { recursive: true, force: true });
    rmSync(staged, { recursive: true, force: true });
    mkdirSync(extraction, { recursive: true });
    try {
      extractArchive(archive, extraction);
      // macOS and Linux archives wrap the app in a pi/ directory; the Windows
      // zip stores its files at the archive root. Normalize both to runtime/pi/.
      const extracted = [path.join(extraction, 'pi'), extraction]
        .find((directory) => validRuntime(directory, platform));
      if (!extracted) {
        throw new Error(`The ${asset.file} archive did not contain pi ${manifest.version} for ${platform}-${arch}`);
      }
      mkdirSync(staged, { recursive: true });
      renameSync(extracted, path.join(staged, 'pi'));
      if (platform !== 'win32' && process.platform !== 'win32') {
        chmodSync(path.join(staged, 'pi', executableName(platform)), 0o755);
      }
      rmSync(targetRoot, { recursive: true, force: true });
      renameSync(staged, targetRoot);
    } finally {
      rmSync(extraction, { recursive: true, force: true });
      rmSync(staged, { recursive: true, force: true });
    }
  }

  copyRuntimeResources(targetDir, options);
  log(options, `Bundled pi runtime ready: pi ${manifest.version} (${platform}-${arch})`);
  return true;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  try {
    for (const arch of options.arches) {
      await stageTarget(options.platform, arch, options);
    }
  } catch (error) {
    if (!options.optional) throw error;
    log(options, `Could not prepare the bundled pi runtime: ${error instanceof Error ? error.message : String(error)}`);
    log(options, 'A locally installed pi can still be used.');
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
