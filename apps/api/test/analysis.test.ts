import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ffmpegStaticPath from 'ffmpeg-static';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FileState } from '@google/genai';
import type { Audit, Finding } from '@accesspulse/shared';
import type { StorageBundle } from '../src/storage/index.js';

const mocks = vi.hoisted(() => ({
  getGenAIClient: vi.fn(),
  hasGeminiApiKey: vi.fn(() => true),
  filesUpload: vi.fn(),
  filesGet: vi.fn(),
  filesDelete: vi.fn(),
  generateContent: vi.fn(),
  extractEvidenceFrames: vi.fn(),
  redactFramePrivacy: vi.fn(),
}));

vi.mock('../src/config/models.js', () => ({
  MODEL_CONFIG: {
    video: 'test-video-model',
    live: 'test-live-model',
    tts: 'test-tts-model',
    transcribe: 'test-transcribe-model',
    report: 'test-report-model',
    apiVersion: 'v1beta',
  },
  getGenAIClient: mocks.getGenAIClient,
  hasGeminiApiKey: mocks.hasGeminiApiKey,
  hasMapsApiKey: () => false,
}));

vi.mock('../src/analysis/frames.js', async () => {
  const actual = await vi.importActual<typeof import('../src/analysis/frames.js')>(
    '../src/analysis/frames.js',
  );
  return {
    ...actual,
    extractEvidenceFrames: mocks.extractEvidenceFrames,
  };
});

vi.mock('../src/analysis/privacy.js', async () => {
  const actual = await vi.importActual<typeof import('../src/analysis/privacy.js')>(
    '../src/analysis/privacy.js',
  );
  return {
    ...actual,
    redactFramePrivacy: mocks.redactFramePrivacy,
  };
});

import { env } from '../src/config/env.js';
import { blurRegionsInJpeg, runVideoAnalysisPipeline } from '../src/analysis/index.js';
import { parseFfmpegDuration, validateUploadedVideo } from '../src/analysis/frames.js';
import {
  clampTimestampSeconds,
  parseMmSsToSeconds,
  stripMimeParameters,
} from '../src/analysis/schema.js';
import {
  stripJsonCodeFences,
  uploadAndWaitForVideo,
} from '../src/analysis/gemini.js';

const VALID_GEMINI_OUTPUT = {
  route_summary: 'Walk from auto drop-off along a tiled footpath to a stepped main entrance.',
  segments: [
    { label: 'drop-off', start: '00:00', end: '00:06' },
    { label: 'approach', start: '00:06', end: '00:18' },
    { label: 'entrance', start: '00:18', end: '00:28' },
  ],
  findings: [
    {
      type: 'steps',
      severity: 5,
      start: '00:19',
      end: '00:25',
      description: 'Three concrete steps lead to the entrance door with no visible ramp.',
      estimate: {
        quantity: 'step_count',
        value: 3,
        basis: 'counted 3 visible risers from footpath to porch landing',
      },
      confidence: 'high',
      alternatives_seen: '',
    },
    {
      type: 'poor_lighting',
      severity: 3,
      start: '00:45',
      end: '00:50',
      description: 'Shaded doorway vestibule appears dim in daytime.',
      confidence: 'medium',
      alternatives_seen: 'Side gate visible outside frame',
    },
  ],
  positives: [
    {
      type: 'handrail',
      start: '00:21',
      description: 'Single metal handrail on the right side of the steps.',
    },
  ],
  unclear: ['Interior corridor width past the entrance door was not filmed.'],
};

function createBaseAudit(overrides?: Partial<Audit>): Audit {
  return {
    auditId: 'aud_test_1',
    placeId: 'place_test',
    entranceId: 'ent_test',
    contributorUid: 'user_1',
    recordedAt: '2026-12-19T07:00:00.000Z',
    videoPath: 'videos/aud_test_1/route.webm',
    modelId: 'test-video-model',
    status: 'analyzing',
    progressStage: 'queued',
    routeSummary: '',
    segments: [],
    positives: [],
    unclear: [],
    createdAt: '2026-12-19T07:00:00.000Z',
    ...overrides,
  };
}

