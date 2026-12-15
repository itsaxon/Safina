#!/usr/bin/env node
// Brand the local Electron dev bundle on macOS so the Dock tooltip, app
// switcher and Finder show Safina instead of Electron. `npm ci` restores the
// stock electron package, and the dev/start scripts rerun this automatically.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PROJECT_ROOT = path.resolve(__dirname, '..');

function warn(message) {
  console.warn(`[brand-dev-electron] ${message}`);
}

function resolveProductName() {
  const pkg = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'package.json'), 'utf8'));
  const name = pkg.productName || pkg.build?.productName || pkg.name;
  if (typeof name !== 'string' || name.length === 0 || name.includes('/')) {
    throw new Error(`Cannot use ${JSON.stringify(name)} as a macOS bundle name.`);
  }
  return name;
}

function electronPackageDir() {
  return path.dirname(require.resolve('electron/package.json', { paths: [PROJECT_ROOT] }));
}

/**
 * Rename the Electron app bundle and update electron/path.txt together.
 * Returns null when the installed package has no usable macOS bundle.
 */
function ensureBundleName(pkgDir, productName) {
  const pathFile = path.join(pkgDir, 'path.txt');
  if (!fs.existsSync(pathFile)) {
    warn(`No ${pathFile}; leaving the development bundle alone.`);
    return null;
  }

  const relative = fs.readFileSync(pathFile, 'utf8').trim();
  const segments = relative.split('/');
  if (!segments[0]?.endsWith('.app')) {
    warn(`Unexpected path.txt entry "${relative}"; leaving the development bundle alone.`);
    return null;
  }

  const distDir = path.join(pkgDir, 'dist');
  const desiredBundle = `${productName}.app`;
  const currentBundle = segments[0];
  const currentDir = path.join(distDir, currentBundle);
  const desiredDir = path.join(distDir, desiredBundle);
  let renamed = false;

  if (currentBundle === desiredBundle) {
    if (!fs.existsSync(desiredDir)) {
      warn(`Electron bundle not found at ${desiredDir}; leaving it alone.`);
      return null;
    }
    return { appDir: desiredDir, renamed: false, changed: false };
  }

  if (!fs.existsSync(desiredDir)) {
    if (!fs.existsSync(currentDir)) {
      warn(`Electron bundle not found at ${currentDir}; leaving it alone.`);
      return null;
    }
    fs.renameSync(currentDir, desiredDir);
    renamed = true;
  }

  const nextRelative = [desiredBundle, ...segments.slice(1)].join('/');
  try {
    fs.writeFileSync(pathFile, nextRelative);
  } catch (error) {
    if (renamed) {
      try {
        fs.renameSync(desiredDir, currentDir);
      } catch {
        warn(`Could not roll back the rename in ${distDir}.`);
      }
    }
    throw error;
  }
  return { appDir: desiredDir, renamed, changed: true };
}

function plistValue(plistPath, key) {
  try {
    return execFileSync('plutil', ['-extract', key, 'raw', '-o', '-', plistPath], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch {
    return undefined;
  }
}

function setPlistString(plistPath, key, value) {
  if (plistValue(plistPath, key) === value) return false;
  const command = plistValue(plistPath, key) === undefined ? '-insert' : '-replace';
  execFileSync('plutil', [command, key, '-string', value, plistPath], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return true;
}

function iconIsCurrent(source, target) {
  try {
    return fs.statSync(target).mtimeMs >= fs.statSync(source).mtimeMs;
  } catch {
    return false;
  }
}

function createIcns(source, target) {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'safina-dev-icon-'));
  try {
    const iconset = path.join(workDir, 'Safina.iconset');
    fs.mkdirSync(iconset);
    for (const size of [16, 32, 128, 256, 512]) {
      for (const [suffix, pixels] of [['', size], ['@2x', size * 2]]) {
        const destination = path.join(iconset, `icon_${size}x${size}${suffix}.png`);
        execFileSync('sips', ['-z', String(pixels), String(pixels), source, '--out', destination], {
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      }
    }
    const built = path.join(workDir, 'icon.icns');
    execFileSync('iconutil', ['-c', 'icns', iconset, '-o', built], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const staged = `${target}.tmp`;
    fs.copyFileSync(built, staged);
    fs.renameSync(staged, target);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

function main() {
  if (process.platform !== 'darwin') return;

  let productName;
  let pkgDir;
  try {
    productName = resolveProductName();
    pkgDir = electronPackageDir();
  } catch (error) {
    warn(error instanceof Error ? error.message : String(error));
    return;
  }

  let bundle;
  try {
    bundle = ensureBundleName(pkgDir, productName);
  } catch (error) {
    warn(`Could not rename the development bundle: ${error.message}`);
    return;
  }
  if (!bundle) return;

  const plistPath = path.join(bundle.appDir, 'Contents', 'Info.plist');
  if (!fs.existsSync(plistPath)) {
    warn(`No Info.plist at ${plistPath}; leaving it alone.`);
    return;
  }

  let changed = bundle.changed;
  try {
    for (const key of ['CFBundleDisplayName', 'CFBundleName']) {
      if (setPlistString(plistPath, key, productName)) changed = true;
    }
  } catch (error) {
    warn(`Could not update bundle names: ${error.message}`);
  }

  const sourceIcon = path.join(PROJECT_ROOT, 'build', 'icon-mac.png');
  const targetIcon = path.join(bundle.appDir, 'Contents', 'Resources', 'icon.icns');
  if (fs.existsSync(sourceIcon)) {
    try {
      if (!iconIsCurrent(sourceIcon, targetIcon)) {
        createIcns(sourceIcon, targetIcon);
        changed = true;
      }
      if (setPlistString(plistPath, 'CFBundleIconFile', 'icon.icns')) changed = true;
    } catch (error) {
      warn(`Could not update the development icon: ${error.message}`);
    }
  }

  if (changed) {
    console.log(`[brand-dev-electron] Development bundle now identifies as "${productName}".`);
  }
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    warn(error instanceof Error ? error.message : String(error));
  }
}

module.exports = { ensureBundleName, resolveProductName };
