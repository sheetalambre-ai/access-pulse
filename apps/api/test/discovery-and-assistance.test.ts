import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createProfileFromPreset, type Audit, type Place } from '@accesspulse/shared';
import { buildServer } from '../src/server.js';
import { createStorageBundle, type StorageBundle } from '../src/storage/index.js';
import {
  clearNearbyPlacesCache,
  clearPlaceSupplementCache,
} from '../src/services/places-service.js';
import {
  evaluatePlaceForDiscovery,
  parseDiscoveryScenario,
  runScenarioDiscovery,
} from '../src/services/discovery-service.js';

const NOW = new Date('2026-12-20T06:30:00.000Z');
const PUNE_CENTER = { lat: 18.5335, lng: 73.8772 };

describe('Scenario-Based Accessible Place Discovery & Assistance Requests', () => {
  let tmpDir: string;
  let storage: StorageBundle;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'accesspulse-discover-'));
    process.env.STORAGE_MODE = 'local';
    process.env.DISABLE_LIVE_PLACES = 'true';
    process.env.DISABLE_LIVE_SCENARIO_PARSER = 'true';
    storage = createStorageBundle({ dataDir: tmpDir });
    clearNearbyPlacesCache();
    clearPlaceSupplementCache();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    delete process.env.DISABLE_LIVE_PLACES;
    delete process.env.DISABLE_LIVE_SCENARIO_PARSER;
    vi.restoreAllMocks();
  });

  it('parses all 5 canonical natural-language scenarios accurately without inferring disability', async () => {
    const s1 = await parseDiscoveryScenario(
      { query: 'Find hospitals near me suitable for a manual wheelchair' },
      { enableGemini: false },
    );
    expect(s1.category).toBe('hospital');
    expect(s1.profilePreset).toBe('manual_wheelchair');
    expect(s1.profileExplicitlySpecified).toBe(true);

    const s2 = await parseDiscoveryScenario(
      { query: 'Find banks with step-free access and accessible parking' },
      { enableGemini: false },
    );
    expect(s2.category).toBe('bank');
    expect(s2.profileExplicitlySpecified).toBe(false);
    expect(s2.requiredAttributes).toContain('step_free_entrance');
    expect(s2.requiredAttributes).toContain('accessible_parking');

    const s3 = await parseDiscoveryScenario(
      { query: 'Find food courts with wheelchair-accessible seating and restrooms' },
      { enableGemini: false },
    );
    expect(s3.category).toBe('food_court');
    expect(s3.requiredAttributes).toContain('accessible_seating');
    expect(s3.requiredAttributes).toContain('accessible_restroom');

    const s4 = await parseDiscoveryScenario(
      { query: 'Find places suitable for someone with low vision' },
      { enableGemini: false },
    );
    expect(s4.profilePreset).toBe('low_vision');
    expect(s4.profileExplicitlySpecified).toBe(true);
    expect(s4.requiredAttributes).toContain('good_lighting');
    expect(s4.requiredAttributes).toContain('tactile_paving');

    const s5 = await parseDiscoveryScenario(
      { query: 'Find nearby public buildings with lifts and tactile navigation' },
      { enableGemini: false },
    );
    expect(s5.category).toBe('public_building');
    expect(s5.requiredAttributes).toContain('lift_elevator');
    expect(s5.requiredAttributes).toContain('tactile_paving');
  });

  it('never promotes Google-only wheelchair attributes to confirmed_match and never invents low-vision facts', async () => {
    const googleOnlyHospital: Place = {
      placeId: 'ChIJ_google_only_hosp',
      name: 'Sample City Hospital',
      formattedAddress: 'Pune',
      location: { lat: 18.534, lng: 73.878 },
      category: 'Hospital',
      googleAccessibilityOptions: {
        wheelchairAccessibleEntrance: true,
        wheelchairAccessibleParking: true,
        wheelchairAccessibleRestroom: true,
        wheelchairAccessibleSeating: true,
      },
      updatedAt: NOW.toISOString(),
    };

    const wheelchairScenario = await parseDiscoveryScenario(
      { query: 'Find hospitals suitable for a manual wheelchair' },
      { enableGemini: false },
    );
    const wcResult = evaluatePlaceForDiscovery({
      place: googleOnlyHospital,
      scenario: wheelchairScenario,
      profile: createProfileFromPreset('manual_wheelchair', 'en'),
      searchCenter: PUNE_CENTER,
      retrievedAt: NOW.toISOString(),
    });
    expect(wcResult.classification).toBe('partial_match');
    expect(wcResult.classification).not.toBe('confirmed_match');

    const lowVisionScenario = await parseDiscoveryScenario(
      { query: 'Find hospitals suitable for low vision' },
      { enableGemini: false },
    );
    const lvResult = evaluatePlaceForDiscovery({
      place: googleOnlyHospital,
      scenario: lowVisionScenario,
      profile: createProfileFromPreset('low_vision', 'en'),
      searchCenter: PUNE_CENTER,
      retrievedAt: NOW.toISOString(),
    });
    expect(lvResult.classification).toBe('unknown');
    expect(
      lvResult.allAttributes.find((a) => a.key === 'tactile_paving')?.state,
    ).toBe('unknown');
    expect(
      lvResult.allAttributes.find((a) => a.key === 'good_lighting')?.state,
    ).toBe('unknown');
  });

  it('ranks verified audited match above Google-only match and flags blocked Pulse as known_barrier', async () => {
    const verifiedPlace: Place = {
      placeId: 'place_verified_clinic',
      name: 'Verified Step-Free Hospital',
      formattedAddress: 'Sassoon Rd, Pune',
      location: { lat: 18.534, lng: 73.878 },
      category: 'Hospital',
      googleAccessibilityOptions: {},
      updatedAt: NOW.toISOString(),
    };
    const audit: Audit = {
      auditId: 'aud_disc_01',
      entranceId: 'ent_disc_01',
      placeId: verifiedPlace.placeId,
      recordedAt: NOW.toISOString(),
      durationSeconds: 50,
      language: 'en',
      status: 'confirmed',
      progressStage: 'done',
      positives: [
        { type: 'level_entry', start: '00:02', end: '00:08', description: 'Level step-free entrance' },
        { type: 'ramp', start: '00:09', end: '00:18', description: 'Smooth gentle ramp' },
      ],
      segments: [],
      unclear: [],
      routeSummary: 'Clear step-free entrance with gentle ramp.',
    };
    await storage.repo.upsertPlace(verifiedPlace);
    await storage.repo.upsertEntrance({
      entranceId: 'ent_disc_01',
      placeId: verifiedPlace.placeId,
      label: 'Gate 1',
      arrivalMode: 'foot',
      location: verifiedPlace.location,
      latestAuditId: audit.auditId,
      latestConfirmedAt: NOW.toISOString(),
    });
    await storage.repo.upsertAudit(audit);

    // Mock Google Nearby Search returning one Google-only hospital and one hospital with absent entrance
    const fetchImpl = vi.fn<typeof fetch>(async (url) => {
      if (String(url).includes('searchNearby')) {
        return new Response(
          JSON.stringify({
            places: [
              {
                id: 'ChIJ_g_hosp_partial',
                displayName: { text: 'Google Partial Hospital' },
                formattedAddress: 'Camp, Pune',
                location: { latitude: 18.535, longitude: 73.879 },
                accessibilityOptions: { wheelchairAccessibleEntrance: true },
              },
              {
                id: 'ChIJ_g_hosp_blocked',
                displayName: { text: 'Pulse Blocked Hospital' },
                formattedAddress: 'Koregaon Park, Pune',
                location: { latitude: 18.536, longitude: 73.88 },
                accessibilityOptions: { wheelchairAccessibleEntrance: true },
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ id: 'x' }), { status: 200 });
    });

    await storage.repo.createPulse({
      pulseId: 'pulse_block_01',
      placeId: 'ChIJ_g_hosp_blocked',
      entranceId: 'ent_unknown',
      status: 'blocked_temporarily',
      note: 'Ramp blocked by construction barriers',
      createdAt: NOW.toISOString(),
      expiresAt: new Date(NOW.getTime() + 6 * 3600_000).toISOString(),
    });

    const discovery = await runScenarioDiscovery(
      storage,
      {
        query: 'Find hospitals with step-free entrance and ramp access',
        location: PUNE_CENTER,
        radiusMeters: 5000,
      },
      { fetchImpl, enableGemini: false, now: NOW },
    );

    expect(discovery.results[0]?.place.placeId).toBe(verifiedPlace.placeId);
    expect(discovery.results[0]?.classification).toBe('confirmed_match');
    expect(discovery.results.find((r) => r.place.placeId === 'ChIJ_g_hosp_partial')?.classification).toBe(
      'partial_match',
    );
    expect(discovery.results.find((r) => r.place.placeId === 'ChIJ_g_hosp_blocked')?.classification).toBe(
      'known_barrier',
    );
  });

  it('treats Google Places attributes as verified baseline when all requested attributes match, unless uploaded video blocks entry', async () => {
    const bankScenario = await parseDiscoveryScenario(
      { query: 'Find banks with step-free access and accessible parking' },
      { enableGemini: false },
    );

    const googleVerifiedBank: Place = {
      placeId: 'ChIJ_google_bank_ok',
      name: 'Google Verified Bank',
      formattedAddress: 'JM Road, Pune',
      location: { lat: 18.525, lng: 73.845 },
      category: 'Bank',
      googleAccessibilityOptions: {
        wheelchairAccessibleEntrance: true,
        wheelchairAccessibleParking: true,
      },
      updatedAt: NOW.toISOString(),
    };

    const baselineResult = evaluatePlaceForDiscovery({
      place: googleVerifiedBank,
      scenario: bankScenario,
      profile: createProfileFromPreset('manual_wheelchair', 'en'),
      searchCenter: PUNE_CENTER,
      retrievedAt: NOW.toISOString(),
    });
    expect(baselineResult.classification).toBe('partial_match');
    expect(baselineResult.explanation).toContain('No verified entrance audit available');

    // Now suppose an uploaded & reviewed route video found steps blocking the entrance -> video ALWAYS wins!
    const blockingAudit: Audit = {
      auditId: 'aud_bank_blk',
      entranceId: 'ent_bank_main',
      placeId: googleVerifiedBank.placeId,
      recordedAt: NOW.toISOString(),
      durationSeconds: 30,
      language: 'en',
      status: 'confirmed',
      progressStage: 'done',
      positives: [],
      segments: [],
      unclear: [],
      routeSummary: 'Steps block entry.',
    };
    const findingsByAudit = new Map([
      [
        blockingAudit.auditId,
        [
          {
            findingId: 'fnd_bank_steps',
            auditId: blockingAudit.auditId,
            type: 'steps' as const,
            start: '00:04',
            end: '00:09',
            severity: 'blocking' as const,
            description: 'Three concrete steps with no ramp.',
            confidence: 0.95,
            framePath: 'frames/bank.jpg',
            estimate: { quantity: 'step_count' as const, value: 3, unit: 'steps', basis: 'estimated' as const },
            alternativesSeen: false,
            contributorVerdict: 'confirmed' as const,
          },
        ],
      ],
    ]);

    const overriddenResult = evaluatePlaceForDiscovery({
      place: googleVerifiedBank,
      scenario: bankScenario,
      profile: createProfileFromPreset('manual_wheelchair', 'en'),
      searchCenter: PUNE_CENTER,
      verified: {
        entrances: [
          {
            entranceId: 'ent_bank_main',
            placeId: googleVerifiedBank.placeId,
            label: 'Main Gate',
            arrivalMode: 'auto',
            location: googleVerifiedBank.location,
            latestAuditId: blockingAudit.auditId,
            latestConfirmedAt: NOW.toISOString(),
          },
        ],
        audits: [blockingAudit],
        findingsByAudit,
      },
      retrievedAt: NOW.toISOString(),
    });
    expect(overriddenResult.classification).toBe('known_barrier');
    expect(overriddenResult.explanation).toContain('Trust the verified route video.');
  });

  it('recommends Assistance gracefully on empty results or API failures', async () => {
    const failFetch = vi.fn<typeof fetch>(async () => {
      throw new Error('Network down');
    });
    const res = await runScenarioDiscovery(
      storage,
      { query: 'Find banks with accessible parking', location: { lat: 28.61, lng: 77.2 } },
      { fetchImpl: failFetch, enableGemini: false, now: NOW },
    );
    expect(res.totalCandidates).toBe(0);
    expect(res.assistanceRecommended).toBe(true);
    expect(res.confirmedCount).toBe(0);
  });

  it('enforces Assistance Request consent, auth, lifecycle transitions, and audit history', async () => {
    const app = await buildServer({ dataDir: tmpDir, logger: false });

    // Register contributor via API so app's own repository instance recognizes the user
    const regRes = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        email: 'contrib@example.com',
        password: 'password123',
        displayName: 'Meera Contributor',
      },
    });
    expect(regRes.statusCode).toBe(201);
    const { token, user: contributor } = regRes.json() as {
      token: string;
      user: { uid: string; email: string; displayName: string };
    };

    // 1. Missing consent rejected with 400
    const noConsent = await app.inject({
      method: 'POST',
      url: '/api/assistance-requests',
      payload: {
        placeId: 'ChIJ_req_test',
        placeName: 'Hadapsar Bank',
        placeAddress: 'Hadapsar, Pune',
        placeLocation: { lat: 18.508, lng: 73.925 },
        profilePreset: 'manual_wheelchair',
        missingAttributes: ['accessible_parking'],
        consentGiven: false,
      },
    });
    expect(noConsent.statusCode).toBe(400);

    // 2. Valid create returns 201 with draft enquiry & initial history
    const createdRes = await app.inject({
      method: 'POST',
      url: '/api/assistance-requests',
      payload: {
        placeId: 'ChIJ_req_test',
        placeName: 'Hadapsar Bank',
        placeAddress: 'Hadapsar, Pune',
        placeLocation: { lat: 18.508, lng: 73.925 },
        profilePreset: 'manual_wheelchair',
        category: 'bank',
        missingAttributes: ['step_free_entrance', 'accessible_parking'],
        shareWithCommunity: true,
        consentGiven: true,
      },
    });
    expect(createdRes.statusCode).toBe(201);
    const reqObj = createdRes.json().request;
    expect(reqObj.status).toBe('requested');
    expect(reqObj.facilityEnquiryDraft).toContain('no email or call has been sent automatically');
    expect(reqObj.history).toHaveLength(1);

    // 3. Unauthenticated PATCH rejected with 401
    const unauthPatch = await app.inject({
      method: 'PATCH',
      url: `/api/assistance-requests/${reqObj.requestId}`,
      payload: { status: 'assigned' },
    });
    expect(unauthPatch.statusCode).toBe(401);

    // 4. Invalid lifecycle jump (requested -> resolved) rejected with 400
    const badJump = await app.inject({
      method: 'PATCH',
      url: `/api/assistance-requests/${reqObj.requestId}`,
      headers: { Authorization: `Bearer ${token}` },
      payload: { status: 'resolved' },
    });
    expect(badJump.statusCode).toBe(400);
    expect(badJump.json().code).toBe('INVALID_STATUS_TRANSITION');

    // 5. Full valid lifecycle: requested -> assigned -> evidence_submitted -> reviewed -> resolved
    const steps = ['assigned', 'evidence_submitted', 'reviewed', 'resolved'] as const;
    for (const status of steps) {
      const r = await app.inject({
        method: 'PATCH',
        url: `/api/assistance-requests/${reqObj.requestId}`,
        headers: { Authorization: `Bearer ${token}` },
        payload: { status, note: `Moved to ${status}`, assignToSelf: status === 'assigned' },
      });
      expect(r.statusCode).toBe(200);
      expect(r.json().request.status).toBe(status);
    }

    const finalGet = await app.inject({
      method: 'GET',
      url: `/api/assistance-requests/${reqObj.requestId}`,
    });
    expect(finalGet.statusCode).toBe(200);
    expect(finalGet.json().request.history).toHaveLength(5);
    expect(finalGet.json().request.assignedToUid).toBe(contributor.uid);

    await app.close();
  }, 15_000);
});
