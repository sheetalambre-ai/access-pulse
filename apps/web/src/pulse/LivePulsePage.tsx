import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Loader2,
  Plus,
  Radio,
  RefreshCw,
} from 'lucide-react';
import type { AccessPulseCheckIn, Place, PulseStatus } from '@accesspulse/shared';
import { getPlacePulses, searchPlaces, submitPlacePulse } from '../lib/api';
import { useAnnouncer } from '../lib/live-region';
import { playSuccessCue } from '../lib/sound-cues';
import { PageHeader } from '../components/PageHeader';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { StatusCard } from '../components/StatusCard';
import { PULSE_STATUS_META } from '../components/AccessPulsePanel';

interface EnrichedPulse extends AccessPulseCheckIn {
  placeName: string;
  placeAddress: string;
}

const STATUS_ORDER: PulseStatus[] = ['clear', 'blocked_temporarily', 'hazard_new', 'lift_out'];

function formatTimeAgo(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'Recently';
  const diffMin = Math.max(0, Math.floor((Date.now() - ms) / 60_000));
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  return `${Math.floor(diffMin / 60)}h ago`;
}

function formatExpiry(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '6h expiry';
  const remainMin = Math.max(0, Math.floor((ms - Date.now()) / 60_000));
  if (remainMin === 0) return 'Expired';
  if (remainMin < 60) return `Expires in ${remainMin}m`;
  const h = Math.floor(remainMin / 60);
  const m = remainMin % 60;
  return `Expires in ${h}h${m > 0 ? ` ${m}m` : ''}`;
}

