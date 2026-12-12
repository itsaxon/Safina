import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { SafeStorage } from 'electron';
import type { KeyState } from '../shared/types';

type Cipher = Pick<SafeStorage, 'isEncryptionAvailable' | 'getSelectedStorageBackend' | 'encryptString' | 'decryptString'>;

/** One encrypted file per built-in provider. Only status is returned to the window. */
export class KeyStore<P extends string> {
  readonly keys = new Map<P, string>();
  private readonly inaccessible = new Set<P>();
  private readonly providers: P[];
  private writes = Promise.resolve();

  constructor(
    private readonly root: string,
    private readonly variables: Record<P, string>,
    private readonly cipher: Cipher,
  ) {
    this.providers = Object.keys(variables) as P[];
  }

  private canEncrypt() {
    return this.cipher.isEncryptionAvailable() &&
      !(process.platform === 'linux' && this.cipher.getSelectedStorageBackend() === 'basic_text');
  }

  async load() {
    for (const id of this.providers) {
      try {
        const bytes = await fs.readFile(path.join(this.root, id + '.enc'));
        if (this.canEncrypt()) this.keys.set(id, this.cipher.decryptString(bytes));
        else this.inaccessible.add(id);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.inaccessible.add(id);
      }
    }
  }

  state(): KeyState<P> {
    const providers = {} as KeyState<P>['providers'];
    for (const id of this.providers) {
      providers[id] = this.inaccessible.has(id) ? 'unavailable' : this.keys.has(id) ? 'stored' :
        process.env[this.variables[id]]?.trim() ? 'environment' : 'none';
    }
    return { providers, encryptedStorage: this.canEncrypt() };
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
        if (!this.canEncrypt() || typeof value !== 'string' || !/^[\x21-\x7e]{1,4096}$/.test(value.trim())) {
          throw new Error('Cannot store provider key');
        }
        await fs.mkdir(this.root, { recursive: true, mode: 0o700 });
        const tmp = target + '.' + randomUUID() + '.tmp';
        try {
          await fs.writeFile(tmp, this.cipher.encryptString(value.trim()), { flag: 'wx', mode: 0o600 });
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
