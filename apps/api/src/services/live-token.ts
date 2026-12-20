import fs from 'node:fs';
import path from 'node:path';
import { Modality, Type, type FunctionDeclaration, type GoogleGenAI } from '@google/genai';
import {
  PROFILE_PRESETS,
  type LanguageCode,
  type MobilityProfile,
} from '@accesspulse/shared';
import { WORKSPACE_ROOT } from '../config/env.js';
import { MODEL_CONFIG, getGenAIClient, hasGeminiApiKey } from '../config/models.js';
import { ServiceError } from './errors.js';

export interface LiveTokenRequest {
  language: LanguageCode;
  profile: MobilityProfile;
  placeId?: string;
}

export interface LiveTokenResponse {
  token: string;
  model: string;
  expiresAt: string;
  systemInstruction: string;
  tools: FunctionDeclaration[];
}

const LANGUAGE_LABELS: Record<LanguageCode, string> = {
  en: 'English',
  hi: 'Hindi (हिन्दी)',
  mr: 'Marathi (मराठी)',
};

const PROMPT_PATH = path.join(WORKSPACE_ROOT, 'prompts', 'live-voice-system.md');
let cachedPromptTemplate: string | null = null;

function loadLiveSystemPrompt(): string {
  if (cachedPromptTemplate) return cachedPromptTemplate;
  if (fs.existsSync(PROMPT_PATH)) {
    cachedPromptTemplate = fs.readFileSync(PROMPT_PATH, 'utf-8').trim();
    return cachedPromptTemplate;
  }
  cachedPromptTemplate = [
    'You are AccessPulse, a calm voice-first accessibility assistant for the last 100 metres.',
    'Keep initial replies under 25 words and offer details.',
    'Never invent accessibility facts outside tool results.',
  ].join(' ');
  return cachedPromptTemplate;
}

export const LIVE_VOICE_TOOLS: FunctionDeclaration[] = [
  {
    name: 'find_place',
    description:
      'Search AccessPulse places by building name, road, or landmark. Returns matching places with their placeId and Google Maps baseline.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Place name or search text, e.g. "Ruby Hall Clinic" or "PMC".',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_place_summary',
    description:
      'Get the deterministic verdict summary and ranked entrances (best-first) for a place tailored to the user mobility profile.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        placeId: {
          type: Type.STRING,
          description: 'The placeId returned by find_place.',
        },
      },
      required: ['placeId'],
    },
  },
  {
    name: 'get_entrance_details',
    description:
      'Get detailed findings, timestamps, positive features, and unclear items for a specific entrance.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        entranceId: {
          type: Type.STRING,
          description: 'The entranceId returned by get_place_summary.',
        },
      },
      required: ['entranceId'],
    },
  },
  {
    name: 'get_finding',
    description:
      'Get detailed evidence for a single barrier finding, including its video frame, impact, and Harmonised Guidelines 2021 clause.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        findingId: {
          type: Type.STRING,
          description: 'The findingId returned by get_place_summary or get_entrance_details.',
        },
      },
      required: ['findingId'],
    },
  },
  {
    name: 'get_live_pulse',
    description:
      'Get live 6-hour community Access Pulse status check-ins (e.g., temporary scooter blockage, broken lift, new hazard, or clear right now) for a place. Never treat these as overwriting verified structural audits.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        placeId: {
          type: Type.STRING,
          description: 'The placeId returned by find_place.',
        },
      },
      required: ['placeId'],
    },
  },
  {
    name: 'discover_accessible_places',
    description:
      'Discover nearby hospitals, banks, restaurants, food courts, malls, metro stations, railway stations, government offices, and other places matching the user mobility requirements. Never claim Google Places attributes prove a full step-free route.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Natural language discovery query, e.g. "Find hospitals suitable for a manual wheelchair".',
        },
        radiusMeters: {
          type: Type.INTEGER,
          description: 'Optional search radius in metres (500–25000).',
        },
      },
      required: ['query'],
    },
  },
];

