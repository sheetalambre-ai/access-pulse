import fs from 'node:fs';
import path from 'node:path';
import { env } from '../config/env.js';
import type { MediaStorage } from './types.js';

export class LocalDiskMediaStorage implements MediaStorage {
  private readonly uploadsDir: string;

  constructor(uploadsDir: string = env.LOCAL_UPLOADS_DIR) {
    this.uploadsDir = uploadsDir;
  }

  async saveBuffer(objectPath: string, data: Buffer, _contentType: string): Promise<string> {
    const fullPath = path.join(this.uploadsDir, objectPath);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, data);
    return objectPath;
  }

  getPublicUrl(objectPath?: string): string | undefined {
    if (!objectPath) return undefined;
    const normalized = objectPath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (fs.existsSync(path.join(this.uploadsDir, normalized))) {
      return `/media/uploads/${normalized}`;
    }
    return `/media/${normalized}`;
  }

  async deleteObject(objectPath: string): Promise<void> {
    const fullPath = path.join(this.uploadsDir, objectPath);
    if (fs.existsSync(fullPath)) {
      fs.unlinkSync(fullPath);
    }
  }
}
