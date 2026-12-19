import type { Audit, Entrance, Finding, MobilityProfile, Place } from '@accesspulse/shared';

export interface DataRepository {
  // Places
  searchPlaces(query?: string): Promise<Place[]>;
  getPlace(placeId: string): Promise<Place | null>;
  upsertPlace(place: Place): Promise<Place>;

  // Entrances
  listEntrancesByPlace(placeId: string): Promise<Entrance[]>;
  getEntrance(entranceId: string): Promise<Entrance | null>;
  upsertEntrance(entrance: Entrance): Promise<Entrance>;

  // Audits
  getAudit(auditId: string): Promise<Audit | null>;
  listAuditsByEntrance(entranceId: string): Promise<Audit[]>;
  upsertAudit(audit: Audit): Promise<Audit>;

  // Findings
  listFindingsByAudit(auditId: string): Promise<Finding[]>;
  getFinding(findingId: string): Promise<Finding | null>;
  upsertFinding(finding: Finding): Promise<Finding>;

  // Profiles
  getProfile(uid: string): Promise<MobilityProfile | null>;
  saveProfile(uid: string, profile: MobilityProfile): Promise<MobilityProfile>;
}

export interface MediaStorage {
  saveBuffer(objectPath: string, data: Buffer, contentType: string): Promise<string>;
  getPublicUrl(objectPath?: string): string | undefined;
  deleteObject(objectPath: string): Promise<void>;
}
