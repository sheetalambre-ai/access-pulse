import { Type, type Schema } from '@google/genai';
import {
  BARRIER_TYPES,
  CONFIDENCE_LEVELS,
  POSITIVE_TYPES,
} from '@accesspulse/shared';

const SEGMENT_LABELS = ['drop-off', 'path', 'approach', 'entrance', 'inside'] as const;
const ESTIMATE_QUANTITIES = ['step_count', 'step_height_cm', 'ramp_slope', 'width_cm'] as const;

/**
 * Gemini OpenAPI-subset responseSchema mirroring GeminiAnalysisOutputSchema.
 * Enum lists are derived directly from @accesspulse/shared to prevent drift.
 * Final strict validation (regex, ranges, defaults) is performed by Zod.
 */
export const GEMINI_ANALYSIS_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  required: ['route_summary', 'segments', 'findings', 'positives', 'unclear'],
  propertyOrdering: ['route_summary', 'segments', 'findings', 'positives', 'unclear'],
  properties: {
    route_summary: {
      type: Type.STRING,
      description: 'Plain-language summary of the drop-off to entrance route without issuing a usability verdict.',
    },
    segments: {
      type: Type.ARRAY,
      minItems: '1',
      description: 'Chronological phases of the route in MM:SS format.',
      items: {
        type: Type.OBJECT,
        required: ['label', 'start', 'end'],
        properties: {
          label: {
            type: Type.STRING,
            enum: [...SEGMENT_LABELS],
          },
          start: {
            type: Type.STRING,
            description: 'Zero-padded MM:SS start timestamp.',
          },
          end: {
            type: Type.STRING,
            description: 'Zero-padded MM:SS end timestamp (>= start).',
          },
        },
      },
    },
    findings: {
      type: Type.ARRAY,
      description: 'Every visible accessibility barrier along the route.',
      items: {
        type: Type.OBJECT,
        required: ['type', 'severity', 'start', 'end', 'description', 'confidence', 'alternatives_seen'],
        properties: {
          type: {
            type: Type.STRING,
            enum: [...BARRIER_TYPES],
          },
          severity: {
            type: Type.INTEGER,
            minimum: 1,
            maximum: 5,
          },
          start: {
            type: Type.STRING,
            description: 'Zero-padded MM:SS start timestamp.',
          },
          end: {
            type: Type.STRING,
            description: 'Zero-padded MM:SS end timestamp (>= start).',
          },
          description: {
            type: Type.STRING,
            description: 'One plain-language sentence describing the barrier and location.',
          },
          estimate: {
            type: Type.OBJECT,
            required: ['quantity', 'value', 'basis'],
            description: 'Optional rough visual estimate with explicit estimation basis.',
            properties: {
              quantity: {
                type: Type.STRING,
                enum: [...ESTIMATE_QUANTITIES],
              },
              value: {
                type: Type.NUMBER,
                minimum: 0,
              },
              basis: {
                type: Type.STRING,
                description: 'Plain-language basis for the visual estimate.',
              },
            },
          },
          confidence: {
            type: Type.STRING,
            enum: [...CONFIDENCE_LEVELS],
          },
          alternatives_seen: {
            type: Type.STRING,
            description: 'Visible workaround or empty string if none seen.',
          },
        },
      },
    },
    positives: {
      type: Type.ARRAY,
      description: 'Visible positive accessibility features.',
      items: {
        type: Type.OBJECT,
        required: ['type', 'start', 'description'],
        properties: {
          type: {
            type: Type.STRING,
            enum: [...POSITIVE_TYPES],
          },
          start: {
            type: Type.STRING,
            description: 'Zero-padded MM:SS timestamp.',
          },
          description: {
            type: Type.STRING,
          },
        },
      },
    },
    unclear: {
      type: Type.ARRAY,
      description: 'Explicit list of accessibility details not clearly shown in the video.',
      items: {
        type: Type.STRING,
      },
    },
  },
};

/**
 * Parse a `MM:SS` (or `M:SS`) string into non-negative seconds.
 * Returns 0 if the input cannot be parsed.
 */
export function parseMmSsToSeconds(value: string): number {
  const match = /^(\d{1,2}):([0-5]\d)$/.exec(value.trim());
  if (!match) return 0;
  const minutes = Number(match[1]);
  const seconds = Number(match[2]);
  if (!Number.isFinite(minutes) || !Number.isFinite(seconds)) return 0;
  return minutes * 60 + seconds;
}

/**
 * Clamp a seek timestamp safely within `[0, max(0, durationSeconds - 0.1)]`.
 * If `durationSeconds` is unknown/invalid, only ensures the timestamp is non-negative.
 */
export function clampTimestampSeconds(seconds: number, durationSeconds: number | null): number {
  const safeSeconds = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  if (durationSeconds === null || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return safeSeconds;
  }
  const maxSeek = Math.max(0, durationSeconds - 0.1);
  return Number(Math.min(safeSeconds, maxSeek).toFixed(3));
}

/**
 * Strip codec/charset parameters from MIME types (e.g., `video/webm;codecs=vp8,opus` -> `video/webm`).
 */
export function stripMimeParameters(mimeType: string, fallback: string): string {
  const base = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  return base.length > 0 ? base : fallback;
}
