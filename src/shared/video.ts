import type { KeyState } from './types';

// `wan` is the historical internal id for 阿里云百炼 and is kept so existing
// takes stay readable; 阿里云百炼 Token Plan shares the Wan model over a
// separate endpoint and credential.
export const videoModels = {
  ark: { name: 'Seedance 2.0', id: 'doubao-seedance-2-0-260128', env: 'ARK_API_KEY' },
  wan: { name: 'HappyWan', id: 'happywan', env: 'DASHSCOPE_API_KEY' },
  'bailian-token-plan': { name: 'HappyWan', id: 'happywan', env: 'QWEN_TOKEN_PLAN_INDIVIDUAL_CN_API_KEY' },
} as const;
export type VideoProvider = keyof typeof videoModels;
export type VideoModelOption = { provider: VideoProvider; id: string; name: string };
/**
 * The active video provider: a remembered choice while it still has a key,
 * otherwise the first configured provider in catalog order.
 */
export function defaultVideoProvider(
  configured: readonly VideoProvider[],
  remembered?: VideoProvider | null,
): VideoProvider | undefined {
  return remembered && configured.includes(remembered) ? remembered : configured[0];
}
export const videoModelCatalog: readonly VideoModelOption[] = [
  { provider: 'ark', id: 'doubao-seedance-2-0-260128', name: 'Seedance 2.0' },
  { provider: 'wan', id: 'happywan', name: 'HappyWan' },
  { provider: 'bailian-token-plan', id: 'happywan', name: 'HappyWan' },
];
export function isValidVideoModel(provider: VideoProvider, model: string): boolean {
  return videoModelCatalog.some(entry => entry.provider === provider && entry.id === model);
}
export function videoModelName(provider: VideoProvider, model?: string): string {
  const hit = model ? videoModelCatalog.find(entry => entry.provider === provider && entry.id === model) : undefined;
  return hit?.name ?? videoModels[provider].name;
}
export const videoProviderNames: Record<VideoProvider, { zh: string; en: string }> = {
  ark: { zh: '火山方舟', en: 'Volcengine Ark' },
  wan: { zh: '阿里云百炼', en: 'Alibaba Cloud Bailian' },
  'bailian-token-plan': { zh: '阿里云百炼 Token Plan', en: 'Bailian Token Plan' },
};
// Provider spelling is significant on the wire.
export const resolutions: Record<VideoProvider, readonly string[]> = {
  ark: ['720p', '480p', '1080p'],
  wan: ['720P', '480P', '1080P'],
  'bailian-token-plan': ['720P', '480P', '1080P'],
};
export type Ratio = 'adaptive' | '21:9' | '16:9' | '4:3' | '1:1' | '3:4' | '9:16';
export const ratiosByProvider: Record<VideoProvider, readonly Ratio[]> = {
  ark: ['16:9', '9:16', '1:1'],
  wan: ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
  'bailian-token-plan': ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
};
export type VideoWorkspaceState = { stored: string; env: string; effective: string };
export type VideoMode = 'text' | 'first' | 'frames' | 'reference';
export type MovieRequest = {
  provider: VideoProvider; model?: string; ratio: Ratio; duration: number; prompt: string;
  references: string[]; mode: VideoMode; audio: boolean; resolution?: string;
};

// Files are addressed by opaque local IDs. No absolute paths or keys leave the main process.
export type VideoFile = { id: string; name: string; kind: 'image' | 'video' | 'audio'; created: number };
export type VideoTake = {
  id: string;
  createdAt: number;
  status: 'done' | 'failed';
  title: string;
  prompt: string;
  provider: VideoProvider;
  model?: string;
  ratio: Ratio;
  resolution: string;
  duration: number;
  audio: boolean;
  elapsedMs: number;
  reference?: VideoFile;
  references?: VideoFile[];
  file?: VideoFile;
  taskId?: string;
  error?: string;
};
export type VideoLibrary = { takes: VideoTake[] };
export const MAX_VIDEO_TAKES = 200;
export type VideoResult = { file: VideoFile; taskId: string };
export type VideoProgress = { id: string; percent: number; taskId?: string };

export type VideoApi = {
  load(): Promise<VideoLibrary>;
  save(library: VideoLibrary): Promise<void>;
  keys(provider?: VideoProvider, value?: string | null): Promise<KeyState<VideoProvider>>;
  workspace?(value?: string | null): Promise<VideoWorkspaceState>;
  pickImage(): Promise<VideoFile | null>;
  pickMedia?(): Promise<VideoFile[] | null>;
  saveCopy(id: string, name?: string): Promise<string | null>;
  generate(id: string, input: MovieRequest): Promise<VideoResult>;
  cancel(id: string): Promise<void>;
  onProgress(listener: (event: VideoProgress) => void): () => void;
};
export const videoChannels = {
  load: 'video:load', save: 'video:save', keys: 'video:keys', workspace: 'video:workspace', pickImage: 'video:pick-image',
  pickMedia: 'video:pick-media', saveCopy: 'video:save-copy', generate: 'video:generate',
  cancel: 'video:cancel', progress: 'video:progress',
} as const;
