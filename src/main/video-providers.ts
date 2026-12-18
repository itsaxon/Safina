import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { isValidVideoModel, ratiosByProvider, resolutions, type MovieRequest, type VideoMode, type VideoProvider } from '../shared/video';

// The caller resolves authorized media IDs to local paths only for submission.
// Retrieving an existing task never reopens inputs or submits a second job.
export type VideoRequest = Omit<MovieRequest, 'mode' | 'audio'> & {
  model: string; mode?: VideoMode; audio?: boolean; workspaceId?: string;
};

export class VideoProviderError extends Error {
  constructor(message: string, readonly retryable = false) {
    super(message);
    this.name = 'VideoProviderError';
  }
}

const MB = 1024 * 1024;
const MAX_VIDEO = 512 * MB;
// 阿里云百炼 and 阿里云百炼 Token Plan both serve HappyWan over the DashScope
// video-synthesis API; only the endpoint and credential differ.
const dashscopeSpec = {
  seconds: [2, 45], images: 50, videos: 10, audios: 10, maxMedia: 70, side: [240, 8000], aspect: 8, hosts: ['aliyuncs.com', 'alicdn.com'],
};
const specs = {
  ark: { seconds: [4, 15], images: 9, videos: 0, audios: 0, maxMedia: 9, side: [300, 6000], aspect: 2.5, hosts: ['volces.com', 'volccdn.com', 'byteimg.com'] },
  wan: dashscopeSpec,
  'bailian-token-plan': dashscopeSpec,
} as const;

const dashscope = (provider: VideoProvider) => provider === 'wan' || provider === 'bailian-token-plan';

function ensure(ok: unknown, message: string): asserts ok {
  if (!ok) throw new VideoProviderError(message);
}

function aborted() {
  return new DOMException('视频任务已停止', 'AbortError');
}

function task(value: unknown): string {
  ensure(typeof value === 'string' && /^[a-zA-Z0-9_-]{1,192}$/.test(value), '视频任务 ID 无效');
  return value;
}

export function normalizeWorkspaceId(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  const stripped = trimmed
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .replace(/\.cn-beijing\.maas\.aliyuncs\.com$/i, '');
  return stripped;
}

function routes(provider: VideoProvider, key: string, workspaceOverride?: string) {
  ensure(Object.hasOwn(specs, provider), '不支持此视频供应商');
  ensure(typeof key === 'string' && /^[!-~]{1,4096}$/.test(key), '请在设置中配置视频 API 密钥');
  if (provider === 'bailian-token-plan') {
    // Same region as the image studio's Token Plan provider.
    const base = 'https://token-plan.cn-beijing.maas.aliyuncs.com/api/v1';
    return { create: base + '/services/aigc/video-generation/video-synthesis', query: base + '/tasks/' };
  }
  if (provider === 'wan') {
    const workspace = normalizeWorkspaceId(workspaceOverride || process.env.DASHSCOPE_WORKSPACE_ID);
    ensure(!workspace || /^[a-zA-Z0-9-]{1,63}$/.test(workspace), '百炼业务空间 ID 无效');
    const host = workspace ? workspace + '.cn-beijing.maas.aliyuncs.com' : 'dashscope.aliyuncs.com';
    const base = 'https://' + host + '/api/v1';
    return { create: base + '/services/aigc/video-generation/video-synthesis', query: base + '/tasks/' };
  }
  const create = 'https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks';
  return { create, query: create + '/' };
}

