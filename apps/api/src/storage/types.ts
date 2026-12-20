import type {
  AccessPulseCheckIn,
  AssistanceRequest,
  AssistanceRequestStatus,
  Audit,
  Entrance,
  Finding,
  MobilityProfile,
  Place,
  RemediationCase,
} from '@accesspulse/shared';

export interface AssistanceRequestFilter {
  placeId?: string;
  requesterUid?: string;
  shareWithCommunity?: boolean;
  status?: AssistanceRequestStatus;
}

export interface StoredUserAccount {
  uid: string;
  email: string;
  displayName: string;
  passwordHash: string;
  salt: string;
  createdAt: string;
}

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
  failStaleAnalyzingAudits?(errorMessage: string): Promise<number>;

  // Findings
  listFindingsByAudit(auditId: string): Promise<Finding[]>;
  getFinding(findingId: string): Promise<Finding | null>;
  upsertFinding(finding: Finding): Promise<Finding>;

  // Profiles
  getProfile(uid: string): Promise<MobilityProfile | null>;
  saveProfile(uid: string, profile: MobilityProfile): Promise<MobilityProfile>;

  // Users / Auth
  getUserByEmail?(email: string): Promise<StoredUserAccount | null>;
  getUserByUid?(uid: string): Promise<StoredUserAccount | null>;
  createUser?(user: StoredUserAccount): Promise<StoredUserAccount>;

  // Live Access Pulses (6h TTL)
  createPulse(pulse: AccessPulseCheckIn): Promise<AccessPulseCheckIn>;
  listActivePulsesByPlace(placeId: string, nowIso?: string): Promise<AccessPulseCheckIn[]>;
  listActivePulsesByEntrance(entranceId: string, nowIso?: string): Promise<AccessPulseCheckIn[]>;

  // Remediations
  createRemediation(rem: RemediationCase): Promise<RemediationCase>;
  getRemediation(remediationId: string): Promise<RemediationCase | null>;
  upsertRemediation(rem: RemediationCase): Promise<RemediationCase>;
  listRemediationsByAudit(beforeAuditId: string): Promise<RemediationCase[]>;

  // Accessibility Assistance Requests
  createAssistanceRequest(req: AssistanceRequest): Promise<AssistanceRequest>;
  getAssistanceRequest(requestId: string): Promise<AssistanceRequest | null>;
  upsertAssistanceRequest(req: AssistanceRequest): Promise<AssistanceRequest>;
  listAssistanceRequests(filter?: AssistanceRequestFilter): Promise<AssistanceRequest[]>;
}

export interface MediaStorage {
  saveBuffer(objectPath: string, data: Buffer, contentType: string): Promise<string>;
  readBuffer?(objectPath: string): Promise<Buffer | null>;
  getPublicUrl(objectPath?: string): string | undefined;
  deleteObject(objectPath: string): Promise<void>;
}
