import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import path from 'node:path';
import type { BotInboxItem, BotInboxState } from '../shared/bot-inbox';

const HOST = '127.0.0.1';
const ROUTE = '/bot/inbox';
const MAX_BODY = 32 * 1024;
const MAX_ITEMS = 100;
type Saved = { enabled: boolean; digest?: string; items: BotInboxItem[] };
type Submission = Omit<BotInboxItem, 'id' | 'receivedAt'>;
const hash = (key: string) => createHash('sha256').update(key).digest();

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid Pi Bot inbox data');
}

function field(value: unknown, limit: number, multiline = false): string {
  check(typeof value === 'string' && value.length <= limit && value.trim());
  check(!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value) && (multiline || !/[\r\n]/.test(value)));
  return value.trim();
}

function parse(value: unknown): Submission {
  check(value && typeof value === 'object' && !Array.isArray(value));
  const allowed = ['source', 'text', 'title', 'sender', 'url', 'eventId'];
  check(Object.keys(value).every(key => allowed.includes(key)));
  const { source, text, title, sender, url, eventId } = value as Record<string, unknown>;
  check(source === 'github' || source === 'slack' || source === 'linear' || source === 'local');
  const item: Submission = { source, text: field(text, 8000, true) };
  if (sender !== undefined) item.sender = field(sender, 120);
  if (title !== undefined) item.title = field(title, 180);
  if (eventId !== undefined) item.eventId = field(eventId, 200);
  if (url !== undefined) {
    const link = new URL(field(url, 2048));
    check(link.protocol === 'https:' && !link.username && !link.password && link.href.length <= 2048);
    item.url = link.href;
  }
  return item;
}

async function read(file: string): Promise<Saved> {
  let raw: string;
  try {
    const stat = await fs.lstat(file);
    check(stat.isFile() && stat.size <= 5 * 1024 * 1024);
    raw = await fs.readFile(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { enabled: false, items: [] };
    throw err;
  }
  const { enabled, digest, items } = JSON.parse(raw) as Saved;
  check(typeof enabled === 'boolean' && Array.isArray(items) && items.length <= MAX_ITEMS);
  check((!enabled && digest === undefined) || (typeof digest === 'string' && /^[a-f0-9]{64}$/.test(digest)));
  return {
    enabled, digest,
    items: items.map(({ id, receivedAt, ...payload }) => {
      check(typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id) && Number.isSafeInteger(receivedAt));
      return { id, receivedAt, ...parse(payload) };
    }),
  };
}

/** One-way delivery only. This listener cannot invoke pi, select a directory,
 * run a command, fetch URLs, read the queue or accept approval messages. */
export class BotInbox {
  private serial = Promise.resolve();
  private loaded = false;
  private closed = false;
  private data: Saved = { enabled: false, items: [] };
  private server?: Server;
  private error?: string;
  private attempts: number[] = [];

  constructor(
    private readonly file: string,
    private readonly botEnabled: () => boolean,
    private readonly changed: (state: BotInboxState) => void = () => {},
    private readonly port = 43127,
  ) {}

  private transaction<T>(fn: () => T | Promise<T>): Promise<T> {
    const result = this.serial.then(async () => {
      if (this.closed) throw new Error('The bot inbox is closed');
      if (!this.loaded) {
        this.data = await read(this.file);
        this.loaded = true;
      }
      return fn();
    });
    this.serial = result.then(() => undefined, () => undefined);
    return result;
  }

  private async save(next: Saved): Promise<void> {
    await fs.mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
    const tmp = this.file + '.' + randomUUID() + '.tmp';
    try {
      await fs.writeFile(tmp, JSON.stringify(next), { flag: 'wx', mode: 0o600 });
      await fs.rename(tmp, this.file);
    } catch (error) {
      await fs.unlink(tmp).catch(() => undefined);
      throw error;
    }
    this.data = next;
  }

  private host(): string {
    const addr = this.server?.address();
    return HOST + ':' + (addr && typeof addr === 'object' ? addr.port : this.port);
  }

  private snapshot(): BotInboxState {
    return {
      enabled: this.data.enabled, listening: !!this.server?.listening, error: this.error,
      hasKey: !!this.data.digest, endpoint: 'http://' + this.host() + ROUTE,
      items: structuredClone(this.data.items),
    };
  }

  private emit(): BotInboxState {
    const state = this.snapshot();
    try { this.changed(state); } catch { /* the window may have closed */ }
    return state;
  }

