import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';

type BrandDevElectron = {
  ensureBundleName(
    pkgDir: string,
    productName: string,
  ): { appDir: string; renamed: boolean; changed: boolean } | null;
  resolveProductName(): string;
};

const brand = require(path.join(process.cwd(), 'scripts', 'brand-dev-electron.cjs')) as BrandDevElectron;

function fixture(t: TestContext) {
  const pkgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'safine-electron-'));
  t.after(() => fs.rmSync(pkgDir, { recursive: true, force: true }));
  const executable = path.join(pkgDir, 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron');
  fs.mkdirSync(path.dirname(executable), { recursive: true });
  fs.writeFileSync(executable, '');
  fs.writeFileSync(path.join(pkgDir, 'path.txt'), 'Electron.app/Contents/MacOS/Electron');
  return { pkgDir, distDir: path.join(pkgDir, 'dist') };
}

test('dev bundle branding renames Electron.app and updates path.txt', (t) => {
  const { pkgDir, distDir } = fixture(t);
  assert.equal(brand.resolveProductName(), 'Safine');

  assert.deepEqual(brand.ensureBundleName(pkgDir, 'Safine'), {
    appDir: path.join(distDir, 'Safine.app'),
    renamed: true,
    changed: true,
  });
  assert.equal(fs.existsSync(path.join(distDir, 'Electron.app')), false);
  assert.equal(fs.existsSync(path.join(distDir, 'Safine.app', 'Contents', 'MacOS', 'Electron')), true);
  assert.equal(fs.readFileSync(path.join(pkgDir, 'path.txt'), 'utf8'), 'Safine.app/Contents/MacOS/Electron');
  assert.deepEqual(brand.ensureBundleName(pkgDir, 'Safine'), {
    appDir: path.join(distDir, 'Safine.app'),
    renamed: false,
    changed: false,
  });
});

test('dev bundle branding prefers an existing Safine.app and repairs path.txt', (t) => {
  const { pkgDir, distDir } = fixture(t);
  const brandedExe = path.join(distDir, 'Safine.app', 'Contents', 'MacOS', 'Electron');
  fs.mkdirSync(path.dirname(brandedExe), { recursive: true });
  fs.writeFileSync(brandedExe, '');

  assert.deepEqual(brand.ensureBundleName(pkgDir, 'Safine'), {
    appDir: path.join(distDir, 'Safine.app'),
    renamed: false,
    changed: true,
  });
  assert.equal(fs.existsSync(path.join(distDir, 'Electron.app')), true, 'other bundles stay untouched');
  assert.equal(fs.readFileSync(path.join(pkgDir, 'path.txt'), 'utf8'), 'Safine.app/Contents/MacOS/Electron');
});

test('dev bundle branding skips missing or unexpected Electron installs', (t) => {
  const pkgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'safine-electron-'));
  t.after(() => fs.rmSync(pkgDir, { recursive: true, force: true }));

  assert.equal(brand.ensureBundleName(pkgDir, 'Safine'), null);

  fs.mkdirSync(path.join(pkgDir, 'dist'));
  fs.writeFileSync(path.join(pkgDir, 'path.txt'), 'Safine.app/Contents/MacOS/Electron');
  assert.equal(brand.ensureBundleName(pkgDir, 'Safine'), null);
});
