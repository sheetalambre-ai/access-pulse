import fs from 'node:fs';
import path from 'node:path';
import type { Audit, Entrance, Finding, MobilityProfile, Place } from '@accesspulse/shared';
import { env } from '../config/env.js';
import type { DataRepository } from './types.js';

interface LocalStoreShape {
  places: Record<string, Place>;
  entrances: Record<string, Entrance>;
  audits: Record<string, Audit>;
  findings: Record<string, Finding>;
  profiles: Record<string, MobilityProfile>;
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
      this.store = JSON.parse(raw) as LocalStoreShape;
    } else if (seedIfMissing) {
      this.store = buildSeededStore();
      this.persist();
    } else {
      this.store = { places: {}, entrances: {}, audits: {}, findings: {}, profiles: {} };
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
}
