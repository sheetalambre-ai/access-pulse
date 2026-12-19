import type { Audit, Entrance, Finding, MobilityProfile, Place } from '@accesspulse/shared';
import type { DataRepository } from './types.js';

const NOT_CONFIGURED_MSG =
  'Firestore repository is not yet wired. Set STORAGE_MODE=local for local development, or configure GCP credentials and complete this adapter (Agent B).';

/**
 * Typed GCP Firestore stub matching the frozen schema in docs/api.md.
 * Implemented by Agent B once local workflow passes and GCP project is ready.
 */
export class FirestoreRepository implements DataRepository {
  async searchPlaces(_query?: string): Promise<Place[]> {
    throw new Error(NOT_CONFIGURED_MSG);
  }
  async getPlace(_placeId: string): Promise<Place | null> {
    throw new Error(NOT_CONFIGURED_MSG);
  }
  async upsertPlace(_place: Place): Promise<Place> {
    throw new Error(NOT_CONFIGURED_MSG);
  }
  async listEntrancesByPlace(_placeId: string): Promise<Entrance[]> {
    throw new Error(NOT_CONFIGURED_MSG);
  }
  async getEntrance(_entranceId: string): Promise<Entrance | null> {
    throw new Error(NOT_CONFIGURED_MSG);
  }
  async upsertEntrance(_entrance: Entrance): Promise<Entrance> {
    throw new Error(NOT_CONFIGURED_MSG);
  }
  async getAudit(_auditId: string): Promise<Audit | null> {
    throw new Error(NOT_CONFIGURED_MSG);
  }
  async listAuditsByEntrance(_entranceId: string): Promise<Audit[]> {
    throw new Error(NOT_CONFIGURED_MSG);
  }
  async upsertAudit(_audit: Audit): Promise<Audit> {
    throw new Error(NOT_CONFIGURED_MSG);
  }
  async listFindingsByAudit(_auditId: string): Promise<Finding[]> {
    throw new Error(NOT_CONFIGURED_MSG);
  }
  async getFinding(_findingId: string): Promise<Finding | null> {
    throw new Error(NOT_CONFIGURED_MSG);
  }
  async upsertFinding(_finding: Finding): Promise<Finding> {
    throw new Error(NOT_CONFIGURED_MSG);
  }
  async getProfile(_uid: string): Promise<MobilityProfile | null> {
    throw new Error(NOT_CONFIGURED_MSG);
  }
  async saveProfile(_uid: string, _profile: MobilityProfile): Promise<MobilityProfile> {
    throw new Error(NOT_CONFIGURED_MSG);
  }
}
