import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  AccessibilityPreferencesSchema,
  DEFAULT_ACCESSIBILITY_PREFERENCES,
  type AccessibilityPreferences,
} from '@accesspulse/shared';
import { useProfile } from './profile-context';
import { readVoicePrefs, writeVoicePrefs } from '../live/prefs';

const STORAGE_KEY = 'accesspulse_a11y_prefs_v1';
const SNAPSHOT_KEY = 'accesspulse_a11y_low_vision_snapshot_v1';

type LowVisionSnapshot = Pick<
  AccessibilityPreferences,
  'textScale' | 'highContrast' | 'strongFocus' | 'largerControls' | 'simplifiedInterface'
>;

function readStoredPrefs(): AccessibilityPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = AccessibilityPreferencesSchema.safeParse(JSON.parse(raw));
      if (parsed.success) return parsed.data;
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_ACCESSIBILITY_PREFERENCES };
}

function readSystemReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function saveSnapshot(snapshot: LowVisionSnapshot | null): void {
  try {
    if (!snapshot) {
      localStorage.removeItem(SNAPSHOT_KEY);
    } else {
      localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snapshot));
    }
  } catch {
    // ignore
  }
}

function readSnapshot(): LowVisionSnapshot | null {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LowVisionSnapshot>;
    if (
      parsed &&
      typeof parsed.highContrast === 'boolean' &&
      typeof parsed.strongFocus === 'boolean' &&
      typeof parsed.largerControls === 'boolean' &&
      typeof parsed.simplifiedInterface === 'boolean' &&
      typeof parsed.textScale === 'string'
    ) {
      return parsed as LowVisionSnapshot;
    }
  } catch {
    // ignore
  }
  return null;
}

interface AccessibilityContextValue {
  prefs: AccessibilityPreferences;
  speechRate: number;
  effectiveReducedMotion: boolean;
  updatePrefs: (patch: Partial<AccessibilityPreferences>) => void;
  setLowVisionMode: (enabled: boolean) => void;
  setSpeechRate: (rate: number) => void;
  resetPrefs: () => void;
  isModalOpen: boolean;
  openPrefsModal: () => void;
  closePrefsModal: () => void;
}

const AccessibilityContext = createContext<AccessibilityContextValue>({
  prefs: DEFAULT_ACCESSIBILITY_PREFERENCES,
  speechRate: 1.0,
  effectiveReducedMotion: false,
  updatePrefs: () => undefined,
  setLowVisionMode: () => undefined,
  setSpeechRate: () => undefined,
  resetPrefs: () => undefined,
  isModalOpen: false,
  openPrefsModal: () => undefined,
  closePrefsModal: () => undefined,
});

