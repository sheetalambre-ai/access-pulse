import { Type, type Schema } from '@google/genai';
import type { LanguageCode, MobilityProfile } from '@accesspulse/shared';
import { MODEL_CONFIG, getGenAIClient, hasGeminiApiKey } from '../config/models.js';
import { stripJsonCodeFences } from './gemini.js';
import { stripMimeParameters } from './schema.js';

export interface ArrivalSnapshotResult {
  answerText: string;
  modelId: string;
  detectedHazards: string[];
}

const SNAPSHOT_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  required: ['answerText', 'detectedHazards'],
  properties: {
    answerText: {
      type: Type.STRING,
      description: 'Calm, honest arrival guidance in <= 35 words covering immediate obstacles, surface safety, and entrance usability for the user profile.',
    },
    detectedHazards: {
      type: Type.ARRAY,
      description: 'Short plain-language labels of visible immediate hazards (e.g., "wet tiles", "3 concrete steps", "parked auto blocking ramp").',
      items: {
        type: Type.STRING,
      },
    },
  },
};

const LANGUAGE_NAMES: Record<LanguageCode, string> = {
  en: 'English',
  hi: 'Hindi (Devanagari script)',
  mr: 'Marathi (Devanagari script)',
};

const FALLBACK_NO_KEY_MESSAGE =
  'Live camera analysis requires a Gemini API key. Check the verified entrance route findings instead.';

export async function analyzeArrivalSnapshot(input: {
  imageBuffer: Buffer;
  mimeType: string;
  language: LanguageCode;
  profile: MobilityProfile;
  question?: string;
}): Promise<ArrivalSnapshotResult> {
  if (!hasGeminiApiKey()) {
    return {
      answerText: FALLBACK_NO_KEY_MESSAGE,
      modelId: 'unavailable',
      detectedHazards: [],
    };
  }

  const modelId = MODEL_CONFIG.video;
  const cleanMime = stripMimeParameters(input.mimeType, 'image/jpeg');
  const languageName = LANGUAGE_NAMES[input.language] ?? 'English';
  const t = input.profile.thresholds;

  const prompt = [
    `You are AccessPulse Live Assist, helping a traveler arriving at an entrance in real time.`,
    `Respond in ${languageName}.`,
    `Traveler mobility profile: ${input.profile.preset}.`,
    `Thresholds: maxStepCount=${t.maxStepCount}, maxStepHeightCm=${t.maxStepHeightCm}, canUseSteepRampAlone=${t.canUseSteepRampAlone}, needsHandrails=${t.needsHandrails}, needsTactilePaving=${t.needsTactilePaving}, needsGoodLighting=${t.needsGoodLighting}, minWidthCm=${t.minWidthCm}.`,
    input.question?.trim()
      ? `Traveler question: "${input.question.trim()}"`
      : 'Describe what is immediately ahead and whether the path looks safe for this traveler.',
    'Rules: answerText must be at most 35 words, calm, honest, focused on immediate obstacles and surface safety.',
    'Never guess unseen areas or exact dimensions; say if the image is blurry, dark, or obstructed.',
    'Return ONLY JSON with answerText and detectedHazards (array of short hazard phrases).',
  ].join('\n');

  try {
    const ai = getGenAIClient();
    const response = await ai.models.generateContent({
      model: modelId,
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                data: input.imageBuffer.toString('base64'),
                mimeType: cleanMime,
              },
            },
            { text: prompt },
          ],
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: SNAPSHOT_RESPONSE_SCHEMA,
        temperature: 0.2,
      },
    });

    const rawText = (response.text ?? '').trim();
    const cleaned = stripJsonCodeFences(rawText);

    if (!cleaned) {
      return {
        answerText: 'I could not read a clear scene from this photo. Please try capturing again in better lighting.',
        modelId,
        detectedHazards: [],
      };
    }

    try {
      const parsed = JSON.parse(cleaned) as {
        answerText?: unknown;
        detectedHazards?: unknown;
      };
      const answerText =
        typeof parsed.answerText === 'string' && parsed.answerText.trim().length > 0
          ? parsed.answerText.trim()
          : cleaned.slice(0, 260);
      const detectedHazards = Array.isArray(parsed.detectedHazards)
        ? parsed.detectedHazards
            .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
            .map((item) => item.trim())
            .slice(0, 8)
        : [];
      return { answerText, modelId, detectedHazards };
    } catch {
      return {
        answerText: cleaned.slice(0, 260),
        modelId,
        detectedHazards: [],
      };
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[snapshot] Arrival snapshot analysis failed: ${msg}`);
    return {
      answerText: 'Camera analysis is temporarily unavailable. Please check the verified entrance route findings instead.',
      modelId,
      detectedHazards: [],
    };
  }
}
