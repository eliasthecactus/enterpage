import { DefaultAzureCredential } from '@azure/identity';
import { BlobServiceClient, RestError, type ContainerClient } from '@azure/storage-blob';
import { assertKey, ConflictError, type Storage, type Stored, type StoredBlob } from './types.js';

interface Options {
  accountUrl?: string;
  connectionString?: string;
  container: string;
}

const isStatus = (err: unknown, ...codes: number[]) => err instanceof RestError && codes.includes(err.statusCode ?? 0);

/**
 * Azure Blob Storage driver. Prefers Managed Identity (accountUrl + DefaultAzureCredential),
 * falls back to a connection string. Uses blob ETags for optimistic concurrency, so several
 * container replicas can write safely.
 */
export class AzureBlobStorage implements Storage {
  readonly name = 'azure-blob';
  private readonly container: ContainerClient;

  constructor(opts: Options) {
    const service = opts.connectionString
      ? BlobServiceClient.fromConnectionString(opts.connectionString)
      : new BlobServiceClient(opts.accountUrl!, new DefaultAzureCredential());
    this.container = service.getContainerClient(opts.container);
  }

  async init() {
    await this.container.createIfNotExists();
  }

  private blob(key: string) {
    assertKey(key);
    return this.container.getBlockBlobClient(key);
  }

  async getJson<T>(key: string): Promise<Stored<T> | null> {
    // One download call returns body and etag together, so they always belong to the same version.
    const blob = await this.getBlob(key);
    return blob ? { value: JSON.parse(blob.data.toString('utf8')) as T, etag: blob.etag } : null;
  }

  async putJson<T>(key: string, value: T, ifMatch?: string | null): Promise<string> {
    const body = Buffer.from(JSON.stringify(value, null, 2));
    const conditions =
      ifMatch === undefined ? undefined : ifMatch === null ? { ifNoneMatch: '*' } : { ifMatch };
    try {
      const res = await this.blob(key).upload(body, body.length, {
        blobHTTPHeaders: { blobContentType: 'application/json' },
        conditions,
      });
      return res.etag ?? '';
    } catch (err) {
      if (isStatus(err, 409, 412)) throw new ConflictError();
      throw err;
    }
  }

  async getBlob(key: string): Promise<StoredBlob | null> {
    try {
      const client = this.blob(key);
      const res = await client.download();
      const chunks: Buffer[] = [];
      for await (const chunk of res.readableStreamBody!) chunks.push(Buffer.from(chunk as Buffer));
      return {
        data: Buffer.concat(chunks),
        contentType: res.contentType ?? 'application/octet-stream',
        etag: res.etag ?? '',
      };
    } catch (err) {
      if (isStatus(err, 404)) return null;
      throw err;
    }
  }

  async putBlob(key: string, data: Buffer, contentType: string) {
    await this.blob(key).upload(data, data.length, { blobHTTPHeaders: { blobContentType: contentType } });
  }

  async delete(key: string) {
    await this.blob(key).deleteIfExists();
  }

  async ping() {
    await this.container.getProperties();
  }
}
