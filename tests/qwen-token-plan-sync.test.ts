import test from 'node:test';
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  formatTokenPlanModelName,
  isTokenPlanChatModel,
  isTokenPlanExtensionOutdated,
  qwenTokenPlanExtensionPath,
  syncQwenTokenPlanModels,
  tokenPlanExtensionSource,
} from '../src/main/qwen-token-plan-sync';

test('isTokenPlanChatModel filters out media and routing models while keeping chat LLMs', () => {
  assert.equal(isTokenPlanChatModel('deepseek-v4.1-flash-1214'), true);
  assert.equal(isTokenPlanChatModel('glm-5.4'), true);
  assert.equal(isTokenPlanChatModel('qwen4-max'), true);
  assert.equal(isTokenPlanChatModel('wan3.0-video'), false);
  assert.equal(isTokenPlanChatModel('qwen-image-3.0-pro'), false);
  assert.equal(isTokenPlanChatModel('qwen-audio-3.0-tts-plus'), false);
  assert.equal(isTokenPlanChatModel('auto'), false);
  assert.equal(isTokenPlanChatModel('decision-model'), false);
  assert.equal(isTokenPlanChatModel('happywan'), false);
});

test('formatTokenPlanModelName formats new model IDs consistently', () => {
  assert.equal(formatTokenPlanModelName('deepseek-v4.1-flash-1214'), 'DeepSeek V4.1 Flash 1214');
  assert.equal(formatTokenPlanModelName('glm-5.4'), 'GLM-5.4');
  assert.equal(formatTokenPlanModelName('qwen4-max'), 'Qwen4 Max');
});

