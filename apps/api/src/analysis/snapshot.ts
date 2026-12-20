import { Type, type Schema } from '@google/genai';
import {
  VISION_FEATURE_CATEGORIES,
  type LanguageCode,
  type MobilityProfile,
  type VisionAssistVisibleFeature,
  type VisionFeatureCategory,
  type VisualEvidenceProvenance,
} from '@accesspulse/shared';
import { MODEL_CONFIG, getGenAIClient, hasGeminiApiKey } from '../config/models.js';
import { stripJsonCodeFences } from './gemini.js';
import { stripMimeParameters } from './schema.js';

export interface ArrivalSnapshotResult {
  answerText: string;
  modelId: string;
  detectedHazards: string[];
  visibleFeatures: VisionAssistVisibleFeature[];
  observations: string[];
  limitations: string[];
  provenance: VisualEvidenceProvenance;
}

const DETERMINISTIC_SINGLE_PHOTO_LIMITATIONS = [
  'Single-photo visual observation only — not a physical measurement and cannot verify a complete entrance route.',
  'Cannot inspect areas outside the frame, behind doors, or around corners.',
];

const SNAPSHOT_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  required: ['answerText', 'detectedHazards', 'visibleFeatures', 'limitations'],
  properties: {
    answerText: {
      type: Type.STRING,
      description: 'Calm, honest arrival guidance in <= 40 words covering immediate visible features, surface safety, and caveats. Never declare a complete route accessible.',
    },
    detectedHazards: {
      type: Type.ARRAY,
      description: 'Short plain-language labels of visible immediate hazards (e.g., "wet tiles", "visible steps", "parked auto blocking ramp").',
      items: {
        type: Type.STRING,
      },
    },
    visibleFeatures: {
      type: Type.ARRAY,
      description: 'Visible architectural or temporary features observed strictly within the photo frame. Observations only — never exact measurements.',
      items: {
        type: Type.OBJECT,
        required: ['category', 'observation'],
        properties: {
          category: {
            type: Type.STRING,
            enum: [...VISION_FEATURE_CATEGORIES],
          },
          observation: {
            type: Type.STRING,
            description: 'Plain-language visual observation without fabricating centimetre or slope measurements.',
          },
        },
      },
    },
    limitations: {
      type: Type.ARRAY,
      description: 'Short statements of what cannot be confirmed from this photo (e.g., blurry lighting, obstructed view, unseen doorway).',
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

function buildSnapshotProvenance(retrievedAt: string, extraLimitations: string[]): VisualEvidenceProvenance {
  const uniqueLimitations = Array.from(
    new Set([...DETERMINISTIC_SINGLE_PHOTO_LIMITATIONS, ...extraLimitations]),
  ).slice(0, 6);
  return {
    sourceType: 'user_camera_assist',
    provenanceClass: 'COMMUNITY_REPORT',
    sourceName: 'Gemini Camera Assist (user photo)',
    retrievedAt,
    attributions: [{ displayName: 'User-provided photograph analyzed by Gemini' }],
    verificationStatus: 'external_unverified',
    limitations: uniqueLimitations,
  };
}

function normalizeVisibleFeatures(raw: unknown): VisionAssistVisibleFeature[] {
  if (!Array.isArray(raw)) return [];
  const validCategories = new Set<string>(VISION_FEATURE_CATEGORIES);
  const out: VisionAssistVisibleFeature[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as { category?: unknown; observation?: unknown };
    const cat = typeof obj.category === 'string' && validCategories.has(obj.category)
      ? (obj.category as VisionFeatureCategory)
      : 'other';
    const obs = typeof obj.observation === 'string' ? obj.observation.trim() : '';
    if (!obs) continue;
    // Always enforce isMeasurement: false — single photos cannot produce physical measurements.
    out.push({ category: cat, observation: obs.slice(0, 180), isMeasurement: false });
    if (out.length >= 10) break;
  }
  return out;
}

function normalizeStringList(raw: unknown, max = 8): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim().slice(0, 180))
    .slice(0, max);
}

