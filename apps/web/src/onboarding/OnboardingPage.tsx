import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  Volume2,
  SlidersHorizontal,
  ChevronDown,
  Sparkles,
  Globe,
  LogIn,
  LogOut,
  ShieldCheck,
  Headphones,
  Eye,
  Accessibility,
} from 'lucide-react';
import {
  PROFILE_PRESET_LIST,
  type LanguageCode,
  type ProfilePresetId,
} from '@accesspulse/shared';
import { useI18n } from '../lib/i18n';
import { useProfile } from '../lib/profile-context';
import { useAnnouncer } from '../lib/live-region';
import { useAuth } from '../lib/auth-context';
import { useTutorial } from '../lib/tutorial-context';
import { useAccessibility } from '../lib/accessibility-context';
import { saveProfile } from '../lib/api';
import { BigButton } from '../components/BigButton';
import { CaptionedBanner } from '../components/CaptionedBanner';
import { MobilityIllustration } from '../components/MobilityIllustrations';
import {
  getOrCreateProfileUid,
  mergeVoicePrefs,
  readVoicePrefs,
  speakWithFallback,
  stopSpeaking,
  writeVoicePrefs,
} from '../live';
import { ONBOARDING_STRINGS } from './strings';

const LANGUAGES: Array<{ code: LanguageCode; native: string; label: string }> = [
  { code: 'en', native: 'English', label: 'English' },
  { code: 'hi', native: 'हिन्दी', label: 'Hindi' },
  { code: 'mr', native: 'मराठी', label: 'Marathi' },
];

const SPEECH_RATE_OPTIONS = [0.85, 1.0, 1.25] as const;

/**
 * Screen 1 — Welcome & Mobility Profile Setup
 * Conversational AI onboarding with custom mobility illustrations,
 * effortless native-script language selection, and fine-tuning thresholds.
 */
