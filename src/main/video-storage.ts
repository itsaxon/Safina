import { randomUUID } from 'node:crypto';
import { createReadStream, promises as fs } from 'node:fs';
import { Readable } from 'node:stream';
import path from 'node:path';
import {
  MAX_VIDEO_TAKES, resolutions, videoModels,
  type Ratio, type VideoFile, type VideoLibrary, type VideoProvider, type VideoTake,
} from '../shared/video';

const mime: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac',
};
const imageExtensions = Object.keys(mime).filter(ext => mime[ext].startsWith('image/'));
export const mediaFileExtensions = Object.keys(mime);
const ratios = new Set<Ratio>(['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16']);
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const extension = (file: string) => path.extname(file).slice(1).toLowerCase();

export function mediaType(id: string) {
  if (typeof id !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.[a-z0-9]+$/i.test(id)) {
    throw Error('无效的素材');
  }
  const ext = extension(id);
  if (!Object.hasOwn(mime, ext)) throw Error('无效的素材');
  return mime[ext];
}

export function newFile(name: string, ext: string): VideoFile {
  const normalized = ext.toLowerCase();
  if (!Object.hasOwn(mime, normalized)) throw Error('不支持的素材格式');
  const kind = mime[normalized].split('/')[0] as VideoFile['kind'];
  return { id: randomUUID() + '.' + normalized, name, created: Date.now(), kind };
}

export const imageFileExtensions = imageExtensions;

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown, label: string, max: number, required = true) {
  if (typeof value !== 'string' || value.length > max || [...value].length > max || (required && !value.trim())) {
    throw Error(label + '无效');
  }
  return value;
}

function media(value: unknown, kind: VideoFile['kind']): VideoFile {
  if (!record(value) || typeof value.id !== 'string' || typeof value.name !== 'string' ||
    typeof value.created !== 'number' || !Number.isFinite(value.created) || value.created < 0 ||
    value.kind !== kind || keyLength(value.name) > 255) {
    throw Error('视频记录中的素材无效');
  }
  if (!mediaType(value.id).startsWith(kind + '/')) throw Error('视频记录中的素材格式不匹配');
  return value as unknown as VideoFile;
}
const keyLength = (value: string) => [...value].length;

function take(value: unknown, providers: Set<string>): VideoTake {
  if (!record(value)) throw Error('视频记录无效');
  if (typeof value.id !== 'string' || !uuid.test(value.id)) throw Error('视频记录 ID 无效');
  const provider = value.provider;
  if (typeof provider !== 'string' || !providers.has(provider)) throw Error('视频供应商无效');
  if (typeof value.ratio !== 'string' || !ratios.has(value.ratio as Ratio)) throw Error('视频画幅无效');
  const resolution = text(value.resolution, '分辨率', 16);
  if (!resolutions[provider as VideoProvider].includes(resolution)) throw Error('视频分辨率无效');
  if (!Number.isInteger(value.duration) || (value.duration as number) < 2 || (value.duration as number) > 30) {
    throw Error('视频时长无效');
  }
  if (typeof value.audio !== 'boolean' || typeof value.createdAt !== 'number' ||
    !Number.isFinite(value.createdAt) || value.createdAt < 0 ||
    typeof value.elapsedMs !== 'number' || !Number.isFinite(value.elapsedMs) || value.elapsedMs < 0) {
    throw Error('视频记录无效');
  }
  if (value.status !== 'done' && value.status !== 'failed') throw Error('视频状态无效');
  const title = text(value.title, '标题', 160);
  const prompt = text(value.prompt, '提示词', 20000);
  const reference = value.reference === undefined ? undefined : media(value.reference, 'image');
  if (value.taskId !== undefined) text(value.taskId, '任务 ID', 256);
  let file: VideoFile | undefined;
  let error: string | undefined;
  if (value.status === 'done') {
    if (value.error !== undefined) throw Error('视频记录无效');
    file = media(value.file, 'video');
  } else {
    if (value.file !== undefined) throw Error('视频记录无效');
    error = text(value.error, '失败信息', 1000);
  }
  return {
    id: value.id,
    createdAt: value.createdAt as number,
    status: value.status,
    title,
    prompt,
    provider: provider as VideoProvider,
    ratio: value.ratio as Ratio,
    resolution,
    duration: value.duration as number,
    audio: value.audio,
    elapsedMs: value.elapsedMs,
    ...(reference ? { reference } : {}),
    ...(file ? { file } : {}),
    ...(value.taskId !== undefined ? { taskId: value.taskId as string } : {}),
    ...(error ? { error } : {}),
  };
}

// MiniMax video support was removed. Libraries written by older versions may
// still contain those takes; skip them on read rather than invalidating every
// other take in the file. New saves only accept the current providers.
const REMOVED_PROVIDERS = new Set(['minimax']);

