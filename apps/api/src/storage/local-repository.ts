import fs from 'node:fs';
import path from 'node:path';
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
import { env } from '../config/env.js';
import type { AssistanceRequestFilter, DataRepository, StoredUserAccount } from './types.js';

interface LocalStoreShape {
  places: Record<string, Place>;
  entrances: Record<string, Entrance>;
  audits: Record<string, Audit>;
  findings: Record<string, Finding>;
  profiles: Record<string, MobilityProfile>;
  users: Record<string, StoredUserAccount>;
  pulses: Record<string, AccessPulseCheckIn>;
  remediations: Record<string, RemediationCase>;
  assistanceRequests: Record<string, AssistanceRequest>;
}

interface FixturePlacesFile {
  places: Place[];
  entrances: Entrance[];
  audits: Audit[];
  findings: Finding[];
}

export function loadFixturesPayload(): FixturePlacesFile {
  const fixturePath = path.join(env.FIXTURES_DIR, 'places.json');
  const raw = fs.readFileSync(fixturePath, 'utf-8');
  return JSON.parse(raw) as FixturePlacesFile;
}

export function buildSeededStore(): LocalStoreShape {
  const fixture = loadFixturesPayload();
  const store: LocalStoreShape = {
    places: {},
    entrances: {},
    audits: {},
    findings: {},
    profiles: {},
    users: {},
    pulses: {},
    remediations: {},
    assistanceRequests: {},
  };

  for (const place of fixture.places) store.places[place.placeId] = place;
  for (const entrance of fixture.entrances) store.entrances[entrance.entranceId] = entrance;
  for (const audit of fixture.audits) store.audits[audit.auditId] = audit;
  for (const finding of fixture.findings) store.findings[finding.findingId] = finding;

  return store;
}

export class LocalJsonRepository implements DataRepository {
  private readonly storePath: string;
  private store: LocalStoreShape;

