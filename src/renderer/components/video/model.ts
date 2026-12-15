import { resolutions, videoModels, type VideoProvider } from '@shared/video';

export const VIDEO_PROVIDER_KEY = 'safine:video-provider';
export const VIDEO_PROVIDER_EVENT = 'safine:video-provider';
export const VIDEO_KEYS_EVENT = 'safine:video-keys';
export const providers = Object.keys(videoModels) as VideoProvider[];
export const ratios = ['16:9', '9:16', '1:1'] as const;
export const durations = [5, 8, 10] as const;
export const mediaUrl = (id: string) => 'safine-video://library/' + encodeURIComponent(id);

export function selectedProvider(): VideoProvider {
  try {
    const value = localStorage.getItem(VIDEO_PROVIDER_KEY);
    return value && Object.hasOwn(videoModels, value) ? value as VideoProvider : 'ark';
  } catch {
    return 'ark';
  }
}

export function rememberProvider(provider: VideoProvider): void {
  try { localStorage.setItem(VIDEO_PROVIDER_KEY, provider); } catch { /* storage may be unavailable */ }
  window.dispatchEvent(new Event(VIDEO_PROVIDER_EVENT));
}

export function providerName(provider: VideoProvider, zh: boolean): string {
  if (provider === 'ark') return zh ? '火山方舟' : 'Volcengine';
  if (provider === 'wan') return zh ? '阿里云百炼' : 'Alibaba Cloud';
  return 'MiniMax';
}

export function resolutionOptions(provider: VideoProvider): string[] {
  return [...resolutions[provider]];
}

export function resolutionLabel(value: string): string {
  return value.toUpperCase();
}

export function promptLimit(provider: VideoProvider): number {
  return provider === 'minimax' ? 7000 : 20000;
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
