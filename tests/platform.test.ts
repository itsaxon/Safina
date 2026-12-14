import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import { piFallbackCandidates } from '../src/main/pi-rpc';
import { captionFontFor } from '../src/main/video-export';
import { modKey } from '../src/renderer/utils';

test('pi fallback paths follow the host platform', () => {
  const home = join('users', 'me');
  assert.deepEqual(piFallbackCandidates('win32', home), [
    join(home, '.pi', 'agent', 'bin', 'pi.cmd'),
  ]);
  const unix = [
    join(home, '.pi', 'agent', 'bin', 'pi'),
    join(home, '.local', 'bin', 'pi'),
    '/opt/homebrew/bin/pi',
    '/usr/local/bin/pi',
  ];
  assert.deepEqual(piFallbackCandidates('darwin', home), unix);
  assert.deepEqual(piFallbackCandidates('linux', home), unix);
});

test('subtitle font matches the platform CJK family', () => {
  assert.equal(captionFontFor('darwin'), 'PingFang SC');
  assert.equal(captionFontFor('win32'), 'Microsoft YaHei');
  assert.equal(captionFontFor('linux'), 'Microsoft YaHei');
});

test('shortcut labels use Command on macOS and Ctrl elsewhere', () => {
  assert.equal(modKey('N', true), '⌘N');
  assert.equal(modKey('Enter', true), '⌘Enter');
  assert.equal(modKey('N', false), 'Ctrl+N');
  assert.equal(modKey('Enter', false), 'Ctrl+Enter');
});
