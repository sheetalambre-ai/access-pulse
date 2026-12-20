import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  authenticateRequest,
  loginContributor,
  registerContributor,
} from '../services/auth-service.js';
import { ServiceError } from '../services/errors.js';
import { createRateLimiter } from '../services/rate-limit.js';
import type { StorageBundle } from '../storage/index.js';

const RegisterBodySchema = z.object({
  email: z.string().email('Enter a valid email address').max(160),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  displayName: z.string().trim().min(2, 'Display name must be at least 2 characters').max(80),
});

const LoginBodySchema = z.object({
  email: z.string().email('Enter a valid email address').max(160),
  password: z.string().min(1, 'Password is required').max(128),
});

export const authRoutes =
  (storage: StorageBundle, options?: { dataDir?: string }): FastifyPluginAsync =>
  async (app) => {
    const registerLimiter = createRateLimiter({
      max: 20,
      windowMs: 5 * 60 * 1000,
      keyPrefix: 'auth_register',
    });
    const loginLimiter = createRateLimiter({
      max: 20,
      windowMs: 5 * 60 * 1000,
      keyPrefix: 'auth_login',
    });

    app.post('/api/auth/register', { preHandler: registerLimiter }, async (req, reply) => {
      const parsed = RegisterBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'Invalid registration details.',
          code: 'INVALID_AUTH_INPUT',
          details: parsed.error.flatten(),
        });
      }

      try {
        const result = await registerContributor(parsed.data, storage, options);
        return reply.code(201).send(result);
      } catch (err) {
        if (err instanceof ServiceError) {
          return reply.code(err.statusCode).send({ error: err.message, code: err.code });
        }
        throw err;
      }
    });

    app.post('/api/auth/login', { preHandler: loginLimiter }, async (req, reply) => {
      const parsed = LoginBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'Invalid sign-in details.',
          code: 'INVALID_AUTH_INPUT',
          details: parsed.error.flatten(),
        });
      }

      try {
        const result = await loginContributor(parsed.data, storage, options);
        return result;
      } catch (err) {
        if (err instanceof ServiceError) {
          return reply.code(err.statusCode).send({ error: err.message, code: err.code });
        }
        throw err;
      }
    });

    app.get('/api/auth/me', async (req, reply) => {
      const user = await authenticateRequest(req, storage, options);
      if (!user) {
        return reply.code(401).send({
          error: 'Not signed in.',
          code: 'AUTH_REQUIRED',
        });
      }
      return { user };
    });
  };
