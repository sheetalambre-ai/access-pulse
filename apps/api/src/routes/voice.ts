import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  LanguageCodeSchema,
  LiveTokenRequestSchema,
  MobilityProfileSchema,
  SpeakRequestSchema,
  createProfileFromPreset,
  decodeProfileQuery,
  type MobilityProfile,
} from '@accesspulse/shared';
import { analyzeArrivalSnapshot } from '../analysis/index.js';
import {
  ServiceError,
  createRateLimiter,
  handleAskFallback,
  mintLiveEphemeralToken,
  synthesizeSpeech,
} from '../services/index.js';
import type { StorageBundle } from '../storage/index.js';

const MAX_VISION_ASSIST_BYTES = 6 * 1024 * 1024; // 6 MB

const VisionAssistRequestSchema = z.object({
  imageBase64: z.string().min(10),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).default('image/jpeg'),
  language: LanguageCodeSchema.default('en'),
  profile: MobilityProfileSchema,
  question: z.string().trim().max(300).optional(),
});

const AskFallbackJsonSchema = z.object({
  queryText: z.string().min(1).max(1000).optional(),
  language: LanguageCodeSchema.default('en'),
  profile: MobilityProfileSchema.optional(),
  placeId: z.string().min(1).optional(),
  includeAudio: z.boolean().default(true),
});

