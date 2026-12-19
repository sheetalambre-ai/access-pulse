import { env } from '../config/env.js';
import { LocalJsonRepository } from '../storage/local-repository.js';

const repo = new LocalJsonRepository(env.LOCAL_DATA_DIR, { seedIfMissing: false });
repo.resetToSeed();
console.log(`Seeded local store from ${env.FIXTURES_DIR}/places.json -> ${env.LOCAL_DATA_DIR}/store.json`);
