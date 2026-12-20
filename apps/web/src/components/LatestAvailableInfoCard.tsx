import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Clock,
  ExternalLink,
  Globe,
  HelpCircle,
  MapPin,
  ShieldCheck,
  Video,
} from 'lucide-react';
import type {
  FreshnessLabel,
  InformationSourceType,
  LatestAvailableInformation,
  VerificationStatus,
} from '@accesspulse/shared';

export function formatIstTimestamp(iso?: string): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return null;
  try {
    const datePart = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date);
    const timePart = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    })
      .format(date)
      .toUpperCase();
    return `${datePart} at ${timePart} IST`;
  } catch {
    return iso;
  }
}

const VERIFICATION_META: Record<
  VerificationStatus,
  { label: string; bg: string; border: string; text: string }
> = {
  verified: {
    label: 'Verified Audit',
    bg: 'var(--ap-usable-bg)',
    border: 'var(--ap-usable-border)',
    text: 'var(--ap-usable-text)',
  },
  community_reported: {
    label: 'Community Reported',
    bg: 'var(--ap-primary-soft)',
    border: 'var(--ap-primary-border)',
    text: 'var(--ap-primary)',
  },
  external_unverified: {
    label: 'External · Unverified',
    bg: 'var(--ap-help-bg)',
    border: 'var(--ap-help-border)',
    text: 'var(--ap-help-text)',
  },
  unknown: {
    label: 'Unknown',
    bg: 'var(--ap-unknown-bg)',
    border: 'var(--ap-unknown-border)',
    text: 'var(--ap-unknown-text)',
  },
};

const FRESHNESS_TEXT: Record<FreshnessLabel, string> = {
  recently_reported: 'Recently reported',
  older_information: 'Older information',
  no_recent_updates: 'No recent updates',
  retrieved_now: 'Retrieved now',
  unavailable: 'No recent updates',
};

function sourceIcon(sourceType: InformationSourceType) {
  switch (sourceType) {
    case 'verified_audit':
      return ShieldCheck;
    case 'community_pulse':
      return Activity;
    case 'google_places':
      return MapPin;
    case 'public_web':
      return Globe;
  }
}

function isSafeHttpUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export interface LatestAvailableInfoCardProps {
  latestInfo: LatestAvailableInformation;
  captureUrl: string;
  compact?: boolean;
  onAskCamera?: () => void;
  className?: string;
}

/**
 * Displays layered provenance-aware information in strict priority order:
 *   verified_audit > community_pulse > google_places > public_web > unknown
 * Always distinguishes source observation/publication timestamps from retrieval time.
 */
