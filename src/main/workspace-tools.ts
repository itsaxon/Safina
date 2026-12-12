import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  DiffFileEntry,
  PiCommandInfo,
  WorkspaceDiffResult,
  WorkspaceFileEntry,
} from '../shared/types';

const SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'release',
  '.next',
  '.nuxt',
  '.turbo',
  '.cache',
  'coverage',
  'target',
  'out',
  '__pycache__',
  '.venv',
  'venv',
]);

const MAX_FILES = 1500;
const FILE_CACHE_TTL_MS = 15_000;
const fileCache = new Map<string, { at: number; items: WorkspaceFileEntry[] }>();

export function listWorkspaceFiles(cwd: string): WorkspaceFileEntry[] {
  const normalized = path.resolve(cwd);
  const cached = fileCache.get(normalized);
  if (cached && Date.now() - cached.at < FILE_CACHE_TTL_MS) {
    return cached.items;
  }

  const items: WorkspaceFileEntry[] = [];
  if (!fs.existsSync(normalized)) return items;

  const queue: string[] = [normalized];
  while (queue.length > 0 && items.length < MAX_FILES) {
    const dir = queue.shift()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (items.length >= MAX_FILES) break;
      const name = entry.name;
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(name)) continue;
        if (name.startsWith('.') && name !== '.pi' && name !== '.github') continue;
        queue.push(path.join(dir, name));
      } else if (entry.isFile()) {
        const full = path.join(dir, name);
        const rel = path.relative(normalized, full).replace(/\\/g, '/');
        const slash = rel.lastIndexOf('/');
        items.push({
          path: rel,
          name,
          dir: slash >= 0 ? rel.slice(0, slash) : '',
        });
      }
    }
  }

  items.sort((a, b) => a.path.localeCompare(b.path));
  fileCache.set(normalized, { at: Date.now(), items });
  return items;
}

/** Resolve both sides of the boundary, including junctions in a parent directory. */
export async function resolveWorkspaceFile(cwd: string, name: string) {
  if (!path.isAbsolute(cwd) || path.isAbsolute(name) || /[\0\r\n:]/.test(name)
    || name.split(/[\\/]/).some((part) => part === '..' || part === '.git')) {
    throw new Error('Invalid workspace path');
  }
  const root = await fs.promises.realpath(cwd);
  const file = await fs.promises.realpath(path.resolve(root, name));
  const rel = path.relative(root, file);
  if (!rel || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)
    || !(await fs.promises.stat(file)).isFile()) throw new Error('Not a workspace file');
  return file;
}

