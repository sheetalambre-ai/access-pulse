import { ArrowUpRight } from 'lucide-react';
import type { EnrichedFinding } from '@accesspulse/shared';
import { useI18n } from '../lib/i18n';

interface FindingRowProps {
  finding: EnrichedFinding;
  isActive?: boolean;
  onSelect?: (finding: EnrichedFinding) => void;
}

export function FindingRow({ finding, isActive = false, onSelect }: FindingRowProps) {
  const { t } = useI18n();
  const impactBadge =
    finding.impactOnProfile === 'blocks'
      ? { label: 'Blocks', bg: 'var(--ap-not-usable-bg)', fg: 'var(--ap-not-usable-text)', border: 'var(--ap-not-usable-border)' }
      : finding.impactOnProfile === 'caution'
        ? { label: 'Caution', bg: 'var(--ap-help-bg)', fg: 'var(--ap-help-text)', border: 'var(--ap-help-border)' }
        : { label: 'Info', bg: 'var(--ap-unknown-bg)', fg: 'var(--ap-unknown-text)', border: 'var(--ap-unknown-border)' };

  const content = (
    <>
      {finding.frameUrl && (
        <img
          src={finding.frameUrl}
          alt={`Evidence frame at ${finding.start}: ${finding.description}`}
          className="h-20 w-28 shrink-0 rounded-2xl border border-[var(--ap-border)] object-cover"
          loading="lazy"
        />
      )}
      <div className="min-w-0 flex-1 text-left">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded-full bg-[var(--ap-surface-muted)] px-2.5 py-0.5 text-xs font-bold tabular-nums text-[var(--ap-text)]">
            {finding.start}
          </span>
          <span
            style={{
              backgroundColor: impactBadge.bg,
              color: impactBadge.fg,
              borderColor: impactBadge.border,
            }}
            className="rounded-full border px-2.5 py-0.5 text-xs font-bold"
          >
            {impactBadge.label}
          </span>
          {finding.estimate && (
            <span className="rounded-full border border-[var(--ap-border)] px-2.5 py-0.5 text-xs font-medium text-[var(--ap-text-muted)]">
              {finding.estimate.isMeasured ? t('measuredTag') : t('estimatedTag')}
            </span>
          )}
          <span className="text-xs font-medium capitalize text-[var(--ap-text-muted)]">
            {finding.confidence} conf.
          </span>
        </div>
        <p className="mt-1.5 text-base font-semibold leading-snug text-[var(--ap-text)]">
          {finding.description}
        </p>
        <div className="mt-1 flex items-center justify-between gap-2">
          <p className="text-sm text-[var(--ap-text-muted)]">{finding.impactReason}</p>
          {onSelect && (
            <span
              aria-hidden="true"
              className="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-[var(--ap-primary)]"
            >
              Seek <ArrowUpRight className="h-3.5 w-3.5" />
            </span>
          )}
        </div>
      </div>
    </>
  );

  const activeStyle = isActive
    ? 'border-[var(--ap-primary)] bg-[var(--ap-primary-soft)]/60 shadow-sm'
    : 'border-[var(--ap-border)] bg-[var(--ap-surface)]';

  if (onSelect) {
    return (
      <button
        type="button"
        onClick={() => onSelect(finding)}
        aria-pressed={isActive}
        data-selected={isActive ? 'true' : undefined}
        className={`flex min-h-[56px] w-full items-start gap-3.5 rounded-2xl border p-3.5 transition-all hover:border-[var(--ap-primary)] hover:shadow-xs ${activeStyle}`}
      >
        {content}
      </button>
    );
  }

  return (
    <article className={`flex items-start gap-3.5 rounded-2xl border p-3.5 ${activeStyle}`}>
      {content}
    </article>
  );
}
