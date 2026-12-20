import type { FastifyPluginAsync } from 'fastify';
import {
  CreatePlacePulseRequestSchema,
  CreatePulseRequestSchema,
  type Entrance,
  type LivePulseSummary,
  type Place,
} from '@accesspulse/shared';
import { authenticateRequest } from '../services/auth-service.js';
import { fetchGooglePlaceById } from '../services/places-service.js';
import { createAccessPulseCheckIn, summarizeActivePulses } from '../services/pulse-service.js';
import { createRateLimiter } from '../services/rate-limit.js';
import type { StorageBundle } from '../storage/index.js';

export const pulsesRoutes =
  (storage: StorageBundle, options?: { dataDir?: string }): FastifyPluginAsync =>
  async (app) => {
    const createPulseLimiter = createRateLimiter({
      max: 15,
      windowMs: 5 * 60 * 1000,
      keyPrefix: 'pulse_create',
    });

    app.get<{ Params: { placeId: string } }>('/api/places/:placeId/pulses', async (req, reply) => {
      const place = await storage.repo.getPlace(req.params.placeId);
      if (!place) {
        return reply.code(404).send({ error: 'Place not found', code: 'PLACE_NOT_FOUND' });
      }

      const [entrances, pulses] = await Promise.all([
        storage.repo.listEntrancesByPlace(place.placeId),
        storage.repo.listActivePulsesByPlace(place.placeId),
      ]);

      const now = new Date();
      const summaries: Record<string, LivePulseSummary> = {};
      for (const entrance of entrances) {
        const entrancePulses = pulses.filter((p) => p.entranceId === entrance.entranceId);
        summaries[entrance.entranceId] = summarizeActivePulses(entrancePulses, now);
      }

      return { pulses, summaries };
    });

    app.post<{ Params: { placeId: string; entranceId: string } }>(
      '/api/places/:placeId/entrances/:entranceId/pulses',
      { preHandler: createPulseLimiter },
      async (req, reply) => {
        const parsed = CreatePulseRequestSchema.safeParse(req.body);
        if (!parsed.success) {
          return reply.code(400).send({
            error: 'Invalid Access Pulse check-in payload.',
            code: 'INVALID_PULSE_REQUEST',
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

        const authUser = await authenticateRequest(req, storage, options);
        const result = await createAccessPulseCheckIn(storage.repo, {
          placeId: place.placeId,
          entranceId: entrance.entranceId,
          status: parsed.data.status,
          note: parsed.data.note,
          reporterUid: authUser?.uid,
          reporterRole: authUser ? 'contributor' : 'community',
        });

        return reply.code(201).send(result);
      },
    );

    // Community Pulse reporting for unverified places that may not have a recorded entrance yet.
    // Never fabricates a structural audit; only attaches a live 6-hour check-in to an unverified stub entrance.
    app.post<{ Params: { placeId: string } }>(
      '/api/places/:placeId/pulses',
      { preHandler: createPulseLimiter },
      async (req, reply) => {
        const parsed = CreatePlacePulseRequestSchema.safeParse(req.body);
        if (!parsed.success) {
          return reply.code(400).send({
            error: 'Invalid Access Pulse check-in payload.',
            code: 'INVALID_PULSE_REQUEST',
            details: parsed.error.flatten(),
          });
        }

        const placeId = req.params.placeId.trim();
        let place: Place | null = await storage.repo.getPlace(placeId);
        if (!place) {
          place = await fetchGooglePlaceById(storage.repo, placeId, { logger: req.log });
        }
        if (!place && parsed.data.place) {
          place = {
            placeId,
            name: parsed.data.place.name,
            formattedAddress: parsed.data.place.formattedAddress,
            location: parsed.data.place.location,
            ...(parsed.data.place.category ? { category: parsed.data.place.category } : {}),
            googleAccessibilityOptions: parsed.data.place.googleAccessibilityOptions ?? {},
            updatedAt: new Date().toISOString(),
          };
          await storage.repo.upsertPlace(place);
        }
        if (!place) {
          return reply.code(404).send({ error: 'Place not found', code: 'PLACE_NOT_FOUND' });
        }

        const existingEntrances = await storage.repo.listEntrancesByPlace(place.placeId);
        let targetEntrance: Entrance | undefined = existingEntrances[0];
        if (!targetEntrance) {
          targetEntrance = {
            entranceId: `ent_main_${place.placeId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64)}`,
            placeId: place.placeId,
            label: 'Main Entrance (Unverified)',
            arrivalMode: 'auto',
            location: place.location,
            entranceVerified: false,
          };
          await storage.repo.upsertEntrance(targetEntrance);
        }

        const authUser = await authenticateRequest(req, storage, options);
        const result = await createAccessPulseCheckIn(storage.repo, {
          placeId: place.placeId,
          entranceId: targetEntrance.entranceId,
          status: parsed.data.status,
          note: parsed.data.note,
          reporterUid: authUser?.uid,
          reporterRole: authUser ? 'contributor' : 'community',
        });

        return reply.code(201).send({
          ...result,
          entranceId: targetEntrance.entranceId,
        });
      },
    );
  };
