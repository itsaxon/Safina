import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import type { TokenActivity } from '../shared/types';
import { sessionScanRoots } from './session-store';

type Request = { roots: string[] };
type Usage = { time: number; tokens: number; key?: string };
type Snapshot = {
  identity: string; size: number; modified: number; changed: number;
  offset: number; guard: string; rows: Usage[]; partial: boolean;
  tail?: Usage[]; incomplete?: boolean;
};
const caches = new Map<string, Map<string, Snapshot>>();
const MAX_RECORD_BYTES = 32 * 1024 * 1024;

// Logs also contain prompts, tool output, attachments and sometimes credentials.
// Project only allowlisted metadata from the byte stream. In particular never
// decode content strings, instantiate their subtrees or inspect any config.
const strings = new Set(['type', 'timestamp', 'role', 'id']);
const fields = new Set([
  ...strings, 'message', 'usage',
  'input', 'output', 'cacheRead', 'cacheWrite', 'totalTokens',
]);
type Metadata = { [key: string]: unknown };
const object = (value: unknown): Metadata =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Metadata : {};

function project(data: Buffer): Metadata {
  let pos = 0;
  const invalid = (): never => { throw new Error('Invalid activity record'); };
  function next() {
    while (data[pos] <= 32) pos++;
    return data[pos];
  }
  function quoted(capture: boolean) {
    const start = ++pos;
    for (;;) {
      const end = data.indexOf(34, pos);
      if (end < 0) invalid();
      pos = end + 1;
      let escapes = 0;
      while (data[end - 1 - escapes] === 92) escapes++;
      if (escapes % 2 === 0) {
        return capture && end - start <= 160 ? data.toString('utf8', start, end) : '';
      }
    }
  }
  function skip() {
    let depth = 0;
    while (pos < data.length) {
      const c = data[pos];
      if (!depth && (c === 44 || c === 93 || c === 125)) return;
      if (c === 34) { quoted(false); continue; }
      if (c === 123 || c === 91) depth++;
      if (c === 125 || c === 93) depth--;
      pos++;
    }
  }
  function value(depth: number, key: string): unknown {
    if (depth > 8) invalid();
    const c = next();
    if (c === 34) return quoted(strings.has(key));
    if (c === 123 || c === 91) {
      const array = c === 91;
      if (array) { skip(); return undefined; }
      const record: Metadata = Object.create(null);
      pos++;
      while (next() !== 125) {
        if (next() !== 34) invalid();
        const name = quoted(true);
        if (next() !== 58) invalid();
        pos++;
        if (fields.has(name)) record[name] = value(depth + 1, name);
        else skip();
        if (next() === 125) break;
        if (next() !== 44) invalid();
        pos++;
      }
      pos++;
      return record;
    }
    const start = pos;
    skip();
    if (pos === start || pos - start > 40) invalid();
    const primitive = data.toString('ascii', start, pos).trim();
    if (primitive === 'null' || primitive === 'false' || primitive === 'true') return undefined;
    if (!/^\d+$/.test(primitive)) invalid();
    return Number(primitive);
  }
  if (data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf) pos = 3;
  if (next() !== 123) invalid();
  const result = object(value(0, ''));
  next();
  if (pos !== data.length) invalid();
  return result;
}

const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;
const identifier = (value: unknown) => typeof value === 'string' && /^[\w.:-]{1,160}$/.test(value) ? value : '';

function extract(data: Buffer, file: Snapshot, rows: Usage[]) {
  if (!data.includes('"usage"')) return;
  const entry = project(data);
  const msg = object(entry.message);
  const standalone = entry.type === 'usage' || entry.type === 'compaction';
  if (!standalone && (entry.type !== 'message' || msg.role !== 'assistant')) return;
  const usage = object(standalone ? entry.usage : msg.usage);
  const tokens = count(usage.totalTokens) || count(usage.input) + count(usage.output)
    + count(usage.cacheRead) + count(usage.cacheWrite);
  if (!tokens) return;
  const timestamp = entry.timestamp ?? msg.timestamp;
  let time = typeof timestamp === 'string' ? Date.parse(timestamp) : count(timestamp);
  if (typeof timestamp === 'number' && time < 1e11) time *= 1000;
  if (!Number.isFinite(time) || time <= 0 || time > 8.64e15 || !Number.isSafeInteger(tokens)) {
    file.partial = true;
    return;
  }
  const id = identifier(entry.id);
  rows.push({ time, tokens, key: id ? id + ':' + timestamp : undefined });
}

