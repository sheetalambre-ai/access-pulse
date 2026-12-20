import type {
  AccessPulseCheckIn,
  AssistanceRequest,
  Audit,
  Entrance,
  Finding,
  MobilityProfile,
  Place,
  RemediationCase,
} from '@accesspulse/shared';
import type { Firestore } from '@google-cloud/firestore';
import { env } from '../config/env.js';
import type { AssistanceRequestFilter, DataRepository, StoredUserAccount } from './types.js';

/**
 * Lazy-loaded GCP Firestore repository matching the frozen schema in docs/api.md:
 * - places/{placeId}
 * - places/{placeId}/entrances/{entranceId}
 * - pulses/{pulseId}
 * - remediations/{remediationId}
 * - audits/{auditId}
 * - audits/{auditId}/findings/{findingId}
 * - profiles/{uid}
 * - users/{uid}
 *
 * Uses dynamic import so STORAGE_MODE=local never initializes @google-cloud/firestore.
 */
export class FirestoreRepository implements DataRepository {
  private dbPromise: Promise<Firestore> | null = null;
  private readonly projectId?: string;

  constructor(options?: { projectId?: string; firestoreInstance?: Firestore }) {
    this.projectId =
      options?.projectId ?? (env.GCP_PROJECT_ID || env.FIREBASE_PROJECT_ID || undefined);
    if (options?.firestoreInstance) {
      this.dbPromise = Promise.resolve(options.firestoreInstance);
    }
  }

  private getDb(): Promise<Firestore> {
    if (!this.dbPromise) {
      this.dbPromise = import('@google-cloud/firestore').then(({ Firestore: FirestoreCtor }) => {
        return new FirestoreCtor({
          ...(this.projectId ? { projectId: this.projectId } : {}),
          ignoreUndefinedProperties: true,
        });
      });
    }
    return this.dbPromise;
  }

