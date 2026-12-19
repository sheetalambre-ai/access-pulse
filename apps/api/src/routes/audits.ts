import type { FastifyPluginAsync } from 'fastify';
import {
  getGuidelineForBarrier,
  type InstitutionReport,
  type PriorityFixItem,
} from '@accesspulse/shared';
import type { StorageBundle } from '../storage/index.js';

const PRIORITY_RANK = { P0: 0, P1: 1, P2: 2 } as const;

export const auditsRoutes =
  (storage: StorageBundle): FastifyPluginAsync =>
  async (app) => {
    // Working read endpoint for polling & reviewing seeded/existing audits
    app.get<{ Params: { id: string } }>('/api/audits/:id', async (req, reply) => {
      const audit = await storage.repo.getAudit(req.params.id);
      if (!audit) {
        return reply.code(404).send({ error: 'Audit not found', code: 'AUDIT_NOT_FOUND' });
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
      };

      return report;
    });

    // TODO(Agent A/B): Implement multipart video upload + async Gemini video analysis
    app.post('/api/audits', async (_req, reply) => {
      return reply.code(501).send({
        error: 'Video upload and analysis pipeline will be wired by Agents A & B.',
        code: 'NOT_IMPLEMENTED',
      });
    });

    // TODO(Agent B): Implement contributor confirm / reject / edit persistence
    app.post<{ Params: { id: string } }>('/api/findings/:id/review', async (_req, reply) => {
      return reply.code(501).send({
        error: 'Finding review endpoint will be wired by Agent B.',
        code: 'NOT_IMPLEMENTED',
      });
    });

    // TODO(Agent B): Implement audit publishing & entrance latestAuditId pointer update
    app.post<{ Params: { id: string } }>('/api/audits/:id/publish', async (_req, reply) => {
      return reply.code(501).send({
        error: 'Audit publish endpoint will be wired by Agent B.',
        code: 'NOT_IMPLEMENTED',
      });
    });
  };
