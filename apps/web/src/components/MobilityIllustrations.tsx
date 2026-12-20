import type { ProfilePresetId } from '@accesspulse/shared';

interface IllustrationProps {
  preset: ProfilePresetId;
  active?: boolean;
  className?: string;
}

/**
 * Custom duotone vector illustrations for each mobility profile,
 * designed with subtle teal + sky/indigo accents for onboarding & profile cards.
 */
export function MobilityIllustration({
  preset,
  active = false,
  className = 'h-14 w-14',
}: IllustrationProps) {
  const stroke = active ? 'var(--ap-primary)' : 'currentColor';
  const fillSoft = active ? 'rgba(20, 184, 166, 0.20)' : 'rgba(148, 163, 184, 0.16)';

  switch (preset) {
    case 'manual_wheelchair':
      return (
        <svg viewBox="0 0 56 56" fill="none" aria-hidden="true" className={className}>
          <rect width="56" height="56" rx="16" fill={fillSoft} />
          <circle cx="26" cy="15" r="4" stroke={stroke} strokeWidth="2.4" />
          <path
            d="M25 22v10h11l4 9"
            stroke={stroke}
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="24" cy="36" r="8.5" stroke={stroke} strokeWidth="2.4" />
          <circle cx="24" cy="36" r="2.2" fill={stroke} />
          <path d="M12 45h32" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" opacity="0.35" />
        </svg>
      );

    case 'power_wheelchair':
      return (
        <svg viewBox="0 0 56 56" fill="none" aria-hidden="true" className={className}>
          <rect width="56" height="56" rx="16" fill={fillSoft} />
          <circle cx="26" cy="14" r="3.8" stroke={stroke} strokeWidth="2.4" />
          <path
            d="M22 20v12h12v5M34 26h4"
            stroke={stroke}
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="22" cy="39" r="6" stroke={stroke} strokeWidth="2.4" />
          <circle cx="36" cy="40.5" r="4.5" stroke={stroke} strokeWidth="2.4" />
          <path
            d="M40 13l-3 5h4l-3 5"
            stroke="#0284c7"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'walker_crutches':
      return (
        <svg viewBox="0 0 56 56" fill="none" aria-hidden="true" className={className}>
          <rect width="56" height="56" rx="16" fill={fillSoft} />
          <circle cx="23" cy="14" r="3.8" stroke={stroke} strokeWidth="2.4" />
          <path
            d="M23 20l-2 11 4 11M22 24l9 2M32 24h5l3 18M32 24l-2 18"
            stroke={stroke}
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="40" cy="42.5" r="2.2" fill={stroke} />
        </svg>
      );

    case 'low_vision':
      return (
        <svg viewBox="0 0 56 56" fill="none" aria-hidden="true" className={className}>
          <rect width="56" height="56" rx="16" fill={fillSoft} />
          <path
            d="M11 28s6.5-10 17-10 17 10 17 10-6.5 10-17 10-17-10-17-10Z"
            stroke={stroke}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <circle cx="28" cy="28" r="5" stroke={stroke} strokeWidth="2.4" />
          <circle cx="29.5" cy="26.5" r="1.6" fill="#0284c7" />
          <path d="M18 43h4M26 43h4M34 43h4" stroke={stroke} strokeWidth="2.4" strokeLinecap="round" opacity="0.55" />
        </svg>
      );

    case 'blind_cane':
      return (
        <svg viewBox="0 0 56 56" fill="none" aria-hidden="true" className={className}>
          <rect width="56" height="56" rx="16" fill={fillSoft} />
          <circle cx="23" cy="14" r="3.8" stroke={stroke} strokeWidth="2.4" />
          <path
            d="M23 20l-2 12-4 10M21 32l5 10M22 24l8 4 11 14"
            stroke={stroke}
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="41.5" cy="42.5" r="2" fill="#ef4444" />
        </svg>
      );

    case 'elderly_fatigue':
      return (
        <svg viewBox="0 0 56 56" fill="none" aria-hidden="true" className={className}>
          <rect width="56" height="56" rx="16" fill={fillSoft} />
          <path
            d="M28 38s-11-6.6-11-14.5a6.2 6.2 0 0 1 11-3.8 6.2 6.2 0 0 1 11 3.8C39 31.4 28 38 28 38Z"
            stroke={stroke}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <path
            d="M21 27h4l2-4 3 8 2-4h3"
            stroke="#0284c7"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}
