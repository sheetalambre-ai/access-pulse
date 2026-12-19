import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Printer } from 'lucide-react';
import type { InstitutionReport } from '@accesspulse/shared';
import { getAuditReport } from '../lib/api';
import { BigButton } from '../components/BigButton';
import { StatusCard } from '../components/StatusCard';

/**
 * Screen 7 — Institution Report & Sugamya Bharat Handoff (Foundation Shell · Owner: Agent D)
 */
export function ReportPage() {
  const { auditId = '' } = useParams();
  const [report, setReport] = useState<InstitutionReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!auditId) return;
    let active = true;
    setLoading(true);
    getAuditReport(auditId)
      .then((res) => {
        if (active) setReport(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load report');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [auditId]);

  if (loading && !report) {
    return (
      <p role="status" className="py-8 text-base text-[var(--ap-text-muted)]">
        Loading institution report…
      </p>
    );
  }
  if (error || !report) {
    return <StatusCard title="Report unavailable" description={error ?? 'Not found.'} />;
  }

  return (
    <div className="space-y-5">
      <Link
        to={`/places/${report.place.placeId}`}
        className="no-print inline-flex min-h-[48px] items-center gap-1.5 text-sm font-bold text-[var(--ap-primary)]"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        <span>Back to {report.place.name}</span>
      </Link>

      <header className="space-y-1">
        <p className="text-xs font-bold uppercase tracking-wide text-[var(--ap-text-muted)]">
          Institution Accessibility Fix-List
        </p>
        <h1 className="text-2xl font-extrabold">{report.place.name}</h1>
        <p className="text-base font-semibold">{report.entrance.label}</p>
        <p className="text-sm text-[var(--ap-text-muted)]">{report.summary}</p>
      </header>

      <div className="no-print grid grid-cols-2 gap-2.5">
        <BigButton variant="secondary" icon={<Printer className="h-5 w-5" />} onClick={() => window.print()}>
          Print / PDF
        </BigButton>
        <a
          href={report.sugamyaBharatPayload.portalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[56px] items-center justify-center gap-2 rounded-2xl border-2 border-transparent bg-[var(--ap-primary)] px-4 text-sm font-bold text-[var(--ap-primary-fg)]"
        >
          <span>Sugamya Bharat</span>
          <ExternalLink className="h-4 w-4" aria-hidden="true" />
        </a>
      </div>

      <section aria-labelledby="fixlist-heading" className="space-y-3">
        <h2 id="fixlist-heading" className="text-xl font-extrabold">
          Priority Fix-List ({report.fixList.length})
        </h2>
        {report.fixList.map((item) => (
          <article
            key={item.findingId}
            className="space-y-2 rounded-2xl border-2 border-[var(--ap-border)] bg-[var(--ap-surface)] p-4"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-[var(--ap-primary)] px-2 py-0.5 text-xs font-bold text-[var(--ap-primary-fg)]">
                {item.priority}
              </span>
              <span className="rounded bg-[var(--ap-surface-muted)] px-2 py-0.5 text-xs font-bold">
                {item.guideline.clause}
              </span>
              <span className="text-xs font-medium text-[var(--ap-text-muted)] tabular-nums">
                {item.start}
              </span>
            </div>
            <p className="text-base font-bold">{item.description}</p>
            <p className="text-sm text-[var(--ap-text-muted)]">
              <strong>Recommended fix:</strong> {item.recommendedAction}
            </p>
          </article>
        ))}
      </section>
    </div>
  );
}
