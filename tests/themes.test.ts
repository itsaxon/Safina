import assert from 'node:assert/strict';
import test from 'node:test';
import {
  contrastRatio, DEFAULT_APPEARANCE, isHex, parseAppearance, PRESETS, resolvePalette, themeColors,
  type Appearance, type PresetId,
} from '../src/renderer/palette';

test('every preset pairs a readable action color and text with its light and dark surfaces', () => {
  for (const preset of Object.keys(PRESETS) as PresetId[]) {
    for (const mode of ['light', 'dark'] as const) {
      const p = resolvePalette(mode, { preset, font: 'system' });
      assert.ok(Object.values(p).every(isHex), `${preset} ${mode} has an invalid palette value`);
      assert.equal(p['--cta-bg'], PRESETS[preset][mode].accent);
      assert.equal(p['--cta-bg'], p['--accent-cta']);
      assert.equal(p['--cta-bg-hover'], p['--accent-cta-hover']);
      for (const button of [p['--cta-bg'], p['--cta-bg-hover']]) {
        assert.ok(contrastRatio(p['--cta-ink'], button) >= 4.5, `${preset} ${mode} action text`);
      }
      for (const surface of [p['--bg-main'], p['--bg-bubble'], p['--bg-elev'], p['--bg-side']]) {
        for (const text of [p['--text-1'], p['--text-2'], p['--text-3'], p['--text-4'], p['--run']]) {
          assert.ok(contrastRatio(surface, text) >= 4.5, `${preset} ${mode} ${surface} ${text}`);
        }
      }
    }
  }
});

test('saved custom colors remain independent for each appearance and survive round trips', () => {
  const settings: Appearance = {
    preset: 'grove',
    font: 'serif',
    light: { foreground: '#001122', accent: '#c90054' },
    dark: { background: '#080c12' },
  };
  const stored = parseAppearance(JSON.stringify(settings));
  assert.deepEqual(stored, settings);
  assert.equal(themeColors('light', stored).background, PRESETS.grove.light.background);
  assert.equal(themeColors('dark', stored).foreground, PRESETS.grove.dark.foreground);
  assert.equal(resolvePalette('light', stored)['--cta-bg'], '#c90054');
  assert.equal(resolvePalette('dark', stored)['--bg-main'], '#080c12');
});

test('invalid or low-contrast saved settings cannot hide text or inject CSS', () => {
  for (const raw of [null, '{}', '{', '{"preset":"__proto__"}', '{"preset":"unknown"}']) {
    assert.deepEqual(parseAppearance(raw), DEFAULT_APPEARANCE);
  }
  const safe = parseAppearance(JSON.stringify({
    preset: 'rose',
    font: 'unsafe',
    dark: { background: '#FFFFFF', foreground: '#000000' },
    light: { accent: 'url(https://example.invalid/)' },
  }));
  assert.deepEqual(safe, { preset: 'rose', font: 'system' });
  assert.equal(parseAppearance(JSON.stringify({ preset: 'rose', font: 'inter' })).font, 'system',
    'legacy Inter selection falls back to the system font');
  const p = resolvePalette('light', { ...safe, light: { accent: PRESETS.rose.light.background } });
  assert.ok(contrastRatio(p['--cta-bg'], p['--bg-main']) >= 3);
  assert.ok(contrastRatio(p['--cta-ink'], p['--cta-bg']) >= 4.5);
  assert.ok(contrastRatio(p['--run'], p['--bg-main']) >= 4.5);
});
