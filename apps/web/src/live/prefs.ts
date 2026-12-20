import type { MobilityProfile } from '@accesspulse/shared';

const VOICE_PREFS_KEY = 'accesspulse_voice_prefs_v1';
const ANON_UID_KEY = 'accesspulse_anon_uid_v1';

export interface VoicePrefs {
  speechRate: number;
  handsFree: boolean;
}

const DEFAULT_VOICE_PREFS: VoicePrefs = {
  speechRate: 1.0,
  handsFree: false,
};

function clampSpeechRate(value: number): number {
  if (!Number.isFinite(value)) return 1.0;
  return Math.min(1.5, Math.max(0.75, Math.round(value * 20) / 20));
}

export function readVoicePrefs(): VoicePrefs {
  try {
    const raw = localStorage.getItem(VOICE_PREFS_KEY);
    if (!raw) return { ...DEFAULT_VOICE_PREFS };
    const parsed = JSON.parse(raw) as Partial<VoicePrefs>;
    return {
      speechRate:
        typeof parsed.speechRate === 'number'
          ? clampSpeechRate(parsed.speechRate)
          : DEFAULT_VOICE_PREFS.speechRate,
      handsFree:
        typeof parsed.handsFree === 'boolean'
          ? parsed.handsFree
          : DEFAULT_VOICE_PREFS.handsFree,
    };
  } catch {
    return { ...DEFAULT_VOICE_PREFS };
  }
}

export function writeVoicePrefs(patch: Partial<VoicePrefs>): VoicePrefs {
  const current = readVoicePrefs();
  const next: VoicePrefs = {
    speechRate:
      typeof patch.speechRate === 'number'
        ? clampSpeechRate(patch.speechRate)
        : current.speechRate,
    handsFree:
      typeof patch.handsFree === 'boolean' ? patch.handsFree : current.handsFree,
  };
  try {
    localStorage.setItem(VOICE_PREFS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors (private browsing / quota)
  }
  return next;
}

export function getOrCreateProfileUid(existingUid?: string): string {
  if (existingUid && existingUid.trim().length > 0) return existingUid;
  try {
    const stored = localStorage.getItem(ANON_UID_KEY);
    if (stored && stored.trim().length > 0) return stored;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `anon_${crypto.randomUUID()}`
        : `anon_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(ANON_UID_KEY, generated);
    return generated;
  } catch {
    return 'anon_local';
  }
}

export function mergeVoicePrefs(
  profile: MobilityProfile,
  prefsOverride?: Partial<VoicePrefs>,
): MobilityProfile {
  const stored = readVoicePrefs();
  const speechRate =
    typeof prefsOverride?.speechRate === 'number'
      ? clampSpeechRate(prefsOverride.speechRate)
      : stored.speechRate;
  const handsFree =
    typeof prefsOverride?.handsFree === 'boolean'
      ? prefsOverride.handsFree
      : stored.handsFree;

  return {
    ...profile,
    speechRate,
    handsFree,
  };
}
