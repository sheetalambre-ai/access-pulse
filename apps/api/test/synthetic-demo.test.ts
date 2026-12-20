import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildServer } from '../src/server.js';
import { clearSyntheticDemoCache, listSyntheticDemos } from '../src/services/synthetic-demo-service.js';
import type { FastifyInstance } from 'fastify';

describe('Synthetic Demo Library & Strict Real-World Evidence Isolation', () => {
  let app: FastifyInstance;
  let tmpDir: string;
  let authToken: string;

  beforeAll(async () => {
    clearSyntheticDemoCache();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-synth-test-'));
    app = await buildServer({ dataDir: tmpDir, logger: false });
    await app.ready();

    // Register a real test user to verify even authenticated users CANNOT publish synthetic records
    const reg = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        email: 'synth.tester@example.com',
        password: 'StrongPassword123!',
        displayName: 'Synth Tester',
      },
    });
    expect(reg.statusCode).toBe(201);
    authToken = (reg.json() as { token: string }).token;
  });

  afterAll(async () => {
    await app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('exposes all 12 fictional synthetic scenarios with valid .meta.json, .mp4 files, and immutable synthetic_demo provenance', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/synthetic-demos' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      provenance: string;
      isSyntheticSimulation: boolean;
      total: number;
      demos: Array<{
        scenarioId: string;
        provenance: string;
        isSyntheticSimulation: boolean;
        buildingType: string;
        videoFilename: string;
        durationSeconds: number;
        timestamps: unknown[];
        expectedObservations: Array<{ provenance: string }>;
        unobservableProperties: string[];
      }>;
    };

    expect(body.provenance).toBe('synthetic_demo');
    expect(body.isSyntheticSimulation).toBe(true);
    expect(body.total).toBe(12);
    expect(body.demos).toHaveLength(12);

    const datasetDir = path.resolve(process.cwd(), '..', '..', 'synthetic-dataset');
    for (const demo of body.demos) {
      expect(demo.provenance).toBe('synthetic_demo');
      expect(demo.isSyntheticSimulation).toBe(true);
      expect(demo.durationSeconds).toBe(60);
      expect(demo.timestamps.length).toBeGreaterThanOrEqual(3);
      expect(demo.unobservableProperties.length).toBeGreaterThanOrEqual(2);
      for (const obs of demo.expectedObservations) {
        expect(obs.provenance).toBe('synthetic_demo');
      }

      const metaPath = path.join(datasetDir, `${demo.scenarioId}.meta.json`);
      const videoPath = path.join(datasetDir, demo.videoFilename);
      expect(fs.existsSync(metaPath), `Missing ${metaPath}`).toBe(true);
      expect(fs.existsSync(videoPath), `Missing ${videoPath}`).toBe(true);
      expect(fs.statSync(videoPath).size).toBeGreaterThan(50_000);
    }

    // Verify no real Pune landmark names leaked into fictional titles
    const titles = listSyntheticDemos().map((d) => d.fictionalPlaceTitle.toLowerCase());
    for (const t of titles) {
      expect(t).not.toMatch(/ruby hall|sassoon|shivajinagar|pmc|pune junction|deccan|phoenix/);
    }
  });

  it('matches unaudited destination categories and scenarios to the right simulated walkthrough', async () => {
    const cases: Array<{ category: string; q: string; expectedIds: string[] }> = [
      { category: 'hospital', q: 'wheelchair ramp', expectedIds: ['syn_02_hospital_ramp_handrails', 'syn_01_hospital_steps'] },
      { category: 'metro_station', q: 'lift stairs', expectedIds: ['syn_06_metro_stairs_separate_lift'] },
      { category: 'railway_station', q: 'uneven ramp', expectedIds: ['syn_05_railway_uneven_ramp'] },
      { category: 'mall', q: 'narrow doorway', expectedIds: ['syn_03_mall_narrow_door'] },
      { category: 'temple', q: 'steps side ramp', expectedIds: ['syn_09_temple_steps_side_ramp'] },
      { category: 'college', q: 'steep ramp', expectedIds: ['syn_07_college_steep_ramp'] },
      { category: 'garden', q: 'uneven paving', expectedIds: ['syn_08_garden_uneven_narrow'] },
    ];

    for (const c of cases) {
      const res = await app.inject({
        method: 'GET',
        url: `/api/synthetic-demos/match?category=${encodeURIComponent(c.category)}&q=${encodeURIComponent(c.q)}&limit=2`,
      });
      expect(res.statusCode).toBe(200);
      const body = res.json() as {
        provenance: string;
        matches: Array<{ scenarioId: string }>;
      };
      expect(body.provenance).toBe('synthetic_demo');
      expect(c.expectedIds).toContain(body.matches[0]?.scenarioId);
    }
  });

  it('simulates human review and deterministic rule evaluation purely in memory without touching real audits', async () => {
    const before = await app.inject({
      method: 'GET',
      url: '/api/synthetic-demos/syn_01_hospital_steps',
    });
    expect(before.statusCode).toBe(200);
    const beforeJson = before.json() as {
      provenance: string;
      canPublishToRealAudits: boolean;
      verdict: { status: string };
    };
    expect(beforeJson.provenance).toBe('synthetic_demo');
    expect(beforeJson.canPublishToRealAudits).toBe(false);
    expect(beforeJson.verdict.status).toBe('not_usable');

    // Rejecting the synthetic steps finding in memory changes the simulated verdict ONLY
    const sim = await app.inject({
      method: 'POST',
      url: '/api/synthetic-demos/syn_01_hospital_steps/simulate-review',
      payload: {
        overrides: [
          { findingId: 'syn_fnd_01_1', verdict: 'rejected' },
          { findingId: 'syn_fnd_01_2', verdict: 'rejected' },
        ],
      },
    });
    expect(sim.statusCode).toBe(200);
    const simJson = sim.json() as {
      provenance: string;
      canPublishToRealAudits: boolean;
      verdict: { status: string; oneLineReason: string };
    };
    expect(simJson.provenance).toBe('synthetic_demo');
    expect(simJson.canPublishToRealAudits).toBe(false);
    expect(simJson.verdict.oneLineReason).toContain('[Synthetic Demo');

    // Confirm nothing was persisted into real audits
    const realAuditLookup = await app.inject({
      method: 'GET',
      url: '/api/audits/syn_01_hospital_steps',
    });
    expect(realAuditLookup.statusCode).toBe(404);
  });

  it('rejects synthetic videos, synthetic IDs, and synthetic review/publish attempts with 403 SYNTHETIC_AUDIT_FORBIDDEN', async () => {
    // 1. Block publishing synthetic audit ID
    const pub = await app.inject({
      method: 'POST',
      url: '/api/audits/syn_01_hospital_steps/publish',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    expect(pub.statusCode).toBe(403);
    expect(pub.json().code).toBe('SYNTHETIC_AUDIT_FORBIDDEN');

    // 2. Block reviewing synthetic finding ID
    const rev = await app.inject({
      method: 'POST',
      url: '/api/findings/syn_fnd_01_1/review',
      headers: { Authorization: `Bearer ${authToken}` },
      payload: { verdict: 'confirmed' },
    });
    expect(rev.statusCode).toBe(403);
    expect(rev.json().code).toBe('SYNTHETIC_AUDIT_FORBIDDEN');

    // 3. Block uploading a synthetic_demo multipart form or *_synthetic.mp4 file
    const boundary = '----AccessPulseTestBoundary';
    const parts = [
      `--${boundary}\r\nContent-Disposition: form-data; name="placeId"\r\n\r\nsyn_01_hospital_steps\r\n`,
      `--${boundary}\r\nContent-Disposition: form-data; name="entranceLabel"\r\n\r\nSimulated Gate\r\n`,
      `--${boundary}\r\nContent-Disposition: form-data; name="provenance"\r\n\r\nsynthetic_demo\r\n`,
      `--${boundary}\r\nContent-Disposition: form-data; name="video"; filename="syn_01_hospital_steps_synthetic.mp4"\r\nContent-Type: video/mp4\r\n\r\nfake\r\n`,
      `--${boundary}--\r\n`,
    ].join('');

    const up = await app.inject({
      method: 'POST',
      url: '/api/audits',
      headers: {
        Authorization: `Bearer ${authToken}`,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: parts,
    });
    expect(up.statusCode).toBe(403);
    expect(up.json().code).toBe('SYNTHETIC_AUDIT_FORBIDDEN');
  });

  it('never returns a positive verdict from Google Places alone on an unaudited real destination', async () => {
    const storePath = path.join(tmpDir, 'store.json');
    const store = JSON.parse(fs.readFileSync(storePath, 'utf8')) as {
      places: Record<string, unknown>;
    };
    store.places.place_google_only_test = {
      placeId: 'place_google_only_test',
      name: 'Unverified External Hospital',
      formattedAddress: 'MG Road, Test City',
      location: { lat: 18.52, lng: 73.88 },
      category: 'Hospital',
      googleAccessibilityOptions: {
        wheelchairAccessibleEntrance: true,
        wheelchairAccessibleParking: true,
      },
      updatedAt: '2026-12-20T00:00:00.000Z',
    };
    fs.writeFileSync(storePath, JSON.stringify(store, null, 2), 'utf8');

    const freshApp = await buildServer({ dataDir: tmpDir, logger: false });
    await freshApp.ready();
    try {
      const res = await freshApp.inject({
        method: 'GET',
        url: '/api/places/place_google_only_test/summary',
      });
      expect(res.statusCode).toBe(200);
      const body = res.json() as {
        overallVerdict: { status: string; oneLineReason: string };
        latestInfo: { headline: string; hasVerifiedAudit: boolean; items: Array<{ verificationStatus: string }> };
      };
      expect(body.overallVerdict.status).toBe('unknown');
      expect(body.overallVerdict.oneLineReason).toContain('No verified entrance audit available');
      expect(body.latestInfo.hasVerifiedAudit).toBe(false);
      expect(body.latestInfo.headline).toBe('No verified entrance audit available');
      for (const item of body.latestInfo.items) {
        expect(item.verificationStatus).not.toBe('verified');
      }
    } finally {
      await freshApp.close();
    }
  });

  it('never leaks synthetic demo scenarios into real place search results', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/places/search?q=Simulated' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { places: Array<{ placeId: string; name: string }> };
    expect(body.places.filter((p) => p.placeId.startsWith('syn_'))).toHaveLength(0);
    expect(body.places.filter((p) => /fictional|simulated/i.test(p.name))).toHaveLength(0);
  });
});
