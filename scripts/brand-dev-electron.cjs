#!/usr/bin/env node
// Brand the local Electron dev bundle on macOS so the Dock tooltip, app
// switcher and Finder show Safina instead of Electron. `npm ci` restores the
// stock electron package, and the dev/start scripts rerun this automatically.
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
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

function findRcedit(localAppData = process.env.LOCALAPPDATA) {
  if (!localAppData) return null;
  const cacheRoot = path.join(localAppData, 'electron-builder', 'Cache', 'winCodeSign');
  if (!fs.existsSync(cacheRoot)) return null;
  try {
    for (const entry of fs.readdirSync(cacheRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const candidate = path.join(cacheRoot, entry.name, 'rcedit-x64.exe');
      if (fs.existsSync(candidate)) return candidate;
    }
  } catch {
    return null;
  }
  return null;
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function windowsBrandNeeded(marker, expected) {
  if (!marker || typeof marker !== 'object') return true;
  return (
    marker.platform !== 'win32'
    || marker.productName !== expected.productName
    || marker.iconSha256 !== expected.iconSha256
    || marker.exeSize !== expected.exeSize
  );
}

function resolveWindowsElectronExe(pkgDir) {
  const pathFile = path.join(pkgDir, 'path.txt');
  const distDir = path.join(pkgDir, 'dist');
  if (fs.existsSync(pathFile)) {
    const relative = fs.readFileSync(pathFile, 'utf8').trim();
    if (relative) {
      const candidate = path.join(distDir, relative);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  const fallback = path.join(distDir, 'electron.exe');
  return fs.existsSync(fallback) ? fallback : null;
}

function refreshWindowsShortcutIcon(exePath, iconPath, productName) {
  const appData = process.env.APPDATA;
  if (!appData) return false;
  const shortcutPath = path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Electron.lnk');
  if (!fs.existsSync(shortcutPath)) return false;

  const psEscape = (value) => value.replace(/'/g, "''");
  const script = [
    '$sh = New-Object -ComObject WScript.Shell',
    `$lnk = $sh.CreateShortcut('${psEscape(shortcutPath)}')`,
    `$target = '${psEscape(path.resolve(exePath))}'`,
    `$icon = '${psEscape(path.resolve(iconPath))},0'`,
    'if ($lnk.TargetPath -and ([System.IO.Path]::GetFullPath($lnk.TargetPath) -ieq $target)) {',
    '  if ($lnk.IconLocation -ine $icon -or $lnk.Description -ne ' + `'${psEscape(productName)}'` + ') {',
    '    $lnk.IconLocation = $icon',
    `    $lnk.Description = '${psEscape(productName)}'`,
    '    $lnk.Save()',
    '    Write-Output "UPDATED"',
    '  }',
    '}',
  ].join('; ');
  try {
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    }).trim();
    return out.includes('UPDATED');
  } catch (error) {
    warn(`Could not refresh Start Menu shortcut icon: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}

function notifyWindowsShellIconRefresh() {
  try {
    execFileSync('ie4uinit.exe', ['-show'], { stdio: 'ignore', windowsHide: true });
  } catch {
    /* best effort */
  }
}

function brandWindows(productName, pkgDir) {
  const exePath = resolveWindowsElectronExe(pkgDir);
  const iconPath = path.join(PROJECT_ROOT, 'build', 'icon.ico');
  if (!exePath) {
    warn('No Windows electron.exe found; leaving the development binary alone.');
    return;
  }
  if (!fs.existsSync(iconPath)) {
    warn(`No ${iconPath}; leaving electron.exe icon alone.`);
    return;
  }

  let changed = false;
  const markerPath = path.join(path.dirname(exePath), '.safina-brand.json');
  const expected = {
    platform: 'win32',
    productName,
    iconSha256: sha256File(iconPath),
    exeSize: fs.statSync(exePath).size,
  };

  if (windowsBrandNeeded(readJson(markerPath), expected)) {
    const rcedit = findRcedit();
    if (!rcedit) {
      warn('rcedit-x64.exe not found in electron-builder cache; skipping electron.exe icon patch.');
    } else {
      try {
        execFileSync(
          rcedit,
          [
            exePath,
            '--set-icon',
            iconPath,
            '--set-version-string',
            'ProductName',
            productName,
            '--set-version-string',
            'FileDescription',
            productName,
          ],
          { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
        );
        const updated = { ...expected, exeSize: fs.statSync(exePath).size };
        fs.writeFileSync(markerPath, JSON.stringify(updated, null, 2) + '\n');
        changed = true;
      } catch (error) {
        warn(`Could not patch electron.exe icon (close running Electron windows and rerun): ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  if (refreshWindowsShortcutIcon(exePath, iconPath, productName)) {
    changed = true;
  }

  if (changed) {
    notifyWindowsShellIconRefresh();
    console.log(`[brand-dev-electron] Windows development binary & shortcut now use "${productName}" icon.`);
  }
}

function main() {
  if (process.platform !== 'darwin' && process.platform !== 'win32') return;

  let productName;
  let pkgDir;
  try {
    productName = resolveProductName();
    pkgDir = electronPackageDir();
  } catch (error) {
    warn(error instanceof Error ? error.message : String(error));
    return;
  }

  if (process.platform === 'win32') {
    brandWindows(productName, pkgDir);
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

module.exports = { ensureBundleName, findRcedit, resolveProductName, windowsBrandNeeded };
