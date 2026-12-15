import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import { piFallbackCandidates } from '../src/main/pi-rpc';
import { parseWindowsEnvironmentOutput } from '../src/main/text-credentials';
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

test('Windows user environment parsing preserves provider keys and expands paths', () => {
  const output = [
    'HKEY_CURRENT_USER\\Environment',
    '    OPENAI_API_KEY    REG_SZ    test-openai',
    '    DEEPSEEK_API_KEY    REG_SZ    test-deepseek',
    '    QWEN_TOKEN_PLAN_INDIVIDUAL_CN_API_KEY    REG_SZ    test-qwen',
    '    PI_BIN    REG_EXPAND_SZ    %USERPROFILE%\\.pi\\agent\\bin\\pi.cmd',
    '    Path    REG_EXPAND_SZ    %SystemRoot%\\System32',
    '',
  ].join('\r\n');
  const parsed = parseWindowsEnvironmentOutput(output, { USERPROFILE: 'C:\\Users\\me', SystemRoot: 'C:\\Windows' });
  assert.equal(parsed.get('OPENAI_API_KEY'), 'test-openai');
  assert.equal(parsed.get('DEEPSEEK_API_KEY'), 'test-deepseek');
  assert.equal(parsed.get('QWEN_TOKEN_PLAN_INDIVIDUAL_CN_API_KEY'), 'test-qwen');
  assert.equal(parsed.get('PI_BIN'), 'C:\\Users\\me\\.pi\\agent\\bin\\pi.cmd');
  assert.equal(parsed.get('Path'), 'C:\\Windows\\System32');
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
