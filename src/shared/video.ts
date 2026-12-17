import type { KeyState } from './types';

// `wan` is the historical internal id for 阿里云百炼 and is kept so existing
// takes stay readable; 阿里云百炼 Token Plan shares the Wan model over a
// separate endpoint and credential.
export const videoModels = {
  ark: { name: 'Seedance 2.0', id: 'doubao-seedance-2-0-260128', env: 'ARK_API_KEY' },
  wan: { name: 'Wan 3.0', id: 'wan3.0-video', env: 'DASHSCOPE_API_KEY' },
  'bailian-token-plan': { name: 'Wan 3.0', id: 'wan3.0-video', env: 'BAILIAN_TOKEN_PLAN_API_KEY' },
} as const;
export type VideoProvider = keyof typeof videoModels;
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
export type Ratio = '16:9' | '9:16' | '1:1';
export type VideoMode = 'text' | 'first' | 'frames' | 'reference';
export type MovieRequest = {
  provider: VideoProvider; ratio: Ratio; duration: number; prompt: string;
  references: string[]; mode: VideoMode; audio: boolean; resolution?: string;
};

// Files are addressed by opaque local IDs. No absolute paths or keys leave the main process.
export type VideoFile = { id: string; name: string; kind: 'image' | 'video'; created: number };
export type VideoTake = {
  id: string;
  createdAt: number;
  status: 'done' | 'failed';
  title: string;
  prompt: string;
  provider: VideoProvider;
  ratio: Ratio;
  resolution: string;
  duration: number;
  audio: boolean;
  elapsedMs: number;
  reference?: VideoFile;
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
  pickImage(): Promise<VideoFile | null>;
  saveCopy(id: string, name?: string): Promise<string | null>;
  generate(id: string, input: MovieRequest): Promise<VideoResult>;
  cancel(id: string): Promise<void>;
  onProgress(listener: (event: VideoProgress) => void): () => void;
};
export const videoChannels = {
  load: 'video:load', save: 'video:save', keys: 'video:keys', pickImage: 'video:pick-image',
  saveCopy: 'video:save-copy', generate: 'video:generate',
  cancel: 'video:cancel', progress: 'video:progress',
} as const;
