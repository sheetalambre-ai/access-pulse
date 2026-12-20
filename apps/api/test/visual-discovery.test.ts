import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  VisualAccessDiscoveryResponseSchema,
  createProfileFromPreset,
  type Place,
} from '@accesspulse/shared';
import { buildServer } from '../src/server.js';
import { createStorageBundle, type StorageBundle } from '../src/storage/index.js';
import {
  clearPlacePhotoCache,
  resolveGooglePlacePhotoUri,
} from '../src/services/places-service.js';
import {
  buildVisualAccessDiscovery,
  clearPublicVideoCache,
  computeImageryAgeMonths,
  discoverPlacePhotos,
  discoverPublicWalkthroughVideos,
  discoverStreetViewMetadata,
} from '../src/services/visual-discovery-service.js';
import { analyzeArrivalSnapshot } from '../src/analysis/snapshot.js';

const UNAUDITED_PLACE: Place = {
  placeId: 'ChIJ_unaudited_visual_test',
  name: 'Magarpatta Dawakhana',
  formattedAddress: 'Magarpatta Road, Hadapsar, Pune, Maharashtra 411028',
  location: { lat: 18.515, lng: 73.927 },
  category: 'Medical Clinic',
  googleAccessibilityOptions: { wheelchairAccessibleEntrance: true },
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const FIXED_NOW = new Date('2026-12-20T06:00:00.000Z');

describe('Visual Access Discovery', () => {
  let tmpDir: string;
  let storage: StorageBundle;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'accesspulse-visual-'));
    process.env.STORAGE_MODE = 'local';
    process.env.DISABLE_LIVE_PLACES = 'true';
    storage = createStorageBundle({ dataDir: tmpDir });
    clearPlacePhotoCache();
    clearPublicVideoCache();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    delete process.env.DISABLE_LIVE_PLACES;
    delete process.env.DISABLE_LIVE_EXTERNAL;
    vi.restoreAllMocks();
  });

  it('computes imagery age in months accurately and never fabricates missing dates', () => {
    expect(computeImageryAgeMonths(undefined, FIXED_NOW)).toBeNull();
    expect(computeImageryAgeMonths('not-a-date', FIXED_NOW)).toBeNull();
    expect(computeImageryAgeMonths('2026-08', FIXED_NOW)).toBe(4);
    expect(computeImageryAgeMonths('2021-04', FIXED_NOW)).toBe(68);
  });

  it('handles missing Street View coverage (ZERO_RESULTS) with explicit provenance', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify({ status: 'ZERO_RESULTS' }), { status: 200 }),
    );
    const result = await discoverStreetViewMetadata(
      [{ label: 'Destination pin', location: UNAUDITED_PLACE.location }],
      { fetchImpl, apiKey: 'fake-test-key', now: FIXED_NOW, allowClientMapsFallback: false },
    );
    expect(result.status).toBe('no_coverage');
    expect(result.points[0]?.status).toBe('no_coverage');
    expect(result.points[0]?.panoId).toBeUndefined();
    expect(result.points[0]?.provenance.verificationStatus).toBe('external_unverified');
    expect(result.points[0]?.provenance.capturedAt).toBeUndefined();
  });

  it('marks REQUEST_DENIED Street View metadata as unavailable while preserving Maps JS fallback', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      new Response(
        JSON.stringify({ status: 'REQUEST_DENIED', error_message: 'API not activated' }),
        { status: 200 },
      ),
    );
    const result = await discoverStreetViewMetadata(
      [{ label: 'Destination pin', location: UNAUDITED_PLACE.location }],
      { fetchImpl, apiKey: 'fake-test-key', now: FIXED_NOW, allowClientMapsFallback: true },
    );
    expect(result.status).toBe('unavailable');
    expect(result.allowClientMapsFallback).toBe(true);
    expect(result.points[0]?.status).toBe('api_not_enabled');
  });

  it('flags outdated Street View imagery (> 24 months) and distinguishes recent imagery', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async (url) => {
      const u = String(url);
      if (u.includes('18.515')) {
        return new Response(
          JSON.stringify({
            status: 'OK',
            pano_id: 'pano_old_123',
            date: '2021-04',
            copyright: '© Google',
            location: { lat: 18.5151, lng: 73.9271 },
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          status: 'OK',
          pano_id: 'pano_new_456',
          date: '2026-08',
          copyright: '© Google',
          location: { lat: 18.516, lng: 73.928 },
        }),
        { status: 200 },
      );
    });

    const result = await discoverStreetViewMetadata(
      [
        { label: 'Main road', location: { lat: 18.515, lng: 73.927 } },
        { label: 'Side gate', location: { lat: 18.516, lng: 73.928 } },
      ],
      { fetchImpl, apiKey: 'fake-test-key', now: FIXED_NOW },
    );

    expect(result.status).toBe('available');
    expect(result.points).toHaveLength(2);
    expect(result.points[0]?.isOutdated).toBe(true);
    expect(result.points[0]?.monthsOld).toBe(68);
    expect(result.points[0]?.imageryDate).toBe('2021-04');
    expect(result.points[1]?.isOutdated).toBe(false);
    expect(result.points[1]?.monthsOld).toBe(4);
    expect(result.points[0]?.provenance.limitations.some((l) => l.includes('24 months'))).toBe(true);
  });

  it('handles missing and populated Google Places photos with mandatory attributions', async () => {
    const emptyFetch = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify({ id: UNAUDITED_PLACE.placeId }), { status: 200 }),
    );
    const emptyRes = await discoverPlacePhotos(UNAUDITED_PLACE.placeId, {
      fetchImpl: emptyFetch,
      now: FIXED_NOW,
    });
    expect(emptyRes.status).toBe('no_coverage');
    expect(emptyRes.items).toHaveLength(0);

    const validName = `places/${UNAUDITED_PLACE.placeId}/photos/AXCi2Q_valid_photo_01`;
    const photoFetch = vi.fn<typeof fetch>(async () =>
      new Response(
        JSON.stringify({
          id: UNAUDITED_PLACE.placeId,
          googleMapsUri: 'https://maps.google.com/?cid=123',
          photos: [
            {
              name: validName,
              widthPx: 1200,
              heightPx: 900,
              authorAttributions: [
                {
                  displayName: 'Asha Kulkarni',
                  uri: 'https://maps.google.com/maps/contrib/999',
                },
              ],
              googleMapsUri: 'https://maps.google.com/maps/place/test',
            },
            {
              name: 'https://evil.example/ssrf.jpg',
              widthPx: 100,
              heightPx: 100,
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const res = await discoverPlacePhotos(UNAUDITED_PLACE.placeId, {
      fetchImpl: photoFetch,
      now: FIXED_NOW,
    });
    expect(res.status).toBe('available');
    expect(res.items).toHaveLength(1);
    expect(res.items[0]?.proxyUrl).toBe(
      `/api/places/photo?name=${encodeURIComponent(validName)}&maxWidthPx=800`,
    );
    expect(res.items[0]?.provenance.attributions[0]?.displayName).toBe('Asha Kulkarni');
    expect(res.items[0]?.provenance.verificationStatus).toBe('external_unverified');
    expect(res.items[0]?.provenance.capturedAt).toBeUndefined();
  });

  it('rejects SSRF / invalid photo names in resolveGooglePlacePhotoUri and GET /api/places/photo', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    expect(await resolveGooglePlacePhotoUri('../secrets/key', 800, { fetchImpl })).toBeNull();
    expect(await resolveGooglePlacePhotoUri('https://example.com/x.jpg', 800, { fetchImpl })).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();

    const app = await buildServer({ dataDir: tmpDir, serveStatic: false });
    const badRes = await app.inject({
      method: 'GET',
      url: '/api/places/photo?name=../../etc/passwd',
    });
    expect(badRes.statusCode).toBe(400);
    expect(badRes.json().code).toBe('INVALID_PHOTO_NAME');
    await app.close();
  }, 15_000);

  it('degrades gracefully when YouTube Data API v3 is unconfigured or returns 403', async () => {
    const noKey = await discoverPublicWalkthroughVideos(UNAUDITED_PLACE, {
      apiKey: '',
      now: FIXED_NOW,
    });
    expect(noKey.status).toBe('unavailable');
    expect(noKey.items).toHaveLength(0);

    const deniedFetch = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify({ error: { message: 'Permission denied' } }), { status: 403 }),
    );
    const denied = await discoverPublicWalkthroughVideos(UNAUDITED_PLACE, {
      fetchImpl: deniedFetch,
      apiKey: 'fake-yt-key',
      now: FIXED_NOW,
    });
    expect(denied.status).toBe('unavailable');
    expect(denied.items).toHaveLength(0);
  });

  it('returns permitted youtube-nocookie embeds and channel attribution when YouTube API succeeds', async () => {
    const ytFetch = vi.fn<typeof fetch>(async () =>
      new Response(
        JSON.stringify({
          items: [
            {
              id: { videoId: 'dQw4w9WgXcQ' },
              snippet: {
                title: 'Magarpatta Clinic Entrance Tour',
                channelTitle: 'Pune Civic Tours',
                channelId: 'UC123456789',
                publishedAt: '2026-09-10T12:00:00Z',
                thumbnails: { high: { url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg' } },
              },
            },
            {
              id: { videoId: 'invalid-id' },
              snippet: { title: 'Should be filtered out' },
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const res = await discoverPublicWalkthroughVideos(UNAUDITED_PLACE, {
      fetchImpl: ytFetch,
      apiKey: 'fake-yt-key',
      now: FIXED_NOW,
    });
    expect(res.status).toBe('available');
    expect(res.items).toHaveLength(1);
    expect(res.items[0]?.embedUrl).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(res.items[0]?.watchUrl).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(res.items[0]?.channelTitle).toBe('Pune Civic Tours');
    expect(res.items[0]?.publishedAt).toBe('2026-09-10T12:00:00Z');
    expect(res.items[0]?.provenance.verificationStatus).toBe('external_unverified');
  });

  it('builds a schema-valid VisualAccessDiscoveryResponse with deterministic safety disclaimer', async () => {
    const payload = await buildVisualAccessDiscovery(
      { place: UNAUDITED_PLACE, hasVerifiedAudit: false },
      { mapsApiKey: '', youtubeApiKey: '', allowClientMapsFallback: false, now: FIXED_NOW },
    );
    const parsed = VisualAccessDiscoveryResponseSchema.safeParse(payload);
    expect(parsed.success).toBe(true);
    expect(payload.hasVerifiedAudit).toBe(false);
    expect(payload.cameraAssist.recommended).toBe(true);
    expect(payload.safetyDisclaimer).toContain('cannot verify a complete route');
  });

  it('preserves observation-only provenance on Camera Assist fallback', async () => {
    const modelsMod = await import('../src/config/models.js');
    vi.spyOn(modelsMod, 'hasGeminiApiKey').mockReturnValue(false);
    const res = await analyzeArrivalSnapshot({
      imageBuffer: Buffer.from('fake-jpeg-bytes'),
      mimeType: 'image/jpeg',
      language: 'en',
      profile: createProfileFromPreset('manual_wheelchair', 'en'),
    });
    expect(res.modelId).toBe('unavailable');
    expect(res.provenance.sourceType).toBe('user_camera_assist');
    expect(res.provenance.verificationStatus).toBe('external_unverified');
    expect(res.limitations.some((l) => l.includes('Single-photo visual observation'))).toBe(true);
    expect(res.visibleFeatures.every((f) => f.isMeasurement === false)).toBe(true);
  });

  it('keeps deterministic summary verdict unknown after querying visual discovery for an unaudited place', async () => {
    await storage.repo.upsertPlace(UNAUDITED_PLACE);
    const app = await buildServer({ dataDir: tmpDir, serveStatic: false });

    const vdRes = await app.inject({
      method: 'GET',
      url: `/api/places/${UNAUDITED_PLACE.placeId}/visual-discovery`,
    });
    expect(vdRes.statusCode).toBe(200);
    const vdJson = vdRes.json();
    expect(VisualAccessDiscoveryResponseSchema.safeParse(vdJson).success).toBe(true);

    const summaryRes = await app.inject({
      method: 'GET',
      url: `/api/places/${UNAUDITED_PLACE.placeId}/summary`,
    });
    expect(summaryRes.statusCode).toBe(200);
    const summaryJson = summaryRes.json();
    // Google Places wheelchair entrance acts as verified baseline when no route video exists yet,
    // while querying visual discovery never fabricates an audited entrance record.
    expect(summaryJson.overallVerdict.status).toBe('unknown');
    expect(summaryJson.overallVerdict.oneLineReason).toContain('No verified entrance audit available');
    expect(summaryJson.entrances).toHaveLength(0);

    await app.close();
  }, 15_000);

  it('filters irrelevant YouTube videos, ranks entrance_focused above general_tour, and flags outdated content', async () => {
    const ytFetch = vi.fn<typeof fetch>(async () =>
      new Response(
        JSON.stringify({
          items: [
            {
              id: { videoId: 'aaaaaaaaaaa' },
              snippet: {
                title: 'Best Biryani Recipe in Pune 2026',
                description: 'Cooking vlog totally unrelated to any clinic.',
                channelTitle: 'Foodie Hub',
                publishedAt: '2026-10-01T00:00:00Z',
              },
            },
            {
              id: { videoId: 'bbbbbbbbbbb' },
              snippet: {
                title: 'Magarpatta Dawakhana Full Building Tour',
                description: 'Inside campus overview vlog.',
                channelTitle: 'City Explorer',
                publishedAt: '2021-01-15T00:00:00Z', // > 36 months old!
              },
            },
            {
              id: { videoId: 'ccccccccccc' },
              snippet: {
                title: 'Magarpatta Dawakhana Wheelchair Ramp & Entrance Walkthrough',
                description: 'Shows the Pune OPD gate, ramp slope, and doorway step-free approach.',
                channelTitle: 'Accessible Pune',
                publishedAt: '2026-08-10T00:00:00Z',
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const res = await discoverPublicWalkthroughVideos(UNAUDITED_PLACE, {
      fetchImpl: ytFetch,
      apiKey: 'fake-yt-key',
      now: FIXED_NOW,
    });

    expect(res.status).toBe('available');
    expect(res.filteredOutCount).toBe(1);
    expect(res.items).toHaveLength(2);
    // Entrance/accessibility video ranked FIRST
    expect(res.items[0]?.videoId).toBe('ccccccccccc');
    expect(res.items[0]?.relevanceTier).toBe('entrance_focused');
    expect(res.items[0]?.isOutdated).toBe(false);
    expect(res.items[0]?.provenance.provenanceClass).toBe('EXTERNAL_YOUTUBE_VIDEO');
    // General tour ranked SECOND with explicit caveat AND outdated warning
    expect(res.items[1]?.videoId).toBe('bbbbbbbbbbb');
    expect(res.items[1]?.relevanceTier).toBe('general_tour');
    expect(res.items[1]?.isOutdated).toBe(true);
    expect((res.items[1]?.ageMonths ?? 0)).toBeGreaterThan(36);
    expect(
      res.items[1]?.provenance.limitations.some((l) => l.includes('never assume this proves entrance accessibility')),
    ).toBe(true);
    expect(
      res.items[1]?.provenance.limitations.some((l) => l.includes('Published over 36 months ago')),
    ).toBe(true);
  });

  it('returns no_coverage when YouTube API returns empty list or only irrelevant videos', async () => {
    const emptyFetch = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify({ items: [] }), { status: 200 }),
    );
    const emptyRes = await discoverPublicWalkthroughVideos(UNAUDITED_PLACE, {
      fetchImpl: emptyFetch,
      apiKey: 'fake-yt-key',
      now: FIXED_NOW,
    });
    expect(emptyRes.status).toBe('no_coverage');
    expect(emptyRes.items).toHaveLength(0);

    const offTopicFetch = vi.fn<typeof fetch>(async () =>
      new Response(
        JSON.stringify({
          items: [
            {
              id: { videoId: 'ddddddddddd' },
              snippet: {
                title: 'Cricket Match Highlights',
                description: 'Unrelated sports clip',
                channelTitle: 'Sports TV',
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const offTopicRes = await discoverPublicWalkthroughVideos(UNAUDITED_PLACE, {
      fetchImpl: offTopicFetch,
      apiKey: 'fake-yt-key',
      now: FIXED_NOW,
    });
    expect(offTopicRes.status).toBe('no_coverage');
    expect(offTopicRes.items).toHaveLength(0);
    expect(offTopicRes.filteredOutCount).toBe(1);
  });

  it('handles YouTube 500/network errors and Street View 503/network errors gracefully', async () => {
    const yt500 = vi.fn<typeof fetch>(async () => new Response('Server error', { status: 500 }));
    const r500 = await discoverPublicWalkthroughVideos(UNAUDITED_PLACE, {
      fetchImpl: yt500,
      apiKey: 'fake-yt-key',
      now: FIXED_NOW,
    });
    expect(r500.status).toBe('error');
    expect(r500.items).toHaveLength(0);

    const ytNet = vi.fn<typeof fetch>(async () => {
      throw new Error('ECONNRESET');
    });
    const rNet = await discoverPublicWalkthroughVideos(UNAUDITED_PLACE, {
      fetchImpl: ytNet,
      apiKey: 'fake-yt-key',
      now: FIXED_NOW,
    });
    expect(rNet.status).toBe('error');

    const svFail = vi.fn<typeof fetch>(async () => new Response('Service down', { status: 503 }));
    const svRes = await discoverStreetViewMetadata(
      [{ label: 'Gate', location: UNAUDITED_PLACE.location }],
      { fetchImpl: svFail, apiKey: 'fake-maps-key', now: FIXED_NOW },
    );
    expect(svRes.status).toBe('error');
    expect(svRes.points[0]?.provenance.provenanceClass).toBe('STREET_VIEW_IMAGERY');
  });

  it('enforces 6-class evidence provenance isolation and keeps unaudited place with no Google flags strictly unknown', async () => {
    const barePlace: Place = {
      placeId: 'ChIJ_bare_unknown_place',
      name: 'Silent Corner Clinic',
      formattedAddress: 'Baner, Pune, Maharashtra 411045',
      location: { lat: 18.559, lng: 73.786 },
      googleAccessibilityOptions: {},
      updatedAt: '2026-12-01T00:00:00.000Z',
    };
    await storage.repo.upsertPlace(barePlace);

    const discovery = await buildVisualAccessDiscovery(
      {
        place: barePlace,
        hasVerifiedAudit: false,
        googleSupplement: null,
      },
      {
        fetchImpl: vi.fn<typeof fetch>(async (url) => {
          const u = String(url);
          if (u.includes('streetview/metadata')) {
            return new Response(
              JSON.stringify({
                status: 'OK',
                pano_id: 'pano_iso_1',
                date: '2023-01', // outdated > 24 months
                copyright: '© Google',
                location: { lat: 18.5591, lng: 73.7861 },
              }),
              { status: 200 },
            );
          }
          if (u.includes('youtube/v3/search')) {
            return new Response(
              JSON.stringify({
                items: [
                  {
                    id: { videoId: 'eeeeeeeeeee' },
                    snippet: {
                      title: 'Silent Corner Clinic Entrance Walkthrough',
                      channelTitle: 'Local Guide',
                      publishedAt: '2026-11-01T00:00:00Z',
                    },
                  },
                ],
              }),
              { status: 200 },
            );
          }
          return new Response(JSON.stringify({ id: barePlace.placeId, photos: [] }), { status: 200 });
        }),
        mapsApiKey: 'fake-maps-key',
        youtubeApiKey: 'fake-yt-key',
        now: FIXED_NOW,
      },
    );

    expect(VisualAccessDiscoveryResponseSchema.safeParse(discovery).success).toBe(true);
    expect(discovery.placesInfo?.provenanceClass).toBe('UNKNOWN');
    expect(discovery.streetView.points[0]?.provenance.provenanceClass).toBe('STREET_VIEW_IMAGERY');
    expect(discovery.streetView.points[0]?.isOutdated).toBe(true);
    expect(discovery.publicVideos.items[0]?.provenance.provenanceClass).toBe('EXTERNAL_YOUTUBE_VIDEO');

    // Verify no audit or entrance was fabricated in storage
    expect(await storage.repo.listEntrancesByPlace(barePlace.placeId)).toHaveLength(0);
    const app = await buildServer({ dataDir: tmpDir, serveStatic: false });
    const summaryRes = await app.inject({
      method: 'GET',
      url: `/api/places/${barePlace.placeId}/summary`,
    });
    expect(summaryRes.statusCode).toBe(200);
    expect(summaryRes.json().overallVerdict.status).toBe('unknown');
    await app.close();
  }, 15_000);
});
