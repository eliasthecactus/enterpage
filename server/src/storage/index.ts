import type { Env } from '../env.js';
import { AzureBlobStorage } from './azureBlob.js';
import { FileStorage } from './file.js';
import type { Storage } from './types.js';

export function createStorage(env: Env): Storage {
  if (env.STORAGE_DRIVER === 'azure-blob') {
    return new AzureBlobStorage({
      accountUrl: env.AZURE_STORAGE_ACCOUNT_URL,
      connectionString: env.AZURE_STORAGE_CONNECTION_STRING,
      container: env.AZURE_STORAGE_CONTAINER,
    });
  }
  return new FileStorage(env.DATA_DIR);
}

export * from './types.js';
