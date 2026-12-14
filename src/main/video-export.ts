import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { lstat, mkdir, mkdtemp, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

const sizes = { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080] } as const;
const fps = 30;
const samplesPerFrame = 48000 / fps;

// ASS styles name one font, so pick the CJK family that ships with the platform.
export function captionFontFor(platform: NodeJS.Platform): string {
  return platform === 'darwin' ? 'PingFang SC' : 'Microsoft YaHei';
}

const captionFont = captionFontFor(process.platform);

export type ExportInput = {
  /** Trusted executables supplied by the main process, never the renderer. */
  ffmpeg: string;
  ffprobe: string;
  format: 'mp4' | 'srt' | 'ass' | 'jianying';
  ratio: keyof typeof sizes;
  subtitles: boolean;
  music?: string;
  /** Timeline units are seconds. Voice starts at the beginning of its shot. */
  clips: { path: string; duration: number; start: number; subtitle: string; muted: boolean; voice?: string }[];
};

type Shot = ExportInput['clips'][number] & { offset: number; frames: number };
type Asset = {
  file: string; width: number; height: number; seconds: number;
  kind: 'photo' | 'video' | 'audio'; audio: boolean;
};
type Job = {
  input: ExportInput; shots: Shot[]; assets: Map<string, Asset>; seconds: number;
  work: string; signal: AbortSignal; progress: (n: number) => void;
};

function timeline(input: ExportInput) {
  if (!Object.hasOwn(sizes, input.ratio) || !['srt', 'ass', 'mp4', 'jianying'].includes(input.format) ||
      !Array.isArray(input.clips) || !input.clips.length || input.clips.length > 500) {
    throw new Error('请选择画面比例、格式和 1 至 500 个镜头');
  }
  let seconds = 0;
  const shots = input.clips.map((clip, index) => {
    if (!clip || !Number.isFinite(clip.start) || clip.start < 0 || clip.start > 86400 ||
        !Number.isFinite(clip.duration) || clip.duration < 1 / fps || typeof clip.subtitle !== 'string' ||
        clip.subtitle.length > 10000 || typeof clip.muted !== 'boolean') {
      throw new Error('第 ' + (index + 1) + ' 个镜头的时长、起点或字幕无效');
    }
    const offset = seconds;
    seconds += clip.duration;
    if (seconds > 12 * 3600) throw new Error('成片时长不能超过 12 小时');
    // Round boundaries, not individual durations. Repeated fractional cuts
    // should never push voice and captions several frames out of sync.
    const frames = Math.round(seconds * fps) - Math.round(offset * fps);
    const subtitle = clip.subtitle.replace(/\r\n?/g, '\n').replace(/\0/g, '').trim().replace(/\n[ \t\n]+/g, '\n');
    return { ...clip, offset, frames, subtitle };
  });
  return { shots, seconds };
}

function timestamp(seconds: number, ass: boolean) {
  const base = ass ? 100 : 1000;
  const ticks = Math.round(seconds * base);
  const s = Math.floor(ticks / base);
  const pad = (n: number, size = 2) => String(n).padStart(size, '0');
  return pad(Math.floor(s / 3600), ass ? 1 : 2) + ':' + pad(Math.floor(s / 60) % 60) + ':' +
    pad(s % 60) + (ass ? '.' : ',') + pad(ticks % base, ass ? 2 : 3);
}

function captions(shots: Shot[], ratio: ExportInput['ratio'], ass: boolean): string {
  const rows = shots.filter(shot => shot.subtitle).map(({ offset, duration, subtitle }, index) => {
    const start = timestamp(offset, ass);
    const end = timestamp(offset + duration, ass);
    if (!ass) return [index + 1, start + ' --> ' + end, subtitle, ''].join('\n');
    // Never interpret a generated subtitle as ASS formatting or drawing commands.
    const text = subtitle.replace(/\\/g, '＼').replace(/{/g, '｛').replace(/}/g, '｝').replace(/\n/g, '\\N');
    return 'Dialogue: 0,' + start + ',' + end + ',Default,,0,0,0,,' + text;
  });
  if (!rows.length) return '';
  if (ass) {
    const [w, h] = sizes[ratio];
    rows.unshift('[Script Info]', 'ScriptType: v4.00+', 'PlayResX: ' + w, 'PlayResY: ' + h,
      'ScaledBorderAndShadow: yes', 'WrapStyle: 0', '', '[V4+ Styles]',
      'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
      'Style: Default,' + captionFont + ',56,&H00FFFFFF,&H00FFFFFF,&H00101010,&H60000000,0,0,0,0,100,100,0,0,1,3,1,2,54,54,' + Math.round(h * .07) + ',1',
      '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text');
  }
  return '\uFEFF' + (rows.join('\n') + '\n').replace(/\n/g, '\r\n');
}

