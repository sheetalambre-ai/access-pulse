import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  GeminiAnalysisOutputSchema,
  createProfileFromPreset,
  type Audit,
  type Finding,
  type PlaceSummaryResponse,
} from '@accesspulse/shared';
import type { FastifyInstance } from 'fastify';
import type { StorageBundle } from '../src/storage/index.js';

const mockRunVideoAnalysisPipeline = vi.fn(
  async (_input: { auditId: string }, _storage: StorageBundle) => {},
);
const mockValidateUploadedVideo = vi.fn(
  async (_buf: Buffer, _mime: string) => ({
    valid: true,
    durationSeconds: 30,
  }),
);
const mockRedactFramePrivacy = vi.fn(async (buf: Buffer, _mime?: string) => ({
  buffer: buf,
  blurredRegions: 0,
  applied: false,
}));
const mockAnalyzeArrivalSnapshot = vi.fn(
  async (_input: {
    imageBuffer: Buffer;
    mimeType: string;
    language: string;
    profile: unknown;
    question?: string;
  }) => ({
    answerText: 'Level tiled approach with one low kerb ahead.',
    detectedHazards: ['kerb'],
    modelId: 'mock',
  }),
);

vi.mock('../src/analysis/index.js', () => ({
  runVideoAnalysisPipeline: (input: { auditId: string }, storage: StorageBundle) =>
    mockRunVideoAnalysisPipeline(input, storage),
  validateUploadedVideo: (buf: Buffer, mime: string) => mockValidateUploadedVideo(buf, mime),
  redactFramePrivacy: (buf: Buffer, mime?: string) => mockRedactFramePrivacy(buf, mime),
  analyzeArrivalSnapshot: (input: {
    imageBuffer: Buffer;
    mimeType: string;
    language: string;
    profile: unknown;
    question?: string;
  }) => mockAnalyzeArrivalSnapshot(input),
}));

import { buildServer } from '../src/server.js';
import { env } from '../src/config/env.js';
import { LocalJsonRepository } from '../src/storage/local-repository.js';
import { computeTtsCacheKey } from '../src/services/tts-service.js';

