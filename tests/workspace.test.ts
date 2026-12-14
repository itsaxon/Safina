import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { getWorkspaceDiff, previewWorkspaceFile, resolveWorkspaceFile } from '../src/main/workspace-tools';

function fixture(t: TestContext) {
  const temp = path.resolve(os.tmpdir());
  const root = fs.mkdtempSync(path.join(temp, 'safine-diff-'));
  t.after(() => {
    assert.equal(path.dirname(root), temp);
    assert.match(path.basename(root), /^safine-diff-/);
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  });
  const git = (...args: string[]) => execFileSync('git', [
    '-c', 'user.name=Safine Test', '-c', 'user.email=test@example.invalid',
    '-c', 'core.hooksPath=disabled-test-hooks', '-c', 'commit.gpgSign=false',
    '-c', 'core.autocrlf=false', ...args,
  ], { cwd: root, windowsHide: true, stdio: 'pipe' });
  const write = (filename: string, data: string) => fs.writeFileSync(path.join(root, filename), data);
  return { root, git, write };
}

test('workspace previews reject traversal, junctions, binary data and oversized files', async (t) => {
  const { root, write } = fixture(t);
  const child = path.join(root, 'child');
  fs.mkdirSync(child);
  write('child/readme.txt', 'Hello, Safine');
  write('child/data.dat', 'this\0is binary');
  write('child/large.txt', 'a'.repeat(512 * 1024 + 1));
  write('outside.txt', 'private');
  fs.symlinkSync(root, path.join(child, 'junction'), 'junction');
  assert.deepEqual(await previewWorkspaceFile(child, 'readme.txt'), { kind: 'text', content: 'Hello, Safine' });
  assert.equal((await previewWorkspaceFile(child, 'large.txt')).kind, 'unsupported');
  assert.equal((await previewWorkspaceFile(child, 'data.dat')).kind, 'unsupported');
  for (const invalid of ['../outside.txt', path.join(root, 'outside.txt'), 'junction/outside.txt', 'readme.txt:stream']) {
    await assert.rejects(resolveWorkspaceFile(child, invalid));
  }
});

test('distinguishes a new Git repository from an ordinary directory before the first commit', async (t) => {
  const { root, git, write } = fixture(t);
  assert.equal((await getWorkspaceDiff(root)).isGitRepo, false);
  git('init', '-b', 'first');
  assert.deepEqual(await getWorkspaceDiff(root), {
    isGitRepo: true, branch: 'first', files: [], totalAdditions: 0, totalDeletions: 0,
  });

  write('初 稿.md', '甲\n');
  git('add', '--', '初 稿.md');
  write('初 稿.md', '甲\n乙\n');
  write('未跟踪.md', '丙\n');
  write('空文件.md', '');
  const diff = await getWorkspaceDiff(root);
  assert.equal(diff.totalAdditions, 3);
  assert.equal(diff.totalDeletions, 0);
  assert.equal(diff.files.length, 3);
  const staged = diff.files.find((f) => f.path === '初 稿.md');
  assert.equal(staged?.status, 'A');
  assert.equal(staged.additions, 2);
  assert.match(staged.diff, /\+甲\r?\n\+乙/);
  assert.equal(diff.files.find((f) => f.path === '未跟踪.md')?.additions, 1);
  assert.equal(diff.files.find((f) => f.path === '空文件.md')?.additions, 0);
});

test('matches renamed and modified UTF-8 paths, spaces and untracked files from a subdirectory', async (t) => {
  const { root, git, write } = fixture(t);
  git('init', '-b', 'main');
  git('config', 'core.quotePath', 'true');
  git('config', 'status.renames', 'true');
  git('config', 'diff.renames', 'true');
  fs.mkdirSync(path.join(root, '子目录'));
  write('旧文档.md', 'one\ntwo\nthree\nfour\n');
  write('子目录/改 动.txt', '旧文本\n');
  git('add', '--all');
  git('commit', '-m', 'fixture');
  git('mv', '旧文档.md', '新 文档.md');
  write('新 文档.md', 'one\ntwo\nthree\nfour\n新增内容\n');
  write('子目录/改 动.txt', '新文本\n');
  write('另一个文件.txt', 'outside subdir\n');
  const diff = await getWorkspaceDiff(path.join(root, '子目录'));
  assert.equal(diff.files.length, 3);
  assert.equal(diff.totalAdditions, 3);
  assert.equal(diff.totalDeletions, 1);
  const renamed = diff.files.find((f) => f.path === '新 文档.md');
  assert.equal(renamed?.status, 'R');
  assert.match(renamed.diff, /rename from 旧文档.md/);
  assert.match(renamed.diff, /\+新增内容/);
  const mod = diff.files.find((f) => f.path === '子目录/改 动.txt');
  assert.equal(mod?.status, 'M');
  assert.match(mod.diff, /-旧文本\r?\n\+新文本/);
  assert.match(diff.files.find((f) => f.path === '另一个文件.txt')?.diff ?? '', /\+outside subdir/);
});
