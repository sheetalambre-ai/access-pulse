import { useNavigate } from 'react-router-dom';
import {
  Accessibility,
  Zap,
  Footprints,
  Eye,
  PersonStanding,
  HeartPulse,
  Check,
} from 'lucide-react';
import {
  PROFILE_PRESET_LIST,
  type LanguageCode,
  type ProfilePresetId,
} from '@accesspulse/shared';
import { useI18n } from '../lib/i18n';
import { useProfile } from '../lib/profile-context';
import { useAnnouncer } from '../lib/live-region';
import { BigButton } from '../components/BigButton';

const PRESET_ICONS: Record<ProfilePresetId, typeof Accessibility> = {
  manual_wheelchair: Accessibility,
  power_wheelchair: Zap,
  walker_crutches: Footprints,
  low_vision: Eye,
  blind_cane: PersonStanding,
  elderly_fatigue: HeartPulse,
};

const LANGUAGES: Array<{ code: LanguageCode; native: string; label: string }> = [
  { code: 'en', native: 'English', label: 'English' },
  { code: 'hi', native: 'हिन्दी', label: 'Hindi' },
  { code: 'mr', native: 'मराठी', label: 'Marathi' },
];

/**
 * Screen 1 — Welcome & Profile (Foundation Shell · Owner: Agent C)
 */
export function OnboardingPage() {
  const { language, setLanguage, t } = useI18n();
  const { profile, switchPreset, completeOnboarding } = useProfile();
  const { announce } = useAnnouncer();
  const navigate = useNavigate();

  const handleLanguage = (code: LanguageCode, label: string) => {
    setLanguage(code);
    announce(`Language set to ${label}`);
  };

  const handlePreset = (id: ProfilePresetId, label: string) => {
    switchPreset(id);
    announce(`Profile set to ${label}`);
  };

  const handleSave = () => {
    completeOnboarding();
    navigate('/');
  };

  return (
    <div className="space-y-6">
      <section aria-labelledby="lang-heading" className="space-y-3">
        <h1 id="lang-heading" className="text-2xl font-extrabold">
          {t('chooseLanguage')}
        </h1>
        <div className="grid grid-cols-3 gap-2.5">
          {LANGUAGES.map(({ code, native, label }) => {
            const active = language === code;
            return (
              <button
                key={code}
                type="button"
                aria-pressed={active}
                aria-label={`${label} (${native})`}
                onClick={() => handleLanguage(code, label)}
                className={`flex min-h-[64px] flex-col items-center justify-center rounded-2xl border-2 p-3 text-base font-bold transition-colors ${
                  active
                    ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                    : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)]'
                }`}
              >
                <span>{native}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="preset-heading" className="space-y-3">
        <h2 id="preset-heading" className="text-xl font-extrabold">
          {t('howDoYouGetAround')}
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {PROFILE_PRESET_LIST.map((preset) => {
            const Icon = PRESET_ICONS[preset.id];
            const active = profile.preset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                onClick={() => handlePreset(preset.id, preset.label)}
                className={`flex min-h-[72px] items-start gap-3 rounded-2xl border-2 p-4 text-left transition-colors ${
                  active
                    ? 'border-[var(--ap-primary)] bg-[var(--ap-surface-muted)]'
                    : 'border-[var(--ap-border)] bg-[var(--ap-surface)]'
                }`}
              >
                <Icon className="mt-0.5 h-6 w-6 shrink-0 text-[var(--ap-primary)]" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-base font-bold">{preset.label}</span>
                    {active && <Check className="h-5 w-5 text-[var(--ap-primary)]" aria-hidden="true" />}
                  </div>
                  <p className="mt-0.5 text-sm text-[var(--ap-text-muted)]">{preset.description}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <BigButton fullWidth onClick={handleSave}>
        {t('continueBtn')}
      </BigButton>
    </div>
  );
}