export function LatestAvailableInfoCard({
  latestInfo,
  captureUrl,
  compact = false,
  onAskCamera,
  className = '',
}: LatestAvailableInfoCardProps) {
  const retrievedFormatted = formatIstTimestamp(latestInfo.retrievedAt);
  const items = latestInfo.items;

  return (
    <section
      data-testid="latest-available-info-card"
      aria-label="Latest available accessibility information and sources"
      className={`ap-card space-y-4 p-4 sm:p-5 ${
        latestInfo.conflictNotice
          ? 'border-[var(--ap-not-usable-border)]'
          : !latestInfo.hasVerifiedAudit
            ? 'border-[var(--ap-help-border)]/70'
            : 'border-[var(--ap-border)]'
      } ${className}`.trim()}
    >
      {/* Header & Freshness Summary */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold"
            style={{
              backgroundColor: latestInfo.hasVerifiedAudit
                ? 'var(--ap-usable-bg)'
                : 'var(--ap-help-bg)',
              borderColor: latestInfo.hasVerifiedAudit
                ? 'var(--ap-usable-border)'
                : 'var(--ap-help-border)',
              color: latestInfo.hasVerifiedAudit
                ? 'var(--ap-usable-text)'
                : 'var(--ap-help-text)',
            }}
          >
            {latestInfo.hasVerifiedAudit ? (
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{latestInfo.hasVerifiedAudit ? 'Information Provenance' : 'Latest Available Information'}</span>
          </span>

          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--ap-surface-muted)] px-2.5 py-1 text-xs font-semibold text-[var(--ap-text)]">
            <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{latestInfo.freshnessSummary}</span>
          </span>
        </div>

        <h3 className="text-base font-extrabold text-[var(--ap-text)] sm:text-lg">
          {latestInfo.headline}
        </h3>
        <p className="text-sm leading-relaxed text-[var(--ap-text-muted)]">
          {latestInfo.safetyNotice}
        </p>
        {retrievedFormatted && (
          <p className="text-xs font-medium text-[var(--ap-text-muted)]">
            Information retrieved on <span className="font-semibold text-[var(--ap-text)]">{retrievedFormatted}</span>.
          </p>
        )}
      </div>

      {/* Conflict Alert Banner */}
      {latestInfo.conflictNotice && (
        <div
          role="alert"
          data-testid="provenance-conflict-banner"
          className="flex items-start gap-2.5 rounded-2xl border-2 border-[var(--ap-not-usable-border)] bg-[var(--ap-not-usable-bg)] p-3.5 text-sm font-semibold text-[var(--ap-not-usable-text)]"
        >
          <AlertTriangle className="mt-0.5 h-4.5 w-4.5 shrink-0" aria-hidden="true" />
          <span>{latestInfo.conflictNotice}</span>
        </div>
      )}

      {/* Layered Sources List */}
      {items.length > 0 && (
        <ol className="space-y-3" aria-label="Information sources in priority order">
          {items.map((item) => {
            const Icon = sourceIcon(item.sourceType);
            const vMeta = VERIFICATION_META[item.verificationStatus];
            const observedStr = formatIstTimestamp(item.observedAt);
            const reviewedStr = formatIstTimestamp(item.reviewedAt);
            const reportedStr = formatIstTimestamp(item.reportedAt);
            const publishedStr = formatIstTimestamp(item.publishedAt);
            const itemRetrievedStr = formatIstTimestamp(item.retrievedAt);
            const safeUrl = isSafeHttpUrl(item.sourceUrl) ? item.sourceUrl : undefined;

            return (
              <li
                key={item.id}
                data-testid={`provenance-item-${item.sourceType}`}
                className="rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-bg-subtle)]/70 p-3.5 sm:p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--ap-surface)] text-[var(--ap-primary)] shadow-2xs"
                      aria-hidden="true"
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="text-sm font-bold text-[var(--ap-text)]">
                      {item.sourceName}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      style={{
                        backgroundColor: vMeta.bg,
                        borderColor: vMeta.border,
                        color: vMeta.text,
                      }}
                      className="rounded-full border px-2.5 py-0.5 text-[11px] font-bold"
                    >
                      {vMeta.label}
                    </span>
                    <span className="rounded-full bg-[var(--ap-surface)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--ap-text-muted)]">
                      {FRESHNESS_TEXT[item.freshnessLabel]}
                    </span>
                  </div>
                </div>

                <p className="mt-2 text-sm font-semibold leading-snug text-[var(--ap-text)]">
                  {item.summary}
                </p>

                {item.details && item.details.length > 0 && !compact && (
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-xs leading-relaxed text-[var(--ap-text-muted)]">
                    {item.details.map((d) => (
                      <li key={d}>{d}</li>
                    ))}
                  </ul>
                )}

                {/* Honest, distinct timestamps */}
                <dl className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-medium text-[var(--ap-text-muted)]">
                  {observedStr && (
                    <div>
                      <dt className="inline font-bold">Observed: </dt>
                      <dd className="inline">{observedStr}</dd>
                    </div>
                  )}
                  {reviewedStr && (
                    <div>
                      <dt className="inline font-bold">Reviewed: </dt>
                      <dd className="inline">{reviewedStr}</dd>
                    </div>
                  )}
                  {reportedStr && (
                    <div>
                      <dt className="inline font-bold">Reported: </dt>
                      <dd className="inline">{reportedStr}</dd>
                    </div>
                  )}
                  {publishedStr && (
                    <div>
                      <dt className="inline font-bold">Published: </dt>
                      <dd className="inline">{publishedStr}</dd>
                    </div>
                  )}
                  {itemRetrievedStr && (
                    <div>
                      <dt className="inline font-bold">Retrieved: </dt>
                      <dd className="inline">{itemRetrievedStr}</dd>
                    </div>
                  )}
                </dl>

                {safeUrl && (
                  <div className="mt-2">
                    <a
                      href={safeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[48px] items-center gap-1.5 text-xs font-bold text-[var(--ap-primary)] underline-offset-2 hover:underline"
                    >
                      <span>View source</span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    </a>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {/* Contribution CTAs */}
      {!compact && (
        <div className="flex flex-wrap gap-2.5 pt-1">
          <Link
            to={captureUrl}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[var(--ap-primary)] px-5 text-sm font-bold text-[var(--ap-primary-fg)] transition-colors hover:bg-[var(--ap-primary-hover)]"
          >
            <Video className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>+ Record a route video</span>
          </Link>

          {onAskCamera && (
            <button
              type="button"
              onClick={onAskCamera}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full border border-[var(--ap-primary)] bg-[var(--ap-primary-soft)] px-5 text-sm font-bold text-[var(--ap-primary)] transition-colors hover:bg-[var(--ap-primary)] hover:text-[var(--ap-primary-fg)]"
            >
              <span>Ask with Camera Assist</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}
