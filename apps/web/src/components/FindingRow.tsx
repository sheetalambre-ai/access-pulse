import type { EnrichedFinding } from '@accesspulse/shared';
import { useI18n } from '../lib/i18n';

interface FindingRowProps {
  finding: EnrichedFinding;
  onSelect?: (finding: EnrichedFinding) => void;
}

export function FindingRow({ finding, onSelect }: FindingRowProps) {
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
          className="h-20 w-28 shrink-0 rounded-xl object-cover border border-[var(--ap-border)]"
          loading="lazy"
        />
      )}
      <div className="min-w-0 flex-1 text-left">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md bg-[var(--ap-surface-muted)] px-2 py-0.5 text-sm font-bold tabular-nums">
            {finding.start}
          </span>
          <span
            style={{
              backgroundColor: impactBadge.bg,
              color: impactBadge.fg,
              borderColor: impactBadge.border,
            }}
            className="rounded-md border px-2 py-0.5 text-xs font-bold"
          >
            {impactBadge.label}
          </span>
          <span className="text-xs font-medium text-[var(--ap-text-muted)]">
            {finding.confidence} confidence
          </span>
          {finding.estimate && (
            <span className="rounded-md border border-[var(--ap-border)] px-2 py-0.5 text-xs font-medium">
              {finding.estimate.isMeasured ? t('measuredTag') : t('estimatedTag')}
            </span>
          )}
        </div>
        <p className="mt-1.5 text-base font-medium leading-snug text-[var(--ap-text)]">
          {finding.description}
        </p>
        <p className="mt-1 text-sm text-[var(--ap-text-muted)]">{finding.impactReason}</p>
      </div>
    </>
  );

  if (onSelect) {
    return (
      <button
        type="button"
        onClick={() => onSelect(finding)}
        aria-label={finding.screenReaderText}
        className="flex min-h-[56px] w-full items-start gap-3 rounded-2xl border-2 border-[var(--ap-border)] bg-[var(--ap-surface)] p-3 hover:border-[var(--ap-primary)] transition-colors"
      >
        {content}
      </button>
    );
  }

  return (
    <article
      aria-label={finding.screenReaderText}
      className="flex items-start gap-3 rounded-2xl border-2 border-[var(--ap-border)] bg-[var(--ap-surface)] p-3"
    >
      {content}
    </article>
  );
}