  constructor(dataDir: string = env.LOCAL_DATA_DIR, options?: { seedIfMissing?: boolean }) {
    this.storePath = path.join(dataDir, 'store.json');
    const seedIfMissing = options?.seedIfMissing ?? true;

    if (fs.existsSync(this.storePath)) {
      const raw = fs.readFileSync(this.storePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<LocalStoreShape>;
      this.store = {
        places: parsed.places ?? {},
        entrances: parsed.entrances ?? {},
        audits: parsed.audits ?? {},
        findings: parsed.findings ?? {},
        profiles: parsed.profiles ?? {},
        users: parsed.users ?? {},
        pulses: parsed.pulses ?? {},
        remediations: parsed.remediations ?? {},
        assistanceRequests: parsed.assistanceRequests ?? {},
      };
    } else if (seedIfMissing) {
      this.store = buildSeededStore();
      this.persist();
    } else {
      this.store = {
        places: {},
        entrances: {},
        audits: {},
        findings: {},
        profiles: {},
        users: {},
        pulses: {},
        remediations: {},
        assistanceRequests: {},
      };
    }
  }

  public resetToSeed(): void {
    this.store = buildSeededStore();
    this.persist();
  }

  private persist(): void {
    fs.mkdirSync(path.dirname(this.storePath), { recursive: true });
    fs.writeFileSync(this.storePath, JSON.stringify(this.store, null, 2), 'utf-8');
  }

  async searchPlaces(query?: string): Promise<Place[]> {
    const all = Object.values(this.store.places);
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
    return this.store.places[placeId] ?? null;
  }

  async upsertPlace(place: Place): Promise<Place> {
    this.store.places[place.placeId] = place;
    this.persist();
    return place;
  }

  async listEntrancesByPlace(placeId: string): Promise<Entrance[]> {
    return Object.values(this.store.entrances).filter((e) => e.placeId === placeId);
  }

  async getEntrance(entranceId: string): Promise<Entrance | null> {
    return this.store.entrances[entranceId] ?? null;
  }

  async upsertEntrance(entrance: Entrance): Promise<Entrance> {
    this.store.entrances[entrance.entranceId] = entrance;
    this.persist();
    return entrance;
  }

  async getAudit(auditId: string): Promise<Audit | null> {
    return this.store.audits[auditId] ?? null;
  }

  async listAuditsByEntrance(entranceId: string): Promise<Audit[]> {
    return Object.values(this.store.audits)
      .filter((a) => a.entranceId === entranceId)
      .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  }

  async upsertAudit(audit: Audit): Promise<Audit> {
    this.store.audits[audit.auditId] = audit;
    this.persist();
    return audit;
  }

  async failStaleAnalyzingAudits(errorMessage: string): Promise<number> {
    let count = 0;
    for (const audit of Object.values(this.store.audits)) {
      if (audit.status === 'analyzing') {
        this.store.audits[audit.auditId] = {
          ...audit,
          status: 'failed',
          progressStage: 'failed',
          errorMessage,
        };
        count += 1;
      }
    }
    if (count > 0) {
      this.persist();
    }
    return count;
  }

  async listFindingsByAudit(auditId: string): Promise<Finding[]> {
    return Object.values(this.store.findings)
      .filter((f) => f.auditId === auditId)
      .sort((a, b) => a.startSeconds - b.startSeconds);
  }

  async getFinding(findingId: string): Promise<Finding | null> {
    return this.store.findings[findingId] ?? null;
  }

  async upsertFinding(finding: Finding): Promise<Finding> {
    this.store.findings[finding.findingId] = finding;
    this.persist();
    return finding;
  }

  async getProfile(uid: string): Promise<MobilityProfile | null> {
    return this.store.profiles[uid] ?? null;
  }

  async saveProfile(uid: string, profile: MobilityProfile): Promise<MobilityProfile> {
    const saved: MobilityProfile = {
      ...profile,
      uid,
      updatedAt: new Date().toISOString(),
    };
    this.store.profiles[uid] = saved;
    this.persist();
    return saved;
  }

  async getUserByEmail(email: string): Promise<StoredUserAccount | null> {
    const norm = email.trim().toLowerCase();
    const match = Object.values(this.store.users).find((u) => u.email.toLowerCase() === norm);
    return match ?? null;
  }

  async getUserByUid(uid: string): Promise<StoredUserAccount | null> {
    return this.store.users[uid] ?? null;
  }

  async createUser(user: StoredUserAccount): Promise<StoredUserAccount> {
    this.store.users[user.uid] = user;
    this.persist();
    return user;
  }

  async createPulse(pulse: AccessPulseCheckIn): Promise<AccessPulseCheckIn> {
    this.store.pulses[pulse.pulseId] = pulse;
    this.persist();
    return pulse;
  }

  async listActivePulsesByPlace(
    placeId: string,
    nowIso: string = new Date().toISOString(),
  ): Promise<AccessPulseCheckIn[]> {
    const cutoffMs = Date.parse(nowIso);
    return Object.values(this.store.pulses)
      .filter((p) => p.placeId === placeId && Date.parse(p.expiresAt) > cutoffMs)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async listActivePulsesByEntrance(
    entranceId: string,
    nowIso: string = new Date().toISOString(),
  ): Promise<AccessPulseCheckIn[]> {
    const cutoffMs = Date.parse(nowIso);
    return Object.values(this.store.pulses)
      .filter((p) => p.entranceId === entranceId && Date.parse(p.expiresAt) > cutoffMs)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createRemediation(rem: RemediationCase): Promise<RemediationCase> {
    this.store.remediations[rem.remediationId] = rem;
    this.persist();
    return rem;
  }

  async getRemediation(remediationId: string): Promise<RemediationCase | null> {
    return this.store.remediations[remediationId] ?? null;
  }

  async upsertRemediation(rem: RemediationCase): Promise<RemediationCase> {
    this.store.remediations[rem.remediationId] = rem;
    this.persist();
    return rem;
  }

  async listRemediationsByAudit(beforeAuditId: string): Promise<RemediationCase[]> {
    return Object.values(this.store.remediations)
      .filter((r) => r.beforeAuditId === beforeAuditId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async createAssistanceRequest(req: AssistanceRequest): Promise<AssistanceRequest> {
    this.store.assistanceRequests[req.requestId] = req;
    this.persist();
    return req;
  }

  async getAssistanceRequest(requestId: string): Promise<AssistanceRequest | null> {
    return this.store.assistanceRequests[requestId] ?? null;
  }

  async upsertAssistanceRequest(req: AssistanceRequest): Promise<AssistanceRequest> {
    this.store.assistanceRequests[req.requestId] = req;
    this.persist();
    return req;
  }

  async listAssistanceRequests(filter?: AssistanceRequestFilter): Promise<AssistanceRequest[]> {
    let items = Object.values(this.store.assistanceRequests);
    if (filter?.placeId) items = items.filter((r) => r.placeId === filter.placeId);
    if (filter?.requesterUid) items = items.filter((r) => r.requesterUid === filter.requesterUid);
    if (filter?.shareWithCommunity !== undefined) {
      items = items.filter((r) => r.shareWithCommunity === filter.shareWithCommunity);
    }
    if (filter?.status) items = items.filter((r) => r.status === filter.status);
    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
}