function createMockStorage(initialAudit: Audit | null) {
  let audit: Audit | null = initialAudit ? { ...initialAudit } : null;
  const stageHistory: string[] = [];
  const findings = new Map<string, Finding>();
  const savedMedia = new Map<string, { data: Buffer; contentType: string }>();
  const deletedMedia: string[] = [];

  const storage: StorageBundle = {
    mode: 'local',
    repo: {
      searchPlaces: vi.fn(async () => []),
      getPlace: vi.fn(async () => null),
      upsertPlace: vi.fn(async (p) => p),
      listEntrancesByPlace: vi.fn(async () => []),
      getEntrance: vi.fn(async () => null),
      upsertEntrance: vi.fn(async (e) => e),
      getAudit: vi.fn(async (id) => (audit && audit.auditId === id ? { ...audit } : null)),
      listAuditsByEntrance: vi.fn(async () => (audit ? [{ ...audit }] : [])),
      upsertAudit: vi.fn(async (next) => {
        audit = { ...next };
        if (next.progressStage) stageHistory.push(next.progressStage);
        return { ...next };
      }),
      listFindingsByAudit: vi.fn(async () => [...findings.values()]),
      getFinding: vi.fn(async (id) => findings.get(id) ?? null),
      upsertFinding: vi.fn(async (f) => {
        findings.set(f.findingId, { ...f });
        return { ...f };
      }),
      getProfile: vi.fn(async () => null),
      saveProfile: vi.fn(async (_uid, p) => p),
    },
    media: {
      saveBuffer: vi.fn(async (objectPath, data, contentType) => {
        savedMedia.set(objectPath, { data, contentType });
        return objectPath;
      }),
      getPublicUrl: vi.fn((objectPath) => (objectPath ? `/media/${objectPath}` : undefined)),
      deleteObject: vi.fn(async (objectPath) => {
        deletedMedia.push(objectPath);
      }),
    },
  };

  return {
    storage,
    getAudit: () => audit,
    getFindings: () => [...findings.values()],
    stageHistory,
    savedMedia,
    deletedMedia,
  };
}