// Check signatures and intrinsic size, not an extension or renderer-supplied MIME.
function imageInfo(data: Buffer) {
  if (data.length < 32) return;
  if (data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) && data.toString('ascii', 12, 16) === 'IHDR') {
    return { type: 'png', width: data.readUInt32BE(16), height: data.readUInt32BE(20), alpha: [4, 6].includes(data[25]) };
  }
  if (data.readUInt16BE(0) === 0xffd8) {
    for (let i = 2; i + 9 < data.length && data[i] === 0xff;) {
      const marker = data[i + 1];
      if (marker === 0xff) { i++; continue; }
      if (marker === 0xda || marker === 0xd9) break;
      const size = data.readUInt16BE(i + 2);
      if (size < 2 || i + size + 2 > data.length) break;
      if (marker >= 0xc0 && marker < 0xd0 && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { type: 'jpeg', width: data.readUInt16BE(i + 7), height: data.readUInt16BE(i + 5) };
      }
      i += 2 + size;
    }
  }
  if (data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP') {
    switch (data.toString('ascii', 12, 16)) {
      case 'VP8X': return { type: 'webp', width: 1 + data.readUIntLE(24, 3), height: 1 + data.readUIntLE(27, 3) };
      case 'VP8 ': return { type: 'webp', width: data.readUInt16LE(26) & 16383, height: data.readUInt16LE(28) & 16383 };
      case 'VP8L': {
        const bits = data.readUInt32LE(21);
        return { type: 'webp', width: 1 + (bits & 16383), height: 1 + ((bits >>> 14) & 16383) };
      }
    }
  }
}

async function payload(input: VideoRequest, signal: AbortSignal) {
  const { provider, model, ratio, duration, references, audio = true } = input;
  const spec = specs[provider];
  const resolution = input.resolution ?? resolutions[provider][0];
  ensure(resolutions[provider].includes(resolution), '此视频模型不支持选择的分辨率');
  ensure(isValidVideoModel(provider, model), '视频模型与供应商不匹配');
  ensure(typeof input.prompt === 'string' && input.prompt.trim(), '请填写视频提示词');
  const prompt = input.prompt.trim();
  const max = 20000;
  ensure(prompt.length <= 2 * max && [...prompt].length <= max, '视频提示词过长');
  ensure(ratiosByProvider[provider].includes(ratio) && typeof audio === 'boolean', '视频比例或声音设置无效');
  const [min, maxSeconds] = spec.seconds;
  const smartDuration = dashscope(provider) && duration === -1;
  ensure(smartDuration || (Number.isInteger(duration) && duration >= min && duration <= maxSeconds),
    `视频时长应为 ${min}–${maxSeconds} 秒`);
  ensure(Array.isArray(references), '参考图列表无效');
  const n = references.length;
  const mode = input.mode ?? (n === 0 ? 'text' : n === 1 ? 'first' : 'reference');
  ensure((mode === 'text' && n === 0) || (mode === 'first' && n === 1) || (mode === 'frames' && n === 2)
    || (mode === 'reference' && n > 0 && n <= spec.maxMedia), '参考媒体数量与生成模式不匹配');
  const media = [];
  let bytes = 0;
  let imageCount = 0;
  let videoCount = 0;
  let audioCount = 0;
  const videoMimes: Record<string, string> = { '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime' };
  const audioMimes: Record<string, string> = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac' };
  for (const [i, file] of references.entries()) {
    if (signal.aborted) throw aborted();
    ensure(typeof file === 'string' && path.isAbsolute(file) && !/^[\\/]{2}/.test(file), '请选择本地参考媒体');
    const stat = await fs.lstat(file).catch(() => null);
    ensure(stat && stat.isFile(), '找不到参考媒体，请重新导入');
    const ext = path.extname(file).toLowerCase();
    const isVid = dashscope(provider) && Object.hasOwn(videoMimes, ext);
    const isAud = dashscope(provider) && Object.hasOwn(audioMimes, ext);
    if (isVid || isAud) {
      if (isVid) {
        videoCount++;
        ensure(videoCount <= spec.videos, `参考视频最多 ${spec.videos} 段`);
      } else {
        audioCount++;
        ensure(audioCount <= spec.audios, `参考音频最多 ${spec.audios} 段`);
      }
      const maxMediaBytes = isVid ? 100 * MB : 30 * MB;
      ensure(stat.size > 0 && stat.size <= maxMediaBytes, '参考媒体过大，请压缩后再试');
      const data = await fs.readFile(file, { signal }).catch(() => null);
      if (signal.aborted) throw aborted();
      ensure(data && data.length === stat.size, '参考媒体读取失败，请重新导入');
      media.push({
        type: isVid ? 'reference_video' : 'reference_audio',
        url: `data:${isVid ? videoMimes[ext] : audioMimes[ext]};base64,${data.toString('base64')}`,
      });
      continue;
    }
    imageCount++;
    ensure(imageCount <= spec.images, `参考图最多 ${spec.images} 张`);
    const maxBytes = dashscope(provider) ? 20 * MB : 30 * MB;
    bytes += stat.size;
    ensure(stat.size > 0 && stat.size <= maxBytes && bytes <= 47 * MB, '参考图过大，请压缩后再试');
    const data = await fs.readFile(file, { signal }).catch(() => null);
    if (signal.aborted) throw aborted();
    ensure(data && data.length === stat.size, '参考图读取失败，请重新导入');
    const info = imageInfo(data);
    ensure(info, '参考图仅支持 PNG、JPEG 和 WebP');
    const { width, height, type, alpha } = info;
    ensure(!dashscope(provider) || !alpha, '万相不支持带透明通道的 PNG，请改用 JPEG 或 RGB 图片');
    const [small, large] = spec.side;
    ensure(Math.min(width, height) >= small && Math.max(width, height) <= large,
      `参考图宽高需在 ${small}–${large} 像素之间`);
    ensure(Math.max(width / height, height / width) <= spec.aspect, '参考图长宽比超出模型限制');
    media.push({
      type: mode === 'reference' ? 'reference_image' : i === 0 ? 'first_frame' : 'last_frame',
      url: `data:image/${type};base64,${data.toString('base64')}`,
    });
  }
  if (dashscope(provider)) {
    return {
      model,
      input: { prompt, ...(n ? { media } : {}) },
      parameters: { reference_task_type: 'auto', resolution, duration, ratio, audio },
    };
  }
  return {
    model, duration, resolution, generate_audio: audio,
    ratio,
    content: [{ type: 'text', text: prompt }, ...media.map(({ type: role, url }) => ({
      type: 'image_url', role, image_url: { url },
    }))],
  };
}

