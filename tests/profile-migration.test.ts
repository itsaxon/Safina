import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { migrateLegacyProfile } from '../src/main/profile-migration';

function fixture(t: TestContext) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'safine-profile-'));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const appData = path.join(parent, 'appData');
  fs.mkdirSync(appData, { recursive: true });
  return { appData, current: path.join(appData, 'Safine') };
}

test('moves the legacy Safina profile into the Safine directory', (t) => {
  const { appData, current } = fixture(t);
  const legacy = path.join(appData, 'Safina');
  fs.mkdirSync(path.join(legacy, 'image-studio'), { recursive: true });
  fs.writeFileSync(path.join(legacy, 'tasks.json'), '{"version":1,"tasks":[]}');
  fs.writeFileSync(path.join(legacy, 'image-studio', 'ark.enc'), 'secret');

  assert.equal(migrateLegacyProfile({ appDataDir: appData, userDataDir: current }), legacy);
  assert.equal(fs.existsSync(legacy), false, 'the old profile is moved, not duplicated');
  assert.equal(fs.readFileSync(path.join(current, 'tasks.json'), 'utf8'), '{"version":1,"tasks":[]}');
  assert.equal(fs.readFileSync(path.join(current, 'image-studio', 'ark.enc'), 'utf8'), 'secret');
});

test('replaces an empty current profile but never overwrites existing data', (t) => {
  const { appData, current } = fixture(t);
  fs.mkdirSync(path.join(appData, 'Safina'));
  fs.writeFileSync(path.join(appData, 'Safina', 'marker'), 'old');
  fs.mkdirSync(current);
  assert.equal(migrateLegacyProfile({ appDataDir: appData, userDataDir: current }), path.join(appData, 'Safina'));
  assert.equal(fs.readFileSync(path.join(current, 'marker'), 'utf8'), 'old');

  fs.writeFileSync(path.join(current, 'keep'), 'new');
  assert.equal(migrateLegacyProfile({ appDataDir: appData, userDataDir: current }), undefined);
  assert.equal(fs.readFileSync(path.join(current, 'keep'), 'utf8'), 'new');
});

test('does nothing when no legacy profile exists', (t) => {
  const { appData, current } = fixture(t);
  assert.equal(migrateLegacyProfile({ appDataDir: appData, userDataDir: current }), undefined);
  assert.equal(fs.existsSync(current), false);
});