describe('Video analysis pipeline (Agent A)', () => {
  const originalDiscard = env.DISCARD_RAW_VIDEO;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.hasGeminiApiKey.mockReturnValue(true);
    (env as { DISCARD_RAW_VIDEO: boolean }).DISCARD_RAW_VIDEO = false;

    mocks.getGenAIClient.mockImplementation(() => ({
      files: {
        upload: mocks.filesUpload,
        get: mocks.filesGet,
        delete: mocks.filesDelete,
      },
      models: {
        generateContent: mocks.generateContent,
      },
    }));

    mocks.filesUpload.mockResolvedValue({
      name: 'files/vid_123',
      uri: 'https://generativelanguage.googleapis.com/v1beta/files/vid_123',
      mimeType: 'video/webm',
      state: FileState.ACTIVE,
    });
    mocks.filesDelete.mockResolvedValue({});

    mocks.extractEvidenceFrames.mockImplementation(async (_buf, _mime, targets) => {
      const frames = new Map<string, Buffer>();
      for (const target of targets) {
        frames.set(target.findingId, Buffer.from(`jpeg-${target.findingId}`));
      }
      return { durationSeconds: 30, frames };
    });

    mocks.redactFramePrivacy.mockImplementation(async (buffer: Buffer) => ({
      buffer,
      blurredRegions: 0,
      applied: false,
    }));
  });

  afterEach(() => {
    (env as { DISCARD_RAW_VIDEO: boolean }).DISCARD_RAW_VIDEO = originalDiscard;
  });

  it('persists draft audit, guideline-tagged findings, frames, and clamped timestamps on valid output', async () => {
    mocks.generateContent.mockResolvedValueOnce({
      text: JSON.stringify(VALID_GEMINI_OUTPUT),
    });

    const ctx = createMockStorage(createBaseAudit());
    await runVideoAnalysisPipeline(
      {
        auditId: 'aud_test_1',
        videoBuffer: Buffer.from('fake-webm-bytes'),
        mimeType: 'video/webm;codecs=vp8,opus',
      },
      ctx.storage,
    );

    const savedAudit = ctx.getAudit();
    expect(savedAudit?.status).toBe('draft');
    expect(savedAudit?.progressStage).toBe('complete');
    expect(savedAudit?.modelId).toBe('test-video-model');
    expect(savedAudit?.routeSummary).toBe(VALID_GEMINI_OUTPUT.route_summary);
    expect(savedAudit?.segments).toHaveLength(3);
    expect(savedAudit?.positives).toHaveLength(1);
    expect(savedAudit?.unclear).toHaveLength(1);
    expect(savedAudit?.videoPath).toBe('videos/aud_test_1/route.webm');

    // Progress stage lifecycle
    expect(ctx.stageHistory).toEqual([
      'uploading',
      'analyzing',
      'validating',
      'extracting_frames',
      'redacting_privacy',
      'saving',
      'complete',
    ]);
    expect(mocks.redactFramePrivacy).toHaveBeenCalledTimes(2);

    // Video metadata fps=2 and normalized MIME
    const callArgs = mocks.generateContent.mock.calls[0]?.[0];
    expect(callArgs.model).toBe('test-video-model');
    expect(callArgs.contents[0].parts[0].videoMetadata).toEqual({ fps: 2 });
    expect(callArgs.contents[0].parts[0].fileData.mimeType).toBe('video/webm');
    expect(callArgs.config.responseMimeType).toBe('application/json');

    // Findings persisted with HG 2021 clause, isMeasured: false, and clamped timestamps
    const findings = ctx.getFindings();
    expect(findings).toHaveLength(2);
    expect(findings[0]?.guidelineClause).toBe('HG 2021 §4.2 / §4.3');
    expect(findings[0]?.estimate?.isMeasured).toBe(false);
    expect(findings[0]?.startSeconds).toBe(19);
    expect(findings[0]?.framePath).toBe('frames/aud_test_1/fnd_aud_test_1_01.jpg');

    // Finding 2 starts at 00:45 in a 30s video -> clamped to 29.9
    expect(findings[1]?.guidelineClause).toBe('HG 2021 §7.2');
    expect(findings[1]?.startSeconds).toBe(29.9);
    expect(findings[1]?.framePath).toBe('frames/aud_test_1/fnd_aud_test_1_02.jpg');

    expect(ctx.savedMedia.size).toBe(2);
    expect(ctx.deletedMedia).toEqual([]);
    expect(mocks.filesDelete).toHaveBeenCalledWith({ name: 'files/vid_123' });
  });

  it('performs exactly 1 targeted repair retry with Zod error message and succeeds', async () => {
    const malformed = {
      route_summary: 'Short',
      segments: [],
      findings: [
        {
          type: 'steps',
          severity: 9,
          start: '12s',
          end: '00:20',
          description: 'Bad timestamp and severity',
          confidence: 'high',
          alternatives_seen: '',
        },
      ],
    };

    mocks.generateContent
      .mockResolvedValueOnce({ text: JSON.stringify(malformed) })
      .mockResolvedValueOnce({ text: JSON.stringify(VALID_GEMINI_OUTPUT) });

    const ctx = createMockStorage(createBaseAudit());
    await runVideoAnalysisPipeline(
      {
        auditId: 'aud_test_1',
        videoBuffer: Buffer.from('fake-mp4'),
        mimeType: 'video/mp4',
      },
      ctx.storage,
    );

    expect(mocks.generateContent).toHaveBeenCalledTimes(2);
    const retryPrompt = mocks.generateContent.mock.calls[1]?.[0].contents[0].parts[1].text as string;
    expect(retryPrompt).toContain('Validation error:');
    expect(retryPrompt).toContain('segments');
    expect(retryPrompt).toContain('MM:SS');

    expect(ctx.getAudit()?.status).toBe('draft');
    expect(ctx.getFindings()).toHaveLength(2);
  });

  it('marks audit failed with retryable errorMessage after repair retry also fails', async () => {
    mocks.generateContent
      .mockResolvedValueOnce({ text: '{ not valid json' })
      .mockResolvedValueOnce({ text: JSON.stringify({ route_summary: 'ok', segments: [] }) });

    const ctx = createMockStorage(createBaseAudit());
    await runVideoAnalysisPipeline(
      {
        auditId: 'aud_test_1',
        videoBuffer: Buffer.from('fake-mp4'),
        mimeType: 'video/mp4',
      },
      ctx.storage,
    );

    expect(mocks.generateContent).toHaveBeenCalledTimes(2);
    const failedAudit = ctx.getAudit();
    expect(failedAudit?.status).toBe('failed');
    expect(failedAudit?.progressStage).toBe('failed');
    expect(failedAudit?.errorMessage).toMatch(/retry/i);
    expect(ctx.getFindings()).toHaveLength(0);
    // Remote file still cleaned up in finally
    expect(mocks.filesDelete).toHaveBeenCalledWith({ name: 'files/vid_123' });
  });

  it('transcribes optional voice note with beta client and MODEL_CONFIG.transcribe', async () => {
    mocks.generateContent
      .mockResolvedValueOnce({ text: JSON.stringify(VALID_GEMINI_OUTPUT) })
      .mockResolvedValueOnce({ text: '  Side gate has a smooth ramp after 4 pm.  ' });

    const ctx = createMockStorage(createBaseAudit());
    await runVideoAnalysisPipeline(
      {
        auditId: 'aud_test_1',
        videoBuffer: Buffer.from('fake-mp4'),
        mimeType: 'video/mp4',
        voiceNoteBuffer: Buffer.from('fake-audio'),
        voiceNoteMimeType: 'audio/webm;codecs=opus',
      },
      ctx.storage,
    );

    expect(mocks.getGenAIClient).toHaveBeenCalledWith({ beta: true });
    const transcribeCall = mocks.generateContent.mock.calls[1]?.[0];
    expect(transcribeCall.model).toBe('test-transcribe-model');
    expect(transcribeCall.contents[0].parts[0].inlineData.mimeType).toBe('audio/webm');
    expect(ctx.getAudit()?.voiceNoteTranscript).toBe('Side gate has a smooth ramp after 4 pm.');
    expect(ctx.stageHistory).toContain('transcribing');
  });

  it('preserves existing voiceNoteTranscript when no voiceNoteBuffer is provided', async () => {
    mocks.generateContent.mockResolvedValueOnce({ text: JSON.stringify(VALID_GEMINI_OUTPUT) });

    const ctx = createMockStorage(
      createBaseAudit({ voiceNoteTranscript: 'Typed contributor note about guard opening side gate.' }),
    );
    await runVideoAnalysisPipeline(
      {
        auditId: 'aud_test_1',
        videoBuffer: Buffer.from('fake-mp4'),
        mimeType: 'video/mp4',
      },
      ctx.storage,
    );

    expect(ctx.getAudit()?.voiceNoteTranscript).toBe(
      'Typed contributor note about guard opening side gate.',
    );
    expect(mocks.generateContent).toHaveBeenCalledTimes(1);
  });

  it('treats voice note transcription errors as non-fatal', async () => {
    mocks.generateContent
      .mockResolvedValueOnce({ text: JSON.stringify(VALID_GEMINI_OUTPUT) })
      .mockRejectedValueOnce(new Error('transcribe endpoint unavailable'));

    const ctx = createMockStorage(
      createBaseAudit({ voiceNoteTranscript: 'Existing note' }),
    );
    await runVideoAnalysisPipeline(
      {
        auditId: 'aud_test_1',
        videoBuffer: Buffer.from('fake-mp4'),
        mimeType: 'video/mp4',
        voiceNoteBuffer: Buffer.from('fake-audio'),
        voiceNoteMimeType: 'audio/webm',
      },
      ctx.storage,
    );

    expect(ctx.getAudit()?.status).toBe('draft');
    expect(ctx.getAudit()?.voiceNoteTranscript).toBe('Existing note');
  });

  it('deletes raw video and clears videoPath when DISCARD_RAW_VIDEO is true', async () => {
    (env as { DISCARD_RAW_VIDEO: boolean }).DISCARD_RAW_VIDEO = true;
    mocks.generateContent.mockResolvedValueOnce({ text: JSON.stringify(VALID_GEMINI_OUTPUT) });

    const ctx = createMockStorage(createBaseAudit({ videoPath: 'videos/aud_test_1/route.mp4' }));
    await runVideoAnalysisPipeline(
      {
        auditId: 'aud_test_1',
        videoBuffer: Buffer.from('fake-mp4'),
        mimeType: 'video/mp4',
      },
      ctx.storage,
    );

    expect(ctx.deletedMedia).toEqual(['videos/aud_test_1/route.mp4']);
    expect(ctx.getAudit()?.videoPath).toBeUndefined();
    expect(ctx.getAudit()?.status).toBe('draft');
  });

  it('returns cleanly when audit does not exist in storage', async () => {
    const ctx = createMockStorage(null);
    await runVideoAnalysisPipeline(
      {
        auditId: 'missing_audit',
        videoBuffer: Buffer.from('fake-mp4'),
        mimeType: 'video/mp4',
      },
      ctx.storage,
    );

    expect(mocks.filesUpload).not.toHaveBeenCalled();
    expect(mocks.generateContent).not.toHaveBeenCalled();
  });

  it('polls Gemini Files API until ACTIVE and throws on FAILED state', async () => {
    mocks.filesUpload.mockResolvedValueOnce({
      name: 'files/poll_1',
      state: FileState.PROCESSING,
      mimeType: 'video/mp4',
    });
    mocks.filesGet
      .mockResolvedValueOnce({
        name: 'files/poll_1',
        state: FileState.PROCESSING,
        mimeType: 'video/mp4',
      })
      .mockResolvedValueOnce({
        name: 'files/poll_1',
        state: FileState.ACTIVE,
        uri: 'https://example.com/files/poll_1',
        mimeType: 'video/mp4',
      });

    const ai = mocks.getGenAIClient();
    const activeFile = await uploadAndWaitForVideo(
      ai,
      Buffer.from('bytes'),
      'video/mp4',
      'poll-test',
      { pollIntervalMs: 1, timeoutMs: 1000 },
    );
    expect(activeFile.state).toBe(FileState.ACTIVE);
    expect(mocks.filesGet).toHaveBeenCalledTimes(2);

    mocks.filesUpload.mockResolvedValueOnce({
      name: 'files/poll_fail',
      state: FileState.FAILED,
      error: { message: 'unsupported codec' },
    });
    await expect(
      uploadAndWaitForVideo(ai, Buffer.from('bytes'), 'video/mp4', 'poll-fail', {
        pollIntervalMs: 1,
        timeoutMs: 1000,
      }),
    ).rejects.toThrow(/unsupported codec/i);
  });

  it('parses MM:SS, ffmpeg duration, MIME parameters, code fences, and clamps timestamps', () => {
    expect(parseMmSsToSeconds('00:00')).toBe(0);
    expect(parseMmSsToSeconds('01:25')).toBe(85);
    expect(parseMmSsToSeconds('bad')).toBe(0);

    expect(clampTimestampSeconds(-5, 30)).toBe(0);
    expect(clampTimestampSeconds(12.3, 30)).toBe(12.3);
    expect(clampTimestampSeconds(45, 30)).toBe(29.9);
    expect(clampTimestampSeconds(45, null)).toBe(45);
    expect(clampTimestampSeconds(5, 0.05)).toBe(0);

    expect(parseFfmpegDuration('  Duration: 00:01:23.45, start: 0.000000')).toBeCloseTo(83.45, 2);
    expect(parseFfmpegDuration('no duration here')).toBeNull();

    expect(stripMimeParameters('video/webm;codecs=vp8,opus', 'video/mp4')).toBe('video/webm');
    expect(stripMimeParameters('', 'video/mp4')).toBe('video/mp4');

    expect(stripJsonCodeFences('```json\n{"a":1}\n```')).toBe('{"a":1}');
    expect(stripJsonCodeFences('  {"a":1}  ')).toBe('{"a":1}');
  });

  it('validateUploadedVideo rejects fake non-video buffers via real ffmpeg-static probe', async () => {
    const res = await validateUploadedVideo(Buffer.from('not-a-real-video-file'), 'video/mp4');
    expect(res.valid).toBe(false);
    expect(res.code).toBe('INVALID_VIDEO_FILE');
  });

  it('blurRegionsInJpeg blurs a region using real ffmpeg-static and returns a valid modified JPEG', async () => {
    const binaryPath = process.env.FFMPEG_PATH?.trim() || ffmpegStaticPath;
    expect(binaryPath).toBeTruthy();

    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'accesspulse-test-jpg-'));
    const inputPath = path.join(tempDir, 'src.jpg');

    try {
      await new Promise<void>((resolve, reject) => {
        execFile(
          binaryPath!,
          [
            '-hide_banner',
            '-loglevel',
            'error',
            '-y',
            '-f',
            'lavfi',
            '-i',
            'testsrc=size=160x120:rate=1',
            '-frames:v',
            '1',
            '-q:v',
            '3',
            inputPath,
          ],
          { timeout: 15_000, windowsHide: true },
          (err) => (err ? reject(err) : resolve()),
        );
      });

      const inputBuffer = await fs.readFile(inputPath);
      expect(inputBuffer.length).toBeGreaterThan(0);
      expect(inputBuffer[0]).toBe(0xff);
      expect(inputBuffer[1]).toBe(0xd8);

      const outputBuffer = await blurRegionsInJpeg(inputBuffer, [
        { ymin: 200, xmin: 200, ymax: 600, xmax: 600, kind: 'face' },
      ]);

      expect(outputBuffer.length).toBeGreaterThan(0);
      expect(outputBuffer[0]).toBe(0xff);
      expect(outputBuffer[1]).toBe(0xd8);
      expect(Buffer.compare(outputBuffer, inputBuffer)).not.toBe(0);
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }, 15_000);

  it('redactFramePrivacy returns unblurred buffer immediately when GEMINI_API_KEY is unset', async () => {
    const actualPrivacy = await vi.importActual<typeof import('../src/analysis/privacy.js')>(
      '../src/analysis/privacy.js',
    );
    mocks.hasGeminiApiKey.mockReturnValue(false);

    const sampleBuffer = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const result = await actualPrivacy.redactFramePrivacy(sampleBuffer, 'image/jpeg');

    expect(result).toEqual({
      buffer: sampleBuffer,
      blurredRegions: 0,
      applied: false,
    });
    expect(mocks.generateContent).not.toHaveBeenCalled();
  });
});
