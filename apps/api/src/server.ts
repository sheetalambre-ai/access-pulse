import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { env } from './config/env.js';
import { createStorageBundle } from './storage/index.js';
import { healthRoutes } from './routes/health.js';
import { placesRoutes } from './routes/places.js';
import { auditsRoutes } from './routes/audits.js';
import { voiceRoutes } from './routes/voice.js';
import { profilesRoutes } from './routes/profiles.js';

export interface BuildServerOptions {
  dataDir?: string;
  logger?: boolean;
}

export async function buildServer(options: BuildServerOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? env.NODE_ENV !== 'test',
  });

  await app.register(cors, {
    origin: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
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

  await app.register(healthRoutes(storage));
  await app.register(placesRoutes(storage));
  await app.register(auditsRoutes(storage));
  await app.register(voiceRoutes(storage));
  await app.register(profilesRoutes(storage));

  // In production single-container Cloud Run build, serve compiled PWA from apps/web/dist
  if (fs.existsSync(env.WEB_DIST_DIR)) {
    await app.register(fastifyStatic, {
      root: env.WEB_DIST_DIR,
      prefix: '/',
    });

    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.url.startsWith('/media/')) {
        return reply.code(404).send({ error: 'Not found', code: 'NOT_FOUND' });
      }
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
