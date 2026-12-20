import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createProfileFromPreset, type AccessPulseCheckIn, type Audit, type Entrance, type Finding, type Place, type RemediationCase } from '@accesspulse/shared';
import type { Firestore } from '@google-cloud/firestore';
import type { Storage } from '@google-cloud/storage';
import { env } from '../src/config/env.js';
import { LocalJsonRepository } from '../src/storage/local-repository.js';
import { LocalDiskMediaStorage } from '../src/storage/local-media.js';
import { FirestoreRepository } from '../src/storage/firestore-repository.js';
import { GcsMediaStorage } from '../src/storage/gcs-media.js';
import type { StorageBundle } from '../src/storage/types.js';
import { searchPlacesWithBaseline } from '../src/services/places-service.js';
import { LIVE_VOICE_TOOLS, mintLiveEphemeralToken } from '../src/services/live-token.js';
import { ensureWavBuffer, synthesizeSpeech, clearMemoryTtsCache } from '../src/services/tts-service.js';
import { clearLocalizeCache } from '../src/services/localize.js';
import { handleAskFallback } from '../src/services/ask-fallback.js';
import { ServiceError } from '../src/services/errors.js';
import { PULSE_TTL_MS, summarizeActivePulses } from '../src/services/pulse-service.js';
import { createRateLimiter } from '../src/services/rate-limit.js';

