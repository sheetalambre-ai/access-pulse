import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ClipboardCopy,
  ExternalLink,
  Printer,
  Share2,
  ShieldAlert,
  Video,
  Wrench,
} from 'lucide-react';
import {
  REMEDIATION_STATUSES,
  type InstitutionReport,
  type PriorityFixItem,
  type RemediationCase,
  type RemediationStatus,
} from '@accesspulse/shared';
import { getAuditReport } from '../lib/api';
import { useAnnouncer } from '../lib/live-region';
import { BigButton } from '../components/BigButton';
import { StatusCard } from '../components/StatusCard';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { AuditStageStepper } from '../components/AuditStageStepper';
import {
  REMEDIATION_STATUS_META,
  RemediationTracker,
} from '../components/RemediationTracker';
import { EditorialMetricBar, SculptedMetricRing } from '../components/PulseVisuals';

type PriorityLevel = 'P0' | 'P1' | 'P2';

const PRIORITY_ORDER: Record<PriorityLevel, number> = { P0: 0, P1: 1, P2: 2 };

const PRIORITY_META: Record<
  PriorityLevel,
  { label: string; bg: string; border: string; text: string }
> = {
  P0: {
    label: 'P0 · Critical',
    bg: 'var(--ap-not-usable-bg)',
    border: 'var(--ap-not-usable-border)',
    text: 'var(--ap-not-usable-text)',
  },
  P1: {
    label: 'P1 · High',
    bg: 'var(--ap-help-bg)',
    border: 'var(--ap-help-border)',
    text: 'var(--ap-help-text)',
  },
  P2: {
    label: 'P2 · Medium',
    bg: 'var(--ap-unknown-bg)',
    border: 'var(--ap-unknown-border)',
    text: 'var(--ap-unknown-text)',
  },
};

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

