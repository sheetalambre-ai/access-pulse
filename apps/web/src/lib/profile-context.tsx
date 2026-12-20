import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from 'react';
import {
  createProfileFromPreset,
  MobilityProfileSchema,
  type MobilityProfile,
  type MobilityThresholds,
  type ProfilePresetId,
} from '@accesspulse/shared';
import {
  getAuthToken,
  getProfile as fetchRemoteProfile,
  saveProfile as persistRemoteProfile,
} from './api';
import { useI18n } from './i18n';

const STORAGE_KEY = 'accesspulse_profile_v1';
const ONBOARDED_KEY = 'accesspulse_onboarded';
const UID_KEY = 'accesspulse_anon_uid_v1';

function getStableUid(): string {
  try {
    const existing = localStorage.getItem(UID_KEY);
    if (existing && existing.trim()) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `anon_${crypto.randomUUID().slice(0, 12)}`
        : `anon_${Date.now().toString(36)}`;
    localStorage.setItem(UID_KEY, generated);
    return generated;
  } catch {
    return 'anonymous';
  }
}

interface ProfileContextValue {
  profile: MobilityProfile;
  hasCompletedOnboarding: boolean;
  switchPreset: (preset: ProfilePresetId) => void;
  updateThresholds: (patch: Partial<MobilityThresholds>) => void;
  updateProfileSettings: (
    patch: Partial<Pick<MobilityProfile, 'speechRate' | 'handsFree' | 'accessibility'>>,
  ) => void;
  completeOnboarding: () => void;
}

function readStoredProfile(uid: string): MobilityProfile {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = MobilityProfileSchema.safeParse(JSON.parse(raw));
      if (parsed.success) return { ...parsed.data, uid: parsed.data.uid ?? uid };
    }
  } catch {
    // ignore storage errors
  }
  return createProfileFromPreset('manual_wheelchair', 'en', uid);
}

const ProfileContext = createContext<ProfileContextValue>({
  profile: createProfileFromPreset('manual_wheelchair', 'en'),
  hasCompletedOnboarding: false,
  switchPreset: () => undefined,
  updateThresholds: () => undefined,
  updateProfileSettings: () => undefined,
  completeOnboarding: () => undefined,
});

export function ProfileProvider({ children }: { children: ReactNode }) {
  const { language } = useI18n();
  const [uid] = useState<string>(() => getStableUid());
  const [profile, setProfile] = useState<MobilityProfile>(() => readStoredProfile(uid));
  const [hasCompletedOnboarding, setHasCompletedOnboarding] = useState<boolean>(() => {
    try {
      return localStorage.getItem(ONBOARDED_KEY) === 'true';
    } catch {
      return false;
    }
  });

  // Best-effort hydration from backend profile endpoint on mount (signed-in users only)
  useEffect(() => {
    if (!uid || uid === 'anonymous' || !getAuthToken()) return;
    let active = true;
    fetchRemoteProfile(uid)
      .then((res) => {
        if (!active || !res.profile.updatedAt) return;
        setProfile((current) => {
          const remoteTs = new Date(res.profile.updatedAt!).getTime();
          const localTs = current.updatedAt ? new Date(current.updatedAt).getTime() : 0;
          if (Number.isFinite(remoteTs) && remoteTs > localTs) {
            try {
              localStorage.setItem(STORAGE_KEY, JSON.stringify(res.profile));
            } catch {
              // ignore
            }
            return res.profile;
          }
          return current;
        });
      })
      .catch(() => {
        // Offline / initial dev fallback — local profile remains authoritative
      });
    return () => {
      active = false;
    };
  }, [uid]);

  const persist = useCallback(
    (next: MobilityProfile) => {
      const stamped: MobilityProfile = {
        ...next,
        uid,
        updatedAt: new Date().toISOString(),
      };
      setProfile(stamped);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(stamped));
      } catch {
        // ignore
      }
      if (uid && uid !== 'anonymous' && getAuthToken()) {
        void persistRemoteProfile(uid, stamped).catch(() => {
          // Best-effort server sync; local state always succeeds
        });
      }
    },
    [uid],
  );

  const switchPreset = useCallback(
    (preset: ProfilePresetId) => {
      const next = createProfileFromPreset(preset, language, uid);
      persist({
        ...next,
        speechRate: profile.speechRate,
        handsFree: profile.handsFree,
        ...(profile.accessibility ? { accessibility: profile.accessibility } : {}),
      });
    },
    [language, persist, profile.accessibility, profile.handsFree, profile.speechRate, uid],
  );

  const updateThresholds = useCallback(
    (patch: Partial<MobilityThresholds>) => {
      persist({
        ...profile,
        uid,
        language,
        thresholds: { ...profile.thresholds, ...patch },
      });
    },
    [language, persist, profile, uid],
  );

  const updateProfileSettings = useCallback(
    (patch: Partial<Pick<MobilityProfile, 'speechRate' | 'handsFree' | 'accessibility'>>) => {
      persist({
        ...profile,
        uid,
        language,
        ...patch,
      });
    },
    [language, persist, profile, uid],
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
        profile: { ...profile, uid, language },
        hasCompletedOnboarding,
        switchPreset,
        updateThresholds,
        updateProfileSettings,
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
