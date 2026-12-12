import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';
import { exportVideo, type ExportInput } from '../src/main/video-export';

const ffmpeg = resolve('node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe');
const ffprobe = resolve('node_modules/@ffprobe-installer/win32-x64/ffprobe.exe');
const binaries = { skip: process.platform !== 'win32' || process.arch !== 'x64' };
const shot = { path: '', duration: 1, start: 0, subtitle: '', muted: false };
const base: ExportInput = { ffmpeg, ffprobe, clips: [shot], format: 'mp4', ratio: '16:9', subtitles: false };
const render = (input: ExportInput, output: string, progress: (value: number) => void = () => {}) =>
  exportVideo(input, output, new AbortController().signal, progress);

function folder(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "Safina 画面 ' & "));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 4 }));
  return root;
}

function encode(...args: string[]) {
  return execFileSync(ffmpeg, ['-nostdin', '-hide_banner', '-loglevel', 'error', ...args],
    { windowsHide: true, timeout: 30000, maxBuffer: 4 * 1024 * 1024 });
}

function fixture(root: string) {
  const still = join(root, "绿 ' & %图.png");
  const clip = join(root, '素材 [1].mp4');
  const voice = join(root, '台词.wav');
  const music = join(root, '背景音乐.wav');
  writeFileSync(still, encode('-f', 'lavfi', '-i', 'color=green:s=160x90', '-frames:v', '1',
    '-threads', '1', '-c:v', 'png', '-f', 'image2pipe', '-'));
  encode('-f', 'lavfi', '-i', 'color=red:s=160x90:r=30:d=0.5', '-f', 'lavfi', '-i', 'color=blue:s=160x90:r=30:d=0.5',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=1',
    '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0[v]', '-map', '[v]', '-map', '2:a:0', '-c:v', 'libx264', '-c:a', 'aac', clip);
  encode('-f', 'lavfi', '-i', 'sine=frequency=900:sample_rate=48000:duration=0.2', voice);
  encode('-f', 'lavfi', '-i', 'sine=frequency=220:sample_rate=48000:duration=0.25', music);
  return { still, clip, music, voice };
}

function checkVideo(file: string, width: number, height: number, duration: number) {
  const result = JSON.parse(execFileSync(ffprobe, ['-v', 'error', '-show_streams', '-of', 'json', file],
    { windowsHide: true, encoding: 'utf8' }));
  assert.equal(result.streams.length, 2);
  const [picture, sound] = result.streams;
  assert.equal(picture.codec_name, 'h264');
  assert.equal(sound.codec_name, 'aac');
  assert.equal(picture.width, width);
  assert.equal(picture.height, height);
  for (const stream of [picture, sound]) {
    assert.ok(Math.abs(Number(stream.duration) - duration) < .06, stream.codec_name + ' ' + stream.duration);
  }
}

function pixel(file: string, at: number) {
  return encode('-ss', String(at), '-i', file, '-frames:v', '1', '-vf', 'crop=4:4,scale=1:1',
    '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-');
}

// Measure the specific test tone so a silent voice track cannot hide behind music.
function level(file: string, start: number, hz: number) {
  const samples = encode('-ss', String(start), '-i', file, '-t', '0.1', '-ac', '1', '-ar', '16000', '-f', 'f32le', '-');
  let x = 0;
  let y = 0;
  for (let i = 0; i < samples.length / 4; i++) {
    const angle = i / 16000 * Math.PI * 2 * hz;
    const sample = samples.readFloatLE(i * 4);
    x += Math.cos(angle) * sample;
    y += Math.sin(angle) * sample;
  }
  return Math.hypot(x, y) / 1600;
}

test('SRT and ASS use timeline boundaries, skip empty cues and isolate ASS controls', async t => {
  const root = folder(t);
  const input: ExportInput = { ...base, format: 'srt', clips: [
    { ...shot, subtitle: '  第一行\r\n第二行 ', duration: .9999, start: 6 },
    { ...shot, duration: 3599.02 },
    { ...shot, subtitle: '{\\pos(0,0)}最后,一行' },
  ] };
  const file = join(root, '镜头.srt');
  await render(input, file);
  const text = readFileSync(file, 'utf8').trim().replace(/\r\n/g, '\n');
  assert.equal(text, '1\n00:00:00,000 --> 00:00:01,000\n第一行\n第二行\n\n2\n01:00:00,020 --> 01:00:01,020\n{\\pos(0,0)}最后,一行');
  const ass = join(root, '镜头.ass');
  await render({ ...input, format: 'ass', ratio: '9:16' }, ass);
  const script = readFileSync(ass, 'utf8');
  assert.ok(script.includes('PlayResY: 1920'));
  assert.ok(script.includes('第一行\\N第二行'));
  assert.ok(script.includes('Dialogue: 0,1:00:00.02,1:00:01.02'));
  assert.ok(!script.includes('{\\pos'));
});

