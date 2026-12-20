import {
  getGuidelineForBarrier,
  type Audit,
  type Finding,
} from '@accesspulse/shared';
import { env } from '../config/env.js';
import { MODEL_CONFIG } from '../config/models.js';
import type { StorageBundle } from '../storage/index.js';
import { extractEvidenceFrames, validateUploadedVideo, type VideoValidationResult } from './frames.js';
import {
  blurRegionsInJpeg,
  redactFramePrivacy,
  type BoundingBox,
  type PrivacyBlurResult,
} from './privacy.js';
import { analyzeArrivalSnapshot, type ArrivalSnapshotResult } from './snapshot.js';

export {
  validateUploadedVideo,
  type VideoValidationResult,
  blurRegionsInJpeg,
  redactFramePrivacy,
  type BoundingBox,
  type PrivacyBlurResult,
  analyzeArrivalSnapshot,
  type ArrivalSnapshotResult,
};
import { analyzeRouteVideo, transcribeVoiceNote } from './gemini.js';
import { clampTimestampSeconds, parseMmSsToSeconds } from './schema.js';

/**
 * Video analysis pipeline boundary (Owner: Agent A).
 *
 * Cross-boundary contract used by Agent B's POST /api/audits route:
 *   void runVideoAnalysisPipeline(input, storage)
 */
export interface AnalyzeAuditInput {
  auditId: string;
  videoBuffer: Buffer;
  mimeType: string;
  voiceNoteBuffer?: Buffer;
  voiceNoteMimeType?: string;
}

function toFriendlyErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (/GEMINI_API_KEY/i.test(raw)) {
    return 'Video analysis is not configured right now. Please try again after server configuration is complete.';
  }
  if (/timed out/i.test(raw)) {
    return 'Video processing took too long. Please retry the upload or try a shorter clip (60–90 seconds).';
  }
  if (/schema validation|invalid json|after repair retry/i.test(raw)) {
    return 'We could not structure the findings from this video. Please retry analysis.';
  }
  if (/failed to process uploaded video/i.test(raw)) {
    return 'The uploaded video could not be processed. Please record again in MP4 or WebM format and retry.';
  }
  return `Video analysis failed and can be retried. (${raw.slice(0, 180)})`;
}

export async function runVideoAnalysisPipeline(
  input: AnalyzeAuditInput,
  storage: StorageBundle,
): Promise<void> {
  const audit = await storage.repo.getAudit(input.auditId);
  if (!audit) {
    console.warn(`[analysis] Audit ${input.auditId} not found in repository; aborting pipeline.`);
    return;
  }

  let currentAudit: Audit = { ...audit };

  const setStage = async (progressStage: string): Promise<void> => {
    currentAudit = {
      ...currentAudit,
      status: 'analyzing',
      progressStage,
      errorMessage: undefined,
    };
    await storage.repo.upsertAudit(currentAudit);
  };

  try {
    const { analysis, modelId } = await analyzeRouteVideo(
      input.auditId,
      input.videoBuffer,
      input.mimeType,
      { onStage: setStage },
    );

    // Optional voice-note transcription (non-fatal; preserve existing typed note).
    let voiceNoteTranscript = currentAudit.voiceNoteTranscript;
    if (input.voiceNoteBuffer && input.voiceNoteBuffer.length > 0) {
      await setStage('transcribing');
      try {
        const transcript = await transcribeVoiceNote(
          input.voiceNoteBuffer,
          input.voiceNoteMimeType ?? 'audio/webm',
        );
        if (transcript.length > 0) {
          const existing = currentAudit.voiceNoteTranscript?.trim();
          voiceNoteTranscript = existing ? `${existing}\n${transcript}` : transcript;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[analysis] Voice note transcription failed for ${input.auditId}: ${msg}`);
      }
    }

    // Build finding IDs and targets for evidence frame extraction.
    const preparedFindings = analysis.findings.map((item, index) => {
      const findingId = `fnd_${input.auditId}_${String(index + 1).padStart(2, '0')}`;
      const rawStartSeconds = parseMmSsToSeconds(item.start);
      return {
        findingId,
        item,
        rawStartSeconds,
      };
    });

    await setStage('extracting_frames');
    const extraction = await extractEvidenceFrames(
      input.videoBuffer,
      input.mimeType,
      preparedFindings.map((p) => ({
        findingId: p.findingId,
        startSeconds: p.rawStartSeconds,
      })),
    );

    if (extraction.frames.size > 0) {
      await setStage('redacting_privacy');
      for (const [findingId, frameBuffer] of extraction.frames.entries()) {
        const redacted = await redactFramePrivacy(frameBuffer, 'image/jpeg');
        extraction.frames.set(findingId, redacted.buffer);
      }
    }

    await setStage('saving');
    const savedFindings: Finding[] = [];
    for (const { findingId, item, rawStartSeconds } of preparedFindings) {
      const clampedStartSeconds = clampTimestampSeconds(
        rawStartSeconds,
        extraction.durationSeconds,
      );
      const frameBuffer = extraction.frames.get(findingId);
      let framePath: string | undefined;

      if (frameBuffer) {
        const objectPath = `frames/${input.auditId}/${findingId}.jpg`;
        framePath = await storage.media.saveBuffer(objectPath, frameBuffer, 'image/jpeg');
      }

      const guideline = getGuidelineForBarrier(item.type);
      const finding: Finding = {
        findingId,
        auditId: input.auditId,
        type: item.type,
        severity: item.severity as 1 | 2 | 3 | 4 | 5,
        start: item.start,
        end: item.end,
        startSeconds: clampedStartSeconds,
        ...(framePath ? { framePath } : {}),
        description: item.description,
        ...(item.estimate
          ? {
              estimate: {
                ...item.estimate,
                isMeasured: false,
              },
            }
          : {}),
        confidence: item.confidence,
        alternativesSeen: item.alternatives_seen,
        guidelineClause: guideline.clause,
        contributorVerdict: 'pending',
      };

      await storage.repo.upsertFinding(finding);
      savedFindings.push(finding);
    }

    // Optionally discard raw video after findings and evidence frames are safely persisted.
    let videoPath = currentAudit.videoPath;
    if (env.DISCARD_RAW_VIDEO && videoPath) {
      try {
        await storage.media.deleteObject(videoPath);
        videoPath = undefined;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[analysis] Failed to discard raw video ${videoPath}: ${msg}`);
      }
    }

    const updatedAudit: Audit = {
      ...currentAudit,
      modelId,
      status: 'draft',
      progressStage: 'complete',
      errorMessage: undefined,
      routeSummary: analysis.route_summary,
      segments: analysis.segments,
      positives: analysis.positives,
      unclear: analysis.unclear,
      ...(videoPath ? { videoPath } : { videoPath: undefined }),
      ...(voiceNoteTranscript !== undefined ? { voiceNoteTranscript } : {}),
    };

    await storage.repo.upsertAudit(updatedAudit);
  } catch (err) {
    const friendly = toFriendlyErrorMessage(err);
    const failedAudit: Audit = {
      ...currentAudit,
      modelId: currentAudit.modelId || MODEL_CONFIG.video,
      status: 'failed',
      progressStage: 'failed',
      errorMessage: friendly,
    };
    await storage.repo.upsertAudit(failedAudit).catch(() => {
      // Avoid unhandled rejection if repository persistence itself is unavailable.
    });
  }
}