export function OnboardingPage() {
  const { language, setLanguage, t } = useI18n();
  const { profile, switchPreset, updateThresholds, completeOnboarding } = useProfile();
  const { announce } = useAnnouncer();
  const { user, openAuthModal, logout } = useAuth();
  const { openGuide } = useTutorial();
  const { prefs, setLowVisionMode, openPrefsModal } = useAccessibility();
  const navigate = useNavigate();

  const [caption, setCaption] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [speechRate, setSpeechRate] = useState<number>(() => readVoicePrefs().speechRate);
  const [handsFree, setHandsFree] = useState<boolean>(() => readVoicePrefs().handsFree);
  const [saving, setSaving] = useState(false);

  const copy = ONBOARDING_STRINGS[language];

  useEffect(() => {
    return () => {
      stopSpeaking();
    };
  }, []);

  const previewLanguage = async (code: LanguageCode, rate = speechRate) => {
    const confirmText = ONBOARDING_STRINGS[code].languageConfirmed;
    setPreviewLoading(true);
    try {
      await speakWithFallback({
        text: confirmText,
        language: code,
        speechRate: rate,
        onCaption: setCaption,
      });
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleLanguage = (code: LanguageCode) => {
    setLanguage(code);
    announce(ONBOARDING_STRINGS[code].languageConfirmed);
    void previewLanguage(code);
  };

  const handlePreset = (id: ProfilePresetId) => {
    switchPreset(id);
    const presetLabel = copy.presets[id].label;
    announce(`${copy.profileAnnouncePrefix} ${presetLabel}`);
  };

  const handleSpeechRate = (rate: number) => {
    setSpeechRate(rate);
    writeVoicePrefs({ speechRate: rate });
    announce(`${copy.speechRateLabel}: ${rate}x`);
  };

  const handleHandsFree = (next: boolean) => {
    setHandsFree(next);
    writeVoicePrefs({ handsFree: next });
    announce(`${copy.handsFreeLabel}: ${next ? 'ON' : 'OFF'}`);
  };

  const handleSave = async () => {
    setSaving(true);
    writeVoicePrefs({ speechRate, handsFree });
    const uid = user?.uid ?? getOrCreateProfileUid(profile.uid);
    const fullProfile = {
      ...mergeVoicePrefs(profile, { speechRate, handsFree }),
      uid,
      language,
      updatedAt: new Date().toISOString(),
    };

    if (user) {
      try {
        await saveProfile(user.uid, fullProfile);
      } catch {
        // Best-effort sync; local profile persistence always succeeds offline.
      }
    }

    completeOnboarding();
    announce(copy.savedNotice);
    setSaving(false);
    navigate('/');
  };

  const thresholdToggles: Array<{
    key: 'canUseSteepRampAlone' | 'needsHandrails' | 'needsTactilePaving' | 'needsGoodLighting';
    label: string;
    checked: boolean;
  }> = [
    {
      key: 'canUseSteepRampAlone',
      label: copy.canUseSteepRampLabel,
      checked: profile.thresholds.canUseSteepRampAlone,
    },
    {
      key: 'needsHandrails',
      label: copy.needsHandrailsLabel,
      checked: profile.thresholds.needsHandrails,
    },
    {
      key: 'needsTactilePaving',
      label: copy.needsTactileLabel,
      checked: profile.thresholds.needsTactilePaving,
    },
    {
      key: 'needsGoodLighting',
      label: copy.needsGoodLightingLabel,
      checked: profile.thresholds.needsGoodLighting,
    },
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-8 pb-8 pt-1 sm:space-y-10">
      {/* Quick Accessibility & Display Setup (1-tap Low Vision Mode) */}
      <section
        aria-labelledby="onboarding-a11y-heading"
        data-testid="onboarding-a11y-card"
        className="ap-card flex flex-col gap-3 border-[var(--ap-primary-border)] bg-[var(--ap-primary-soft)]/50 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
      >
        <div className="flex min-w-0 items-start gap-3">
          <span
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]"
            aria-hidden="true"
          >
            <Accessibility className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h2
              id="onboarding-a11y-heading"
              className="text-base font-extrabold text-[var(--ap-text)]"
            >
              Quick Display &amp; Accessibility
            </h2>
            <p className="text-xs leading-relaxed text-[var(--ap-text-muted)] sm:text-sm">
              Enable Low Vision Mode in one tap, or combine text size, contrast, voice-first, motion, and captions independently.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            role="switch"
            aria-checked={prefs.lowVisionMode}
            data-testid="onboarding-low-vision-switch"
            onClick={() => {
              const next = !prefs.lowVisionMode;
              setLowVisionMode(next);
              announce(next ? 'Low Vision Mode enabled' : 'Low Vision Mode turned off');
            }}
            className={`inline-flex min-h-[48px] items-center gap-2 rounded-full border px-4 text-sm font-bold transition-colors ${
              prefs.lowVisionMode
                ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)]'
            }`}
          >
            <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{prefs.lowVisionMode ? 'Low Vision: On' : 'Low Vision Mode'}</span>
          </button>

          <button
            type="button"
            data-testid="onboarding-open-a11y-btn"
            onClick={openPrefsModal}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-sm font-bold text-[var(--ap-text)] transition-colors hover:border-[var(--ap-primary)]"
          >
            <SlidersHorizontal className="h-4 w-4 shrink-0 text-[var(--ap-primary)]" aria-hidden="true" />
            <span>All settings</span>
          </button>
        </div>
      </section>

      {/* Conversational Welcome & Language Selector */}
      <section aria-labelledby="lang-heading" className="ap-animate-fade-up space-y-5">
        <div className="space-y-2">
          <p className="inline-flex items-center gap-1.5 rounded-full border border-[var(--ap-primary)]/20 bg-[var(--ap-primary-soft)] px-3 py-1 text-xs font-bold text-[var(--ap-primary)]">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Personalised Accessibility Companion</span>
          </p>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h1
              id="lang-heading"
              className="text-3xl font-extrabold tracking-tight text-[var(--ap-text)] sm:text-4xl"
            >
              {t('chooseLanguage')}
            </h1>
            <button
              type="button"
              onClick={() => openGuide(1)}
              data-testid="onboarding-audio-guide-btn"
              className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 self-start rounded-full border border-[var(--ap-primary-border)] bg-[var(--ap-primary-soft)] px-4 text-sm font-bold text-[var(--ap-primary)] transition-colors hover:bg-[var(--ap-primary)] hover:text-[var(--ap-primary-fg)] sm:self-auto"
            >
              <Headphones className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Hear how AccessPulse works</span>
            </button>
          </div>
          <p className="max-w-2xl text-base text-[var(--ap-text-muted)]">{copy.subtitle}</p>
        </div>

        <div className="ap-card ap-animate-fade-up ap-stagger-1 space-y-4 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--ap-text-muted)]">
              <Globe className="h-4 w-4 text-[var(--ap-primary)]" aria-hidden="true" />
              <span>Voice &amp; interface language</span>
            </span>

            <button
              type="button"
              aria-busy={previewLoading}
              onClick={() => void previewLanguage(language)}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface-muted)]/60 px-4 text-sm font-semibold text-[var(--ap-text)] transition-colors hover:border-[var(--ap-primary)] hover:bg-[var(--ap-primary-soft)]/50"
            >
              <Volume2 className="h-4 w-4 text-[var(--ap-primary)]" aria-hidden="true" />
              <span>{previewLoading ? 'Loading audio…' : copy.previewVoiceBtn}</span>
            </button>
          </div>

          <div
            className="grid grid-cols-3 gap-2.5 sm:gap-3.5"
            role="group"
            aria-label={t('chooseLanguage')}
          >
            {LANGUAGES.map(({ code, native, label }) => {
              const active = language === code;
              return (
                <button
                  key={code}
                  type="button"
                  lang={code}
                  aria-pressed={active}
                  onClick={() => handleLanguage(code)}
                  className={`relative flex min-h-[72px] items-center justify-center rounded-2xl border p-3 text-base font-bold transition-all ${
                    active
                      ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)] shadow-[var(--ap-shadow-sm)]'
                      : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)] hover:bg-[var(--ap-surface-muted)]/50'
                  }`}
                >
                  <span className="text-lg leading-none sm:text-xl">{native}</span>
                  {code !== 'en' && <span className="sr-only"> ({label})</span>}
                  {active && (
                    <Check
                      className="absolute right-2.5 top-2.5 h-4 w-4 opacity-90"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>

          <CaptionedBanner text={caption} />
        </div>
      </section>

      {/* Mobility Profile Grid with Duotone Illustrations */}
      <section aria-labelledby="preset-heading" className="space-y-4">
        <div className="space-y-1">
          <h2
            id="preset-heading"
            className="text-xl font-bold tracking-tight text-[var(--ap-text)] sm:text-2xl"
          >
            {t('howDoYouGetAround')}
          </h2>
          <p className="text-sm text-[var(--ap-text-secondary)]">
            Every entrance verdict adapts instantaneously to your personal step, slope, and sensory thresholds.
          </p>
        </div>

        <div
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
          role="group"
          aria-label={t('howDoYouGetAround')}
        >
          {PROFILE_PRESET_LIST.map((preset) => {
            const localized = copy.presets[preset.id];
            const active = profile.preset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                onClick={() => handlePreset(preset.id)}
                className={`group flex min-h-[148px] flex-col justify-start gap-4 rounded-3xl border p-5 text-left transition-all ${
                  active
                    ? 'border-[var(--ap-primary)] bg-[var(--ap-primary-soft)]/75 shadow-[var(--ap-shadow-md)] ring-2 ring-[var(--ap-primary)]/20'
                    : 'border-[var(--ap-border)] bg-[var(--ap-surface)] shadow-[var(--ap-shadow-xs)] hover:border-[var(--ap-border-strong)] hover:shadow-[var(--ap-shadow-sm)]'
                }`}
              >
                <div className="flex w-full items-start justify-between gap-3">
                  <MobilityIllustration
                    preset={preset.id}
                    active={active}
                    className="h-14 w-14 shrink-0 text-[var(--ap-text-secondary)] transition-transform group-hover:scale-105"
                  />
                  <span
                    aria-hidden="true"
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition-colors ${
                      active
                        ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                        : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface-muted)]'
                    }`}
                  >
                    {active && <Check className="h-3.5 w-3.5" />}
                  </span>
                </div>

                <div className="space-y-1">
                  <span className="block text-base font-bold text-[var(--ap-text)]">
                    {localized.label}
                  </span>
                  <p className="text-sm leading-relaxed text-[var(--ap-text-secondary)]">
                    {localized.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Optional Threshold & Voice Fine-Tuning */}
      <details className="ap-card group overflow-hidden">
        <summary className="flex min-h-[60px] cursor-pointer list-none items-center justify-between gap-3 p-5 font-bold text-[var(--ap-text)]">
          <span className="flex items-center gap-3">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--ap-primary-soft)] text-[var(--ap-primary)]"
              aria-hidden="true"
            >
              <SlidersHorizontal className="h-5 w-5" />
            </span>
            <span>
              <span className="block text-base">{copy.fineTuneHeading}</span>
              <span className="block text-xs font-normal text-[var(--ap-text-muted)]">
                {copy.fineTuneHint}
              </span>
            </span>
          </span>
          <ChevronDown
            className="h-5 w-5 shrink-0 text-[var(--ap-text-muted)] transition-transform group-open:rotate-180 motion-reduce:transition-none"
            aria-hidden="true"
          />
        </summary>

        <div className="grid grid-cols-1 gap-6 border-t border-[var(--ap-border)] p-5 md:grid-cols-2">
          <div className="space-y-5">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="threshold-max-steps"
                  className="text-sm font-semibold text-[var(--ap-text)]"
                >
                  {copy.maxStepCountLabel}
                </label>
                <span className="rounded-full bg-[var(--ap-primary-soft)] px-2.5 py-0.5 text-xs font-bold text-[var(--ap-primary)]">
                  {copy.maxStepCountValue(profile.thresholds.maxStepCount)}
                </span>
              </div>
              <input
                id="threshold-max-steps"
                type="range"
                min={0}
                max={12}
                step={1}
                value={profile.thresholds.maxStepCount}
                onChange={(e) => updateThresholds({ maxStepCount: Number(e.target.value) })}
                className="h-12 w-full cursor-pointer accent-[var(--ap-primary)]"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="threshold-max-walk"
                  className="text-sm font-semibold text-[var(--ap-text)]"
                >
                  {copy.maxWalkMetersLabel}
                </label>
                <span className="rounded-full bg-[var(--ap-primary-soft)] px-2.5 py-0.5 text-xs font-bold text-[var(--ap-primary)]">
                  {copy.maxWalkMetersValue(profile.thresholds.maxWalkMeters)}
                </span>
              </div>
              <input
                id="threshold-max-walk"
                type="range"
                min={20}
                max={600}
                step={10}
                value={profile.thresholds.maxWalkMeters}
                onChange={(e) => updateThresholds({ maxWalkMeters: Number(e.target.value) })}
                className="h-12 w-full cursor-pointer accent-[var(--ap-primary)]"
              />
            </div>

            <div className="space-y-2.5 border-t border-[var(--ap-border)] pt-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ap-text-muted)]">
                {copy.voiceHeading}
              </h3>

              <p className="text-sm font-semibold text-[var(--ap-text)]">{copy.speechRateLabel}</p>
              <div
                className="grid grid-cols-3 gap-2"
                role="group"
                aria-label={copy.speechRateLabel}
              >
                {SPEECH_RATE_OPTIONS.map((rate) => {
                  const active = Math.abs(speechRate - rate) < 0.05;
                  const label =
                    rate < 0.95
                      ? copy.speechRateSlow
                      : rate > 1.1
                        ? copy.speechRateFast
                        : copy.speechRateNormal;
                  return (
                    <button
                      key={rate}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleSpeechRate(rate)}
                      className={`min-h-[48px] rounded-full border px-3 text-sm font-semibold transition-colors ${
                        active
                          ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                          : 'border-[var(--ap-border-strong)] bg-[var(--ap-bg)] text-[var(--ap-text)] hover:border-[var(--ap-primary)]'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <fieldset className="space-y-2.5">
            <legend className="sr-only">{copy.fineTuneHeading}</legend>
            {thresholdToggles.map(({ key, label, checked }) => (
              <label
                key={key}
                className="flex min-h-[54px] cursor-pointer items-center justify-between gap-3 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-bg)] px-4 py-2.5 transition-colors hover:border-[var(--ap-border-strong)]"
              >
                <span className="text-sm font-medium text-[var(--ap-text)]">{label}</span>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => updateThresholds({ [key]: e.target.checked })}
                  className="peer sr-only"
                />
                <span
                  aria-hidden="true"
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--ap-focus)] ${
                    checked ? 'bg-[var(--ap-primary)]' : 'bg-[var(--ap-border-strong)]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                      checked ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </span>
              </label>
            ))}

            <label className="flex min-h-[58px] cursor-pointer items-center justify-between gap-3 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-bg)] px-4 py-2.5 transition-colors hover:border-[var(--ap-border-strong)]">
              <span>
                <span className="block text-sm font-semibold text-[var(--ap-text)]">
                  {copy.handsFreeLabel}
                </span>
                <span className="block text-xs text-[var(--ap-text-muted)]">
                  {copy.handsFreeDesc}
                </span>
              </span>
              <input
                type="checkbox"
                checked={handsFree}
                onChange={(e) => handleHandsFree(e.target.checked)}
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--ap-focus)] ${
                  handsFree ? 'bg-[var(--ap-primary)]' : 'bg-[var(--ap-border-strong)]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    handsFree ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </span>
            </label>
          </fieldset>
        </div>
      </details>

      {/* Contributor Account Section (accessible on both mobile & desktop) */}
      <section aria-labelledby="account-heading" className="ap-card flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h2 id="account-heading" className="flex items-center gap-2 text-base font-bold text-[var(--ap-text)]">
            <ShieldCheck className="h-4.5 w-4.5 text-[var(--ap-primary)]" aria-hidden="true" />
            <span>Contributor Account</span>
          </h2>
          <p className="text-sm text-[var(--ap-text-secondary)]">
            {user
              ? `Signed in as ${user.displayName} (${user.email}). Your mobility profile and route audits are protected under your account.`
              : 'Sign in to film entrance audits, review findings, and sync your profile across devices.'}
          </p>
        </div>

        {user ? (
          <button
            type="button"
            onClick={logout}
            className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-5 text-sm font-semibold text-[var(--ap-text)] hover:border-[var(--ap-primary)]"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={openAuthModal}
            className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-full border border-[var(--ap-primary)]/40 bg-[var(--ap-primary-soft)] px-5 text-sm font-bold text-[var(--ap-primary)] hover:bg-[var(--ap-primary)] hover:text-[var(--ap-primary-fg)]"
          >
            <LogIn className="h-4 w-4" aria-hidden="true" />
            <span>Sign in / Register</span>
          </button>
        )}
      </section>

      {/* Primary Save & Continue */}
      <div className="flex justify-end">
        <BigButton
          className="w-full sm:w-auto sm:min-w-[240px]"
          disabled={saving}
          onClick={() => void handleSave()}
        >
          {t('continueBtn')}
        </BigButton>
      </div>
    </div>
  );
}