function buildMultipartPayload(
  fields: Record<string, string>,
  files: Array<{ fieldname: string; filename: string; contentType: string; content: Buffer }>,
): { boundary: string; payload: Buffer; contentType: string } {
  const boundary = '----AccessPulseTestBoundary7MA4YWxkTrZu0gW';
  const chunks: Buffer[] = [];

  for (const [name, value] of Object.entries(fields)) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      ),
    );
  }

  for (const file of files) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${file.fieldname}"; filename="${file.filename}"\r\nContent-Type: ${file.contentType}\r\n\r\n`,
      ),
    );
    chunks.push(file.content);
    chunks.push(Buffer.from('\r\n'));
  }

  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return {
    boundary,
    payload: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

describe('AccessPulse API security, safety, & routes', () => {
  let app: FastifyInstance;
  let tmpDir: string;
  let savedGeminiKey: string;
  let savedDisableLivePlaces: string | undefined;
  let contributorAToken = '';
  let contributorAUid = '';
  let contributorBToken = '';

  beforeAll(async () => {
    savedGeminiKey = env.GEMINI_API_KEY;
    savedDisableLivePlaces = process.env.DISABLE_LIVE_PLACES;
    process.env.DISABLE_LIVE_PLACES = 'true';
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'accesspulse-api-test-'));

    // Pre-seed a stuck "analyzing" audit to verify server startup recovery
    const preRepo = new LocalJsonRepository(tmpDir);
    await preRepo.upsertAudit({
      auditId: 'aud_stuck_restart',
      placeId: 'place_ruby_hall_pune',
      entranceId: 'ent_ruby_main',
      contributorUid: 'seed_volunteer_1',
      recordedAt: '2026-12-18T10:00:00Z',
      modelId: 'test-model',
      status: 'analyzing',
      progressStage: 'analyzing',
      routeSummary: '',
      segments: [],
      positives: [],
      unclear: [],
      createdAt: '2026-12-18T10:00:00Z',
    });

    app = await buildServer({
      dataDir: tmpDir,
      logger: false,
      allowedOrigins: ['http://localhost:5173', 'http://127.0.0.1:8080'],
    });
    await app.ready();

    // Register two test contributors
    const regA = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        email: 'asha@example.com',
        password: 'StrongPassword123!',
        displayName: 'Asha Kulkarni',
      },
    });
    expect(regA.statusCode).toBe(201);
    contributorAToken = regA.json().token;
    contributorAUid = regA.json().user.uid;

    const regB = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        email: 'rohan@example.com',
        password: 'StrongPassword456!',
        displayName: 'Rohan Patil',
      },
    });
    expect(regB.statusCode).toBe(201);
    contributorBToken = regB.json().token;
  });

  afterAll(async () => {
    (env as { GEMINI_API_KEY: string }).GEMINI_API_KEY = savedGeminiKey;
    if (savedDisableLivePlaces === undefined) {
      delete process.env.DISABLE_LIVE_PLACES;
    } else {
      process.env.DISABLE_LIVE_PLACES = savedDisableLivePlaces;
    }
    await app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('sweeps stuck "analyzing" audits to "failed" on server startup', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/audits/aud_stuck_restart' });
    expect(res.statusCode).toBe(200);
    expect(res.json().audit.status).toBe('failed');
    expect(res.json().audit.errorMessage).toMatch(/interrupted/i);
  });

  it('restricts CORS and blocks API requests from disallowed Origin headers', async () => {
    const blocked = await app.inject({
      method: 'GET',
      url: '/api/places/search',
      headers: { origin: 'https://malicious.example.org' },
    });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().code).toBe('FORBIDDEN_ORIGIN');

    const allowed = await app.inject({
      method: 'GET',
      url: '/api/places/search',
      headers: { origin: 'http://localhost:5173' },
    });
    expect(allowed.statusCode).toBe(200);
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');

    const sameHostCloudRun = await app.inject({
      method: 'GET',
      url: '/api/places/search',
      headers: {
        origin: 'https://accesspulse-demo.a.run.app',
        'x-forwarded-host': 'accesspulse-demo.a.run.app',
      },
    });
    expect(sameHostCloudRun.statusCode).toBe(200);
    expect(sameHostCloudRun.headers['access-control-allow-origin']).toBe(
      'https://accesspulse-demo.a.run.app',
    );
  });

  it('authenticates contributors via register/login/me and rejects wrong credentials', async () => {
    const badLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'asha@example.com', password: 'wrong-password' },
    });
    expect(badLogin.statusCode).toBe(401);

    const okLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'asha@example.com', password: 'StrongPassword123!' },
    });
    expect(okLogin.statusCode).toBe(200);
    expect(okLogin.json().user.uid).toBe(contributorAUid);

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${contributorAToken}` },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().user.email).toBe('asha@example.com');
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

  it('GET /api/places/search returns seeded Pune places prioritized first', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/places/search?q=ruby' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.places.length).toBeGreaterThanOrEqual(1);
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
    const mainWheelchair = wheelchair.entrances.find(
      (e) => e.entrance.entranceId === 'ent_ruby_main',
    );
    const eastWheelchair = wheelchair.entrances.find(
      (e) => e.entrance.entranceId === 'ent_ruby_east',
    );
    expect(mainWheelchair?.verdict.status).toBe('not_usable');
    expect(eastWheelchair?.verdict.status).toBe('usable_with_help');
    expect(wheelchair.entrances[0]?.entrance.entranceId).toBe('ent_ruby_east');

    const lowVisionRes = await app.inject({
      method: 'GET',
      url: '/api/places/place_ruby_hall_pune/summary?profile=low_vision',
    });
    const lowVision = lowVisionRes.json() as PlaceSummaryResponse;
    const mainLowVision = lowVision.entrances.find(
      (e) => e.entrance.entranceId === 'ent_ruby_main',
    );
    const eastLowVision = lowVision.entrances.find(
      (e) => e.entrance.entranceId === 'ent_ruby_east',
    );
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

  it('PUT and GET /api/profiles/:uid enforce authentication and ownership', async () => {
    const unauth = await app.inject({ method: 'GET', url: `/api/profiles/${contributorAUid}` });
    expect(unauth.statusCode).toBe(401);

    const wrongOwner = await app.inject({
      method: 'GET',
      url: `/api/profiles/${contributorAUid}`,
      headers: { authorization: `Bearer ${contributorBToken}` },
    });
    expect(wrongOwner.statusCode).toBe(403);

    const putRes = await app.inject({
      method: 'PUT',
      url: `/api/profiles/${contributorAUid}`,
      headers: { authorization: `Bearer ${contributorAToken}` },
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
        accessibility: {
          lowVisionMode: true,
          textScale: 'xlarge',
          highContrast: true,
          strongFocus: true,
          largerControls: true,
          voiceFirstMode: true,
          screenReaderSupport: true,
          reducedMotion: 'reduce',
          simplifiedInterface: true,
          captionsEnabled: true,
          showTranscriptHistory: true,
          visualAudioAlerts: true,
        },
      },
    });
    expect(putRes.statusCode).toBe(200);

    const getRes = await app.inject({
      method: 'GET',
      url: `/api/profiles/${contributorAUid}`,
      headers: { authorization: `Bearer ${contributorAToken}` },
    });
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json().profile.language).toBe('hi');
    expect(getRes.json().profile.thresholds.maxStepCount).toBe(1);
    expect(getRes.json().profile.accessibility).toMatchObject({
      lowVisionMode: true,
      textScale: 'xlarge',
      highContrast: true,
      strongFocus: true,
      largerControls: true,
      voiceFirstMode: true,
      screenReaderSupport: true,
      reducedMotion: 'reduce',
      simplifiedInterface: true,
      captionsEnabled: true,
      showTranscriptHistory: true,
      visualAudioAlerts: true,
    });
  });

  it('POST /api/audits requires auth, validates multipart/video, and enforces 90s server limit', async () => {
    const unauth = await app.inject({
      method: 'POST',
      url: '/api/audits',
      payload: { placeId: 'p1' },
    });
    expect(unauth.statusCode).toBe(401);

    const nonMp = await app.inject({
      method: 'POST',
      url: '/api/audits',
      headers: { authorization: `Bearer ${contributorAToken}` },
      payload: { placeId: 'p1' },
    });
    expect(nonMp.statusCode).toBe(400);
    expect(nonMp.json().code).toBe('MULTIPART_REQUIRED');

    const mpMissing = buildMultipartPayload(
      {
        placeId: 'place_new_1',
        placeName: 'New Clinic',
        entranceLabel: 'Front Door',
        arrivalMode: 'auto',
      },
      [],
    );
    const missingVid = await app.inject({
      method: 'POST',
      url: '/api/audits',
      headers: {
        authorization: `Bearer ${contributorAToken}`,
        'content-type': mpMissing.contentType,
      },
      payload: mpMissing.payload,
    });
    expect(missingVid.statusCode).toBe(400);
    expect(missingVid.json().code).toBe('VIDEO_REQUIRED');

    // Reject videos exceeding 90s limit
    mockValidateUploadedVideo.mockResolvedValueOnce({
      valid: false,
      durationSeconds: 112,
      code: 'VIDEO_TOO_LONG',
      reason: 'Video duration (112s) exceeds the 90-second limit.',
    } as never);

    const mpTooLong = buildMultipartPayload(
      {
        placeId: 'place_new_1',
        placeName: 'New Clinic',
        entranceLabel: 'Front Door',
        arrivalMode: 'auto',
      },
      [
        {
          fieldname: 'video',
          filename: 'long.mp4',
          contentType: 'video/mp4',
          content: Buffer.from('long-mp4-bytes'),
        },
      ],
    );
    const tooLongRes = await app.inject({
      method: 'POST',
      url: '/api/audits',
      headers: {
        authorization: `Bearer ${contributorAToken}`,
        'content-type': mpTooLong.contentType,
      },
      payload: mpTooLong.payload,
    });
    expect(tooLongRes.statusCode).toBe(400);
    expect(tooLongRes.json().code).toBe('VIDEO_TOO_LONG');
  });

  it('blocks anonymous and non-owner reviews AND blocks modifying already-published barriers', async () => {
    // Anonymous caller trying to reject Ruby Hall Main Gate steps -> 401
    const anonReject = await app.inject({
      method: 'POST',
      url: '/api/findings/fnd_ruby_main_2/review',
      payload: { verdict: 'rejected' },
    });
    expect(anonReject.statusCode).toBe(401);

    // Authenticated non-owner trying to reject Ruby Hall Main Gate steps -> 403
    const nonOwnerReject = await app.inject({
      method: 'POST',
      url: '/api/findings/fnd_ruby_main_2/review',
      headers: { authorization: `Bearer ${contributorAToken}` },
      payload: { verdict: 'rejected' },
    });
    expect(nonOwnerReject.statusCode).toBe(403);
  });

  it('enforces full draft lifecycle: owner-only review, preserves AI estimates on text edit, blocks unfinished/failed/empty publish, and publishes reviewed draft', async () => {
    mockRunVideoAnalysisPipeline.mockImplementationOnce(async ({ auditId }, storage) => {
      const existing = await storage.repo.getAudit(auditId);
      if (!existing) return;
      const draftAudit: Audit = {
        ...existing,
        status: 'draft',
        progressStage: 'complete',
        routeSummary: 'Approach from cab bay to stepped side gate.',
        segments: [
          { label: 'drop-off', start: '00:00', end: '00:10' },
          { label: 'entrance', start: '00:10', end: '00:25' },
        ],
        positives: [],
        unclear: [],
      };
      const f1: Finding = {
        findingId: `fnd_${auditId}_01`,
        auditId,
        type: 'steps',
        severity: 4,
        start: '00:12',
        end: '00:18',
        startSeconds: 12,
        description: 'Two concrete steps at side gate',
        estimate: {
          quantity: 'step_count',
          value: 2,
          basis: 'visual riser count',
          isMeasured: false,
        },
        confidence: 'high',
        alternativesSeen: '',
        guidelineClause: 'HG 2021 §4.2',
        contributorVerdict: 'pending',
      };
      await storage.repo.upsertFinding(f1);
      await storage.repo.upsertAudit(draftAudit);
    });

    const mp = buildMultipartPayload(
      {
        placeId: 'place_test_clinic',
        placeName: 'Test Accessibility Clinic',
        formattedAddress: 'FC Road, Pune',
        entranceLabel: 'Side Ramp Gate',
        arrivalMode: 'cab',
        voiceNoteText: 'Watch out for the kerb near drop-off',
      },
      [
        {
          fieldname: 'video',
          filename: 'route.mp4',
          contentType: 'video/mp4',
          content: Buffer.from('valid-mp4-bytes'),
        },
      ],
    );

    const createdRes = await app.inject({
      method: 'POST',
      url: '/api/audits',
      headers: {
        authorization: `Bearer ${contributorAToken}`,
        'content-type': mp.contentType,
      },
      payload: mp.payload,
    });
    expect(createdRes.statusCode).toBe(202);
    const { auditId, entranceId } = createdRes.json();

    await new Promise((resolve) => setTimeout(resolve, 30));

    // 1. Publishing while finding is still "pending" MUST fail with 400 UNREVIEWED_FINDINGS
    const prematurePublish = await app.inject({
      method: 'POST',
      url: `/api/audits/${auditId}/publish`,
      headers: { authorization: `Bearer ${contributorAToken}` },
    });
    expect(prematurePublish.statusCode).toBe(400);
    expect(prematurePublish.json().code).toBe('UNREVIEWED_FINDINGS');

    // 2. Non-owner cannot review or publish -> 403
    const otherUserReview = await app.inject({
      method: 'POST',
      url: `/api/findings/fnd_${auditId}_01/review`,
      headers: { authorization: `Bearer ${contributorBToken}` },
      payload: { verdict: 'confirmed' },
    });
    expect(otherUserReview.statusCode).toBe(403);

    // 3. Editing ONLY description preserves AI estimate (isMeasured remains false!)
    const descOnlyEdit = await app.inject({
      method: 'POST',
      url: `/api/findings/fnd_${auditId}_01/review`,
      headers: { authorization: `Bearer ${contributorAToken}` },
      payload: {
        verdict: 'edited',
        description: 'Two steep stone steps at side gate',
      },
    });
    expect(descOnlyEdit.statusCode).toBe(200);
    expect(descOnlyEdit.json().finding.estimate.value).toBe(2);
    expect(descOnlyEdit.json().finding.estimate.isMeasured).toBe(false);

    // 4. Explicit measuredValue marks estimate as measured
    const measuredEdit = await app.inject({
      method: 'POST',
      url: `/api/findings/fnd_${auditId}_01/review`,
      headers: { authorization: `Bearer ${contributorAToken}` },
      payload: {
        verdict: 'edited',
        description: 'Two stone steps measured by tape',
        measuredValue: 2,
      },
    });
    expect(measuredEdit.statusCode).toBe(200);
    expect(measuredEdit.json().finding.estimate.isMeasured).toBe(true);

    // 5. Now all findings are reviewed -> owner can publish cleanly
    const publishRes = await app.inject({
      method: 'POST',
      url: `/api/audits/${auditId}/publish`,
      headers: { authorization: `Bearer ${contributorAToken}` },
    });
    expect(publishRes.statusCode).toBe(200);
    expect(publishRes.json().audit.status).toBe('confirmed');
    expect(publishRes.json().entrance.entranceId).toBe(entranceId);
    expect(publishRes.json().entrance.latestAuditId).toBe(auditId);

    // 6. Once published ("confirmed"), even the owner CANNOT mutate/reject findings anymore -> 409
    const postPublishMutate = await app.inject({
      method: 'POST',
      url: `/api/findings/fnd_${auditId}_01/review`,
      headers: { authorization: `Bearer ${contributorAToken}` },
      payload: { verdict: 'rejected' },
    });
    expect(postPublishMutate.statusCode).toBe(409);
    expect(postPublishMutate.json().code).toBe('AUDIT_NOT_EDITABLE');

    fs.rmSync(path.join(env.LOCAL_UPLOADS_DIR, 'videos', auditId), { recursive: true, force: true });
  });

  it('blocks publishing failed audits and empty/fake audits that lack entrance evidence', async () => {
    // 1. Failed audit cannot be published -> 409
    mockRunVideoAnalysisPipeline.mockRejectedValueOnce(new Error('Simulated pipeline crash'));
    const mpFail = buildMultipartPayload(
      {
        placeId: 'place_metro_shivajinagar',
        placeName: 'Shivajinagar Metro Station',
        entranceLabel: 'Gate 1 (Lift & Concourse)',
        arrivalMode: 'metro',
      },
      [
        {
          fieldname: 'video',
          filename: 'fail.webm',
          contentType: 'video/webm',
          content: Buffer.from('fake-webm-bytes'),
        },
      ],
    );

    const failCreate = await app.inject({
      method: 'POST',
      url: '/api/audits',
      headers: {
        authorization: `Bearer ${contributorAToken}`,
        'content-type': mpFail.contentType,
      },
      payload: mpFail.payload,
    });
    const failedAuditId = failCreate.json().auditId as string;
    await new Promise((resolve) => setTimeout(resolve, 40));

    const publishFailed = await app.inject({
      method: 'POST',
      url: `/api/audits/${failedAuditId}/publish`,
      headers: { authorization: `Bearer ${contributorAToken}` },
    });
    expect(publishFailed.statusCode).toBe(409);
    expect(publishFailed.json().code).toBe('AUDIT_NOT_PUBLISHABLE');

    // 2. Draft with 0 findings AND 0 route positives cannot overwrite Shivajinagar Metro -> 400 NO_ROUTE_EVIDENCE
    mockRunVideoAnalysisPipeline.mockImplementationOnce(async ({ auditId }, storage) => {
      const existing = await storage.repo.getAudit(auditId);
      if (!existing) return;
      await storage.repo.upsertAudit({
        ...existing,
        status: 'draft',
        progressStage: 'complete',
        routeSummary: 'Blank clip of indoor wall.',
        segments: [{ label: 'path', start: '00:00', end: '00:05' }],
        positives: [],
        unclear: ['No entrance or route shown'],
      });
    });

    const emptyCreate = await app.inject({
      method: 'POST',
      url: '/api/audits',
      headers: {
        authorization: `Bearer ${contributorAToken}`,
        'content-type': mpFail.contentType,
      },
      payload: mpFail.payload,
    });
    const emptyAuditId = emptyCreate.json().auditId as string;
    await new Promise((resolve) => setTimeout(resolve, 30));

    const publishEmpty = await app.inject({
      method: 'POST',
      url: `/api/audits/${emptyAuditId}/publish`,
      headers: { authorization: `Bearer ${contributorAToken}` },
    });
    expect(publishEmpty.statusCode).toBe(400);
    expect(publishEmpty.json().code).toBe('NO_ROUTE_EVIDENCE');

    // Verify Shivajinagar Metro Gate 1 still points to its original good audit!
    const metroSummary = await app.inject({
      method: 'GET',
      url: '/api/places/place_metro_shivajinagar/summary?profile=manual_wheelchair',
    });
    expect(metroSummary.json().overallVerdict.status).toBe('usable');
    expect(metroSummary.json().entrances[0].auditId).toBe('aud_metro_gate1');

    fs.rmSync(path.join(env.LOCAL_UPLOADS_DIR, 'videos', failedAuditId), {
      recursive: true,
      force: true,
    });
    fs.rmSync(path.join(env.LOCAL_UPLOADS_DIR, 'videos', emptyAuditId), {
      recursive: true,
      force: true,
    });
  });

  it('POST /api/live-token validates input and returns 503 when GEMINI_API_KEY is missing', async () => {
    const badRes = await app.inject({
      method: 'POST',
      url: '/api/live-token',
      payload: { language: 'en' },
    });
    expect(badRes.statusCode).toBe(400);

    (env as { GEMINI_API_KEY: string }).GEMINI_API_KEY = '';
    const res = await app.inject({
      method: 'POST',
      url: '/api/live-token',
      payload: {
        language: 'en',
        profile: createProfileFromPreset('manual_wheelchair', 'en'),
      },
    });
    expect(res.statusCode).toBe(503);
    expect(res.json().code).toBe('GEMINI_KEY_MISSING');
  });

  it('POST /api/speak serves cached WAV even without API key and returns 503 on cache miss', async () => {
    (env as { GEMINI_API_KEY: string }).GEMINI_API_KEY = '';
    const text = 'Cached route summary test sentence.';
    const cacheKey = computeTtsCacheKey({ text, language: 'en', speechRate: 1.0 });
    const cachePath = path.join(env.LOCAL_UPLOADS_DIR, 'tts-cache', `${cacheKey}.wav`);
    const fakeWav = Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt ');
    fs.mkdirSync(path.dirname(cachePath), { recursive: true });
    fs.writeFileSync(cachePath, fakeWav);

    const hitRes = await app.inject({
      method: 'POST',
      url: '/api/speak',
      payload: { text, language: 'en', speechRate: 1.0 },
    });
    expect(hitRes.statusCode).toBe(200);
    expect(hitRes.headers['content-type']).toBe('audio/wav');
    expect(hitRes.headers['x-tts-cache']).toBe('HIT');
    expect(hitRes.rawPayload.equals(fakeWav)).toBe(true);

    const missRes = await app.inject({
      method: 'POST',
      url: '/api/speak',
      payload: { text: 'Uncached unique text xyz 999', language: 'en', speechRate: 1.0 },
    });
    expect(missRes.statusCode).toBe(503);
    expect(missRes.json().code).toBe('GEMINI_KEY_MISSING');

    fs.rmSync(cachePath, { force: true });
  });

  it('POST /api/ask-fallback detects gate & topic, says "not recorded" when missing, and warns about blocked entrances', async () => {
    (env as { GEMINI_API_KEY: string }).GEMINI_API_KEY = '';

    // 1. General wheelchair question at Ruby Hall -> cites Gate 2 AND warns to avoid blocked Main Gate
    const generalRes = await app.inject({
      method: 'POST',
      url: '/api/ask-fallback',
      payload: {
        queryText: 'Can I enter Ruby Hall Clinic in my wheelchair?',
        language: 'en',
        profile: createProfileFromPreset('manual_wheelchair', 'en'),
      },
    });
    expect(generalRes.statusCode).toBe(200);
    const generalBody = generalRes.json();
    expect(generalBody.citedPlaceId).toBe('place_ruby_hall_pune');
    expect(generalBody.citedEntranceId).toBe('ent_ruby_east');
    expect(generalBody.answerText).toContain('Main Gate (Sassoon Road)');
    expect(generalBody.answerText.toLowerCase()).toContain('blocked');

    // 2. Specific gate question ("Ruby Hall Main Gate") -> cites ent_ruby_main directly
    const mainGateRes = await app.inject({
      method: 'POST',
      url: '/api/ask-fallback',
      payload: {
        queryText: 'Is Ruby Hall Main Gate usable?',
        language: 'en',
        profile: createProfileFromPreset('manual_wheelchair', 'en'),
      },
    });
    expect(mainGateRes.json().citedEntranceId).toBe('ent_ruby_main');
    expect(mainGateRes.json().answerText).toContain('Not usable');

    // 3. Topic question with missing data ("restroom" at Ruby Hall) -> explicitly says "not recorded"
    const unrecordedTopic = await app.inject({
      method: 'POST',
      url: '/api/ask-fallback',
      payload: {
        queryText: 'Does Ruby Hall Clinic have an accessible restroom?',
        language: 'en',
        profile: createProfileFromPreset('manual_wheelchair', 'en'),
      },
    });
    expect(unrecordedTopic.json().answerText.toLowerCase()).toContain('not recorded');

    // 4. Unrecorded gate ("PMC East Side Ramp Entrance") -> explicitly says "not recorded" + mentions blocked Main Citizen Gate
    const unrecordedGate = await app.inject({
      method: 'POST',
      url: '/api/ask-fallback',
      payload: {
        queryText: 'Is the PMC east side ramp open?',
        language: 'en',
        profile: createProfileFromPreset('manual_wheelchair', 'en'),
      },
    });
    expect(unrecordedGate.json().answerText.toLowerCase()).toContain('not recorded');
    expect(unrecordedGate.json().answerText).toContain('Main Citizen Gate');

    const emptyRes = await app.inject({
      method: 'POST',
      url: '/api/ask-fallback',
      payload: { language: 'en' },
    });
    expect(emptyRes.statusCode).toBe(400);
    expect(emptyRes.json().code).toBe('EMPTY_QUERY');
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

  it('supports Live Access Pulse check-ins without mutating structural verdicts', async () => {
    const missingPlace = await app.inject({
      method: 'GET',
      url: '/api/places/place_does_not_exist/pulses',
    });
    expect(missingPlace.statusCode).toBe(404);

    const badBody = await app.inject({
      method: 'POST',
      url: '/api/places/place_ruby_hall_pune/entrances/ent_ruby_east/pulses',
      payload: { status: 'invalid_status' },
    });
    expect(badBody.statusCode).toBe(400);

    const mismatchedEntrance = await app.inject({
      method: 'POST',
      url: '/api/places/place_metro_shivajinagar/entrances/ent_ruby_east/pulses',
      payload: { status: 'clear' },
    });
    expect(mismatchedEntrance.statusCode).toBe(404);

    // Anonymous community check-in
    const anonPulse = await app.inject({
      method: 'POST',
      url: '/api/places/place_ruby_hall_pune/entrances/ent_ruby_east/pulses',
      payload: { status: 'clear', note: 'Ramp clear right now' },
    });
    expect(anonPulse.statusCode).toBe(201);
    expect(anonPulse.json().pulse.reporterRole).toBe('community');
    expect(anonPulse.json().pulse.reporterUid).toBeUndefined();
    expect(anonPulse.json().livePulse.activeCount).toBe(1);
    expect(anonPulse.json().livePulse.consensusStatus).toBe('clear');

    // Authenticated contributor check-in with higher-priority alert
    const authPulse = await app.inject({
      method: 'POST',
      url: '/api/places/place_ruby_hall_pune/entrances/ent_ruby_east/pulses',
      headers: { authorization: `Bearer ${contributorAToken}` },
      payload: { status: 'blocked_temporarily', note: 'Delivery van blocking ramp' },
    });
    expect(authPulse.statusCode).toBe(201);
    expect(authPulse.json().pulse.reporterRole).toBe('contributor');
    expect(authPulse.json().pulse.reporterUid).toBe(contributorAUid);
    expect(authPulse.json().livePulse.activeCount).toBe(2);
    expect(authPulse.json().livePulse.consensusStatus).toBe('blocked_temporarily');
    expect(authPulse.json().livePulse.latestNote).toBe('Delivery van blocking ramp');

    // GET /api/places/:placeId/pulses returns all active pulses and per-entrance summaries
    const listRes = await app.inject({
      method: 'GET',
      url: '/api/places/place_ruby_hall_pune/pulses',
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().pulses).toHaveLength(2);
    expect(listRes.json().summaries.ent_ruby_east.consensusStatus).toBe('blocked_temporarily');
    expect(listRes.json().summaries.ent_ruby_main.activeCount).toBe(0);
    expect(listRes.json().summaries.ent_ruby_main.consensusStatus).toBeNull();

    // Summary & entrance detail attach livePulse WITHOUT mutating structural verdict
    const summaryRes = await app.inject({
      method: 'GET',
      url: '/api/places/place_ruby_hall_pune/summary?profile=manual_wheelchair',
    });
    expect(summaryRes.statusCode).toBe(200);
    const eastCard = (summaryRes.json() as PlaceSummaryResponse).entrances.find(
      (e) => e.entrance.entranceId === 'ent_ruby_east',
    );
    expect(eastCard?.verdict.status).toBe('usable_with_help');
    expect(eastCard?.livePulse?.consensusStatus).toBe('blocked_temporarily');
    expect(eastCard?.livePulse?.activeCount).toBe(2);

    const detailRes = await app.inject({
      method: 'GET',
      url: '/api/entrances/ent_ruby_east?profile=manual_wheelchair',
    });
    expect(detailRes.statusCode).toBe(200);
    expect(detailRes.json().verdict.status).toBe('usable_with_help');
    expect(detailRes.json().livePulse.consensusStatus).toBe('blocked_temporarily');
  });

  it('PATCH /api/places/:placeId/entrances/:entranceId requires auth and merges driver notes & landmarks', async () => {
    const anonPatch = await app.inject({
      method: 'PATCH',
      url: '/api/places/place_ruby_hall_pune/entrances/ent_ruby_east',
      payload: { dropOffLandmark: 'Near pharmacy awning' },
    });
    expect(anonPatch.statusCode).toBe(401);

    const badPatch = await app.inject({
      method: 'PATCH',
      url: '/api/places/place_ruby_hall_pune/entrances/ent_ruby_east',
      headers: { authorization: `Bearer ${contributorAToken}` },
      payload: { location: { lat: 999, lng: 73.87 } },
    });
    expect(badPatch.statusCode).toBe(400);

    const mismatchPatch = await app.inject({
      method: 'PATCH',
      url: '/api/places/place_metro_shivajinagar/entrances/ent_ruby_east',
      headers: { authorization: `Bearer ${contributorAToken}` },
      payload: { dropOffLandmark: 'Wrong place' },
    });
    expect(mismatchPatch.statusCode).toBe(404);

    // First patch sets English driver note + landmark + entranceVerified
    const patch1 = await app.inject({
      method: 'PATCH',
      url: '/api/places/place_ruby_hall_pune/entrances/ent_ruby_east',
      headers: { authorization: `Bearer ${contributorAToken}` },
      payload: {
        dropOffLandmark: 'Opposite medical store awning',
        driverNote: { en: 'Drop near Gate 2 ramp bay' },
        entranceVerified: true,
      },
    });
    expect(patch1.statusCode).toBe(200);
    expect(patch1.json().entrance.dropOffLandmark).toBe('Opposite medical store awning');
    expect(patch1.json().entrance.driverNote.en).toBe('Drop near Gate 2 ramp bay');
    expect(patch1.json().entrance.entranceVerified).toBe(true);

    // Second patch merges Hindi driver note without overwriting English note
    const patch2 = await app.inject({
      method: 'PATCH',
      url: '/api/places/place_ruby_hall_pune/entrances/ent_ruby_east',
      headers: { authorization: `Bearer ${contributorAToken}` },
      payload: {
        driverNote: { hi: 'गेट 2 रैंप के पास उतारें' },
      },
    });
    expect(patch2.statusCode).toBe(200);
    expect(patch2.json().entrance.driverNote.en).toBe('Drop near Gate 2 ramp bay');
    expect(patch2.json().entrance.driverNote.hi).toBe('गेट 2 रैंप के पास उतारें');
    expect(patch2.json().entrance.dropOffLandmark).toBe('Opposite medical store awning');

    // CORS preflight permits PATCH
    const preflight = await app.inject({
      method: 'OPTIONS',
      url: '/api/places/place_ruby_hall_pune/entrances/ent_ruby_east',
      headers: {
        origin: 'http://localhost:5173',
        'access-control-request-method': 'PATCH',
      },
    });
    expect(preflight.headers['access-control-allow-methods']).toContain('PATCH');
  });

  it('POST /api/audits stores optional dropOffLandmark on created entrance', async () => {
    const mp = buildMultipartPayload(
      {
        placeId: 'place_landmark_test',
        placeName: 'Landmark Test Hospital',
        entranceLabel: 'South Ramp Gate',
        arrivalMode: 'auto',
        dropOffLandmark: 'Next to blue bus shelter',
      },
      [
        {
          fieldname: 'video',
          filename: 'route.mp4',
          contentType: 'video/mp4',
          content: Buffer.from('valid-mp4-bytes'),
        },
      ],
    );

    const res = await app.inject({
      method: 'POST',
      url: '/api/audits',
      headers: {
        authorization: `Bearer ${contributorAToken}`,
        'content-type': mp.contentType,
      },
      payload: mp.payload,
    });
    expect(res.statusCode).toBe(202);
    const { auditId, entranceId } = res.json();

    const detail = await app.inject({
      method: 'GET',
      url: `/api/entrances/${entranceId}`,
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().entrance.dropOffLandmark).toBe('Next to blue bus shelter');

    fs.rmSync(path.join(env.LOCAL_UPLOADS_DIR, 'videos', auditId), {
      recursive: true,
      force: true,
    });
  });

  it('enforces remediation lifecycle, proof gating, after-frame upload, and report integration', async () => {
    const tinyPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );

    // 1. Anonymous callers get 401 on all mutating remediation endpoints
    const anonCreate = await app.inject({
      method: 'POST',
      url: '/api/remediations',
      payload: {
        findingId: 'fnd_ruby_main_2',
        beforeAuditId: 'aud_ruby_main',
        institutionNote: 'Ramp procurement started',
      },
    });
    expect(anonCreate.statusCode).toBe(401);

    const anonPatch = await app.inject({
      method: 'PATCH',
      url: '/api/remediations/rem_does_not_exist',
      payload: { status: 'in_progress' },
    });
    expect(anonPatch.statusCode).toBe(401);

    const mpAnonFrame = buildMultipartPayload({}, [
      {
        fieldname: 'photo',
        filename: 'after.png',
        contentType: 'image/png',
        content: tinyPng,
      },
    ]);
    const anonFrame = await app.inject({
      method: 'POST',
      url: '/api/remediations/rem_does_not_exist/after-frame',
      headers: { 'content-type': mpAnonFrame.contentType },
      payload: mpAnonFrame.payload,
    });
    expect(anonFrame.statusCode).toBe(401);

    // 2. Authenticated create -> 201
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/remediations',
      headers: { authorization: `Bearer ${contributorAToken}` },
      payload: {
        findingId: 'fnd_ruby_main_2',
        beforeAuditId: 'aud_ruby_main',
        institutionNote: 'Installing permanent ramp',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json().remediation;
    expect(created.remediationId).toMatch(/^rem_/);
    expect(created.status).toBe('open');
    expect(created.beforeFrameUrl).toBeTruthy();

    const remId = created.remediationId as string;

    // 3. Duplicate create for same (beforeAuditId, findingId) -> 409
    const dupRes = await app.inject({
      method: 'POST',
      url: '/api/remediations',
      headers: { authorization: `Bearer ${contributorAToken}` },
      payload: {
        findingId: 'fnd_ruby_main_2',
        beforeAuditId: 'aud_ruby_main',
      },
    });
    expect(dupRes.statusCode).toBe(409);
    expect(dupRes.json().code).toBe('REMEDIATION_EXISTS');

    // 4. Skipping straight from open -> verified_fixed fails transition guard -> 400
    const badTransition = await app.inject({
      method: 'PATCH',
      url: `/api/remediations/${remId}`,
      headers: { authorization: `Bearer ${contributorAToken}` },
      payload: { status: 'verified_fixed' },
    });
    expect(badTransition.statusCode).toBe(400);
    expect(badTransition.json().code).toBe('INVALID_REMEDIATION_TRANSITION');

    // 5. Move to verification_submitted, then verify WITHOUT proof -> 400 REMEDIATION_PROOF_REQUIRED
    const submitRes = await app.inject({
      method: 'PATCH',
      url: `/api/remediations/${remId}`,
      headers: { authorization: `Bearer ${contributorAToken}` },
      payload: { status: 'verification_submitted', institutionNote: 'Ramp poured' },
    });
    expect(submitRes.statusCode).toBe(200);
    expect(submitRes.json().remediation.status).toBe('verification_submitted');

    const proofMissing = await app.inject({
      method: 'PATCH',
      url: `/api/remediations/${remId}`,
      headers: { authorization: `Bearer ${contributorAToken}` },
      payload: { status: 'verified_fixed' },
    });
    expect(proofMissing.statusCode).toBe(400);
    expect(proofMissing.json().code).toBe('REMEDIATION_PROOF_REQUIRED');

    // 6. Upload after-frame PNG -> 200 with resolved afterFrameUrl
    const mpPhoto = buildMultipartPayload({}, [
      {
        fieldname: 'photo',
        filename: 'ramp-after.png',
        contentType: 'image/png',
        content: tinyPng,
      },
    ]);
    mockRedactFramePrivacy.mockResolvedValueOnce({
      buffer: tinyPng,
      blurredRegions: 2,
      applied: true,
    });
    const uploadRes = await app.inject({
      method: 'POST',
      url: `/api/remediations/${remId}/after-frame`,
      headers: {
        authorization: `Bearer ${contributorAToken}`,
        'content-type': mpPhoto.contentType,
      },
      payload: mpPhoto.payload,
    });
    expect(uploadRes.statusCode).toBe(200);
    expect(uploadRes.json().privacyBlurredRegions).toBe(2);
    expect(uploadRes.json().remediation.afterFramePath).toBe(`frames/remediations/${remId}-after.png`);
    expect(uploadRes.json().remediation.afterFrameUrl).toContain(`${remId}-after.png`);

    // 7. Now verifying fixed succeeds -> 200
    const verifyRes = await app.inject({
      method: 'PATCH',
      url: `/api/remediations/${remId}`,
      headers: { authorization: `Bearer ${contributorBToken}` },
      payload: { status: 'verified_fixed', institutionNote: 'Confirmed accessible' },
    });
    expect(verifyRes.statusCode).toBe(200);
    expect(verifyRes.json().remediation.status).toBe('verified_fixed');
    expect(verifyRes.json().remediation.verifiedByUid).toBeTruthy();

    // 8. List endpoint & report include the remediation with resolved frame URLs
    const listRes = await app.inject({
      method: 'GET',
      url: '/api/audits/aud_ruby_main/remediations',
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().remediations).toHaveLength(1);
    expect(listRes.json().remediations[0].remediationId).toBe(remId);

    const reportRes = await app.inject({
      method: 'GET',
      url: '/api/audits/aud_ruby_main/report',
    });
    expect(reportRes.statusCode).toBe(200);
    expect(reportRes.json().remediations).toHaveLength(1);
    expect(reportRes.json().remediations[0].status).toBe('verified_fixed');
    expect(reportRes.json().remediations[0].afterFrameUrl).toContain(`${remId}-after.png`);

    fs.rmSync(path.join(env.LOCAL_UPLOADS_DIR, 'frames', 'remediations'), {
      recursive: true,
      force: true,
    });
  });

  it('POST /api/vision-assist validates payloads and returns snapshot hazard guidance', async () => {
    const badRes = await app.inject({
      method: 'POST',
      url: '/api/vision-assist',
      payload: { imageBase64: 'short' },
    });
    expect(badRes.statusCode).toBe(400);
    expect(badRes.json().code).toBe('INVALID_VISION_ASSIST_REQUEST');

    const invalidB64Res = await app.inject({
      method: 'POST',
      url: '/api/vision-assist',
      payload: {
        imageBase64: '!!!not-valid-base64!!!',
        mimeType: 'image/png',
        language: 'en',
        profile: createProfileFromPreset('manual_wheelchair', 'en'),
      },
    });
    expect(invalidB64Res.statusCode).toBe(400);
    expect(invalidB64Res.json().code).toBe('INVALID_IMAGE_BASE64');

    const tinyPngB64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const okRes = await app.inject({
      method: 'POST',
      url: '/api/vision-assist',
      payload: {
        imageBase64: `data:image/png;base64,${tinyPngB64}`,
        mimeType: 'image/png',
        language: 'en',
        profile: createProfileFromPreset('manual_wheelchair', 'en'),
        question: 'Is there a step ahead?',
      },
    });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json()).toEqual({
      answerText: 'Level tiled approach with one low kerb ahead.',
      detectedHazards: ['kerb'],
      modelId: 'mock',
    });
    expect(mockAnalyzeArrivalSnapshot).toHaveBeenCalledTimes(1);
    const callArg = mockAnalyzeArrivalSnapshot.mock.calls[0]?.[0];
    expect(callArg?.question).toBe('Is there a step ahead?');
    expect(callArg?.mimeType).toBe('image/png');
    expect(callArg?.imageBuffer.length).toBeGreaterThan(0);
  });
});
