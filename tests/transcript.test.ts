import assert from 'node:assert/strict';
import test from 'node:test';
import type { TranscriptItem } from '../src/shared/types';
import { createTranscriptSelector, groupTranscript, turnSpeed, type RenderEntry } from '../src/renderer/transcript';

const user: TranscriptItem = {
  kind: 'message', seq: 1, entryId: 'user-id', role: 'user', text: '检查文件',
};
const preamble: TranscriptItem = {
  kind: 'message', seq: 2, role: 'assistant', text: '先检查一下。', thinking: '准备读取',
  thinkingMs: 100, turnStats: { inputTokens: 100, outputTokens: 20, durationMs: 200 },
};
const tool: TranscriptItem = {
  kind: 'tool', seq: 3,
  call: { id: 'a', name: 'read', status: 'error', error: 'missing', output: 'missing' },
};
const answer: TranscriptItem = {
  kind: 'message', seq: 4, role: 'assistant', text: '文件不存在。', thinking: '整理结果',
  turnStats: { inputTokens: 150, outputTokens: 30, durationMs: 800, model: 'final' },
};

function onlyReply(entries: RenderEntry[]) {
  const replies = entries.filter((entry) => entry.kind === 'reply');
  assert.equal(replies.length, 1);
  return replies[0];
}

test('progress preambles read as complete sentences instead of trailing colons', () => {
  const zhReply = onlyReply(groupTranscript([user, { ...preamble, text: '先量取参考图与现状差异：' }, tool, answer]));
  const zhStep = zhReply.steps[1];
  assert.ok(zhStep.kind === 'progress');
  assert.equal(zhStep.text, '先量取参考图与现状差异。');
  const enReply = onlyReply(groupTranscript([user, { ...preamble, text: 'Checking the sidebar metrics:' }, tool, answer]));
  const enStep = enReply.steps[1];
  assert.ok(enStep.kind === 'progress');
  assert.equal(enStep.text, 'Checking the sidebar metrics.');
});

test('one user turn has one answer, one ordered timeline and one set of stats', () => {
  const items = [user, preamble, tool, answer];
  const original = structuredClone(items);
  const entries = groupTranscript(items);
  assert.deepEqual(entries[0], { kind: 'item', item: user });
  const reply = onlyReply(entries);
  assert.equal(reply.text, answer.text);
  assert.deepEqual(reply.steps.map((step) => step.kind), ['thinking', 'progress', 'tool', 'thinking']);
  assert.deepEqual(reply.steps[1], { kind: 'progress', key: 'progress-2', text: preamble.text });
  assert.deepEqual(reply.steps[2], { kind: 'tool', key: 'tool-3', call: tool.call });
  assert.deepEqual(reply.turnStats, {
    inputTokens: 250, outputTokens: 50, durationMs: 1000, tokPerSec: 50, model: 'final',
  });
  assert.deepEqual(items, original);
});

test('reply time belongs to the final text, independent of tools and missing telemetry', () => {
  const finalTime = Date.UTC(2026, 5, 1, 7, 55);
  const reply = onlyReply(groupTranscript([
    user, { ...preamble, timestamp: finalTime - 60_000 }, tool, { ...answer, timestamp: finalTime },
    { ...tool, seq: 5, call: { id: 'b', name: 'read', status: 'ok' } },
  ]));
  assert.equal(reply.timestamp, finalTime);
  assert.equal(reply.turnStats?.model, 'final');
  assert.equal(turnSpeed(reply.turnStats), 50);
  const unrecorded = onlyReply(groupTranscript([user, { ...answer, turnStats: undefined }]));
  assert.equal(unrecorded.timestamp, undefined);
  assert.equal(unrecorded.turnStats, undefined);
});

test('reply rates require actual speeds or paired measurements from the same message', () => {
  assert.equal(turnSpeed(answer.turnStats), 37.5);
  assert.equal(turnSpeed({ model: 'test' }), undefined);
  assert.equal(turnSpeed({ tokPerSec: Infinity }), undefined);
  assert.equal(turnSpeed({ outputTokens: 10, durationMs: 0 }), undefined);
  const partial = onlyReply(groupTranscript([
    user, { ...preamble, turnStats: { durationMs: 1_500 } }, tool, { ...answer, turnStats: { outputTokens: 200 } },
  ]));
  assert.equal(turnSpeed(partial.turnStats), undefined);
  const recorded = onlyReply(groupTranscript([
    user, { ...preamble, turnStats: { model: 'early' } }, tool,
    { ...answer, turnStats: { model: 'final', tokPerSec: 75 } },
  ]));
  assert.equal(turnSpeed(recorded.turnStats), 75);
});

test('streaming folds the running preamble into the timeline until a nonempty answer arrives', () => {
  const start = [user, preamble, tool];
  const waiting = onlyReply(groupTranscript([...start, {
    ...answer, text: '', thinkingStreaming: true, streaming: true,
  }], true));
  assert.equal(waiting.text, '');
  assert.equal(waiting.streaming, true);
  assert.deepEqual(waiting.steps.map((step) => step.kind), ['thinking', 'progress', 'tool', 'thinking']);
  const partial = onlyReply(groupTranscript([...start, { ...answer, text: '文件', streaming: true }], true));
  assert.equal(partial.key, waiting.key);
  assert.equal(partial.text, '文件');
  assert.equal(partial.streaming, true);
  const final = onlyReply(groupTranscript([...start, answer]));
  assert.equal(final.key, partial.key);
  assert.equal(final.streaming, false);
});