test('syncQwenTokenPlanModels diffs remote models against pi and generates a safe merge extension', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'safina-token-plan-'));
  try {
    const mockFetch: typeof fetch = async (input) => {
      assert.equal(String(input), 'https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1/models');
      return new Response(
        JSON.stringify({
          data: [
            { id: 'deepseek-v4.1-flash' },
            { id: 'deepseek-v4.1-flash-1214' },
            { id: 'glm-5.3' },
            { id: 'glm-5.4' },
            { id: 'wan3.0-video' },
            { id: 'auto' },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    };

    const piModels = [
      { provider: 'qwen-token-plan-individual-cn', id: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' },
      { provider: 'qwen-token-plan-individual-cn', id: 'glm-5.3', name: 'GLM-5.3' },
    ];
    const env = { QWEN_TOKEN_PLAN_INDIVIDUAL_CN_API_KEY: 'test-secret-key' };

    const changed = await syncQwenTokenPlanModels(piModels, {
      directory: dir,
      env,
      fetchImpl: mockFetch,
      force: true,
    });
    assert.equal(changed, true);

    const extPath = qwenTokenPlanExtensionPath(dir);
    assert.ok(extPath, 'extension file should exist after sync');
    const source = await fsp.readFile(extPath, 'utf8');
    assert.ok(source.includes('deepseek-v4.1-flash-1214'));
    assert.ok(source.includes('glm-5.4'));
    assert.ok(!source.includes('wan3.0-video'));
    assert.ok(!source.includes('test-secret-key'), 'extension must never contain raw API keys');

    // Second run with the same diff should be a no-op.
    const changedAgain = await syncQwenTokenPlanModels(piModels, {
      directory: dir,
      env,
      fetchImpl: mockFetch,
      force: true,
    });
    assert.equal(changedAgain, false);

    // Execute the generated extension against a fake pi session_start context.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const ext = require(extPath) as (pi: { on: (ev: string, fn: (e: unknown, ctx: unknown) => void) => void }) => void;
    let handler: ((e: unknown, ctx: unknown) => void) | undefined;
    ext({ on: (ev, fn) => { if (ev === 'session_start') handler = fn; } });
    assert.ok(handler);

    let registeredProvider = '';
    let registeredApiKey = '';
    let registeredModels: Array<{ id: string; name: string; contextWindow?: number; thinkingLevelMap?: Record<string, string | null> }> = [];
    handler!({}, {
      modelRegistry: {
        getAvailable: () => [
          {
            provider: 'qwen-token-plan-individual-cn',
            id: 'deepseek-v4.1-flash',
            name: 'DeepSeek V4.1 Flash',
            api: 'openai-completions',
            baseUrl: 'https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1',
            contextWindow: 1000000,
          },
          {
            provider: 'qwen-token-plan-individual-cn',
            id: 'glm-5.3',
            name: 'GLM-5.3',
            api: 'openai-completions',
            baseUrl: 'https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1',
            contextWindow: 1000000,
          },
          {
            provider: 'qwen-token-plan-individual-cn',
            id: 'qwen4-max',
            name: 'Qwen4 Max',
            api: 'openai-completions',
            baseUrl: 'https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1',
            contextWindow: 1000000,
          },
        ],
        registerProvider: (provider: string, config: { apiKey?: string; models: Array<{ id: string; name: string; contextWindow?: number; thinkingLevelMap?: Record<string, string | null> }> }) => {
          registeredProvider = provider;
          registeredApiKey = config.apiKey ?? '';
          registeredModels = config.models;
        },
      },
    });

    assert.equal(registeredProvider, 'qwen-token-plan-individual-cn');
    assert.equal(registeredApiKey, '$QWEN_TOKEN_PLAN_INDIVIDUAL_CN_API_KEY');
    assert.deepEqual(
      registeredModels.map((m) => m.id),
      ['deepseek-v4.1-flash', 'deepseek-v4.1-flash-1214', 'glm-5.3', 'glm-5.4', 'qwen4-max'],
    );
    assert.equal(registeredModels[1].name, 'DeepSeek V4.1 Flash 1214');
    assert.equal(registeredModels[1].contextWindow, 1000000);
    assert.deepEqual(registeredModels[1].thinkingLevelMap, {
      off: 'none', minimal: null, low: 'low', medium: null, high: 'high', xhigh: null, max: 'max',
    });
    assert.deepEqual(registeredModels[3].thinkingLevelMap, {
      off: null, minimal: null, low: 'low', medium: null, high: 'high', xhigh: null, max: 'max',
    });
    assert.ok(tokenPlanExtensionSource([]).includes('safinaTokenPlanModels'));
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('an outdated generated extension is rebuilt and corrected without new remote models', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'safina-token-plan-upgrade-'));
  try {
    const ids = ['deepseek-v4.1-flash', 'deepseek-v4.1-flash-1214', 'glm-5.3', 'glm-5.4', 'qwen4-max'];
    const piModels = ids.map((id) => ({ provider: 'qwen-token-plan-individual-cn', id, name: id }));
    const env = { QWEN_TOKEN_PLAN_INDIVIDUAL_CN_API_KEY: 'test-secret-key' };
    const fetchImpl: typeof fetch = async () => new Response(
      JSON.stringify({ data: ids.map((id) => ({ id })) }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
    const target = path.join(dir, 'token-plan-models.extension.cjs');
    // Simulate the previous generator: the supplement ids exist but the format
    // marker/thinking-level overrides are missing.
    const oldSource = tokenPlanExtensionSource([{
      provider: 'qwen-token-plan-individual-cn',
      envVar: 'QWEN_TOKEN_PLAN_INDIVIDUAL_CN_API_KEY',
      baseUrl: 'https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1',
      models: [{ id: 'deepseek-v4.1-flash-1214', name: 'DeepSeek V4.1 Flash 1214' }, { id: 'glm-5.4', name: 'GLM-5.4' }],
    }]).replace(/\/\/ Token Plan supplement format \d+\n/, '').replace(/^const thinkingLevelOverrides = .*\n/m, '').replace('        const fixedLevels = thinkingLevelOverrides[item.id];\n        if (fixedLevels) nextModel.thinkingLevelMap = Object.assign({}, fixedLevels);\n', '');
    await fsp.writeFile(target, oldSource);
    assert.equal(isTokenPlanExtensionOutdated(dir), true);

    const changed = await syncQwenTokenPlanModels(piModels, { directory: dir, env, fetchImpl, force: true });
    assert.equal(changed, true, 'the old supplement format is upgraded even with no missing models');
    assert.equal(isTokenPlanExtensionOutdated(dir), false);
    const source = await fsp.readFile(target, 'utf8');
    assert.ok(source.includes('deepseek-v4.1-flash-1214'));
    assert.ok(source.includes('glm-5.4'));
    assert.ok(source.includes('thinkingLevelOverrides'));
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});
