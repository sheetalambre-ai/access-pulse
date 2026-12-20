import { useId } from 'react';

export type MetricRingTone = 'teal' | 'charcoal' | 'usable' | 'help' | 'danger';

const TONE_STROKES: Record<MetricRingTone, string> = {
  teal: 'var(--ap-primary)',
  charcoal: 'var(--ap-text)',
  usable: 'var(--ap-usable-border)',
  help: 'var(--ap-help-border)',
  danger: 'var(--ap-not-usable-border)',
};

const TONE_TEXT: Record<MetricRingTone, string> = {
  teal: 'var(--ap-primary)',
  charcoal: 'var(--ap-text)',
  usable: 'var(--ap-usable-text)',
  help: 'var(--ap-help-text)',
  danger: 'var(--ap-not-usable-text)',
};

/**
 * Signature 3-layer navy-to-indigo-to-periwinkle AccessPulse acoustic waveform.
 * Strictly decorative (`aria-hidden="true"`), automatically hidden in High-Contrast
 * and Simplified modes, and kept still under Reduced Motion.
 */
export function PulseWaveRibbon({ className = '' }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const clarityGradId = `ap-wave-clarity-${uid}`;
  const navyGradId = `ap-wave-navy-${uid}`;

  return (
    <div
      aria-hidden="true"
      className={`ap-wave-ribbon ap-secondary-detail pointer-events-none select-none overflow-hidden ${className}`.trim()}
    >
      <svg
        viewBox="0 0 960 128"
        fill="none"
        preserveAspectRatio="xMidYMid slice"
        className="block h-full w-full"
      >
        <defs>
          <linearGradient id={clarityGradId} x1="0" y1="0" x2="960" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#202A44" stopOpacity="0.12" />
            <stop offset="32%" stopColor="#6258B5" stopOpacity="0.46" />
            <stop offset="68%" stopColor="#A8A4E8" stopOpacity="0.5" />
            <stop offset="100%" stopColor="#6258B5" stopOpacity="0.12" />
          </linearGradient>
          <linearGradient id={navyGradId} x1="0" y1="0" x2="960" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#202A44" stopOpacity="0.06" />
            <stop offset="38%" stopColor="#202A44" stopOpacity="0.26" />
            <stop offset="65%" stopColor="#6258B5" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#202A44" stopOpacity="0.05" />
          </linearGradient>
        </defs>

        {/* Subtle scattered ambient pulse nodes */}
        <g opacity="0.58">
          <circle cx="152" cy="36" r="2.2" fill="#6258B5" />
          <circle cx="246" cy="24" r="3" fill="#A8A4E8" />
          <circle cx="318" cy="18" r="2" fill="#202A44" opacity="0.42" />
          <circle cx="428" cy="34" r="2.6" fill="#6258B5" />
          <circle cx="520" cy="22" r="2.2" fill="#202A44" opacity="0.38" />
          <circle cx="614" cy="29" r="3" fill="#A8A4E8" />
          <circle cx="712" cy="40" r="2.4" fill="#6258B5" />
          <circle cx="804" cy="28" r="2" fill="#A8A4E8" />
          <circle cx="282" cy="108" r="2.2" fill="#6258B5" />
          <circle cx="478" cy="112" r="2.5" fill="#202A44" opacity="0.3" />
          <circle cx="668" cy="106" r="2.2" fill="#A8A4E8" />
        </g>

        {/* Back indigo-periwinkle harmonic ribbon */}
        <path
          d="M0 78 C 85 78, 128 54, 198 62 C 266 70, 310 22, 378 24 C 446 26, 476 88, 536 86 C 594 84, 622 40, 684 42 C 748 44, 784 82, 848 76 C 892 72, 924 68, 960 72 L960 116 L0 116 Z"
          fill={`url(#${clarityGradId})`}
        />

        {/* Mid intelligence navy ribbon */}
        <path
          d="M0 84 C 92 82, 150 66, 224 74 C 292 82, 326 42, 392 44 C 454 46, 488 94, 548 92 C 606 90, 640 52, 698 54 C 756 56, 792 90, 858 84 C 900 80, 932 76, 960 78 L960 116 L0 116 Z"
          fill={`url(#${navyGradId})`}
        />

        {/* Crisp foreground pulse crest */}
        <path
          d="M0 82 C 92 80, 150 64, 224 72 C 292 80, 326 40, 392 42 C 454 44, 488 92, 548 90 C 606 88, 640 50, 698 52 C 756 54, 792 88, 858 82 C 900 78, 932 74, 960 76"
          stroke="var(--ap-primary)"
          strokeWidth="2.5"
          strokeLinecap="round"
          opacity="0.72"
        />
      </svg>
    </div>
  );
}

