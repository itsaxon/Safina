import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { PROVIDER_LOGOS, providerLogoKey } from '../src/renderer/provider-brand';

const PI_PROVIDER_IDS = [
  'amazon-bedrock', 'ant-ling', 'anthropic', 'azure', 'baseten', 'cerebras',
  'cloudflare-ai-gateway', 'cloudflare-workers-ai', 'deepseek', 'fireworks',
  'github-copilot', 'google', 'google-vertex', 'groq', 'huggingface',
  'kimi-coding', 'meta', 'minimax', 'minimax-cn', 'mistral', 'moonshotai',
  'moonshotai-cn', 'nvidia', 'openai', 'openai-codex', 'opencode', 'opencode-go',
  'openrouter', 'qwen-token-plan', 'qwen-token-plan-cn',
  'qwen-token-plan-individual', 'qwen-token-plan-individual-cn', 'radius',
  'together', 'typesafe', 'vercel-ai-gateway', 'xai', 'xiaomi',
  'xiaomi-token-plan-ams', 'xiaomi-token-plan-cn', 'xiaomi-token-plan-sgp',
  'zai', 'zai-coding-cn',
];

test('every built-in pi provider has a bundled brand mark', () => {
  const assetDir = path.resolve(__dirname, '../../src/renderer/assets/providers');
  const files = new Set(fs.readdirSync(assetDir));
  const hasAsset = (key: string) => files.has(`${key}.svg`) ||
    (files.has(`${key}-light.svg`) && files.has(`${key}-dark.svg`));
  for (const id of PI_PROVIDER_IDS) {
    const key = providerLogoKey(id);
    assert.ok(key, `missing provider logo mapping: ${id}`);
    assert.ok(hasAsset(key), `missing bundled provider icon: ${key}.svg`);
  }
  for (const key of Object.values(PROVIDER_LOGOS)) {
    assert.ok(hasAsset(key), `missing bundled provider icon: ${key}.svg`);
  }
  for (const file of files) {
    if (!file.endsWith('.svg')) continue;
    const svg = fs.readFileSync(path.join(assetDir, file), 'utf8');
    assert.match(svg, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/, `provider icon missing SVG xmlns: ${file}`);
  }
});

test('provider logo lookup normalizes ids and ignores unknown custom ids', () => {
  assert.equal(providerLogoKey(' DeepSeek '), 'deepseek');
  assert.equal(providerLogoKey('Qwen-Token-Plan-Individual-CN'), 'qwen');
  assert.equal(providerLogoKey('github-copilot'), 'githubcopilot');
  assert.equal(providerLogoKey('ark'), 'ark');
  assert.equal(providerLogoKey('wan'), 'bailian');
  assert.equal(providerLogoKey('minimax'), 'minimax');
  assert.equal(providerLogoKey('local-gateway'), undefined);
  assert.equal(providerLogoKey('unknown'), undefined);
});
