import type { FastifyPluginAsync } from 'fastify';
import { DiscoveryRequestSchema } from '@accesspulse/shared';
import type { StorageBundle } from '../storage/index.js';
import { runScenarioDiscovery } from '../services/discovery-service.js';

export const discoveryRoutes =
  (storage: StorageBundle): FastifyPluginAsync =>
  async (app) => {
    app.post('/api/discover', async (req, reply) => {
      const parsed = DiscoveryRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'Invalid discovery request payload.',
          code: 'INVALID_DISCOVERY_REQUEST',
          details: parsed.error.flatten(),
        });
      }

      const result = await runScenarioDiscovery(
        storage,
        {
          query: parsed.data.query,
          location: parsed.data.location,
          locationLabel: parsed.data.locationLabel,
          radiusMeters: parsed.data.radiusMeters,
          categoryOverride: parsed.data.categoryOverride,
          requiredAttributesOverride: parsed.data.requiredAttributesOverride,
          openNowOnly: parsed.data.openNowOnly,
          profile: parsed.data.profile,
        },
        { logger: req.log },
      );

      reply.header('Cache-Control', 'no-store');
      return result;
    });
  };
