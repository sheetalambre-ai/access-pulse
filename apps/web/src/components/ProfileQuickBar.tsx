import {
  Accessibility,
  Eye,
  Footprints,
  HeartPulse,
  PersonStanding,
  Zap,
} from 'lucide-react';
import { PROFILE_PRESETS, type ProfilePresetId } from '@accesspulse/shared';

const PRESET_ORDER: ProfilePresetId[] = [
  'manual_wheelchair',
  'low_vision',
  'power_wheelchair',
  'walker_crutches',
  'blind_cane',
  'elderly_fatigue',
];

const PRESET_ICONS: Record<ProfilePresetId, typeof Accessibility> = {
  manual_wheelchair: Accessibility,
  power_wheelchair: Zap,
  walker_crutches: Footprints,
  low_vision: Eye,
  blind_cane: PersonStanding,
  elderly_fatigue: HeartPulse,
};

interface ProfileQuickBarProps {
  activePreset: ProfilePresetId;
  onSelect: (preset: ProfilePresetId) => void;
  label?: string;
  refreshing?: boolean;
}

export function ProfileQuickBar({
  activePreset,
  onSelect,
  label = 'Try another profile',
  refreshing = false,
}: ProfileQuickBarProps) {
  return (
    <section aria-label={label} className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ap-text-muted)]">
          {label}
        </p>
        {refreshing && (
          <span role="status" className="text-xs font-semibold text-[var(--ap-primary)]">
            Updating…
          </span>
        )}
      </div>

      {/* Smooth horizontal scroll on narrow mobile; clean multi-pill wrap on tablet & desktop */}
      <div className="ap-scrollbar-hide flex gap-2 overflow-x-auto pb-1 md:flex-wrap md:overflow-visible md:pb-0">
        {PRESET_ORDER.map((presetId) => {
          const preset = PROFILE_PRESETS[presetId];
          const Icon = PRESET_ICONS[presetId];
          const active = activePreset === presetId;

          return (
            <button
              key={presetId}
              type="button"
              aria-pressed={active}
              onClick={() => onSelect(presetId)}
              className={`inline-flex min-h-[48px] shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-all ${
                active
                  ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)] shadow-xs'
                  : 'border-[var(--ap-border)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)] hover:bg-[var(--ap-primary-soft)]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{preset.shortLabel}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
