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

  // Serve uploaded videos/extracted frames under /media/uploads/
  fs.mkdirSync(env.LOCAL_UPLOADS_DIR, { recursive: true });
  await app.register(fastifyStatic, {
    root: env.LOCAL_UPLOADS_DIR,
    prefix: '/media/uploads/',
    decorateReply: false,
  });

  const storage = createStorageBundle({ dataDir: options.dataDir });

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