export async function previewWorkspaceFile(cwd: string, name: string) {
  const file = await resolveWorkspaceFile(cwd, name);
  const images: Record<string, string> = {
    '.png': 'png', '.jpg': 'jpeg', '.jpeg': 'jpeg', '.webp': 'webp', '.gif': 'gif', '.avif': 'avif',
  };
  const type = images[path.extname(file).toLowerCase()];
  const unsupported = { kind: 'unsupported', content: '' } as const;
  const handle = await fs.promises.open(file, 'r');
  try {
    const { size } = await handle.stat();
    if (size > (type ? 8 * 1024 * 1024 : 512 * 1024)) return unsupported;
    const bytes = Buffer.alloc(size);
    let pos = 0;
    while (pos < size) {
      const { bytesRead } = await handle.read(bytes, pos, size - pos, pos);
      if (!bytesRead) return unsupported;
      pos += bytesRead;
    }
    if (type) return { kind: 'image', content: 'data:image/' + type + ';base64,' + bytes.toString('base64') };
    if (bytes.includes(0)) return unsupported;
    try {
      return { kind: 'text', content: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
    } catch { return unsupported; }
  } finally { await handle.close(); }
}

function runGit(cwd: string, args: string[], timeoutMs = 8_000): Promise<{ ok: boolean; stdout: string }> {
  return new Promise((resolve) => {
    const child = execFile(
      'git',
      args,
      { cwd, timeout: timeoutMs, windowsHide: true, maxBuffer: 6 * 1024 * 1024 },
      (error, stdout) => {
        if (error) resolve({ ok: false, stdout: '' });
        else resolve({ ok: true, stdout: stdout || '' });
      },
    );
    // An empty stdin lets git hash-object calculate the empty tree without writing it.
    child.stdin?.end();
  });
}

function parsePorcelainStatus(xy: string): DiffFileEntry['status'] {
  if (xy === '??') return '?';
  if (xy.includes('D')) return 'D';
  if (xy.includes('A')) return 'A';
  if (xy.includes('R')) return 'R';
  return 'M';
}

function buildUntrackedDiff(cwd: string, relPath: string): { diff: string; additions: number } {
  try {
    const full = path.join(cwd, relPath);
    const stat = fs.lstatSync(full);
    if (!stat.isFile() || stat.size > 200_000) return { diff: '', additions: 0 };
    const raw = fs.readFileSync(full, 'utf8');
    if (!raw || raw.includes('\0')) return { diff: '', additions: 0 };
    const lines = raw.split(/\r?\n/);
    if (lines.at(-1) === '') lines.pop();
    const capped = lines.slice(0, 200);
    const body = capped.map((l) => `+${l}`).join('\n');
    const more = lines.length > 200 ? `\n+... (${lines.length - 200} more lines)` : '';
    return {
      diff: `--- /dev/null\n+++ b/${relPath}\n@@ -0,0 +1,${capped.length} @@\n${body}${more}`,
      additions: lines.length,
    };
  } catch {
    return { diff: '', additions: 0 };
  }
}

type FileChange = Pick<DiffFileEntry, 'additions' | 'deletions' | 'diff'>;

async function trackedChanges(root: string): Promise<Map<string, FileChange>> {
  // NUL-delimited numstat gives exact paths and follows patch order, including renames.
  const diff = (base: string, patch: boolean) => runGit(root, [
    '-c', 'core.quotePath=false', 'diff', '--no-color', '--no-ext-diff', '--no-textconv',
    '--numstat', '-z', ...(patch ? ['-p', '-U3'] : []), base, '--',
  ]);
  let base = 'HEAD';
  let result = await diff(base, true);
  if (!result.ok) {
    const head = await runGit(root, ['rev-parse', '--verify', '--quiet', 'HEAD']);
    if (!head.ok) {
      // Before the first commit, compare the entire working tree against an empty tree.
      const empty = await runGit(root, ['hash-object', '-t', 'tree', '--stdin']);
      if (!empty.ok) throw new Error('Could not read Git history');
      base = empty.stdout.trim();
      result = await diff(base, true);
    }
    // Large patches can exceed the output limit. Keep the file counts available.
    if (!result.ok) result = await diff(base, false);
    if (!result.ok) throw new Error('Could not read Git changes');
  }

  const changes = new Map<string, FileChange>();
  const boundary = result.stdout.indexOf('\0\0');
  const stats = (boundary < 0 ? result.stdout : result.stdout.slice(0, boundary)).split('\0');
  const patches = boundary < 0 ? [] : result.stdout.slice(boundary + 2).split(/^(?=diff --git )/m);
  let patchIndex = 0;
  for (let i = 0; i < stats.length; i++) {
    const match = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(stats[i]);
    if (!match) continue;
    let filename = match[3];
    if (!filename) {
      // A rename or copy has an empty path followed by the source and destination.
      i += 2;
      filename = stats[i];
    }
    changes.set(filename, {
      additions: Number(match[1]) || 0,
      deletions: Number(match[2]) || 0,
      diff: patches[patchIndex++]?.slice(0, 60_000) ?? '',
    });
  }
  return changes;
}

export async function getWorkspaceDiff(cwd: string): Promise<WorkspaceDiffResult> {
  if (!cwd || !fs.existsSync(cwd)) {
    return { isGitRepo: false, files: [], totalAdditions: 0, totalDeletions: 0 };
  }

  const check = await runGit(cwd, ['rev-parse', '--show-toplevel']);
  if (!check.ok) {
    return { isGitRepo: false, files: [], totalAdditions: 0, totalDeletions: 0 };
  }
  const root = check.stdout.replace(/\r?\n$/, '');
  const [branchRes, statusRes] = await Promise.all([
    runGit(root, ['symbolic-ref', '--quiet', '--short', 'HEAD']),
    runGit(root, ['status', '--porcelain=v1', '-z', '-uall']),
  ]);
  if (!statusRes.ok) throw new Error('Could not read Git status');
  const branch = branchRes.stdout.trim() || 'HEAD';
  const statusLines = statusRes.stdout.split('\0').filter(Boolean);

  if (statusLines.length === 0) {
    return { isGitRepo: true, branch, files: [], totalAdditions: 0, totalDeletions: 0 };
  }

  const changes = statusLines.some((line) => !line.startsWith('?? '))
    ? await trackedChanges(root)
    : new Map<string, FileChange>();
  const files: DiffFileEntry[] = [];
  let totalAdditions = 0;
  let totalDeletions = 0;

  for (let i = 0; i < statusLines.length && files.length < 120; i++) {
    const line = statusLines[i];
    const xy = line.slice(0, 2);
    const filePath = line.slice(3);
    if (/[RC]/.test(xy)) i++; // -z lists the destination first and the old name separately
    const status = parsePorcelainStatus(xy);
    const { additions, deletions, diff } = status === '?'
      ? { ...buildUntrackedDiff(root, filePath), deletions: 0 }
      : changes.get(filePath) ?? { additions: 0, deletions: 0, diff: '' };

    totalAdditions += additions;
    totalDeletions += deletions;
    files.push({ path: filePath, status, additions, deletions, diff });
  }

  return { isGitRepo: true, branch, files, totalAdditions, totalDeletions };
}

/** Scan local pi skills & prompt templates on disk (usable even on Home before a live RPC exists). */
export function scanLocalCommands(cwd?: string): PiCommandInfo[] {
  const home = process.env.USERPROFILE || os.homedir();
  const roots: Array<{ dir: string; scope: string }> = [
    { dir: path.join(home, '.pi', 'agent'), scope: 'user' },
    ...(cwd ? [{ dir: path.join(cwd, '.pi'), scope: 'project' }] : []),
  ];

  const found = new Map<string, PiCommandInfo>();

  for (const root of roots) {
    // 1. Prompt templates (*.md)
    const promptsDir = path.join(root.dir, 'prompts');
    if (fs.existsSync(promptsDir)) {
      try {
        for (const entry of fs.readdirSync(promptsDir, { withFileTypes: true })) {
          if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
          const name = entry.name.slice(0, -3);
          const filePath = path.join(promptsDir, entry.name);
          const firstLine = fs.readFileSync(filePath, 'utf8').split(/\r?\n/).find((l) => l.trim() && !l.startsWith('---')) ?? '';
          found.set(name, {
            name,
            description: firstLine.replace(/^#+\s*/, '').slice(0, 120),
            source: 'prompt',
            scope: root.scope,
            path: filePath,
          });
        }
      } catch {
        /* ignore */
      }
    }

    // 2. Skills (directories containing SKILL.md)
    const skillsDir = path.join(root.dir, 'skills');
    if (fs.existsSync(skillsDir)) {
      try {
        for (const entry of fs.readdirSync(skillsDir, { withFileTypes: true })) {
          if (!entry.isDirectory()) continue;
          const skillMd = path.join(skillsDir, entry.name, 'SKILL.md');
          if (!fs.existsSync(skillMd)) continue;
          let description = '';
          try {
            const head = fs.readFileSync(skillMd, 'utf8').slice(0, 800);
            const descMatch = /^description:\s*(.+)$/m.exec(head);
            description = descMatch ? descMatch[1].trim().replace(/^["']|["']$/g, '') : '';
          } catch {
            /* ignore */
          }
          const cmdName = `skill:${entry.name}`;
          found.set(cmdName, {
            name: cmdName,
            description: description.slice(0, 140),
            source: 'skill',
            scope: root.scope,
            path: skillMd,
          });
        }
      } catch {
        /* ignore */
      }
    }
  }

  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}
