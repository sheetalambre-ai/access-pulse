import { useEffect, useId, useState, type FormEvent, type ReactElement } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  Radio,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { Entrance, LivePulseSummary, PulseStatus } from '@accesspulse/shared';
import { submitEntrancePulse } from '../lib/api';
import { useAnnouncer } from '../lib/live-region';
import { playSuccessCue } from '../lib/sound-cues';

export interface AccessPulsePanelProps {
  placeId: string;
  entrance: Entrance;
  initialPulse?: LivePulseSummary;
  onPulseUpdated?: (livePulse: LivePulseSummary) => void;
  className?: string;
}

export interface PulseStatusMeta {
  status: PulseStatus;
  summaryLabel: string;
  buttonLabel: string;
  badgeLabel: string;
  Icon: LucideIcon;
  bg: string;
  border: string;
  text: string;
}

export const PULSE_STATUS_META: Record<PulseStatus, PulseStatusMeta> = {
  clear: {
    status: 'clear',
    summaryLabel: 'Clear right now',
    buttonLabel: 'Clear right now',
    badgeLabel: 'Clear',
    Icon: CheckCircle2,
    bg: 'var(--ap-usable-bg)',
    border: 'var(--ap-usable-border)',
    text: 'var(--ap-usable-text)',
  },
  blocked_temporarily: {
    status: 'blocked_temporarily',
    summaryLabel: 'Temporarily blocked',
    buttonLabel: 'Temporarily blocked',
    badgeLabel: 'Temporarily blocked',
    Icon: Ban,
    bg: 'var(--ap-help-bg)',
    border: 'var(--ap-help-border)',
    text: 'var(--ap-help-text)',
  },
  hazard_new: {
    status: 'hazard_new',
    summaryLabel: 'New hazard reported',
    buttonLabel: 'New hazard',
    badgeLabel: 'New hazard',
    Icon: AlertTriangle,
    bg: 'var(--ap-not-usable-bg)',
    border: 'var(--ap-not-usable-border)',
    text: 'var(--ap-not-usable-text)',
  },
  lift_out: {
    status: 'lift_out',
    summaryLabel: 'Lift out of order',
    buttonLabel: 'Lift out',
    badgeLabel: 'Lift out',
    Icon: Wrench,
    bg: 'var(--ap-not-usable-bg)',
    border: 'var(--ap-not-usable-border)',
    text: 'var(--ap-not-usable-text)',
  },
};

const PULSE_OPTIONS: ReadonlyArray<PulseStatus> = [
  'clear',
  'blocked_temporarily',
  'hazard_new',
  'lift_out',
];

