#!/usr/bin/env node
// Fail fast with a clear message when npm skipped Electron's binary download.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

function electronPath() {
  try {
    const binary = require('electron');
    return typeof binary === 'string' && fs.existsSync(binary) ? binary : undefined;
  } catch {
    return undefined;
  }
}

let binary = electronPath();
if (!binary) {
  const packageDir = path.dirname(require.resolve('electron/package.json'));
  const installer = path.join(packageDir, 'install.js');
  if (fs.existsSync(installer)) {
    console.log('Electron binary missing; running its install script...');
    execFileSync(process.execPath, [installer], { stdio: 'inherit' });
  }
  binary = electronPath();
}

if (!binary) {
  console.error('Electron binary is missing. Run npm ci (and node node_modules/electron/install.js) before building.');
  process.exit(1);
}
console.log('Electron binary:', binary);
