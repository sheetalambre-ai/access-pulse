import type { MediaStorage } from './types.js';

const NOT_CONFIGURED_MSG =
  'GCS media storage is not yet wired. Set STORAGE_MODE=local for local development, or configure GCS_BUCKET_NAME and complete this adapter (Agent B).';

/**
 * Typed Google Cloud Storage stub.
 * Implemented by Agent B once local workflow passes and GCP project is ready.
 */
export class GcsMediaStorage implements MediaStorage {
  async saveBuffer(_objectPath: string, _data: Buffer, _contentType: string): Promise<string> {
    throw new Error(NOT_CONFIGURED_MSG);
  }
  getPublicUrl(_objectPath?: string): string | undefined {
    throw new Error(NOT_CONFIGURED_MSG);
  }
  async deleteObject(_objectPath: string): Promise<void> {
    throw new Error(NOT_CONFIGURED_MSG);
  }
}
