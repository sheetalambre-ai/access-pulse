import type { FastifyPluginAsync } from 'fastify';
import { CreatePulseRequestSchema, type LivePulseSummary } from '@accesspulse/shared';
import { authenticateRequest } from '../services/auth-service.js';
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
  };
