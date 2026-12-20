import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Type, type Schema } from '@google/genai';
import ffmpegStaticPath from 'ffmpeg-static';
import { MODEL_CONFIG, getGenAIClient, hasGeminiApiKey } from '../config/models.js';
import { stripJsonCodeFences } from './gemini.js';
import { stripMimeParameters } from './schema.js';

const MAX_BLUR_BOXES = 12;
const MIN_BOX_PIXELS = 8;

export interface BoundingBox {
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
  kind: 'face' | 'license_plate';
}

export interface PrivacyBlurResult {
  buffer: Buffer;
  blurredRegions: number;
  applied: boolean;
}

interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const PRIVACY_DETECTION_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  required: ['boxes'],
  properties: {
    boxes: {
      type: Type.ARRAY,
      description: 'Normalized 0..1000 bounding boxes around identifiable human faces and readable vehicle license plates.',
      items: {
        type: Type.OBJECT,
        required: ['ymin', 'xmin', 'ymax', 'xmax', 'kind'],
        properties: {
          ymin: { type: Type.INTEGER, minimum: 0, maximum: 1000 },
          xmin: { type: Type.INTEGER, minimum: 0, maximum: 1000 },
          ymax: { type: Type.INTEGER, minimum: 0, maximum: 1000 },
          xmax: { type: Type.INTEGER, minimum: 0, maximum: 1000 },
          kind: { type: Type.STRING, enum: ['face', 'license_plate'] },
        },
      },
    },
  },
};

function resolveFfmpegBinary(override?: string | null): string | null {
  if (override !== undefined) return override;
  const envPath = process.env.FFMPEG_PATH?.trim();
  if (envPath) return envPath;
  return ffmpegStaticPath || null;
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

function parseImageDimensions(stderr: string): { width: number; height: number } | null {
  const match = /Stream\s+#0:0[^\n]*?\b(\d{2,5})x(\d{2,5})\b/.exec(stderr)
    ?? /Stream\s+#\d+:\d+[^\n]*Video:[^\n]*?\b(\d{2,5})x(\d{2,5})\b/.exec(stderr);
  if (!match) return null;
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < MIN_BOX_PIXELS || height < MIN_BOX_PIXELS) {
    return null;
  }
  return { width, height };
}

function toClampedPixelRects(
  boxes: BoundingBox[],
  width: number,
  height: number,
): PixelRect[] {
  const rects: PixelRect[] = [];
  for (const box of boxes) {
    if (rects.length >= MAX_BLUR_BOXES) break;
    if (box.kind !== 'face' && box.kind !== 'license_plate') continue;
    if (
      !Number.isFinite(box.ymin) ||
      !Number.isFinite(box.xmin) ||
      !Number.isFinite(box.ymax) ||
      !Number.isFinite(box.xmax)
    ) {
      continue;
    }

    const ymin = Math.max(0, Math.min(1000, box.ymin));
    const xmin = Math.max(0, Math.min(1000, box.xmin));
    const ymax = Math.max(0, Math.min(1000, box.ymax));
    const xmax = Math.max(0, Math.min(1000, box.xmax));
    if (ymax <= ymin || xmax <= xmin) continue;

    let x = Math.floor((xmin / 1000) * width);
    let y = Math.floor((ymin / 1000) * height);
    let w = Math.ceil(((xmax - xmin) / 1000) * width);
    let h = Math.ceil(((ymax - ymin) / 1000) * height);

    if (w < MIN_BOX_PIXELS) w = Math.min(MIN_BOX_PIXELS, width);
    if (h < MIN_BOX_PIXELS) h = Math.min(MIN_BOX_PIXELS, height);

    x = Math.max(0, Math.min(x, width - w));
    y = Math.max(0, Math.min(y, height - h));
    w = Math.min(w, width - x);
    h = Math.min(h, height - y);

    if (w >= MIN_BOX_PIXELS && h >= MIN_BOX_PIXELS) {
      rects.push({ x, y, w, h });
    }
  }
  return rects;
}

function buildBlurFilterGraph(rects: PixelRect[]): { filterComplex: string; outputLabel: string } {
  const splitLabels = ['[base]', ...rects.map((_, i) => `[s${i}]`)];
  const parts: string[] = [`[0:v]split=${rects.length + 1}${splitLabels.join('')}`];

  for (let i = 0; i < rects.length; i++) {
    const r = rects[i]!;
    // Compute safe integer radii in JS so there are zero commas/expressions needing escaping in ffmpeg.
    // Chroma plane in 4:2:0 JPEG is half resolution, so cap chroma radius safely below min(cw, ch)/2.
    const lumaRadius = Math.max(1, Math.min(16, Math.floor(Math.min(r.w, r.h) / 4)));
    const chromaRadius = Math.max(1, Math.min(lumaRadius, Math.floor(Math.min(r.w, r.h) / 8)));
    parts.push(`[s${i}]crop=${r.w}:${r.h}:${r.x}:${r.y},boxblur=${lumaRadius}:2:${chromaRadius}:2[b${i}]`);
  }

  let currentBase = '[base]';
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i]!;
    const out = `[o${i}]`;
    parts.push(`${currentBase}[b${i}]overlay=${r.x}:${r.y}${out}`);
    currentBase = out;
  }

  return { filterComplex: parts.join(';'), outputLabel: currentBase };
}

/**
 * Blur normalized 0..1000 bounding boxes inside a JPEG buffer using ffmpeg-static.
 * Returns the original buffer untouched if boxes are empty, buffer is empty,
 * dimensions cannot be probed, or ffmpeg is unavailable.
 */
