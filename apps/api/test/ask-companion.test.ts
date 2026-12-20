import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createProfileFromPreset, type Audit, type Place } from '@accesspulse/shared';
import { buildServer } from '../src/server.js';
import { createStorageBundle, type StorageBundle } from '../src/storage/index.js';
import {
  clearLocalizeCache,
  detectAskIntent,
  detectInlineProfilePreset,
  extractDestinationQuery,
  handleAskFallback,
} from '../src/services/index.js';

describe('Ask Mobility Companion', () => {
  let tmpDir: string;
  let storage: StorageBundle;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'accesspulse-companion-'));
    process.env.STORAGE_MODE = 'local';
    process.env.DISABLE_LIVE_PLACES = 'true';
    process.env.DISABLE_LIVE_WEB_GROUNDING = 'true';
    storage = createStorageBundle({ dataDir: tmpDir });
    clearLocalizeCache();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    delete process.env.DISABLE_LIVE_PLACES;
    delete process.env.DISABLE_LIVE_WEB_GROUNDING;
  });

  it('extracts intent, inline mobility profile, and destination name accurately', () => {
    expect(detectAskIntent('I want to visit Magarpatta Dawakhana in a wheelchair')).toBe(
      'travel_planning',
    );
    expect(detectInlineProfilePreset('I want to visit Magarpatta Dawakhana in a wheelchair')).toBe(
      'manual_wheelchair',
    );
    expect(extractDestinationQuery('I want to visit Magarpatta Dawakhana in a wheelchair')).toBe(
      'Magarpatta Dawakhana',
    );
    expect(detectAskIntent('Where is the best drop-off for Ruby Hall Clinic?')).toBe(
      'directions_dropoff',
    );
    expect(detectInlineProfilePreset('Can my dad go with a walker?')).toBe('walker_crutches');
    expect(detectAskIntent('What should I ask before visiting?')).toBe('facility_questions');
    expect(detectAskIntent('Is the lift working right now?')).toBe('live_status');
  });

  it('1. Verified destination (Ruby Hall Clinic) returns deterministic verdict, verified points, and blocked-gate warning', async () => {
    const res = await handleAskFallback(
      {
        queryText: 'Can I enter Ruby Hall Clinic in a wheelchair?',
        language: 'en',
        profile: createProfileFromPreset('manual_wheelchair', 'en'),
        includeAudio: false,
      },
      storage,
      {
        fetchSupplementImpl: vi.fn().mockResolvedValue(null),
        fetchWebInfoImpl: vi.fn().mockResolvedValue(null),
      },
    );

    expect(res.companion).toBeDefined();
    const c = res.companion!;
    expect(c.place?.placeId).toBe('place_ruby_hall_pune');
    expect(c.effectiveProfilePreset).toBe('manual_wheelchair');
    expect(['verified', 'incomplete_verified']).toContain(c.dataCoverage);
    expect(c.possiblePoints.some((p) => p.verified && p.kind === 'verified_entrance')).toBe(true);
    expect(c.driverBrief).toBeDefined();
    expect(c.facilityQuestions.length).toBeGreaterThanOrEqual(2);
    expect(res.answerText).toContain('Avoid blocked entrance');
  });

  it('2. Incomplete verified destination flags missing requested topic and generates targeted facility question', async () => {
    const res = await handleAskFallback(
      {
        queryText: 'Does Ruby Hall Clinic have an accessible restroom?',
        language: 'en',
        profile: createProfileFromPreset('manual_wheelchair', 'en'),
        placeId: 'place_ruby_hall_pune',
        includeAudio: false,
      },
      storage,
      {
        fetchSupplementImpl: vi.fn().mockResolvedValue(null),
        fetchWebInfoImpl: vi.fn().mockResolvedValue(null),
      },
    );

    expect(res.answerText.toLowerCase()).toContain('not recorded');
    expect(res.companion?.dataCoverage).toBe('incomplete_verified');
    expect(res.companion?.facilityQuestions.some((q) => q.id === 'q_restroom')).toBe(true);
  });

  it('3. Stale verified destination (> 90 days) marks stale_verified and surfaces warning', async () => {
    const oldDate = new Date(Date.now() - 110 * 24 * 60 * 60 * 1000).toISOString();
    const existingAudit = await storage.repo.getAudit('aud_ruby_east');
    expect(existingAudit).not.toBeNull();
    const staleAudit: Audit = { ...existingAudit!, recordedAt: oldDate };
    await storage.repo.upsertAudit(staleAudit);

    const existingMain = await storage.repo.getAudit('aud_ruby_main');
    if (existingMain) {
      await storage.repo.upsertAudit({ ...existingMain, recordedAt: oldDate });
    }

    const res = await handleAskFallback(
      {
        queryText: 'Is Ruby Hall Clinic usable in a wheelchair?',
        language: 'en',
        profile: createProfileFromPreset('manual_wheelchair', 'en'),
        placeId: 'place_ruby_hall_pune',
        includeAudio: false,
      },
      storage,
      {
        fetchSupplementImpl: vi.fn().mockResolvedValue(null),
        fetchWebInfoImpl: vi.fn().mockResolvedValue(null),
      },
    );

    expect(res.companion?.dataCoverage).toBe('stale_verified');
    expect(res.companion?.overallVerdict?.isStale).toBe(true);
    expect(res.companion?.unknownItems.some((u) => /90 days/i.test(u))).toBe(true);
  });

  it('4. External-only destination ("Magarpatta Dawakhana") stays unknown verdict while returning actionable map pins, driver brief, and questions', async () => {
    const googlePlace: Place = {
      placeId: 'ChIJ_magarpatta_dawakhana',
      name: 'Magarpatta Dawakhana',
      formattedAddress: 'Magarpatta Road, Hadapsar, Pune, Maharashtra 411013',
      location: { lat: 18.515, lng: 73.927 },
      category: 'Medical Clinic',
      googleAccessibilityOptions: {
        wheelchairAccessibleEntrance: true,
      },
      updatedAt: '2026-12-20T03:00:00.000Z',
    };

    const searchPlacesMock = vi.fn().mockResolvedValue([googlePlace]);
    const fetchSupplementMock = vi.fn().mockResolvedValue({
      place: googlePlace,
      supplement: {
        businessStatus: 'OPERATIONAL',
        openNow: true,
        entrances: [{ location: { lat: 18.5151, lng: 73.9271 } }],
        navigationPoints: [{ location: { lat: 18.5152, lng: 73.9272 } }],
        googleMapsUri: 'https://maps.google.com/?cid=12345',
        retrievedAt: '2026-12-20T03:00:00.000Z',
      },
    });
    const fetchWebMock = vi.fn().mockResolvedValue({
      id: 'web_magarpatta',
      sourceType: 'public_web' as const,
      sourceName: 'Pune Health Directory',
      summary: 'Clinic offers ground-floor consultation rooms per public directory listing.',
      retrievedAt: '2026-12-20T03:00:00.000Z',
      confidence: 'low' as const,
      verificationStatus: 'external_unverified' as const,
      freshnessLabel: 'retrieved_now' as const,
      sourceUrl: 'https://example.org/magarpatta-clinic',
    });

    const res = await handleAskFallback(
      {
        queryText: 'I want to visit Magarpatta Dawakhana in a wheelchair',
        language: 'en',
        // Stored profile is elderly, inline mention should switch evaluation to manual_wheelchair
        profile: createProfileFromPreset('elderly_fatigue', 'en'),
        includeAudio: false,
      },
      storage,
      {
        searchPlacesImpl: searchPlacesMock,
        fetchSupplementImpl: fetchSupplementMock,
        fetchWebInfoImpl: fetchWebMock,
        now: new Date('2026-12-20T03:00:00.000Z'),
      },
    );

    // Search called with clean extracted destination name
    expect(searchPlacesMock).toHaveBeenCalledWith(storage.repo, { q: 'Magarpatta Dawakhana' });
    expect(res.citedPlaceId).toBe('ChIJ_magarpatta_dawakhana');

    const c = res.companion!;
    expect(c.intent).toBe('travel_planning');
    expect(c.effectiveProfilePreset).toBe('manual_wheelchair');
    expect(c.dataCoverage).toBe('external_only');
    // SAFETY: External Google badge MUST NEVER produce a positive verdict!
    expect(c.overallVerdict?.status).toBe('unknown');

    // Possible entrance & drop-off pins surfaced as unverified
    expect(c.possiblePoints.some((p) => p.kind === 'google_entrance' && !p.verified)).toBe(true);
    expect(c.possiblePoints.some((p) => p.kind === 'google_dropoff' && !p.verified)).toBe(true);

    // Driver brief uses unverified Google pin with multilingual instructions
    expect(c.driverBrief?.pinProvenance).toBe('google_places_unverified');
    expect(c.driverBrief?.mr).toContain('Magarpatta Dawakhana');
    expect(c.driverBrief?.hi).toContain('Magarpatta Dawakhana');
    expect(c.driverBrief?.directionsUrl).toContain('18.5152,73.9272');

    // Helpful non-dead-end conversational text
    expect(res.answerText).toContain('I found Magarpatta Dawakhana');
    expect(res.answerText).toContain('cannot confirm');
    expect(res.answerText.toLowerCase()).not.toContain('ask a volunteer to film');

    // Optional video action only
    expect(c.suggestedActions.find((a) => a.id === 'contribute_video')?.emphasis).toBe('optional');
  });

  it('5. Completely unavailable destination still provides non-dead-end guidance and facility questions', async () => {
    const res = await handleAskFallback(
      {
        queryText: 'I want to visit Unknown Imaginary Clinic in a wheelchair',
        language: 'en',
        profile: createProfileFromPreset('manual_wheelchair', 'en'),
        includeAudio: false,
      },
      storage,
      {
        searchPlacesImpl: vi.fn().mockResolvedValue([]),
      },
    );

    expect(res.companion?.dataCoverage).toBe('unavailable');
    expect(res.companion?.place).toBeUndefined();
    expect(res.companion?.facilityQuestions.length).toBeGreaterThanOrEqual(2);
    expect(res.answerText).toContain('cannot confirm');
    expect(res.companion?.suggestedActions.find((a) => a.id === 'contribute_video')?.emphasis).toBe(
      'optional',
    );
  });

  it('6. POST /api/places/:placeId/pulses lets visitors report live conditions on unverified places without sign-in', async () => {
    const app = await buildServer({ dataDir: tmpDir, logger: false });
    try {
      const postRes = await app.inject({
        method: 'POST',
        url: '/api/places/ChIJ_test_clinic/pulses',
        payload: {
          status: 'blocked_temporarily',
          note: 'Ramp blocked by delivery van',
          place: {
            name: 'Hadapsar Test Clinic',
            formattedAddress: 'Hadapsar, Pune',
            location: { lat: 18.51, lng: 73.93 },
            googleAccessibilityOptions: { wheelchairAccessibleEntrance: true },
          },
        },
      });
      expect(postRes.statusCode).toBe(201);
      const body = postRes.json() as { entranceId: string; livePulse: { activeCount: number } };
      expect(body.livePulse.activeCount).toBe(1);
      expect(body.entranceId).toContain('ent_main_');

      // Subsequent Ask query through the server (reads freshly written Pulse check-in)
      const askHttpRes = await app.inject({
        method: 'POST',
        url: '/api/ask-fallback',
        payload: {
          queryText: 'Hadapsar Test Clinic',
          language: 'en',
          profile: createProfileFromPreset('manual_wheelchair', 'en'),
          placeId: 'ChIJ_test_clinic',
          includeAudio: false,
        },
      });
      expect(askHttpRes.statusCode).toBe(200);
      const askRes = askHttpRes.json() as {
        answerText: string;
        companion?: { dataCoverage: string; overallVerdict?: { status: string } };
      };
      expect(askRes.companion?.dataCoverage).toBe('community_only');
      expect(askRes.companion?.overallVerdict?.status).toBe('unknown');
      expect(askRes.answerText).toContain('blocked temporarily');
    } finally {
      await app.close();
    }
  });
});
