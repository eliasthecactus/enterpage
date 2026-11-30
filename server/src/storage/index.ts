import type { Env } from '../env.js';
import { FileStorage } from './file.js';
import type { Storage } from './types.js';

/** Files in DATA_DIR. In Azure a mounted Azure Files share, so data survives restarts and deploys. */
export function createStorage(env: Env): Storage {
  return new FileStorage(env.DATA_DIR);
}

export * from './types.js';
