import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ffmpegStaticPath from 'ffmpeg-static';
import { clampTimestampSeconds, stripMimeParameters } from './schema.js';

export const MAX_UPLOAD_VIDEO_SECONDS = 90;
const DURATION_TOLERANCE_SECONDS = 0.5;

function resolveFfmpegBinary(override?: string | null): string | null {
  if (override !== undefined) return override;
  const envPath = process.env.FFMPEG_PATH?.trim();
  if (envPath) return envPath;
  return ffmpegStaticPath || null;
}

export interface FrameExtractionTarget {
  findingId: string;
  startSeconds: number;
}

export interface FrameExtractionResult {
  durationSeconds: number | null;
  frames: Map<string, Buffer>;
}

export interface VideoValidationResult {
  valid: boolean;
  durationSeconds: number | null;
  code?: 'INVALID_VIDEO_FILE' | 'VIDEO_TOO_LONG';
  reason?: string;
}

/**
 * Parse `Duration: HH:MM:SS.xx` from ffmpeg stderr output.
 * Returns null if no valid duration line is present.
 */
export function parseFfmpegDuration(stderr: string): number | null {
  const match = /Duration:\s*(\d{2,}):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(stderr);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || !Number.isFinite(seconds)) {
    return null;
  }
  const total = hours * 3600 + minutes * 60 + seconds;
  return total > 0 ? total : null;
}

function parseLastProgressTime(stderr: string): number | null {
  const regex = /time=(\d{2,}):(\d{2}):(\d{2}(?:\.\d+)?)/g;
  let match: RegExpExecArray | null;
  let lastSeconds: number | null = null;
  while ((match = regex.exec(stderr)) !== null) {
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    const seconds = Number(match[3]);
    if (Number.isFinite(hours) && Number.isFinite(minutes) && Number.isFinite(seconds)) {
      const total = hours * 3600 + minutes * 60 + seconds;
      if (total > 0) lastSeconds = total;
    }
  }
  return lastSeconds;
}

function getFileExtensionForVideoMime(mimeType: string): string {
  const base = stripMimeParameters(mimeType, 'video/mp4');
  if (base === 'video/webm') return '.webm';
  if (base === 'video/quicktime') return '.mov';
  if (base === 'video/x-matroska') return '.mkv';
  return '.mp4';
}

function runFfmpeg(
  binaryPath: string,
  args: string[],
  timeoutMs: number,
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return new Promise((resolve) => {
    execFile(
      binaryPath,
      args,
      { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        const exitCode =
          error && typeof (error as NodeJS.ErrnoException & { code?: unknown }).code === 'number'
            ? Number((error as { code: number }).code)
            : error
              ? 1
              : 0;
        resolve({
          stdout: typeof stdout === 'string' ? stdout : String(stdout),
          stderr: typeof stderr === 'string' ? stderr : String(stderr),
          exitCode,
        });
      },
    );
  });
}

/**
 * Probe video duration via `ffmpeg -i` (ffmpeg-static does not bundle ffprobe).
 */
export async function probeVideoDuration(
  videoFilePath: string,
  binaryPath?: string | null,
): Promise<number | null> {
  const resolved = resolveFfmpegBinary(binaryPath);
  if (!resolved) return null;
  const result = await runFfmpeg(resolved, ['-hide_banner', '-i', videoFilePath], 15_000);
  return parseFfmpegDuration(result.stderr);
}

/**
 * Validates that an uploaded video buffer contains a decodable video stream and
 * does not exceed the 90-second maximum duration limit.
 */
