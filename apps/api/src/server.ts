import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance } from 'fastify';
import compress from '@fastify/compress';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { env } from './config/env.js';
import { createStorageBundle } from './storage/index.js';
import { authRoutes } from './routes/auth.js';
import { healthRoutes } from './routes/health.js';
import { placesRoutes } from './routes/places.js';
import { pulsesRoutes } from './routes/pulses.js';
import { remediationsRoutes } from './routes/remediations.js';
import { auditsRoutes } from './routes/audits.js';
import { voiceRoutes } from './routes/voice.js';
import { profilesRoutes } from './routes/profiles.js';
import { discoveryRoutes } from './routes/discovery.js';
import { assistanceRoutes } from './routes/assistance.js';
import { syntheticDemoRoutes } from './routes/synthetic-demo.js';

export interface BuildServerOptions {
  dataDir?: string;
  logger?: boolean;
  allowedOrigins?: string[];
}

export async function buildServer(options: BuildServerOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? env.NODE_ENV !== 'test',
  });

  const allowedOrigins = new Set(
    (options.allowedOrigins ?? env.ALLOWED_ORIGINS).map((o) => o.trim().replace(/\/$/, '')),
  );

  const getRequestHost = (headers: Record<string, string | string[] | undefined>): string | undefined => {
    const fwd = headers['x-forwarded-host'];
    const raw = (Array.isArray(fwd) ? fwd[0] : fwd) ?? (Array.isArray(headers.host) ? headers.host[0] : headers.host);
    if (!raw) return undefined;
    return raw.split(',')[0]?.trim().toLowerCase() || undefined;
  };

  const isOriginPermitted = (originHeader?: string, reqHost?: string): boolean => {
    if (!originHeader) return true; // Same-origin GET or server-to-server / CLI calls
    const normalized = originHeader.trim().replace(/\/$/, '');
    if (allowedOrigins.has(normalized)) return true;
    if (reqHost) {
      try {
        if (new URL(normalized).host.toLowerCase() === reqHost) {
          return true;
        }
      } catch {
        return false;
      }
    }
    return false;
  };

  await app.register(cors, {
    delegator: (req, cb) => {
      const reqHost = getRequestHost(req.headers);
      cb(null, {
        origin: isOriginPermitted(req.headers.origin, reqHost),
        credentials: true,
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization'],
      });
    },
  });

  // Block cross-origin API calls from disallowed websites even for simple POST requests
  app.addHook('onRequest', async (req, reply) => {
    const reqHost = getRequestHost(req.headers);
    if (req.url.startsWith('/api/') && !isOriginPermitted(req.headers.origin, reqHost)) {
      return reply.code(403).send({
        error: 'Origin is not permitted to call this API.',
        code: 'FORBIDDEN_ORIGIN',
      });
    }
  });

  // Enable gzip/brotli compression for all text/JSON/JS/CSS responses >= 1KB
  await app.register(compress, {
    global: true,
    threshold: 1024,
  });

  await app.register(multipart, {
    limits: {
      fileSize: 60 * 1024 * 1024, // 60 MB ceiling for 90s compressed video uploads
    },
  });

  // Serve seeded sample frames under /media/frames/
  const fixturesFramesDir = path.join(env.FIXTURES_DIR, 'frames');
  if (fs.existsSync(fixturesFramesDir)) {
    await app.register(fastifyStatic, {
      root: fixturesFramesDir,
      prefix: '/media/frames/',
      decorateReply: false,
      setHeaders: (res) => {
        res.header('Cache-Control', 'public, max-age=86400');
      },
    });
  }

  // Serve seeded sample walkthrough videos under /media/videos/ with Range support
  const fixturesVideosDir = path.join(env.FIXTURES_DIR, 'videos');
  if (fs.existsSync(fixturesVideosDir)) {
    await app.register(fastifyStatic, {
      root: fixturesVideosDir,
      prefix: '/media/videos/',
      acceptRanges: true,
      decorateReply: false,
    });
  }

  // Serve strictly isolated synthetic demo walkthrough videos & thumbnails under /media/synthetic/
  const serverDir = path.dirname(fileURLToPath(import.meta.url));
  const syntheticCandidates = [
    process.env.SYNTHETIC_DATASET_DIR ? path.resolve(process.env.SYNTHETIC_DATASET_DIR) : '',
    path.resolve(serverDir, '..', '..', '..', 'synthetic-dataset'),
    path.resolve(serverDir, '..', '..', '..', '..', 'synthetic-dataset'),
    path.resolve(process.cwd(), 'synthetic-dataset'),
    path.resolve(process.cwd(), '..', '..', 'synthetic-dataset'),
  ].filter(Boolean);
  const resolvedSyntheticDir =
    syntheticCandidates.find((dir) => fs.existsSync(dir)) ?? syntheticCandidates[0]!;
  if (fs.existsSync(resolvedSyntheticDir)) {
    await app.register(fastifyStatic, {
      root: resolvedSyntheticDir,
      prefix: '/media/synthetic/',
      acceptRanges: true,
      decorateReply: false,
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.json')) {
          res.header('Cache-Control', 'no-cache');
        } else {
          res.header('Cache-Control', 'public, max-age=86400');
        }
      },
    });
  }

  // Serve uploaded videos/extracted frames under /media/uploads/
  fs.mkdirSync(env.LOCAL_UPLOADS_DIR, { recursive: true });
  await app.register(fastifyStatic, {
    root: env.LOCAL_UPLOADS_DIR,
    prefix: '/media/uploads/',
    decorateReply: false,
  });

  const storage = createStorageBundle({ dataDir: options.dataDir });

  // Authenticated proxy for private GCS objects (uploaded evidence frames, videos, remediations, TTS cache)
  const ALLOWED_GCS_PREFIXES = ['frames/', 'videos/', 'remediations/', 'tts-cache/'];
  const GCS_CONTENT_TYPES: Record<string, string> = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.mkv': 'video/x-matroska',
    '.wav': 'audio/wav',
  };

  app.get<{ Params: { '*': string } }>('/media/gcs/*', async (req, reply) => {
    const raw = (req.params['*'] ?? '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (
      !raw ||
      raw.includes('..') ||
      raw.includes('\0') ||
      !ALLOWED_GCS_PREFIXES.some((prefix) => raw.startsWith(prefix))
    ) {
      return reply.code(400).send({ error: 'Invalid media path', code: 'INVALID_MEDIA_PATH' });
    }
    const ext = path.extname(raw).toLowerCase();
    const contentType = GCS_CONTENT_TYPES[ext];
    if (!contentType) {
      return reply.code(400).send({ error: 'Unsupported media type', code: 'UNSUPPORTED_MEDIA_TYPE' });
    }

    if (!storage.media.readBuffer) {
      return reply.code(404).send({ error: 'Media proxy not supported', code: 'MEDIA_UNAVAILABLE' });
    }
    const buffer = await storage.media.readBuffer(raw);
    if (!buffer) {
      return reply.code(404).send({ error: 'Media object not found', code: 'MEDIA_NOT_FOUND' });
    }

    const total = buffer.length;
    reply.header('Content-Type', contentType);
    reply.header('Cache-Control', 'public, max-age=86400');
    reply.header('Accept-Ranges', 'bytes');

    const rangeHeader = req.headers.range;
    if (typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
      if (match) {
        const start = match[1] ? Number(match[1]) : 0;
        const end = match[2] ? Math.min(total - 1, Number(match[2])) : total - 1;
        if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && start <= end && start < total) {
          const chunk = buffer.subarray(start, end + 1);
          return reply
            .code(206)
            .header('Content-Range', `bytes ${start}-${end}/${total}`)
            .header('Content-Length', chunk.length)
            .send(chunk);
        }
        return reply
          .code(416)
          .header('Content-Range', `bytes */${total}`)
          .send();
      }
    }

    return reply.header('Content-Length', total).send(buffer);
  });

  // Sweep any audits interrupted mid-analysis by a previous process shutdown/restart
  // Run non-blocking so Cloud Run binds port 8080 immediately on cold starts.
  if (storage.repo.failStaleAnalyzingAudits) {
    void storage.repo
      .failStaleAnalyzingAudits(
        'Video analysis was interrupted by a server restart. Please upload again.',
      )
      .catch((err: unknown) => {
        app.log.warn({ err }, 'Failed to sweep interrupted analyzing audits on startup');
      });
  }

  const routeOpts = options.dataDir ? { dataDir: options.dataDir } : undefined;
  await app.register(authRoutes(storage, routeOpts));
  await app.register(healthRoutes(storage));
  await app.register(placesRoutes(storage, routeOpts));
  await app.register(pulsesRoutes(storage, routeOpts));
  await app.register(remediationsRoutes(storage, routeOpts));
  await app.register(auditsRoutes(storage, routeOpts));
  await app.register(voiceRoutes(storage));
  await app.register(profilesRoutes(storage, routeOpts));
  await app.register(discoveryRoutes(storage));
  await app.register(assistanceRoutes(storage, routeOpts));
  await app.register(syntheticDemoRoutes({ datasetDir: resolvedSyntheticDir }));

  // In production single-container Cloud Run build, serve compiled PWA from apps/web/dist
  if (fs.existsSync(env.WEB_DIST_DIR)) {
    await app.register(fastifyStatic, {
      root: env.WEB_DIST_DIR,
      prefix: '/',
      setHeaders: (res, filePath) => {
        const normalized = filePath.replace(/\\/g, '/');
        const base = path.basename(normalized);
        if (normalized.includes('/assets/')) {
          res.header('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (base === 'index.html' || base === 'sw.js') {
          res.header('Cache-Control', 'no-cache');
        } else {
          res.header('Cache-Control', 'public, max-age=3600');
        }
      },
    });

    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.url.startsWith('/media/')) {
        return reply.code(404).send({ error: 'Not found', code: 'NOT_FOUND' });
      }
      reply.header('Cache-Control', 'no-cache');
      return reply.sendFile('index.html');
    });
  }

  return app;
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  const start = async () => {
    const app = await buildServer();
    await app.listen({ port: env.PORT, host: '0.0.0.0' });
    app.log.info(`AccessPulse API listening on http://localhost:${env.PORT}`);
  };
  start().catch((err) => {
    console.error('Failed to start AccessPulse API:', err);
    process.exit(1);
  });
}