export function LivePulsePage() {
  const [searchParams] = useSearchParams();
  const { announce } = useAnnouncer();
  const formRef = useRef<HTMLFormElement | null>(null);

  const [places, setPlaces] = useState<Place[]>([]);
  const [pulses, setPulses] = useState<EnrichedPulse[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [filter, setFilter] = useState<PulseStatus | 'all'>('all');

  // Quick report form state
  const preselectedPlaceId = searchParams.get('placeId') ?? '';
  const [selectedPlaceId, setSelectedPlaceId] = useState(preselectedPlaceId);
  const [selectedStatus, setSelectedStatus] = useState<PulseStatus | null>(null);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formMsg, setFormMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const loadFeed = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const placeRes = await searchPlaces('');
      setPlaces(placeRes.places);
      setSelectedPlaceId((prev) =>
        prev && placeRes.places.some((p) => p.placeId === prev)
          ? prev
          : placeRes.places[0]?.placeId ?? '',
      );

      const pulseBatches = await Promise.all(
        placeRes.places.map(async (place) => {
          try {
            const res = await getPlacePulses(place.placeId);
            return res.pulses.map((p) => ({
              ...p,
              placeName: place.name,
              placeAddress: place.formattedAddress,
            }));
          } catch {
            return [] as EnrichedPulse[];
          }
        }),
      );

      const flat = pulseBatches
        .flat()
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      setPulses(flat);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Live Pulse reports.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadFeed(false);
  }, [loadFeed]);

  const filteredPulses = useMemo(() => {
    if (filter === 'all') return pulses;
    return pulses.filter((p) => p.status === filter);
  }, [filter, pulses]);

  const countsByStatus = useMemo(() => {
    const map: Record<PulseStatus, number> = {
      clear: 0,
      blocked_temporarily: 0,
      hazard_new: 0,
      lift_out: 0,
    };
    for (const p of pulses) map[p.status] += 1;
    return map;
  }, [pulses]);

  const handleReportSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormMsg(null);
    if (!selectedPlaceId) {
      setFormMsg({ tone: 'error', text: 'Choose a destination first.' });
      return;
    }
    if (!selectedStatus) {
      setFormMsg({ tone: 'error', text: 'Choose the current entrance condition.' });
      return;
    }
    const target = places.find((p) => p.placeId === selectedPlaceId);
    if (!target) {
      setFormMsg({ tone: 'error', text: 'Selected destination is no longer available.' });
      return;
    }

    setSubmitting(true);
    try {
      await submitPlacePulse(target.placeId, {
        status: selectedStatus,
        ...(note.trim() ? { note: note.trim() } : {}),
        place: {
          name: target.name,
          formattedAddress: target.formattedAddress,
          location: target.location,
          ...(target.category ? { category: target.category } : {}),
          ...(target.googleAccessibilityOptions
            ? { googleAccessibilityOptions: target.googleAccessibilityOptions }
            : {}),
        },
      });
      const msg = `Live Pulse shared for ${target.name}: ${PULSE_STATUS_META[selectedStatus].summaryLabel}.`;
      setFormMsg({ tone: 'success', text: msg });
      setNote('');
      setSelectedStatus(null);
      playSuccessCue();
      announce(msg);
      await loadFeed(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not post update right now.';
      setFormMsg({ tone: 'error', text: msg });
      announce(msg, 'assertive');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 pb-8">
      <PageHeader
        eyebrow="Live Community Status"
        eyebrowIcon={<Radio className="h-3.5 w-3.5" />}
        title="Live Pulse"
        subtitle="Real-time entrance reports from travellers that automatically expire after 6 hours. Helps flag parked vehicles, out-of-service lifts, and temporary hazards without altering verified audits."
        primaryAction={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void loadFeed(true)}
              disabled={refreshing}
              className="ap-btn-interactive inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-sm font-semibold text-[var(--ap-text)] hover:border-[var(--ap-primary)] disabled:opacity-60"
            >
              <RefreshCw
                className={`h-4 w-4 shrink-0 ${refreshing ? 'motion-safe:animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => {
                formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              }}
              className="ap-btn-interactive inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[var(--ap-primary)] px-5 text-sm font-bold text-[var(--ap-primary-fg)] hover:bg-[var(--ap-primary-hover)]"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Report condition</span>
            </button>
          </div>
        }
      />

      {/* Status Filter Pills */}
      <div
        className="flex flex-wrap gap-2"
        role="group"
        aria-label="Filter live reports by status"
      >
        <button
          type="button"
          aria-pressed={filter === 'all'}
          onClick={() => setFilter('all')}
          className={`ap-btn-interactive inline-flex min-h-[48px] items-center gap-2 rounded-full border px-4 text-xs font-bold ${
            filter === 'all'
              ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
              : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)]'
          }`}
        >
          <span>All active ({pulses.length})</span>
        </button>

        {STATUS_ORDER.map((status) => {
          const meta = PULSE_STATUS_META[status];
          const Icon = meta.Icon;
          const active = filter === status;
          return (
            <button
              key={status}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter(status)}
              className={`ap-btn-interactive inline-flex min-h-[48px] items-center gap-1.5 rounded-full border px-4 text-xs font-bold ${
                active
                  ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                  : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {meta.badgeLabel} ({countsByStatus[status]})
              </span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Live Feed */}
        <section aria-labelledby="pulse-feed-heading" className="space-y-4 lg:col-span-7">
          <h2 id="pulse-feed-heading" className="text-lg font-extrabold text-[var(--ap-text)]">
            Active reports ({filteredPulses.length})
          </h2>

          {loading && <LoadingSkeleton variant="pulse" label="Loading live Pulse reports…" />}

          {error && (
            <StatusCard
              tone="error"
              title="Could not load Live Pulse"
              description={error}
              onRetry={() => void loadFeed(false)}
            />
          )}

          {!loading && !error && filteredPulses.length === 0 && (
            <StatusCard
              icon={<Radio className="h-8 w-8" />}
              title="No active reports right now"
              description="Reports expire automatically after 6 hours. Share what you see at an entrance using the report panel — silence never guarantees a route is clear."
            />
          )}

          {!loading && !error && filteredPulses.length > 0 && (
            <ul className="space-y-3">
              {filteredPulses.map((item, idx) => {
                const meta = PULSE_STATUS_META[item.status];
                const Icon = meta.Icon;
                return (
                  <li
                    key={item.pulseId}
                    className="ap-card ap-card-interactive ap-stagger-item space-y-3 p-4 sm:p-5"
                    style={{ ['--stagger-index' as string]: idx }}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <span
                          style={{
                            backgroundColor: meta.bg,
                            borderColor: meta.border,
                            color: meta.text,
                          }}
                          className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-extrabold"
                        >
                          <span className="ap-pulse-dot" aria-hidden="true" />
                          <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>{meta.summaryLabel}</span>
                        </span>
                        <h3 className="text-base font-extrabold text-[var(--ap-text)]">
                          {item.placeName}
                        </h3>
                        <p className="text-xs text-[var(--ap-text-secondary)]">
                          {item.placeAddress}
                        </p>
                      </div>

                      <div className="flex flex-col items-end gap-1 text-[11px] font-semibold text-[var(--ap-text-muted)]">
                        <span>{formatTimeAgo(item.createdAt)}</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          {formatExpiry(item.expiresAt)}
                        </span>
                      </div>
                    </div>

                    {item.note && (
                      <p className="rounded-xl bg-[var(--ap-bg-subtle)] px-3.5 py-2.5 text-sm text-[var(--ap-text)]">
                        {item.note}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[var(--ap-text-muted)]">
                        Reported by {item.reporterRole.replace('_', ' ')}
                      </span>
                      <Link
                        to={`/places/${encodeURIComponent(item.placeId)}`}
                        className="ap-btn-interactive inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-xs font-bold text-[var(--ap-primary)] hover:border-[var(--ap-primary)]"
                      >
                        <span>View entrance</span>
                        <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Quick Report Form */}
        <section className="lg:sticky lg:top-24 lg:col-span-5">
          <form
            ref={formRef}
            onSubmit={handleReportSubmit}
            className="ap-card space-y-4 p-5 sm:p-6"
          >
            <div className="space-y-1">
              <h2 className="text-lg font-extrabold text-[var(--ap-text)]">
                Report a live condition
              </h2>
              <p className="text-xs leading-relaxed text-[var(--ap-text-secondary)]">
                Your update stays active for 6 hours to warn nearby travellers. No sign-in required.
              </p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="pulse-place-select"
                className="text-xs font-bold text-[var(--ap-text)]"
              >
                Destination
              </label>
              <select
                id="pulse-place-select"
                value={selectedPlaceId}
                onChange={(e) => setSelectedPlaceId(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-3.5 text-sm font-medium text-[var(--ap-text)]"
              >
                {places.map((p) => (
                  <option key={p.placeId} value={p.placeId}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <fieldset className="space-y-2">
              <legend className="text-xs font-bold text-[var(--ap-text)]">
                Current entrance status
              </legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
                {STATUS_ORDER.map((status) => {
                  const meta = PULSE_STATUS_META[status];
                  const Icon = meta.Icon;
                  const active = selectedStatus === status;
                  return (
                    <button
                      key={status}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedStatus(status)}
                      style={
                        active
                          ? {
                              backgroundColor: meta.bg,
                              borderColor: meta.border,
                              color: meta.text,
                            }
                          : undefined
                      }
                      className={`ap-btn-interactive flex min-h-[48px] items-center gap-2.5 rounded-xl border px-3.5 text-left text-xs font-bold ${
                        active
                          ? 'ring-2 ring-[var(--ap-primary)]/20'
                          : 'border-[var(--ap-border)] bg-[var(--ap-bg-subtle)] text-[var(--ap-text)] hover:border-[var(--ap-primary)]'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{meta.buttonLabel}</span>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <div className="space-y-1.5">
              <label htmlFor="pulse-note-input" className="text-xs font-bold text-[var(--ap-text)]">
                Short note (optional)
              </label>
              <textarea
                id="pulse-note-input"
                rows={3}
                maxLength={240}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g., Auto parked blocking the OPD ramp, or lift working again."
                className="w-full rounded-xl border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-3.5 py-2.5 text-sm text-[var(--ap-text)] placeholder:text-[var(--ap-text-muted)]"
              />
            </div>

            {formMsg && (
              <div
                role={formMsg.tone === 'error' ? 'alert' : 'status'}
                className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                  formMsg.tone === 'error'
                    ? 'border-[var(--ap-not-usable-border)] bg-[var(--ap-not-usable-bg)] text-[var(--ap-not-usable-text)]'
                    : 'border-[var(--ap-usable-border)] bg-[var(--ap-usable-bg)] text-[var(--ap-usable-text)]'
                }`}
              >
                {formMsg.tone === 'success' && (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>{formMsg.text}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || places.length === 0}
              className="ap-btn-interactive inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-[var(--ap-primary)] px-6 text-sm font-bold text-[var(--ap-primary-fg)] hover:bg-[var(--ap-primary-hover)] disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
              ) : (
                <Radio className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{submitting ? 'Sharing update…' : 'Share Live Pulse'}</span>
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
