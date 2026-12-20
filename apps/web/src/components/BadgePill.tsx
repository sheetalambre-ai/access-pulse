import type { ReactNode } from 'react';

export type BadgePillTone =
  | 'verified'
  | 'google'
  | 'pulse'
  | 'unknown'
  | 'barrier'
  | 'primary'
  | 'neutral';

export interface BadgePillProps {
  tone: BadgePillTone;
  icon?: ReactNode;
  children: ReactNode;
  testId?: string;
  className?: string;
}

const TONE_CLASSES: Record<BadgePillTone, string> = {
  verified:
    'border-[var(--ap-usable-border)]/60 bg-[var(--ap-usable-bg)] text-[var(--ap-usable-text)]',
  google:
    'border-[var(--ap-primary)]/35 bg-[var(--ap-primary-soft)] text-[var(--ap-primary)]',
  pulse:
    'border-[var(--ap-help-border)]/60 bg-[var(--ap-help-bg)] text-[var(--ap-help-text)]',
  unknown:
    'border-[var(--ap-unknown-border)]/70 bg-[var(--ap-unknown-bg)] text-[var(--ap-unknown-text)]',
  barrier:
    'border-[var(--ap-not-usable-border)]/60 bg-[var(--ap-not-usable-bg)] text-[var(--ap-not-usable-text)]',
  primary:
    'border-[var(--ap-primary)]/35 bg-[var(--ap-primary-soft)] text-[var(--ap-primary)]',
  neutral:
    'border-[var(--ap-border)] bg-[var(--ap-surface-muted)] text-[var(--ap-text-secondary)]',
};

export function BadgePill({ tone, icon, children, testId, className = '' }: BadgePillProps) {
  return (
    <span
      data-testid={testId}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold leading-tight ${TONE_CLASSES[tone]} ${className}`.trim()}
    >
      {icon && (
        <span className="shrink-0" aria-hidden="true">
          {icon}
        </span>
      )}
      <span>{children}</span>
    </span>
  );
}