type Json = Record<string, unknown>;
const object = (value: unknown): Json =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {};

// Upstream messages can quote private prompts, credentials and signed links.
// Translate only known status categories; never forward a raw body or fetch error.
function failure(status: number, code: unknown, polling: boolean) {
  const reason = typeof code === 'string' ? code : '';
  if ([401, 403].includes(status) || /auth|permission|apikey/i.test(reason)) {
    return new VideoProviderError('请检查视频 API 密钥、服务地域及模型权限');
  }
  if (status === 402 || /balance|quota|arrearage/i.test(reason)) return new VideoProviderError('视频服务余额或额度不足');
  if (status === 422 || /sensitive|inspection|policy|moderation|contentfilter/i.test(reason)) {
    return new VideoProviderError('视频服务未通过内容审核，请检查提示词或参考图');
  }
  if (status === 404) return new VideoProviderError('视频任务不存在或已过期');
  if (status === 429 || status === 408 || status >= 500) return new VideoProviderError('视频服务繁忙，请稍后重试', polling);
  return new VideoProviderError('视频服务未能完成任务，请检查模型参数和素材');
}

async function* chunks(response: Response, signal: AbortSignal, max: number) {
  ensure(response.body, '服务返回空内容');
  const reader = response.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    let size = 0;
    while (!signal.aborted) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      ensure(size <= max, '视频服务返回的文件过大');
      yield value;
    }
    signal.throwIfAborted();
  } finally {
    signal.removeEventListener('abort', cancel);
    await reader.cancel().catch(() => {});
  }
}

