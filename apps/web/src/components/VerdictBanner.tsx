import { AlertTriangle, CheckCircle2, HelpCircle, XCircle, Clock } from 'lucide-react';
import type { VerdictResult, VerdictStatus } from '@accesspulse/shared';
import { useI18n } from '../lib/i18n';

interface VerdictBannerProps {
  verdict: VerdictResult;
  title?: string;
  compact?: boolean;
}

const STYLE_MAP: Record<
  VerdictStatus,
  { bg: string; border: string; text: string; Icon: typeof CheckCircle2 }
> = {
  usable: {
    bg: 'var(--ap-usable-bg)',
    border: 'var(--ap-usable-border)',
    text: 'var(--ap-usable-text)',
    Icon: CheckCircle2,
  },
  usable_with_help: {
    bg: 'var(--ap-help-bg)',
    border: 'var(--ap-help-border)',
    text: 'var(--ap-help-text)',
    Icon: AlertTriangle,
  },
  not_usable: {
    bg: 'var(--ap-not-usable-bg)',
    border: 'var(--ap-not-usable-border)',
    text: 'var(--ap-not-usable-text)',
    Icon: XCircle,
  },
  unknown: {
    bg: 'var(--ap-unknown-bg)',
    border: 'var(--ap-unknown-border)',
    text: 'var(--ap-unknown-text)',
    Icon: HelpCircle,
  },
};

export function VerdictBanner({ verdict, title, compact = false }: VerdictBannerProps) {
  const { t } = useI18n();
  const cfg = STYLE_MAP[verdict.status];
  const Icon = cfg.Icon;

  const statusLabel =
    verdict.status === 'usable'
      ? t('verdictUsable')
      : verdict.status === 'usable_with_help'
        ? t('verdictHelp')
        : verdict.status === 'not_usable'
          ? t('verdictNotUsable')
          : t('verdictUnknown');

  return (
    <section
      aria-label={title ? `${title}: ${statusLabel}` : statusLabel}
      style={{
        backgroundColor: cfg.bg,
        borderColor: cfg.border,
        color: cfg.text,
      }}
      className={`border transition-colors ${compact ? 'rounded-2xl px-4 py-3.5' : 'rounded-3xl p-6 shadow-xs'}`}
    >
      <div className={`flex items-start ${compact ? 'gap-3.5' : 'gap-4'}`}>
        <span
          style={{ backgroundColor: 'var(--ap-surface)', borderColor: cfg.border }}
          className={`flex shrink-0 items-center justify-center rounded-2xl border shadow-2xs ${
            compact ? 'mt-0.5 h-10 w-10' : 'h-12 w-12'
          }`}
          aria-hidden="true"
        >
          <Icon className={compact ? 'h-5 w-5' : 'h-6 w-6'} style={{ color: cfg.border }} />
        </span>

        <div className="min-w-0 flex-1">
          {title && (
            <p className="text-xs font-semibold uppercase tracking-wider opacity-85">{title}</p>
          )}
          <div className={`${title ? 'mt-0.5' : ''} flex flex-wrap items-center gap-2`}>
            <p
              className={
                compact
                  ? 'text-lg font-extrabold leading-tight tracking-tight'
                  : 'text-2xl sm:text-3xl font-extrabold leading-tight tracking-tight'
              }
            >
              {statusLabel}
            </p>
            {(verdict.daysSinceChecked !== null || verdict.isStale) && (
              <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-current/20 bg-[var(--ap-surface)]/85 px-2.5 py-0.5 text-xs font-semibold">
                <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {verdict.isStale ? (
                  <span>{t('staleWarning')}</span>
                ) : (
                  <span>
                    {t('checkedOn')} {verdict.daysSinceChecked} {t('daysAgo')}
                  </span>
                )}
              </span>
            )}
          </div>
          <p className={`${compact ? 'mt-1 text-sm' : 'mt-1.5 text-base'} font-medium leading-relaxed`}>
            {verdict.oneLineReason}
          </p>
        </div>
      </div>
    </section>
  );
}
