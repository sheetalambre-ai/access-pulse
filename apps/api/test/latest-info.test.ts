import { describe, expect, it, vi } from 'vitest';
import {
  createProfileFromPreset,
  type AccessPulseCheckIn,
  type Audit,
  type EntranceSummaryCard,
  type Place,
} from '@accesspulse/shared';
import {
  buildLatestAvailableInformation,
  fetchGroundedPublicWebInfo,
} from '../src/services/latest-info-service.js';
import { fetchGooglePlaceSupplement } from '../src/services/places-service.js';

const NOW = new Date('2026-12-20T01:57:00.000Z'); // 20 December 2026, 7:27 AM IST
const PROFILE = createProfileFromPreset('manual_wheelchair', 'en');

function basePlace(overrides: Partial<Place> = {}): Place {
  return {
    placeId: 'ChIJ_test_place_1',
    name: 'Test Civic Hall',
    formattedAddress: 'JM Road, Pune, Maharashtra',
    location: { lat: 18.52, lng: 73.84 },
    googleAccessibilityOptions: {},
    updatedAt: NOW.toISOString(),
    ...overrides,
  };
}

function makeEntranceCard(
  status: 'usable' | 'usable_with_help' | 'not_usable' | 'unknown',
  opts?: { recordedAt?: string; auditId?: string; label?: string },
): EntranceSummaryCard {
  return {
    entrance: {
      entranceId: `ent_${status}`,
      placeId: 'ChIJ_test_place_1',
      label: opts?.label ?? 'Main Gate',
      arrivalMode: 'auto',
      ...(opts?.auditId ? { latestAuditId: opts.auditId } : {}),
      ...(opts?.recordedAt ? { latestConfirmedAt: opts.recordedAt } : {}),
    },
    verdict: {
      status,
      oneLineReason: status === 'not_usable' ? 'Three concrete steps.' : 'Verified ramp entry.',
      decidingFindings: [],
      isStale: false,
      daysSinceChecked: opts?.recordedAt ? 95 : null,
      checkedAt: opts?.recordedAt ?? null,
    },
    findingCount: status === 'not_usable' ? 1 : 0,
    positiveCount: status === 'usable' ? 1 : 0,
    topFindings: [],
    ...(opts?.auditId ? { auditId: opts.auditId } : {}),
    ...(opts?.recordedAt ? { recordedAt: opts.recordedAt } : {}),
    hasVideo: Boolean(opts?.auditId),
  };
}

function makeAudit(recordedAt: string, auditId = 'aud_1'): Audit {
  return {
    auditId,
    placeId: 'ChIJ_test_place_1',
    entranceId: 'ent_usable',
    contributorUid: 'u1',
    recordedAt,
    modelId: 'test',
    status: 'confirmed',
    routeSummary: 'Level entry via east ramp.',
    segments: [],
    positives: [],
    unclear: [],
    createdAt: recordedAt,
  };
}

