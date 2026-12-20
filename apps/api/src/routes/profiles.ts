import type { FastifyPluginAsync } from 'fastify';
import { createProfileFromPreset, MobilityProfileSchema } from '@accesspulse/shared';
import { requireAuth } from '../services/auth-service.js';
import type { StorageBundle } from '../storage/index.js';

export const profilesRoutes =
  (storage: StorageBundle, options?: { dataDir?: string }): FastifyPluginAsync =>
  async (app) => {
    app.get<{ Params: { uid: string } }>('/api/profiles/:uid', async (req, reply) => {
      const authUser = await requireAuth(req, reply, storage, options);
      if (!authUser) return;
      if (authUser.uid !== req.params.uid) {
        return reply.code(403).send({
          error: 'You can only view your own saved mobility profile.',
          code: 'FORBIDDEN_NOT_OWNER',
        });
      }

      const existing = await storage.repo.getProfile(req.params.uid);
      if (!existing) {
        return { profile: createProfileFromPreset('manual_wheelchair', 'en', req.params.uid) };
      }
      return { profile: existing };
    });

    app.put<{ Params: { uid: string } }>('/api/profiles/:uid', async (req, reply) => {
      const authUser = await requireAuth(req, reply, storage, options);
      if (!authUser) return;
      if (authUser.uid !== req.params.uid) {
        return reply.code(403).send({
          error: 'You can only update your own saved mobility profile.',
          code: 'FORBIDDEN_NOT_OWNER',
        });
      }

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
