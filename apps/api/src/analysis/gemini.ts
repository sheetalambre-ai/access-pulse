import fs from 'node:fs';
import path from 'node:path';
import {
  FileState,
  type File as GeminiFile,
  type GoogleGenAI,
  type Part,
} from '@google/genai';
import {
  GeminiAnalysisOutputSchema,
  type GeminiAnalysisOutput,
} from '@accesspulse/shared';
import { WORKSPACE_ROOT } from '../config/env.js';
import { MODEL_CONFIG, getGenAIClient } from '../config/models.js';
import { GEMINI_ANALYSIS_RESPONSE_SCHEMA, stripMimeParameters } from './schema.js';

const FILE_POLL_INTERVAL_MS = 2_000;
const FILE_POLL_TIMEOUT_MS = 120_000;
const VIDEO_ANALYSIS_FPS = 2;

let cachedSystemPrompt: string | null = null;

export function loadVideoAnalysisPrompt(): string {
  if (cachedSystemPrompt !== null) return cachedSystemPrompt;
  const promptPath = path.join(WORKSPACE_ROOT, 'prompts', 'video-analysis.md');
  cachedSystemPrompt = fs.readFileSync(promptPath, 'utf-8').trim();
  return cachedSystemPrompt;
}

/**
 * Remove accidental markdown code fences wrapping a JSON response.
 */
export function stripJsonCodeFences(rawText: string): string {
  const trimmed = rawText.trim();
  const fenced = /^```(?:json)?\s*\r?\n?([\s\S]*?)\r?\n?```$/i.exec(trimmed);
  if (fenced && fenced[1] !== undefined) {
    return fenced[1].trim();
  }
  return trimmed;
}

function formatValidationError(rawText: string): { ok: true; data: GeminiAnalysisOutput } | { ok: false; error: string } {
  const cleaned = stripJsonCodeFences(rawText);
  if (!cleaned) {
    return { ok: false, error: 'Model returned an empty response.' };
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(cleaned);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: `Invalid JSON syntax: ${msg}` };
  }

  const result = GeminiAnalysisOutputSchema.safeParse(parsedJson);
  if (result.success) {
    return { ok: true, data: result.data };
  }

  const issues = result.error.issues
    .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
    .join('; ');
  return { ok: false, error: `Schema validation failed: ${issues}` };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface WaitForActiveOptions {
  pollIntervalMs?: number;
  timeoutMs?: number;
}

/**
 * Upload a video buffer via Gemini Files API and poll until `ACTIVE`.
 */
export async function uploadAndWaitForVideo(
  ai: GoogleGenAI,
  videoBuffer: Buffer,
  mimeType: string,
  displayName: string,
  options?: WaitForActiveOptions,
): Promise<GeminiFile> {
  const cleanMime = stripMimeParameters(mimeType, 'video/mp4');
  const blob = new Blob([new Uint8Array(videoBuffer)], { type: cleanMime });
  let file = await ai.files.upload({
    file: blob,
    config: { mimeType: cleanMime, displayName },
  });

  if (!file.name) {
    throw new Error('Gemini Files API upload returned no file name.');
  }
  const fileName = file.name;

  const pollIntervalMs = options?.pollIntervalMs ?? FILE_POLL_INTERVAL_MS;
  const timeoutMs = options?.timeoutMs ?? FILE_POLL_TIMEOUT_MS;
  const deadline = Date.now() + timeoutMs;

  while (file.state === FileState.PROCESSING || file.state === FileState.STATE_UNSPECIFIED) {
    if (Date.now() >= deadline) {
      throw new Error(`Timed out waiting for uploaded video ${fileName} to become ACTIVE.`);
    }
    await sleep(pollIntervalMs);
    file = await ai.files.get({ name: fileName });
  }

  if (file.state === FileState.FAILED) {
    const detail = file.error?.message ? `: ${file.error.message}` : '';
    throw new Error(`Gemini failed to process uploaded video${detail}`);
  }

  if (!file.uri) {
    throw new Error(`Uploaded video ${fileName} is ACTIVE but missing a URI.`);
  }

  return file;
}

export interface AnalyzeVideoResult {
  analysis: GeminiAnalysisOutput;
  modelId: string;
}