describe('AccessPulse Agent B services & storage adapters', () => {
  let tmpDataDir: string;
  let tmpUploadsDir: string;
  let storage: StorageBundle;
  let savedMapsKey: string;
  let savedGeminiKey: string;

  beforeEach(() => {
    savedMapsKey = env.GOOGLE_MAPS_API_KEY;
    savedGeminiKey = env.GEMINI_API_KEY;
    // Isolate unit tests from live .env API keys by default
    (env as { GOOGLE_MAPS_API_KEY: string }).GOOGLE_MAPS_API_KEY = '';
    (env as { GEMINI_API_KEY: string }).GEMINI_API_KEY = '';
    tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'accesspulse-svc-data-'));
    tmpUploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'accesspulse-svc-media-'));
    storage = {
      mode: 'local',
      repo: new LocalJsonRepository(tmpDataDir),
      media: new LocalDiskMediaStorage(tmpUploadsDir),
    };
  });

  afterEach(() => {
    (env as { GOOGLE_MAPS_API_KEY: string }).GOOGLE_MAPS_API_KEY = savedMapsKey;
    (env as { GEMINI_API_KEY: string }).GEMINI_API_KEY = savedGeminiKey;
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
    fs.rmSync(tmpUploadsDir, { recursive: true, force: true });
  });

  describe('places-service', () => {
    it('merges Google Places API (New) results, deduplicates, and prioritizes audited local places', async () => {
      (env as { GOOGLE_MAPS_API_KEY: string }).GOOGLE_MAPS_API_KEY = 'test-maps-key';
      const fetchMock = vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          places: [
            {
              id: 'google_dup',
              displayName: { text: 'Ruby Hall Clinic, Sassoon Road' },
              formattedAddress: '40 Sassoon Rd',
              location: { latitude: 18.53, longitude: 73.87 },
              accessibilityOptions: { wheelchairAccessibleEntrance: true },
            },
            {
              id: 'google_new_1',
              displayName: { text: 'Sassoon General Hospital' },
              formattedAddress: 'Near Pune Station, Pune',
              location: { latitude: 18.526, longitude: 73.871 },
              primaryTypeDisplayName: { text: 'Hospital' },
              accessibilityOptions: {
                wheelchairAccessibleEntrance: true,
                wheelchairAccessibleParking: false,
              },
            },
          ],
        }),
      })) as unknown as typeof fetch;

      const results = await searchPlacesWithBaseline(storage.repo, {
        q: 'hospital',
        lat: 18.53,
        lng: 73.87,
        fetchImpl: fetchMock,
      });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      // Seeded Ruby Hall (with confirmed audit) comes before Google result
      expect(results[0]?.placeId).toBe('place_ruby_hall_pune');
      const sassoon = results.find((p) => p.placeId === 'google_new_1');
      expect(sassoon).toBeDefined();
      expect(sassoon?.googleAccessibilityOptions.wheelchairAccessibleEntrance).toBe(true);
      expect(sassoon?.googleAccessibilityOptions.wheelchairAccessibleParking).toBe(false);
      // Duplicate by name should not be included
      expect(results.some((p) => p.placeId === 'google_dup')).toBe(false);
    });

    it('gracefully falls back to local places if Google Places API fails', async () => {
      (env as { GOOGLE_MAPS_API_KEY: string }).GOOGLE_MAPS_API_KEY = 'test-maps-key';
      const fetchMock = vi.fn(async () => ({
        ok: false,
        status: 500,
        json: async () => ({}),
      })) as unknown as typeof fetch;

      const warn = vi.fn();
      const results = await searchPlacesWithBaseline(storage.repo, {
        q: 'ruby',
        fetchImpl: fetchMock,
        logger: { warn },
      });

      expect(results).toHaveLength(1);
      expect(results[0]?.placeId).toBe('place_ruby_hall_pune');
      expect(warn).toHaveBeenCalledTimes(1);
    });
  });

  describe('live-token', () => {
    it('mints ephemeral token with 5 tools (including get_live_pulse) and localized system instruction', async () => {
      const createMock = vi.fn(async () => ({ name: 'auth_tokens/ephemeral_test_123' }));
      const result = await mintLiveEphemeralToken(
        {
          language: 'mr',
          profile: createProfileFromPreset('blind_cane', 'mr'),
          placeId: 'place_ruby_hall_pune',
        },
        {
          client: { authTokens: { create: createMock } } as never,
          now: new Date('2026-12-19T08:00:00Z'),
        },
      );

      expect(result.token).toBe('auth_tokens/ephemeral_test_123');
      expect(result.tools).toHaveLength(6);
      expect(result.tools.map((t) => t.name)).toEqual([
        'find_place',
        'get_place_summary',
        'get_entrance_details',
        'get_finding',
        'get_live_pulse',
        'discover_accessible_places',
      ]);
      expect(LIVE_VOICE_TOOLS).toHaveLength(6);
      expect(result.systemInstruction).toContain('Marathi');
      expect(result.systemInstruction).toContain('place_ruby_hall_pune');
      expect(result.expiresAt).toBe('2026-12-19T08:30:00.000Z');
      expect(createMock).toHaveBeenCalledTimes(1);
    });

    it('throws 503 ServiceError when GEMINI_API_KEY is missing', async () => {
      (env as { GEMINI_API_KEY: string }).GEMINI_API_KEY = '';
      await expect(
        mintLiveEphemeralToken({
          language: 'en',
          profile: createProfileFromPreset('manual_wheelchair', 'en'),
        }),
      ).rejects.toMatchObject({ statusCode: 503, code: 'GEMINI_KEY_MISSING' });
    });
  });

  describe('tts-service', () => {
    it('wraps raw PCM in a valid RIFF/WAVE header and preserves existing WAV headers', () => {
      const pcm = Buffer.alloc(4800, 0);
      const wrapped = ensureWavBuffer(pcm, 'audio/L16;rate=24000');
      expect(wrapped.subarray(0, 4).toString('ascii')).toBe('RIFF');
      expect(wrapped.subarray(8, 12).toString('ascii')).toBe('WAVE');
      expect(wrapped.length).toBe(44 + pcm.length);
      expect(wrapped.readUInt32LE(24)).toBe(24000);

      const alreadyWav = ensureWavBuffer(wrapped, 'audio/wav');
      expect(alreadyWav.equals(wrapped)).toBe(true);
    });

    it('caches synthesized audio at tts-cache/{sha256}.wav across repeated calls', async () => {
      const pcm = Buffer.alloc(2400, 1);
      const generateContent = vi.fn(async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  inlineData: {
                    data: pcm.toString('base64'),
                    mimeType: 'audio/L16;rate=24000',
                  },
                },
              ],
            },
          },
        ],
      }));

      const fakeClient = { models: { generateContent } } as never;

      const first = await synthesizeSpeech(
        { text: 'Gate 2 has a gentle ramp.', language: 'en', speechRate: 1.0 },
        storage,
        { client: fakeClient },
      );
      expect(first.cached).toBe(false);
      expect(first.audioBuffer.subarray(0, 4).toString('ascii')).toBe('RIFF');
      expect(generateContent).toHaveBeenCalledTimes(1);
      const sentReq = (generateContent.mock.calls[0] as unknown as Array<{ contents: string }>)[0]!;
      expect(sentReq.contents).toBe('Gate 2 has a gentle ramp.');
      expect(sentReq.contents).not.toMatch(/speak calmly|speak slowly|read the following/i);

      const second = await synthesizeSpeech(
        { text: 'Gate 2 has a gentle ramp.', language: 'en', speechRate: 1.0 },
        storage,
        { client: fakeClient },
      );
      expect(second.cached).toBe(true);
      expect(second.cacheKey).toBe(first.cacheKey);
      expect(second.audioBuffer.equals(first.audioBuffer)).toBe(true);
      expect(generateContent).toHaveBeenCalledTimes(1);
    });

    it('strips (MM:SS) and "at MM:SS" timestamps before sending text to Gemini TTS', async () => {
      const pcm = Buffer.alloc(1200, 1);
      const generateContent = vi.fn(async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  inlineData: {
                    data: pcm.toString('base64'),
                    mimeType: 'audio/L16;rate=24000',
                  },
                },
              ],
            },
          },
        ],
      }));

      await synthesizeSpeech(
        {
          text: 'Drain edge near ramp (00:04). Steps blocked at 00:42.',
          language: 'en',
        },
        storage,
        { client: { models: { generateContent } } as never },
      );
      const sentReq = (generateContent.mock.calls[0] as unknown as Array<{ contents: string }>)[0]!;
      expect(sentReq.contents).toBe('Drain edge near ramp. Steps blocked.');
      expect(sentReq.contents).not.toMatch(/\d{1,2}:\d{2}/);
    });
  });

  describe('ask-fallback', () => {
    it('answers honestly for unchecked places and localizes responses in hi/mr', async () => {
      (env as { GEMINI_API_KEY: string }).GEMINI_API_KEY = '';
      const unknownRes = await handleAskFallback(
        {
          queryText: 'Mystery Unknown Hall',
          language: 'en',
          profile: createProfileFromPreset('manual_wheelchair', 'en'),
        },
        storage,
      );
      expect(unknownRes.answerText.toLowerCase()).toContain('could not locate');
      expect(unknownRes.answerText.toLowerCase()).toContain('cannot confirm');
      expect(unknownRes.citedPlaceId).toBeUndefined();

      const hiRes = await handleAskFallback(
        {
          queryText: 'Ruby Hall Clinic',
          language: 'hi',
          profile: createProfileFromPreset('manual_wheelchair', 'hi'),
        },
        storage,
      );
      expect(hiRes.citedPlaceId).toBe('place_ruby_hall_pune');
      expect(hiRes.answerText).toContain('क्या विस्तार से सुनना चाहेंगे?');
      expect(hiRes.answerText).not.toMatch(/\(\s*\d{1,2}:\d{2}\s*\)|\bat\s+\d{1,2}:\d{2}\b/i);

      const mrRes = await handleAskFallback(
        {
          queryText: 'Ruby Hall Clinic',
          language: 'mr',
          profile: createProfileFromPreset('manual_wheelchair', 'mr'),
        },
        storage,
      );
      expect(mrRes.answerText).toContain('सविस्तर माहिती हवी का?');
      expect(mrRes.answerText).not.toMatch(/\(\s*\d{1,2}:\d{2}\s*\)|\bat\s+\d{1,2}:\d{2}\b/i);

      const enRes = await handleAskFallback(
        {
          queryText: 'Ruby Hall Clinic',
          language: 'en',
          profile: createProfileFromPreset('manual_wheelchair', 'en'),
        },
        storage,
      );
      expect(enRes.citedPlaceId).toBe('place_ruby_hall_pune');
      expect(enRes.answerText).not.toMatch(/\(\s*\d{1,2}:\d{2}\s*\)|\bat\s+\d{1,2}:\d{2}\b/i);
    });

    it('transcribes audio query and returns grounded text + TTS audioBase64', async () => {
      const pcm = Buffer.alloc(1200, 0);
      const generateContent = vi
        .fn()
        .mockResolvedValueOnce({
          candidates: [
            {
              content: {
                parts: [{ audioTranscription: { text: 'Is Ruby Hall wheelchair accessible?' } }],
              },
            },
          ],
        })
        .mockResolvedValueOnce({
          candidates: [
            {
              content: {
                parts: [
                  {
                    inlineData: {
                      data: pcm.toString('base64'),
                      mimeType: 'audio/L16;rate=24000',
                    },
                  },
                ],
              },
            },
          ],
        });

      const res = await handleAskFallback(
        {
          audioBuffer: Buffer.from('fake-audio'),
          audioMimeType: 'audio/webm',
          language: 'en',
          profile: createProfileFromPreset('manual_wheelchair', 'en'),
        },
        storage,
        { client: { models: { generateContent } } as never },
      );

      expect(res.transcript).toBe('Is Ruby Hall wheelchair accessible?');
      expect(res.citedPlaceId).toBe('place_ruby_hall_pune');
      expect(res.audioBase64.length).toBeGreaterThan(0);
      expect(Buffer.from(res.audioBase64, 'base64').subarray(0, 4).toString('ascii')).toBe('RIFF');
    });

    it('flags stale audits honestly', async () => {
      const oldDate = '2025-01-01T00:00:00Z';
      const oldAudit: Audit = {
        auditId: 'aud_stale_1',
        placeId: 'place_stale',
        entranceId: 'ent_stale_1',
        contributorUid: 'u1',
        recordedAt: oldDate,
        modelId: 'test',
        status: 'confirmed',
        routeSummary: 'Old check',
        segments: [],
        positives: [{ type: 'level_entry', start: '00:05', description: 'Level entry' }],
        unclear: [],
        createdAt: oldDate,
      };
      const place: Place = {
        placeId: 'place_stale',
        name: 'Old Library',
        formattedAddress: 'Camp, Pune',
        location: { lat: 18.51, lng: 73.88 },
        googleAccessibilityOptions: {},
        updatedAt: oldDate,
      };
      const entrance: Entrance = {
        entranceId: 'ent_stale_1',
        placeId: 'place_stale',
        label: 'Main Gate',
        arrivalMode: 'foot',
        latestAuditId: 'aud_stale_1',
        latestConfirmedAt: oldDate,
      };
      await storage.repo.upsertPlace(place);
      await storage.repo.upsertEntrance(entrance);
      await storage.repo.upsertAudit(oldAudit);

      const res = await handleAskFallback(
        {
          queryText: 'Old Library',
          language: 'en',
          profile: createProfileFromPreset('manual_wheelchair', 'en'),
        },
        storage,
      );
      expect(res.answerText).toContain('outdated');
    });

    it('resolves Hindi and Marathi Devanagari queries to audited local Ruby Hall Clinic', async () => {
      const hiRes = await handleAskFallback(
        {
          queryText: 'क्या मैं रूबी हॉल क्लिनिक जा सकता हूँ?',
          language: 'hi',
          profile: createProfileFromPreset('manual_wheelchair', 'hi'),
        },
        storage,
      );
      expect(hiRes.citedPlaceId).toBe('place_ruby_hall_pune');
      expect(hiRes.citedEntranceId).toBe('ent_ruby_east');
      expect(hiRes.citedFindingId).toBeTruthy();

      const mrRes = await handleAskFallback(
        {
          queryText: 'मी रुबी हॉल क्लिनिकमध्ये जाऊ शकतो का?',
          language: 'mr',
          profile: createProfileFromPreset('manual_wheelchair', 'mr'),
        },
        storage,
      );
      expect(mrRes.citedPlaceId).toBe('place_ruby_hall_pune');
      expect(mrRes.citedEntranceId).toBe('ent_ruby_east');
    });

    it('localizes Marathi and Hindi answers without raw English barriers and respects includeAudio: false', async () => {
      clearLocalizeCache();
      const mrRes = await handleAskFallback(
        {
          queryText: 'मी रुबी हॉल क्लिनिकमध्ये जाऊ शकतो का?',
          language: 'mr',
          profile: createProfileFromPreset('manual_wheelchair', 'mr'),
          includeAudio: false,
        },
        storage,
      );
      expect(mrRes.audioBase64).toBe('');
      expect(mrRes.answerText).toContain('रुबी हॉल क्लिनिक');
      expect(mrRes.answerText).not.toContain('Partially uncovered storm drain');
      expect(mrRes.answerText).not.toContain('Three concrete steps');

      const hiRes = await handleAskFallback(
        {
          queryText: 'क्या मैं रूबी हॉल क्लिनिक जा सकता हूँ?',
          language: 'hi',
          profile: createProfileFromPreset('manual_wheelchair', 'hi'),
          includeAudio: false,
        },
        storage,
      );
      expect(hiRes.audioBase64).toBe('');
      expect(hiRes.answerText).toContain('रूबी हॉल क्लिनिक');
      expect(hiRes.answerText).not.toContain('Partially uncovered storm drain');
      expect(hiRes.answerText).not.toContain('Three concrete steps');
    });

    it('reports real Google Maps baseline honestly for unfilmed places without hallucinating', async () => {
      const unfilmed: Place = {
        placeId: 'place_unfilmed_test',
        name: 'Pune Test Plaza',
        formattedAddress: 'FC Road, Pune',
        location: { lat: 18.52, lng: 73.84 },
        googleAccessibilityOptions: {
          wheelchairAccessibleEntrance: true,
          wheelchairAccessibleParking: false,
        },
        updatedAt: new Date().toISOString(),
      };
      await storage.repo.upsertPlace(unfilmed);

      const res = await handleAskFallback(
        {
          queryText: 'Pune Test Plaza',
          language: 'en',
          profile: createProfileFromPreset('manual_wheelchair', 'en'),
          placeId: 'place_unfilmed_test',
          includeAudio: false,
        },
        storage,
      );
      expect(res.answerText).toContain('Google Places');
      expect(res.answerText).toContain('wheelchair-accessible entrance');
      expect(res.answerText).toContain('not listed: accessible parking');
      expect(res.answerText).toContain('No verified entrance audit available');
      expect(res.answerText).not.toContain('restroom');
    });

    it('serves repeated TTS synthesis from in-memory LRU cache without re-reading storage', async () => {
      clearMemoryTtsCache();
      const fakeGen = {
        models: {
          generateContent: vi.fn().mockResolvedValue({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      inlineData: {
                        data: Buffer.from('0123456789abcdef').toString('base64'),
                        mimeType: 'audio/L16;rate=24000',
                      },
                    },
                  ],
                },
              },
            ],
          }),
        },
      };

      const first = await synthesizeSpeech(
        { text: 'Hello cache test', language: 'en', speechRate: 1.0 },
        storage,
        { client: fakeGen as never },
      );
      expect(first.cached).toBe(false);
      expect(fakeGen.models.generateContent).toHaveBeenCalledTimes(1);

      const second = await synthesizeSpeech(
        { text: 'Hello cache test', language: 'en', speechRate: 1.0 },
        storage,
        { client: fakeGen as never },
      );
      expect(second.cached).toBe(true);
      expect(fakeGen.models.generateContent).toHaveBeenCalledTimes(1);
    });
  });

  describe('storage adapters (Local security + GCP mocks)', () => {
    it('LocalDiskMediaStorage blocks path traversal', async () => {
      const localMedia = new LocalDiskMediaStorage(tmpUploadsDir);
      await expect(localMedia.saveBuffer('../escape.txt', Buffer.from('x'), 'text/plain')).rejects.toThrow();
      await expect(localMedia.readBuffer('../escape.txt')).rejects.toThrow();
    });

    it('FirestoreRepository uses exact docs/api.md collection paths', async () => {
      const docs = new Map<string, Record<string, unknown>>();
      const makeDocRef = (docPath: string) => ({
        get: async () => ({
          exists: docs.has(docPath),
          data: () => docs.get(docPath),
        }),
        set: async (data: Record<string, unknown>) => {
          docs.set(docPath, data);
        },
        collection: (sub: string) => makeColRef(`${docPath}/${sub}`),
      });
      const makeColRef = (colPath: string) => ({
        doc: (id: string) => makeDocRef(`${colPath}/${id}`),
        get: async () => ({
          docs: [...docs.entries()]
            .filter(([k]) => k.startsWith(`${colPath}/`) && !k.slice(colPath.length + 1).includes('/'))
            .map(([, v]) => ({ data: () => v })),
        }),
        where: (field: string, _op: string, value: unknown) => ({
          get: async () => ({
            docs: [...docs.entries()]
              .filter(
                ([k, v]) =>
                  k.startsWith(`${colPath}/`) &&
                  !k.slice(colPath.length + 1).includes('/') &&
                  v[field] === value,
              )
              .map(([, v]) => ({ data: () => v })),
          }),
        }),
      });
      const fakeDb = {
        collection: (name: string) => makeColRef(name),
        collectionGroup: (name: string) => ({
          where: (field: string, _op: string, value: unknown) => ({
            limit: (_n: number) => ({
              get: async () => ({
                docs: [...docs.entries()]
                  .filter(([k, v]) => k.includes(`/${name}/`) && v[field] === value)
                  .map(([, v]) => ({ data: () => v })),
              }),
            }),
          }),
        }),
      } as unknown as Firestore;

      const repo = new FirestoreRepository({ firestoreInstance: fakeDb });
      const place: Place = {
        placeId: 'p1',
        name: 'Pune Library',
        formattedAddress: 'MG Road',
        location: { lat: 18.5, lng: 73.8 },
        googleAccessibilityOptions: {},
        updatedAt: '2026-12-19T00:00:00Z',
      };
      const entrance: Entrance = {
        entranceId: 'e1',
        placeId: 'p1',
        label: 'East Gate',
        arrivalMode: 'auto',
      };
      const finding: Finding = {
        findingId: 'f1',
        auditId: 'a1',
        type: 'steps',
        severity: 4,
        start: '00:10',
        end: '00:15',
        startSeconds: 10,
        description: 'Three steps',
        confidence: 'high',
        alternativesSeen: '',
        guidelineClause: 'HG 2021 §4.2',
        contributorVerdict: 'pending',
      };

      await repo.upsertPlace(place);
      await repo.upsertEntrance(entrance);
      await repo.upsertFinding(finding);

      expect(docs.has('places/p1')).toBe(true);
      expect(docs.has('places/p1/entrances/e1')).toBe(true);
      expect(docs.has('audits/a1/findings/f1')).toBe(true);

      expect((await repo.getEntrance('e1'))?.label).toBe('East Gate');
      expect((await repo.getFinding('f1'))?.description).toBe('Three steps');
      expect((await repo.searchPlaces('library')).length).toBe(1);

      // Pulses collection & in-memory TTL filtering / newest-first sorting
      const activeOlder: AccessPulseCheckIn = {
        pulseId: 'pls_1',
        placeId: 'p1',
        entranceId: 'e1',
        status: 'clear',
        reporterRole: 'community',
        createdAt: '2026-12-19T10:00:00.000Z',
        expiresAt: '2026-12-19T16:00:00.000Z',
      };
      const activeNewer: AccessPulseCheckIn = {
        pulseId: 'pls_2',
        placeId: 'p1',
        entranceId: 'e1',
        status: 'lift_out',
        note: 'Elevator under maintenance',
        reporterRole: 'contributor',
        createdAt: '2026-12-19T11:00:00.000Z',
        expiresAt: '2026-12-19T17:00:00.000Z',
      };
      const expired: AccessPulseCheckIn = {
        pulseId: 'pls_3',
        placeId: 'p1',
        entranceId: 'e1',
        status: 'hazard_new',
        reporterRole: 'community',
        createdAt: '2026-12-19T01:00:00.000Z',
        expiresAt: '2026-12-19T07:00:00.000Z',
      };
      await repo.createPulse(activeOlder);
      await repo.createPulse(activeNewer);
      await repo.createPulse(expired);

      expect(docs.has('pulses/pls_1')).toBe(true);
      const byPlace = await repo.listActivePulsesByPlace('p1', '2026-12-19T12:00:00.000Z');
      expect(byPlace.map((p) => p.pulseId)).toEqual(['pls_2', 'pls_1']);
      const byEntrance = await repo.listActivePulsesByEntrance('e1', '2026-12-19T12:00:00.000Z');
      expect(byEntrance.map((p) => p.pulseId)).toEqual(['pls_2', 'pls_1']);

      // Remediations collection & in-memory sorting (createdAt ascending)
      const remLater: RemediationCase = {
        remediationId: 'rem_2',
        placeId: 'p1',
        entranceId: 'e1',
        findingId: 'f2',
        beforeAuditId: 'a1',
        status: 'in_progress',
        institutionNote: 'Work scheduled',
        createdAt: '2026-12-19T12:00:00.000Z',
        updatedAt: '2026-12-19T12:30:00.000Z',
      };
      const remEarlier: RemediationCase = {
        remediationId: 'rem_1',
        placeId: 'p1',
        entranceId: 'e1',
        findingId: 'f1',
        beforeAuditId: 'a1',
        status: 'open',
        createdAt: '2026-12-19T10:00:00.000Z',
        updatedAt: '2026-12-19T10:00:00.000Z',
      };
      await repo.createRemediation(remLater);
      await repo.createRemediation(remEarlier);

      expect(docs.has('remediations/rem_1')).toBe(true);
      expect(docs.has('remediations/rem_2')).toBe(true);
      expect((await repo.getRemediation('rem_1'))?.status).toBe('open');
      expect(await repo.getRemediation('rem_missing')).toBeNull();

      const updatedRem1: RemediationCase = { ...remEarlier, status: 'verification_submitted' };
      await repo.upsertRemediation(updatedRem1);
      expect((await repo.getRemediation('rem_1'))?.status).toBe('verification_submitted');

      const byAudit = await repo.listRemediationsByAudit('a1');
      expect(byAudit.map((r) => r.remediationId)).toEqual(['rem_1', 'rem_2']);
    });

    it('LocalJsonRepository defaults missing remediations key cleanly for legacy stores', async () => {
      const legacyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'accesspulse-legacy-store-'));
      try {
        fs.writeFileSync(
          path.join(legacyDir, 'store.json'),
          JSON.stringify({ places: {}, entrances: {}, audits: {}, findings: {} }),
          'utf-8',
        );
        const legacyRepo = new LocalJsonRepository(legacyDir, { seedIfMissing: false });
        expect(await legacyRepo.listRemediationsByAudit('aud_ruby_main')).toEqual([]);
      } finally {
        fs.rmSync(legacyDir, { recursive: true, force: true });
      }
    });

    it('LocalDiskMediaStorage and GcsMediaStorage safely resolve fixture videos and block traversal', () => {
      const localMedia = new LocalDiskMediaStorage(tmpUploadsDir);
      expect(localMedia.getPublicUrl('videos/../secret.mp4')).toBeUndefined();
      expect(localMedia.getPublicUrl('../secret.mp4')).toBeUndefined();

      const fakeStorage = {
        bucket: () => ({ file: () => ({}) }),
      } as unknown as Storage;
      const gcsMedia = new GcsMediaStorage({
        bucketName: 'accesspulse-media-test',
        storageInstance: fakeStorage,
      });
      expect(gcsMedia.getPublicUrl('videos/../secret.mp4')).toBeUndefined();
      expect(gcsMedia.getPublicUrl('frames/../secret.svg')).toBeUndefined();
      expect(gcsMedia.getPublicUrl('videos/not-a-fixture.mp4')).toBe(
        '/media/gcs/videos/not-a-fixture.mp4',
      );
    });

    it('summarizeActivePulses enforces 6h TTL expiry and alert-priority tie-breaking', () => {
      const now = new Date('2026-12-19T12:00:00.000Z');
      const expired: AccessPulseCheckIn = {
        pulseId: 'pls_exp',
        placeId: 'p1',
        entranceId: 'e1',
        status: 'lift_out',
        note: 'Old expired note',
        reporterRole: 'community',
        createdAt: new Date(now.getTime() - PULSE_TTL_MS - 60_000).toISOString(),
        expiresAt: new Date(now.getTime() - 60_000).toISOString(),
      };
      expect(summarizeActivePulses([expired], now)).toEqual({
        activeCount: 0,
        consensusStatus: null,
        counts: { clear: 0, blocked_temporarily: 0, hazard_new: 0, lift_out: 0 },
      });

      const tiedClear: AccessPulseCheckIn = {
        pulseId: 'pls_clear',
        placeId: 'p1',
        entranceId: 'e1',
        status: 'clear',
        note: 'Looks clear to me',
        reporterRole: 'community',
        createdAt: new Date(now.getTime() - 5 * 60_000).toISOString(),
        expiresAt: new Date(now.getTime() + 5 * 60 * 60_000).toISOString(),
      };
      const tiedBlocked: AccessPulseCheckIn = {
        pulseId: 'pls_blocked',
        placeId: 'p1',
        entranceId: 'e1',
        status: 'blocked_temporarily',
        reporterRole: 'community',
        createdAt: new Date(now.getTime() - 20 * 60_000).toISOString(),
        expiresAt: new Date(now.getTime() + 5 * 60 * 60_000).toISOString(),
      };
      // Within 45 min with tied counts, newer "clear" check-in updates older "blocked_temporarily"
      const summaryRecent = summarizeActivePulses([expired, tiedClear, tiedBlocked], now);
      expect(summaryRecent.activeCount).toBe(2);
      expect(summaryRecent.consensusStatus).toBe('clear');
      expect(summaryRecent.latestNote).toBe('Looks clear to me');
      expect(summaryRecent.latestReportedAt).toBe(tiedClear.createdAt);

      // Older (> 45 min) tied check-ins resolve by alert priority (lift_out > blocked_temporarily > clear)
      const oldBlocked: AccessPulseCheckIn = {
        ...tiedBlocked,
        pulseId: 'pls_old_blocked',
        createdAt: new Date(now.getTime() - 90 * 60_000).toISOString(),
      };
      const oldLiftOut: AccessPulseCheckIn = {
        pulseId: 'pls_old_lift',
        placeId: 'p1',
        entranceId: 'e1',
        status: 'lift_out',
        reporterRole: 'contributor',
        createdAt: new Date(now.getTime() - 120 * 60_000).toISOString(),
        expiresAt: new Date(now.getTime() + 4 * 60 * 60_000).toISOString(),
      };
      expect(summarizeActivePulses([oldBlocked, oldLiftOut], now).consensusStatus).toBe('lift_out');

      // Strictly higher count wins over alert priority and recency
      const secondBlocked: AccessPulseCheckIn = {
        ...tiedBlocked,
        pulseId: 'pls_blocked_2',
        createdAt: new Date(now.getTime() - 15 * 60_000).toISOString(),
      };
      expect(summarizeActivePulses([tiedClear, secondBlocked, tiedBlocked], now).consensusStatus).toBe(
        'blocked_temporarily',
      );
    });

    it('createRateLimiter returns 429 and Retry-After header when limit is exceeded', async () => {
      const limiter = createRateLimiter({
        max: 2,
        windowMs: 60_000,
        keyPrefix: 'unit_test',
        forceInTest: true,
      });

      const makeReply = () => {
        const headers: Record<string, string> = {};
        let statusCode = 200;
        let body: unknown;
        const reply = {
          code: (c: number) => {
            statusCode = c;
            return reply;
          },
          header: (k: string, v: string) => {
            headers[k] = v;
            return reply;
          },
          send: (payload: unknown) => {
            body = payload;
            return reply;
          },
          getStatus: () => statusCode,
          getHeaders: () => headers,
          getBody: () => body,
        };
        return reply;
      };

      const req = { ip: '127.0.0.1' } as never;
      const done = () => {};

      const r1 = makeReply();
      await limiter.call({} as never, req, r1 as never, done);
      expect(r1.getStatus()).toBe(200);

      const r2 = makeReply();
      await limiter.call({} as never, req, r2 as never, done);
      expect(r2.getStatus()).toBe(200);

      const r3 = makeReply();
      await limiter.call({} as never, req, r3 as never, done);
      expect(r3.getStatus()).toBe(429);
      expect(Number(r3.getHeaders()['Retry-After'])).toBeGreaterThanOrEqual(1);
      expect(r3.getBody()).toMatchObject({ code: 'RATE_LIMIT_EXCEEDED' });

      // Default (forceInTest false) skips during NODE_ENV=test
      const skippedLimiter = createRateLimiter({
        max: 1,
        windowMs: 60_000,
        keyPrefix: 'unit_test_skip',
      });
      const rSkip1 = makeReply();
      const rSkip2 = makeReply();
      await skippedLimiter.call({} as never, req, rSkip1 as never, done);
      await skippedLimiter.call({} as never, req, rSkip2 as never, done);
      expect(rSkip2.getStatus()).toBe(200);
    });

    it('GcsMediaStorage saves, reads, returns public URL, and deletes objects', async () => {
      const store = new Map<string, Buffer>();
      const fakeStorage = {
        bucket: (name: string) => ({
          file: (filePath: string) => ({
            save: async (buf: Buffer) => {
              store.set(`${name}/${filePath}`, buf);
            },
            exists: async () => [store.has(`${name}/${filePath}`)],
            download: async () => [store.get(`${name}/${filePath}`)!],
            delete: async () => {
              store.delete(`${name}/${filePath}`);
            },
          }),
        }),
      } as unknown as Storage;

      const media = new GcsMediaStorage({
        bucketName: 'accesspulse-media-test',
        storageInstance: fakeStorage,
      });

      const savedPath = await media.saveBuffer('tts-cache/abc.wav', Buffer.from('RIFF'), 'audio/wav');
      expect(savedPath).toBe('tts-cache/abc.wav');
      expect(media.getPublicUrl(savedPath)).toBe('/media/gcs/tts-cache/abc.wav');
      expect((await media.readBuffer(savedPath))?.toString()).toBe('RIFF');
      await media.deleteObject(savedPath);
      expect(await media.readBuffer(savedPath)).toBeNull();
    });

    it('GET /media/gcs/* proxies allowed media with Content-Type and Range support and rejects invalid paths', async () => {
      const { env } = await import('../src/config/env.js');
      const gcsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'accesspulse-gcs-proxy-'));
      const frameDir = path.join(env.LOCAL_UPLOADS_DIR, 'frames', 'aud_px_test');
      const videoDir = path.join(env.LOCAL_UPLOADS_DIR, 'videos', 'aud_px_test');
      fs.mkdirSync(frameDir, { recursive: true });
      fs.mkdirSync(videoDir, { recursive: true });
      fs.writeFileSync(path.join(frameDir, 'f1.jpg'), Buffer.from('FAKEJPEG'));
      fs.writeFileSync(path.join(videoDir, 'route.mp4'), Buffer.from('0123456789'));

      const { buildServer } = await import('../src/server.js');
      const app = await buildServer({ dataDir: gcsDir, logger: false });
      try {
        const frameRes = await app.inject({
          method: 'GET',
          url: '/media/gcs/frames/aud_px_test/f1.jpg',
        });
        expect(frameRes.statusCode).toBe(200);
        expect(frameRes.headers['content-type']).toBe('image/jpeg');
        expect(frameRes.body).toBe('FAKEJPEG');

        const rangeRes = await app.inject({
          method: 'GET',
          url: '/media/gcs/videos/aud_px_test/route.mp4',
          headers: { range: 'bytes=0-3' },
        });
        expect(rangeRes.statusCode).toBe(206);
        expect(rangeRes.headers['content-range']).toBe('bytes 0-3/10');
        expect(rangeRes.body).toBe('0123');

        const badPrefix = await app.inject({
          method: 'GET',
          url: '/media/gcs/secrets/keys.json',
        });
        expect(badPrefix.statusCode).toBe(400);

        const badExt = await app.inject({
          method: 'GET',
          url: '/media/gcs/frames/aud_px_test/evil.html',
        });
        expect(badExt.statusCode).toBe(400);

        const traversal = await app.inject({
          method: 'GET',
          url: '/media/gcs/frames/../secret.jpg',
        });
        expect([400, 404]).toContain(traversal.statusCode);
      } finally {
        await app.close();
        fs.rmSync(frameDir, { recursive: true, force: true });
        fs.rmSync(videoDir, { recursive: true, force: true });
        fs.rmSync(gcsDir, { recursive: true, force: true });
      }
    }, 15_000);

    it('ServiceError preserves statusCode and code', () => {
      const err = new ServiceError('Missing key', 503, 'GEMINI_KEY_MISSING');
      expect(err.statusCode).toBe(503);
      expect(err.code).toBe('GEMINI_KEY_MISSING');
    });
  });
});
