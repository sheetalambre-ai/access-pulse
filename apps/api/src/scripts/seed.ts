import { env } from '../config/env.js';
import { FirestoreRepository } from '../storage/firestore-repository.js';
import { LocalJsonRepository, loadFixturesPayload } from '../storage/local-repository.js';

async function main(): Promise<void> {
  if (env.STORAGE_MODE === 'gcp') {
    const fixture = loadFixturesPayload();
    const repo = new FirestoreRepository();

    for (const place of fixture.places) await repo.upsertPlace(place);
    for (const entrance of fixture.entrances) await repo.upsertEntrance(entrance);
    for (const audit of fixture.audits) await repo.upsertAudit(audit);
    for (const finding of fixture.findings) await repo.upsertFinding(finding);

    console.log(
      `Seeded Firestore (${env.GCP_PROJECT_ID || env.FIREBASE_PROJECT_ID || 'default project'}) with ${fixture.places.length} places, ${fixture.entrances.length} entrances, ${fixture.audits.length} audits, ${fixture.findings.length} findings.`,
    );
    return;
  }

  const repo = new LocalJsonRepository(env.LOCAL_DATA_DIR, { seedIfMissing: false });
  repo.resetToSeed();
  console.log(
    `Seeded local store from ${env.FIXTURES_DIR}/places.json -> ${env.LOCAL_DATA_DIR}/store.json`,
  );
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
