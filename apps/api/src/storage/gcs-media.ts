import fs from 'node:fs';
import path from 'node:path';
import type { Bucket, Storage } from '@google-cloud/storage';
import { env } from '../config/env.js';
import type { MediaStorage } from './types.js';

function normalizeObjectPath(objectPath: string): string {
  return objectPath.replace(/\\/g, '/').replace(/^\/+/, '');
}

/**
 * Lazy-loaded Google Cloud Storage adapter.
 * Uses dynamic import so STORAGE_MODE=local never initializes @google-cloud/storage.
 */
export class GcsMediaStorage implements MediaStorage {
  private readonly bucketName: string;
  private readonly projectId?: string;
  private bucketPromise: Promise<Bucket> | null = null;

  constructor(options?: { bucketName?: string; projectId?: string; storageInstance?: Storage }) {
    this.bucketName = options?.bucketName ?? env.GCS_BUCKET_NAME;
    this.projectId = options?.projectId ?? (env.GCP_PROJECT_ID || undefined);
    if (options?.storageInstance) {
      if (!this.bucketName) {
        throw new Error('GCS_BUCKET_NAME is required when STORAGE_MODE=gcp.');
      }
      this.bucketPromise = Promise.resolve(options.storageInstance.bucket(this.bucketName));
    }
  }

  private getBucket(): Promise<Bucket> {
    if (!this.bucketName) {
      return Promise.reject(new Error('GCS_BUCKET_NAME is required when STORAGE_MODE=gcp.'));
    }
    if (!this.bucketPromise) {
      this.bucketPromise = import('@google-cloud/storage').then(({ Storage: StorageCtor }) => {
        const storage = new StorageCtor(this.projectId ? { projectId: this.projectId } : {});
        return storage.bucket(this.bucketName);
      });
    }
    return this.bucketPromise;
  }

  async saveBuffer(objectPath: string, data: Buffer, contentType: string): Promise<string> {
    const normalized = normalizeObjectPath(objectPath);
    const bucket = await this.getBucket();
    const file = bucket.file(normalized);
    await file.save(data, {
      contentType,
      resumable: false,
    });
    return normalized;
  }

  async readBuffer(objectPath: string): Promise<Buffer | null> {
    const normalized = normalizeObjectPath(objectPath);
    const bucket = await this.getBucket();
    const file = bucket.file(normalized);
    const [exists] = await file.exists();
    if (!exists) return null;
    const [contents] = await file.download();
    return contents;
  }

  getPublicUrl(objectPath?: string): string | undefined {
    if (!objectPath) return undefined;
    const normalized = normalizeObjectPath(objectPath);
    if (normalized.includes('..')) {
      return undefined;
    }
    // Serve seeded fixture SVG frames directly from bundled /media/frames/ assets
    if (normalized.startsWith('frames/')) {
      const framesRoot = path.resolve(env.FIXTURES_DIR, 'frames');
      const relativeFrame = normalized.slice('frames/'.length);
      const fixtureFramePath = path.resolve(framesRoot, relativeFrame);
      const rel = path.relative(framesRoot, fixtureFramePath);
      if (!rel.startsWith('..') && !path.isAbsolute(rel) && fs.existsSync(fixtureFramePath)) {
        return `/media/${normalized}`;
      }
    }
    // Serve seeded fixture videos directly from bundled /media/videos/ assets
    if (normalized.startsWith('videos/')) {
      const videosRoot = path.resolve(env.FIXTURES_DIR, 'videos');
      const relativeVideo = normalized.slice('videos/'.length);
      const fixtureVideoPath = path.resolve(videosRoot, relativeVideo);
      const rel = path.relative(videosRoot, fixtureVideoPath);
      if (!rel.startsWith('..') && !path.isAbsolute(rel) && fs.existsSync(fixtureVideoPath)) {
        return `/media/${normalized}`;
      }
    }
    if (!this.bucketName) return undefined;
    // Proxy private GCS objects through the Cloud Run API route (/media/gcs/*) so
    // browsers never receive raw HTTP 403 errors from non-public buckets.
    return `/media/gcs/${normalized}`;
  }

  async deleteObject(objectPath: string): Promise<void> {
    const normalized = normalizeObjectPath(objectPath);
    const bucket = await this.getBucket();
    await bucket.file(normalized).delete({ ignoreNotFound: true });
  }
}
