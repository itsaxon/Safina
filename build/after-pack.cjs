const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

function findRcedit() {
  const localAppData = process.env.LOCALAPPDATA;
  if (!localAppData) return null;
  const cacheRoot = path.join(localAppData, 'electron-builder', 'Cache', 'winCodeSign');
  if (!fs.existsSync(cacheRoot)) return null;
  try {
    const entries = fs.readdirSync(cacheRoot, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const candidate = path.join(cacheRoot, entry.name, 'rcedit-x64.exe');
      if (fs.existsSync(candidate)) return candidate;
    }
  } catch {
    return null;
  }
  return null;
}

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  const productName = context.packager.appInfo.productName;
  const version = context.packager.appInfo.version;
  const exeName = `${context.packager.appInfo.productFilename}.exe`;
  const exePath = path.join(context.appOutDir, exeName);
  const iconPath = path.resolve(context.packager.projectDir, 'build', 'icon.ico');

  if (!fs.existsSync(exePath) || !fs.existsSync(iconPath)) return;

  const rcedit = findRcedit();
  if (!rcedit) {
    console.warn('[afterPack] rcedit-x64.exe not found in electron-builder cache; skipping exe icon patch.');
    return;
  }

  console.log(`  • embedding icon & metadata via rcedit  exe=${exeName}`);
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
      '--set-version-string',
      'InternalName',
      productName,
      '--set-version-string',
      'OriginalFilename',
      exeName,
      '--set-file-version',
      version,
      '--set-product-version',
      version,
    ],
    { stdio: 'inherit' },
  );
};
