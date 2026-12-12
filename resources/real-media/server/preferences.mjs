// Only the trusted desktop bridge writes preferences. No URLs or secrets are accepted.
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT_ROOT, publicProviders } from './config.mjs';
import { getSpend, setSpendLimit } from './limits.mjs';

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

function validLimit(limit) {
  return Number.isFinite(limit) && limit >= 0 && limit <= 100000;
}

export function loadPreferences() {
  try {
    const pref = JSON.parse(readFileSync(path, 'utf8'));
    setSpendLimit(validLimit(pref.limitCny) ? pref.limitCny : 0);
    defaults = choice(publicProviders(), pref) ?? {};
  } catch (error) {
    if (error.code !== 'ENOENT') {
      // Never silently drop the user's spending cap when their file is unreadable.
      setSpendLimit(0);
    }
  }
}

export function settings(patch) {
  const providers = publicProviders();
  if (patch !== undefined) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('Invalid image settings');
    const budget = Object.hasOwn(patch, 'limitCny');
    if (Object.keys(patch).length !== (budget ? 1 : 2)) throw new Error('Invalid image settings');
    const next = budget ? imageDefaults(providers) : choice(providers, patch);
    const limitCny = budget ? patch.limitCny : getSpend().limitCny;
    if (!next || !validLimit(limitCny)) throw new Error('Invalid model or limit');
    const tmp = path + '.' + randomUUID() + '.tmp';
    try {
      writeFileSync(tmp, JSON.stringify({ ...next, limitCny }), { flag: 'wx', mode: 0o600 });
      renameSync(tmp, path);
    } finally {
      rmSync(tmp, { force: true });
    }
    setSpendLimit(limitCny);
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
