import crypto from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import {
  CreateAuditFieldsSchema,
  FindingReviewRequestSchema,
  getGuidelineForBarrier,
  type Audit,
  type BarrierType,
  type Entrance,
  type EstimateQuantity,
  type Finding,
  type InstitutionReport,
  type Place,
  type PriorityFixItem,
} from '@accesspulse/shared';
import { runVideoAnalysisPipeline, validateUploadedVideo } from '../analysis/index.js';
import { MODEL_CONFIG } from '../config/models.js';
import { requireAuth } from '../services/auth-service.js';
import { invalidatePlaceAuditCache } from '../services/places-service.js';
import { resolveRemediationUrls } from '../services/remediation-service.js';
import type { StorageBundle } from '../storage/index.js';

const PRIORITY_RANK = { P0: 0, P1: 1, P2: 2 } as const;
const STALE_ANALYZING_TIMEOUT_MS = 5 * 60 * 1000;
const activePipelineAuditIds = new Set<string>();

const SYNTHETIC_ID_REGEX = /^syn_|synthetic[_-]?demo|_synthetic\.(mp4|webm|mov|mkv)$/i;

export function isSyntheticIdentifier(value?: string): boolean {
  if (!value) return false;
  return SYNTHETIC_ID_REGEX.test(value.trim());
}

function extensionForVideoMime(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('webm')) return '.webm';
  if (lower.includes('quicktime') || lower.includes('mov')) return '.mov';
  if (lower.includes('x-matroska') || lower.includes('mkv')) return '.mkv';
  return '.mp4';
}

function defaultEstimateQuantity(type: BarrierType): EstimateQuantity {
  switch (type) {
    case 'steps':
      return 'step_count';
    case 'steep_ramp':
      return 'ramp_slope';
    case 'narrow_passage':
    case 'door_heavy_or_narrow':
    case 'gap_or_grating':
      return 'width_cm';
    default:
      return 'step_height_cm';
  }
}