export function AccessibilityProvider({ children }: { children: ReactNode }) {
  const { profile, updateProfileSettings } = useProfile();

  const [prefs, setPrefs] = useState<AccessibilityPreferences>(() => {
    if (profile.accessibility) {
      const parsed = AccessibilityPreferencesSchema.safeParse(profile.accessibility);
      if (parsed.success) return parsed.data;
    }
    return readStoredPrefs();
  });

  const [speechRate, setSpeechRateState] = useState<number>(() => {
    const voicePrefs = readVoicePrefs();
    return Number.isFinite(profile.speechRate) ? profile.speechRate : voicePrefs.speechRate;
  });

  const [systemReducedMotion, setSystemReducedMotion] = useState<boolean>(readSystemReducedMotion);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const lastSyncedRemoteRef = useRef<string | null>(null);

  // Track OS reduced-motion preference changes live
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setSystemReducedMotion(e.matches);
    setSystemReducedMotion(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  // Hydrate when a newer remote profile arrives with accessibility preferences
  useEffect(() => {
    if (!profile.accessibility || !profile.updatedAt) return;
    const serialized = JSON.stringify(profile.accessibility);
    if (serialized === lastSyncedRemoteRef.current) return;
    lastSyncedRemoteRef.current = serialized;

    const parsed = AccessibilityPreferencesSchema.safeParse(profile.accessibility);
    if (parsed.success) {
      setPrefs(parsed.data);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed.data));
      } catch {
        // ignore
      }
    }
    if (Number.isFinite(profile.speechRate)) {
      setSpeechRateState(profile.speechRate);
    }
  }, [profile.accessibility, profile.speechRate, profile.updatedAt]);

  const effectiveReducedMotion =
    prefs.reducedMotion === 'reduce' ||
    (prefs.reducedMotion === 'system' && systemReducedMotion);

  // Reflect all preferences immediately onto <html> data-* attributes
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-text-scale', prefs.textScale);
    root.setAttribute('data-contrast', prefs.highContrast ? 'high' : 'normal');
    root.setAttribute('data-strong-focus', prefs.strongFocus ? 'true' : 'false');
    root.setAttribute('data-larger-controls', prefs.largerControls ? 'true' : 'false');
    root.setAttribute('data-motion', effectiveReducedMotion ? 'reduced' : 'allow');
    root.setAttribute('data-simplified', prefs.simplifiedInterface ? 'true' : 'false');
    root.setAttribute('data-voice-first', prefs.voiceFirstMode ? 'true' : 'false');
    root.setAttribute('data-screen-reader', prefs.screenReaderSupport ? 'true' : 'false');
  }, [prefs, effectiveReducedMotion]);

  const persistPrefs = useCallback(
    (next: AccessibilityPreferences) => {
      setPrefs(next);
      lastSyncedRemoteRef.current = JSON.stringify(next);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      updateProfileSettings({ accessibility: next });
    },
    [updateProfileSettings],
  );

  const updatePrefs = useCallback(
    (patch: Partial<AccessibilityPreferences>) => {
      setPrefs((current) => {
        const next: AccessibilityPreferences = { ...current, ...patch };
        lastSyncedRemoteRef.current = JSON.stringify(next);
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        updateProfileSettings({ accessibility: next });
        return next;
      });
    },
    [updateProfileSettings],
  );

  const setLowVisionMode = useCallback(
    (enabled: boolean) => {
      if (enabled) {
        saveSnapshot({
          textScale: prefs.textScale,
          highContrast: prefs.highContrast,
          strongFocus: prefs.strongFocus,
          largerControls: prefs.largerControls,
          simplifiedInterface: prefs.simplifiedInterface,
        });
        persistPrefs({
          ...prefs,
          lowVisionMode: true,
          textScale: prefs.textScale === 'default' ? 'xlarge' : prefs.textScale,
          highContrast: true,
          strongFocus: true,
          largerControls: true,
          simplifiedInterface: true,
        });
      } else {
        const prev = readSnapshot();
        saveSnapshot(null);
        persistPrefs({
          ...prefs,
          lowVisionMode: false,
          textScale: prev?.textScale ?? 'default',
          highContrast: prev?.highContrast ?? false,
          strongFocus: prev?.strongFocus ?? false,
          largerControls: prev?.largerControls ?? false,
          simplifiedInterface: prev?.simplifiedInterface ?? false,
        });
      }
    },
    [persistPrefs, prefs],
  );

  const setSpeechRate = useCallback(
    (rate: number) => {
      const clamped = Math.min(1.5, Math.max(0.75, Math.round(rate * 100) / 100));
      setSpeechRateState(clamped);
      writeVoicePrefs({ speechRate: clamped });
      updateProfileSettings({ speechRate: clamped });
    },
    [updateProfileSettings],
  );

  const resetPrefs = useCallback(() => {
    saveSnapshot(null);
    persistPrefs({ ...DEFAULT_ACCESSIBILITY_PREFERENCES });
    setSpeechRateState(1.0);
    writeVoicePrefs({ speechRate: 1.0 });
    updateProfileSettings({
      accessibility: { ...DEFAULT_ACCESSIBILITY_PREFERENCES },
      speechRate: 1.0,
    });
  }, [persistPrefs, updateProfileSettings]);

  const openPrefsModal = useCallback(() => setIsModalOpen(true), []);
  const closePrefsModal = useCallback(() => setIsModalOpen(false), []);

  const value = useMemo<AccessibilityContextValue>(
    () => ({
      prefs,
      speechRate,
      effectiveReducedMotion,
      updatePrefs,
      setLowVisionMode,
      setSpeechRate,
      resetPrefs,
      isModalOpen,
      openPrefsModal,
      closePrefsModal,
    }),
    [
      prefs,
      speechRate,
      effectiveReducedMotion,
      updatePrefs,
      setLowVisionMode,
      setSpeechRate,
      resetPrefs,
      isModalOpen,
      openPrefsModal,
      closePrefsModal,
    ],
  );

  return (
    <AccessibilityContext.Provider value={value}>
      {children}
    </AccessibilityContext.Provider>
  );
}

export function useAccessibility(): AccessibilityContextValue {
  return useContext(AccessibilityContext);
}
