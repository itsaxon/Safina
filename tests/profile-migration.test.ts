import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { migrateLegacyProfile } from '../src/main/profile-migration';

function fixture(t: TestContext) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'safina-profile-'));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const appData = path.join(parent, 'appData');
  fs.mkdirSync(appData, { recursive: true });
  return { appData, current: path.join(appData, 'Safina') };
}

test('migrates app data even when Electron already created runtime folders', (t) => {
  const { appData, current } = fixture(t);
  const legacy = path.join(appData, 'Safine');
  fs.mkdirSync(path.join(legacy, 'image-studio'), { recursive: true });
  fs.writeFileSync(path.join(legacy, 'tasks.json'), '{"version":1,"tasks":[]}');
  fs.writeFileSync(path.join(legacy, 'image-studio', 'ark.enc'), 'secret');
  fs.writeFileSync(path.join(legacy, 'Local State'), 'old chromium state');
  fs.mkdirSync(path.join(current, 'Crashpad'), { recursive: true });
  fs.writeFileSync(path.join(current, 'Crashpad', 'settings.dat'), 'runtime');

  assert.equal(migrateLegacyProfile({ appDataDir: appData, userDataDir: current }), legacy);
  assert.equal(fs.readFileSync(path.join(current, 'tasks.json'), 'utf8'), '{"version":1,"tasks":[]}');
  assert.equal(fs.readFileSync(path.join(current, 'image-studio', 'ark.enc'), 'utf8'), 'secret');
  assert.equal(fs.readFileSync(path.join(current, 'Crashpad', 'settings.dat'), 'utf8'), 'runtime');
  assert.equal(fs.existsSync(path.join(current, 'Local State')), false, 'Chromium state is not merged');
  // Entries that were renamed are no longer in the legacy folder; it can stay.
  assert.equal(fs.existsSync(path.join(legacy, 'tasks.json')), false);
});

test('never overwrites existing Safina data or merges into an initialized profile', (t) => {
  const { appData, current } = fixture(t);
  fs.mkdirSync(path.join(appData, 'Safine'));
  fs.writeFileSync(path.join(appData, 'Safine', 'tasks.json'), 'old');
  fs.writeFileSync(path.join(appData, 'Safine', 'stray'), 'old');
  fs.mkdirSync(current, { recursive: true });
  fs.writeFileSync(path.join(current, 'tasks.json'), 'new');
  assert.equal(migrateLegacyProfile({ appDataDir: appData, userDataDir: current }), undefined);
  assert.equal(fs.readFileSync(path.join(current, 'tasks.json'), 'utf8'), 'new');
  assert.equal(fs.existsSync(path.join(current, 'stray')), false);

  const { appData: app2, current: cur2 } = fixture(t);
  fs.mkdirSync(path.join(app2, 'Safine'));
  fs.writeFileSync(path.join(app2, 'Safine', 'tasks.json'), 'old');
  fs.mkdirSync(path.join(cur2, 'video-studio'), { recursive: true });
  assert.equal(migrateLegacyProfile({ appDataDir: app2, userDataDir: cur2 }), undefined);
  assert.equal(fs.existsSync(path.join(cur2, 'tasks.json')), false);
});

test('does nothing when no legacy profile exists', (t) => {
  const { appData, current } = fixture(t);
  assert.equal(migrateLegacyProfile({ appDataDir: appData, userDataDir: current }), undefined);
  assert.equal(fs.existsSync(current), true);
  assert.deepEqual(fs.readdirSync(current), []);
});