export const auditsRoutes =
  (storage: StorageBundle, options?: { dataDir?: string }): FastifyPluginAsync =>
  async (app) => {
    // Working read endpoint for polling & reviewing seeded/existing audits
    app.get<{ Params: { id: string } }>('/api/audits/:id', async (req, reply) => {
      let audit = await storage.repo.getAudit(req.params.id);
      if (!audit) {
        return reply.code(404).send({ error: 'Audit not found', code: 'AUDIT_NOT_FOUND' });
      }

      // Auto-recover orphaned "analyzing" audits that have no active background worker
      if (audit.status === 'analyzing' && !activePipelineAuditIds.has(audit.auditId)) {
        const createdMs = Date.parse(audit.createdAt);
        if (!Number.isNaN(createdMs) && Date.now() - createdMs > STALE_ANALYZING_TIMEOUT_MS) {
          audit = await storage.repo.upsertAudit({
            ...audit,
            status: 'failed',
            progressStage: 'failed',
            errorMessage: 'Video analysis timed out or was interrupted. Please upload again.',
          });
        }
      }

      const findings = await storage.repo.listFindingsByAudit(audit.auditId);
      const findingsWithUrls = findings.map((f) => ({
        ...f,
        frameUrl: storage.media.getPublicUrl(f.framePath),
      }));
      return {
        audit,
        findings: findingsWithUrls,
        progressStage: audit.progressStage ?? audit.status,
      };
    });

    // Working institution report builder backed by Harmonised Guidelines 2021 lookup
    app.get<{ Params: { id: string } }>('/api/audits/:id/report', async (req, reply) => {
      const audit = await storage.repo.getAudit(req.params.id);
      if (!audit) {
        return reply.code(404).send({ error: 'Audit not found', code: 'AUDIT_NOT_FOUND' });
      }
      const place = await storage.repo.getPlace(audit.placeId);
      const entrance = await storage.repo.getEntrance(audit.entranceId);
      if (!place || !entrance) {
        return reply
          .code(404)
          .send({ error: 'Linked place or entrance not found', code: 'LINKED_RECORD_MISSING' });
      }

      const rawFindings = await storage.repo.listFindingsByAudit(audit.auditId);
      const activeFindings = rawFindings.filter((f) => f.contributorVerdict !== 'rejected');

      const findingsWithFrames = activeFindings.map((f) => ({
        ...f,
        frameUrl: storage.media.getPublicUrl(f.framePath),
        guideline: getGuidelineForBarrier(f.type),
      }));

      const fixList: PriorityFixItem[] = findingsWithFrames
        .map((f) => ({
          findingId: f.findingId,
          type: f.type,
          priority: f.guideline.priority,
          severity: f.severity,
          start: f.start,
          description: f.description,
          frameUrl: f.frameUrl,
          guideline: f.guideline,
          recommendedAction: f.guideline.remediation,
        }))
        .sort((a, b) => {
          const pDiff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
          if (pDiff !== 0) return pDiff;
          return b.severity - a.severity;
        });

      const rawRemediations = await storage.repo.listRemediationsByAudit(audit.auditId);
      const remediations = rawRemediations.map((rem) =>
        resolveRemediationUrls(rem, storage.media),
      );

      const summaryText = `${place.name} — ${entrance.label}: ${fixList.length} accessibility issue(s) recorded on ${audit.recordedAt.slice(0, 10)}. Top issue: ${fixList[0]?.description ?? 'None reported.'}`;

      const report: InstitutionReport = {
        audit,
        place,
        entrance,
        summary: audit.routeSummary,
        findingsWithFrames,
        fixList,
        sugamyaBharatPayload: {
          placeName: place.name,
          address: place.formattedAddress,
          entranceLabel: entrance.label,
          recordedAt: audit.recordedAt,
          issueCount: fixList.length,
          portalUrl: 'https://accessibleindia.gov.in/',
          summaryText,
        },
        shareUrl: `/report/${audit.auditId}`,
        remediations,
      };

      return report;
    });

    app.post('/api/audits', async (req, reply) => {
      const authUser = await requireAuth(req, reply, storage, options);
      if (!authUser) return;

      if (!req.isMultipart()) {
        return reply.code(400).send({
          error: 'Expected multipart/form-data upload with a video file.',
          code: 'MULTIPART_REQUIRED',
        });
      }

      let videoBuffer: Buffer | undefined;
      let videoMimeType = 'video/mp4';
      let videoFilename = '';
      let voiceNoteBuffer: Buffer | undefined;
      let voiceNoteMimeType: string | undefined;
      const fields: Record<string, string> = {};

      for await (const part of req.parts()) {
        if (part.type === 'file') {
          const buf = await part.toBuffer();
          if (part.fieldname === 'video') {
            videoBuffer = buf;
            videoMimeType = part.mimetype || 'video/mp4';
            videoFilename = part.filename || '';
          } else if (part.fieldname === 'voiceNote' && buf.length > 0) {
            voiceNoteBuffer = buf;
            voiceNoteMimeType = part.mimetype || 'audio/webm';
          }
        } else {
          fields[part.fieldname] = String(part.value ?? '').trim();
        }
      }

      if (
        fields.provenance === 'synthetic_demo' ||
        fields.isSynthetic === 'true' ||
        isSyntheticIdentifier(fields.placeId) ||
        isSyntheticIdentifier(fields.entranceLabel) ||
        isSyntheticIdentifier(videoFilename)
      ) {
        return reply.code(403).send({
          error:
            'Synthetic demo videos and simulated scenarios cannot be uploaded or stored as real AccessPulse audits.',
          code: 'SYNTHETIC_AUDIT_FORBIDDEN',
        });
      }

      const parsedFields = CreateAuditFieldsSchema.safeParse({
        placeId: fields.placeId,
        placeName: fields.placeName,
        formattedAddress: fields.formattedAddress || undefined,
        entranceLabel: fields.entranceLabel,
        arrivalMode: fields.arrivalMode || undefined,
        contributorUid: authUser.uid,
      });

      if (!parsedFields.success) {
        return reply.code(400).send({
          error: 'Invalid audit upload fields.',
          code: 'INVALID_AUDIT_FIELDS',
          details: parsedFields.error.flatten(),
        });
      }

      if (!videoBuffer || videoBuffer.length === 0) {
        return reply.code(400).send({
          error: 'A non-empty video file is required in the "video" field.',
          code: 'VIDEO_REQUIRED',
        });
      }

      const lowerMime = videoMimeType.toLowerCase();
      if (!lowerMime.startsWith('video/') && lowerMime !== 'application/octet-stream') {
        return reply.code(400).send({
          error: `Unsupported video MIME type: ${videoMimeType}`,
          code: 'INVALID_VIDEO_TYPE',
        });
      }

      // Enforce server-side valid video container check & 90-second maximum limit
      const videoCheck = await validateUploadedVideo(videoBuffer, videoMimeType);
      if (!videoCheck.valid) {
        return reply.code(400).send({
          error: videoCheck.reason ?? 'Invalid video file.',
          code: videoCheck.code ?? 'INVALID_VIDEO_FILE',
        });
      }

      const nowIso = new Date().toISOString();
      const { placeId, placeName, formattedAddress, entranceLabel, arrivalMode } =
        parsedFields.data;
      const contributorUid = authUser.uid;
      const voiceNoteText = fields.voiceNoteText?.trim() || undefined;
      const dropOffLandmark = fields.dropOffLandmark?.trim().slice(0, 200) || undefined;

      // Ensure Place exists
      let place = await storage.repo.getPlace(placeId);
      if (!place) {
        const newPlace: Place = {
          placeId,
          name: placeName,
          formattedAddress: formattedAddress ?? '',
          location: { lat: 0, lng: 0 },
          googleAccessibilityOptions: {},
          updatedAt: nowIso,
        };
        place = await storage.repo.upsertPlace(newPlace);
      }

      // Match existing Entrance by label (case-insensitive) or create new
      const existingEntrances = await storage.repo.listEntrancesByPlace(place.placeId);
      const normLabel = entranceLabel.toLowerCase();
      let entrance = existingEntrances.find((e) => e.label.trim().toLowerCase() === normLabel);
      if (!entrance) {
        const newEntrance: Entrance = {
          entranceId: `ent_${crypto.randomUUID().slice(0, 12)}`,
          placeId: place.placeId,
          label: entranceLabel,
          arrivalMode,
          ...(dropOffLandmark ? { dropOffLandmark } : {}),
        };
        entrance = await storage.repo.upsertEntrance(newEntrance);
      } else if (dropOffLandmark) {
        entrance = await storage.repo.upsertEntrance({
          ...entrance,
          dropOffLandmark,
        });
      }

      const auditId = `aud_${crypto.randomUUID().slice(0, 12)}`;
      const videoExt = extensionForVideoMime(videoMimeType);
      const videoObjectPath = `videos/${auditId}/route${videoExt}`;
      await storage.media.saveBuffer(videoObjectPath, videoBuffer, videoMimeType);

      const audit: Audit = {
        auditId,
        placeId: place.placeId,
        entranceId: entrance.entranceId,
        contributorUid,
        recordedAt: nowIso,
        videoPath: videoObjectPath,
        modelId: MODEL_CONFIG.video,
        status: 'analyzing',
        progressStage: 'queued',
        routeSummary: '',
        segments: [],
        positives: [],
        unclear: [],
        ...(voiceNoteText ? { voiceNoteTranscript: voiceNoteText } : {}),
        createdAt: nowIso,
      };
      await storage.repo.upsertAudit(audit);

      activePipelineAuditIds.add(auditId);
      void runVideoAnalysisPipeline(
        {
          auditId,
          videoBuffer,
          mimeType: videoMimeType,
          ...(voiceNoteBuffer ? { voiceNoteBuffer, voiceNoteMimeType } : {}),
        },
        storage,
      )
        .catch(async (err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          req.log.error({ err: msg, auditId }, 'Video analysis pipeline failed');
          const latest = (await storage.repo.getAudit(auditId)) ?? audit;
          await storage.repo.upsertAudit({
            ...latest,
            status: 'failed',
            progressStage: 'failed',
            errorMessage: msg,
          });
        })
        .finally(() => {
          activePipelineAuditIds.delete(auditId);
        });

      return reply.code(202).send({
        auditId,
        entranceId: entrance.entranceId,
        status: 'analyzing' as const,
      });
    });

    app.post<{ Params: { id: string } }>('/api/findings/:id/review', async (req, reply) => {
      if (isSyntheticIdentifier(req.params.id)) {
        return reply.code(403).send({
          error:
            'Synthetic demo observations cannot be reviewed through the real findings endpoint. Use /api/synthetic-demos/:scenarioId/simulate-review instead.',
          code: 'SYNTHETIC_AUDIT_FORBIDDEN',
        });
      }

      const authUser = await requireAuth(req, reply, storage, options);
      if (!authUser) return;

      const parsed = FindingReviewRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'Invalid finding review payload.',
          code: 'INVALID_REVIEW',
          details: parsed.error.flatten(),
        });
      }

      const existing = await storage.repo.getFinding(req.params.id);
      if (!existing) {
        return reply.code(404).send({
          error: 'Finding not found.',
          code: 'FINDING_NOT_FOUND',
        });
      }

      const parentAudit = await storage.repo.getAudit(existing.auditId);
      if (!parentAudit) {
        return reply.code(404).send({
          error: 'Parent audit not found.',
          code: 'AUDIT_NOT_FOUND',
        });
      }

      if (parentAudit.contributorUid !== authUser.uid) {
        return reply.code(403).send({
          error: 'Only the contributor who recorded this audit can review its findings.',
          code: 'FORBIDDEN_NOT_OWNER',
        });
      }

      if (parentAudit.status !== 'draft') {
        return reply.code(409).send({
          error: `Findings cannot be modified once an audit is "${parentAudit.status}". Only draft audits can be reviewed.`,
          code: 'AUDIT_NOT_EDITABLE',
        });
      }

      // Only mark an estimate as measured when measuredValue is explicitly provided;
      // editing description/severity alone preserves any AI estimate with isMeasured: false.
      const updatedEstimate =
        parsed.data.measuredValue !== undefined
          ? {
              quantity: existing.estimate?.quantity ?? defaultEstimateQuantity(existing.type),
              value: parsed.data.measuredValue,
              basis: 'Contributor measurement',
              isMeasured: true,
            }
          : existing.estimate;

      const updated: Finding = {
        ...existing,
        contributorVerdict: parsed.data.verdict,
        ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
        ...(parsed.data.severity !== undefined
          ? { severity: parsed.data.severity as 1 | 2 | 3 | 4 | 5 }
          : {}),
        ...(updatedEstimate !== undefined ? { estimate: updatedEstimate } : {}),
      };

      const saved = await storage.repo.upsertFinding(updated);
      return {
        finding: {
          ...saved,
          frameUrl: storage.media.getPublicUrl(saved.framePath),
        },
      };
    });

    app.post<{ Params: { id: string } }>('/api/audits/:id/publish', async (req, reply) => {
      if (isSyntheticIdentifier(req.params.id)) {
        return reply.code(403).send({
          error: 'Synthetic demo scenarios cannot be published as real AccessPulse audits.',
          code: 'SYNTHETIC_AUDIT_FORBIDDEN',
        });
      }

      const authUser = await requireAuth(req, reply, storage, options);
      if (!authUser) return;

      const audit = await storage.repo.getAudit(req.params.id);
      if (!audit) {
        return reply.code(404).send({
          error: 'Audit not found.',
          code: 'AUDIT_NOT_FOUND',
        });
      }

      if (
        isSyntheticIdentifier(audit.placeId) ||
        (audit as Audit & { provenance?: string }).provenance === 'synthetic_demo'
      ) {
        return reply.code(403).send({
          error: 'Synthetic demo records cannot be published as real AccessPulse audits.',
          code: 'SYNTHETIC_AUDIT_FORBIDDEN',
        });
      }

      if (audit.contributorUid !== authUser.uid) {
        return reply.code(403).send({
          error: 'Only the contributor who recorded this audit can publish it.',
          code: 'FORBIDDEN_NOT_OWNER',
        });
      }

      if (audit.status !== 'draft') {
        return reply.code(409).send({
          error: `Cannot publish an audit with status "${audit.status}". Only completed draft audits can be published.`,
          code: 'AUDIT_NOT_PUBLISHABLE',
        });
      }

      const findings = await storage.repo.listFindingsByAudit(audit.auditId);
      const pendingFindings = findings.filter((f) => f.contributorVerdict === 'pending');
      if (pendingFindings.length > 0) {
        return reply.code(400).send({
          error: `Every finding must be reviewed before publishing (${pendingFindings.length} still pending).`,
          code: 'UNREVIEWED_FINDINGS',
        });
      }

      const activeFindings = findings.filter((f) => f.contributorVerdict !== 'rejected');
      const hasRoutePositives = audit.positives.some(
        (p) =>
          p.type === 'level_entry' ||
          p.type === 'ramp' ||
          p.type === 'lift' ||
          p.type === 'tactile' ||
          p.type === 'handrail',
      );
      const reachedEntrance = audit.segments.some(
        (s) => s.label === 'entrance' || s.label === 'approach',
      );

      if ((activeFindings.length === 0 && !hasRoutePositives) || !reachedEntrance) {
        return reply.code(400).send({
          error:
            'This audit shows no verified entrance approach or accessibility evidence and cannot overwrite an entrance record.',
          code: 'NO_ROUTE_EVIDENCE',
        });
      }

      const entrance = await storage.repo.getEntrance(audit.entranceId);
      if (!entrance) {
        return reply.code(404).send({
          error: 'Linked entrance not found.',
          code: 'ENTRANCE_NOT_FOUND',
        });
      }

      const nowIso = new Date().toISOString();
      const updatedAudit: Audit = {
        ...audit,
        status: 'confirmed',
        progressStage: 'confirmed',
      };
      const updatedEntrance: Entrance = {
        ...entrance,
        latestAuditId: audit.auditId,
        latestConfirmedAt: nowIso,
      };

      await storage.repo.upsertAudit(updatedAudit);
      await storage.repo.upsertEntrance(updatedEntrance);
      invalidatePlaceAuditCache(audit.placeId);

      return { audit: updatedAudit, entrance: updatedEntrance };
    });
  };