async function copyTextSafe(text: string): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
    return false;
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function ReportPage() {
  const { auditId = '' } = useParams();
  const { announce } = useAnnouncer();

  const [report, setReport] = useState<InstitutionReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [shareStatus, setShareStatus] = useState<string | null>(null);
  const [manualCopyText, setManualCopyText] = useState<{ label: string; value: string } | null>(
    null,
  );
  const [sugamyaStatus, setSugamyaStatus] = useState<string | null>(null);

  const loadReport = useCallback(() => {
    if (!auditId) return;
    setLoading(true);
    setError(null);
    getAuditReport(auditId)
      .then((res) => {
        setReport(res);
        setError(null);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to load report');
      })
      .finally(() => {
        setLoading(false);
      });
  }, [auditId]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const sortedFixList = useMemo<PriorityFixItem[]>(() => {
    if (!report) return [];
    return [...report.fixList].sort(
      (a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || b.severity - a.severity,
    );
  }, [report]);

  const counts = useMemo(() => {
    const result: Record<PriorityLevel, number> = { P0: 0, P1: 0, P2: 0 };
    for (const item of sortedFixList) {
      result[item.priority] += 1;
    }
    return result;
  }, [sortedFixList]);

  const remediationByFindingId = useMemo(() => {
    const map = new Map<string, RemediationCase>();
    for (const rem of report?.remediations ?? []) {
      map.set(rem.findingId, rem);
    }
    return map;
  }, [report?.remediations]);

  const remediationCounts = useMemo(() => {
    const result: Record<RemediationStatus, number> = {
      open: 0,
      in_progress: 0,
      verification_submitted: 0,
      verified_fixed: 0,
    };
    for (const rem of report?.remediations ?? []) {
      result[rem.status] += 1;
    }
    return result;
  }, [report?.remediations]);

  const handleRemediationUpdated = useCallback((updated: RemediationCase) => {
    setReport((prev) => {
      if (!prev) return prev;
      const existing = prev.remediations ?? [];
      const idx = existing.findIndex(
        (r) => r.remediationId === updated.remediationId || r.findingId === updated.findingId,
      );
      const next =
        idx >= 0
          ? existing.map((r, i) => (i === idx ? updated : r))
          : [...existing, updated];
      return { ...prev, remediations: next };
    });
  }, []);

  const shareUrl = useMemo(() => {
    if (!report) return '';
    try {
      return new URL(report.shareUrl || window.location.pathname, window.location.origin).toString();
    } catch {
      return report.shareUrl || window.location.href;
    }
  }, [report]);

  const handleShare = async () => {
    if (!report) return;
    setManualCopyText(null);
    const title = `AccessPulse Audit — ${report.place.name} (${report.entrance.label})`;
    const text = `${report.place.name}, ${report.entrance.label}: ${report.fixList.length} accessibility issue(s) documented.`;

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text, url: shareUrl });
        const msg = 'Report link shared.';
        setShareStatus(msg);
        announce(msg);
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }

    const copied = await copyTextSafe(shareUrl);
    if (copied) {
      const msg = 'Report link copied to clipboard.';
      setShareStatus(msg);
      announce(msg);
    } else {
      const msg = 'Could not copy automatically. Copy the link below.';
      setShareStatus(msg);
      setManualCopyText({ label: 'Report link', value: shareUrl });
      announce(msg, 'assertive');
    }
  };

  const handleSugamyaBharat = async () => {
    if (!report) return;
    setManualCopyText(null);
    const { summaryText, portalUrl } = report.sugamyaBharatPayload;

    const copied = await copyTextSafe(summaryText);
    if (copied) {
      const msg =
        'Structured grievance summary copied to clipboard. Opening Sugamya Bharat portal in a new tab.';
      setSugamyaStatus(msg);
      announce(msg);
    } else {
      const msg =
        'Clipboard access was blocked. Copy the grievance summary below and submit it on Sugamya Bharat.';
      setSugamyaStatus(msg);
      setManualCopyText({ label: 'Sugamya Bharat grievance summary', value: summaryText });
      announce(msg, 'assertive');
    }

    if (isSafeHttpUrl(portalUrl)) {
      window.open(portalUrl, '_blank', 'noopener,noreferrer');
    }
  };

  if (loading && !report) {
    return <LoadingSkeleton variant="report" label="Loading institution report…" />;
  }
  if (error || !report) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <h1 className="text-2xl font-extrabold">Institution Accessibility Report</h1>
        <StatusCard
          tone="error"
          title="Report unavailable"
          description={error ?? 'Not found.'}
          onRetry={loadReport}
        />
      </div>
    );
  }

  const safePortalUrl = isSafeHttpUrl(report.sugamyaBharatPayload.portalUrl)
    ? report.sugamyaBharatPayload.portalUrl
    : undefined;

  const totalFixes = Math.max(1, sortedFixList.length);

  return (
    <div className="report-print-root mx-auto max-w-5xl space-y-6 pb-10">
      <style>{`
        @media print {
          .report-print-root {
            color: #000000 !important;
            background: #ffffff !important;
          }
          .report-card {
            break-inside: avoid;
            page-break-inside: avoid;
            border-color: #000000 !important;
            background: #ffffff !important;
            color: #000000 !important;
            box-shadow: none !important;
          }
          .report-badge {
            border: 1px solid #000000 !important;
            background: #ffffff !important;
            color: #000000 !important;
          }
          .print-only-block {
            display: block !important;
          }
        }
        .print-only-block {
          display: none;
        }
      `}</style>

      <div className="no-print">
        <AuditStageStepper activeStage={5} compact />
      </div>

      {/* Top Navigation & Share Toolbar */}
      <div className="no-print flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Link
          to={`/places/${report.place.placeId}`}
          className="inline-flex min-h-[48px] items-center gap-1.5 self-start rounded-full px-3 text-sm font-semibold text-[var(--ap-primary)] transition-colors hover:bg-[var(--ap-primary-soft)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to {report.place.name}</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={`/evidence/${report.entrance.entranceId}`}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-sm font-semibold text-[var(--ap-text)] shadow-[var(--ap-shadow-xs)] transition-colors hover:border-[var(--ap-primary)]"
          >
            <Video className="h-4 w-4 text-[var(--ap-primary)]" aria-hidden="true" />
            <span>View Evidence</span>
          </Link>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-sm font-semibold text-[var(--ap-text)] shadow-[var(--ap-shadow-xs)] transition-colors hover:border-[var(--ap-primary)]"
          >
            <Printer className="h-4 w-4 text-[var(--ap-primary)]" aria-hidden="true" />
            <span>Print / PDF</span>
          </button>
          <button
            type="button"
            onClick={() => void handleShare()}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-sm font-semibold text-[var(--ap-text)] shadow-[var(--ap-shadow-xs)] transition-colors hover:border-[var(--ap-primary)]"
          >
            <Share2 className="h-4 w-4 text-[var(--ap-primary)]" aria-hidden="true" />
            <span>Share link</span>
          </button>
        </div>
      </div>

      {shareStatus && (
        <p
          role="status"
          aria-live="polite"
          className="no-print flex items-center gap-2 rounded-2xl border border-[var(--ap-usable-border)]/45 bg-[var(--ap-usable-bg)] px-4 py-3 text-sm font-semibold text-[var(--ap-usable-text)]"
        >
          <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{shareStatus}</span>
        </p>
      )}

      {/* Executive Report Dossier Sheet */}
      <header className="ap-card report-card overflow-hidden">
        <div
          aria-hidden="true"
          className="no-print h-1.5 w-full"
          style={{ background: 'var(--ap-accent-gradient)' }}
        />

        <div className="space-y-6 p-6 sm:p-8">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1.5">
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--ap-primary)]">
                Institution Accessibility Fix-List · Harmonised Guidelines 2021
              </p>
              <h1 className="text-2xl font-extrabold leading-tight tracking-tight text-[var(--ap-text)] sm:text-3xl lg:text-4xl">
                {report.place.name}
              </h1>
              <p className="text-base font-bold text-[var(--ap-text-secondary)]">
                {report.entrance.label}
              </p>
              <p className="text-sm text-[var(--ap-text-muted)]">{report.place.formattedAddress}</p>
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-4 border-y border-[var(--ap-border)] py-4 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-[var(--ap-text-muted)]">
                Audit Date
              </dt>
              <dd className="mt-0.5 font-bold tabular-nums text-[var(--ap-text)]">
                {formatDate(report.audit.recordedAt)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-[var(--ap-text-muted)]">
                Arrival Mode
              </dt>
              <dd className="mt-0.5 font-bold capitalize text-[var(--ap-text)]">
                {report.entrance.arrivalMode}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-[var(--ap-text-muted)]">
                Issues Documented
              </dt>
              <dd className="mt-0.5 font-bold tabular-nums text-[var(--ap-text)]">
                {sortedFixList.length}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-[var(--ap-text-muted)]">
                Audit ID
              </dt>
              <dd className="mt-0.5 truncate font-mono text-xs font-semibold text-[var(--ap-text-secondary)]">
                {report.audit.auditId}
              </dd>
            </div>
          </dl>

          <p className="text-sm leading-relaxed text-[var(--ap-text-secondary)] sm:text-base">
            {report.summary}
          </p>

          {/* Sculpted Radial Dials & Priority Bars (Stitch redesign) */}
          <div className="space-y-4">
            <div
              className="grid grid-cols-2 gap-4 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-bg-subtle)]/70 p-4 sm:grid-cols-4"
              aria-label="Issue counts by priority"
            >
              <SculptedMetricRing
                value={counts.P0}
                max={totalFixes}
                label={PRIORITY_META.P0.label}
                tone="danger"
                size="md"
              />
              <SculptedMetricRing
                value={counts.P1}
                max={totalFixes}
                label={PRIORITY_META.P1.label}
                tone="help"
                size="md"
              />
              <SculptedMetricRing
                value={counts.P2}
                max={totalFixes}
                label={PRIORITY_META.P2.label}
                tone="charcoal"
                size="md"
              />
              <SculptedMetricRing
                value={remediationCounts.verified_fixed}
                max={totalFixes}
                label="Verified fixed"
                sublabel="With proof"
                tone="usable"
                size="md"
              />
            </div>

            {sortedFixList.length > 0 && (
              <div className="ap-secondary-detail grid grid-cols-1 gap-3 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface)] p-4 sm:grid-cols-3">
                <EditorialMetricBar
                  label={PRIORITY_META.P0.label}
                  count={counts.P0}
                  total={totalFixes}
                  tone="danger"
                />
                <EditorialMetricBar
                  label={PRIORITY_META.P1.label}
                  count={counts.P1}
                  total={totalFixes}
                  tone="help"
                />
                <EditorialMetricBar
                  label={PRIORITY_META.P2.label}
                  count={counts.P2}
                  total={totalFixes}
                  tone="charcoal"
                />
              </div>
            )}
          </div>

          {/* Remediation Progress Summary Bar */}
          <div
            data-testid="remediation-summary-bar"
            aria-label="Remediation progress summary"
            className="space-y-2.5 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/60 p-4"
          >
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--ap-text-muted)]">
              Remediation Progress
            </p>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {REMEDIATION_STATUSES.map((status) => {
                const meta = REMEDIATION_STATUS_META[status];
                const StatusIcon = meta.Icon;
                return (
                  <div
                    key={status}
                    style={{
                      backgroundColor: meta.bg,
                      borderColor: meta.border,
                      color: meta.text,
                    }}
                    className="report-badge flex items-center gap-2 rounded-xl border px-3 py-2.5"
                  >
                    <StatusIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <span className="block text-lg font-extrabold leading-none tabular-nums">
                        {remediationCounts[status]}
                      </span>
                      <span className="mt-0.5 block text-[11px] font-bold leading-tight">
                        {meta.label}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Sugamya Bharat Institutional Handoff Strip */}
          <div className="no-print flex flex-col gap-4 rounded-2xl border border-[var(--ap-primary)]/25 bg-[var(--ap-primary-soft)]/60 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-1">
              <p className="text-sm font-bold text-[var(--ap-text)]">
                Official Grievance &amp; Remediation Handoff
              </p>
              <p className="text-xs leading-relaxed text-[var(--ap-text-secondary)] sm:text-sm">
                Copy the structured Harmonised Guidelines 2021 summary and lodge it with the facility administrator or Sugamya Bharat.
              </p>
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center shrink-0">
              <BigButton
                variant="primary"
                icon={<ClipboardCopy className="h-4 w-4" />}
                onClick={() => void handleSugamyaBharat()}
              >
                Copy summary &amp; file
              </BigButton>

              {safePortalUrl && (
                <a
                  href={safePortalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full border border-[var(--ap-primary)]/40 bg-[var(--ap-surface)] px-5 text-sm font-bold text-[var(--ap-primary)] transition-colors hover:bg-[var(--ap-primary)] hover:text-[var(--ap-primary-fg)]"
                >
                  <span>Sugamya Bharat portal</span>
                  <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
                </a>
              )}
            </div>
          </div>

          {sugamyaStatus && (
            <div
              role="status"
              aria-live="polite"
              className="no-print space-y-1.5 rounded-2xl border border-[var(--ap-border-strong)] bg-[var(--ap-surface-muted)] px-4 py-3 text-sm text-[var(--ap-text)]"
            >
              <p className="flex items-start gap-2 font-semibold">
                <ClipboardCopy className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ap-primary)]" aria-hidden="true" />
                <span>{sugamyaStatus}</span>
              </p>
            </div>
          )}

          {manualCopyText && (
            <div className="no-print space-y-1.5 rounded-2xl border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] p-4">
              <label htmlFor="manual-copy-box" className="block text-xs font-bold uppercase">
                {manualCopyText.label}
              </label>
              <textarea
                id="manual-copy-box"
                readOnly
                rows={4}
                value={manualCopyText.value}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full rounded-xl border border-[var(--ap-border)] bg-[var(--ap-bg)] p-2.5 font-mono text-xs text-[var(--ap-text)]"
              />
            </div>
          )}
        </div>
      </header>

      {/* Prioritised Engineering Fix-List */}
      <section aria-labelledby="fixlist-heading" className="space-y-4">
        <h2
          id="fixlist-heading"
          className="text-xl font-bold tracking-tight text-[var(--ap-text)] sm:text-2xl"
        >
          Priority Fix-List ({sortedFixList.length})
        </h2>

        {sortedFixList.length === 0 ? (
          <StatusCard
            icon={<CheckCircle2 className="h-8 w-8" />}
            title="No remediation items required"
            description="No barriers were recorded along this entrance route in this audit."
          />
        ) : (
          <ol className="space-y-4">
            {sortedFixList.map((item) => {
              const pMeta = PRIORITY_META[item.priority];
              return (
                <li key={item.findingId} className="ap-card report-card p-5 sm:p-6">
                  <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-12">
                    {/* Evidence Thumbnail & Timestamp Deep-link */}
                    <div className="space-y-2.5 md:col-span-4">
                      {item.frameUrl && (
                        <img
                          src={item.frameUrl}
                          alt={`Evidence frame at ${item.start}: ${item.description}`}
                          className="aspect-video w-full rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)] object-cover"
                          loading="lazy"
                        />
                      )}
                      <Link
                        to={`/evidence/${report.entrance.entranceId}?finding=${encodeURIComponent(item.findingId)}`}
                        className="no-print inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full border border-[var(--ap-primary)]/35 bg-[var(--ap-primary-soft)] px-4 text-xs font-bold text-[var(--ap-primary)] transition-colors hover:bg-[var(--ap-primary)] hover:text-[var(--ap-primary-fg)]"
                      >
                        <Video className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>View evidence at {item.start}</span>
                      </Link>
                    </div>

                    {/* Clause Metadata, Issue Description & Recommended Remediation */}
                    <div className="space-y-3 md:col-span-8">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          style={{
                            backgroundColor: pMeta.bg,
                            borderColor: pMeta.border,
                            color: pMeta.text,
                          }}
                          className="report-badge inline-flex items-center gap-1 rounded-full border px-3 py-0.5 text-xs font-extrabold"
                        >
                          {item.priority === 'P0' ? (
                            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>{pMeta.label}</span>
                        </span>
                        <span className="report-badge rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface-muted)] px-3 py-0.5 text-xs font-bold text-[var(--ap-text)]">
                          {item.guideline.clause}
                        </span>
                        <span className="text-xs font-bold tabular-nums text-[var(--ap-text-muted)]">
                          @ {item.start}
                        </span>
                        <span className="text-xs font-medium text-[var(--ap-text-muted)]">
                          Severity {item.severity}/5
                        </span>
                      </div>

                      <div className="space-y-1">
                        <p className="text-base font-bold leading-snug text-[var(--ap-text)] sm:text-lg">
                          {item.description}
                        </p>
                        <p className="text-xs font-semibold text-[var(--ap-text-muted)]">
                          {item.guideline.standard} — {item.guideline.title}
                        </p>
                      </div>

                      <div className="flex items-start gap-2.5 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/65 p-3.5 text-sm leading-relaxed text-[var(--ap-text)]">
                        <Wrench
                          className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ap-primary)]"
                          aria-hidden="true"
                        />
                        <p>
                          <strong>Recommended remediation:</strong> {item.recommendedAction}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 border-t border-[var(--ap-border)] pt-4">
                    <RemediationTracker
                      auditId={report.audit.auditId}
                      findingId={item.findingId}
                      findingDescription={item.description}
                      {...(item.frameUrl ? { beforeFrameUrl: item.frameUrl } : {})}
                      {...(remediationByFindingId.get(item.findingId)
                        ? { remediation: remediationByFindingId.get(item.findingId)! }
                        : {})}
                      onUpdated={handleRemediationUpdated}
                    />
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {/* Print-only footer */}
      <footer className="print-only-block border-t border-black pt-3 text-xs">
        <p>
          <strong>Digital evidence link:</strong> {shareUrl}
        </p>
        <p className="mt-1">
          <strong>Sugamya Bharat grievance portal:</strong> {report.sugamyaBharatPayload.portalUrl}
        </p>
      </footer>
    </div>
  );
}