test('a running colon preamble is folded and completed, an aborted one stays visible', () => {
  const colon = { ...preamble, text: '先量取参考图与现状差异：' };
  const running = onlyReply(groupTranscript([user, colon, tool], true));
  assert.equal(running.text, '');
  const step = running.steps.find((s) => s.kind === 'progress');
  assert.ok(step && step.kind === 'progress');
  assert.equal(step.text, '先量取参考图与现状差异。');
  const aborted = onlyReply(groupTranscript([user, colon, tool, {
    kind: 'notice', seq: 9, code: 'aborted', text: 'Assistant response aborted', level: 'info',
  }]));
  assert.equal(aborted.text, '先量取参考图与现状差异。');
});

test('interrupted work preserves its only text and a single retry notice', () => {
  const notice: TranscriptItem = {
    kind: 'notice', seq: 4, code: 'aborted', text: 'Assistant response aborted', level: 'info',
  };
  const entries = groupTranscript([user, preamble, tool, notice, { ...notice, seq: 5 }]);
  assert.equal(onlyReply(entries).text, preamble.text);
  assert.equal(entries.length, 3);
  assert.deepEqual(entries[2], { kind: 'item', item: notice });
});

test('adjacent text parts stay together, notices stay visible and new user messages start fresh', () => {
  const notice: TranscriptItem = {
    kind: 'notice', seq: 3, text: 'Context compacted', level: 'info',
  };
  const secondUser = { ...user, seq: 5, entryId: 'second-user' };
  const items = [user, preamble, notice, answer, secondUser, { ...answer, seq: 6 }];
  const entries = groupTranscript(items, true);
  const first = onlyReply(entries.slice(0, 3));
  assert.equal(first.text, `${preamble.text}\n\n${answer.text}`);
  assert.equal(first.streaming, false);
  assert.deepEqual(entries[1], { kind: 'item', item: notice });
  assert.deepEqual(entries[3], { kind: 'item', item: secondUser });
  const second = onlyReply(entries.slice(4));
  assert.equal(second.text, answer.text);
  assert.equal(second.streaming, true);
  assert.equal(second.turnStats, undefined);
  assert.deepEqual(onlyReply(groupTranscript(items).slice(4)).turnStats, answer.turnStats);
});

test('a truncated history may begin with tool calls and include multiple tool rounds', () => {
  const entries = groupTranscript([
    tool,
    { ...preamble, seq: 4, entryId: 'a1' },
    { ...tool, seq: 5, call: { id: 'b', name: 'read', status: 'ok' } },
    { ...answer, seq: 6, entryId: 'a2' },
  ]);
  const reply = onlyReply(entries);
  assert.equal(reply.text, answer.text);
  assert.deepEqual(reply.steps.map((s) => s.kind), ['tool', 'thinking', 'progress', 'tool', 'thinking']);
});

test('command results written in the answer stay visible and copyable', () => {
  const output = '检查结果\n\n```text\nfile.txt\n```';
  const reply = onlyReply(groupTranscript([user, { ...preamble, text: output }, tool, answer]));
  assert.equal(reply.text, `${output}\n\n${answer.text}`);
  assert.ok(!reply.steps.some((step) => step.kind === 'progress'));
});

test('retry notices and system messages stay ordered without duplicating the answer', () => {
  const retry: TranscriptItem = { kind: 'notice', seq: 3, level: 'warn', text: 'Retrying' };
  const system: TranscriptItem = { kind: 'message', seq: 5, role: 'system', text: 'Context compacted' };
  const error: TranscriptItem = { kind: 'notice', seq: 7, level: 'error', text: 'Request failed' };
  const entries = groupTranscript([
    user, preamble, retry, { ...retry, seq: 4 }, system, { ...preamble, seq: 6 }, error,
  ]);
  assert.equal(onlyReply(entries).text, preamble.text);
  assert.deepEqual(entries.map((e) => e.kind === 'reply' ? 'reply' : e.item.seq), [1, 3, 5, 'reply', 7]);
});

test('streaming over a long session reuses completed replies but invalidates on history changes', () => {
  const items = Array.from({ length: 500 }, (_, i) => [
    { ...user, seq: i * 4 + 1 },
    { ...preamble, seq: i * 4 + 2 },
    { ...tool, seq: i * 4 + 3 },
    { ...answer, seq: i * 4 + 4 },
  ]).flat();
  const select = createTranscriptSelector();
  const first = select(items, true);
  const next = items.slice();
  next[next.length - 1] = { ...answer, seq: items.length, text: '新内容' };
  const updated = select(next, true);
  assert.equal(updated.length, 1000);
  assert.equal(first[997], updated[997]);
  assert.equal(onlyReply(updated.slice(-1)).text, '新内容');
  const edited = next.slice();
  edited[0] = { ...user, entryId: 'new-entry-id' };
  assert.deepEqual(select(edited, false), groupTranscript(edited, false));
  assert.deepEqual(select([user, answer], false), groupTranscript([user, answer], false));
});
