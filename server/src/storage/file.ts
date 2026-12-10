import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { assertKey, ConflictError, type Storage, type Stored, type StoredBlob } from './types.js';

const etagOf = (buf: Buffer | string) => createHash('sha1').update(buf).digest('hex');

/** Stores JSON and assets as files below a directory. Meant for local dev and single instances. */
export class FileStorage implements Storage {
  readonly name = 'file';
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly dir: string) {}

  async init() {
    await mkdir(this.dir, { recursive: true });
  }

  private file(key: string) {
    assertKey(key);
    return path.join(this.dir, key);
  }

  /** Serialises writes inside this process so read-check-write is atomic. */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async writeAtomic(file: string, data: Buffer | string) {
    await mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${randomUUID()}.tmp`;
    await writeFile(tmp, data);
    await rename(tmp, file);
  }

  async getJson<T>(key: string): Promise<Stored<T> | null> {
    try {
      const raw = await readFile(this.file(key));
      return { value: JSON.parse(raw.toString('utf8')) as T, etag: etagOf(raw) };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  }

  putJson<T>(key: string, value: T, ifMatch?: string | null): Promise<string> {
    return this.exclusive(async () => {
      if (ifMatch !== undefined) {
        const current = await this.getJson(key);
        if ((current?.etag ?? null) !== ifMatch) throw new ConflictError();
      }
      const raw = JSON.stringify(value, null, 2);
      await this.writeAtomic(this.file(key), raw);
      return etagOf(raw);
    });
  }

  async getBlob(key: string): Promise<StoredBlob | null> {
    try {
      const file = this.file(key);
      const [data, meta] = await Promise.all([readFile(file), readFile(`${file}.meta.json`, 'utf8')]);
      return { data, contentType: (JSON.parse(meta) as { contentType: string }).contentType, etag: etagOf(data) };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  }

  putBlob(key: string, data: Buffer, contentType: string): Promise<void> {
    return this.exclusive(async () => {
      const file = this.file(key);
      await this.writeAtomic(file, data);
      await this.writeAtomic(`${file}.meta.json`, JSON.stringify({ contentType }));
    });
  }

  delete(key: string): Promise<void> {
    return this.exclusive(async () => {
      const file = this.file(key);
      await rm(file, { force: true });
      await rm(`${file}.meta.json`, { force: true });
    });
  }

  async list(prefix: string) {
    assertKey(prefix.replace(/\/$/, ''));
    const dir = path.join(this.dir, prefix);
    let names: string[];
    try {
      names = await readdir(dir);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw err;
    }
    const out: { key: string; modified: number }[] = [];
    for (const name of names) {
      if (name.endsWith('.meta.json') || name.endsWith('.tmp')) continue;
      const info = await stat(path.join(dir, name)).catch(() => null);
      if (info?.isFile()) out.push({ key: `${prefix}${name}`, modified: info.mtimeMs });
    }
    return out;
  }

  async ping() {
    await stat(this.dir);
  }
}
