import type { KeyState } from './types';

export const videoModels = {
  ark: { name: 'Seedance 2.0', id: 'doubao-seedance-2-0-260128', env: 'ARK_API_KEY' },
  wan: { name: 'Wan 3.0', id: 'wan3.0-video', env: 'DASHSCOPE_API_KEY' },
  minimax: { name: 'MiniMax H3', id: 'MiniMax-H3', env: 'MINIMAX_API_KEY' },
} as const;
export type VideoProvider = keyof typeof videoModels;
// Provider spelling is significant on the wire. First entry is the studio default.
export const resolutions: Record<VideoProvider, readonly string[]> = {
  ark: ['720p', '480p', '1080p'], wan: ['720P', '480P', '1080P'], minimax: ['768P', '2K'],
};
export type Ratio = '16:9' | '9:16' | '1:1';
export type AssetKind = 'character' | 'scene' | 'prop';
export type VideoMode = 'text' | 'first' | 'frames' | 'reference';
export type WriterAction = 'rewrite' | 'extract' | 'storyboard' | 'prompts' | 'plan';
export type AssetDraft = { name: string; kind: AssetKind; prompt: string };
export type ShotDraft = { description: string; prompt: string; subtitle: string; duration: number };
export type WriterInput = {
  action: WriterAction; text: string; style: string; language: string; instruction: string;
  model?: string; assets: AssetDraft[]; shots: ShotDraft[];
};
export type WriterResult = { script?: string; assets?: AssetDraft[]; shots?: Array<ShotDraft & { assets: string[] }> };

// Files are addressed by opaque local IDs. No absolute paths or keys are stored in projects.
export type VideoFile = { id: string; name: string; kind: 'image' | 'video' | 'audio'; created: number };
export type Asset = AssetDraft & { id: string; image?: string; versions: string[]; voice?: string };
export type MovieRequest = {
  provider: VideoProvider; ratio: Ratio; duration: number; prompt: string;
  references: string[]; mode: VideoMode; audio: boolean; resolution?: string;
};
export type Shot = ShotDraft & {
  id: string; assets: string[]; frames: string[]; versions: string[]; clip?: string;
  start: number; muted: boolean; voice?: string; mode: VideoMode;
  failed?: boolean;
  pending?: { taskId: string; request: MovieRequest };
};
export type Episode = {
  id: string; title: string; source: string; script: string;
  history: Array<{ at: number; script: string; shots: Shot[] }>;
  shots: Shot[]; music?: string; completed?: boolean;
};
export type Drama = {
  id: string; title: string; ratio: Ratio; style: string; language: string;
  assets: Asset[]; episodes: Episode[]; updated: number;
};
export type Library = { projects: Drama[]; files: VideoFile[] };
export type Cut = { path: string; start: number; duration: number; muted: boolean; subtitle: string; voice?: string };
export type RenderRequest = {
  title: string; ratio: Ratio; clips: Cut[]; music?: string; subtitles: boolean;
  format: 'srt' | 'ass' | 'mp4' | 'jianying';
};
export type VideoJob =
  | { kind: 'write'; input: WriterInput }
  | { kind: 'image'; prompt: string; ratio: Ratio; references: string[] }
  | { kind: 'movie'; input: MovieRequest; taskId?: string }
  | { kind: 'render'; input: RenderRequest };
export type JobResult = { text?: WriterResult; file?: VideoFile; saved?: boolean };
export type VideoProgress = { id: string; percent: number; taskId?: string };
export type VideoApi = {
  load(): Promise<Library>;
  save(library: Library): Promise<void>;
  keys(provider?: VideoProvider, value?: string | null): Promise<KeyState<VideoProvider>>;
  importMedia(kind: VideoFile['kind'] | 'all'): Promise<VideoFile[]>;
  importText(): Promise<string | null>;
  reveal(id: string): Promise<void>;
  run(id: string, job: VideoJob): Promise<JobResult>;
  cancel(id: string): Promise<void>;
  onProgress(listener: (event: VideoProgress) => void): () => void;
};
export const videoChannels = {
  load: 'drama:load', save: 'drama:save', run: 'drama:run', cancel: 'drama:cancel',
  importMedia: 'drama:import', importText: 'drama:text', reveal: 'drama:reveal',
  keys: 'drama:keys', progress: 'drama:progress',
} as const;