function readLibrary(json: string, allowRemoved = false): VideoLibrary {
  let data: unknown;
  try { data = JSON.parse(json); } catch { throw Error('视频记录数据异常'); }
  if (!record(data) || !Array.isArray(data.takes) || data.takes.length > MAX_VIDEO_TAKES) {
    throw Error('视频记录数据异常');
  }
  const providers = new Set(Object.keys(videoModels));
  const ids = new Set<string>();
  const entries = allowRemoved
    ? data.takes.filter(item => !(record(item) && typeof item.provider === 'string'
      && REMOVED_PROVIDERS.has(item.provider)))
    : data.takes;
  const takes = entries.map(item => {
    const value = take(item, providers);
    if (ids.has(value.id)) throw Error('视频记录 ID 重复');
    ids.add(value.id);
    return value;
  });
  return { takes };
}

export class VideoStorage {
  readonly folder: string;
  readonly index: string;
  private writes = Promise.resolve();
  constructor(root: string) {
    this.folder = path.join(root, 'library');
    this.index = path.join(root, 'studio.json');
  }
  async ready() { await fs.mkdir(this.folder, { recursive: true }); }
  async load(): Promise<VideoLibrary> {
    await this.writes;
    try { return readLibrary(await fs.readFile(this.index, 'utf8'), true); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { takes: [] };
      throw error;
    }
  }
  save(data: VideoLibrary) {
    const json = JSON.stringify(data);
    readLibrary(json);
    const job = this.writes.then(async () => {
      await this.ready();
      const tmp = this.index + '.' + randomUUID();
      try {
        await fs.writeFile(tmp, json, { flag: 'wx', mode: 0o600 });
        await fs.rename(tmp, this.index);
      } finally { await fs.unlink(tmp).catch(() => undefined); }
    });
    this.writes = job.catch(() => undefined);
    return job;
  }
  flush() { return this.writes; }
  file(id: string, kind?: VideoFile['kind']) {
    const type = mediaType(id);
    if (kind && !type.startsWith(kind + '/')) throw Error('素材格式不匹配');
    return path.join(this.folder, id);
  }
  async existing(id: string, kind?: VideoFile['kind']) {
    const file = this.file(id, kind);
    if (!(await fs.lstat(file)).isFile()) throw Error('素材不可用');
    return file;
  }
  async importMedia(source: string) {
    await this.ready();
    if (typeof source !== 'string' || !path.isAbsolute(source)) throw Error('请选择本地参考媒体');
    const ext = extension(source);
    if (!Object.hasOwn(mime, ext)) throw Error('参考媒体仅支持图片（PNG/JPEG/WebP）、视频（MP4/MOV/WebM）或音频（MP3/WAV/M4A/AAC）');
    if (!(await fs.stat(source)).isFile()) throw Error('请选择本地参考媒体');
    const item = newFile(path.basename(source), ext);
    try {
      await fs.copyFile(source, this.file(item.id), fs.constants.COPYFILE_EXCL);
    } catch {
      await fs.rm(this.file(item.id), { force: true }).catch(() => undefined);
      throw Error('导入参考媒体失败');
    }
    return item;
  }
  async importImage(source: string) {
    await this.ready();
    if (typeof source !== 'string' || !path.isAbsolute(source)) throw Error('请选择本地图片');
    const ext = extension(source);
    if (!imageExtensions.includes(ext)) throw Error('首帧仅支持 PNG、JPEG 或 WebP');
    if (!(await fs.stat(source)).isFile()) throw Error('请选择本地图片');
    const item = newFile(path.basename(source), ext);
    try {
      await fs.copyFile(source, this.file(item.id), fs.constants.COPYFILE_EXCL);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      throw Error('首帧导入失败，请重试');
    }
    return item;
  }
  // Media elements request individual ranges when seeking. Never buffer whole clips.
  async response(req: Request): Promise<Response> {
    try {
      const url = new URL(req.url);
      if (url.protocol !== 'safina-video:' || url.host !== 'library' || !['GET', 'HEAD'].includes(req.method)) {
        return new Response(null, { status: 403 });
      }
      const id = url.pathname.slice(1);
      const file = await this.existing(id);
      const { size } = await fs.stat(file);
      const headers = new Headers({
        'Content-Type': mediaType(id), 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'",
      });
      const range = req.headers.get('range');
      let start = 0, end = size - 1;
      if (range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range);
        if (match?.[1]) {
          start = Number(match[1]);
          if (match[2]) end = Math.min(Number(match[2]), end);
        } else if (match?.[2]) start = Math.max(0, size - Number(match[2]));
        else start = size;
        if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
        headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
      }
      headers.set('Content-Length', String(end - start + 1));
      const body = req.method === 'HEAD' || !size ? null :
        Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream<Uint8Array>;
      return new Response(body, { status: range ? 206 : 200, headers });
    } catch { return new Response(null, { status: 404 }); }
  }
}
