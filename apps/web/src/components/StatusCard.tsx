import type { ReactNode } from 'react';
import { RotateCw } from 'lucide-react';
import { BigButton } from './BigButton';

type StatusTone = 'neutral' | 'error' | 'warning' | 'success';

interface StatusCardProps {
  title: string;
  description: string;
  icon?: ReactNode;
  action?: ReactNode;
  tone?: StatusTone;
  onRetry?: () => void;
  retryLabel?: string;
}

const TONE_STYLES: Record<StatusTone, string> = {
  neutral: 'border-[var(--ap-border)] bg-[var(--ap-surface)] text-[var(--ap-text)]',
  error: 'border-[var(--ap-not-usable-border)] bg-[var(--ap-not-usable-bg)] text-[var(--ap-not-usable-text)]',
  warning: 'border-[var(--ap-help-border)] bg-[var(--ap-help-bg)] text-[var(--ap-help-text)]',
  success: 'border-[var(--ap-usable-border)] bg-[var(--ap-usable-bg)] text-[var(--ap-usable-text)]',
};

export function StatusCard({
  title,
  description,
  icon,
  action,
  tone = 'neutral',
  onRetry,
  retryLabel = 'Try again',
}: StatusCardProps) {
  return (
    <section
      role={tone === 'error' ? 'alert' : undefined}
      className={`rounded-3xl border p-6 sm:p-8 text-center shadow-xs ${TONE_STYLES[tone]}`}
    >
      {icon && (
        <div className="mx-auto mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--ap-surface-muted)] text-[var(--ap-primary)]" aria-hidden="true">
          {icon}
        </div>
      )}
      <h2 className="text-lg font-bold tracking-tight">{title}</h2>
      <p className="mx-auto mt-1.5 max-w-md text-sm sm:text-base leading-relaxed opacity-85">
        {description}
      </p>
      {(action || onRetry) && (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          {onRetry && (
            <BigButton
              variant="secondary"
              icon={<RotateCw className="h-4 w-4" />}
              onClick={onRetry}
            >
              {retryLabel}
            </BigButton>
          )}
          {action}
        </div>
      )}
    </section>
  );
}
