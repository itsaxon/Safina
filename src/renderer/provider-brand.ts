// Provider ids come from pi's built-in catalog plus the image/video service ids.
// Each known id maps to the bundled brand mark; unknown or custom providers fall
// back to a generic icon.
export const PROVIDER_LOGOS = {
  'amazon-bedrock': 'bedrock',
  'ant-ling': 'ling',
  antdigital: 'antdigital',
  'anthropic': 'anthropic',
  ark: 'ark',
  'azure': 'azure',
  bailian: 'bailian',
  'bailian-token-plan': 'bailian',
  'baseten': 'baseten',
  'cerebras': 'cerebras',
  'cloudflare-ai-gateway': 'cloudflare',
  'cloudflare-workers-ai': 'cloudflare',
  'deepseek': 'deepseek',
  'fireworks': 'fireworks',
  'github-copilot': 'githubcopilot',
  'google': 'google',
  'google-vertex': 'vertex',
  'groq': 'groq',
  'huggingface': 'huggingface',
  'kimi-coding': 'kimi',
  'meta': 'meta',
  'minimax': 'minimax',
  'minimax-cn': 'minimax',
  'mistral': 'mistral',
  'moonshotai': 'moonshot',
  'moonshotai-cn': 'moonshot',
  'nvidia': 'nvidia',
  'openai': 'openai',
  'openai-codex': 'codex',
  'opencode': 'opencode',
  'opencode-go': 'opencode',
  'openrouter': 'openrouter',
  'qwen-token-plan': 'qwen',
  'qwen-token-plan-cn': 'qwen',
  'qwen-token-plan-individual': 'qwen',
  'qwen-token-plan-individual-cn': 'qwen',
  'radius': 'radius',
  'together': 'together',
  'typesafe': 'typesafe',
  'vercel-ai-gateway': 'vercel',
  wan: 'bailian',
  'xai': 'xai',
  'xiaomi': 'xiaomi',
  'xiaomi-token-plan-ams': 'xiaomi',
  'xiaomi-token-plan-cn': 'xiaomi',
  'xiaomi-token-plan-sgp': 'xiaomi',
  'zai': 'zai',
  'zai-coding-cn': 'zai',
} as const;

export type ProviderLogoKey = (typeof PROVIDER_LOGOS)[keyof typeof PROVIDER_LOGOS];

const logos = new Map<string, ProviderLogoKey>(
  Object.entries(PROVIDER_LOGOS) as Array<[string, ProviderLogoKey]>,
);

export function providerLogoKey(providerId: string): ProviderLogoKey | undefined {
  return logos.get(providerId.trim().toLowerCase());
}