test('rejects URLs, playlists, invalid timing, blank subtitles and failed overwrites', async t => {
  const root = folder(t);
  const output = join(root, 'output.mp4');
  writeFileSync(output, 'original');
  for (const path of ['https://example.invalid/video.mp4', '\\\\server\\untitled.mp4', 'other.webm', join(root, 'a.m3u8')]) {
    await assert.rejects(render({ ...base, clips: [{ ...shot, path }] }, output), /本机|素材/);
  }
  await assert.rejects(render({ ...base, clips: [{ ...shot, start: NaN }] }, output), /起点/);
  await assert.rejects(render({ ...base, format: 'srt' }, join(root, 'empty.srt')), /字幕/);
  assert.equal(readFileSync(output, 'utf8'), 'original');
  assert.deepEqual(readdirSync(root), ['output.mp4']);
});

test('MP4 respects trim, subtitle burn-in, silence, short voice, music loop and progress', binaries, async t => {
  const root = folder(t);
  const { clip, still, voice, music } = fixture(root);
  const output = join(root, 'output.mp4');
  const progress: number[] = [];
  await render({ ...base, music, subtitles: true, clips: [
    { ...shot, path: clip, start: .5, duration: .6, subtitle: '已裁切 · 场景 1', voice },
    { ...shot, path: still, duration: .5 },
    { ...shot, path: clip, muted: true, duration: .4 },
  ] }, output, n => progress.push(n));
  checkVideo(output, 1920, 1080, 1.5);
  assert.deepEqual(progress, [...new Set(progress)].sort((a, b) => a - b));
  assert.equal(progress[0], 0);
  assert.equal(progress.at(-1), 100);
  assert.ok(pixel(output, .2)[2] > 210); // Trimmed past red.
  assert.ok(pixel(output, .8)[1] > 100);
  assert.ok(pixel(output, 1.3)[0] > 210);
  const caption = encode('-ss', '0.2', '-i', output, '-frames:v', '1', '-vf', 'crop=900:200:500:880',
    '-pix_fmt', 'gray', '-f', 'rawvideo', '-');
  assert.ok(caption.some(v => v > 210), 'Burned-in text must be visible');
  assert.ok(level(output, .03, 900) > .01, 'voice');
  assert.ok(level(output, .3, 440) > .003, 'original sound');
  assert.ok(level(output, .3, 900) < .001, 'short voice padded with silence');
  assert.ok(level(output, 1.25, 220) > .002, 'looped music');
  assert.ok(level(output, 1.25, 440) < .001, 'muted original');
});

test('a single still fills the requested time in portrait and square exports', binaries, async t => {
  const root = folder(t);
  const { still, music } = fixture(root);
  for (const ratio of ['9:16', '1:1'] as const) {
    const output = join(root, ratio === '1:1' ? 'square.mp4' : 'portrait.mp4');
    await render({ ...base, ratio, music: ratio === '1:1' ? music : undefined,
      clips: [{ ...shot, path: still, duration: .67 }] }, output);
    checkVideo(output, 1080, ratio === '1:1' ? 1080 : 1920, .67);
    assert.ok(pixel(output, .59)[1] > 100);
    if (ratio === '1:1') assert.ok(level(output, .54, 220) > .01);
    else assert.ok(level(output, .54, 220) < .001);
  }
});