// Recheck a short digest at the last newline before reusing the prefix of a
// growing log. A rewrite, truncation or replacement must invalidate old counts.
async function checkpoint(handle: fs.FileHandle, offset: number) {
  const size = Math.min(256, offset);
  const buffer = Buffer.alloc(size);
  await handle.read(buffer, 0, size, offset - size);
  return createHash('sha256').update(buffer).digest('hex');
}

async function scan(name: string, cache: Map<string, Snapshot>): Promise<Snapshot> {
  const stat = await fs.lstat(name);
  if (!stat.isFile()) throw new Error('Not a log');
  const identity = [stat.ino, stat.dev, stat.birthtimeMs].join(':');
  const old = cache.get(name);
  if (old?.identity === identity && old.size === stat.size &&
      old.modified === stat.mtimeMs && old.changed === stat.ctimeMs) return old;
  const handle = await fs.open(name, 'r');
  try {
    const append = old?.identity === identity && stat.size > old.size && old.offset > 0 &&
      old.guard === await checkpoint(handle, old.offset);
    const file: Snapshot = {
      identity, size: stat.size, modified: stat.mtimeMs, changed: stat.ctimeMs,
      offset: append ? old.offset : 0, rows: append ? old.rows.slice() : [],
      guard: '', partial: append && old.partial,
    };
    if (!stat.size) { cache.set(name, file); return file; }
    const pieces: Buffer[] = [];
    let bytes = 0;
    function consume(chunk: Buffer, end: boolean, tail = false) {
      bytes += chunk.length;
      if (bytes <= MAX_RECORD_BYTES && chunk.length) pieces.push(chunk);
      if (!end) return;
      if (bytes > MAX_RECORD_BYTES) file.partial = true;
      else if (bytes) {
        const line = pieces.length === 1 ? pieces[0] : Buffer.concat(pieces, bytes);
        // A valid last line can still be missing its newline. Keep those rows
        // separate; an append must reparse the line without double-counting it.
        const rows = tail ? (file.tail = []) : file.rows;
        try { extract(line, file, rows); }
        catch {
          if (tail) file.incomplete = true;
          else file.partial = true;
        }
      }
      pieces.length = 0;
      bytes = 0;
    }
    const stream = handle.createReadStream({ start: file.offset, end: stat.size - 1, highWaterMark: 256 * 1024, autoClose: false });
    for await (const chunk of stream as AsyncIterable<Buffer>) {
      let start = 0;
      for (let n = chunk.indexOf(10); n >= 0; n = chunk.indexOf(10, start)) {
        consume(chunk.subarray(start, n), true);
        start = n + 1;
      }
      if (start < chunk.length) consume(chunk.subarray(start), false);
    }
    file.offset = stat.size - bytes;
    if (bytes) consume(Buffer.alloc(0), true, true);
    if (file.offset) file.guard = await checkpoint(handle, file.offset);
    cache.set(name, file);
    return file;
  } finally {
    await handle.close();
  }
}

