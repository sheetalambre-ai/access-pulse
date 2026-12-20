import { GoogleGenAI } from '@google/genai';
import { env } from './env.js';

/**
 * Single source of truth for all Gemini model IDs.
 * Blueprint candidate IDs are used ONLY as defaults and MUST be verified
 * against the active API key via `npm run verify:models`.
 * Never hardcode model IDs anywhere else in the codebase.
 */
export const MODEL_CONFIG = {
  video: process.env.GEMINI_VIDEO_MODEL ?? 'gemini-3.8-flash',
  live: process.env.GEMINI_LIVE_MODEL ?? 'gemini-3.8-live',
  tts: process.env.GEMINI_TTS_MODEL ?? 'gemini-3.8-flash-tts',
  transcribe: process.env.GEMINI_TRANSCRIBE_MODEL ?? 'gemini-3.5-transcribe',
  report: process.env.GEMINI_REPORT_MODEL ?? 'gemini-3.8-flash',
  apiVersion: env.GOOGLE_GENAI_API_VERSION,
} as const;

export function hasGeminiApiKey(): boolean {
  return env.GEMINI_API_KEY.trim().length > 0;
}

export function hasMapsApiKey(): boolean {
  return env.GOOGLE_MAPS_API_KEY.trim().length > 0;
}

export function getGenAIClient(options?: {
  beta?: boolean;
  apiVersion?: 'v1' | 'v1beta' | 'v1alpha';
}): GoogleGenAI {
  if (!hasGeminiApiKey()) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Copy .env.example to .env and add your Google AI Studio API key.',
    );
  }
  const apiVersion = options?.apiVersion ?? (options?.beta ? 'v1beta' : undefined);
  return new GoogleGenAI({
    apiKey: env.GEMINI_API_KEY,
    ...(apiVersion ? { httpOptions: { apiVersion } } : {}),
  });
}
