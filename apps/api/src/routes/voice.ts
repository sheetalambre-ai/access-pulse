import type { FastifyPluginAsync } from 'fastify';
import type { StorageBundle } from '../storage/index.js';

export const voiceRoutes =
  (_storage: StorageBundle): FastifyPluginAsync =>
  async (app) => {
    // TODO(Agent B): Mint short-lived ephemeral Gemini Live API token with 4 pre-configured tools
    app.post('/api/live-token', async (_req, reply) => {
      return reply.code(501).send({
        error: 'Live ephemeral token minting will be wired by Agent B after verifying GEMINI_LIVE_MODEL.',
        code: 'NOT_IMPLEMENTED',
      });
    });

    // TODO(Agent B): Generate & cache spoken summary audio via MODEL_CONFIG.tts
    app.post('/api/speak', async (_req, reply) => {
      return reply.code(501).send({
        error: 'TTS endpoint will be wired by Agent B after verifying GEMINI_TTS_MODEL.',
        code: 'NOT_IMPLEMENTED',
      });
    });

    // TODO(Agent B): Push-to-talk audio fallback (transcribe -> grounded answer -> TTS)
    app.post('/api/ask-fallback', async (_req, reply) => {
      return reply.code(501).send({
        error: 'Voice fallback endpoint will be wired by Agent B.',
        code: 'NOT_IMPLEMENTED',
      });
    });
  };
