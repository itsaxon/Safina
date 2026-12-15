import assert from 'node:assert/strict';
import test from 'node:test';
import { MESSAGES, piFailureText } from '../src/renderer/i18n';
import { loadSidebarConfig, SIDEBAR_CONFIG_KEY } from '../src/renderer/storage';
import { DEFAULT_SIDEBAR_CONFIG } from '../src/renderer/ui-types';

test('default navigation exposes only the creation studio and the More menu', () => {
  assert.deepEqual(DEFAULT_SIDEBAR_CONFIG.navOrder, [
    'media',
    'video',
    'schedule',
    'board',
    'packages',
    'more',
  ]);
  assert.deepEqual(DEFAULT_SIDEBAR_CONFIG.visibleNavItems, {
    board: false,
    schedule: false,
    media: true,
    video: false,
    packages: false,
    more: true,
  });
});

test('the legacy default shortcut order migrates to the new More order', () => {
  const store = new Map<string, string>();
  const previous = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    },
  };
  try {
    store.set(SIDEBAR_CONFIG_KEY, JSON.stringify({
      navOrder: ['board', 'schedule', 'media', 'video', 'packages', 'more'],
      visibleNavItems: {
        board: false,
        schedule: false,
        media: true,
        video: false,
        packages: false,
        more: true,
      },
      includeGeneratedInRecents: true,
    }));
    const migrated = loadSidebarConfig();
    assert.deepEqual(migrated.navOrder, ['media', 'video', 'schedule', 'board', 'packages', 'more']);
    assert.deepEqual(migrated.visibleNavItems, DEFAULT_SIDEBAR_CONFIG.visibleNavItems);
  } finally {
    (globalThis as { window?: unknown }).window = previous;
  }
});

test('known pi and provider failures become actionable localized copy', () => {
  assert.equal(
    piFailureText('Could not find the pi CLI. Set PI_BIN or install pi on PATH.', MESSAGES.zh),
    MESSAGES.zh.errPiMissing,
  );
  assert.equal(
    piFailureText('Could not find a pi runtime. Reinstall Safina to restore the bundled pi runtime, or set PI_BIN.', MESSAGES.zh),
    MESSAGES.zh.errPiMissing,
  );
  assert.equal(
    piFailureText('Provider rejected the request: invalid API key', MESSAGES.zh),
    MESSAGES.zh.errPiAuth,
  );
  assert.equal(piFailureText('Offline', MESSAGES.zh), MESSAGES.zh.errPiNetwork);
  assert.equal(piFailureText('Unexpected upstream error', MESSAGES.zh), undefined);
});
