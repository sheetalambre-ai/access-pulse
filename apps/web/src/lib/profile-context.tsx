import { createContext, useContext, useState, useCallback, type ReactNode } from 'react';
import {
  createProfileFromPreset,
  MobilityProfileSchema,
  type MobilityProfile,
  type MobilityThresholds,
  type ProfilePresetId,
} from '@accesspulse/shared';
import { useI18n } from './i18n';

const STORAGE_KEY = 'accesspulse_profile_v1';
const ONBOARDED_KEY = 'accesspulse_onboarded';

interface ProfileContextValue {
  profile: MobilityProfile;
  hasCompletedOnboarding: boolean;
  switchPreset: (preset: ProfilePresetId) => void;
  updateThresholds: (patch: Partial<MobilityThresholds>) => void;
  completeOnboarding: () => void;
}

function readStoredProfile(): MobilityProfile {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = MobilityProfileSchema.safeParse(JSON.parse(raw));
      if (parsed.success) return parsed.data;
    }
  } catch {
    // ignore storage errors
  }
  return createProfileFromPreset('manual_wheelchair', 'en');
}

const ProfileContext = createContext<ProfileContextValue>({
  profile: createProfileFromPreset('manual_wheelchair', 'en'),
  hasCompletedOnboarding: false,
  switchPreset: () => undefined,
  updateThresholds: () => undefined,
  completeOnboarding: () => undefined,
});

export function ProfileProvider({ children }: { children: ReactNode }) {
  const { language } = useI18n();
  const [profile, setProfile] = useState<MobilityProfile>(readStoredProfile);
  const [hasCompletedOnboarding, setHasCompletedOnboarding] = useState<boolean>(() => {
    try {
      return localStorage.getItem(ONBOARDED_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const persist = useCallback((next: MobilityProfile) => {
    setProfile(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }, []);

  const switchPreset = useCallback(
    (preset: ProfilePresetId) => {
      persist(createProfileFromPreset(preset, language, profile.uid));
    },
    [language, persist, profile.uid],
  );

  const updateThresholds = useCallback(
    (patch: Partial<MobilityThresholds>) => {
      persist({
        ...profile,
        language,
        thresholds: { ...profile.thresholds, ...patch },
        updatedAt: new Date().toISOString(),
      });
    },
    [language, persist, profile],
  );

  const completeOnboarding = useCallback(() => {
    setHasCompletedOnboarding(true);
    try {
      localStorage.setItem(ONBOARDED_KEY, 'true');
    } catch {
      // ignore
    }
  }, []);

  return (
    <ProfileContext.Provider
      value={{
        profile: { ...profile, language },
        hasCompletedOnboarding,
        switchPreset,
        updateThresholds,
        completeOnboarding,
      }}
    >
      {children}
    </ProfileContext.Provider>
  );
}

export function useProfile(): ProfileContextValue {
  return useContext(ProfileContext);
}
