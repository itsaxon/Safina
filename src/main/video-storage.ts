import { randomUUID } from 'node:crypto';
import { createReadStream, promises as fs } from 'node:fs';
import { Readable } from 'node:stream';
import path from 'node:path';
import type { Library, VideoFile } from '../shared/video';

const mime: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg',
};
export function extensions(kind: VideoFile['kind'] | 'all') {
  return Object.keys(mime).filter(ext => kind === 'all' || mime[ext].startsWith(kind + '/'));
}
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
  const id = randomUUID() + '.' + ext;
  return { id, name, created: Date.now(), kind: mediaType(id).split('/')[0] as VideoFile['kind'] };
}

function readLibrary(json: string): Library {
  const data: Library = JSON.parse(json);
  if (!Array.isArray(data?.projects) || !Array.isArray(data.files) ||
    data.files.some(f => typeof f.name !== 'string' || !mediaType(f.id).startsWith(f.kind + '/')) ||
    data.projects.some(p => !p.id || typeof p.title !== 'string' || !Array.isArray(p.assets) ||
      !Array.isArray(p.episodes) || !p.episodes.length || p.episodes.some(e =>
        !e.id || typeof e.script !== 'string' || !Array.isArray(e.shots) || !Array.isArray(e.history)))) {
    throw Error('视频项目数据异常');
  }
  return data;
}

export class VideoStorage {
  readonly folder: string;
  readonly index: string;
  private writes = Promise.resolve();
  constructor(root: string) {
    this.folder = path.join(root, 'library');
    this.index = path.join(root, 'projects.json');
  }
  async ready() { await fs.mkdir(this.folder, { recursive: true }); }
  async load(): Promise<Library> {
    await this.writes;
    try { return readLibrary(await fs.readFile(this.index, 'utf8')); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { projects: [], files: [] };
      throw error;
    }
  }
  save(data: Library) {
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
  async import(files: string[], kind: VideoFile['kind'] | 'all') {
    await this.ready();
    const result: VideoFile[] = [];
    try {
      for (const file of files) {
        const item = newFile(path.basename(file), extension(file));
        if (kind !== 'all' && kind !== item.kind) throw Error('素材格式不匹配');
        if (!(await fs.stat(file)).isFile()) throw Error('请选择本地文件');
        await fs.copyFile(file, this.file(item.id), fs.constants.COPYFILE_EXCL);
        result.push(item);
      }
      return result;
    } catch (error) {
      await Promise.allSettled(result.map(f => fs.unlink(this.file(f.id))));
      throw error;
    }
  }
  // Media elements request individual ranges when seeking. Never buffer whole clips.
  async response(req: Request): Promise<Response> {
    try {
      const url = new URL(req.url);
      if (url.protocol !== 'safine-video:' || url.host !== 'library' || !['GET', 'HEAD'].includes(req.method)) {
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
