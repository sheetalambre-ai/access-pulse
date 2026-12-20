import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

export interface PageHeaderProps {
  eyebrow?: string;
  eyebrowIcon?: ReactNode;
  title: string;
  subtitle?: string;
  backTo?: string;
  backLabel?: string;
  primaryAction?: ReactNode;
  metaBadges?: ReactNode;
}

export function PageHeader({
  eyebrow,
  eyebrowIcon,
  title,
  subtitle,
  backTo,
  backLabel,
  primaryAction,
  metaBadges,
}: PageHeaderProps) {
  return (
    <header className="space-y-3">
      {backTo && backLabel && (
        <Link
          to={backTo}
          className="ap-btn-interactive inline-flex min-h-[48px] items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-[var(--ap-primary)] hover:bg-[var(--ap-primary-soft)]"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{backLabel}</span>
        </Link>
      )}

      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 space-y-2.5">
          {(eyebrow || metaBadges) && (
            <div className="flex flex-wrap items-center gap-2">
              {eyebrow && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--ap-primary)]/25 bg-[var(--ap-primary-soft)] px-3 py-1 text-xs font-bold text-[var(--ap-primary)]">
                  {eyebrowIcon && <span aria-hidden="true">{eyebrowIcon}</span>}
                  <span>{eyebrow}</span>
                </span>
              )}
              {metaBadges}
            </div>
          )}

          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--ap-text)] sm:text-3xl">
            {title}
          </h1>

          {subtitle && (
            <p className="max-w-3xl text-sm leading-relaxed text-[var(--ap-text-secondary)] sm:text-base">
              {subtitle}
            </p>
          )}
        </div>

        {primaryAction && <div className="shrink-0">{primaryAction}</div>}
      </div>
    </header>
  );
}
