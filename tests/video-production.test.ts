import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyWriting, assignStill, assignTake, blankEpisode, blankShot, depicted, fileUrl,
  movieInput, snapshot, stillRefs,
} from '../src/renderer/components/video/production';
import type { Drama, VideoFile, VideoProvider } from '../src/shared/video';

function fixture() {
  const episode = blankEpisode('第一集', '窗边的钟忽然响起');
  const project: Drama = {
    id: 'clock', title: '凌晨三点', ratio: '9:16', style: '黑白胶片', language: '中文',
    episodes: [episode], updated: 0, assets: [
      { id: 'artist', name: 'Mei', kind: 'character', prompt: '白色外套', voice: 'line.wav', image: 'mei.png', versions: ['mei.png'] },
      { id: 'room', name: '客厅', kind: 'scene', prompt: '暗红窗帘', image: 'room.png', versions: ['room.png'] },
      { id: 'clock', name: '闹钟', kind: 'prop', prompt: '黄铜外壳', versions: [] },
    ],
  };
  return { project, episode };
}

test('extraction preserves unique asset names across categories and episodes', () => {
  const { project, episode } = fixture();
  const prop = { kind: 'prop' as const, name: '  ＭＥＩ ', prompt: '客厅墙上的挂钟' };
  assert.throws(() => applyWriting(project,episode,'extract',{ assets: [prop] }), /重名/);
  applyWriting(project,episode,'extract',{ assets: [{ ...prop, kind: 'character' }] });
  assert.equal(project.assets.length, 3);
  assert.equal(project.assets[0].image, 'mei.png');
});

test('new episodes and shots have distinct identities and snapshot history is deep and bounded', () => {
  const { episode } = fixture();
  assert.notEqual(episode.id, blankEpisode(episode.title).id);
  snapshot(episode);
  assert.equal(episode.history.length, 0);
  const shot = blankShot();
  assert.notEqual(shot.id, blankShot().id);
  assert.equal(shot.duration, 5);
  shot.frames.push('photo.png');
  episode.shots.push(shot);
  snapshot(episode);
  shot.frames.push('next.png');
  assert.deepEqual(episode.history[0].shots[0].frames, ['photo.png']);
  for (let i = 0; i < 17; i++) {
    episode.script = '版本 ' + i;
    snapshot(episode);
  }
  assert.equal(episode.history.length, 15);
  assert.equal(episode.history[0].script, '版本 16');
  assert.equal(episode.history.at(-1)?.script, '版本 2');
});

test('a complete plan resolves names against existing and newly extracted assets without losing media', () => {
  const { project, episode } = fixture();
  const original = structuredClone(project.assets[0]);
  episode.script = '原剧本';
  applyWriting(project, episode, 'plan', {
    script: '新剧本',
    assets: [
      { name: ' ＭＥＩ ', kind: 'character', prompt: '重复角色' },
      { name: '信封', kind: 'prop', prompt: '蓝色信封' },
    ],
    shots: [
      { description: '读取来信', prompt: '手部特写', subtitle: '这么晚了。', duration: 10, assets: ['mei', '信封', 'Mei', '未知'] },
      { description: '窗帘微动', prompt: '固定远景', subtitle: '', duration: 5, assets: [] },
    ],
  });
  assert.equal(episode.history[0].script, '原剧本');
  assert.equal(episode.source, '窗边的钟忽然响起');
  assert.equal(episode.script, '新剧本');
  assert.equal(project.assets.length, 4);
  assert.deepEqual(project.assets[0], original);
  assert.deepEqual(episode.shots[0].assets, ['artist', project.assets[3].id]);
  assert.equal(episode.shots[0].mode, 'reference');
  assert.equal(episode.shots[1].mode, 'text');
  assert.deepEqual(episode.shots.map(s => s.duration), [10, 5]);
  const before = structuredClone(episode);
  applyWriting(project, episode, 'extract', { assets: [{ name: '信封', kind: 'prop', prompt: '再次提取' }] });
  assert.equal(project.assets.length, 4);
  assert.deepEqual(episode, before);
});

