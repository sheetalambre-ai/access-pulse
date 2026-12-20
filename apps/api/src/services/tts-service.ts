import crypto from 'node:crypto';
import type { GoogleGenAI } from '@google/genai';
import type { LanguageCode } from '@accesspulse/shared';
import { MODEL_CONFIG, getGenAIClient, hasGeminiApiKey } from '../config/models.js';
import type { StorageBundle } from '../storage/index.js';
import { ServiceError } from './errors.js';
import { localizeAccessibilityText } from './localize.js';

const MAX_MEMORY_TTS_CACHE = 120;
const memoryTtsCache = new Map<string, Buffer>();

function getMemoryTts(key: string): Buffer | undefined {
  const hit = memoryTtsCache.get(key);
  if (hit) {
    memoryTtsCache.delete(key);
    memoryTtsCache.set(key, hit);
  }
  return hit;
}

function setMemoryTts(key: string, buf: Buffer): void {
  if (memoryTtsCache.size >= MAX_MEMORY_TTS_CACHE) {
    const oldest = memoryTtsCache.keys().next().value;
    if (oldest !== undefined) memoryTtsCache.delete(oldest);
  }
  memoryTtsCache.set(key, buf);
}

export function clearMemoryTtsCache(): void {
  memoryTtsCache.clear();
}

export interface SynthesizeSpeechRequest {
  text: string;
  language: LanguageCode;
  speechRate?: number;
}

export interface SynthesizeSpeechResult {
  audioBuffer: Buffer;
  cacheKey: string;
  cachePath: string;
  cached: boolean;
}

const BCP47_MAP: Record<LanguageCode, string> = {
  en: 'en-IN',
  hi: 'hi-IN',
  mr: 'mr-IN',
};

/**
 * Removes visual video timestamps like `(00:04)` or `at 00:42` so spoken audio
 * and Q&A transcripts read naturally without reciting seconds aloud.
 */
export function stripTimestampsForSpeech(text: string): string {
  return text
    .replace(/\s*\(\s*\d{1,2}:\d{2}\s*\)/g, '')
    .replace(/\s*\bat\s+\d{1,2}:\d{2}\b/gi, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s+([.,।!?;:])/g, '$1')
    .replace(/\.{2,}/g, '.')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function computeTtsCacheKey(req: SynthesizeSpeechRequest): string {
  const payload = JSON.stringify({
    formatVersion: 3,
    model: MODEL_CONFIG.tts,
    text: stripTimestampsForSpeech(req.text),
    language: req.language,
    speechRate: req.speechRate ?? 1.0,
  });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

function parseSampleRateFromMime(mimeType?: string): number {
  if (!mimeType) return 24000;
  const match = /rate=(\d+)/i.exec(mimeType);
  if (match && match[1]) {
    const rate = Number(match[1]);
    if (Number.isFinite(rate) && rate >= 8000 && rate <= 96000) {
      return rate;
    }
  }
  return 24000;
}

/**
 * Ensures returned audio bytes are wrapped in a valid RIFF/WAV container.
 * If the buffer already starts with "RIFF", it is returned unchanged.
 */
export function ensureWavBuffer(rawAudio: Buffer, mimeType?: string): Buffer {
  if (rawAudio.length >= 12 && rawAudio.subarray(0, 4).toString('ascii') === 'RIFF') {
    return rawAudio;
  }

  const sampleRate = parseSampleRateFromMime(mimeType);
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = rawAudio.length;

  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, rawAudio]);
}

/**
 * Generates spoken audio via MODEL_CONFIG.tts (v1beta) and caches WAV bytes
 * at tts-cache/{sha256}.wav in storage.media.
 */
export async function synthesizeSpeech(
  req: SynthesizeSpeechRequest,
  storage: StorageBundle,
  options?: { client?: Pick<GoogleGenAI, 'models'> },
): Promise<SynthesizeSpeechResult> {
  const rawTrimmed = stripTimestampsForSpeech(req.text);
  const trimmedText =
    req.language === 'hi' || req.language === 'mr'
      ? await localizeAccessibilityText(rawTrimmed, req.language, { client: options?.client })
      : rawTrimmed;
  const speechRate = req.speechRate ?? 1.0;
  const cacheKey = computeTtsCacheKey({ ...req, text: trimmedText, speechRate });
  const cachePath = `tts-cache/${cacheKey}.wav`;

  const memHit = getMemoryTts(cacheKey);
  if (memHit && memHit.length > 0) {
    return {
      audioBuffer: memHit,
      cacheKey,
      cachePath,
      cached: true,
    };
  }

  if (storage.media.readBuffer) {
    const existing = await storage.media.readBuffer(cachePath);
    if (existing && existing.length > 0) {
      setMemoryTts(cacheKey, existing);
      return {
        audioBuffer: existing,
        cacheKey,
        cachePath,
        cached: true,
      };
    }
  }

  if (!options?.client && !hasGeminiApiKey()) {
    throw new ServiceError(
      'GEMINI_API_KEY is not configured for text-to-speech synthesis.',
      503,
      'GEMINI_KEY_MISSING',
    );
  }

  const client = options?.client ?? getGenAIClient({ beta: true });

  let response;
  try {
    // Pass ONLY the text to be spoken — Gemini TTS reads `contents` verbatim,
    // so adding style/pacing instructions would be spoken aloud.
    response = await client.models.generateContent({
      model: MODEL_CONFIG.tts,
      contents: trimmedText,
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          languageCode: BCP47_MAP[req.language],
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: 'Kore',
            },
          },
        },
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new ServiceError(
      `TTS synthesis failed: ${msg}`,
      502,
      'TTS_FAILED',
    );
  }

  const parts = response.candidates?.[0]?.content?.parts ?? [];
  const audioPart = parts.find((p) => p.inlineData?.data);
  const base64Data = audioPart?.inlineData?.data;
  const mimeType = audioPart?.inlineData?.mimeType;

  if (!base64Data) {
    throw new ServiceError(
      'TTS model returned no audio data.',
      502,
      'TTS_EMPTY_RESPONSE',
    );
  }

  const rawBuffer = Buffer.from(base64Data, 'base64');
  const wavBuffer = ensureWavBuffer(rawBuffer, mimeType);
  setMemoryTts(cacheKey, wavBuffer);
  await storage.media.saveBuffer(cachePath, wavBuffer, 'audio/wav');

  return {
    audioBuffer: wavBuffer,
    cacheKey,
    cachePath,
    cached: false,
  };
}
