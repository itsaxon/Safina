/**
 * Loaded by pi's --extension, including from the standalone .cjs packaged next
 * to app.asar. No imports, credentials, network requests or persistent writes.
 * See docs/MODEL-THINKING.md for the API contracts behind these corrections.
 */
type Model = {
  provider: string;
  id: string;
  api: string;
  baseUrl: string;
  reasoning: boolean;
  thinkingLevels?: string[];
  thinkingLevelMap?: Record<string, string | null>;
  safinaThinkingPatched?: boolean;
  compat?: { thinkingFormat?: string; supportsReasoningEffort?: boolean };
};

type Context = { modelRegistry: { getAvailable(): Model[] }; model?: Model };
type Extension = { on(name: 'session_start', listener: (event: unknown, context: Context) => void): void };
const levels = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const endpoints = new Map([
  ['qwen-token-plan-cn', 'https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1'],
  ['qwen-token-plan-individual-cn', 'https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1'],
  ['qwen-token-plan', 'https://token-plan.maas.qwencloudapi.com/compatible-mode/v1'],
  ['qwen-token-plan-individual', 'https://token-plan.maas.qwencloudapi.com/compatible-mode/v1'],
]);

function correct(model: Model) {
  if (!model.reasoning || model.thinkingLevels || !Object.isExtensible(model)) return;
  // Only match the exact bundled pi schemas. Never replace a custom mapping
  // or transfer a model's behavior to another provider with the same id.
  const map = model.thinkingLevelMap;
  if (model.provider === 'openai' && model.api === 'openai-responses' &&
      model.baseUrl === 'https://api.openai.com/v1' && model.id === 'gpt-5.3-codex' &&
      map && Object.keys(map).length === levels.length && map.off === 'none' &&
      map.minimal === null && map.max === null && map.low === 'low' && map.medium === 'medium' &&
      map.high === 'high' && map.xhigh === 'xhigh') {
    model.safinaThinkingPatched = true;
    model.thinkingLevelMap = { ...map, off: null };
    return;
  }
  if (model.api !== 'openai-completions' || !endpoints.has(model.provider) ||
      endpoints.get(model.provider) !== model.baseUrl || model.compat?.thinkingFormat !== 'qwen') return;
  if (!map && model.compat.supportsReasoningEffort === false) {
    if (model.id === 'qwen3.6-flash') {
      model.compat = { ...model.compat, supportsReasoningEffort: true };
      model.safinaThinkingPatched = true;
      model.thinkingLevelMap = {
        off: 'none', minimal: null, low: 'low', medium: 'medium', high: null, xhigh: 'xhigh', max: null,
      };
    } else if (model.id === 'kimi-k2.7-code') {
      model.safinaThinkingPatched = true;
      // Thinking is mandatory. pi uses a non-off level to send enable_thinking=true.
      model.thinkingLevelMap = {
        off: null, minimal: null, low: null, medium: 'medium', high: null, xhigh: null, max: null,
      };
    }
    return;
  }
  if (!map || model.compat.supportsReasoningEffort !== true) return;
  // pi 1.10 ships these snapshots/supplements with a stale vision-style map
  // (low/medium/xhigh, or a clone of glm-5.2). Their documented choices are
  // low, high and max. Match only the official Token Plan endpoint above.
  if (model.id === 'glm-5.4' || model.id === 'glm-5.3' || model.id === 'deepseek-v4.1-flash-1214') {
    model.safinaThinkingPatched = true;
    model.thinkingLevelMap = {
      off: model.id === 'deepseek-v4.1-flash-1214' ? 'none' : null,
      minimal: null, low: 'low', medium: null, high: 'high', xhigh: null, max: 'max',
    };
    return;
  }
  if (model.id === 'glm-5.1' && Object.keys(map).length === 6 && map.off === undefined &&
      map.minimal === null && map.low === null && map.medium === null && map.high === 'high' &&
      map.xhigh === null && map.max === 'max') {
    // The GLM-specific guide rejects max for this version. Use xhigh.
    model.safinaThinkingPatched = true;
    model.thinkingLevelMap = { ...map, off: 'none', xhigh: 'xhigh', max: null };
    return;
  }
  if (map.off !== null || Object.keys(map).length !== levels.length) return;
  let enabled: string[] | undefined;
  if (['deepseek-v4.1-flash', 'deepseek-v4.1-flash-1017', 'deepseek-v4.1-flash-1214', 'deepseek-v4-flash-0731',
    'deepseek-v4-pro-0813'].includes(model.id)) enabled = ['low', 'high', 'max'];
  if (['deepseek-v4-pro', 'glm-5.2'].includes(model.id)) enabled = ['high', 'max'];
  if (['qwen3.8-max', 'qwen3.8-flash'].includes(model.id)) enabled = ['low', 'medium', 'xhigh'];
  if (model.id === 'kimi-k3.1-pro') enabled = ['low', 'medium', 'high', 'max'];
  if (enabled && levels.every(level => map[level] === (enabled.includes(level) ? level : null))) {
    // pi's own adapter can now emit enable_thinking:false.
    model.safinaThinkingPatched = true;
    model.thinkingLevelMap = { ...map, off: 'none' };
  }
}

function piThinking(pi: Extension): void {
  pi.on('session_start', (_event, ctx) => {
    const models = new Set(ctx.modelRegistry.getAvailable());
    if (ctx.model) models.add(ctx.model);
    for (const model of models) correct(model);
  });
}

export = piThinking;