  // Places
  async searchPlaces(query?: string): Promise<Place[]> {
    const db = await this.getDb();
    const snap = await db.collection('places').get();
    const all = snap.docs.map((d) => d.data() as Place);
    if (!query || !query.trim()) return all;
    const q = query.trim().toLowerCase();
    return all.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.formattedAddress.toLowerCase().includes(q) ||
        (p.category ?? '').toLowerCase().includes(q),
    );
  }

  async getPlace(placeId: string): Promise<Place | null> {
    const db = await this.getDb();
    const doc = await db.collection('places').doc(placeId).get();
    return doc.exists ? (doc.data() as Place) : null;
  }

  async upsertPlace(place: Place): Promise<Place> {
    const db = await this.getDb();
    await db.collection('places').doc(place.placeId).set(place, { merge: true });
    return place;
  }

  // Entrances
  async listEntrancesByPlace(placeId: string): Promise<Entrance[]> {
    const db = await this.getDb();
    const snap = await db.collection('places').doc(placeId).collection('entrances').get();
    return snap.docs.map((d) => d.data() as Entrance);
  }

  async getEntrance(entranceId: string): Promise<Entrance | null> {
    const db = await this.getDb();
    try {
      const snap = await db
        .collectionGroup('entrances')
        .where('entranceId', '==', entranceId)
        .limit(1)
        .get();
      const doc = snap.docs[0];
      return doc ? (doc.data() as Entrance) : null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/index|FAILED_PRECONDITION/i.test(msg)) throw err;
      // Zero-index fallback when Firestore COLLECTION_GROUP_ASC index is not deployed yet
      const placesSnap = await db.collection('places').get();
      const checks = await Promise.all(
        placesSnap.docs.map((p) =>
          db.collection('places').doc(p.id).collection('entrances').doc(entranceId).get(),
        ),
      );
      const hit = checks.find((c) => c.exists);
      return hit ? (hit.data() as Entrance) : null;
    }
  }

  async upsertEntrance(entrance: Entrance): Promise<Entrance> {
    const db = await this.getDb();
    await db
      .collection('places')
      .doc(entrance.placeId)
      .collection('entrances')
      .doc(entrance.entranceId)
      .set(entrance, { merge: true });
    return entrance;
  }

  // Audits
  async getAudit(auditId: string): Promise<Audit | null> {
    const db = await this.getDb();
    const doc = await db.collection('audits').doc(auditId).get();
    return doc.exists ? (doc.data() as Audit) : null;
  }

  async listAuditsByEntrance(entranceId: string): Promise<Audit[]> {
    const db = await this.getDb();
    const snap = await db.collection('audits').where('entranceId', '==', entranceId).get();
    return snap.docs
      .map((d) => d.data() as Audit)
      .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  }

  async upsertAudit(audit: Audit): Promise<Audit> {
    const db = await this.getDb();
    await db.collection('audits').doc(audit.auditId).set(audit, { merge: true });
    return audit;
  }

  async failStaleAnalyzingAudits(errorMessage: string): Promise<number> {
    const db = await this.getDb();
    const snap = await db.collection('audits').where('status', '==', 'analyzing').get();
    let count = 0;
    for (const doc of snap.docs) {
      const data = doc.data() as Audit;
      await db
        .collection('audits')
        .doc(data.auditId)
        .set(
          {
            ...data,
            status: 'failed',
            progressStage: 'failed',
            errorMessage,
          },
          { merge: true },
        );
      count += 1;
    }
    return count;
  }

  // Findings
  async listFindingsByAudit(auditId: string): Promise<Finding[]> {
    const db = await this.getDb();
    const snap = await db.collection('audits').doc(auditId).collection('findings').get();
    return snap.docs
      .map((d) => d.data() as Finding)
      .sort((a, b) => a.startSeconds - b.startSeconds);
  }

  async getFinding(findingId: string): Promise<Finding | null> {
    const db = await this.getDb();
    try {
      const snap = await db
        .collectionGroup('findings')
        .where('findingId', '==', findingId)
        .limit(1)
        .get();
      const doc = snap.docs[0];
      return doc ? (doc.data() as Finding) : null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/index|FAILED_PRECONDITION/i.test(msg)) throw err;
      // Zero-index fallback when Firestore COLLECTION_GROUP_ASC index is not deployed yet
      const auditsSnap = await db.collection('audits').get();
      const checks = await Promise.all(
        auditsSnap.docs.map((a) =>
          db.collection('audits').doc(a.id).collection('findings').doc(findingId).get(),
        ),
      );
      const hit = checks.find((c) => c.exists);
      return hit ? (hit.data() as Finding) : null;
    }
  }

  async upsertFinding(finding: Finding): Promise<Finding> {
    const db = await this.getDb();
    await db
      .collection('audits')
      .doc(finding.auditId)
      .collection('findings')
      .doc(finding.findingId)
      .set(finding, { merge: true });
    return finding;
  }

  // Profiles
  async getProfile(uid: string): Promise<MobilityProfile | null> {
    const db = await this.getDb();
    const doc = await db.collection('profiles').doc(uid).get();
    return doc.exists ? (doc.data() as MobilityProfile) : null;
  }

  async saveProfile(uid: string, profile: MobilityProfile): Promise<MobilityProfile> {
    const db = await this.getDb();
    const saved: MobilityProfile = {
      ...profile,
      uid,
      updatedAt: new Date().toISOString(),
    };
    await db.collection('profiles').doc(uid).set(saved, { merge: true });
    return saved;
  }

  // Users
  async getUserByEmail(email: string): Promise<StoredUserAccount | null> {
    const db = await this.getDb();
    const norm = email.trim().toLowerCase();
    const snap = await db.collection('users').where('email', '==', norm).get();
    const doc = snap.docs[0];
    return doc ? (doc.data() as StoredUserAccount) : null;
  }

  async getUserByUid(uid: string): Promise<StoredUserAccount | null> {
    const db = await this.getDb();
    const doc = await db.collection('users').doc(uid).get();
    return doc.exists ? (doc.data() as StoredUserAccount) : null;
  }

  async createUser(user: StoredUserAccount): Promise<StoredUserAccount> {
    const db = await this.getDb();
    await db.collection('users').doc(user.uid).set(user, { merge: true });
    return user;
  }

  // Pulses (filtered & sorted in memory to avoid composite index blockers on fresh Firestore)
  async createPulse(pulse: AccessPulseCheckIn): Promise<AccessPulseCheckIn> {
    const db = await this.getDb();
    await db.collection('pulses').doc(pulse.pulseId).set(pulse, { merge: true });
    return pulse;
  }

  async listActivePulsesByPlace(
    placeId: string,
    nowIso: string = new Date().toISOString(),
  ): Promise<AccessPulseCheckIn[]> {
    const db = await this.getDb();
    const cutoffMs = Date.parse(nowIso);
    const snap = await db.collection('pulses').where('placeId', '==', placeId).get();
    return snap.docs
      .map((d) => d.data() as AccessPulseCheckIn)
      .filter((p) => Date.parse(p.expiresAt) > cutoffMs)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async listActivePulsesByEntrance(
    entranceId: string,
    nowIso: string = new Date().toISOString(),
  ): Promise<AccessPulseCheckIn[]> {
    const db = await this.getDb();
    const cutoffMs = Date.parse(nowIso);
    const snap = await db.collection('pulses').where('entranceId', '==', entranceId).get();
    return snap.docs
      .map((d) => d.data() as AccessPulseCheckIn)
      .filter((p) => Date.parse(p.expiresAt) > cutoffMs)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  // Remediations (sorted in memory to avoid composite index requirements)
  async createRemediation(rem: RemediationCase): Promise<RemediationCase> {
    const db = await this.getDb();
    await db.collection('remediations').doc(rem.remediationId).set(rem, { merge: true });
    return rem;
  }

  async getRemediation(remediationId: string): Promise<RemediationCase | null> {
    const db = await this.getDb();
    const doc = await db.collection('remediations').doc(remediationId).get();
    return doc.exists ? (doc.data() as RemediationCase) : null;
  }

  async upsertRemediation(rem: RemediationCase): Promise<RemediationCase> {
    const db = await this.getDb();
    await db.collection('remediations').doc(rem.remediationId).set(rem, { merge: true });
    return rem;
  }

  async listRemediationsByAudit(beforeAuditId: string): Promise<RemediationCase[]> {
    const db = await this.getDb();
    const snap = await db
      .collection('remediations')
      .where('beforeAuditId', '==', beforeAuditId)
      .get();
    return snap.docs
      .map((d) => d.data() as RemediationCase)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  // Accessibility Assistance Requests (filtered/sorted in memory to avoid composite index requirements)
  async createAssistanceRequest(req: AssistanceRequest): Promise<AssistanceRequest> {
    const db = await this.getDb();
    await db.collection('assistance_requests').doc(req.requestId).set(req, { merge: true });
    return req;
  }

  async getAssistanceRequest(requestId: string): Promise<AssistanceRequest | null> {
    const db = await this.getDb();
    const doc = await db.collection('assistance_requests').doc(requestId).get();
    return doc.exists ? (doc.data() as AssistanceRequest) : null;
  }

  async upsertAssistanceRequest(req: AssistanceRequest): Promise<AssistanceRequest> {
    const db = await this.getDb();
    await db.collection('assistance_requests').doc(req.requestId).set(req, { merge: true });
    return req;
  }

  async listAssistanceRequests(filter?: AssistanceRequestFilter): Promise<AssistanceRequest[]> {
    const db = await this.getDb();
    const col = db.collection('assistance_requests');
    const snap = filter?.placeId
      ? await col.where('placeId', '==', filter.placeId).get()
      : filter?.requesterUid
        ? await col.where('requesterUid', '==', filter.requesterUid).get()
        : await col.get();

    let items = snap.docs.map((d) => d.data() as AssistanceRequest);
    if (filter?.placeId) items = items.filter((r) => r.placeId === filter.placeId);
    if (filter?.requesterUid) items = items.filter((r) => r.requesterUid === filter.requesterUid);
    if (filter?.shareWithCommunity !== undefined) {
      items = items.filter((r) => r.shareWithCommunity === filter.shareWithCommunity);
    }
    if (filter?.status) items = items.filter((r) => r.status === filter.status);
    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
}
