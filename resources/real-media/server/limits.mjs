/**
 * In-memory abuse and spend guards for a LAN-accessible generation proxy.
 * There is deliberately no loopback-only gate: the owner decided colleagues on
 * the LAN may generate. The protections below replace that gate.
 */
import { LIMITS } from './config.mjs';
import { ApiError, roundCny } from './util.mjs';

export class RateLimiter {
  constructor(max, windowMs) {
    this.max = max;
    this.windowMs = windowMs;
    this.hits = new Map();
    this.lastSweep = Date.now();
  }

  take(key, now = Date.now()) {
    const bucket = this.hits.get(key) || [];
    const fresh = bucket.filter((ts) => now - ts < this.windowMs);
    if (fresh.length >= this.max) {
      const retryAfterMs = this.windowMs - (now - fresh[0]);
      this.hits.set(key, fresh);
      return { ok: false, retryAfterSec: Math.max(1, Math.ceil(retryAfterMs / 1000)) };
    }
    fresh.push(now);
    this.hits.set(key, fresh);
    if (now - this.lastSweep > this.windowMs * 5) {
      for (const [k, values] of this.hits) {
        const alive = values.filter((ts) => now - ts < this.windowMs);
        if (alive.length) this.hits.set(k, alive);
        else this.hits.delete(k);
      }
      this.lastSweep = now;
    }
    return { ok: true };
  }
}

export const jobLimiter = new RateLimiter(LIMITS.rateJobMax, LIMITS.rateJobWindowMs);
export const apiLimiter = new RateLimiter(LIMITS.rateApiMax, LIMITS.rateApiWindowMs);

const spend = {
  cny: 0,
  reservedCny: 0,
  limitCny: LIMITS.defaultSpendLimitCny,
  openaiBalanceUsd: null,
  openaiUsedUsd: 0,
};

function roundUsd(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 1000) / 1000;
}

export function getSpend() {
  return {
    cny: roundCny(spend.cny) ?? 0,
    limitCny: roundCny(spend.limitCny) ?? 0,
    openaiBalanceUsd: spend.openaiBalanceUsd === null ? null : (roundUsd(spend.openaiBalanceUsd) ?? 0),
    openaiUsedUsd: roundUsd(spend.openaiUsedUsd) ?? 0,
  };
}

export function setSpendLimit(limitCny) {
  const value = Number(limitCny);
  if (!Number.isFinite(value) || value < 0 || value > 100000) {
    throw new ApiError('BAD_REQUEST', 'limitCny 必须是 0–100000 之间的数字', 400);
  }
  spend.limitCny = roundCny(value);
  return getSpend();
}

export function setOpenAiBalanceUsd(balanceUsd) {
  if (balanceUsd === null || balanceUsd === undefined || balanceUsd === '') {
    spend.openaiBalanceUsd = null;
    return getSpend();
  }
  const value = Number(balanceUsd);
  if (!Number.isFinite(value) || value < 0 || value > 1_000_000) {
    throw new ApiError('BAD_REQUEST', 'openaiBalanceUsd 必须是 0–1000000 之间的数字', 400);
  }
  spend.openaiBalanceUsd = roundUsd(value);
  return getSpend();
}

export function setOpenAiUsedUsd(usedUsd) {
  const value = Number(usedUsd);
  spend.openaiUsedUsd = Number.isFinite(value) && value >= 0 ? (roundUsd(value) ?? 0) : 0;
  return getSpend();
}

export function addOpenAiUsedUsd(deltaUsd) {
  const value = Number(deltaUsd);
  if (Number.isFinite(value) && value > 0) {
    spend.openaiUsedUsd = roundUsd(spend.openaiUsedUsd + value) ?? spend.openaiUsedUsd;
  }
  return getSpend();
}

/**
 * Spend limit enforcement has been removed; keep reservation tracking as a
 * lightweight no-op guard for callers.
 */
export function reserveSpend(estimate) {
  const reserve = typeof estimate === 'number' && Number.isFinite(estimate) && estimate > 0
    ? estimate
    : 0;
  spend.reservedCny += reserve;
  return reserve;
}

/** Releases the reservation and records the actual cost (successful jobs only). */
export function settleSpend(reserved, actual) {
  spend.reservedCny = Math.max(0, spend.reservedCny - (Number.isFinite(reserved) ? reserved : 0));
  if (typeof actual === 'number' && Number.isFinite(actual) && actual > 0) {
    spend.cny = roundCny(spend.cny + actual) ?? spend.cny;
  }
}

export function resetSpendForTests() {
  spend.cny = 0;
  spend.reservedCny = 0;
  spend.limitCny = LIMITS.defaultSpendLimitCny;
  spend.openaiBalanceUsd = null;
  spend.openaiUsedUsd = 0;
}