export async function blurRegionsInJpeg(
  imageBuffer: Buffer,
  boxes: BoundingBox[],
  options?: { binaryPath?: string | null },
): Promise<Buffer> {
  if (imageBuffer.length === 0 || boxes.length === 0) {
    return imageBuffer;
  }

  const binaryPath = resolveFfmpegBinary(options?.binaryPath);
  if (!binaryPath) {
    console.warn('[privacy] ffmpeg binary is unavailable; skipping privacy blur.');
    return imageBuffer;
  }

  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'accesspulse-privacy-'));
  const inputPath = path.join(tempDir, 'input.jpg');
  const outputPath = path.join(tempDir, 'output.jpg');

  try {
    await fs.writeFile(inputPath, imageBuffer);

    const probe = await runFfmpeg(binaryPath, ['-hide_banner', '-i', inputPath], 15_000);
    const dims = parseImageDimensions(probe.stderr);
    if (!dims) {
      console.warn('[privacy] Could not determine image dimensions; skipping privacy blur.');
      return imageBuffer;
    }

    const rects = toClampedPixelRects(boxes, dims.width, dims.height);
    if (rects.length === 0) {
      return imageBuffer;
    }

    const { filterComplex, outputLabel } = buildBlurFilterGraph(rects);
    const result = await runFfmpeg(
      binaryPath,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-i',
        inputPath,
        '-filter_complex',
        filterComplex,
        '-map',
        outputLabel,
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
      console.warn(`[privacy] ffmpeg blur failed: ${result.stderr.trim() || `exit ${result.exitCode}`}`);
      return imageBuffer;
    }

    const outputBuffer = await fs.readFile(outputPath);
    if (outputBuffer.length === 0) {
      return imageBuffer;
    }

    return outputBuffer;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[privacy] Failed to blur image regions: ${msg}`);
    return imageBuffer;
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/**
 * Ask Gemini to locate identifiable human faces and readable vehicle license plates
 * using normalized 0..1000 bounding boxes. Never throws; returns [] on any error.
 */
export async function detectPrivacyRegionsWithGemini(
  imageBuffer: Buffer,
  mimeType: string,
): Promise<BoundingBox[]> {
  if (imageBuffer.length === 0 || !hasGeminiApiKey()) {
    return [];
  }

  try {
    const ai = getGenAIClient();
    const cleanMime = stripMimeParameters(mimeType, 'image/jpeg');

    const response = await ai.models.generateContent({
      model: MODEL_CONFIG.video,
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                data: imageBuffer.toString('base64'),
                mimeType: cleanMime,
              },
            },
            {
              text: [
                'Detect ONLY identifiable human faces (kind: "face") and readable vehicle license plates (kind: "license_plate") in this street/entrance image.',
                'Return normalized integer bounding boxes in 0..1000 coordinates (ymin, xmin, ymax, xmax).',
                'Do NOT box accessibility barriers, ramps, steps, signs, reflections without clear faces, or distant unreadable blobs.',
                'If none are present, return { "boxes": [] }.',
              ].join(' '),
            },
          ],
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: PRIVACY_DETECTION_RESPONSE_SCHEMA,
        temperature: 0.1,
      },
    });

    const cleaned = stripJsonCodeFences(response.text ?? '');
    if (!cleaned) return [];

    const parsed = JSON.parse(cleaned) as { boxes?: unknown };
    if (!Array.isArray(parsed.boxes)) return [];

    const validBoxes: BoundingBox[] = [];
    for (const raw of parsed.boxes) {
      if (validBoxes.length >= MAX_BLUR_BOXES) break;
      if (!raw || typeof raw !== 'object') continue;
      const b = raw as Partial<BoundingBox>;
      if (b.kind !== 'face' && b.kind !== 'license_plate') continue;
      if (
        typeof b.ymin !== 'number' ||
        typeof b.xmin !== 'number' ||
        typeof b.ymax !== 'number' ||
        typeof b.xmax !== 'number' ||
        !Number.isFinite(b.ymin) ||
        !Number.isFinite(b.xmin) ||
        !Number.isFinite(b.ymax) ||
        !Number.isFinite(b.xmax)
      ) {
        continue;
      }
      if (b.ymax <= b.ymin || b.xmax <= b.xmin) continue;
      validBoxes.push({
        ymin: Math.max(0, Math.min(1000, Math.round(b.ymin))),
        xmin: Math.max(0, Math.min(1000, Math.round(b.xmin))),
        ymax: Math.max(0, Math.min(1000, Math.round(b.ymax))),
        xmax: Math.max(0, Math.min(1000, Math.round(b.xmax))),
        kind: b.kind,
      });
    }

    return validBoxes;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[privacy] Gemini privacy detection failed (continuing unblurred): ${msg}`);
    return [];
  }
}

/**
 * Redact identifiable human faces and readable license plates in an evidence frame.
 * Returns immediately without calling Gemini when GEMINI_API_KEY is unset.
 */
export async function redactFramePrivacy(
  imageBuffer: Buffer,
  mimeType = 'image/jpeg',
): Promise<PrivacyBlurResult> {
  if (imageBuffer.length === 0 || !hasGeminiApiKey()) {
    return { buffer: imageBuffer, blurredRegions: 0, applied: false };
  }

  const boxes = await detectPrivacyRegionsWithGemini(imageBuffer, mimeType);
  if (boxes.length === 0) {
    return { buffer: imageBuffer, blurredRegions: 0, applied: false };
  }

  const blurred = await blurRegionsInJpeg(imageBuffer, boxes);
  const applied = Buffer.compare(blurred, imageBuffer) !== 0;

  return {
    buffer: blurred,
    blurredRegions: applied ? boxes.slice(0, MAX_BLUR_BOXES).length : 0,
    applied,
  };
}
