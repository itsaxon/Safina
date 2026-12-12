import fs from 'node:fs/promises';
import { setTimeout as pause } from 'node:timers/promises';
import type { VideoJob } from '../shared/video';
import { mediaType, newFile, type VideoStorage } from './video-storage';

type ImageJob = Extract<VideoJob, { kind: 'image' }>;
type Catalogue = {
  defaultProvider?: string; defaultModel?: string;
  providers: Array<{ id: string; keyPresent: boolean; models: Array<{
    id: string; qualities: string[]; sizes: Array<{ ratio: string; tier: string; width: number; height: number }>;
  }> }>;
};
type Status = { state: string; error?: { message?: string }; images?: { url: string }[] };

async function saveStill(response: Response, storage: VideoStorage, prompt: string, signal: AbortSignal) {
  const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  const ext = mime === 'image/png' ? 'png' : mime === 'image/jpeg' ? 'jpg' : mime === 'image/webp' ? 'webp' : null;
  if (!ext) throw Error('图像服务未返回支持的图片格式');
  const bytes = Buffer.from(await response.arrayBuffer());
  signal.throwIfAborted();
  if (!bytes.length) throw Error('图像服务返回了空图片');
  // Some failed upstream responses still carry the requested image MIME.
  const signature = bytes.toString('hex', 0, 12);
  const matches = ext === 'png' ? signature.startsWith('89504e470d0a1a0a')
    : ext === 'jpg' ? signature.startsWith('ffd8ff')
      : signature.startsWith('52494646') && signature.endsWith('57454250');
  if (bytes.length < 12 || !matches) throw Error('返回内容与图片格式不匹配');
  const file = newFile(prompt.slice(0, 40), ext);
  const target = storage.file(file.id, 'image');
  const handle = await fs.open(target, 'wx');
  try {
    try { await handle.writeFile(bytes, { signal }); }
    finally { await handle.close(); }
    signal.throwIfAborted();
    return file;
  } catch (error) {
    await fs.unlink(target).catch(() => undefined);
    throw error;
  }
}

// Use the image studio's queue, credentials, budget and auto-gallery.
export async function makeStill(job: ImageJob, storage: VideoStorage, request: (req: Request) => Promise<Response>,
  signal: AbortSignal, progress: (percent: number) => void) {
  signal.throwIfAborted();
  if (typeof job.prompt !== 'string' || !job.prompt.trim()) throw Error('请先填写图片提示词');
  if (!Array.isArray(job.references) || job.references.length > 4) throw Error('最多 4 张参考图');
  const send = async (route: string, body?: object) => {
    const res = await request(new Request('safina-media://studio' + route, body && {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }));
    if (!res.ok) {
      const error = await res.json().catch(() => null) as Status | null;
      throw Error(error?.error?.message || '图像服务不可用');
    }
    return res;
  };
  const data = await (await send('/api/providers')).json() as Catalogue;
  signal.throwIfAborted();
  // Match the image studio's Automatic choice, without overriding an explicit selection.
  const auto = !data.defaultProvider && !data.defaultModel;
  const provider = data.providers.find(p => auto ? p.keyPresent : p.id === data.defaultProvider);
  const model = auto ? provider?.models[0] : provider?.models.find(m => m.id === data.defaultModel);
  if (!provider?.keyPresent || !model) throw Error('请先在设置中选择默认图像模型并配置密钥');
  const size = model.sizes.find(s => s.ratio === job.ratio && s.tier.toUpperCase() === '1K')
    ?? model.sizes.find(s => s.ratio === job.ratio);
  if (!size) throw Error('默认图像模型不支持当前画幅');
  const images = await Promise.all(job.references.map(async id => {
    const file = await storage.existing(id, 'image');
    if ((await fs.stat(file)).size > 16 * 1024 * 1024) throw Error('参考图超过 16 MB');
    return 'data:' + mediaType(id) + ';base64,' + await fs.readFile(file, { encoding: 'base64', signal });
  }));
  signal.throwIfAborted();
  const { jobId } = await (await send('/api/generate', {
    providerId: provider.id, modelId: model.id, width: size.width, height: size.height, images,
    quality: model.qualities.includes('low') ? 'low' : undefined, prompt: job.prompt, count: 1,
  })).json() as { jobId: string };
  if (typeof jobId !== 'string' || !/^[\w-]+$/.test(jobId)) throw Error('图像服务未返回有效的任务编号');
  const route = '/api/jobs/' + jobId;
  try {
    signal.throwIfAborted();
    for (let n = 0; n < 600; n++) {
      await pause(1000, undefined, { signal });
      const status = await (await send(route)).json() as Status;
      signal.throwIfAborted();
      if (status.state === 'succeeded') {
        if (!Array.isArray(status.images) || !status.images.length) throw Error('生成完成，但未返回图片');
        const image = await send(route + '/images/0');
        signal.throwIfAborted();
        return await saveStill(image, storage, job.prompt, signal);
      }
      if (['failed', 'canceled', 'cancelled'].includes(status.state)) throw Error(status.error?.message || '生成图片失败');
      if (status.state !== 'queued' && status.state !== 'running') throw Error('图像服务返回了未知的任务状态');
      progress(Math.min(92, 8 + n));
    }
    throw Error('图片任务超时');
  } catch (error) {
    await send(route + '/cancel', {}).catch(() => undefined);
    signal.throwIfAborted();
    throw error;
  }
}
