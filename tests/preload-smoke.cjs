// Verify the shipped sandboxed preload bundle exposes the bridge without Node.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { resolve } = require('node:path');

app.disableHardwareAcceleration();
const profile = resolve('.test-build', 'ui', 'preload-profile');
fs.mkdirSync(profile, { recursive: true });
app.setPath('userData', profile);
app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: resolve('dist/preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      offscreen: true,
    },
  });
  await win.loadURL('data:text/html,<html><body>preload smoke</body></html>');
  const result = await win.webContents.executeJavaScript(`({
    pi: typeof window.pi,
    prompt: typeof window.pi?.prompt,
    activity: typeof window.pi?.tokenActivity,
    tasks: typeof window.pi?.tasks?.list,
    video: typeof window.pi?.video?.load,
    require: typeof window.require,
    process: typeof window.process,
  })`);
  assert.deepEqual(result, { pi: 'object', prompt: 'function', activity: 'function', tasks: 'function',
    video: 'function', require: 'undefined', process: 'undefined' });
  console.log('Sandboxed preload bundle passed');
  win.destroy();
  app.exit(0);
}).catch((error) => {
  console.error(error);
  app.exit(1);
});
