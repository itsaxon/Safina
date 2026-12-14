#!/usr/bin/env node
// Verify expected release files exist and are plausibly sized before upload.
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
function flag(name, fallback) {
  const index = args.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = args[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`--${name} needs a value`);
  return value;
}

const platform = flag('platform');
const version = flag('version', JSON.parse(fs.readFileSync('package.json', 'utf8')).version);
const dir = path.resolve(flag('dir', 'release'));
const minBytes = 40 * 1024 * 1024;
const expected = [];

if (platform === 'win') {
  expected.push(`Safine-Setup-${version}.exe`, `Safine-Portable-${version}.exe`);
} else if (platform === 'mac') {
  const requested = flag('arch', undefined);
  const arches = requested === 'host' ? [process.arch] : (requested ?? 'arm64,x64').split(',').filter(Boolean);
  for (const arch of arches) expected.push(`Safine-${version}-${arch}.dmg`);
} else {
  console.error('Usage: verify-release-artifacts.mjs --platform win|mac [--arch arm64,x64|host] [--version X] [--dir release]');
  process.exit(1);
}

const errors = [];
for (const name of expected) {
  const file = path.join(dir, name);
  if (!fs.existsSync(file)) {
    errors.push(`${name} is missing from ${dir}`);
    continue;
  }
  const bytes = fs.statSync(file).size;
  const mb = (bytes / 1024 / 1024).toFixed(1);
  if (bytes < minBytes) errors.push(`${name} is only ${mb} MB; expected at least 40 MB`);
  else console.log(`${name}: ${mb} MB`);
}

if (errors.length) {
  for (const error of errors) console.error('release artifact error:', error);
  process.exit(1);
}
