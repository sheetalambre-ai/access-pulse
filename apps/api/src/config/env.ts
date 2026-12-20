import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Resolve monorepo root reliably whether running via tsx (src/) or node (dist/)
export const API_ROOT = path.resolve(__dirname, '../..');
export const WORKSPACE_ROOT = path.resolve(API_ROOT, '../..');

const rootEnvPath = path.join(WORKSPACE_ROOT, '.env');
const cwdEnvPath = path.join(process.cwd(), '.env');

if (fs.existsSync(rootEnvPath)) {
  dotenv.config({ path: rootEnvPath });
} else if (fs.existsSync(cwdEnvPath)) {
  dotenv.config({ path: cwdEnvPath });
}

export type StorageMode = 'local' | 'gcp';

const resolvedPort = Number(process.env.PORT ?? 8080);

function buildAllowedOrigins(port: number): string[] {
  const defaults = [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    `http://localhost:${port}`,
    `http://127.0.0.1:${port}`,
  ];
  const configured = (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/$/, ''))
    .filter(Boolean);
  return Array.from(new Set([...defaults, ...configured]));
}

export const env = {
  PORT: resolvedPort,
  NODE_ENV: process.env.NODE_ENV ?? 'development',
  STORAGE_MODE: (process.env.STORAGE_MODE === 'gcp' ? 'gcp' : 'local') as StorageMode,
  LOCAL_DATA_DIR: path.resolve(
    WORKSPACE_ROOT,
    process.env.LOCAL_DATA_DIR ?? './local-db',
  ),
  LOCAL_UPLOADS_DIR: path.resolve(
    WORKSPACE_ROOT,
    process.env.LOCAL_UPLOADS_DIR ?? './uploads',
  ),
  FIXTURES_DIR: path.join(WORKSPACE_ROOT, 'fixtures'),
  WEB_DIST_DIR: path.join(WORKSPACE_ROOT, 'apps', 'web', 'dist'),
  DISCARD_RAW_VIDEO: process.env.DISCARD_RAW_VIDEO === 'true',

  ALLOWED_ORIGINS: buildAllowedOrigins(resolvedPort),
  AUTH_SECRET: process.env.AUTH_SECRET ?? '',

  GEMINI_API_KEY: process.env.GEMINI_API_KEY ?? '',
  GOOGLE_GENAI_API_VERSION: process.env.GOOGLE_GENAI_API_VERSION ?? 'v1beta',

  GOOGLE_MAPS_API_KEY: process.env.GOOGLE_MAPS_API_KEY ?? '',
  VITE_GOOGLE_MAPS_API_KEY: process.env.VITE_GOOGLE_MAPS_API_KEY ?? '',
  YOUTUBE_API_KEY: process.env.YOUTUBE_API_KEY ?? '',

  GCP_PROJECT_ID: process.env.GCP_PROJECT_ID ?? '',
  GCS_BUCKET_NAME: process.env.GCS_BUCKET_NAME ?? '',
  FIREBASE_PROJECT_ID: process.env.FIREBASE_PROJECT_ID ?? '',
} as const;
