import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { SafeStorage } from 'electron';
import type { KeyState } from '../shared/types';

type Cipher = Pick<SafeStorage, 'isAsyncEncryptionAvailable' | 'getSelectedStorageBackend' | 'encryptStringAsync' | 'decryptStringAsync'>;

/** One encrypted file per configured provider. Only status is returned to the window. */
export class KeyStore<P extends string> {
  readonly keys = new Map<P, string>();
  private readonly inaccessible = new Set<P>();
  private readonly providers: P[];
  private readonly variables: Record<P, string>;
  private readonly root: string;
  private readonly cipher: Cipher;
  private writes = Promise.resolve();
  private encryptionAvailable = false;

  constructor(
    root: string,
    variables: Record<P, string>,
    cipher: Cipher,
  ) {
    this.root = root;
    this.variables = { ...variables };
    this.cipher = cipher;
    this.providers = Object.keys(variables) as P[];
  }

  private async canEncrypt(): Promise<boolean> {
    try {
      if (!(await this.cipher.isAsyncEncryptionAvailable())) return false;
      return !(process.platform === 'linux' && this.cipher.getSelectedStorageBackend() === 'basic_text');
    } catch {
      return false;
    }
  }

  private async loadProvider(id: P) {
    try {
      const bytes = await fs.readFile(path.join(this.root, id + '.enc'));
      if (!this.encryptionAvailable) {
        this.inaccessible.add(id);
        return;
      }
      const decrypted = await this.cipher.decryptStringAsync(bytes);
      this.keys.set(id, decrypted.result);
      if (decrypted.shouldReEncrypt) {
        // The OS key rotated or can now offer a stronger backend.
        await fs.writeFile(path.join(this.root, id + '.enc'),
          await this.cipher.encryptStringAsync(decrypted.result), { mode: 0o600 }).catch(() => undefined);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.inaccessible.add(id);
    }
  }

  async load() {
    this.encryptionAvailable = await this.canEncrypt();
    for (const id of this.providers) await this.loadProvider(id);
  }

  /** Register a provider discovered at runtime (for example a custom API). */
  async register(id: P, variable: string) {
    if (Object.hasOwn(this.variables, id)) {
      if (this.variables[id] !== variable) throw new Error('Provider already registered');
      return;
    }
    this.variables[id] = variable;
    this.providers.push(id);
    this.encryptionAvailable = await this.canEncrypt();
    await this.loadProvider(id);
  }

  unregister(id: P) {
    const index = this.providers.indexOf(id);
    if (index >= 0) this.providers.splice(index, 1);
    delete this.variables[id];
    this.keys.delete(id);
    this.inaccessible.delete(id);
  }

  state(): KeyState<P> {
    const providers = {} as KeyState<P>['providers'];
    for (const id of this.providers) {
      providers[id] = this.inaccessible.has(id) ? 'unavailable' : this.keys.has(id) ? 'stored' :
        process.env[this.variables[id]]?.trim() ? 'environment' : 'none';
    }
    return { providers, encryptedStorage: this.encryptionAvailable };
  }

  async update(provider: unknown, value: unknown) {
    const id = this.providers.find(key => key === provider);
    if (!id) throw new Error('Invalid provider');
    const write = this.writes.then(async () => {
      const target = path.join(this.root, id + '.enc');
      if (value === null) {
        await fs.rm(target, { force: true });
        this.keys.delete(id);
      } else {
        this.encryptionAvailable = await this.canEncrypt();
        if (!this.encryptionAvailable || typeof value !== 'string' || !/^[\x21-\x7e]{1,4096}$/.test(value.trim())) {
          throw new Error('Cannot store provider key');
        }
        await fs.mkdir(this.root, { recursive: true, mode: 0o700 });
        const tmp = target + '.' + randomUUID() + '.tmp';
        try {
          await fs.writeFile(tmp, await this.cipher.encryptStringAsync(value.trim()), { flag: 'wx', mode: 0o600 });
          await fs.rename(tmp, target);
        } finally {
          await fs.unlink(tmp).catch(() => undefined);
        }
        this.keys.set(id, value.trim());
      }
      this.inaccessible.delete(id);
    });
    this.writes = write.catch(() => undefined);
    return write;
  }
}
