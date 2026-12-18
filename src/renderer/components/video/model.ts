import {
  isValidVideoModel, ratiosByProvider, resolutions, videoModels, videoProviderNames,
  type Ratio, type VideoProvider,
} from '@shared/video';

export const VIDEO_PROVIDER_KEY = 'safina:video-provider';
export const VIDEO_MODEL_KEY = 'safina:video-model';
export const VIDEO_PROVIDER_EVENT = 'safina:video-provider';
export const VIDEO_KEYS_EVENT = 'safina:video-keys';
export const providers = Object.keys(videoModels) as VideoProvider[];
export const ratios = ['16:9', '9:16', '1:1'] as const;
export const durations = [5, 8, 10] as const;
export const isHappyWan = (provider: VideoProvider) => provider === 'wan' || provider === 'bailian-token-plan';
export function ratioOptions(provider: VideoProvider): readonly Ratio[] {
  return ratiosByProvider[provider];
}
export const mediaUrl = (id: string) => 'safina-video://library/' + encodeURIComponent(id);

export function rememberedProvider(): VideoProvider | undefined {
  try {
    const value = localStorage.getItem(VIDEO_PROVIDER_KEY);
    return value && Object.hasOwn(videoModels, value) ? value as VideoProvider : undefined;
  } catch {
    return undefined;
  }
}

export function selectedProvider(): VideoProvider {
  return rememberedProvider() ?? 'ark';
}

export function rememberProvider(provider: VideoProvider): void {
  try { localStorage.setItem(VIDEO_PROVIDER_KEY, provider); } catch { /* storage may be unavailable */ }
  window.dispatchEvent(new Event(VIDEO_PROVIDER_EVENT));
}

export function selectedModel(provider: VideoProvider): string {
  try {
    const value = localStorage.getItem(VIDEO_MODEL_KEY);
    if (value && isValidVideoModel(provider, value)) return value;
  } catch { /* storage may be unavailable */ }
  return videoModels[provider].id;
}

export function rememberModel(model: string): void {
  try { localStorage.setItem(VIDEO_MODEL_KEY, model); } catch { /* storage may be unavailable */ }
}

export function providerName(provider: VideoProvider, zh: boolean): string {
  const names = videoProviderNames[provider];
  return zh ? names.zh : names.en;
}

export function resolutionOptions(provider: VideoProvider): string[] {
  return [...resolutions[provider]];
}

export function resolutionLabel(value: string): string {
  return value.toUpperCase();
}

export function promptLimit(_provider: VideoProvider): number {
  return 20000;
}

export function estimateVideoCost(
  provider: VideoProvider,
  resolution: string,
  duration: number,
  audio: boolean,
  zh: boolean,
): string {
  if (provider === 'bailian-token-plan') return zh ? '套餐内' : 'Included';
  if (duration < 0) return zh ? '按实计费' : 'Auto';
  const res = resolution.toUpperCase();
  const perSec = provider === 'ark'
    ? (res === '1080P' ? 1.2 : res === '480P' ? 0.36 : 0.6)
    : (res === '1080P' ? 1.0 : res === '480P' ? 0.3 : 0.5);
  const audioFactor = audio ? 1 : 0.8;
  const total = perSec * duration * audioFactor;
  return '¥' + total.toFixed(2);
}

export function deriveTitle(prompt: string, zh: boolean): string {
  const clean = prompt.replace(/\s+/g, ' ').trim();
  if (!clean) return zh ? '新生成' : 'New take';
  const clause = (clean.split(/[，。；,.!?！？\n]/)[0] || clean).trim();
  const max = zh ? 12 : 38;
  return clause.length > max ? clause.slice(0, max).trimEnd() + '…' : clause;
}

export function formatElapsed(ms: number): string {
  const seconds = Math.max(0, ms) / 1000;
  if (seconds < 60) return seconds.toFixed(1) + 's';
  const minutes = Math.floor(seconds / 60);
  const rest = Math.floor(seconds % 60);
  return minutes + 'm ' + String(rest).padStart(2, '0') + 's';
}

export function formatTakeTime(createdAt: number, zh: boolean, now = Date.now()): string {
  const date = new Date(createdAt);
  const today = new Date(now);
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const day = 86400000;
  const time = String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
  if (createdAt >= start) return (zh ? '今天 ' : 'Today ') + time;
  if (createdAt >= start - day) return (zh ? '昨天 ' : 'Yesterday ') + time;
  if (zh) return (date.getMonth() + 1) + '月' + date.getDate() + '日 ' + time;
  return date.toLocaleString('en-US', { month: 'short', day: 'numeric' }) + ', ' + time;
}