export const voiceRoutes =
  (storage: StorageBundle): FastifyPluginAsync =>
  async (app) => {
    const liveTokenLimiter = createRateLimiter({
      max: 30,
      windowMs: 5 * 60 * 1000,
      keyPrefix: 'voice_live_token',
    });
    const speakLimiter = createRateLimiter({
      max: 30,
      windowMs: 5 * 60 * 1000,
      keyPrefix: 'voice_speak',
    });
    const askFallbackLimiter = createRateLimiter({
      max: 30,
      windowMs: 5 * 60 * 1000,
      keyPrefix: 'voice_ask_fallback',
    });
    const visionAssistLimiter = createRateLimiter({
      max: 20,
      windowMs: 5 * 60 * 1000,
      keyPrefix: 'voice_vision_assist',
    });

    app.post('/api/live-token', { preHandler: liveTokenLimiter }, async (req, reply) => {
      const parsed = LiveTokenRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'Invalid live token request payload.',
          code: 'INVALID_LIVE_TOKEN_REQUEST',
          details: parsed.error.flatten(),
        });
      }

      try {
        const result = await mintLiveEphemeralToken(parsed.data);
        return result;
      } catch (err) {
        if (err instanceof ServiceError) {
          return reply.code(err.statusCode).send({
            error: err.message,
            code: err.code,
          });
        }
        throw err;
      }
    });

    app.post('/api/speak', { preHandler: speakLimiter }, async (req, reply) => {
      const parsed = SpeakRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'Invalid speech request payload.',
          code: 'INVALID_SPEAK_REQUEST',
          details: parsed.error.flatten(),
        });
      }

      try {
        const result = await synthesizeSpeech(parsed.data, storage);
        return reply
          .header('Content-Type', 'audio/wav')
          .header('Cache-Control', 'public, max-age=86400')
          .header('X-TTS-Cache', result.cached ? 'HIT' : 'MISS')
          .header('X-TTS-Cache-Key', result.cacheKey)
          .send(result.audioBuffer);
      } catch (err) {
        if (err instanceof ServiceError) {
          return reply.code(err.statusCode).send({
            error: err.message,
            code: err.code,
          });
        }
        throw err;
      }
    });

    app.post('/api/ask-fallback', { preHandler: askFallbackLimiter }, async (req, reply) => {
      try {
        if (req.isMultipart()) {
          let audioBuffer: Buffer | undefined;
          let audioMimeType: string | undefined;
          const fields: Record<string, string> = {};

          for await (const part of req.parts()) {
            if (part.type === 'file') {
              const buf = await part.toBuffer();
              if (part.fieldname === 'audio' && buf.length > 0) {
                audioBuffer = buf;
                audioMimeType = part.mimetype || 'audio/webm';
              }
            } else {
              fields[part.fieldname] = String(part.value ?? '').trim();
            }
          }

          const langParsed = LanguageCodeSchema.safeParse(fields.language || 'en');
          if (!langParsed.success) {
            return reply.code(400).send({
              error: 'Invalid language code.',
              code: 'INVALID_LANGUAGE',
            });
          }

          const profile: MobilityProfile = fields.profile
            ? decodeProfileQuery(fields.profile)
            : createProfileFromPreset('manual_wheelchair', langParsed.data);

          const result = await handleAskFallback(
            {
              queryText: fields.queryText || undefined,
              audioBuffer,
              audioMimeType,
              language: langParsed.data,
              profile,
              placeId: fields.placeId || undefined,
              includeAudio: fields.includeAudio !== 'false',
            },
            storage,
            { enableGeminiPhrasing: true },
          );
          return result;
        }

        const parsed = AskFallbackJsonSchema.safeParse(req.body);
        if (!parsed.success) {
          return reply.code(400).send({
            error: 'Invalid ask-fallback request payload.',
            code: 'INVALID_ASK_FALLBACK_REQUEST',
            details: parsed.error.flatten(),
          });
        }

        const profile =
          parsed.data.profile ?? createProfileFromPreset('manual_wheelchair', parsed.data.language);

        const result = await handleAskFallback(
          {
            queryText: parsed.data.queryText,
            language: parsed.data.language,
            profile,
            placeId: parsed.data.placeId,
            includeAudio: parsed.data.includeAudio,
          },
          storage,
          { enableGeminiPhrasing: true },
        );
        return result;
      } catch (err) {
        if (err instanceof ServiceError) {
          return reply.code(err.statusCode).send({
            error: err.message,
            code: err.code,
          });
        }
        throw err;
      }
    });

    app.post('/api/vision-assist', { preHandler: visionAssistLimiter }, async (req, reply) => {
      const parsed = VisionAssistRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'Invalid vision-assist request payload.',
          code: 'INVALID_VISION_ASSIST_REQUEST',
          details: parsed.error.flatten(),
        });
      }

      const rawBase64 = parsed.data.imageBase64.trim();
      const dataUrlMatch = /^data:[^;,]+;base64,(.*)$/s.exec(rawBase64);
      const base64Body = (dataUrlMatch ? dataUrlMatch[1]! : rawBase64).replace(/\s+/g, '');

      if (!base64Body || !/^[A-Za-z0-9+/]+=*$/.test(base64Body)) {
        return reply.code(400).send({
          error: 'Invalid base64 image payload.',
          code: 'INVALID_IMAGE_BASE64',
        });
      }

      const imageBuffer = Buffer.from(base64Body, 'base64');
      if (imageBuffer.length === 0) {
        return reply.code(400).send({
          error: 'Decoded image payload is empty.',
          code: 'INVALID_IMAGE_BASE64',
        });
      }

      if (imageBuffer.length > MAX_VISION_ASSIST_BYTES) {
        return reply.code(400).send({
          error: 'Image exceeds the 6 MB maximum size.',
          code: 'IMAGE_TOO_LARGE',
        });
      }

      try {
        const result = await analyzeArrivalSnapshot({
          imageBuffer,
          mimeType: parsed.data.mimeType,
          language: parsed.data.language,
          profile: parsed.data.profile,
          question: parsed.data.question,
        });
        return {
          answerText: result.answerText,
          detectedHazards: result.detectedHazards,
          modelId: result.modelId,
          visibleFeatures: result.visibleFeatures,
          observations: result.observations,
          limitations: result.limitations,
          provenance: result.provenance,
        };
      } catch (err) {
        if (err instanceof ServiceError) {
          return reply.code(err.statusCode).send({
            error: err.message,
            code: err.code,
          });
        }
        throw err;
      }
    });
  };
