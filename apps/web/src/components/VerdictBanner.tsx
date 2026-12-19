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
      className={`rounded-2xl border-2 ${compact ? 'p-3.5' : 'p-5'}`}
    >
      <div className="flex items-start gap-3">
        <Icon className={compact ? 'mt-0.5 h-6 w-6 shrink-0' : 'mt-0.5 h-8 w-8 shrink-0'} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          {title && <p className="text-sm font-medium opacity-90">{title}</p>}
          <p className={compact ? 'text-lg font-bold leading-snug' : 'text-2xl font-extrabold leading-tight'}>
            {statusLabel}
          </p>
          <p className="mt-1 text-base leading-snug">{verdict.oneLineReason}</p>

          {(verdict.daysSinceChecked !== null || verdict.isStale) && (
            <p className="mt-2 inline-flex flex-wrap items-center gap-1.5 text-sm font-semibold">
              <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
              {verdict.isStale ? (
                <span>{t('staleWarning')}</span>
              ) : (
                <span>
                  {t('checkedOn')} {verdict.daysSinceChecked} {t('daysAgo')}
                </span>
              )}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
