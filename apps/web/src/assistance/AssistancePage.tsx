import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  HandHelping,
  Plus,
  Video,
} from 'lucide-react';
import {
  ASSISTANCE_REQUEST_STATUSES,
  type AssistanceRequest,
  type AssistanceRequestStatus,
  type Place,
} from '@accesspulse/shared';
import {
  listAssistanceRequests,
  searchPlaces,
  updateAssistanceRequest,
} from '../lib/api';
import { useAuth } from '../lib/auth-context';
import { useProfile } from '../lib/profile-context';
import { useI18n } from '../lib/i18n';
import { useAnnouncer } from '../lib/live-region';
import { playSuccessCue } from '../lib/sound-cues';
import { PageHeader } from '../components/PageHeader';
import { BadgePill } from '../components/BadgePill';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { StatusCard } from '../components/StatusCard';
import { AssistanceRequestModal } from '../components/AssistanceRequestModal';

const STATUS_LABELS: Record<AssistanceRequestStatus, string> = {
  requested: 'Requested',
  assigned: 'Assigned',
  evidence_submitted: 'Evidence submitted',
  reviewed: 'Reviewed',
  resolved: 'Resolved',
};

const NEXT_STATUS_ACTION: Record<
  AssistanceRequestStatus,
  { status: AssistanceRequestStatus; label: string } | null
> = {
  requested: { status: 'assigned', label: 'Assign to me' },
  assigned: { status: 'evidence_submitted', label: 'Mark evidence submitted' },
  evidence_submitted: { status: 'reviewed', label: 'Mark reviewed' },
  reviewed: { status: 'resolved', label: 'Mark resolved' },
  resolved: null,
};

