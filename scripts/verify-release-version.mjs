#!/usr/bin/env node
// Keep package.json, package-lock.json, the tag, and the user manual in step.
import fs from 'node:fs';

const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));
const version = pkg.version;
const errors = [];

if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  errors.push(`package.json has an invalid version: ${JSON.stringify(version)}`);
}
if (lock.version !== version) errors.push(`package-lock.json version ${lock.version} does not match package.json ${version}`);
if (lock.packages?.['']?.version !== version) {
  errors.push(`package-lock.json root package version ${lock.packages?.['']?.version} does not match package.json ${version}`);
}

const tagArg = process.argv[2];
if (tagArg) {
  const tag = tagArg.replace(/^refs\/tags\//, '');
  if (tag !== `v${version}`) errors.push(`tag ${tag} does not match package.json version v${version}`);
}

if (fs.existsSync('docs/SAFINA-ZH.md')) {
  const firstLine = fs.readFileSync('docs/SAFINA-ZH.md', 'utf8').split(/\r?\n/, 1)[0];
  if (!firstLine.includes(version)) {
    errors.push(`docs/SAFINA-ZH.md heading must include the current version ${version}`);
  }
}

if (errors.length) {
  for (const error of errors) console.error('release version error:', error);
  process.exit(1);
}
console.log(`Release version OK: v${version}${tagArg ? ` (tag ${tagArg})` : ''}`);