export async function validateUploadedVideo(
  videoBuffer: Buffer,
  mimeType: string,
  options?: { binaryPath?: string | null; maxSeconds?: number },
): Promise<VideoValidationResult> {
  if (videoBuffer.length === 0) {
    return {
      valid: false,
      durationSeconds: null,
      code: 'INVALID_VIDEO_FILE',
      reason: 'Uploaded video file is empty.',
    };
  }

  const binaryPath = resolveFfmpegBinary(options?.binaryPath);
  if (!binaryPath) {
    return { valid: true, durationSeconds: null };
  }

  const maxSeconds = options?.maxSeconds ?? MAX_UPLOAD_VIDEO_SECONDS;
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'accesspulse-probe-'));
  const ext = getFileExtensionForVideoMime(mimeType);
  const inputPath = path.join(tempDir, `probe${ext}`);

  try {
    await fs.writeFile(inputPath, videoBuffer);
    const probe = await runFfmpeg(binaryPath, ['-hide_banner', '-i', inputPath], 15_000);
    const hasVideoStream = /Stream\s+#\d+:\d+.*Video:/i.test(probe.stderr);
    const invalidData = /Invalid data found when processing input/i.test(probe.stderr);

    if (!hasVideoStream || invalidData) {
      return {
        valid: false,
        durationSeconds: null,
        code: 'INVALID_VIDEO_FILE',
        reason: 'Uploaded file is not a valid readable video clip.',
      };
    }

    let durationSeconds = parseFfmpegDuration(probe.stderr);

    // Browser MediaRecorder WebM files sometimes omit header duration ("Duration: N/A");
    // decode stream timestamps to null sink to measure actual duration.
    if (durationSeconds === null) {
      const decodeProbe = await runFfmpeg(
        binaryPath,
        ['-hide_banner', '-i', inputPath, '-f', 'null', '-'],
        20_000,
      );
      durationSeconds = parseLastProgressTime(decodeProbe.stderr);
    }

    if (durationSeconds !== null && durationSeconds > maxSeconds + DURATION_TOLERANCE_SECONDS) {
      return {
        valid: false,
        durationSeconds,
        code: 'VIDEO_TOO_LONG',
        reason: `Video duration (${Math.round(durationSeconds)}s) exceeds the ${maxSeconds}-second limit.`,
      };
    }

    return { valid: true, durationSeconds };
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/**
 * Extract one JPEG evidence frame per finding from a video buffer using ffmpeg-static.
 * Writes the video once to a temp directory, probes duration, clamps seek timestamps,
 * extracts frames, and removes the temp directory in `finally`.
 */
export async function extractEvidenceFrames(
  videoBuffer: Buffer,
  mimeType: string,
  targets: FrameExtractionTarget[],
  options?: { binaryPath?: string | null },
): Promise<FrameExtractionResult> {
  const frames = new Map<string, Buffer>();
  if (targets.length === 0 || videoBuffer.length === 0) {
    return { durationSeconds: null, frames };
  }

  const binaryPath = resolveFfmpegBinary(options?.binaryPath);
  if (!binaryPath) {
    console.warn('[analysis] ffmpeg binary is unavailable; skipping frame extraction.');
    return { durationSeconds: null, frames };
  }

  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'accesspulse-frames-'));
  const ext = getFileExtensionForVideoMime(mimeType);
  const inputPath = path.join(tempDir, `route${ext}`);

  try {
    await fs.writeFile(inputPath, videoBuffer);
    const durationSeconds = await probeVideoDuration(inputPath, binaryPath);

    for (const target of targets) {
      const seekSeconds = clampTimestampSeconds(target.startSeconds, durationSeconds);
      const outputPath = path.join(tempDir, `${target.findingId}.jpg`);

      const result = await runFfmpeg(
        binaryPath,
        [
          '-hide_banner',
          '-loglevel',
          'error',
          '-y',
          '-ss',
          seekSeconds.toFixed(3),
          '-i',
          inputPath,
          '-frames:v',
          '1',
          '-q:v',
          '3',
          '-f',
          'image2',
          outputPath,
        ],
        20_000,
      );

      if (result.exitCode !== 0) {
        console.warn(
          `[analysis] Failed to extract frame for ${target.findingId} at ${seekSeconds}s: ${result.stderr.trim() || `exit ${result.exitCode}`}`,
        );
        continue;
      }

      try {
        const frameBuffer = await fs.readFile(outputPath);
        if (frameBuffer.length > 0) {
          frames.set(target.findingId, frameBuffer);
        }
      } catch {
        console.warn(`[analysis] Extracted frame missing for ${target.findingId} at ${seekSeconds}s.`);
      }
    }

    return { durationSeconds, frames };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[analysis] Frame extraction failed: ${message}`);
    return { durationSeconds: null, frames };
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {
      // Best-effort cleanup of temp directory.
    });
  }
}
