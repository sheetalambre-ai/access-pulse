import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, AlertCircle } from 'lucide-react';
import type { EntranceDetailResponse } from '@accesspulse/shared';
import { getEntranceDetail } from '../lib/api';
import { useProfile } from '../lib/profile-context';
import { VerdictBanner } from '../components/VerdictBanner';
import { FindingRow } from '../components/FindingRow';
import { StatusCard } from '../components/StatusCard';

/**
 * Screen 4 — Evidence View (Foundation Shell · Owner: Agent D)
 * Loads real seeded findings with thumbnails & accessible labels; video player + timeline seek added by Agent D.
 */
export function EvidencePage() {
  const { entranceId = '' } = useParams();
  const { profile } = useProfile();
  const [data, setData] = useState<EntranceDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!entranceId) return;
    let active = true;
    setLoading(true);
    getEntranceDetail(entranceId, profile)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load evidence');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [entranceId, profile]);

  if (loading && !data) {
    return (
      <p role="status" className="py-8 text-base text-[var(--ap-text-muted)]">
        Loading evidence…
      </p>
    );
  }
  if (error || !data) {
    return <StatusCard title="Evidence unavailable" description={error ?? 'Not found.'} />;
  }

  return (
    <div className="space-y-5">
      <Link
        to={`/places/${data.place.placeId}`}
        className="inline-flex min-h-[48px] items-center gap-1.5 text-sm font-bold text-[var(--ap-primary)]"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        <span>Back to {data.place.name}</span>
      </Link>

      <div>
        <h1 className="text-2xl font-extrabold">{data.entrance.label}</h1>
        <p className="mt-1 text-sm text-[var(--ap-text-muted)]">
          Video player and tappable barrier timeline will be wired here by Agent D.
        </p>
      </div>

      <VerdictBanner verdict={data.verdict} compact />

      <section aria-labelledby="findings-heading" className="space-y-3">
        <h2 id="findings-heading" className="text-xl font-extrabold">
          Findings ({data.findings.length})
        </h2>
        {data.findings.length === 0 ? (
          <StatusCard title="No barriers recorded" description="No barriers were flagged along this entrance route." />
        ) : (
          <div className="space-y-2.5">
            {data.findings.map((finding) => (
              <FindingRow key={finding.findingId} finding={finding} />
            ))}
          </div>
        )}
      </section>

      {data.unclear.length > 0 && (
        <section
          aria-labelledby="unclear-heading"
          className="rounded-2xl border-2 border-[var(--ap-border)] bg-[var(--ap-surface-muted)] p-4 space-y-2"
        >
          <h2 id="unclear-heading" className="flex items-center gap-2 text-base font-bold">
            <AlertCircle className="h-5 w-5" aria-hidden="true" />
            <span>What the video did not show</span>
          </h2>
          <ul className="list-disc space-y-1 pl-5 text-sm text-[var(--ap-text-muted)]">
            {data.unclear.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
