import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import * as pi from '../src/main/pi-rpc';
import { writeDrama } from '../src/main/video-writer';
import type { AssetDraft, WriterInput } from '../src/shared/video';

const input: WriterInput = {
  action: 'plan', text: '雨停后，修表师在钟楼发现一封写给明天的信。', style: '黑白胶片',
  language: '简体中文', instruction: '固定机位，保留环境音。', assets: [], shots: [],
};
const assets: AssetDraft[] = [
  { kind: 'character', name: '修表师', prompt: '灰围裙，黑边圆眼镜' },
  { kind: 'scene', name: '钟楼', prompt: '雨后的斜光穿过铜齿轮' },
  { kind: 'prop', name: 'Letter A', prompt: '白色信封，红色火漆' },
];
const shot = { description: '拾起信件', prompt: '近景，缓慢推近', subtitle: '明天？', duration: 5 };

// Replace the sole CLI boundary for every test. No credentials, files or subprocesses.
function fakePi(t: TestContext, respond: (options: pi.PiPrintOptions) => string | Promise<string>) {
  const calls: pi.PiPrintOptions[] = [];
  t.mock.method(pi, 'runPiPrintPrompt', async (options: pi.PiPrintOptions) => {
    calls.push(options);
    return respond(options);
  });
  return calls;
}

test('plan parses a complete fenced response, merges aliases and resolves shot names', async t => {
  const script = '钟楼 内景 雨后\n修表师拾起信封。';
  const response = {
    script, assets: [...assets, { ...assets[2], name: ' ＬＥＴＴＥＲ   a ' }],
    shots: [{ ...shot, assets: [' 修表师 ', 'letter A', 'Letter A', '钟楼', '不存在的物品'], clip: 'unchecked' }],
  };
  const calls = fakePi(t, () => '<think>draft</think>\n```json\n' + JSON.stringify(response) + '\n```');
  const { signal } = new AbortController();
  assert.deepEqual(await writeDrama(input, signal), {
    script, assets, shots: [{ ...shot, assets: ['修表师', 'Letter A', '钟楼'] }],
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].model, undefined);
  assert.equal(calls[0].provider, undefined);
  assert.equal(calls[0].signal, signal);
  assert.match(calls[0].prompt, /黑白胶片/);
  assert.match(calls[0].prompt, /简体中文/);
  assert.ok(calls[0].prompt.includes(input.instruction));
});

test('rewrite passes the current pi model and sends creative data through stdin only', async t => {
  const calls = fakePi(t, () => JSON.stringify({ script: '  第一场\n钟声响起。  ', assets }));
  const request = { ...input, action: 'rewrite' as const, model: 'gateway/org/model:fast', instruction: '不要旁白\n"100%"' };
  const result = await writeDrama(request, new AbortController().signal);
  assert.deepEqual(result, { script: '第一场\n钟声响起。' });
  assert.equal(calls[0].provider, 'gateway');
  assert.equal(calls[0].model, request.model);
  assert.ok(calls[0].prompt.includes(JSON.stringify(request.instruction)));
  assert.ok(!calls[0].systemPrompt?.includes(input.text));
});

test('extract and storyboard return only the requested fields and do not forward file IDs', async t => {
  const calls = fakePi(t, () => JSON.stringify({ assets, shots: [{ ...shot, assets: ['钟楼', '钟楼'] }] }));
  const { signal } = new AbortController();
  assert.deepEqual(await writeDrama({ ...input, action: 'extract' }, signal), { assets });
  const existing = assets.map(item => ({ ...item, versions: ['private-file-id'], image: 'private-image-id' }));
  assert.deepEqual(await writeDrama({ ...input, action: 'storyboard', assets: existing }, signal),
    { shots: [{ ...shot, assets: ['钟楼'] }] });
  assert.doesNotMatch(calls[1].prompt, /private-/);
  assert.ok(calls[1].prompt.includes(assets[2].prompt));
});