describe('Provenance-aware Latest Available Information (all 9 required scenarios)', () => {
  it('1. No data available -> explicit unknown state with zero fabricated timestamps', () => {
    const info = buildLatestAvailableInformation({
      place: basePlace(),
      entrances: [],
      now: NOW,
    });
    expect(info.hasVerifiedAudit).toBe(false);
    expect(info.hasRecentPulse).toBe(false);
    expect(info.primarySourceType).toBe('unknown');
    expect(info.headline).toBe('No verified entrance audit available');
    expect(info.safetyNotice).toBe('No verified entrance audit available. External attributes and missing Pulse reports cannot confirm that the full drop-off-to-door route is accessible.');
    expect(info.freshnessSummary).toBe('No recent updates');
    expect(info.items).toEqual([]);
    expect(info.retrievedAt).toBe(NOW.toISOString());
  });

  it('2. Google Places accessibility + navigationPoints available -> external_unverified, never overrides verdict', () => {
    const info = buildLatestAvailableInformation({
      place: basePlace({
        googleAccessibilityOptions: {
          wheelchairAccessibleEntrance: true,
          wheelchairAccessibleParking: true,
        },
      }),
      entrances: [],
      googleSupplement: {
        businessStatus: 'OPERATIONAL',
        openNow: true,
        navigationPoints: [{ location: { lat: 18.5202, lng: 73.8404 } }],
        googleMapsUri: 'https://maps.google.com/?cid=123',
        retrievedAt: NOW.toISOString(),
      },
      now: NOW,
    });

    expect(info.hasVerifiedAudit).toBe(false);
    expect(info.primarySourceType).toBe('google_places');
    expect(info.recommendedDropOffPoint).toEqual({ lat: 18.5202, lng: 73.8404 });
    expect(info.dropOffSourceType).toBe('google_places');
    const gp = info.items.find((i) => i.sourceType === 'google_places')!;
    expect(gp.verificationStatus).toBe('external_unverified');
    expect(gp.summary).toContain('Google Places lists a wheelchair-accessible entrance');
    expect(gp.summary).toContain('not independently verified');
    expect(gp.observedAt).toBeUndefined();
    expect(gp.publishedAt).toBeUndefined();
    expect(gp.retrievedAt).toBe(NOW.toISOString());
    expect(gp.sourceUrl).toBe('https://maps.google.com/?cid=123');
    expect(PROFILE.preset).toBe('manual_wheelchair');
  });

  it('3. Google Places returns no accessibility attributes -> stays unknown, never invents access', () => {
    const info = buildLatestAvailableInformation({
      place: basePlace({ googleAccessibilityOptions: {} }),
      entrances: [],
      googleSupplement: {
        businessStatus: 'OPERATIONAL',
        retrievedAt: NOW.toISOString(),
      },
      now: NOW,
    });

    expect(info.primarySourceType).toBe('unknown');
    expect(info.hasVerifiedAudit).toBe(false);
    const gp = info.items.find((i) => i.sourceType === 'google_places')!;
    expect(gp.verificationStatus).toBe('unknown');
    expect(gp.summary).toContain('no accessibility attributes');
  });

  it('4. Old verified audit (> 90 days) with no recent Pulse -> older_information + No recent updates', () => {
    const oldIso = '2026-08-01T10:00:00.000Z';
    const info = buildLatestAvailableInformation({
      place: basePlace(),
      entrances: [makeEntranceCard('usable', { auditId: 'aud_old', recordedAt: oldIso })],
      audits: [{ audit: makeAudit(oldIso, 'aud_old'), entranceLabel: 'East Ramp', confirmedAt: oldIso }],
      pulses: [],
      now: NOW,
    });

    expect(info.hasVerifiedAudit).toBe(true);
    expect(info.hasRecentPulse).toBe(false);
    expect(info.primarySourceType).toBe('verified_audit');
    expect(info.freshnessSummary).toBe('Older information');
    expect(info.safetyNotice).toContain('No recent community updates');
    expect(info.items[0]?.freshnessLabel).toBe('older_information');
    expect(info.items[0]?.observedAt).toBe(oldIso);
    expect(info.items[0]?.reviewedAt).toBe(oldIso);
  });

  it('5. Recent blocked Pulse over older positive audit -> both retained + conflictNotice raised', () => {
    const oldIso = '2026-08-01T10:00:00.000Z';
    const pulse: AccessPulseCheckIn = {
      pulseId: 'pulse_1',
      placeId: 'ChIJ_test_place_1',
      entranceId: 'ent_usable',
      status: 'blocked_temporarily',
      note: 'Delivery van blocking ramp',
      reporterRole: 'community',
      createdAt: '2026-12-20T01:30:00.000Z',
      expiresAt: '2026-12-20T07:30:00.000Z',
    };

    const info = buildLatestAvailableInformation({
      place: basePlace(),
      entrances: [makeEntranceCard('usable', { auditId: 'aud_old', recordedAt: oldIso })],
      audits: [{ audit: makeAudit(oldIso, 'aud_old'), entranceLabel: 'East Ramp', confirmedAt: oldIso }],
      pulses: [pulse],
      now: NOW,
    });

    expect(info.hasVerifiedAudit).toBe(true);
    expect(info.hasRecentPulse).toBe(true);
    expect(info.items[0]?.sourceType).toBe('verified_audit');
    expect(info.items[1]?.sourceType).toBe('community_pulse');
    expect(info.items[1]?.conflictsWithVerified).toBe(true);
    expect(info.conflictNotice).toContain('Temporarily blocked');
  });

  it('6. External source unavailable -> Places & Gemini Search fail gracefully without throwing', async () => {
    const failingFetch = vi.fn().mockRejectedValue(new Error('HTTP 503 Service Unavailable'));
    const supp = await fetchGooglePlaceSupplement('ChIJ_real_id', {
      fetchImpl: failingFetch as unknown as typeof fetch,
      now: NOW,
    });
    expect(supp).toBeNull();

    const failingGemini = {
      models: {
        generateContent: vi.fn().mockRejectedValue(new Error('Quota exceeded')),
      },
    };
    const web = await fetchGroundedPublicWebInfo(basePlace(), {
      client: failingGemini as never,
      now: NOW,
    });
    expect(web).toBeNull();
  });

  it('7. Missing publication timestamps on grounded web source -> publishedAt stays undefined', async () => {
    const mockGemini = {
      models: {
        generateContent: vi.fn().mockResolvedValue({
          text: 'Civic notice mentions temporary elevator maintenance at main block.',
          candidates: [
            {
              groundingMetadata: {
                groundingChunks: [
                  {
                    web: {
                      uri: 'https://pmc.gov.in/accessibility-notice',
                      title: 'PMC Civic Notice',
                      // No publishedDate provided!
                    },
                  },
                ],
              },
            },
          ],
        }),
      },
    };

    const web = await fetchGroundedPublicWebInfo(basePlace(), {
      client: mockGemini as never,
      now: NOW,
    });
    expect(web).not.toBeNull();
    expect(web!.sourceType).toBe('public_web');
    expect(web!.verificationStatus).toBe('external_unverified');
    expect(web!.sourceUrl).toBe('https://pmc.gov.in/accessibility-notice');
    expect(web!.publishedAt).toBeUndefined();
    expect(web!.retrievedAt).toBe(NOW.toISOString());
  });

  it('8. Expired community updates -> ignored cleanly, hasRecentPulse is false', () => {
    const expired: AccessPulseCheckIn = {
      pulseId: 'pulse_expired',
      placeId: 'ChIJ_test_place_1',
      entranceId: 'ent_usable',
      status: 'blocked_temporarily',
      note: 'Old blockage from yesterday',
      reporterRole: 'community',
      createdAt: '2026-12-18T10:00:00.000Z',
      expiresAt: '2026-12-18T16:00:00.000Z', // Expired before NOW
    };

    const info = buildLatestAvailableInformation({
      place: basePlace(),
      entrances: [],
      pulses: [expired],
      now: NOW,
    });

    expect(info.hasRecentPulse).toBe(false);
    expect(info.freshnessSummary).toBe('No recent updates');
    expect(info.items.some((i) => i.sourceType === 'community_pulse')).toBe(false);
    expect(info.conflictNotice).toBeUndefined();
  });

  it('9. Conflicting external Google Places (true) vs verified blocked (not_usable) -> verified wins + conflict flagged', () => {
    const obsIso = '2026-12-10T10:00:00.000Z';
    const info = buildLatestAvailableInformation({
      place: basePlace({
        googleAccessibilityOptions: { wheelchairAccessibleEntrance: true },
      }),
      entrances: [makeEntranceCard('not_usable', { auditId: 'aud_blk', recordedAt: obsIso })],
      audits: [{ audit: makeAudit(obsIso, 'aud_blk'), entranceLabel: 'Main Gate', confirmedAt: obsIso }],
      now: NOW,
    });

    expect(info.primarySourceType).toBe('verified_audit');
    expect(info.conflictNotice).toContain('Google Places lists a wheelchair-accessible entrance');
    const gp = info.items.find((i) => i.sourceType === 'google_places')!;
    expect(gp.conflictsWithVerified).toBe(true);
    expect(gp.verificationStatus).toBe('external_unverified');
  });
});
