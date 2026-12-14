import assert from 'node:assert/strict';
import test from 'node:test';
import { MESSAGES, piFailureText } from '../src/renderer/i18n';
import { DEFAULT_SIDEBAR_CONFIG } from '../src/renderer/ui-types';

test('default navigation exposes both the workbench and the creation studio', () => {
  assert.deepEqual(DEFAULT_SIDEBAR_CONFIG.visibleNavItems, {
    newChat: true,
    board: true,
    schedule: true,
    media: true,
    video: true,
    packages: false,
    more: true,
  });
});

test('known pi and provider failures become actionable localized copy', () => {
  assert.equal(
    piFailureText('Could not find the pi CLI. Set PI_BIN or install pi on PATH.', MESSAGES.zh),
    MESSAGES.zh.errPiMissing,
  );
  assert.equal(
    piFailureText('Provider rejected the request: invalid API key', MESSAGES.zh),
    MESSAGES.zh.errPiAuth,
  );
  assert.equal(piFailureText('Offline', MESSAGES.zh), MESSAGES.zh.errPiNetwork);
  assert.equal(piFailureText('Unexpected upstream error', MESSAGES.zh), undefined);
});