export async function analyzeArrivalSnapshot(input: {
  imageBuffer: Buffer;
  mimeType: string;
  language: LanguageCode;
  profile: MobilityProfile;
  question?: string;
}): Promise<ArrivalSnapshotResult> {
  const retrievedAt = new Date().toISOString();
  if (!hasGeminiApiKey()) {
    const limitations = [...DETERMINISTIC_SINGLE_PHOTO_LIMITATIONS, 'Gemini API key is not configured.'];
    return {
      answerText: FALLBACK_NO_KEY_MESSAGE,
      modelId: 'unavailable',
      detectedHazards: [],
      visibleFeatures: [],
      observations: [],
      limitations,
      provenance: buildSnapshotProvenance(retrievedAt, limitations),
    };
  }

  const modelId = MODEL_CONFIG.video;
  const cleanMime = stripMimeParameters(input.mimeType, 'image/jpeg');
  const languageName = LANGUAGE_NAMES[input.language] ?? 'English';
  const t = input.profile.thresholds;

  const prompt = [
    `You are AccessPulse Live Assist, helping a traveler inspect a user-provided photograph of an entrance or approach.`,
    `Respond in ${languageName}.`,
    `Traveler mobility profile: ${input.profile.preset}.`,
    `Thresholds: maxStepCount=${t.maxStepCount}, maxStepHeightCm=${t.maxStepHeightCm}, canUseSteepRampAlone=${t.canUseSteepRampAlone}, needsHandrails=${t.needsHandrails}, needsTactilePaving=${t.needsTactilePaving}, needsGoodLighting=${t.needsGoodLighting}, minWidthCm=${t.minWidthCm}.`,
    input.question?.trim()
      ? `Traveler question: "${input.question.trim()}"`
      : 'Describe visible steps, kerbs, ramps, obstructions, doorway features, and surface conditions immediately ahead.',
    'Rules:',
    '- answerText must be at most 40 words, calm, honest, focused on immediate visible observations and safety caveats.',
    '- Populate visibleFeatures using categories: steps, kerb, ramp, obstruction, doorway, surface, lighting, other.',
    '- Strictly separate observations from measurements: NEVER fabricate exact centimetre heights, widths, or ramp slope percentages unless a physical measuring tool is clearly readable.',
    '- NEVER infer unseen areas or declare a complete route accessible from a single photograph.',
    '- Explicitly note in limitations if the image is blurry, dark, cropped, angled, or obstructed.',
    'Return ONLY JSON matching the schema.',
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
      const limitations = [...DETERMINISTIC_SINGLE_PHOTO_LIMITATIONS, 'Photo could not be interpreted clearly.'];
      return {
        answerText: 'I could not read a clear scene from this photo. Please try capturing again in better lighting.',
        modelId,
        detectedHazards: [],
        visibleFeatures: [],
        observations: [],
        limitations,
        provenance: buildSnapshotProvenance(retrievedAt, limitations),
      };
    }

    try {
      const parsed = JSON.parse(cleaned) as {
        answerText?: unknown;
        detectedHazards?: unknown;
        visibleFeatures?: unknown;
        limitations?: unknown;
      };
      const answerText =
        typeof parsed.answerText === 'string' && parsed.answerText.trim().length > 0
          ? parsed.answerText.trim()
          : cleaned.slice(0, 260);
      const detectedHazards = normalizeStringList(parsed.detectedHazards, 8);
      const visibleFeatures = normalizeVisibleFeatures(parsed.visibleFeatures);
      const observations = visibleFeatures.map((f) => f.observation);
      const extraLimitations = normalizeStringList(parsed.limitations, 5);
      const limitations = Array.from(
        new Set([...DETERMINISTIC_SINGLE_PHOTO_LIMITATIONS, ...extraLimitations]),
      );
      return {
        answerText,
        modelId,
        detectedHazards,
        visibleFeatures,
        observations,
        limitations,
        provenance: buildSnapshotProvenance(retrievedAt, limitations),
      };
    } catch {
      const limitations = [...DETERMINISTIC_SINGLE_PHOTO_LIMITATIONS];
      return {
        answerText: cleaned.slice(0, 260),
        modelId,
        detectedHazards: [],
        visibleFeatures: [],
        observations: [],
        limitations,
        provenance: buildSnapshotProvenance(retrievedAt, limitations),
      };
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[snapshot] Arrival snapshot analysis failed: ${msg}`);
    const limitations = [...DETERMINISTIC_SINGLE_PHOTO_LIMITATIONS, 'Camera analysis request failed temporarily.'];
    return {
      answerText: 'Camera analysis is temporarily unavailable. Please check the verified entrance route findings instead.',
      modelId,
      detectedHazards: [],
      visibleFeatures: [],
      observations: [],
      limitations,
      provenance: buildSnapshotProvenance(retrievedAt, limitations),
    };
  }
}