export function buildLiveSystemInstruction(req: LiveTokenRequest): string {
  const base = loadLiveSystemPrompt();
  const preset = PROFILE_PRESETS[req.profile.preset];
  const t = req.profile.thresholds;

  const contextLines = [
    '',
    '## Active User Session Context',
    `- Selected language: ${LANGUAGE_LABELS[req.language]} (code: ${req.language})`,
    ...(req.language === 'mr'
      ? [
          '- STRICT LANGUAGE RULE: You MUST speak and output captions ONLY in natural Devanagari Marathi (मराठी). Translate every English barrier description, gate name, and place name from tool results into Marathi without inventing or altering any facts.',
        ]
      : req.language === 'hi'
        ? [
            '- STRICT LANGUAGE RULE: You MUST speak and output captions ONLY in natural Devanagari Hindi (हिन्दी). Translate every English barrier description, gate name, and place name from tool results into Hindi without inventing or altering any facts.',
          ]
        : []),
    `- Mobility profile: ${preset.label} (${req.profile.preset})`,
    `- Thresholds: maxStepCount=${t.maxStepCount}, maxStepHeightCm=${t.maxStepHeightCm}, canUseSteepRampAlone=${t.canUseSteepRampAlone}, needsHandrails=${t.needsHandrails}, needsTactilePaving=${t.needsTactilePaving}, needsGoodLighting=${t.needsGoodLighting}, minWidthCm=${t.minWidthCm}, maxWalkMeters=${t.maxWalkMeters}`,
    `- Speech rate preference: ${req.profile.speechRate}`,
    `- When the user asks to discover nearby places by category (e.g., hospitals, banks, food courts, malls, stations, government offices), call discover_accessible_places and report exact classifications (Confirmed Match, Partial Match, Unknown, Known Barrier).`,
    ...(req.placeId ? [`- Focused placeId: ${req.placeId}`] : []),
  ];

  return `${base}\n${contextLines.join('\n')}`;
}

export async function mintLiveEphemeralToken(
  req: LiveTokenRequest,
  options?: { client?: Pick<GoogleGenAI, 'authTokens'>; now?: Date },
): Promise<LiveTokenResponse> {
  if (!options?.client && !hasGeminiApiKey()) {
    throw new ServiceError(
      'GEMINI_API_KEY is not configured. Use POST /api/ask-fallback for offline grounded answers.',
      503,
      'GEMINI_KEY_MISSING',
    );
  }

  const now = options?.now ?? new Date();
  const expireAtDate = new Date(now.getTime() + 30 * 60 * 1000);
  const newSessionExpireAtDate = new Date(now.getTime() + 2 * 60 * 1000);
  const expiresAt = expireAtDate.toISOString();
  const newSessionExpireTime = newSessionExpireAtDate.toISOString();

  const systemInstruction = buildLiveSystemInstruction(req);

  // @google/genai@1.52.0 requires v1alpha for authTokens.create
  const client = options?.client ?? getGenAIClient({ apiVersion: 'v1alpha' });

  let createdTokenName: string | undefined;
  try {
    const authToken = await client.authTokens.create({
      config: {
        uses: 1,
        expireTime: expiresAt,
        newSessionExpireTime,
        liveConnectConstraints: {
          model: MODEL_CONFIG.live,
          config: {
            responseModalities: [Modality.AUDIO],
            systemInstruction,
            tools: [{ functionDeclarations: LIVE_VOICE_TOOLS }],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            contextWindowCompression: { slidingWindow: {} },
            sessionResumption: {},
          },
        },
      },
    });
    createdTokenName = authToken.name;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new ServiceError(
      `Failed to mint Gemini Live ephemeral token (${msg}). Falling back to /api/ask-fallback is recommended.`,
      502,
      'LIVE_TOKEN_FAILED',
    );
  }

  if (!createdTokenName) {
    throw new ServiceError(
      'Gemini returned an empty ephemeral token.',
      502,
      'LIVE_TOKEN_EMPTY',
    );
  }

  return {
    token: createdTokenName,
    model: MODEL_CONFIG.live,
    expiresAt,
    systemInstruction,
    tools: LIVE_VOICE_TOOLS,
  };
}
