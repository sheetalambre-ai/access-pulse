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
  const energyGradId = `ap-wave-energy-${uid}`;
  const glowFilterId = `ap-wave-glow-${uid}`;

  // Periodic 960px wave paths so translating by -960px loops seamlessly
  const backWavePath =
    'M0 72 C 120 26, 240 108, 360 66 C 480 24, 600 104, 720 62 C 840 20, 900 84, 960 72 L 960 128 L 0 128 Z';
  const midWavePath =
    'M0 80 C 120 112, 240 34, 360 74 C 480 114, 600 38, 720 76 C 840 114, 900 60, 960 80 L 960 128 L 0 128 Z';
  const crestLinePath =
    'M0 76 C 120 36, 240 102, 360 70 C 480 38, 600 100, 720 68 C 840 36, 900 84, 960 76';

  return (
    <div
      aria-hidden="true"
      className={`ap-wave-ribbon ap-secondary-detail pointer-events-none select-none overflow-hidden [mask-image:linear-gradient(90deg,transparent_0%,black_7%,black_93%,transparent_100%)] ${className}`.trim()}
    >
      <svg
        viewBox="0 0 960 128"
        fill="none"
        preserveAspectRatio="xMidYMid slice"
        className="block h-full w-full"
      >
        <defs>
          <linearGradient id={clarityGradId} x1="0" y1="0" x2="960" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#3B5BFF" stopOpacity="0.16" />
            <stop offset="32%" stopColor="#6258B5" stopOpacity="0.48" />
            <stop offset="68%" stopColor="#A8A4E8" stopOpacity="0.54" />
            <stop offset="100%" stopColor="#3B5BFF" stopOpacity="0.16" />
          </linearGradient>
          <linearGradient id={navyGradId} x1="0" y1="0" x2="960" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#202A44" stopOpacity="0.08" />
            <stop offset="38%" stopColor="#6258B5" stopOpacity="0.34" />
            <stop offset="68%" stopColor="#C084FC" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#202A44" stopOpacity="0.08" />
          </linearGradient>
          <linearGradient id={energyGradId} x1="0" y1="0" x2="960" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#3B5BFF" />
            <stop offset="50%" stopColor="#A8A4E8" />
            <stop offset="100%" stopColor="#E879F9" />
          </linearGradient>
          <filter id={glowFilterId} x="-15%" y="-60%" width="130%" height="220%">
            <feGaussianBlur stdDeviation="3.2" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Animated bokeh pulse particles */}
        <g>
          <circle className="ap-node-float-1" cx="152" cy="36" r="2.4" fill="#6258B5" />
          <circle className="ap-node-float-2" cx="246" cy="24" r="3.2" fill="#A8A4E8" />
          <circle className="ap-node-float-3" cx="318" cy="20" r="2.1" fill="#3B5BFF" opacity="0.65" />
          <circle className="ap-node-float-2" cx="428" cy="32" r="2.8" fill="#E879F9" opacity="0.72" />
          <circle className="ap-node-float-1" cx="520" cy="22" r="2.4" fill="#A8A4E8" />
          <circle className="ap-node-float-3" cx="614" cy="29" r="3.2" fill="#6258B5" />
          <circle className="ap-node-float-1" cx="712" cy="38" r="2.6" fill="#3B5BFF" opacity="0.72" />
          <circle className="ap-node-float-2" cx="804" cy="26" r="2.2" fill="#E879F9" opacity="0.65" />
        </g>

        {/* Back harmonic ribbon gliding smoothly left */}
        <g className="ap-wave-flow-slow">
          <path d={backWavePath} fill={`url(#${clarityGradId})`} />
          <path d={backWavePath} transform="translate(960 0)" fill={`url(#${clarityGradId})`} />
        </g>

        {/* Mid harmonic ribbon gliding counter-phase right */}
        <g className="ap-wave-flow-mid">
          <path d={midWavePath} fill={`url(#${navyGradId})`} />
          <path d={midWavePath} transform="translate(960 0)" fill={`url(#${navyGradId})`} />
        </g>

        {/* Crisp baseline crest */}
        <path
          d={crestLinePath}
          stroke="var(--ap-primary)"
          strokeWidth="2"
          strokeLinecap="round"
          opacity="0.48"
        />

        {/* Traveling luminous energy pulse beam */}
        <path
          d={crestLinePath}
          className="ap-wave-energy-pulse"
          stroke={`url(#${energyGradId})`}
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray="170 820"
          filter={`url(#${glowFilterId})`}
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
