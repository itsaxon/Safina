import assert from 'node:assert/strict';
import test from 'node:test';
import { botMention, scheduleDraft, visibleRequest } from '../src/renderer/bot-jobs';

test('only the explicit bot handle at the start opens a separate Pi job', () => {
  for (const text of ['user@pi', '@pi/file', 'debug @pi', '@pilot']) assert.equal(botMention(text), undefined);
  assert.equal(botMention('  @Pi，请帮忙整理 '), '请帮忙整理');
  assert.equal(botMention('@pi test'), 'test');
});
test('parse unambiguous schedule requests as reviewable drafts', () => {
  assert.deepEqual(scheduleDraft('每个工作日 09:15 整理代码'), {
    prompt: '整理代码', schedule: {kind:'weekly', time:'09:15', weekdays:[1,2,3,4,5]},
  });
  assert.deepEqual(scheduleDraft('每周日下午3点半检查项目'), {
    prompt: '检查项目', schedule: {kind:'weekly', time:'15:30', weekdays:[0]},
  });
  assert.deepEqual(scheduleDraft('every day at 12:30 pm check tests'), {
    prompt: 'check tests', schedule: {kind:'daily', time:'12:30'},
  });
  for (const text of ['daily at 25:10 check tests','每天 24:00 整理','每天 09:00','每天都要测试','每天25点测试']) {
    assert.equal(scheduleDraft(text), undefined);
  }
});
test('a background Pi confirmation cannot intercept a reply to another chat', () => {
  const queue = ['a','b'].map(sessionId => ({sessionId, id: '1', method: 'confirm' as const}));
  const sessions = [{id:'a', name:'Pi', botId:'pi' as const, createdAt:1, cwd:'/', status:'running' as const}];
  assert.equal(visibleRequest(queue, sessions, null), queue[1]);
  assert.equal(visibleRequest(queue, sessions, 'a'), queue[0]);
  assert.equal(visibleRequest(queue.slice(0,1), sessions, 'b'), undefined);
});
