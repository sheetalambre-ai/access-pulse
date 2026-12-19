import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GeminiAnalysisOutputSchema, type PlaceSummaryResponse } from '@accesspulse/shared';
import type { FastifyInstance } from 'fastify';
import { buildServer } from '../src/server.js';
import { env } from '../src/config/env.js';

describe('AccessPulse API foundation', () => {
  let app: FastifyInstance;
  let tmpDir: string;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'accesspulse-api-test-'));
    app = await buildServer({ dataDir: tmpDir, logger: false });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('GET /api/health returns ok and model config without exposing keys', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('ok');
    expect(body.storageMode).toBe('local');
    expect(body.models.video).toBeTruthy();
    expect(typeof body.configured.geminiKey).toBe('boolean');
    expect(body.GEMINI_API_KEY).toBeUndefined();
  });

  it('GET /api/places/search returns seeded Pune places', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/places/search?q=ruby' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.places.length).toBe(1);
    expect(body.places[0].placeId).toBe('place_ruby_hall_pune');
  });

  it('GET /api/places/:placeId/summary changes verdicts per mobility profile', async () => {
    const wheelchairRes = await app.inject({
      method: 'GET',
      url: '/api/places/place_ruby_hall_pune/summary?profile=manual_wheelchair',
    });
    expect(wheelchairRes.statusCode).toBe(200);
    const wheelchair = wheelchairRes.json() as PlaceSummaryResponse;
    expect(wheelchair.googleMapsBaseline.wheelchairAccessibleEntrance).toBe(true);
    const mainWheelchair = wheelchair.entrances.find((e) => e.entrance.entranceId === 'ent_ruby_main');
    const eastWheelchair = wheelchair.entrances.find((e) => e.entrance.entranceId === 'ent_ruby_east');
    expect(mainWheelchair?.verdict.status).toBe('not_usable');
    expect(eastWheelchair?.verdict.status).toBe('usable_with_help');
    // Best entrance sorted first
    expect(wheelchair.entrances[0]?.entrance.entranceId).toBe('ent_ruby_east');

    const lowVisionRes = await app.inject({
      method: 'GET',
      url: '/api/places/place_ruby_hall_pune/summary?profile=low_vision',
    });
    const lowVision = lowVisionRes.json() as PlaceSummaryResponse;
    const mainLowVision = lowVision.entrances.find((e) => e.entrance.entranceId === 'ent_ruby_main');
    const eastLowVision = lowVision.entrances.find((e) => e.entrance.entranceId === 'ent_ruby_east');
    expect(mainLowVision?.verdict.status).toBe('usable_with_help');
    expect(eastLowVision?.topFindings.some((f) => f.type === 'no_tactile')).toBe(true);
  });

  it('GET /api/audits/:id/report returns Harmonised Guidelines 2021 fix-list', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/audits/aud_ruby_main/report' });
    expect(res.statusCode).toBe(200);
    const report = res.json();
    expect(report.fixList.length).toBeGreaterThan(0);
    expect(report.fixList[0].guideline.clause).toContain('HG 2021');
    expect(report.sugamyaBharatPayload.portalUrl).toBe('https://accessibleindia.gov.in/');
  });

  it('PUT and GET /api/profiles/:uid persist user thresholds locally', async () => {
    const putRes = await app.inject({
      method: 'PUT',
      url: '/api/profiles/user_test_1',
      payload: {
        preset: 'walker_crutches',
        thresholds: {
          maxStepCount: 1,
          maxStepHeightCm: 12,
          canUseSteepRampAlone: false,
          needsHandrails: true,
          needsTactilePaving: false,
          needsGoodLighting: true,
          minWidthCm: 85,
          maxWalkMeters: 100,
        },
        language: 'hi',
        speechRate: 0.95,
        handsFree: false,
      },
    });
    expect(putRes.statusCode).toBe(200);

    const getRes = await app.inject({ method: 'GET', url: '/api/profiles/user_test_1' });
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json().profile.language).toBe('hi');
    expect(getRes.json().profile.thresholds.maxStepCount).toBe(1);
  });

  it('validates all fixtures/findings/*.json against GeminiAnalysisOutputSchema', () => {
    const dir = path.join(env.FIXTURES_DIR, 'findings');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
    expect(files.length).toBeGreaterThanOrEqual(4);
    for (const file of files) {
      const content = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf-8'));
      const parsed = GeminiAnalysisOutputSchema.safeParse(content);
      expect(parsed.success, `Fixture ${file} failed schema check`).toBe(true);
    }
  });
});