test('prompt batches restore the original order, dialogue and timing even if the model reverses rows', async t => {
  const shots = Array.from({ length: 24 }, (_, i) => ({
    ...shot, prompt: '', description: ' 分镜 ' + i, subtitle: '保留\n' + i, duration: i === 0 ? 2.25 : 8.5 + i,
  }));
  const calls = fakePi(t, options => {
    const data = JSON.parse(options.prompt.split('\n').at(-1)!) as { shots: { index: number }[] };
    return JSON.stringify({
      shots: data.shots.reverse().map(({ index }) => ({ index, ...shot, duration: 99, prompt: '运镜 ' + index })),
    });
  });
  const result = await writeDrama({ ...input, action: 'prompts', text: '', shots }, new AbortController().signal);
  assert.ok(calls.length > 1);
  assert.deepEqual(result.shots, shots.map((row, i) => ({ ...row, prompt: '运镜 ' + (i + 1), assets: [] })));
  assert.ok(shots.every(row => !row.prompt));
});

test('invalid or incomplete model replies cannot replace existing work', async t => {
  const { signal } = new AbortController();
  let reply = 'not JSON';
  fakePi(t, () => reply);
  await assert.rejects(writeDrama(input, signal), /JSON/);
  reply = JSON.stringify({ assets, script: '草稿', shots: [] });
  await assert.rejects(writeDrama(input, signal), /分镜/);
  reply = JSON.stringify({ assets: [{ ...assets[0], kind: 'other' }] });
  await assert.rejects(writeDrama({ ...input, action: 'extract' }, signal), /素材类型/);
  reply = JSON.stringify({ assets: [assets[0], { ...assets[0], kind: 'scene' }] });
  await assert.rejects(writeDrama({ ...input, action: 'extract' }, signal), /重名/);
  reply = JSON.stringify({ shots: [{ ...shot, duration: 16 }] });
  await assert.rejects(writeDrama({ ...input, action: 'storyboard' }, signal), /时长/);
  reply = JSON.stringify({ shots: Array(101).fill(shot) });
  await assert.rejects(writeDrama({ ...input, action: 'storyboard' }, signal), /100/);
  const optimize = { ...input, action: 'prompts' as const, shots: [shot, shot] };
  reply = JSON.stringify({ shots: [{ index: 1, prompt: '近景' }] });
  await assert.rejects(writeDrama(optimize, signal), /数量不足/);
  reply = JSON.stringify({ shots: [{ index: 2, prompt: '近景' }, { index: 2, prompt: '全景' }] });
  await assert.rejects(writeDrama(optimize, signal), /编号/);
});

test('reject empty or oversized sources and invalid model references before launching pi', async t => {
  const calls = fakePi(t, () => '');
  const { signal } = new AbortController();
  await assert.rejects(writeDrama({ ...input, text: '  ' }, signal), /原文/);
  await assert.rejects(writeDrama({ ...input, text: '字'.repeat(60_001) }, signal), /60000/);
  await assert.rejects(writeDrama({ ...input, model: 'provider/--tools' }, signal), /模型/);
  await assert.rejects(writeDrama({ ...input, action: 'prompts' }, signal), /分镜/);
  await assert.rejects(writeDrama({ ...input, action: 'prompts', shots: [{ ...shot, duration: NaN }] }, signal), /时长/);
  assert.equal(calls.length, 0);
});

test('a canceled step cannot return a late result or start another prompt batch', async t => {
  const controller = new AbortController();
  const calls = fakePi(t, () => {
    controller.abort();
    return JSON.stringify({ shots: [] });
  });
  const request = { ...input, action: 'prompts' as const, shots: Array(20).fill(shot) };
  await assert.rejects(writeDrama(request, controller.signal), { name: 'AbortError' });
  await assert.rejects(writeDrama(request, controller.signal), { name: 'AbortError' });
  assert.equal(calls.length, 1);
});

test('provider errors have actionable messages without raw stderr', async t => {
  let failure = 'Timed out after 180000ms';
  fakePi(t, () => { throw new Error(failure); });
  const { signal } = new AbortController();
  await assert.rejects(writeDrama(input, signal), /超时/);
  failure = 'secret details in provider stderr';
  await assert.rejects(writeDrama(input, signal), (error: Error) => /模型配置/.test(error.message) && !error.message.includes(failure));
});