async function api(url: string, key: string, signal: AbortSignal, method = 'GET', data?: unknown): Promise<Json> {
  if (signal.aborted) throw aborted();
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(data ? 120_000 : 30_000)]);
  const headers: Record<string, string> = { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
  if (data && url.endsWith('/video-synthesis')) headers['X-DashScope-Async'] = 'enable';
  const poll = method === 'GET';
  try {
    const response = await fetch(url, { method, headers, signal: timeout, redirect: 'error',
      body: data ? JSON.stringify(data) : undefined });
    const parts = [];
    if (response.body) for await (const chunk of chunks(response, timeout, MB)) parts.push(chunk);
    const raw = Buffer.concat(parts).toString();
    let result: Json = {};
    try { if (raw) result = object(JSON.parse(raw)); }
    catch { throw failure(response.ok ? 502 : response.status, undefined, poll); }
    if (!response.ok || result.error || result.code) {
      throw failure(response.status, result.code ?? object(result.error).code ?? object(result.error).type, poll);
    }
    return result;
  } catch (error) {
    if (signal.aborted) throw aborted();
    if (error instanceof VideoProviderError) throw error;
    throw new VideoProviderError(data ? '提交结果未知，请先核对服务商的任务记录' : '视频服务连接中断，请稍后重试', poll);
  }
}

export async function startVideo(input: VideoRequest, key: string, signal: AbortSignal): Promise<string> {
  if (signal.aborted) throw aborted();
  const { create } = routes(input.provider, key, input.workspaceId);
  // Never retry a billable creation request. Persist the ID before polling.
  const result = await api(create, key, signal, 'POST', await payload(input, signal));
  return task(result.id ?? result.task_id ?? object(result.output).task_id);
}

async function queryTask(input: VideoRequest, key: string, id: string, signal: AbortSignal) {
  const result = await api(routes(input.provider, key, input.workspaceId).query + task(id), key, signal);
  const record = dashscope(input.provider) ? object(result.output) : object(result.task ?? result);
  const returned = record.task_id ?? record.id;
  ensure(returned === undefined || returned === id, '视频服务返回了不同的任务 ID');
  const status = String(record.status ?? record.task_status).toLowerCase();
  const content = object(record.content);
  const url = record.video_url ?? content.video_url ?? content.url;
  return { status, url, code: record.code ?? object(record.error).code };
}

// AbortSignal stops local work (including during shutdown). Only explicit user
// cancellation should call this. The DELETE APIs also delete finished records.
export async function cancelVideo(input: VideoRequest, key: string, taskId: string): Promise<boolean> {
  const { create, query } = routes(input.provider, key, input.workspaceId);
  const signal = AbortSignal.timeout(15_000);
  const { status } = await queryTask(input, key, taskId, signal);
  if (status !== 'queued' && status !== 'pending') return false;
  if (dashscope(input.provider)) {
    await api(query + taskId + '/cancel', key, signal, 'POST');
    return true;
  }
  const result = await api(create + '/' + taskId, key, signal, 'DELETE');
  return input.provider === 'ark' || result.action === 'cancelled';
}

// Verify the MP4 container without loading large video data into memory.
async function isMp4(file: fs.FileHandle, length: number) {
  let position = 0, boxes = 0, moov = false, mdat = false;
  const buffer = Buffer.alloc(16);
  while (position < length) {
    if (++boxes > 4096) return false;
    const { bytesRead } = await file.read(buffer, 0, 16, position);
    if (bytesRead < 8) return false;
    const type = buffer.toString('latin1', 4, 8);
    let size = buffer.readUInt32BE(0) || length - position;
    const extended = size === 1;
    if (extended) {
      if (bytesRead < 16) return false;
      size = Number(buffer.readBigUInt64BE(8));
    }
    const header = extended ? 16 : 8;
    if (size < header || position + size > length) return false;
    if (!position && (type !== 'ftyp' || size < header + 8)) return false;
    if (type === 'moov' && size > header) moov = true;
    if (type === 'mdat' && size > header) mdat = true;
    position += size;
  }
  return moov && mdat;
}