test('prompt optimization changes only ordered prompts and preserves a restorable snapshot', () => {
  const { project, episode } = fixture();
  episode.shots = [2.25, 26.5].map((duration, i) => ({
    ...blankShot(), duration, description: '原描述 ' + i, subtitle: '原台词 ' + i, prompt: '原镜头 ' + i,
    assets: ['artist'], frames: ['a.png'], versions: ['b.mp4'], clip: 'b.mp4', start: 0.5,
    mode: 'first', muted: true, voice: 'line.wav',
  }));
  const before = structuredClone(episode.shots);
  const shots = ['推近', '拉远'].map(prompt => ({
    prompt, description: '被忽略', duration: 15, subtitle: '被忽略', assets: ['room'],
  }));
  applyWriting(project, episode, 'prompts', { shots });
  const expected = before.map((row, i) => ({ ...row, prompt: shots[i].prompt }));
  assert.deepEqual(episode.shots, expected);
  assert.deepEqual(episode.history[0].shots, before);
  assert.throws(() => applyWriting(project, episode, 'prompts', { shots: shots.slice(1) }), /数量/);
  assert.deepEqual(episode.shots, expected);
});

test('reusing a look or a take moves it to the front without duplicate versions and resets trimming', () => {
  const { project } = fixture();
  const actor = project.assets[0], shot = blankShot();
  const clip = (id: string): VideoFile => ({ id, created: 0, name: '片段', kind: 'video' });
  assignStill(actor, 'coat.png');
  assignStill(actor, 'mei.png');
  assert.equal(actor.image, 'mei.png');
  assert.deepEqual(actor.versions, ['mei.png', 'coat.png']);
  assert.equal(actor.voice, 'line.wav');
  assignTake(shot, clip('a.mp4'));
  assignTake(shot, clip('b.mp4'));
  shot.start = 1.8;
  assignTake(shot, clip('a.mp4'));
  assert.equal(shot.start, 0);
  assert.equal(shot.clip, 'a.mp4');
  assert.deepEqual(shot.versions, ['a.mp4', 'b.mp4']);
  assert.equal(fileUrl('a #b.mp4'), 'safina-video://library/a%20%23b.mp4');
});

test('explicit assets and @mentions share ordered deduplicated still references', () => {
  const { project } = fixture();
  const shot = blankShot();
  shot.prompt = '@Mei 走进 @客厅，@Mei 看向挂钟';
  shot.frames = ['first.png', 'last.png', 'first.png', 'room.png'];
  shot.assets = ['room', 'clock', 'removed'];
  assert.deepEqual(depicted(project, shot).map(a => a.id), ['artist', 'room', 'clock']);
  assert.deepEqual(stillRefs(project, shot), ['first.png', 'last.png', 'room.png', 'mei.png']);
  for (const [mode, expected] of [
    ['text', []], ['first', ['first.png']], ['frames', ['first.png', 'last.png']],
    ['reference', ['first.png', 'last.png', 'room.png', 'mei.png']],
  ] as const) {
    shot.mode = mode;
    assert.deepEqual(movieInput(project, shot, 'ark', false).references, expected);
  }
  shot.frames = Array.from({ length: 14 }, (_, i) => i + '.png');
  assert.deepEqual(movieInput(project, shot, 'wan', false).references, shot.frames.slice(0, 10));
  assert.deepEqual(movieInput(project, shot, 'ark', false).references, shot.frames.slice(0, 9));
});

test('missing asset pictures fall back to visual descriptions, dialogue is optional, and generation rounds up without mutating cuts', () => {
  const { project } = fixture();
  const shot = blankShot();
  shot.mode = 'reference';
  shot.assets = ['clock'];
  shot.description = '秒针开始移动';
  shot.subtitle = '时间到了';
  const request = movieInput(project, shot, 'ark', true);
  assert.deepEqual(request, {
    provider: 'ark', ratio: '9:16', duration: 5, mode: 'text', audio: true, references: [],
    prompt: '黑白胶片\n秒针开始移动\n时间到了\n闹钟 黄铜外壳',
  });
  assert.doesNotMatch(movieInput(project, shot, 'ark', false).prompt, /时间到了/);
  assert.equal(shot.mode, 'reference');
  for (const provider of ['ark', 'minimax', 'wan'] as VideoProvider[]) {
    const limits = provider === 'wan' ? [2, 6, 30] : [4, 6, 15];
    [0.5, 5.01, 40].forEach((duration, i) => {
      shot.duration = duration;
      assert.equal(movieInput(project, shot, provider, false).duration, limits[i]);
      assert.equal(shot.duration, duration);
    });
  }
});