  get(): Promise<BotInboxState> {
    return this.transaction(() => this.snapshot());
  }

  /** Called on startup and whenever the local bot is paused or resumed. */
  sync(): Promise<BotInboxState> {
    return this.transaction(() => this.reconcile());
  }

  setEnabled(enabled: boolean): Promise<BotInboxState> {
    return this.transaction(async () => {
      check(typeof enabled === 'boolean');
      if (enabled && !this.data.digest) throw new Error('Generate a webhook key before enabling the inbox');
      await this.save({ ...this.data, enabled });
      return this.reconcile();
    });
  }

  rotateKey(): Promise<string> {
    return this.transaction(async () => {
      const key = randomBytes(32).toString('base64url');
      await this.save({ ...this.data, digest: hash(key).toString('hex') });
      this.emit();
      return key;
    });
  }

  remove(id: string): Promise<BotInboxState> {
    return this.transaction(async () => {
      const items = this.data.items.filter(item => item.id !== id);
      if (items.length !== this.data.items.length) await this.save({ ...this.data, items });
      return this.emit();
    });
  }

  async close(): Promise<void> {
    this.closed = true;
    await this.serial;
    await this.stop();
  }

  private async stop(): Promise<void> {
    const server = this.server;
    this.server = undefined;
    if (server?.listening) {
      await new Promise<void>(resolve => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    }
  }

  private async reconcile(): Promise<BotInboxState> {
    this.error = undefined;
    if (!this.data.enabled || !this.data.digest || !this.botEnabled() || this.closed) {
      await this.stop();
    } else if (!this.server?.listening) {
      const server = createServer({
        maxHeaderSize: 4096, requestTimeout: 10_000, headersTimeout: 5000, connectionsCheckingInterval: 1000,
      }, (req, res) => {
        void this.accept(req, res).catch(() => { if (!res.destroyed) res.writeHead(503).end(); });
      });
      server.maxConnections = 16;
      server.maxRequestsPerSocket = 1;
      server.setTimeout(10_000, socket => socket.destroy());
      this.server = server;
      await new Promise<void>(resolve => {
        server.on('error', () => {
          this.error = 'Cannot listen on ' + this.host();
          resolve();
        });
        server.listen({ host: HOST, port: this.port, exclusive: true }, resolve);
      });
    }
    return this.emit();
  }

  private async accept(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const reply = (status: number) => {
      res.writeHead(status, { 'Cache-Control': 'no-store', Connection: 'close' }).end();
    };
    const headers = req.headers;
    if (req.socket.remoteAddress !== HOST || headers.host !== this.host()
      || ['origin', 'sec-fetch-site', 'forwarded', 'x-forwarded-for', 'x-real-ip'].some(h => headers[h] !== undefined)) {
      return reply(403);
    }
    if (req.url !== ROUTE || req.method !== 'POST') return reply(404);
    const now = Date.now();
    this.attempts = this.attempts.filter(t => now - t < 60_000);
    if (this.attempts.length >= 30) return reply(429);
    this.attempts.push(now);
    const token = /^Bearer ([a-zA-Z0-9_-]{43})$/.exec(headers.authorization ?? '')?.[1];
    const digest = this.data.digest;
    if (!token || !digest || req.headersDistinct.authorization?.length !== 1
      || !timingSafeEqual(hash(token), Buffer.from(digest, 'hex'))) return reply(401);
    if (headers['content-encoding'] || !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(headers['content-type'] ?? '')) {
      return reply(415);
    }
    if (Number(headers['content-length']) > MAX_BODY) return reply(413);
    let item: Submission;
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        size += chunk.length;
        if (size > MAX_BODY) { req.resume(); return reply(413); }
        chunks.push(chunk);
      }
      item = parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))));
    } catch {
      return reply(400);
    }
    const status = await this.transaction(async () => {
      // The key or bot may have changed while reading the body or waiting for disk.
      if (!this.data.enabled || !this.botEnabled() || this.data.digest !== digest) return 403;
      const items = this.data.items;
      if (item.eventId && items.some(i => i.source === item.source && i.eventId === item.eventId)) return 200;
      if (items.length >= MAX_ITEMS) return 429;
      const incoming = { ...item, id: randomUUID(), receivedAt: Date.now() };
      await this.save({ ...this.data, items: [incoming, ...items] });
      this.emit();
      return 202;
    });
    reply(status);
  }
}