function summarize(files: Snapshot[]) {
  const dates = new Map<string, number>();
  const distinct = new Map<string, Usage>();
  function add(time: number, tokens: number) {
    if (!tokens) return;
    const date = new Date(time);
    const pad = (n: number) => String(n).padStart(2, '0');
    const day = [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
    dates.set(day, (dates.get(day) || 0) + tokens);
  }
  for (const file of files) {
    for (const row of file.tail ? file.rows.concat(file.tail) : file.rows) {
      if (!row.key) add(row.time, row.tokens);
      else {
        const old = distinct.get(row.key);
        if (!old || row.tokens > old.tokens || (row.tokens === old.tokens && row.time < old.time)) {
          distinct.set(row.key, row);
        }
      }
    }
  }
  for (const row of distinct.values()) add(row.time, row.tokens);
  return [...dates].sort(([a], [b]) => a.localeCompare(b)).map(([date, tokens]) => ({ date, tokens }));
}

async function collect({ roots }: Request): Promise<TokenActivity> {
  const logs: Array<{ name: string; cache: Map<string, Snapshot> }> = [];
  let partial = false;
  const rootSet = new Set(roots);
  for (const cached of caches.keys()) if (!rootSet.has(cached)) caches.delete(cached);
  for (const root of roots) {
    const rootLogs: string[] = [];
    async function walk(dir: string, depth = 0): Promise<void> {
      if (depth > 16) { partial = true; return; }
      try {
        for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
          const file = path.join(dir, entry.name);
          if (entry.isDirectory()) await walk(file, depth + 1);
          else if (entry.isFile() && entry.name.endsWith('.jsonl')) rootLogs.push(file);
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') partial = true;
      }
    }
    try {
      if ((await fs.stat(root)).isDirectory()) await walk(root);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') partial = true;
    }
    const cache = caches.get(root) ?? new Map<string, Snapshot>();
    caches.set(root, cache);
    const live = new Set(rootLogs);
    for (const name of cache.keys()) if (!live.has(name)) cache.delete(name);
    for (const name of rootLogs) logs.push({ name, cache });
  }
  const seen = new Set<string>();
  const unique = logs.filter(({ name }) => {
    if (seen.has(name)) return false;
    seen.add(name);
    return true;
  });
  const files: Snapshot[] = [];
  const queue = unique.values();
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (const { name, cache } of queue) {
      try {
        const file = await scan(name, cache);
        files.push(file);
        if (file.partial || file.incomplete) partial = true;
      } catch { partial = true; }
    }
  }));
  return { days: summarize(files), ...(partial ? { partial } : {}) };
}

// A single short-lived worker keeps file checkpoints across panel refreshes.
// Only local dates/counts cross back to Electron.
const workerTag = 'safina-token-activity';
if (!isMainThread && workerData === workerTag && parentPort) {
  parentPort.on('message', async ({ request, id }: { request: Request; id: number }) => {
    const result = await collect(request).catch(() => ({ days: [], partial: true }));
    parentPort!.postMessage({ id, result });
  });
}

type Dispatch = (request: Request) => Promise<TokenActivity>;
let dispatch: Dispatch | undefined;
const active = new Map<string, Promise<TokenActivity>>();
function startWorker(): Dispatch {
  const thread = new Worker(__filename, {
    workerData: workerTag, env: process.env.TZ ? { TZ: process.env.TZ } : {},
  });
  const pending = new Map<number, { resolve: (activity: TokenActivity) => void; reject: () => void }>();
  let serial = 0;
  let idle: NodeJS.Timeout | undefined;
  function close() {
    clearTimeout(idle);
    if (dispatch === run) dispatch = undefined;
    for (const task of pending.values()) task.reject();
    pending.clear();
  }
  thread.once('error', close).once('exit', close);
  thread.on('message', ({ id, result }: { id: number; result: TokenActivity }) => {
    pending.get(id)?.resolve(result);
    pending.delete(id);
    if (!pending.size) {
      thread.unref();
      idle = setTimeout(() => {
        close();
        void thread.terminate();
      }, 180_000).unref();
    }
  });
  const run: Dispatch = request => new Promise((resolve, reject) => {
    const id = ++serial;
    clearTimeout(idle);
    thread.ref();
    pending.set(id, { resolve, reject });
    thread.postMessage({ request, id });
  });
  return run;
}

export async function readTokenActivity(
  options: { sessionsDir?: string } = {},
): Promise<TokenActivity> {
  const roots = options.sessionsDir ? [path.resolve(options.sessionsDir)] : await sessionScanRoots();
  const key = roots.join('\n');
  const request: Request = { roots };
  const pending = active.get(key);
  if (pending) return pending;
  // A runtime without worker support can still use the same bounded async reader.
  const result = Promise.resolve().then(() => {
    dispatch ??= startWorker();
    return dispatch(request);
  }).catch(() => collect(request)).finally(() => active.delete(key));
  active.set(key, result);
  return result;
}
