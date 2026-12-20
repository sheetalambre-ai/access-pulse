import { env } from '../config/env.js';

function formatShortError(err: unknown): string {
  if (err instanceof Error) {
    const firstLine = err.message.split('\n')[0]?.trim() || err.name;
    return firstLine.length > 220 ? `${firstLine.slice(0, 217)}...` : firstLine;
  }
  return String(err);
}

async function main(): Promise<void> {
  const projectId = (env.GCP_PROJECT_ID || env.FIREBASE_PROJECT_ID || '').trim();
  const bucketName = (env.GCS_BUCKET_NAME || '').trim();
  let hadFailure = false;

  console.log('AccessPulse GCP Readiness Check (non-destructive)');
  console.log('-------------------------------------------------');
  console.log(`STORAGE_MODE: ${env.STORAGE_MODE}`);

  if (projectId) {
    console.log(`[OK]   GCP_PROJECT_ID configured: ${projectId}`);
  } else {
    console.log('[WARN] GCP_PROJECT_ID (or FIREBASE_PROJECT_ID) is not set in .env.');
  }

  if (bucketName) {
    console.log(`[OK]   GCS_BUCKET_NAME configured: ${bucketName}`);
  } else {
    console.log('[WARN] GCS_BUCKET_NAME is not set in .env.');
  }

  // 1. Check Firestore connectivity with a single-document read
  try {
    const { Firestore } = await import('@google-cloud/firestore');
    const db = new Firestore({
      ...(projectId ? { projectId } : {}),
      ignoreUndefinedProperties: true,
    });
    const snap = await db.collection('places').limit(1).get();
    console.log(
      `[OK]   Firestore reachable (places limit 1 read returned ${snap.size} doc(s)).`,
    );
  } catch (err) {
    hadFailure = true;
    console.log(`[FAIL] Firestore check failed: ${formatShortError(err)}`);
    console.log(
      '       Action: Set GOOGLE_APPLICATION_CREDENTIALS or run `gcloud auth application-default login`, and confirm Firestore API is enabled.',
    );
  }

  // 2. Check GCS bucket existence
  if (!bucketName) {
    console.log('[SKIP] GCS bucket check skipped (GCS_BUCKET_NAME not set).');
  } else {
    try {
      const { Storage } = await import('@google-cloud/storage');
      const storage = new Storage(projectId ? { projectId } : {});
      const [exists] = await storage.bucket(bucketName).exists();
      if (exists) {
        console.log(`[OK]   GCS bucket "${bucketName}" exists and is accessible.`);
      } else {
        hadFailure = true;
        console.log(`[FAIL] GCS bucket "${bucketName}" was not found.`);
        console.log(
          `       Action: Create the bucket (e.g. gsutil mb -p ${projectId || '<PROJECT_ID>'} gs://${bucketName}) or verify GCS_BUCKET_NAME.`,
        );
      }
    } catch (err) {
      hadFailure = true;
      console.log(`[FAIL] GCS check failed: ${formatShortError(err)}`);
      console.log(
        '       Action: Ensure Application Default Credentials have Storage Object Admin / Reader access on the bucket.',
      );
    }
  }

  console.log('-------------------------------------------------');
  if (hadFailure) {
    console.log('Status: NOT READY for STORAGE_MODE=gcp (see [FAIL] actions above).');
    process.exitCode = 1;
  } else if (!projectId || !bucketName) {
    console.log('Status: PARTIAL — configure missing env vars before enabling STORAGE_MODE=gcp.');
  } else {
    console.log('Status: READY for STORAGE_MODE=gcp.');
  }
}

main().catch((err) => {
  console.log(`[FAIL] Unexpected error in verify:gcp: ${formatShortError(err)}`);
  process.exit(1);
});