async function download(provider: VideoProvider, source: unknown, target: string, signal: AbortSignal,
  progress: (percent: number) => void) {
  const url = typeof source === 'string' && URL.canParse(source) ? new URL(source) : null;
  ensure(url && url.protocol === 'https:' && !url.port && !url.username && !url.password &&
    specs[provider].hosts.some(domain => url.hostname === domain || url.hostname.endsWith('.' + domain)),
  '视频下载地址无效');
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(180_000)]);
  const temp = target + '.' + randomUUID() + '.part';
  let created = false;
  let response: Response | undefined;
  try {
    // Signed CDN URLs must never be sent the API credential or forwarded.
    response = await fetch(url.href, { redirect: 'error', credentials: 'omit', signal: deadline,
      headers: { 'Accept-Encoding': 'identity' } });
    if (response.status !== 200) throw new VideoProviderError('视频下载失败，请重新获取任务结果', true);
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    ensure(!type || ['video/mp4', 'application/octet-stream', 'binary/octet-stream'].includes(type),
      '服务返回的文件不是 MP4 视频');
    const expected = response.headers.has('content-length') ? Number(response.headers.get('content-length')) : null;
    ensure(expected === null || (Number.isSafeInteger(expected) && expected > 0 && expected <= MAX_VIDEO),
      '视频文件大小异常');
    await fs.mkdir(path.dirname(target), { recursive: true });
    const file = await fs.open(temp, 'wx+', 0o600);
    created = true;
    try {
      let size = 0;
      for await (const chunk of chunks(response, deadline, MAX_VIDEO)) {
        await file.writeFile(chunk, { signal: deadline });
        size += chunk.length;
        if (expected) progress(85 + Math.min(14, Math.floor(14 * size / expected)));
      }
      if ((expected !== null && size !== expected) || !await isMp4(file, size)) {
        throw new VideoProviderError('视频文件不完整或格式错误，请重新获取任务结果', true);
      }
      await file.sync();
    } finally {
      await file.close();
    }
    deadline.throwIfAborted();
    // Publish without overwriting even when two requests finish concurrently.
    await fs.link(temp, target).catch(async (error: NodeJS.ErrnoException) => {
      if (!['EPERM', 'EXDEV', 'ENOSYS', 'ENOTSUP', 'EOPNOTSUPP'].includes(error.code ?? '')) throw error;
      await fs.copyFile(temp, target, constants.COPYFILE_EXCL);
    });
  } catch (error) {
    if (signal.aborted) throw aborted();
    if (error instanceof VideoProviderError) throw error;
    throw new VideoProviderError('视频下载或保存失败，请检查网络和磁盘空间后重新获取', true);
  } finally {
    if (created) await fs.unlink(temp).catch(() => {});
    await response?.body?.cancel().catch(() => {});
  }
}

export async function waitVideo(input: VideoRequest, key: string, taskId: string, targetPath: string,
  signal: AbortSignal, onProgress: (percent: number) => void): Promise<void> {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(45 * 60_000)]);
  let last = 0, failures = 0;
  function progress(percent: number) {
    if (percent > last) onProgress(last = percent);
  }
  try {
    for (;;) {
      let result;
      try {
        result = await queryTask(input, key, taskId, deadline);
        failures = 0;
      } catch (error) {
        if (!(error instanceof VideoProviderError) || !error.retryable || ++failures > 3) throw error;
        await pause(1000 * 2 ** failures, undefined, { signal: deadline });
        continue;
      }
      switch (result.status) {
        case 'queued': case 'pending': progress(5); break;
        case 'running': progress(35); break;
        case 'succeeded':
          progress(85);
          await download(input.provider, result.url, targetPath, deadline, progress);
          progress(100);
          return;
        case 'cancelled': case 'canceled': throw new VideoProviderError('视频服务已取消此任务');
        case 'unknown': case 'expired': throw failure(404, result.code, false);
        case 'failed': throw failure(400, result.code, false);
        default: throw new VideoProviderError('视频服务返回了未知任务状态', true);
      }
      await pause(5000, undefined, { signal: deadline });
    }
  } catch (error) {
    if (signal.aborted) throw aborted();
    if (deadline.aborted) throw new VideoProviderError('等待视频超时，可稍后继续获取任务结果', true);
    throw error;
  }
}
