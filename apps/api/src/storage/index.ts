import { env } from '../config/env.js';
import { FirestoreRepository } from './firestore-repository.js';
import { GcsMediaStorage } from './gcs-media.js';
import { LocalDiskMediaStorage } from './local-media.js';
import { LocalJsonRepository } from './local-repository.js';
import type { DataRepository, MediaStorage } from './types.js';

export interface StorageBundle {
  mode: 'local' | 'gcp';
  repo: DataRepository;
  media: MediaStorage;
}

export function createStorageBundle(options?: { dataDir?: string }): StorageBundle {
  if (env.STORAGE_MODE === 'gcp') {
    return {
      mode: 'gcp',
      repo: new FirestoreRepository(),
      media: new GcsMediaStorage(),
    };
  }
  return {
    mode: 'local',
    repo: new LocalJsonRepository(options?.dataDir ?? env.LOCAL_DATA_DIR),
    media: new LocalDiskMediaStorage(env.LOCAL_UPLOADS_DIR),
  };
}

export * from './types.js';