function formatDate(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '—';
  return new Date(ms).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function AssistancePage() {
  const { user, openAuthModal } = useAuth();
  const { profile } = useProfile();
  const { language } = useI18n();
  const { announce } = useAnnouncer();

  const [requests, setRequests] = useState<AssistanceRequest[]>([]);
  const [places, setPlaces] = useState<Place[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [scope, setScope] = useState<'community' | 'mine'>('community');
  const [statusFilter, setStatusFilter] = useState<AssistanceRequestStatus | 'all'>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [modalPlace, setModalPlace] = useState<Place | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [reqRes, placeRes] = await Promise.all([
        listAssistanceRequests(scope === 'mine' && user ? { mine: true } : { community: true }),
        searchPlaces(''),
      ]);
      setRequests(reqRes.requests);
      setPlaces(placeRes.places);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load verification requests.');
    } finally {
      setLoading(false);
    }
  }, [scope, user]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const counts = useMemo(() => {
    const out: Record<AssistanceRequestStatus, number> = {
      requested: 0,
      assigned: 0,
      evidence_submitted: 0,
      reviewed: 0,
      resolved: 0,
    };
    for (const r of requests) out[r.status] += 1;
    return out;
  }, [requests]);

  const filteredRequests = useMemo(() => {
    if (statusFilter === 'all') return requests;
    return requests.filter((r) => r.status === statusFilter);
  }, [requests, statusFilter]);

  const handleAdvance = async (req: AssistanceRequest) => {
    const next = NEXT_STATUS_ACTION[req.status];
    if (!next) return;
    if (!user) {
      openAuthModal();
      return;
    }
    setBusyId(req.requestId);
    try {
      await updateAssistanceRequest(req.requestId, {
        status: next.status,
        assignToSelf: next.status === 'assigned',
        note: `Updated to ${STATUS_LABELS[next.status]} from Assistance tracker.`,
      });
      playSuccessCue();
      announce(`Request for ${req.placeName} moved to ${STATUS_LABELS[next.status]}.`);
      await loadData();
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Could not update request.', 'assertive');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6 pb-8">
      <PageHeader
        eyebrow="Community Verification"
        eyebrowIcon={<HandHelping className="h-3.5 w-3.5" />}
        title="Assistance & Requests"
        subtitle="Track community verification requests and facility enquiry drafts when a destination lacks entrance-level proof."
        primaryAction={
          <button
            type="button"
            onClick={() => setPickerOpen((v) => !v)}
            className="ap-btn-interactive inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[var(--ap-primary)] px-5 text-sm font-bold text-[var(--ap-primary-fg)] hover:bg-[var(--ap-primary-hover)]"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>New request</span>
          </button>
        }
      />

      {/* Expandable Place Picker for New Request */}
      <div className="ap-expand-grid" data-open={pickerOpen ? 'true' : 'false'}>
        <div>
          <section
            aria-label="Choose a destination for verification"
            className="ap-card mb-2 space-y-3 border-[var(--ap-primary-border)] p-4 sm:p-5"
          >
            <h2 className="text-sm font-extrabold text-[var(--ap-text)]">
              Pick a place to request entrance verification
            </h2>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {places.slice(0, 9).map((place) => (
                <button
                  key={place.placeId}
                  type="button"
                  onClick={() => {
                    setModalPlace(place);
                    setPickerOpen(false);
                  }}
                  className="ap-btn-interactive flex min-h-[48px] flex-col items-start justify-center rounded-xl border border-[var(--ap-border)] bg-[var(--ap-bg-subtle)] px-3.5 py-2 text-left hover:border-[var(--ap-primary)] hover:bg-[var(--ap-primary-soft)]"
                >
                  <span className="line-clamp-1 text-xs font-bold text-[var(--ap-text)]">
                    {place.name}
                  </span>
                  <span className="line-clamp-1 text-[11px] text-[var(--ap-text-muted)]">
                    {place.formattedAddress}
                  </span>
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>

      {/* Lifecycle Overview Strip */}
      <section aria-label="Verification lifecycle summary" className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        {ASSISTANCE_REQUEST_STATUSES.map((st, idx) => (
          <div
            key={st}
            className="ap-card ap-stagger-item space-y-1 p-3.5 text-center"
            style={{ ['--stagger-index' as string]: idx }}
          >
            <p className="text-2xl font-extrabold tabular-nums text-[var(--ap-text)]">
              {counts[st]}
            </p>
            <p className="text-[11px] font-bold text-[var(--ap-text-secondary)]">
              {STATUS_LABELS[st]}
            </p>
          </div>
        ))}
      </section>

      {/* Scope & Status Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by status">
          <button
            type="button"
            aria-pressed={statusFilter === 'all'}
            onClick={() => setStatusFilter('all')}
            className={`ap-btn-interactive inline-flex min-h-[48px] items-center rounded-full border px-4 text-xs font-bold ${
              statusFilter === 'all'
                ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)]'
            }`}
          >
            All ({requests.length})
          </button>
          {ASSISTANCE_REQUEST_STATUSES.map((st) => (
            <button
              key={st}
              type="button"
              aria-pressed={statusFilter === st}
              onClick={() => setStatusFilter(st)}
              className={`ap-btn-interactive inline-flex min-h-[48px] items-center rounded-full border px-3.5 text-xs font-bold ${
                statusFilter === st
                  ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                  : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)]'
              }`}
            >
              {STATUS_LABELS[st]} ({counts[st]})
            </button>
          ))}
        </div>

        {user && (
          <div className="flex gap-2" role="group" aria-label="Request scope">
            <button
              type="button"
              aria-pressed={scope === 'community'}
              onClick={() => setScope('community')}
              className={`ap-btn-interactive inline-flex min-h-[48px] items-center rounded-full border px-4 text-xs font-bold ${
                scope === 'community'
                  ? 'border-[var(--ap-primary)] bg-[var(--ap-primary-soft)] text-[var(--ap-primary)]'
                  : 'border-[var(--ap-border)] bg-[var(--ap-surface)] text-[var(--ap-text-secondary)]'
              }`}
            >
              Community
            </button>
            <button
              type="button"
              aria-pressed={scope === 'mine'}
              onClick={() => setScope('mine')}
              className={`ap-btn-interactive inline-flex min-h-[48px] items-center rounded-full border px-4 text-xs font-bold ${
                scope === 'mine'
                  ? 'border-[var(--ap-primary)] bg-[var(--ap-primary-soft)] text-[var(--ap-primary)]'
                  : 'border-[var(--ap-border)] bg-[var(--ap-surface)] text-[var(--ap-text-secondary)]'
              }`}
            >
              My requests
            </button>
          </div>
        )}
      </div>

      {loading && <LoadingSkeleton variant="assistance" label="Loading assistance requests…" />}

      {error && (
        <StatusCard
          tone="error"
          title="Could not load requests"
          description={error}
          onRetry={() => void loadData()}
        />
      )}

      {!loading && !error && filteredRequests.length === 0 && (
        <StatusCard
          icon={<HandHelping className="h-8 w-8" />}
          title="No requests in this view"
          description="Request entrance verification for any unaudited hospital, bank, station, or public building using New request above."
        />
      )}

      {!loading && !error && filteredRequests.length > 0 && (
        <ul className="space-y-3" data-testid="assistance-page-list">
          {filteredRequests.map((req, idx) => {
            const nextAction = NEXT_STATUS_ACTION[req.status];
            const isExpanded = expandedId === req.requestId;
            return (
              <li
                key={req.requestId}
                className="ap-card ap-card-interactive ap-stagger-item space-y-3 p-4 sm:p-5"
                style={{ ['--stagger-index' as string]: idx }}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-extrabold text-[var(--ap-text)]">
                        {req.placeName}
                      </h3>
                      <BadgePill
                        tone={req.status === 'resolved' ? 'verified' : 'primary'}
                      >
                        {STATUS_LABELS[req.status]}
                      </BadgePill>
                    </div>
                    <p className="text-xs text-[var(--ap-text-secondary)]">{req.placeAddress}</p>
                    <p className="text-xs text-[var(--ap-text-muted)]">
                      Missing: {req.missingAttributes.join(', ')} · Updated{' '}
                      {formatDate(req.updatedAt)}
                      {req.assignedToName ? ` · Assigned to ${req.assignedToName}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => setExpandedId(isExpanded ? null : req.requestId)}
                      className="ap-btn-interactive inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-border)] bg-[var(--ap-bg-subtle)] px-3.5 text-xs font-semibold text-[var(--ap-text)]"
                    >
                      <span>Enquiry draft</span>
                      {isExpanded ? (
                        <ChevronUp className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>

                    {nextAction && (
                      <button
                        type="button"
                        disabled={busyId === req.requestId}
                        onClick={() => void handleAdvance(req)}
                        className="ap-btn-interactive inline-flex min-h-[48px] items-center justify-center rounded-full border border-[var(--ap-primary-border)] bg-[var(--ap-primary-soft)] px-4 text-xs font-bold text-[var(--ap-primary)] hover:bg-[var(--ap-primary)] hover:text-[var(--ap-primary-fg)] disabled:opacity-60"
                      >
                        {nextAction.label}
                      </button>
                    )}
                  </div>
                </div>

                {/* Expandable Enquiry Draft */}
                <div className="ap-expand-grid" data-open={isExpanded ? 'true' : 'false'}>
                  <div>
                    <div className="mt-1 space-y-3 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-bg-subtle)] p-4">
                      <p className="whitespace-pre-wrap text-xs leading-relaxed text-[var(--ap-text)]">
                        {req.facilityEnquiryDraft}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Link
                          to={`/places/${encodeURIComponent(req.placeId)}`}
                          className="ap-btn-interactive inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-xs font-bold text-[var(--ap-text)]"
                        >
                          <span>View place</span>
                          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                        <Link
                          to={`/capture?placeId=${encodeURIComponent(req.placeId)}&placeName=${encodeURIComponent(req.placeName)}&address=${encodeURIComponent(req.placeAddress)}`}
                          className="ap-btn-interactive inline-flex min-h-[48px] items-center gap-1.5 rounded-full bg-[var(--ap-primary)] px-4 text-xs font-bold text-[var(--ap-primary-fg)]"
                        >
                          <Video className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Film walkthrough</span>
                        </Link>
                      </div>
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {modalPlace && (
        <AssistanceRequestModal
          open={Boolean(modalPlace)}
          onClose={() => setModalPlace(null)}
          place={{
            placeId: modalPlace.placeId,
            name: modalPlace.name,
            formattedAddress: modalPlace.formattedAddress,
            location: modalPlace.location,
          }}
          profilePreset={profile.preset}
          language={language}
          initialMissingAttributes={['step_free_entrance', 'ramp_access']}
          onCreated={() => void loadData()}
        />
      )}
    </div>
  );
}
