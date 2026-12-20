import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const e2eDataDir = path.resolve(__dirname, '.tmp-e2e-db');

export default async function globalSetup(): Promise<() => Promise<void>> {
  // Ensure clean seeded state before E2E suite if store was left behind
  return async () => {
    fs.rmSync(e2eDataDir, { recursive: true, force: true });
  };
}