test('JPEG, WebP and a silent video can share a timeline with compressed music', binaries, async t => {
  const root = folder(t);
  const jpeg = join(root, 'image.jpg');
  const webp = join(root, 'image.webp');
  const silent = join(root, 'silent.webm');
  const music = join(root, 'music.mp3');
  const output = join(root, 'output.mp4');
  for (const file of [jpeg, webp]) {
    encode('-f', 'lavfi', '-i', 'color=green:s=126x90', '-frames:v', '1', '-threads', '1', file);
  }
  encode('-f', 'lavfi', '-i', 'color=blue:s=120x80:r=24:d=0.5', '-c:v', 'libvpx', '-an', silent);
  encode('-f', 'lavfi', '-i', 'sine=frequency=220:sample_rate=44100:duration=0.3', music);
  await render({ ...base, music, clips: [jpeg, webp, silent].map(path => ({ ...shot, path, duration: .31 })) }, output);
  checkVideo(output, 1920, 1080, .93);
  assert.ok(pixel(output, .81)[2] > 210);
  assert.ok(level(output, .72, 220) > .01);
});

test('Jianying draft has local media, editable tracks and source / target time ranges', binaries, async t => {
  const root = folder(t);
  const { still, clip, voice, music } = fixture(root);
  const output = join(root, '我的草稿');
  const project: ExportInput = { ...base, format: 'jianying', ratio: '9:16', subtitles: true, music,
    clips: [{ ...shot, path: still, duration: .5 }, { ...shot, path: clip, start: .3, duration: .5,
      muted: true, subtitle: '场景二', voice }, { ...shot, path: still, duration: .5 }] };
  await render(project, output);
  const content = JSON.parse(readFileSync(join(output, 'draft_content.json'), 'utf8'));
  const metadata = JSON.parse(readFileSync(join(output, 'draft_meta_info.json'), 'utf8'));
  assert.equal(content.duration, 1500000);
  assert.equal(metadata.tm_duration, content.duration);
  assert.equal(metadata.draft_id, content.id);
  assert.equal(resolve(metadata.draft_fold_path), output);
  assert.deepEqual(content.canvas_config, { width: 1080, height: 1920, ratio: '9:16' });
  const [picture, speech, background, text] = content.tracks;
  assert.equal(picture.segments.length, 3);
  assert.deepEqual(picture.segments[1].source_timerange, { start: 300000, duration: 500000 });
  assert.deepEqual(picture.segments[1].target_timerange, { start: 500000, duration: 500000 });
  assert.equal(picture.segments[1].volume, 0);
  assert.equal(picture.segments[0].material_id, picture.segments[2].material_id);
  assert.deepEqual(speech.segments[0].target_timerange, { start: 500000, duration: 200000 });
  assert.equal(background.segments.length, 6);
  assert.equal(text.segments[0].material_id, content.materials.texts[0].id);
  assert.equal(JSON.parse(content.materials.texts[0].content).text, '场景二');
  assert.ok(readFileSync(join(output, 'subtitles.srt'), 'utf8').includes('场景二'));
  const files = [...content.materials.videos, ...content.materials.audios];
  assert.equal(files.length, 4);
  for (const { path } of files) {
    assert.equal(resolve(path), join(output, 'Resources', basename(path)));
    assert.ok(existsSync(path));
  }
  await assert.rejects(render(project, output), /已存在/);
});

test('cancellation or a media error discards temporary files and preserves previous exports', binaries, async t => {
  const root = folder(t);
  const { still, clip } = fixture(root);
  const output = join(root, 'output.mp4');
  writeFileSync(output, 'previous');
  const disguised = join(root, 'invalid.mp4');
  writeFileSync(disguised, 'ffconcat version 1.0\nfile other.mp4\n');
  const before = readdirSync(root);
  await assert.rejects(render({ ...base, clips: [{ ...shot, path: disguised }] }, output), /读取素材/);
  await assert.rejects(render({ ...base, clips: [{ ...shot, path: clip, start: 2 }] }, output), /超出视频时长/);
  await assert.rejects(render({ ...base, clips: [{ ...shot, path: clip }] }, clip), /覆盖原素材/);
  const controller = new AbortController();
  let cancelled = 0;
  await assert.rejects(exportVideo({ ...base, clips: [{ ...shot, path: still, duration: 60 }] }, output, controller.signal, n => {
    if (n > 8 && n < 88) { cancelled = n; controller.abort(); }
  }), { name: 'AbortError' });
  assert.ok(cancelled > 8 && cancelled < 88);
  assert.equal(readFileSync(output, 'utf8'), 'previous');
  assert.deepEqual(readdirSync(root), before);
});
