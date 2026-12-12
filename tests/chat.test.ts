import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanGeneratedFollowUp } from '../src/main/ai-helper';
import { restoreDraft } from '../src/renderer/drafts';
import { errorText, modelRef } from '../src/renderer/utils';

test('failed sends restore attachments and preserve new typing in order', () => {
  const image = { id: 'img1', data: 'AQ==', mimeType: 'image/png', previewUrl: 'mock' };
  const draft = restoreDraft({ text: 'original', images: [image] }, { text: 'later', images: [] });
  assert.deepEqual(draft, { text: 'original\nlater', images: [image] });
});

test('provider names stay distinct for model IDs containing a slash', () => {
  const model = { id: 'org/model', name: 'Model', provider: 'gateway' };
  assert.equal(modelRef(model), 'gateway/org/model');
  assert.equal(modelRef({ ...model, provider: 'direct' }), 'direct/org/model');
});

test('suggestions cannot turn into terminal or extension commands', () => {
  assert.equal(cleanGeneratedFollowUp('建议追问：!echo hello'), null);
  assert.equal(cleanGeneratedFollowUp('/example'), null);
  assert.equal(cleanGeneratedFollowUp('建议追问：请解释这处修改'), '请解释这处修改');
});

test('desktop errors preserve the actual message without IPC details', () => {
  const e = new Error("Error invoking remote method 'pi:session:prompt': Error: Network unavailable");
  assert.equal(errorText(e), 'Network unavailable');
});
