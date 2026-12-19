import type {
  LanguageCode,
  MobilityProfile,
  MobilityThresholds,
  ProfilePresetId,
} from './types.js';
import { MobilityProfileSchema } from './schemas.js';

export interface ProfilePresetDefinition {
  id: ProfilePresetId;
  label: string;
  shortLabel: string;
  description: string;
  defaults: MobilityThresholds;
}

export const PROFILE_PRESETS: Record<ProfilePresetId, ProfilePresetDefinition> = {
  manual_wheelchair: {
    id: 'manual_wheelchair',
    label: 'Manual wheelchair',
    shortLabel: 'Wheelchair',
    description: 'Needs step-free access, gentle ramps, clear width >= 90 cm.',
    defaults: {
      maxStepCount: 0,
      maxStepHeightCm: 2,
      canUseSteepRampAlone: false,
      needsHandrails: false,
      needsTactilePaving: false,
      needsGoodLighting: false,
      minWidthCm: 90,
      maxWalkMeters: 250,
    },
  },
  power_wheelchair: {
    id: 'power_wheelchair',
    label: 'Power wheelchair',
    shortLabel: 'Power chair',
    description: 'Handles moderate slopes alone, needs >= 95 cm clear width and no steps.',
    defaults: {
      maxStepCount: 0,
      maxStepHeightCm: 2,
      canUseSteepRampAlone: true,
      needsHandrails: false,
      needsTactilePaving: false,
      needsGoodLighting: false,
      minWidthCm: 95,
      maxWalkMeters: 500,
    },
  },
  walker_crutches: {
    id: 'walker_crutches',
    label: 'Walker or crutches',
    shortLabel: 'Walker',
    description: 'Can manage up to 2 low steps with steady handrails and even surfaces.',
    defaults: {
      maxStepCount: 2,
      maxStepHeightCm: 15,
      canUseSteepRampAlone: false,
      needsHandrails: true,
      needsTactilePaving: false,
      needsGoodLighting: false,
      minWidthCm: 85,
      maxWalkMeters: 120,
    },
  },
  low_vision: {
    id: 'low_vision',
    label: 'Low vision',
    shortLabel: 'Low vision',
    description: 'Needs good lighting, clear contrast, tactile cues, and no open drains.',
    defaults: {
      maxStepCount: 10,
      maxStepHeightCm: 20,
      canUseSteepRampAlone: true,
      needsHandrails: false,
      needsTactilePaving: true,
      needsGoodLighting: true,
      minWidthCm: 75,
      maxWalkMeters: 300,
    },
  },
  blind_cane: {
    id: 'blind_cane',
    label: 'Blind (with cane)',
    shortLabel: 'Blind / Cane',
    description: 'Relies on tactile guiding blocks, unobstructed paths, and hazard alerts.',
    defaults: {
      maxStepCount: 10,
      maxStepHeightCm: 20,
      canUseSteepRampAlone: true,
      needsHandrails: false,
      needsTactilePaving: true,
      needsGoodLighting: false,
      minWidthCm: 80,
      maxWalkMeters: 300,
    },
  },
  elderly_fatigue: {
    id: 'elderly_fatigue',
    label: 'Elderly or tire easily',
    shortLabel: 'Elderly',
    description: 'Short walking distance, handrails on steps, seating along longer paths.',
    defaults: {
      maxStepCount: 3,
      maxStepHeightCm: 16,
      canUseSteepRampAlone: false,
      needsHandrails: true,
      needsTactilePaving: false,
      needsGoodLighting: true,
      minWidthCm: 80,
      maxWalkMeters: 50,
    },
  },
};

export const PROFILE_PRESET_LIST: ProfilePresetDefinition[] = Object.values(PROFILE_PRESETS);

export function createProfileFromPreset(
  preset: ProfilePresetId,
  language: LanguageCode = 'en',
  uid?: string,
): MobilityProfile {
  const def = PROFILE_PRESETS[preset];
  return {
    ...(uid ? { uid } : {}),
    preset,
    thresholds: { ...def.defaults },
    language,
    speechRate: 1.0,
    handsFree: false,
  };
}

export function encodeProfileQuery(profile: MobilityProfile): string {
  return JSON.stringify({
    preset: profile.preset,
    thresholds: profile.thresholds,
    language: profile.language,
    speechRate: profile.speechRate,
    handsFree: profile.handsFree,
  });
}

export function decodeProfileQuery(raw?: string | null): MobilityProfile {
  if (!raw) {
    return createProfileFromPreset('manual_wheelchair');
  }
  const trimmed = raw.trim();
  if (trimmed in PROFILE_PRESETS) {
    return createProfileFromPreset(trimmed as ProfilePresetId);
  }
  try {
    const parsed = MobilityProfileSchema.safeParse(JSON.parse(trimmed));
    if (parsed.success) {
      return parsed.data;
    }
  } catch {
    // Fall back to default preset when query is malformed
  }
  return createProfileFromPreset('manual_wheelchair');
}
