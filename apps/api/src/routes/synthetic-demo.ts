import type { FastifyPluginAsync } from 'fastify';
import {
  SimulateSyntheticReviewRequestSchema,
  SyntheticBuildingTypeSchema,
  decodeProfileQuery,
  type SyntheticBuildingType,
} from '@accesspulse/shared';
import {
  evaluateSyntheticDemo,
  listSyntheticDemos,
  matchSyntheticDemos,
} from '../services/synthetic-demo-service.js';

export const syntheticDemoRoutes =
  (options?: { datasetDir?: string }): FastifyPluginAsync =>
  async (app) => {
    app.get<{ Querystring: { buildingType?: string; q?: string } }>(
      '/api/synthetic-demos',
      async (req) => {
        const parsedType = req.query.buildingType
          ? SyntheticBuildingTypeSchema.safeParse(req.query.buildingType)
          : null;
        const buildingType: SyntheticBuildingType | undefined = parsedType?.success
          ? parsedType.data
          : undefined;
        const demos = listSyntheticDemos(
          {
            ...(buildingType ? { buildingType } : {}),
            ...(req.query.q ? { q: req.query.q } : {}),
          },
          options?.datasetDir,
        );
        return {
          provenance: 'synthetic_demo' as const,
          isSyntheticSimulation: true,
          notice:
            'Fictional AI-generated entrance walkthroughs for software testing and evaluation only. These records are strictly isolated and never affect real destination verdicts.',
          demos,
          total: demos.length,
        };
      },
    );

    app.get<{ Querystring: { category?: string; q?: string; limit?: string } }>(
      '/api/synthetic-demos/match',
      async (req) => {
        const parsedLimit = req.query.limit ? Number(req.query.limit) : 3;
        const limit = Number.isFinite(parsedLimit) ? parsedLimit : 3;
        const matches = matchSyntheticDemos(
          {
            ...(req.query.category ? { category: req.query.category } : {}),
            ...(req.query.q ? { query: req.query.q } : {}),
            limit,
          },
          options?.datasetDir,
        );
        return {
          provenance: 'synthetic_demo' as const,
          isSyntheticSimulation: true,
          matches,
        };
      },
    );

    app.get<{ Params: { scenarioId: string }; Querystring: { profile?: string } }>(
      '/api/synthetic-demos/:scenarioId',
      async (req, reply) => {
        const profile = decodeProfileQuery(req.query.profile);
        const evaluation = evaluateSyntheticDemo(
          req.params.scenarioId,
          profile,
          [],
          options?.datasetDir,
        );
        if (!evaluation) {
          return reply.code(404).send({
            error: 'Synthetic demo scenario not found',
            code: 'SYNTHETIC_DEMO_NOT_FOUND',
          });
        }
        return evaluation;
      },
    );

    app.post<{ Params: { scenarioId: string } }>(
      '/api/synthetic-demos/:scenarioId/simulate-review',
      async (req, reply) => {
        const parsed = SimulateSyntheticReviewRequestSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          return reply.code(400).send({
            error: 'Invalid simulation review payload.',
            code: 'INVALID_SIMULATION_REVIEW',
            details: parsed.error.flatten(),
          });
        }

        const profile = parsed.data.profile ?? decodeProfileQuery(undefined);
        const evaluation = evaluateSyntheticDemo(
          req.params.scenarioId,
          profile,
          parsed.data.overrides,
          options?.datasetDir,
        );
        if (!evaluation) {
          return reply.code(404).send({
            error: 'Synthetic demo scenario not found',
            code: 'SYNTHETIC_DEMO_NOT_FOUND',
          });
        }
        return evaluation;
      },
    );
  };
