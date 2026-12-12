// Gateways can serve multiple model families. Prefer the model itself over
// the provider prefix (for example, Qwen Token Plan also serves DeepSeek).
const modelFamilies = [
  ['deepseek', /\bdeep[-_ ]?seek|深度求索/],
  ['claude', /\bclaude/],
  ['gemini', /\bgemini/],
  ['qwen', /\b(qwen|qwq|qvq)|千问/],
  ['glm', /\b(chat)?glm|智谱/],
  ['kimi', /\b(kimi|moonshot)/],
  ['minimax', /\bmini[-_ ]?max/],
  ['grok', /\bgrok/],
  ['meta', /\bllama/],
  ['mistral', /\b(mistral|mixtral|codestral|devstral|ministral|pixtral)/],
  ['openai', /\b((chat)?gpt|codex|o[134]\b)/],
] as const;

export type ModelBrand = (typeof modelFamilies)[number][0];

const providerBrands = new Map<string, ModelBrand>([
  ['openai', 'openai'], ['openai-codex', 'openai'], ['azure-openai', 'openai'],
  ['anthropic', 'claude'], ['google', 'gemini'], ['google-vertex', 'gemini'],
  ['z.ai', 'glm'], ['zai', 'glm'], ['zhipu', 'glm'], ['zhipuai', 'glm'],
  ['xai', 'grok'], ['x-ai', 'grok'], ['meta', 'meta'],
]);

function family(value: string) {
  const normalized = value.toLowerCase().replaceAll('_', '-');
  return modelFamilies.find(([, pattern]) => pattern.test(normalized))?.[0];
}

export function modelBrand(provider = '', id = '', name = ''): ModelBrand | undefined {
  const parts = id.toLowerCase().split('/');
  const model = parts.pop()!;
  const vendor = parts.at(-1);
  const key = provider.toLowerCase();
  return family(model) ?? family(name)
    ?? (vendor ? family(vendor) ?? providerBrands.get(vendor) : undefined)
    ?? providerBrands.get(key) ?? family(key);
}