function formatRelativeTime(iso?: string): string | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return null;
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr}h ago`;
}

export function AccessPulsePanel({
  placeId,
  entrance,
  initialPulse,
  onPulseUpdated,
  className = '',
}: AccessPulsePanelProps): ReactElement {
  const { announce } = useAnnouncer();
  const headingId = useId();
  const noteInputId = useId();
  const noteHintId = useId();

  const [pulse, setPulse] = useState<LivePulseSummary | null>(initialPulse ?? null);
  const [selectedStatus, setSelectedStatus] = useState<PulseStatus | null>(null);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPulse(initialPulse ?? null);
  }, [initialPulse]);

  useEffect(() => {
    setSelectedStatus(null);
    setNote('');
    setConfirmation(null);
    setError(null);
  }, [entrance.entranceId]);

  const hasActivePulse = Boolean(pulse && pulse.activeCount > 0 && pulse.consensusStatus);
  const activeMeta = hasActivePulse && pulse?.consensusStatus
    ? PULSE_STATUS_META[pulse.consensusStatus]
    : null;
  const ActiveIcon = activeMeta?.Icon ?? null;
  const relativeTime = hasActivePulse ? formatRelativeTime(pulse?.latestReportedAt) : null;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setConfirmation(null);

    if (!selectedStatus) {
      const msg = 'Please select the current entrance status before sharing.';
      setError(msg);
      announce(msg);
      return;
    }

    const trimmedNote = note.trim();
    setSubmitting(true);
    try {
      const res = await submitEntrancePulse(placeId, entrance.entranceId, {
        status: selectedStatus,
        ...(trimmedNote ? { note: trimmedNote } : {}),
      });
      setPulse(res.livePulse);
      onPulseUpdated?.(res.livePulse);
      setNote('');
      const meta = PULSE_STATUS_META[selectedStatus];
      const msg = `Live update shared for ${entrance.label}: ${meta.summaryLabel}.`;
      setConfirmation(msg);
      playSuccessCue();
      announce(msg);
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Could not share live update right now. Please try again.';
      setError(msg);
      announce(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      data-testid="access-pulse-panel"
      aria-labelledby={headingId}
      className={`ap-card overflow-hidden rounded-3xl ${className}`.trim()}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-[var(--ap-border)] bg-[var(--ap-surface)] px-4 py-4 sm:px-5">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span
            className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--ap-primary-soft)] text-[var(--ap-primary)]"
            aria-hidden="true"
          >
            <Radio className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id={headingId}
                className="text-base font-extrabold leading-tight tracking-tight text-[var(--ap-text)]"
              >
                Live Access Pulse
              </h2>
              {hasActivePulse && (
                <span
                  aria-hidden="true"
                  className="relative flex h-2.5 w-2.5 shrink-0 items-center justify-center"
                >
                  <span className="motion-safe:animate-ping absolute inline-flex h-full w-full rounded-full bg-[var(--ap-primary)] opacity-60" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--ap-primary)]" />
                </span>
              )}
            </div>
            <p className="mt-1 break-words text-xs font-medium text-[var(--ap-text-muted)]">
              Real-time check-in for {entrance.label}
            </p>
          </div>
        </div>
      </div>

      {/* Body */}
      <div className="space-y-4 bg-[var(--ap-surface)] px-4 py-4 sm:px-5">
        {/* Live Status Summary */}
        <div
          data-testid="access-pulse-summary"
          className="rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-bg-subtle)] p-3.5 sm:p-4"
        >
          {hasActivePulse && pulse && activeMeta && ActiveIcon ? (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  style={{
                    backgroundColor: activeMeta.bg,
                    borderColor: activeMeta.border,
                    color: activeMeta.text,
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold"
                >
                  <ActiveIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{activeMeta.summaryLabel}</span>
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--ap-text-muted)]">
                  <span>
                    {pulse.activeCount} active {pulse.activeCount === 1 ? 'report' : 'reports'}
                  </span>
                  {relativeTime && (
                    <>
                      <span aria-hidden="true">·</span>
                      <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{relativeTime}</span>
                    </>
                  )}
                </span>
              </div>

              {pulse.latestNote && (
                <blockquote className="break-words border-l-2 border-[var(--ap-border-strong)] pl-3 text-sm font-medium leading-snug text-[var(--ap-text)]">
                  “{pulse.latestNote}”
                </blockquote>
              )}
            </div>
          ) : (
            <p className="text-sm leading-relaxed text-[var(--ap-text-muted)]">
              No live check-ins in the last 6 hours. Showing verified video audit above.
            </p>
          )}
        </div>

        {/* Honest provenance notice */}
        <p className="ap-secondary-detail text-xs leading-relaxed text-[var(--ap-text-muted)]">
          Live reports expire after 6 hours and never overwrite verified video audits.
        </p>

        {/* Check-in form */}
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5" noValidate>
          <fieldset className="space-y-2">
            <legend className="text-xs font-bold uppercase tracking-wider text-[var(--ap-text-muted)]">
              Share what it looks like right now
            </legend>
            <div
              role="group"
              aria-label="Report current entrance status"
              className="grid grid-cols-1 gap-2 sm:grid-cols-2"
            >
              {PULSE_OPTIONS.map((statusKey) => {
                const meta = PULSE_STATUS_META[statusKey];
                const Icon = meta.Icon;
                const isSelected = selectedStatus === statusKey;
                return (
                  <button
                    key={statusKey}
                    type="button"
                    data-testid={`pulse-btn-${statusKey}`}
                    aria-pressed={isSelected}
                    onClick={() => {
                      setSelectedStatus(statusKey);
                      setError(null);
                    }}
                    style={
                      isSelected
                        ? {
                            backgroundColor: meta.bg,
                            borderColor: meta.border,
                            color: meta.text,
                          }
                        : undefined
                    }
                    className={`inline-flex min-h-[48px] w-full items-center justify-between gap-2 rounded-2xl border px-3.5 py-2 text-left text-sm font-bold transition-all ${
                      isSelected
                        ? 'border-2 shadow-[var(--ap-shadow-xs)]'
                        : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)] hover:bg-[var(--ap-primary-soft)]'
                    }`}
                  >
                    <span className="inline-flex min-w-0 items-center gap-2">
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="break-words">{meta.buttonLabel}</span>
                    </span>
                    {isSelected && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="space-y-1.5">
            <label
              htmlFor={noteInputId}
              className="block text-xs font-bold text-[var(--ap-text)]"
            >
              Short note (optional)
            </label>
            <input
              id={noteInputId}
              data-testid="pulse-note-input"
              type="text"
              maxLength={240}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              aria-describedby={noteHintId}
              placeholder="e.g., Scooters blocking lower ramp"
              className="min-h-[48px] w-full rounded-xl border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-3.5 py-2 text-sm text-[var(--ap-text)] placeholder:text-[var(--ap-text-muted)] transition-colors focus:border-[var(--ap-primary)]"
            />
            <p id={noteHintId} className="text-right text-[11px] font-medium text-[var(--ap-text-muted)]">
              {note.length}/240
            </p>
          </div>

          {error && (
            <div
              role="alert"
              style={{
                backgroundColor: 'var(--ap-not-usable-bg)',
                borderColor: 'var(--ap-not-usable-border)',
                color: 'var(--ap-not-usable-text)',
              }}
              className="flex items-start gap-2 rounded-2xl border px-3.5 py-3 text-sm font-semibold"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="break-words">{error}</span>
            </div>
          )}

          {confirmation && (
            <div
              role="status"
              style={{
                backgroundColor: 'var(--ap-usable-bg)',
                borderColor: 'var(--ap-usable-border)',
                color: 'var(--ap-usable-text)',
              }}
              className="flex items-start gap-2 rounded-2xl border px-3.5 py-3 text-sm font-semibold"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="break-words">{confirmation}</span>
            </div>
          )}

          <button
            type="submit"
            data-testid="pulse-submit-btn"
            disabled={submitting}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-[var(--ap-primary)] px-5 text-sm font-bold text-[var(--ap-primary-fg)] shadow-[var(--ap-shadow-xs)] transition-colors hover:bg-[var(--ap-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                <span>Sharing update…</span>
              </>
            ) : (
              <span>Share live update</span>
            )}
          </button>
        </form>
      </div>
    </section>
  );
}
