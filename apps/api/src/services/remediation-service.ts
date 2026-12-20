import crypto from 'node:crypto';
import type { RemediationCase, RemediationStatus } from '@accesspulse/shared';
import type { DataRepository, MediaStorage } from '../storage/types.js';
import { ServiceError } from './errors.js';

export const LEGAL_REMEDIATION_TRANSITIONS: Record<
  RemediationStatus,
  readonly RemediationStatus[]
> = {
  open: ['open', 'in_progress', 'verification_submitted'],
  in_progress: ['open', 'in_progress', 'verification_submitted'],
  verification_submitted: ['in_progress', 'verification_submitted', 'verified_fixed'],
  verified_fixed: ['in_progress', 'verified_fixed'],
};

export function resolveRemediationUrls(
  rem: RemediationCase,
  media: MediaStorage,
): RemediationCase {
  const beforeFrameUrl = media.getPublicUrl(rem.beforeFramePath);
  const afterFrameUrl = media.getPublicUrl(rem.afterFramePath);

  return {
    ...rem,
    ...(beforeFrameUrl !== undefined ? { beforeFrameUrl } : {}),
    ...(afterFrameUrl !== undefined ? { afterFrameUrl } : {}),
  };
}

export interface CreateRemediationCaseInput {
  findingId: string;
  beforeAuditId: string;
  institutionNote?: string;
  actorUid: string;
}

export async function createRemediationCase(
  repo: DataRepository,
  media: MediaStorage,
  input: CreateRemediationCaseInput,
): Promise<RemediationCase> {
  const audit = await repo.getAudit(input.beforeAuditId);
  if (!audit) {
    throw new ServiceError('Audit not found.', 404, 'AUDIT_NOT_FOUND');
  }

  const finding = await repo.getFinding(input.findingId);
  if (!finding || finding.auditId !== audit.auditId) {
    throw new ServiceError(
      'Finding not found for the specified audit.',
      404,
      'FINDING_NOT_FOUND',
    );
  }

  const existingCases = await repo.listRemediationsByAudit(audit.auditId);
  if (existingCases.some((c) => c.findingId === finding.findingId)) {
    throw new ServiceError(
      'A remediation case already exists for this finding.',
      409,
      'REMEDIATION_EXISTS',
    );
  }

  const nowIso = new Date().toISOString();
  const trimmedNote = input.institutionNote?.trim();

  const rem: RemediationCase = {
    remediationId: `rem_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
    placeId: audit.placeId,
    entranceId: audit.entranceId,
    findingId: finding.findingId,
    beforeAuditId: audit.auditId,
    ...(finding.framePath ? { beforeFramePath: finding.framePath } : {}),
    status: 'open',
    ...(trimmedNote ? { institutionNote: trimmedNote } : {}),
    updatedByUid: input.actorUid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await repo.createRemediation(rem);
  return resolveRemediationUrls(rem, media);
}

export interface UpdateRemediationCaseInput {
  remediationId: string;
  status: RemediationStatus;
  institutionNote?: string;
  afterAuditId?: string;
  actorUid: string;
}

export async function updateRemediationCase(
  repo: DataRepository,
  media: MediaStorage,
  input: UpdateRemediationCaseInput,
): Promise<RemediationCase> {
  const existing = await repo.getRemediation(input.remediationId);
  if (!existing) {
    throw new ServiceError('Remediation case not found.', 404, 'REMEDIATION_NOT_FOUND');
  }

  const allowedTargets = LEGAL_REMEDIATION_TRANSITIONS[existing.status];
  if (!allowedTargets.includes(input.status)) {
    throw new ServiceError(
      `Invalid remediation transition from "${existing.status}" to "${input.status}".`,
      400,
      'INVALID_REMEDIATION_TRANSITION',
    );
  }

  if (input.afterAuditId !== undefined) {
    const afterAudit = await repo.getAudit(input.afterAuditId);
    if (!afterAudit || afterAudit.status !== 'confirmed') {
      throw new ServiceError(
        'Follow-up audit must exist and be confirmed.',
        400,
        'INVALID_AFTER_AUDIT',
      );
    }
  }

  const effectiveAfterAuditId = input.afterAuditId ?? existing.afterAuditId;
  if (
    input.status === 'verified_fixed' &&
    !existing.afterFramePath &&
    !effectiveAfterAuditId
  ) {
    throw new ServiceError(
      'An after-photo or confirmed follow-up audit is required to mark a remediation as verified fixed.',
      400,
      'REMEDIATION_PROOF_REQUIRED',
    );
  }

  const nowIso = new Date().toISOString();
  const nextNote =
    input.institutionNote !== undefined
      ? input.institutionNote.trim() || undefined
      : existing.institutionNote;

  const updated: RemediationCase = {
    remediationId: existing.remediationId,
    placeId: existing.placeId,
    entranceId: existing.entranceId,
    findingId: existing.findingId,
    beforeAuditId: existing.beforeAuditId,
    ...(existing.beforeFramePath ? { beforeFramePath: existing.beforeFramePath } : {}),
    status: input.status,
    ...(nextNote !== undefined ? { institutionNote: nextNote } : {}),
    ...(effectiveAfterAuditId ? { afterAuditId: effectiveAfterAuditId } : {}),
    ...(existing.afterFramePath ? { afterFramePath: existing.afterFramePath } : {}),
    updatedByUid: input.actorUid,
    ...(input.status === 'verified_fixed'
      ? { verifiedByUid: input.actorUid }
      : {}),
    createdAt: existing.createdAt,
    updatedAt: nowIso,
  };

  await repo.upsertRemediation(updated);
  return resolveRemediationUrls(updated, media);
}

export interface AttachRemediationAfterFrameInput {
  remediationId: string;
  objectPath: string;
  buffer: Buffer;
  contentType: string;
  actorUid: string;
}

export async function attachRemediationAfterFrame(
  repo: DataRepository,
  media: MediaStorage,
  input: AttachRemediationAfterFrameInput,
): Promise<RemediationCase> {
  const existing = await repo.getRemediation(input.remediationId);
  if (!existing) {
    throw new ServiceError('Remediation case not found.', 404, 'REMEDIATION_NOT_FOUND');
  }

  const savedPath = await media.saveBuffer(input.objectPath, input.buffer, input.contentType);
  const nextStatus: RemediationStatus =
    existing.status === 'open' || existing.status === 'in_progress'
      ? 'verification_submitted'
      : existing.status;

  const updated: RemediationCase = {
    ...existing,
    status: nextStatus,
    afterFramePath: savedPath,
    updatedByUid: input.actorUid,
    updatedAt: new Date().toISOString(),
  };

  await repo.upsertRemediation(updated);
  return resolveRemediationUrls(updated, media);
}
