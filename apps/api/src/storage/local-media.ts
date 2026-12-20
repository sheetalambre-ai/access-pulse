import fs from 'node:fs';
import path from 'node:path';
import { env } from '../config/env.js';
import type { MediaStorage } from './types.js';

function normalizeObjectPath(objectPath: string): string {
  return objectPath.replace(/\\/g, '/').replace(/^\/+/, '');
}

export class LocalDiskMediaStorage implements MediaStorage {
  private readonly uploadsDir: string;
  private readonly resolvedUploadsDir: string;

  constructor(uploadsDir: string = env.LOCAL_UPLOADS_DIR) {
    this.uploadsDir = uploadsDir;
    this.resolvedUploadsDir = path.resolve(uploadsDir);
  }

  private resolveSafePath(objectPath: string): string {
    const normalized = normalizeObjectPath(objectPath);
    const fullPath = path.resolve(this.resolvedUploadsDir, normalized);
    const rel = path.relative(this.resolvedUploadsDir, fullPath);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error('Invalid media object path');
    }
    return fullPath;
  }

  async saveBuffer(objectPath: string, data: Buffer, _contentType: string): Promise<string> {
    const normalized = normalizeObjectPath(objectPath);
    const fullPath = this.resolveSafePath(normalized);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, data);
    return normalized;
  }

  async readBuffer(objectPath: string): Promise<Buffer | null> {
    const fullPath = this.resolveSafePath(objectPath);
    if (!fs.existsSync(fullPath)) {
      return null;
    }
    return fs.readFileSync(fullPath);
  }

  getPublicUrl(objectPath?: string): string | undefined {
    if (!objectPath) return undefined;
    const normalized = normalizeObjectPath(objectPath);
    if (normalized.includes('..')) {
      return undefined;
    }
    try {
      const fullPath = this.resolveSafePath(normalized);
      if (fs.existsSync(fullPath)) {
        return `/media/uploads/${normalized}`;
      }
    } catch {
      return undefined;
    }
    // Support seeded fixture videos under fixtures/videos/ served at /media/videos/...
    if (normalized.startsWith('videos/')) {
      const videosRoot = path.resolve(env.FIXTURES_DIR, 'videos');
      const relativeVideo = normalized.slice('videos/'.length);
      const fixtureVideoPath = path.resolve(videosRoot, relativeVideo);
      const rel = path.relative(videosRoot, fixtureVideoPath);
      if (!rel.startsWith('..') && !path.isAbsolute(rel) && fs.existsSync(fixtureVideoPath)) {
        return `/media/${normalized}`;
      }
    }
    return `/media/${normalized}`;
  }

  async deleteObject(objectPath: string): Promise<void> {
    const fullPath = this.resolveSafePath(objectPath);
    if (fs.existsSync(fullPath)) {
      fs.unlinkSync(fullPath);
    }
  }
}
