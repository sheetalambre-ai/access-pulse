import type { FastifyPluginAsync } from 'fastify';
import { createProfileFromPreset, MobilityProfileSchema } from '@accesspulse/shared';
import type { StorageBundle } from '../storage/index.js';

export const profilesRoutes =
  (storage: StorageBundle): FastifyPluginAsync =>
  async (app) => {
    app.get<{ Params: { uid: string } }>('/api/profiles/:uid', async (req) => {
      const existing = await storage.repo.getProfile(req.params.uid);
      if (!existing) {
        return { profile: createProfileFromPreset('manual_wheelchair', 'en', req.params.uid) };
      }
      return { profile: existing };
    });

    app.put<{ Params: { uid: string } }>('/api/profiles/:uid', async (req, reply) => {
      const parsed = MobilityProfileSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'Invalid mobility profile payload',
          code: 'INVALID_PROFILE',
          details: parsed.error.flatten(),
        });
      }
      const profile = await storage.repo.saveProfile(req.params.uid, parsed.data);
      return { profile };
    });
  };
