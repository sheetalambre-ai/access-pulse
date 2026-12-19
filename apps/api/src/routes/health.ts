import type { FastifyPluginAsync } from 'fastify';
import { MODEL_CONFIG, hasGeminiApiKey, hasMapsApiKey } from '../config/models.js';
import type { StorageBundle } from '../storage/index.js';

export const healthRoutes =
  (storage: StorageBundle): FastifyPluginAsync =>
  async (app) => {
    app.get('/api/health', async () => {
      return {
        status: 'ok',
        service: 'access-pulse-api',
        storageMode: storage.mode,
        models: MODEL_CONFIG,
        configured: {
          geminiKey: hasGeminiApiKey(),
          mapsKey: hasMapsApiKey(),
        },
        timestamp: new Date().toISOString(),
      };
    });
  };
