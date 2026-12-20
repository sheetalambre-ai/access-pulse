import type { FastifyPluginAsync } from 'fastify';
import {
  EntranceUpdateRequestSchema,
  decodeProfileQuery,
  evaluateFindingForProfile,
  getGuidelineForBarrier,
  computeVerdict,
  type Audit,
  type Entrance,
  type EntranceDetailResponse,
  type PlaceSummaryResponse,
} from '@accesspulse/shared';
import type { StorageBundle } from '../storage/index.js';
import { requireAuth } from '../services/auth-service.js';
import {
  fetchGooglePlaceById,
  fetchGooglePlaceSupplement,
  searchPlacesWithBaseline,
} from '../services/places-service.js';
import {
  buildLatestAvailableInformation,
  fetchGroundedPublicWebInfo,
} from '../services/latest-info-service.js';
import { summarizeActivePulses } from '../services/pulse-service.js';
import {
  buildEntranceSummaryCard,
  enrichFindingsForProfile,
  sortEntranceCardsBestFirst,
} from '../verdict/index.js';

export const placesRoutes =
  (storage: StorageBundle, options?: { dataDir?: string }): FastifyPluginAsync =>
  async (app) => {
    app.get<{ Querystring: { q?: string; lat?: string; lng?: string } }>(
      '/api/places/search',
      async (req, reply) => {
        const parsedLat = req.query.lat !== undefined ? Number(req.query.lat) : undefined;
        const parsedLng = req.query.lng !== undefined ? Number(req.query.lng) : undefined;
        const places = await searchPlacesWithBaseline(storage.repo, {
          q: req.query.q,
          lat: parsedLat !== undefined && Number.isFinite(parsedLat) ? parsedLat : undefined,
          lng: parsedLng !== undefined && Number.isFinite(parsedLng) ? parsedLng : undefined,
          logger: req.log,
        });
        reply.header('Cache-Control', 'public, max-age=30, stale-while-revalidate=120');
        return { places };
      },
    );

    app.get<{ Params: { placeId: string }; Querystring: { profile?: string } }>(
      '/api/places/:placeId/summary',
      async (req, reply) => {
        let place = await storage.repo.getPlace(req.params.placeId);
        if (!place) {
          place = await fetchGooglePlaceById(storage.repo, req.params.placeId, {
            logger: req.log,
          });
        }
        if (!place) {
          return reply.code(404).send({ error: 'Place not found', code: 'PLACE_NOT_FOUND' });
        }

        const profile = decodeProfileQuery(req.query.profile);
        const [entrances, placePulses] = await Promise.all([
          storage.repo.listEntrancesByPlace(place.placeId),
          storage.repo.listActivePulsesByPlace(place.placeId),
        ]);
        const now = new Date();

        const confirmedAuditsForInfo: Array<{
          audit: Audit;
          entranceLabel: string;
          confirmedAt?: string;
        }> = [];

        const cards = await Promise.all(
          entrances.map(async (entrance) => {
            const livePulse = summarizeActivePulses(
              placePulses.filter((p) => p.entranceId === entrance.entranceId),
              now,
            );
            if (!entrance.latestAuditId) {
              return buildEntranceSummaryCard(entrance, [], profile, { livePulse });
            }
            const audit = await storage.repo.getAudit(entrance.latestAuditId);
            if (!audit || audit.status !== 'confirmed') {
              return buildEntranceSummaryCard(entrance, [], profile, { livePulse });
            }
            confirmedAuditsForInfo.push({
              audit,
              entranceLabel: entrance.label,
              ...(entrance.latestConfirmedAt ? { confirmedAt: entrance.latestConfirmedAt } : {}),
            });
            const findings = await storage.repo.listFindingsByAudit(audit.auditId);
            return buildEntranceSummaryCard(entrance, findings, profile, {
              auditId: audit.auditId,
              recordedAt: audit.recordedAt,
              positives: audit.positives,
              segments: audit.segments,
              unclear: audit.unclear,
              routeSummary: audit.routeSummary,
              hasVideo: Boolean(audit.videoPath),
              livePulse,
            });
          }),
        );

        const sorted = sortEntranceCardsBestFirst(cards);
        const bestCard = sorted[0];

        const hasConfirmedAudit = confirmedAuditsForInfo.length > 0;
        const [googleSuppResult, publicWebItem] = await Promise.all([
          fetchGooglePlaceSupplement(place.placeId, { logger: req.log, now }),
          !hasConfirmedAudit
            ? fetchGroundedPublicWebInfo(place, { now })
            : Promise.resolve(null),
        ]);

        const latestInfo = buildLatestAvailableInformation({
          place,
          entrances: sorted,
          audits: confirmedAuditsForInfo,
          pulses: placePulses,
          googleSupplement: googleSuppResult?.supplement ?? null,
          publicWebItem,
          now,
        });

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
          latestInfo,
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
        const [rawAudit, entrancePulses] = await Promise.all([
          entrance.latestAuditId ? storage.repo.getAudit(entrance.latestAuditId) : null,
          storage.repo.listActivePulsesByEntrance(entrance.entranceId),
        ]);
        const audit = rawAudit && rawAudit.status === 'confirmed' ? rawAudit : null;
        const rawFindings = audit ? await storage.repo.listFindingsByAudit(audit.auditId) : [];
        const positives = audit?.positives ?? [];
        const verdict = computeVerdict(rawFindings, profile, {
          recordedAt: audit?.recordedAt ?? null,
          positives,
          ...(audit ? { segments: audit.segments, unclear: audit.unclear, routeSummary: audit.routeSummary } : {}),
        });
        const livePulse = summarizeActivePulses(entrancePulses);
        const now = new Date();
        const cardForInfo = buildEntranceSummaryCard(entrance, rawFindings, profile, {
          ...(audit ? { auditId: audit.auditId, recordedAt: audit.recordedAt } : {}),
          positives,
          hasVideo: Boolean(audit?.videoPath),
          livePulse,
        });
        const googleSuppResult = await fetchGooglePlaceSupplement(place.placeId, {
          logger: req.log,
          now,
        });
        const latestInfo = buildLatestAvailableInformation({
          place,
          entrances: [cardForInfo],
          audits: audit
            ? [
                {
                  audit,
                  entranceLabel: entrance.label,
                  ...(entrance.latestConfirmedAt ? { confirmedAt: entrance.latestConfirmedAt } : {}),
                },
              ]
            : [],
          pulses: entrancePulses,
          livePulse,
          googleSupplement: googleSuppResult?.supplement ?? null,
          now,
        });

        const response: EntranceDetailResponse = {
          place,
          entrance,
          audit,
          videoUrl: storage.media.getPublicUrl(audit?.videoPath),
          findings: enrichFindingsForProfile(
            rawFindings,
            profile,
            storage.media,
            positives,
            audit?.segments,
          ),
          positives,
          unclear: audit?.unclear ?? [],
          verdict,
          livePulse,
          latestInfo,
        };

        return response;
      },
    );

    app.patch<{ Params: { placeId: string; entranceId: string } }>(
      '/api/places/:placeId/entrances/:entranceId',
      async (req, reply) => {
        const authUser = await requireAuth(req, reply, storage, options);
        if (!authUser) return;

        const parsed = EntranceUpdateRequestSchema.safeParse(req.body);
        if (!parsed.success) {
          return reply.code(400).send({
            error: 'Invalid entrance update payload.',
            code: 'INVALID_ENTRANCE_UPDATE',
            details: parsed.error.flatten(),
          });
        }

        const place = await storage.repo.getPlace(req.params.placeId);
        if (!place) {
          return reply.code(404).send({ error: 'Place not found', code: 'PLACE_NOT_FOUND' });
        }

        const entrance = await storage.repo.getEntrance(req.params.entranceId);
        if (!entrance || entrance.placeId !== place.placeId) {
          return reply.code(404).send({ error: 'Entrance not found', code: 'ENTRANCE_NOT_FOUND' });
        }

        const mergedDriverNote = parsed.data.driverNote
          ? {
              ...(entrance.driverNote ?? {}),
              ...parsed.data.driverNote,
            }
          : entrance.driverNote;

        const updated: Entrance = {
          ...entrance,
          ...(parsed.data.location !== undefined ? { location: parsed.data.location } : {}),
          ...(parsed.data.dropOffPoint !== undefined
            ? { dropOffPoint: parsed.data.dropOffPoint }
            : {}),
          ...(parsed.data.dropOffLandmark !== undefined
            ? { dropOffLandmark: parsed.data.dropOffLandmark }
            : {}),
          ...(mergedDriverNote !== undefined ? { driverNote: mergedDriverNote } : {}),
          ...(parsed.data.entranceVerified !== undefined
            ? { entranceVerified: parsed.data.entranceVerified }
            : {}),
        };

        const saved = await storage.repo.upsertEntrance(updated);
        return { entrance: saved };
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
        const allFindings = audit ? await storage.repo.listFindingsByAudit(audit.auditId) : [finding];
        const activeFindings = allFindings.filter((f) => f.contributorVerdict !== 'rejected');
        const profile = decodeProfileQuery(req.query.profile);
        const evaluation = evaluateFindingForProfile(finding, profile, {
          positives: audit?.positives ?? [],
          activeFindings,
          segments: audit?.segments,
        });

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
