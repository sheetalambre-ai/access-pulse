import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workspaceRoot = path.resolve(__dirname, '..');
const e2eDataDir = path.resolve(__dirname, '.tmp-e2e-db');

const explicitBaseUrl = process.env.BASE_URL;
const managedPort = Number(process.env.E2E_PORT ?? 8099);
const baseURL = explicitBaseUrl ?? `http://127.0.0.1:${managedPort}`;

if (!explicitBaseUrl) {
  // Wipe temporary E2E data directory prior to booting webServer so every run starts cleanly seeded
  fs.rmSync(e2eDataDir, { recursive: true, force: true });
}

export default defineConfig({
  testDir: '.',
  globalSetup: './global-setup.ts',
  timeout: 30_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: './test-results',
  ...(explicitBaseUrl
    ? {}
    : {
        webServer: {
          command: 'node apps/api/dist/server.js',
          cwd: workspaceRoot,
          url: `${baseURL}/api/health`,
          reuseExistingServer: false,
          timeout: 30_000,
          env: {
            ...process.env,
            NODE_ENV: 'test',
            PORT: String(managedPort),
            STORAGE_MODE: 'local',
            LOCAL_DATA_DIR: e2eDataDir,
            ALLOWED_ORIGINS: `http://127.0.0.1:${managedPort},http://localhost:${managedPort}`,
            GEMINI_API_KEY: '',
            GOOGLE_MAPS_API_KEY: '',
          },
        },
      }),
  use: {
    baseURL,
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [
    {
      name: 'mobile-chromium',
      use: {
        browserName: 'chromium',
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      },
    },
  ],
});
