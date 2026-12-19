import type { FastifyPluginAsync } from 'fastify';
import {
  decodeProfileQuery,
  evaluateFindingForProfile,
  getGuidelineForBarrier,
  computeVerdict,
  type EntranceDetailResponse,
  type PlaceSummaryResponse,
} from '@accesspulse/shared';
import type { StorageBundle } from '../storage/index.js';
import {
  buildEntranceSummaryCard,
  enrichFindingsForProfile,
  sortEntranceCardsBestFirst,
} from '../verdict/index.js';

export const placesRoutes =
  (storage: StorageBundle): FastifyPluginAsync =>
  async (app) => {
    app.get<{ Querystring: { q?: string; lat?: string; lng?: string } }>(
      '/api/places/search',
      async (req) => {
        const places = await storage.repo.searchPlaces(req.query.q);
        return { places };
      },
    );

    app.get<{ Params: { placeId: string }; Querystring: { profile?: string } }>(
      '/api/places/:placeId/summary',
      async (req, reply) => {
        const place = await storage.repo.getPlace(req.params.placeId);
        if (!place) {
          return reply.code(404).send({ error: 'Place not found', code: 'PLACE_NOT_FOUND' });
        }

        const profile = decodeProfileQuery(req.query.profile);
        const entrances = await storage.repo.listEntrancesByPlace(place.placeId);

        const cards = await Promise.all(
          entrances.map(async (entrance) => {
            if (!entrance.latestAuditId) {
              return buildEntranceSummaryCard(entrance, [], profile);
            }
            const audit = await storage.repo.getAudit(entrance.latestAuditId);
            if (!audit || audit.status !== 'confirmed') {
              return buildEntranceSummaryCard(entrance, [], profile);
            }
            const findings = await storage.repo.listFindingsByAudit(audit.auditId);
            return buildEntranceSummaryCard(entrance, findings, profile, {
              auditId: audit.auditId,
              recordedAt: audit.recordedAt,
              positives: audit.positives,
              hasVideo: Boolean(audit.videoPath),
            });
          }),
        );

        const sorted = sortEntranceCardsBestFirst(cards);
        const bestCard = sorted[0];

        const response: PlaceSummaryResponse = {
          place,
          profile,
          overallVerdict: bestCard
            ? bestCard.verdict
            : {
                status: 'unknown',
                oneLineReason: 'No entrances checked yet for this place.',
                decidingFindings: [],
                isStale: false,
                daysSinceChecked: null,
                checkedAt: null,
              },
          bestEntranceId:
            bestCard && bestCard.verdict.status !== 'unknown'
              ? bestCard.entrance.entranceId
              : null,
          entrances: sorted,
          googleMapsBaseline: place.googleAccessibilityOptions,
        };

        return response;
      },
    );

    app.get<{ Params: { entranceId: string }; Querystring: { profile?: string } }>(
      '/api/entrances/:entranceId',
      async (req, reply) => {
        const entrance = await storage.repo.getEntrance(req.params.entranceId);
        if (!entrance) {
          return reply.code(404).send({ error: 'Entrance not found', code: 'ENTRANCE_NOT_FOUND' });
        }
        const place = await storage.repo.getPlace(entrance.placeId);
        if (!place) {
          return reply.code(404).send({ error: 'Place not found', code: 'PLACE_NOT_FOUND' });
        }

        const profile = decodeProfileQuery(req.query.profile);
        const audit = entrance.latestAuditId
          ? await storage.repo.getAudit(entrance.latestAuditId)
          : null;
        const rawFindings = audit ? await storage.repo.listFindingsByAudit(audit.auditId) : [];
        const positives = audit?.positives ?? [];
        const verdict = computeVerdict(rawFindings, profile, {
          recordedAt: audit?.recordedAt ?? null,
          positives,
        });

        const response: EntranceDetailResponse = {
          place,
          entrance,
          audit,
          videoUrl: storage.media.getPublicUrl(audit?.videoPath),
          findings: enrichFindingsForProfile(rawFindings, profile, storage.media, positives),
          positives,
          unclear: audit?.unclear ?? [],
          verdict,
        };

        return response;
      },
    );

    app.get<{ Params: { findingId: string }; Querystring: { profile?: string } }>(
      '/api/findings/:findingId',
      async (req, reply) => {
        const finding = await storage.repo.getFinding(req.params.findingId);
        if (!finding) {
          return reply.code(404).send({ error: 'Finding not found', code: 'FINDING_NOT_FOUND' });
        }
        const audit = await storage.repo.getAudit(finding.auditId);
        const profile = decodeProfileQuery(req.query.profile);
        const evaluation = evaluateFindingForProfile(finding, profile);

        return {
          finding,
          frameUrl: storage.media.getPublicUrl(finding.framePath),
          videoUrl: storage.media.getPublicUrl(audit?.videoPath),
          impactOnProfile: evaluation.impact,
          impactReason: evaluation.reason,
          guidelineClause: getGuidelineForBarrier(finding.type),
        };
      },
    );
  };