export interface SculptedMetricRingProps {
  value: number;
  max: number;
  displayValue?: string;
  label: string;
  sublabel?: string;
  tone?: MetricRingTone;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/**
 * Tactile sculpted circular progress dial inspired by the Stitch redesign.
 * Renders cleanly across Light, Dark, High-Contrast Light, High-Contrast Dark,
 * and print modes with guaranteed text contrast.
 */
export function SculptedMetricRing({
  value,
  max,
  displayValue,
  label,
  sublabel,
  tone = 'teal',
  size = 'md',
  className = '',
}: SculptedMetricRingProps) {
  const safeMax = Math.max(1, max);
  const clamped = Math.max(0, Math.min(safeMax, value));
  const ratio = clamped / safeMax;

  const px = size === 'sm' ? 68 : size === 'lg' ? 96 : 82;
  const strokeWidth = size === 'sm' ? 6 : 7;
  const radius = (px - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - Math.max(clamped > 0 ? 0.08 : 0, ratio));

  const readout = displayValue ?? String(value);

  return (
    <div
      className={`flex flex-col items-center text-center ${className}`.trim()}
      role="img"
      aria-label={`${label}: ${readout}${sublabel ? ` ${sublabel}` : ''}`}
    >
      <div
        className="ap-sculpt-ring relative flex items-center justify-center rounded-full"
        style={{ width: px, height: px }}
        aria-hidden="true"
      >
        <svg
          width={px}
          height={px}
          viewBox={`0 0 ${px} ${px}`}
          className="-rotate-90"
        >
          <circle
            cx={px / 2}
            cy={px / 2}
            r={radius}
            fill="none"
            stroke="var(--ap-surface-muted)"
            strokeWidth={strokeWidth}
          />
          {clamped > 0 && (
            <circle
              cx={px / 2}
              cy={px / 2}
              r={radius}
              fill="none"
              stroke={TONE_STROKES[tone]}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
            />
          )}
        </svg>
        <span
          className="absolute inset-0 flex items-center justify-center font-extrabold leading-none tabular-nums"
          style={{
            color: TONE_TEXT[tone],
            fontSize: size === 'sm' ? '0.95rem' : size === 'lg' ? '1.25rem' : '1.1rem',
          }}
        >
          {readout}
        </span>
      </div>
      <span className="mt-2 text-xs font-bold leading-tight text-[var(--ap-text)]">
        {label}
      </span>
      {sublabel && (
        <span className="ap-secondary-detail mt-0.5 text-[11px] font-medium leading-tight text-[var(--ap-text-muted)]">
          {sublabel}
        </span>
      )}
    </div>
  );
}

export interface EditorialMetricBarProps {
  label: string;
  count: number;
  total: number;
  tone?: MetricRingTone;
}

/**
 * Crisp horizontal metric bar matching the Stitch porcelain/charcoal/teal language.
 */
export function EditorialMetricBar({
  label,
  count,
  total,
  tone = 'teal',
}: EditorialMetricBarProps) {
  const safeTotal = Math.max(1, total);
  const pct = Math.min(100, Math.round((Math.max(0, count) / safeTotal) * 100));

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs font-semibold">
        <span className="text-[var(--ap-text)]">{label}</span>
        <span className="tabular-nums text-[var(--ap-text-muted)]">{count}</span>
      </div>
      <div
        aria-hidden="true"
        className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--ap-surface-muted)]"
      >
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{
            width: `${count > 0 ? Math.max(8, pct) : 0}%`,
            backgroundColor: TONE_STROKES[tone],
          }}
        />
      </div>
    </div>
  );
}
