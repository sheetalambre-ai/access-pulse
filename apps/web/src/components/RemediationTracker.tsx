import { useEffect, useId, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  CircleDot,
  Clock,
  Loader2,
  LogIn,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import type { RemediationCase, RemediationStatus } from '@accesspulse/shared';
import {
  createRemediation,
  updateRemediation,
  uploadRemediationAfterFrame,
} from '../lib/api';
import { useAuth } from '../lib/auth-context';
import { useAnnouncer } from '../lib/live-region';

export interface RemediationTrackerProps {
  auditId: string;
  findingId: string;
  findingDescription: string;
  beforeFrameUrl?: string;
  remediation?: RemediationCase;
  onUpdated: (remediation: RemediationCase) => void;
}

export const REMEDIATION_STATUS_META: Record<
  RemediationStatus,
  {
    label: string;
    bg: string;
    border: string;
    text: string;
    Icon: typeof CircleDot;
  }
> = {
  open: {
    label: 'Open',
    bg: 'var(--ap-not-usable-bg)',
    border: 'var(--ap-not-usable-border)',
    text: 'var(--ap-not-usable-text)',
    Icon: CircleDot,
  },
  in_progress: {
    label: 'In progress',
    bg: 'var(--ap-help-bg)',
    border: 'var(--ap-help-border)',
    text: 'var(--ap-help-text)',
    Icon: Clock,
  },
  verification_submitted: {
    label: 'Verification submitted',
    bg: 'var(--ap-primary-soft)',
    border: 'var(--ap-primary-border)',
    text: 'var(--ap-primary)',
    Icon: Camera,
  },
  verified_fixed: {
    label: 'Verified fixed',
    bg: 'var(--ap-usable-bg)',
    border: 'var(--ap-usable-border)',
    text: 'var(--ap-usable-text)',
    Icon: CheckCircle2,
  },
};

type BusyAction = 'start' | 'progress' | 'photo' | 'verify' | null;

export function RemediationTracker({
  auditId,
  findingId,
  findingDescription,
  beforeFrameUrl,
  remediation,
  onUpdated,
}: RemediationTrackerProps) {
  const { user, openAuthModal } = useAuth();
  const { announce } = useAnnouncer();
  const noteInputId = useId();
  const photoInputId = useId();

  const [note, setNote] = useState(remediation?.institutionNote ?? '');
  const [busyAction, setBusyAction] = useState<BusyAction>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    setNote(remediation?.institutionNote ?? '');
  }, [remediation?.remediationId, remediation?.institutionNote]);

  const statusMeta = remediation ? REMEDIATION_STATUS_META[remediation.status] : null;
  const StatusIcon = statusMeta?.Icon;

  const showBeforeAfter = Boolean(
    remediation && (remediation.afterFrameUrl || remediation.status === 'verified_fixed'),
  );
  const resolvedBeforeUrl = remediation?.beforeFrameUrl ?? beforeFrameUrl;
  const canVerify = Boolean(
    remediation &&
      (remediation.afterFrameUrl || remediation.afterAuditId) &&
      remediation.status !== 'verified_fixed',
  );

  const handleStart = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyAction('start');
    try {
      const res = await createRemediation({ findingId, beforeAuditId: auditId });
      onUpdated(res.remediation);
      const msg = 'Remediation tracking started.';
      setStatusMsg(msg);
      announce(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start remediation tracking.';
      setErrorMsg(msg);
      announce(msg, 'assertive');
    } finally {
      setBusyAction(null);
    }
  };

  const handleMarkInProgress = async () => {
    if (!remediation) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyAction('progress');
    const trimmed = note.trim();
    try {
      const res = await updateRemediation(remediation.remediationId, {
        status: 'in_progress',
        ...(trimmed ? { institutionNote: trimmed } : {}),
      });
      onUpdated(res.remediation);
      const msg = 'Remediation marked in progress.';
      setStatusMsg(msg);
      announce(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update remediation status.';
      setErrorMsg(msg);
      announce(msg, 'assertive');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePhotoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    if (!remediation) return;
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setStatusMsg(null);
    setBusyAction('photo');
    try {
      const res = await uploadRemediationAfterFrame(remediation.remediationId, file);
      onUpdated(res.remediation);
      const msg =
        res.privacyBlurredRegions > 0
          ? `After-fix photo uploaded. ${res.privacyBlurredRegions} privacy ${res.privacyBlurredRegions === 1 ? 'region' : 'regions'} blurred.`
          : 'After-fix photo uploaded and privacy checked.';
      setStatusMsg(msg);
      announce(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to upload after-fix photo.';
      setErrorMsg(msg);
      announce(msg, 'assertive');
    } finally {
      setBusyAction(null);
    }
  };

  const handleVerifyFixed = async () => {
    if (!remediation || !canVerify) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyAction('verify');
    const trimmed = note.trim();
    try {
      const res = await updateRemediation(remediation.remediationId, {
        status: 'verified_fixed',
        ...(trimmed ? { institutionNote: trimmed } : {}),
      });
      onUpdated(res.remediation);
      const msg = 'Issue marked as verified fixed.';
      setStatusMsg(msg);
      announce(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to verify remediation.';
      setErrorMsg(msg);
      announce(msg, 'assertive');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      data-testid={`remediation-card-${findingId}`}
      className="space-y-3 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/60 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-bold uppercase tracking-wider text-[var(--ap-text-muted)]">
          Remediation tracking
        </p>

        {remediation && statusMeta && StatusIcon && (
          <span
            data-testid={`remediation-status-${remediation.remediationId}`}
            style={{
              backgroundColor: statusMeta.bg,
              borderColor: statusMeta.border,
              color: statusMeta.text,
            }}
            className="report-badge inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-extrabold"
          >
            <StatusIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{statusMeta.label}</span>
          </span>
        )}
      </div>

      {remediation?.institutionNote && !user && (
        <p className="rounded-xl border border-[var(--ap-border)] bg-[var(--ap-surface)] px-3 py-2 text-xs leading-relaxed text-[var(--ap-text)]">
          <strong>Institution note:</strong> {remediation.institutionNote}
        </p>
      )}

      {showBeforeAfter && remediation && (
        <div
          data-testid={`remediation-before-after-${remediation.remediationId}`}
          className="grid grid-cols-1 gap-3 sm:grid-cols-2"
        >
          <figure className="space-y-1.5 rounded-xl border border-[var(--ap-border)] bg-[var(--ap-surface)] p-2.5">
            <figcaption className="text-xs font-bold text-[var(--ap-text-muted)]">
              Before fix
            </figcaption>
            {resolvedBeforeUrl ? (
              <img
                data-testid="remediation-before-img"
                src={resolvedBeforeUrl}
                alt={`Before fix: ${findingDescription}`}
                className="aspect-video w-full rounded-lg border border-[var(--ap-border)] bg-[var(--ap-surface-muted)] object-cover"
                loading="lazy"
              />
            ) : (
              <div className="flex aspect-video w-full items-center justify-center rounded-lg border border-dashed border-[var(--ap-border-strong)] bg-[var(--ap-surface-muted)] px-3 text-center text-xs text-[var(--ap-text-muted)]">
                No before image available
              </div>
            )}
          </figure>

          <figure className="space-y-1.5 rounded-xl border border-[var(--ap-usable-border)]/50 bg-[var(--ap-surface)] p-2.5">
            <figcaption className="text-xs font-bold text-[var(--ap-usable-text)]">
              After fix
            </figcaption>
            {remediation.afterFrameUrl ? (
              <>
                <img
                  data-testid="remediation-after-img"
                  src={remediation.afterFrameUrl}
                  alt={`After fix verification for: ${findingDescription}`}
                  className="aspect-video w-full rounded-lg border border-[var(--ap-border)] bg-[var(--ap-surface-muted)] object-cover"
                  loading="lazy"
                />
                <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--ap-text-muted)]">
                  <ShieldCheck className="h-3.5 w-3.5 text-[var(--ap-primary)]" aria-hidden="true" />
                  <span>Privacy checked</span>
                </p>
              </>
            ) : (
              <div className="flex aspect-video w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-[var(--ap-usable-border)] bg-[var(--ap-usable-bg)] px-3 text-center text-xs font-semibold text-[var(--ap-usable-text)]">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>Verified via follow-up audit</span>
              </div>
            )}
          </figure>
        </div>
      )}

      {/* Interactive controls — hidden when printing */}
      <div className="no-print space-y-3">
        {!user ? (
          <button
            type="button"
            data-testid="remediation-signin-btn"
            onClick={openAuthModal}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full border border-[var(--ap-primary)]/40 bg-[var(--ap-surface)] px-4 text-sm font-bold text-[var(--ap-primary)] transition-colors hover:bg-[var(--ap-primary-soft)]"
          >
            <LogIn className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Sign in to track &amp; verify fix</span>
          </button>
        ) : !remediation ? (
          <button
            type="button"
            data-testid={`remediation-start-${findingId}`}
            disabled={busyAction !== null}
            onClick={() => void handleStart()}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[var(--ap-primary)] px-4 text-sm font-bold text-[var(--ap-primary-fg)] transition-colors hover:bg-[var(--ap-primary-hover)] disabled:opacity-50"
          >
            {busyAction === 'start' ? (
              <Loader2 className="h-4 w-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
            ) : (
              <CircleDot className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{busyAction === 'start' ? 'Starting…' : 'Track remediation'}</span>
          </button>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1">
              <label
                htmlFor={noteInputId}
                className="block text-xs font-semibold text-[var(--ap-text-muted)]"
              >
                Institution progress note
              </label>
              <input
                id={noteInputId}
                type="text"
                maxLength={500}
                data-testid={`remediation-note-${remediation.remediationId}`}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Share repair schedule or accessibility upgrade details"
                className="min-h-[48px] w-full rounded-xl border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-3.5 text-sm text-[var(--ap-text)] placeholder:text-[var(--ap-text-muted)]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid={`remediation-progress-${remediation.remediationId}`}
                disabled={busyAction !== null}
                onClick={() => void handleMarkInProgress()}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-sm font-semibold text-[var(--ap-text)] transition-colors hover:border-[var(--ap-primary)] disabled:opacity-50"
              >
                {busyAction === 'progress' ? (
                  <Loader2 className="h-4 w-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
                ) : (
                  <Clock className="h-4 w-4 shrink-0 text-[var(--ap-primary)]" aria-hidden="true" />
                )}
                <span>Mark in progress</span>
              </button>

              <div className="relative inline-flex">
                <input
                  id={photoInputId}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  data-testid={`remediation-photo-input-${remediation.remediationId}`}
                  className="peer sr-only"
                  disabled={busyAction !== null}
                  onChange={(e) => void handlePhotoUpload(e)}
                />
                <label
                  htmlFor={photoInputId}
                  className={`inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-full border border-[var(--ap-primary)]/45 bg-[var(--ap-primary-soft)] px-4 text-sm font-bold text-[var(--ap-primary)] transition-colors hover:bg-[var(--ap-primary)] hover:text-[var(--ap-primary-fg)] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--ap-focus)] ${
                    busyAction !== null ? 'pointer-events-none opacity-50' : ''
                  }`}
                >
                  {busyAction === 'photo' ? (
                    <Loader2 className="h-4 w-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
                  ) : (
                    <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>{busyAction === 'photo' ? 'Uploading…' : 'Upload after-fix photo'}</span>
                </label>
              </div>

              <button
                type="button"
                data-testid={`remediation-verify-${remediation.remediationId}`}
                disabled={!canVerify || busyAction !== null}
                onClick={() => void handleVerifyFixed()}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[var(--ap-primary)] px-4 text-sm font-bold text-[var(--ap-primary-fg)] transition-colors hover:bg-[var(--ap-primary-hover)] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {busyAction === 'verify' ? (
                  <Loader2 className="h-4 w-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {remediation.status === 'verified_fixed' ? 'Verified fixed' : 'Verify fixed'}
                </span>
              </button>
            </div>
          </div>
        )}

        {statusMsg && (
          <p
            role="status"
            aria-live="polite"
            className="flex items-start gap-2 rounded-xl border border-[var(--ap-usable-border)]/45 bg-[var(--ap-usable-bg)] px-3 py-2 text-xs font-semibold text-[var(--ap-usable-text)]"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{statusMsg}</span>
          </p>
        )}

        {errorMsg && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[var(--ap-not-usable-border)]/45 bg-[var(--ap-not-usable-bg)] px-3 py-2 text-xs font-semibold text-[var(--ap-not-usable-text)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMsg}</span>
          </p>
        )}
      </div>
    </div>
  );
}