/**
 * Analyse an uploaded route video using `MODEL_CONFIG.video` with `videoMetadata: { fps: 2 }`
 * and structured JSON output. Performs exactly 1 targeted repair retry if JSON parsing or
 * `GeminiAnalysisOutputSchema` validation fails.
 */
export async function analyzeRouteVideo(
  auditId: string,
  videoBuffer: Buffer,
  mimeType: string,
  callbacks?: {
    onStage?: (stage: string) => Promise<void>;
    pollOptions?: WaitForActiveOptions;
  },
): Promise<AnalyzeVideoResult> {
  const ai = getGenAIClient();
  const cleanMime = stripMimeParameters(mimeType, 'video/mp4');
  const systemInstruction = loadVideoAnalysisPrompt();
  const modelId = MODEL_CONFIG.video;

  let uploadedFile: GeminiFile | null = null;
  try {
    await callbacks?.onStage?.('uploading');
    uploadedFile = await uploadAndWaitForVideo(
      ai,
      videoBuffer,
      cleanMime,
      `accesspulse-${auditId}`,
      callbacks?.pollOptions,
    );

    const videoPart: Part = {
      fileData: {
        fileUri: uploadedFile.uri,
        mimeType: uploadedFile.mimeType ?? cleanMime,
      },
      videoMetadata: {
        fps: VIDEO_ANALYSIS_FPS,
      },
    };

    const config = {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: GEMINI_ANALYSIS_RESPONSE_SCHEMA,
      temperature: 0.2,
    };

    await callbacks?.onStage?.('analyzing');
    const firstResponse = await ai.models.generateContent({
      model: modelId,
      contents: [
        {
          role: 'user',
          parts: [
            videoPart,
            {
              text: 'Analyse this drop-off to entrance walking video and return ONLY the JSON matching GeminiAnalysisOutputSchema.',
            },
          ],
        },
      ],
      config,
    });

    const firstRawText = firstResponse.text ?? '';
    await callbacks?.onStage?.('validating');
    const firstCheck = formatValidationError(firstRawText);
    if (firstCheck.ok) {
      return { analysis: firstCheck.data, modelId };
    }

    // Exactly 1 targeted repair retry supplying the exact Zod/JSON error message.
    const repairResponse = await ai.models.generateContent({
      model: modelId,
      contents: [
        {
          role: 'user',
          parts: [
            videoPart,
            {
              text: [
                'Your previous JSON response failed strict schema validation.',
                `Validation error: ${firstCheck.error}`,
                'Fix every issue and return ONLY valid JSON matching GeminiAnalysisOutputSchema with zero-padded MM:SS timestamps, at least 1 segment, and only allowed enum values.',
                `Previous output:\n${firstRawText.slice(0, 8000)}`,
              ].join('\n\n'),
            },
          ],
        },
      ],
      config,
    });

    const secondRawText = repairResponse.text ?? '';
    const secondCheck = formatValidationError(secondRawText);
    if (secondCheck.ok) {
      return { analysis: secondCheck.data, modelId };
    }

    throw new Error(`Gemini output remained invalid after repair retry: ${secondCheck.error}`);
  } finally {
    if (uploadedFile?.name) {
      await ai.files.delete({ name: uploadedFile.name }).catch(() => {
        // Best-effort remote cleanup of uploaded video file.
      });
    }
  }
}

/**
 * Transcribe an optional contributor voice note using `MODEL_CONFIG.transcribe`
 * via `getGenAIClient({ beta: true })`.
 */
export async function transcribeVoiceNote(
  audioBuffer: Buffer,
  mimeType: string,
): Promise<string> {
  if (audioBuffer.length === 0) return '';
  const ai = getGenAIClient({ beta: true });
  const cleanMime = stripMimeParameters(mimeType, 'audio/webm');

  const response = await ai.models.generateContent({
    model: MODEL_CONFIG.transcribe,
    contents: [
      {
        role: 'user',
        parts: [
          {
            inlineData: {
              data: audioBuffer.toString('base64'),
              mimeType: cleanMime,
            },
          },
          {
            text: 'Transcribe this short accessibility route voice note accurately in its original spoken language (English, Hindi, or Marathi). Return only the transcript text.',
          },
        ],
      },
    ],
  });

  return (response.text ?? '').trim();
}
