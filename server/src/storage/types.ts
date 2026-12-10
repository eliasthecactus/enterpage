export interface Stored<T> {
  value: T;
  /** Opaque version tag used for optimistic concurrency. */
  etag: string;
}

export interface StoredBlob {
  data: Buffer;
  contentType: string;
  etag: string;
}

export class ConflictError extends Error {
  constructor() {
    super('Konflikt: Daten wurden zwischenzeitlich geändert');
  }
}

export interface Storage {
  readonly name: string;
  init(): Promise<void>;
  getJson<T>(key: string): Promise<Stored<T> | null>;
  /**
   * Writes JSON. With `ifMatch` the write only succeeds if the stored etag still matches
   * (`null` means "must not exist yet"), otherwise ConflictError.
   */
  putJson<T>(key: string, value: T, ifMatch?: string | null): Promise<string>;
  getBlob(key: string): Promise<StoredBlob | null>;
  putBlob(key: string, data: Buffer, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
  /** Blobs directly below a prefix ("icons/"), with their last change in ms since epoch. */
  list(prefix: string): Promise<{ key: string; modified: number }[]>;
  ping(): Promise<void>;
}

/** Keys are fixed by the app; this guard stops path tricks if that ever changes. */
export function assertKey(key: string) {
  if (!/^[a-z0-9][a-z0-9/_.-]*$/i.test(key) || key.includes('..')) {
    throw new Error(`Ungültiger Speicher-Schlüssel: ${key}`);
  }
}
