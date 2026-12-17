// Only the trusted desktop bridge writes preferences. No URLs or secrets are accepted.
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT_ROOT, publicProviders } from './config.mjs';
import {
  addOpenAiUsedUsd, getSpend, setOpenAiBalanceUsd, setOpenAiUsedUsd,
} from './limits.mjs';

const path = join(PROJECT_ROOT, 'preferences.json');
let defaults = {};

function choice(providers, { defaultProvider, defaultModel }) {
  if (defaultProvider === '' && defaultModel === '') return {};
  const service = providers.find(p => p.id === defaultProvider);
  if (!service?.models.some(m => m.id === defaultModel)) return;
  return { defaultProvider, defaultModel };
}

export function imageDefaults(providers) {
  return choice(providers, defaults) ?? {};
}

function validBalance(value) {
  return value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1_000_000);
}

function writePrefsFile(payload) {
  const tmp = path + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(tmp, JSON.stringify(payload), { flag: 'wx', mode: 0o600 });
    renameSync(tmp, path);
  } finally {
    rmSync(tmp, { force: true });
  }
}

export function loadPreferences() {
  try {
    const pref = JSON.parse(readFileSync(path, 'utf8'));
    if (Object.hasOwn(pref, 'openaiBalanceUsd') && validBalance(pref.openaiBalanceUsd)) {
      setOpenAiBalanceUsd(pref.openaiBalanceUsd);
    }
    if (typeof pref.openaiUsedUsd === 'number' && Number.isFinite(pref.openaiUsedUsd) && pref.openaiUsedUsd >= 0) {
      setOpenAiUsedUsd(pref.openaiUsedUsd);
    }
    defaults = choice(publicProviders(), pref) ?? {};
  } catch (error) {
    if (error.code !== 'ENOENT') {
      // Ignore unreadable preferences file without crashing startup.
    }
  }
}

export function recordOpenAiSpend(deltaUsd) {
  const next = addOpenAiUsedUsd(deltaUsd);
  try {
    const providers = publicProviders();
    writePrefsFile({
      ...imageDefaults(providers),
      openaiBalanceUsd: next.openaiBalanceUsd,
      openaiUsedUsd: next.openaiUsedUsd,
    });
  } catch (_) {
    // Non-fatal: in-memory usage is still updated.
  }
  return next;
}

export function settings(patch) {
  const providers = publicProviders();
  if (patch !== undefined) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('Invalid image settings');
    const hasBalance = Object.hasOwn(patch, 'openaiBalanceUsd');
    if (Object.keys(patch).length !== (hasBalance ? 1 : 2)) throw new Error('Invalid image settings');
    const next = hasBalance ? imageDefaults(providers) : choice(providers, patch);
    const currentSpend = getSpend();
    const openaiBalanceUsd = hasBalance ? patch.openaiBalanceUsd : currentSpend.openaiBalanceUsd;
    if (!next || !validBalance(openaiBalanceUsd)) throw new Error('Invalid model or balance');
    writePrefsFile({
      ...next,
      openaiBalanceUsd,
      openaiUsedUsd: currentSpend.openaiUsedUsd,
    });
    setOpenAiBalanceUsd(openaiBalanceUsd);
    defaults = next;
  }
  return {
    ...imageDefaults(providers),
    spend: getSpend(),
    providers: providers.map(({ id, label, models }) => ({
      id, label, models: models.map(({ id, label }) => ({ id, label })),
    })),
  };
}
