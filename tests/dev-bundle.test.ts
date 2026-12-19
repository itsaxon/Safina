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
  findRcedit(localAppData?: string): string | null;
  resolveProductName(): string;
  windowsBrandNeeded(
    marker: Record<string, unknown> | null,
    expected: { platform: string; productName: string; iconSha256: string; exeSize: number },
  ): boolean;
};

const brand = require(path.join(process.cwd(), 'scripts', 'brand-dev-electron.cjs')) as BrandDevElectron;

function fixture(t: TestContext) {
  const pkgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'safina-electron-'));
  t.after(() => fs.rmSync(pkgDir, { recursive: true, force: true }));
  const executable = path.join(pkgDir, 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron');
  fs.mkdirSync(path.dirname(executable), { recursive: true });
  fs.writeFileSync(executable, '');
  fs.writeFileSync(path.join(pkgDir, 'path.txt'), 'Electron.app/Contents/MacOS/Electron');
  return { pkgDir, distDir: path.join(pkgDir, 'dist') };
}

test('dev bundle branding renames Electron.app and updates path.txt', (t) => {
  const { pkgDir, distDir } = fixture(t);
  assert.equal(brand.resolveProductName(), 'Safina');

  assert.deepEqual(brand.ensureBundleName(pkgDir, 'Safina'), {
    appDir: path.join(distDir, 'Safina.app'),
    renamed: true,
    changed: true,
  });
  assert.equal(fs.existsSync(path.join(distDir, 'Electron.app')), false);
  assert.equal(fs.existsSync(path.join(distDir, 'Safina.app', 'Contents', 'MacOS', 'Electron')), true);
  assert.equal(fs.readFileSync(path.join(pkgDir, 'path.txt'), 'utf8'), 'Safina.app/Contents/MacOS/Electron');
  assert.deepEqual(brand.ensureBundleName(pkgDir, 'Safina'), {
    appDir: path.join(distDir, 'Safina.app'),
    renamed: false,
    changed: false,
  });
});

test('dev bundle branding prefers an existing Safina.app and repairs path.txt', (t) => {
  const { pkgDir, distDir } = fixture(t);
  const brandedExe = path.join(distDir, 'Safina.app', 'Contents', 'MacOS', 'Electron');
  fs.mkdirSync(path.dirname(brandedExe), { recursive: true });
  fs.writeFileSync(brandedExe, '');

  assert.deepEqual(brand.ensureBundleName(pkgDir, 'Safina'), {
    appDir: path.join(distDir, 'Safina.app'),
    renamed: false,
    changed: true,
  });
  assert.equal(fs.existsSync(path.join(distDir, 'Electron.app')), true, 'other bundles stay untouched');
  assert.equal(fs.readFileSync(path.join(pkgDir, 'path.txt'), 'utf8'), 'Safina.app/Contents/MacOS/Electron');
});

test('dev bundle branding skips missing or unexpected Electron installs', (t) => {
  const pkgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'safina-electron-'));
  t.after(() => fs.rmSync(pkgDir, { recursive: true, force: true }));

  assert.equal(brand.ensureBundleName(pkgDir, 'Safina'), null);

  fs.mkdirSync(path.join(pkgDir, 'dist'));
  fs.writeFileSync(path.join(pkgDir, 'path.txt'), 'Safina.app/Contents/MacOS/Electron');
  assert.equal(brand.ensureBundleName(pkgDir, 'Safina'), null);
});

test('windows dev branding marker detects icon, name, or electron binary changes', () => {
  const expected = { platform: 'win32', productName: 'Safina', iconSha256: 'abc', exeSize: 123 };
  assert.equal(brand.windowsBrandNeeded(null, expected), true);
  assert.equal(brand.windowsBrandNeeded(expected, expected), false);
  assert.equal(brand.windowsBrandNeeded({ ...expected, iconSha256: 'def' }, expected), true);
  assert.equal(brand.windowsBrandNeeded({ ...expected, exeSize: 456 }, expected), true);
  assert.equal(brand.windowsBrandNeeded({ ...expected, productName: 'Electron' }, expected), true);
});

test('findRcedit locates cached rcedit-x64.exe under winCodeSign', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'safina-rcedit-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.equal(brand.findRcedit(root), null);

  const rcedit = path.join(root, 'electron-builder', 'Cache', 'winCodeSign', '12345', 'rcedit-x64.exe');
  fs.mkdirSync(path.dirname(rcedit), { recursive: true });
  fs.writeFileSync(rcedit, '');
  assert.equal(brand.findRcedit(root), rcedit);
});
