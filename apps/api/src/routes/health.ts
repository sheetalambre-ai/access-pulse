import type { FastifyPluginAsync } from 'fastify';
import { env } from '../config/env.js';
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

    // Public browser-safe configuration only — never expose server API keys or secrets.
    app.get('/api/public-config', async () => {
      return {
        googleMapsJsKey: env.VITE_GOOGLE_MAPS_API_KEY || '',
      };
    });
  };
