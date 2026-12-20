import type { FastifyPluginAsync } from 'fastify';
import {
  ASSISTANCE_REQUEST_STATUSES,
  CreateAssistanceRequestSchema,
  UpdateAssistanceRequestSchema,
  type AssistanceRequestStatus,
} from '@accesspulse/shared';
import type { StorageBundle } from '../storage/index.js';
import { authenticateRequest, requireAuth } from '../services/auth-service.js';
import {
  createAssistanceRequestRecord,
  transitionAssistanceRequest,
} from '../services/assistance-service.js';
import { ServiceError } from '../services/errors.js';

export const assistanceRoutes =
  (storage: StorageBundle, options?: { dataDir?: string }): FastifyPluginAsync =>
  async (app) => {
    app.post('/api/assistance-requests', async (req, reply) => {
      const parsed = CreateAssistanceRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'Invalid assistance request. Explicit consent and at least one missing attribute are required.',
          code: 'INVALID_ASSISTANCE_REQUEST',
          details: parsed.error.flatten(),
        });
      }

      const authUser = await authenticateRequest(req, storage, options);
      const created = await createAssistanceRequestRecord(storage, parsed.data, authUser);
      return reply.code(201).send({ request: created });
    });

    app.get<{
      Querystring: {
        placeId?: string;
        status?: string;
        community?: string;
        mine?: string;
      };
    }>('/api/assistance-requests', async (req, reply) => {
      const authUser = await authenticateRequest(req, storage, options);
      const validStatuses = new Set<string>(ASSISTANCE_REQUEST_STATUSES);
      const statusFilter =
        req.query.status && validStatuses.has(req.query.status)
          ? (req.query.status as AssistanceRequestStatus)
          : undefined;

      if (req.query.mine === 'true' && !authUser) {
        return reply.code(401).send({
          error: 'Sign in required to view your personal requests.',
          code: 'AUTH_REQUIRED',
        });
      }

      const items = await storage.repo.listAssistanceRequests({
        ...(req.query.placeId ? { placeId: req.query.placeId } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(req.query.mine === 'true' && authUser ? { requesterUid: authUser.uid } : {}),
        ...(req.query.community === 'true' ? { shareWithCommunity: true } : {}),
      });

      reply.header('Cache-Control', 'no-store');
      return { requests: items };
    });

    app.get<{ Params: { requestId: string } }>(
      '/api/assistance-requests/:requestId',
      async (req, reply) => {
        const item = await storage.repo.getAssistanceRequest(req.params.requestId);
        if (!item) {
          return reply.code(404).send({
            error: 'Assistance request not found.',
            code: 'ASSISTANCE_REQUEST_NOT_FOUND',
          });
        }
        return { request: item };
      },
    );

    app.patch<{ Params: { requestId: string } }>(
      '/api/assistance-requests/:requestId',
      async (req, reply) => {
        const authUser = await requireAuth(req, reply, storage, options);
        if (!authUser) return;

        const parsed = UpdateAssistanceRequestSchema.safeParse(req.body);
        if (!parsed.success) {
          return reply.code(400).send({
            error: 'Invalid assistance request update.',
            code: 'INVALID_ASSISTANCE_UPDATE',
            details: parsed.error.flatten(),
          });
        }

        try {
          const updated = await transitionAssistanceRequest(
            storage,
            req.params.requestId,
            parsed.data,
            authUser,
          );
          return { request: updated };
        } catch (err) {
          if (err instanceof ServiceError) {
            return reply.code(err.statusCode).send({ error: err.message, code: err.code });
          }
          throw err;
        }
      },
    );
  };