function localPath(file: string) {
  const rest = path.parse(file).root.length;
  const relativePart = file.slice(rest);
  const hasControlCharacter = [...relativePart].some(ch => ch.charCodeAt(0) <= 0x1f);
  if (typeof file !== 'string' || !path.isAbsolute(file) || /^[\\/]{2}/.test(file) ||
      hasControlCharacter || relativePart.includes(':') ||
      (process.platform === 'win32' && !/^[a-z]:[\\/]/i.test(file))) {
    throw new Error('只支持本机文件的绝对路径');
  }
  return path.resolve(file);
}

// A media extension alone is not enough. Reject playlists and scripted input
// formats even when renamed to .mp4, and disallow all network protocols.
const localInput = ['-protocol_whitelist', 'file', '-format_whitelist',
  'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,png_pipe,jpeg_pipe,webp_pipe,mp3,wav,ogg'];
const photo = /\.(jpe?g|png|webp)$/i;
const audio = /\.(mp3|m4a|wav|ogg)$/i;
const video = /\.(mp4|mov|webm)$/i;

async function run(job: Job, args: string[], progress?: (seconds: number) => void): Promise<string> {
  const { input, signal, work } = job;
  signal.throwIfAborted();
  const probe = !progress;
  const binary = localPath(probe ? input.ffprobe : input.ffmpeg);
  const command = probe ? args : ['-nostdin', '-hide_banner', '-loglevel', 'error', '-progress', 'pipe:1',
    '-filter_complex_threads', '2', ...args];
  return new Promise((resolve, reject) => {
    const process = spawn(binary, command, { cwd: work, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    let error = '';
    let failure: Error | undefined;
    const stop = () => { process.kill('SIGKILL'); };
    const timer = probe ? setTimeout(() => { failure = new Error('读取素材信息超时'); stop(); }, 30000) : undefined;
    signal.addEventListener('abort', stop, { once: true });
    process.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      output += chunk;
      if (progress) {
        const lines = output.split('\n');
        output = lines.pop()!;
        for (const line of lines) {
          if (line.startsWith('out_time_ms=')) progress(Number(line.slice(12)) / 1e6);
        }
      }
      if (output.length > 256 * 1024) { failure = new Error('无法读取异常的素材信息'); stop(); }
    });
    process.stderr.setEncoding('utf8').on('data', (chunk: string) => { error = (error + chunk).slice(-1200); });
    process.on('error', () => { failure = new Error('无法启动 ' + path.basename(binary)); });
    process.on('close', code => {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      if (signal.aborted) reject(signal.reason);
      else if (failure) reject(failure);
      else if (code !== 0) reject(new Error((probe ? '读取素材失败' : '视频编码失败') +
        (error.trim() ? '：' + error.trim().slice(-450) : '')));
      else resolve(output);
    });
  });
}

async function inspect(job: Job, name: string, sound: boolean) {
  if (sound ? !audio.test(name) : !photo.test(name) && !video.test(name)) throw new Error('素材文件格式不支持');
  if (job.assets.has(name)) return job.assets.get(name)!;
  const file = localPath(await realpath(localPath(name)));
  if (!(await stat(file)).isFile()) throw new Error('素材必须是本机文件');
  const result = await run(job, ['-v', 'error', ...localInput, '-show_entries',
    'stream=codec_type,width,height,duration:stream_disposition=attached_pic:format=duration', '-of', 'json', '-i', file]);
  type Stream = { codec_type: string; width?: number; height?: number; duration?: string; disposition?: { attached_pic?: number } };
  const info: { streams: Stream[]; format: { duration?: string } } = JSON.parse(result);
  const picture = info.streams.find(s => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const track = info.streams.find(s => s.codec_type === 'audio');
  const still = photo.test(name);
  const seconds = Number((sound ? track : picture)?.duration || info.format.duration);
  if ((sound ? !track : !picture?.width || !picture.height) || (!still && (!Number.isFinite(seconds) || seconds <= 0))) {
    throw new Error('无法读取素材的音视频轨道或时长：' + path.basename(file));
  }
  const asset: Asset = {
    file, seconds: still ? 0 : seconds, audio: !!track, kind: sound ? 'audio' : still ? 'photo' : 'video',
    width: picture?.width || 0, height: picture?.height || 0,
  };
  job.assets.set(name, asset);
  return asset;
}

// Encode one bounded shot at a time. A single graph with one decoder per
// asset exhausts Windows handles and command-line limits on long storyboards.
// PCM avoids accumulating an AAC encoder delay at every edit.
async function render(job: Job) {
  const { shots, input, work, assets } = job;
  const [width, height] = sizes[input.ratio];
  const parts: string[] = [];
  const duration = Math.round(job.seconds * fps) / fps;
  let hasSound = false;
  for (const [index, shot] of shots.entries()) {
    const source = assets.get(shot.path)!;
    const time = shot.frames / fps;
    const still = source.kind === 'photo';
    const file = 'shot-' + index + '.mkv';
    const cmd = [...localInput, '-threads', '2'];
    if (!still && shot.start) cmd.push('-ss', String(shot.start));
    cmd.push('-i', source.file);
    if (shot.voice) cmd.push(...localInput, '-i', assets.get(shot.voice)!.file);
    const scale = 'scale=' + width + ':' + height + ':force_original_aspect_ratio=decrease';
    const pad = 'pad=' + width + ':' + height + ':(ow-iw)/2:(oh-ih)/2';
    const filters = ['[0:V:0]setpts=PTS-STARTPTS', scale, pad, 'setsar=1', 'fps=' + fps,
      'tpad=stop_mode=clone:stop=' + shot.frames, 'trim=end_frame=' + shot.frames, 'format=yuv420p'];
    if (input.subtitles && shot.subtitle) {
      const subtitle = 'caption-' + index + '.ass';
      await writeFile(path.join(work, subtitle), captions([{ ...shot, offset: 0, duration: time }], input.ratio, true));
      filters.push('ass=' + subtitle);
    }
    const graph = [filters.join(',') + '[video]'];
    const samples = shot.frames * samplesPerFrame;
    const audioFilter = 'aresample=48000,aformat=channel_layouts=stereo,asetpts=PTS-STARTPTS,' +
      'apad=whole_len=' + samples + ',atrim=end_sample=' + samples;
    const keep = source.audio && !shot.muted && !still;
    if (keep || shot.voice) hasSound = true;
    if (keep && shot.voice) {
      graph.push('[0:a:0]' + audioFilter + '[raw]', '[1:a:0]' + audioFilter + '[voice]',
        "[raw][voice]amix=inputs=2:duration=first:weights='0.32 1'[sound]");
    } else {
      const track = shot.voice ? '[1:a:0]' : keep ? '[0:a:0]' : 'anullsrc=r=48000:cl=stereo,';
      graph.push(track + audioFilter + '[sound]');
    }
    cmd.push('-filter_complex', graph.join(';'), '-map', '[video]', '-map', '[sound]',
      '-map_metadata', '-1', '-map_chapters', '-1', '-c:v', 'libx264', '-threads', '4', '-preset', 'veryfast',
      '-bf', '0', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'pcm_s16le', '-t', String(time), file);
    await run(job, cmd, t => job.progress(8 + 80 * (shot.offset + Math.min(time, t)) / job.seconds));
    parts.push('file ' + file, 'duration ' + time.toFixed(6));
    job.progress(8 + 80 * (shot.offset + shot.duration) / job.seconds);
  }
  const manifest = 'shots.ffconcat';
  await writeFile(path.join(work, manifest), parts.join('\n') + '\n');
  const cmd = ['-protocol_whitelist', 'file', '-f', 'concat', '-safe', '1', '-i', manifest];
  if (input.music) cmd.push(...localInput, '-stream_loop', '-1', '-i', assets.get(input.music)!.file);
  cmd.push('-map', '0:v:0');
  if (input.music && hasSound) {
    cmd.push('-filter_complex', "[0:a:0][1:a:0]amix=inputs=2:duration=first:weights='1 0.22'[mix]", '-map', '[mix]');
  } else cmd.push('-map', input.music ? '1:a:0' : '0:a:0');
  cmd.push('-c:v', 'copy', '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k',
    '-map_metadata', '-1', '-t', String(duration), '-movflags', '+faststart', 'output.mp4');
  await run(job, cmd, t => job.progress(88 + t / duration * 10));
  const output = path.join(work, 'output.mp4');
  const result = await inspect(job, output, false);
  if (!result.audio || Math.abs(result.seconds - duration) > .1) throw new Error('导出视频轨道不完整');
  return output;
}

const id = () => randomUUID().toUpperCase();
const microseconds = (seconds: number) => Math.round(seconds * 1e6);
const slash = (file: string) => file.replace(/\\/g, '/');

// Jianying Pro 5.9 plaintext project format. Keep original media editable,
// copy it into this draft and never alter the editor's own draft registry.
async function draft(job: Job, target: string) {
  const { input, shots, assets, work, signal } = job;
  const [width, height] = sizes[input.ratio];
  const projectId = id();
  const name = path.basename(target);
  const duration = microseconds(job.seconds);
  const time = Date.now() * 1000;
  const root = path.join(work, 'draft');
  await mkdir(path.join(root, 'Resources'), { recursive: true });
  const track = (type: string, name: string) => ({
    id: id(), type, name, is_default_name: false, attribute: 0, flag: 0, segments: [] as object[],
  });
  const picture = track('video', '画面');
  const speech = track('audio', '配音');
  const music = track('audio', '背景音乐');
  const subtitles = track('text', '字幕');
  const videos: object[] = [], audios: object[] = [], texts: object[] = [], speeds: object[] = [];
  const materials = new Map<string, string>();
  for (const [key, asset] of assets) {
    signal.throwIfAborted();
    const token = id();
    const filename = token + path.extname(asset.file).toLowerCase();
    const file = path.join('Resources', filename);
    await pipeline(createReadStream(asset.file), createWriteStream(path.join(root, file)), { signal });
    materials.set(key, token);
    const base = {
      id: token, local_material_id: token, path: slash(path.join(target, file)),
      category_name: 'local', category_id: '', duration: microseconds(asset.seconds || Math.max(10800, job.seconds)),
    };
    const label = path.basename(key);
    if (asset.kind === 'audio') {
      audios.push({ ...base, name: label, music_id: token, check_flag: 3, type: 'extract_music', wave_points: [] });
    } else {
      videos.push({ ...base, type: asset.kind, material_name: label, width: asset.width, height: asset.height,
        audio_fade: null, check_flag: 63487, has_audio: asset.audio, crop_ratio: 'free', crop_scale: 1,
        crop: { upper_left_x: 0, upper_left_y: 0, upper_right_x: 1, upper_right_y: 0,
          lower_left_x: 0, lower_left_y: 1, lower_right_x: 1, lower_right_y: 1 } });
    }
    job.progress(8 + 86 * materials.size / assets.size);
  }

  // Jianying stores track times in integer microseconds, including cuts.
  function segment(destination: ReturnType<typeof track>, material: string, offset: number, length: number,
                   volume = 1, start = 0, sourceDuration = length) {
    const text = destination === subtitles;
    const speedId = id();
    const speed = sourceDuration / length;
    speeds.push({ id: speedId, speed, type: 'speed', mode: 0, curve_speed: null });
    destination.segments.push({
      id: id(), material_id: material, visible: true, reverse: false, render_index: text ? 15000 : 0,
      target_timerange: { start: offset, duration: length },
      source_timerange: text ? null : { start, duration: sourceDuration },
      extra_material_refs: [speedId], speed, volume, last_nonzero_volume: volume || 1,
      track_attribute: 0, track_render_index: 0, common_keyframes: [], keyframe_refs: [],
      clip: destination.type === 'audio' ? null : {
        alpha: 1, rotation: 0, flip: { horizontal: false, vertical: false },
        scale: { x: 1, y: 1 }, transform: { x: 0, y: text ? -.78 : 0 },
      },
    });
  }
  for (const shot of shots) {
    const offset = microseconds(shot.offset);
    const length = microseconds(shot.offset + shot.duration) - offset;
    const asset = assets.get(shot.path)!;
    const start = asset.kind === 'photo' ? 0 : microseconds(shot.start);
    const available = asset.kind === 'photo' ? length : microseconds(asset.seconds) - start;
    segment(picture, materials.get(shot.path)!, offset, length, shot.muted ? 0 : shot.voice ? .32 : 1,
      start, Math.min(length, available));
    if (shot.voice) segment(speech, materials.get(shot.voice)!, offset,
      Math.min(length, microseconds(assets.get(shot.voice)!.seconds)));
    if (input.subtitles && shot.subtitle) {
      const token = id();
      const content = JSON.stringify({ text: shot.subtitle, styles: [{
        range: [0, Array.from(shot.subtitle).length], size: 8, strokes: [],
        fill: { alpha: 1, content: { render_type: 'solid', solid: { alpha: 1, color: [1, 1, 1] } } },
      }] });
      texts.push({ id: token, type: 'subtitle', content, check_flag: 7, alignment: 1, global_alpha: 1,
        typesetting: 0, line_feed: 1, line_max_width: .9, line_spacing: .02, letter_spacing: 0 });
      segment(subtitles, token, offset, length);
    }
  }
  if (input.music) {
    const loop = microseconds(assets.get(input.music)!.seconds);
    if (duration / loop > 5000) throw new Error('背景音乐太短，请选择更长的音频');
    const hasSound = shots.some(s => s.voice || (!s.muted && assets.get(s.path)!.audio));
    for (let at = 0; at < duration; at += loop) {
      segment(music, materials.get(input.music)!, at, Math.min(loop, duration - at), hasSound ? .22 : 1);
    }
  }
  const platform = { app_id: 3704, app_source: 'lv', app_version: '5.9.0', os: 'windows' };
  const content = {
    id: projectId, name, duration, fps, version: 360000, new_version: '110.0.0', source: 'default',
    platform, last_modified_platform: platform, create_time: time, update_time: time, color_space: 0,
    canvas_config: { width, height, ratio: input.ratio },
    config: { maintrack_adsorb: true, video_mute: false, subtitle_sync: true, material_save_mode: 0 },
    tracks: [picture, speech, music, subtitles].filter(t => t.segments.length),
    materials: { videos, audios, texts, speeds, audio_fades: [], canvases: [], transitions: [],
      stickers: [], material_animations: [], effects: [], filters: [], video_effects: [] },
    keyframes: { videos: [], audios: [], texts: [], stickers: [], filters: [], effects: [], adjusts: [] },
    keyframe_graph_list: [], relationships: [],
  };
  const metadata = {
    draft_id: projectId, draft_name: name, draft_fold_path: slash(target), draft_root_path: slash(path.dirname(target)),
    draft_cover: '', draft_is_invisible: false, draft_materials_copied_info: [],
    draft_materials: [0, 1, 2, 3, 6, 7, 8].map(type => ({ type, value: [] })),
    tm_draft_create: time, tm_draft_modified: time, tm_draft_removed: 0, tm_duration: duration,
  };
  await writeFile(path.join(root, 'draft_content.json'), JSON.stringify(content));
  await writeFile(path.join(root, 'draft_meta_info.json'), JSON.stringify(metadata));
  if (input.subtitles && texts.length) await writeFile(path.join(root, 'subtitles.srt'), captions(shots, input.ratio, false));
  return root;
}

/** The chosen target is a file (replace only on success), or a new draft directory. */
export async function exportVideo(input: ExportInput, targetPath: string, signal: AbortSignal,
                                  onProgress: (percent: number) => void): Promise<void> {
  signal.throwIfAborted();
  const { shots, seconds } = timeline(input);
  const target = localPath(targetPath);
  const parent = path.dirname(target);
  const { format } = input;
  if (format !== 'jianying' && path.extname(target).toLowerCase() !== '.' + format) {
    throw new Error('输出文件的扩展名应为 .' + format);
  }
  const existing = await lstat(target).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'ENOENT') throw e;
  });
  if (existing && (format === 'jianying' || !existing.isFile())) throw new Error('目标已存在，请选择新位置');
  const work = await mkdtemp(path.join(parent, '.safine-export-'));
  let last = -1;
  const progress = (value: number) => {
    if (!signal.aborted && Number.isFinite(value) && Math.floor(value) > last) {
      last = Math.floor(value);
      onProgress(last);
    }
  };
  const job: Job = { input, shots, seconds, assets: new Map(), signal, work, progress };
  try {
    progress(0);
    let output: string;
    if (format === 'ass' || format === 'srt') {
      const text = captions(shots, input.ratio, format === 'ass');
      if (!text) throw new Error('请先填写字幕');
      output = path.join(work, 'subtitles.' + format);
      await writeFile(output, text, { signal });
    } else {
      for (const [index, shot] of shots.entries()) {
        signal.throwIfAborted();
        const asset = await inspect(job, shot.path, false);
        if (asset.kind === 'video' && (shot.start >= asset.seconds || shot.start + shot.duration > asset.seconds + .301)) {
          throw new Error('第 ' + (index + 1) + ' 个镜头超出视频时长，请缩短镜头或调整起点');
        }
        if (shot.voice) await inspect(job, shot.voice, true);
        progress(8 * (index + 1) / shots.length);
      }
      if (input.music) await inspect(job, input.music, true);
      if (existing) {
        for (const { file } of job.assets.values()) {
          const source = await stat(file);
          if (source.dev === existing.dev && source.ino === existing.ino) throw new Error('不能覆盖原素材');
        }
      }
      output = format === 'jianying' ? await draft(job, target) : await render(job);
    }
    progress(99);
    signal.throwIfAborted();
    await rename(output, target);
    progress(100);
  } finally {
    await rm(work, { recursive: true, force: true, maxRetries: 4 });
  }
}
