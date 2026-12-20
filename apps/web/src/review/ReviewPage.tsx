import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  FileText,
  ImageOff,
  Loader2,
  LogIn,
  MapPin,
  Sparkles,
  Video,
  X,
} from 'lucide-react';
import type { Audit, ContributorVerdict, Finding } from '@accesspulse/shared';
import { getAudit, publishAudit, reviewFinding } from '../lib/api';
import { useAuth } from '../lib/auth-context';
import { useI18n } from '../lib/i18n';
import { useAnnouncer } from '../lib/live-region';
import { playSuccessCue } from '../lib/sound-cues';
import { BigButton } from '../components/BigButton';
import { StatusCard } from '../components/StatusCard';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { VideoProcessingProgress } from '../components/VideoProcessingProgress';
import { AuditStageStepper } from '../components/AuditStageStepper';
import {
  BARRIER_TYPE_LABELS,
  ESTIMATE_META,
  SEVERITY_LABELS,
  formatEstimateValue,
  isEditableEventTarget,
  verdictDisplayLabel,
} from './reviewUtils';

type ReviewFindingItem = Finding & { frameUrl?: string };

const POLL_INTERVAL_MS = 2000;

function verdictBadgeClasses(verdict: ContributorVerdict): string {
  switch (verdict) {
    case 'confirmed':
      return 'border-[var(--ap-usable-border)]/50 bg-[var(--ap-usable-bg)] text-[var(--ap-usable-text)]';
    case 'rejected':
      return 'border-[var(--ap-not-usable-border)]/50 bg-[var(--ap-not-usable-bg)] text-[var(--ap-not-usable-text)]';
    case 'edited':
      return 'border-[var(--ap-help-border)]/50 bg-[var(--ap-help-bg)] text-[var(--ap-help-text)]';
    case 'pending':
      return 'border-[var(--ap-border-strong)] bg-[var(--ap-surface-muted)] text-[var(--ap-text)]';
  }
}

export function ReviewPage() {
  const { auditId = '' } = useParams();
  const { t } = useI18n();
  const { announce } = useAnnouncer();
  const { user, openAuthModal } = useAuth();

  const [audit, setAudit] = useState<Audit | null>(null);
  const [findings, setFindings] = useState<ReviewFindingItem[]>([]);
  const [progressStage, setProgressStage] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeIndex, setActiveIndex] = useState(0);
  const [isEditing, setIsEditing] = useState(false);
  const [editDescription, setEditDescription] = useState('');
  const [editSeverity, setEditSeverity] = useState<1 | 2 | 3 | 4 | 5>(3);
  const [editMeasuredValue, setEditMeasuredValue] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [savingFindingId, setSavingFindingId] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [frameLoadFailed, setFrameLoadFailed] = useState(false);

  const pollTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const clearPoll = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const loadAudit = useCallback(
    async (isPoll = false) => {
      if (!auditId) {
        setError('Missing audit ID.');
        setLoading(false);
        return;
      }
      if (!isPoll) setLoading(true);
      try {
        const res = await getAudit(auditId);
        if (!mountedRef.current) return;
        setAudit(res.audit);
        setFindings(res.findings);
        setProgressStage(res.progressStage || res.audit.progressStage || '');
        setError(null);

        if (res.audit.status === 'analyzing') {
          pollTimerRef.current = window.setTimeout(() => {
            void loadAudit(true);
          }, POLL_INTERVAL_MS);
        } else if (!isPoll && res.audit.status === 'draft') {
          const firstPending = res.findings.findIndex((f) => f.contributorVerdict === 'pending');
          setActiveIndex(firstPending >= 0 ? firstPending : 0);
        }
      } catch (err) {
        if (!mountedRef.current) return;
        setError(err instanceof Error ? err.message : 'Unable to load audit for review.');
      } finally {
        if (mountedRef.current && !isPoll) setLoading(false);
      }
    },
    [auditId],
  );

  useEffect(() => {
    mountedRef.current = true;
    void loadAudit(false);
    return () => {
      mountedRef.current = false;
      clearPoll();
    };
  }, [clearPoll, loadAudit]);

  const currentFinding = findings[activeIndex] ?? null;

  useEffect(() => {
    setFrameLoadFailed(false);
  }, [currentFinding?.findingId, currentFinding?.frameUrl]);

  const reviewedCount = findings.filter((f) => f.contributorVerdict !== 'pending').length;
  const totalCount = findings.length;
  const pendingCount = totalCount - reviewedCount;
  const progressPct = totalCount === 0 ? 100 : Math.round((reviewedCount / totalCount) * 100);

  const openEditForm = useCallback(
    (finding: ReviewFindingItem) => {
      setActionError(null);
      setEditDescription(finding.description);
      setEditSeverity(finding.severity);
      // Only pre-fill measuredValue if it was ALREADY a real contributor measurement;
      // never convert an AI estimate into a real measurement when editing description/severity!
      setEditMeasuredValue(finding.estimate?.isMeasured ? String(finding.estimate.value) : '');
      setIsEditing(true);
      announce(`Editing finding ${activeIndex + 1} of ${findings.length}.`);
    },
    [activeIndex, announce, findings.length],
  );

  const moveToIndex = useCallback(
    (nextIndex: number, list: ReviewFindingItem[] = findings) => {
      if (list.length === 0) return;
      const clamped = Math.max(0, Math.min(list.length - 1, nextIndex));
      setActiveIndex(clamped);
      setIsEditing(false);
      setActionError(null);
      const item = list[clamped];
      if (item) {
        announce(
          `Finding ${clamped + 1} of ${list.length}: ${BARRIER_TYPE_LABELS[item.type]} at ${item.start}. ${item.description}`,
        );
      }
    },
    [announce, findings],
  );

  const advanceToNextPending = useCallback(
    (updatedList: ReviewFindingItem[], fromIndex: number) => {
      const nextAfter = updatedList.findIndex(
        (item, idx) => idx > fromIndex && item.contributorVerdict === 'pending',
      );
      if (nextAfter >= 0) {
        setActiveIndex(nextAfter);
        return;
      }
      const nextAny = updatedList.findIndex((item) => item.contributorVerdict === 'pending');
      if (nextAny >= 0) {
        setActiveIndex(nextAny);
      } else if (fromIndex < updatedList.length - 1) {
        setActiveIndex(fromIndex + 1);
      }
    },
    [],
  );

  const submitVerdict = useCallback(
    async (verdict: 'confirmed' | 'rejected') => {
      if (!currentFinding || savingFindingId || !audit || audit.status !== 'draft') return;
      setActionError(null);
      setSavingFindingId(currentFinding.findingId);
      try {
        const res = await reviewFinding(currentFinding.findingId, { verdict });
        if (!mountedRef.current) return;

        const updatedList = findings.map((item) =>
          item.findingId === currentFinding.findingId ? { ...item, ...res.finding } : item,
        );
        setFindings(updatedList);
        setIsEditing(false);
        const remaining = updatedList.filter((f) => f.contributorVerdict === 'pending').length;
        announce(
          `Marked ${verdict === 'confirmed' ? 'Yes, confirmed' : 'No, rejected'}. ${
            remaining === 0 ? 'All findings reviewed. Ready to publish.' : `${remaining} remaining.`
          }`,
        );
        advanceToNextPending(updatedList, activeIndex);
      } catch (err) {
        if (!mountedRef.current) return;
        const msg = err instanceof Error ? err.message : 'Could not save review decision.';
        setActionError(msg);
        announce(msg, 'assertive');
      } finally {
        if (mountedRef.current) setSavingFindingId(null);
      }
    },
    [activeIndex, advanceToNextPending, announce, audit, currentFinding, findings, savingFindingId],
  );

  const handleEditSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!currentFinding || savingFindingId) return;
    const trimmedDesc = editDescription.trim();
    if (trimmedDesc.length < 3) {
      const msg = 'Description must be at least 3 characters.';
      setActionError(msg);
      announce(msg, 'assertive');
      return;
    }

    let measuredValue: number | undefined;
    if (editMeasuredValue.trim() !== '') {
      const parsed = Number(editMeasuredValue.trim());
      if (!Number.isFinite(parsed) || parsed < 0) {
        const msg = 'Enter a valid non-negative number for the measured value.';
        setActionError(msg);
        announce(msg, 'assertive');
        return;
      }
      measuredValue = parsed;
    }

    setActionError(null);
    setSavingFindingId(currentFinding.findingId);
    try {
      const res = await reviewFinding(currentFinding.findingId, {
        verdict: 'edited',
        description: trimmedDesc,
        severity: editSeverity,
        ...(measuredValue !== undefined ? { measuredValue } : {}),
      });
      if (!mountedRef.current) return;

      const updatedList = findings.map((item) =>
        item.findingId === currentFinding.findingId ? { ...item, ...res.finding } : item,
      );
      setFindings(updatedList);
      setIsEditing(false);
      const remaining = updatedList.filter((f) => f.contributorVerdict === 'pending').length;
      announce(
        `Finding edited and saved. ${
          remaining === 0 ? 'All findings reviewed. Ready to publish.' : `${remaining} remaining.`
        }`,
      );
      advanceToNextPending(updatedList, activeIndex);
    } catch (err) {
      if (!mountedRef.current) return;
      const msg = err instanceof Error ? err.message : 'Could not save edits.';
      setActionError(msg);
      announce(msg, 'assertive');
    } finally {
      if (mountedRef.current) setSavingFindingId(null);
    }
  };

  const handlePublish = async () => {
    if (!audit || publishing) return;
    setActionError(null);
    setPublishing(true);
    try {
      const res = await publishAudit(audit.auditId);
      if (!mountedRef.current) return;
      setAudit(res.audit);
      playSuccessCue();
      announce('Audit published. Evidence view and institution report are now live.');
    } catch (err) {
      if (!mountedRef.current) return;
      const msg = err instanceof Error ? err.message : 'Failed to publish audit.';
      setActionError(msg);
      announce(msg, 'assertive');
    } finally {
      if (mountedRef.current) setPublishing(false);
    }
  };

  // Keyboard shortcuts: Y / N / E / ArrowLeft / ArrowRight
  useEffect(() => {
    if (!audit || audit.status !== 'draft' || !currentFinding) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (isEditableEventTarget(event.target)) return;

      const key = event.key.toLowerCase();
      if (isEditing) {
        if (key === 'escape') {
          event.preventDefault();
          setIsEditing(false);
        }
        return;
      }

      if (key === 'y') {
        event.preventDefault();
        void submitVerdict('confirmed');
      } else if (key === 'n') {
        event.preventDefault();
        void submitVerdict('rejected');
      } else if (key === 'e') {
        event.preventDefault();
        openEditForm(currentFinding);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        moveToIndex(activeIndex - 1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        moveToIndex(activeIndex + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, audit, currentFinding, isEditing, moveToIndex, openEditForm, submitVerdict]);

  if (loading) {
    return <LoadingSkeleton variant="evidence" label="Loading review cards…" />;
  }

  if (error || !audit) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <h1 className="text-2xl font-extrabold">Review Findings</h1>
        <StatusCard
          tone="error"
          icon={<AlertCircle className="h-8 w-8" />}
          title="Unable to load audit"
          description={error ?? 'Audit not found.'}
          onRetry={() => void loadAudit(false)}
          action={
            <Link
              to="/capture"
              className="inline-flex min-h-[48px] items-center justify-center rounded-full bg-[var(--ap-primary)] px-5 text-sm font-bold text-[var(--ap-primary-fg)]"
            >
              Go to Capture
            </Link>
          }
        />
      </div>
    );
  }

  if (audit.status === 'analyzing') {
    return (
      <div className="space-y-5">
        <AuditStageStepper activeStage={3} />
        <VideoProcessingProgress
          phase="analyzing"
          stage={progressStage}
          auditId={audit.auditId}
        />
      </div>
    );
  }

  if (audit.status === 'failed') {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <h1 className="text-2xl font-extrabold">Review Findings</h1>
        <StatusCard
          tone="error"
          title="Analysis failed"
          description={audit.errorMessage || 'We could not analyze this video clip.'}
          action={
            <Link
              to="/capture"
              className="inline-flex min-h-[52px] items-center justify-center rounded-full bg-[var(--ap-primary)] px-6 text-base font-bold text-[var(--ap-primary-fg)]"
            >
              Record or upload again
            </Link>
          }
        />
      </div>
    );
  }

  // Confirmed / Published Summary View
  if (audit.status === 'confirmed') {
    return (
      <div className="mx-auto max-w-5xl space-y-6 pb-8">
        <header className="space-y-1.5">
          <p className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ap-usable-bg)] px-3 py-1 text-xs font-bold text-[var(--ap-usable-text)]">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Contributor Verified</span>
          </p>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--ap-text)] sm:text-3xl">
            Audit Published
          </h1>
        </header>

        <AuditStageStepper activeStage={5} />

        <section
          aria-label="Published confirmation"
          className="rounded-3xl border border-[var(--ap-usable-border)]/45 bg-[var(--ap-usable-bg)] p-6 text-[var(--ap-usable-text)] shadow-[var(--ap-shadow-sm)] space-y-5"
        >
          <div className="flex items-start gap-3.5">
            <span
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--ap-surface)]/80 shadow-xs"
              aria-hidden="true"
            >
              <CheckCircle2 className="h-6 w-6" />
            </span>
            <div className="space-y-1">
              <h2 className="text-lg font-extrabold sm:text-xl">Verified and live</h2>
              <p className="text-sm leading-relaxed sm:text-base">{audit.routeSummary}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Link
              to={`/places/${audit.placeId}`}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-sm font-bold text-[var(--ap-text)] shadow-xs transition-colors hover:border-[var(--ap-primary)]"
            >
              <MapPin className="h-4 w-4 text-[var(--ap-primary)]" aria-hidden="true" />
              <span>Place Verdict</span>
            </Link>
            <Link
              to={`/evidence/${audit.entranceId}`}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[var(--ap-primary)] px-4 text-sm font-bold text-[var(--ap-primary-fg)] shadow-xs transition-colors hover:bg-[var(--ap-primary-hover)]"
            >
              <Video className="h-4 w-4" aria-hidden="true" />
              <span>View Evidence</span>
            </Link>
            <Link
              to={`/report/${audit.auditId}`}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-sm font-bold text-[var(--ap-text)] shadow-xs transition-colors hover:border-[var(--ap-primary)]"
            >
              <FileText className="h-4 w-4 text-[var(--ap-primary)]" aria-hidden="true" />
              <span>Institution Report</span>
            </Link>
          </div>
        </section>

        <section aria-labelledby="confirmed-findings-heading" className="space-y-4">
          <h2 id="confirmed-findings-heading" className="text-xl font-bold tracking-tight">
            Reviewed findings ({findings.length})
          </h2>
          {findings.length === 0 ? (
            <StatusCard
              title="No barriers recorded"
              description="This published route audit confirmed no barriers along the entrance path."
            />
          ) : (
            <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {findings.map((finding) => (
                <li
                  key={finding.findingId}
                  className="ap-card flex items-start gap-3.5 p-4"
                >
                  {finding.frameUrl && (
                    <img
                      src={finding.frameUrl}
                      alt={`Frame at ${finding.start}: ${finding.description}`}
                      className="h-20 w-28 shrink-0 rounded-2xl border border-[var(--ap-border)] object-cover"
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-[var(--ap-surface-muted)] px-2.5 py-0.5 text-xs font-bold tabular-nums text-[var(--ap-text)]">
                        {finding.start}
                      </span>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${verdictBadgeClasses(
                          finding.contributorVerdict,
                        )}`}
                      >
                        {verdictDisplayLabel(finding.contributorVerdict)}
                      </span>
                    </div>
                    <p className="text-sm font-semibold leading-snug text-[var(--ap-text)]">
                      {finding.description}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    );
  }

  // Draft Review Studio (2-Column Responsive Workspace)
  return (
    <div className="space-y-6 pb-8">
      <header className="space-y-4">
        <div className="space-y-1.5">
          <p className="inline-flex items-center gap-1.5 rounded-full border border-[var(--ap-primary)]/20 bg-[var(--ap-primary-soft)] px-3 py-1 text-xs font-bold text-[var(--ap-primary)]">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Contributor Verification</span>
          </p>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--ap-text)] sm:text-3xl">
            Review Findings
          </h1>
          <p className="max-w-3xl text-sm text-[var(--ap-text-secondary)] sm:text-base">
            {audit.routeSummary}
          </p>
        </div>

        <AuditStageStepper activeStage={4} />

        {/* Sleek Progress Strip */}
        <div className="ap-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex-1 space-y-1.5">
            <div className="flex items-center justify-between text-xs font-bold sm:text-sm">
              <span>
                {totalCount === 0
                  ? '0 findings detected'
                  : `${reviewedCount} of ${totalCount} findings verified`}
              </span>
              <span className="tabular-nums text-[var(--ap-primary)]">{progressPct}%</span>
            </div>
            <div
              role="progressbar"
              aria-label="Review progress"
              aria-valuemin={0}
              aria-valuemax={Math.max(1, totalCount)}
              aria-valuenow={totalCount === 0 ? 1 : reviewedCount}
              className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--ap-surface-muted)]"
            >
              <div
                className="h-full bg-[var(--ap-primary)] transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          {totalCount > 0 && (
            <p className="hidden text-xs text-[var(--ap-text-muted)] lg:block">
              Shortcuts: <kbd className="rounded border px-1.5 py-0.5 font-mono">Y</kbd> Yes ·{' '}
              <kbd className="rounded border px-1.5 py-0.5 font-mono">N</kbd> No ·{' '}
              <kbd className="rounded border px-1.5 py-0.5 font-mono">E</kbd> Edit ·{' '}
              <kbd className="rounded border px-1.5 py-0.5 font-mono">←</kbd>{' '}
              <kbd className="rounded border px-1.5 py-0.5 font-mono">→</kbd>
            </p>
          )}
        </div>
      </header>

      {actionError && (
        <p
          role="alert"
          className="rounded-2xl border border-[var(--ap-not-usable-border)]/45 bg-[var(--ap-not-usable-bg)] p-3.5 text-sm font-bold text-[var(--ap-not-usable-text)]"
        >
          {actionError}
        </p>
      )}

      {!user && (
        <div className="ap-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm font-medium text-[var(--ap-text-secondary)]">
            Sign in with the contributor account that recorded this audit to review findings and publish.
          </p>
          <button
            type="button"
            onClick={openAuthModal}
            className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--ap-primary)] px-4 text-xs font-bold text-[var(--ap-primary-fg)]"
          >
            <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sign in</span>
          </button>
        </div>
      )}

      {totalCount === 0 ? (
        <StatusCard
          icon={<CheckCircle2 className="h-8 w-8" />}
          title="No barriers detected"
          description="AI found no accessibility barriers on this route. Publish when you are ready to confirm this step-free entrance."
        />
      ) : (
        <>
          {/* Step Jump Pills */}
          <nav aria-label="Finding cards" className="flex flex-wrap gap-2">
            {findings.map((item, idx) => {
              const isCurrent = idx === activeIndex;
              return (
                <button
                  key={item.findingId}
                  type="button"
                  aria-current={isCurrent ? 'step' : undefined}
                  aria-label={`Finding ${idx + 1}: ${BARRIER_TYPE_LABELS[item.type]}, ${verdictDisplayLabel(item.contributorVerdict)}`}
                  onClick={() => moveToIndex(idx)}
                  className={`inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-full border px-3 text-sm font-bold tabular-nums transition-colors ${
                    isCurrent
                      ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)] shadow-xs'
                      : verdictBadgeClasses(item.contributorVerdict)
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </nav>

          {/* 2-Column Active Finding Inspection */}
          {currentFinding && (
            <article
              aria-label={`Finding ${activeIndex + 1} of ${totalCount}`}
              className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12"
            >
              {/* Left: Cinema Evidence Frame */}
              <div className="ap-img-zoom overflow-hidden rounded-3xl border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] shadow-[var(--ap-shadow-md)] lg:col-span-7">
                {currentFinding.frameUrl && !frameLoadFailed ? (
                  <img
                    src={currentFinding.frameUrl}
                    alt={`Evidence frame at ${currentFinding.start}: ${currentFinding.description}`}
                    className="aspect-video w-full bg-[var(--ap-surface-muted)] object-cover"
                    onError={() => setFrameLoadFailed(true)}
                  />
                ) : (
                  <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 bg-[var(--ap-surface-muted)] text-[var(--ap-text-muted)]">
                    <ImageOff className="h-8 w-8" aria-hidden="true" />
                    <span className="text-sm font-semibold">No frame thumbnail available</span>
                  </div>
                )}

                <div className="flex items-center justify-between border-t border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/60 px-4 py-2.5">
                  <button
                    type="button"
                    disabled={activeIndex <= 0}
                    onClick={() => moveToIndex(activeIndex - 1)}
                    className="inline-flex min-h-[48px] items-center gap-1 rounded-full px-3.5 text-sm font-semibold text-[var(--ap-text)] transition-colors hover:bg-[var(--ap-surface)] disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    <span>Previous</span>
                  </button>
                  <span className="text-xs font-bold tabular-nums text-[var(--ap-text-muted)] sm:text-sm">
                    {activeIndex + 1} / {totalCount}
                  </span>
                  <button
                    type="button"
                    disabled={activeIndex >= totalCount - 1}
                    onClick={() => moveToIndex(activeIndex + 1)}
                    className="inline-flex min-h-[48px] items-center gap-1 rounded-full px-3.5 text-sm font-semibold text-[var(--ap-text)] transition-colors hover:bg-[var(--ap-surface)] disabled:opacity-40"
                  >
                    <span>Next</span>
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Right: Metadata, Decision Controls & Publish */}
              <div className="space-y-5 lg:col-span-5">
                <div className="ap-card space-y-4 p-5">
                  <div
                    className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold ${
                      currentFinding.contributorVerdict === 'pending'
                        ? 'border-[var(--ap-primary)]/35 bg-[var(--ap-primary-soft)] text-[var(--ap-primary)]'
                        : currentFinding.contributorVerdict === 'confirmed'
                          ? 'border-[var(--ap-usable-border)]/50 bg-[var(--ap-usable-bg)] text-[var(--ap-usable-text)]'
                          : currentFinding.contributorVerdict === 'edited'
                            ? 'border-[var(--ap-help-border)]/50 bg-[var(--ap-help-bg)] text-[var(--ap-help-text)]'
                            : 'border-[var(--ap-not-usable-border)]/50 bg-[var(--ap-not-usable-bg)] text-[var(--ap-not-usable-text)]'
                    }`}
                  >
                    {currentFinding.contributorVerdict === 'pending' ? (
                      <>
                        <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>AI observation (Gemini) — awaiting human confirmation</span>
                      </>
                    ) : currentFinding.contributorVerdict === 'confirmed' ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Human-confirmed finding</span>
                      </>
                    ) : currentFinding.contributorVerdict === 'edited' ? (
                      <>
                        <Edit3 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Human-edited finding</span>
                      </>
                    ) : (
                      <>
                        <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Rejected by human reviewer</span>
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-[var(--ap-primary-soft)] px-3 py-0.5 text-xs font-bold tabular-nums text-[var(--ap-primary)]">
                      {currentFinding.start}–{currentFinding.end}
                    </span>
                    <span className="rounded-full border border-[var(--ap-border-strong)] px-2.5 py-0.5 text-xs font-semibold">
                      {BARRIER_TYPE_LABELS[currentFinding.type]}
                    </span>
                    <span className="rounded-full bg-[var(--ap-surface-muted)] px-2.5 py-0.5 text-xs font-semibold">
                      Severity {currentFinding.severity}/5
                    </span>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${verdictBadgeClasses(
                        currentFinding.contributorVerdict,
                      )}`}
                    >
                      {verdictDisplayLabel(currentFinding.contributorVerdict)}
                    </span>
                  </div>

                  {!isEditing ? (
                    <>
                      <div className="space-y-2.5">
                        <p className="text-lg font-bold leading-snug text-[var(--ap-text)]">
                          {currentFinding.description}
                        </p>

                        {currentFinding.estimate && (
                          <div className="rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/65 p-3.5 text-sm space-y-1">
                            <p className="font-semibold text-[var(--ap-text)]">
                              {ESTIMATE_META[currentFinding.estimate.quantity].label}:{' '}
                              <span className="font-bold tabular-nums">
                                {formatEstimateValue(
                                  currentFinding.estimate.quantity,
                                  currentFinding.estimate.value,
                                )}
                              </span>{' '}
                              <span className="ml-1.5 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-2 py-0.5 text-xs font-semibold">
                                {currentFinding.estimate.isMeasured
                                  ? t('measuredTag')
                                  : t('estimatedTag')}
                              </span>
                            </p>
                            <p className="text-xs text-[var(--ap-text-secondary)]">
                              Basis: {currentFinding.estimate.basis}
                            </p>
                          </div>
                        )}

                        {currentFinding.alternativesSeen && (
                          <p className="text-sm text-[var(--ap-text-secondary)]">
                            <strong className="text-[var(--ap-text)]">Alternatives seen:</strong>{' '}
                            {currentFinding.alternativesSeen}
                          </p>
                        )}
                      </div>

                      <p className="text-xs font-bold uppercase tracking-wider text-[var(--ap-text-muted)]">
                        Is this finding accurate?
                      </p>

                      <div className="grid grid-cols-3 gap-2">
                        <BigButton
                          variant="primary"
                          icon={<Check className="h-4 w-4" />}
                          disabled={savingFindingId === currentFinding.findingId}
                          onClick={() => void submitVerdict('confirmed')}
                          aria-label="Yes, confirm finding (shortcut Y)"
                          className="px-2 text-sm"
                        >
                          Yes
                        </BigButton>
                        <BigButton
                          variant="danger"
                          icon={<X className="h-4 w-4" />}
                          disabled={savingFindingId === currentFinding.findingId}
                          onClick={() => void submitVerdict('rejected')}
                          aria-label="No, reject finding (shortcut N)"
                          className="px-2 text-sm"
                        >
                          No
                        </BigButton>
                        <BigButton
                          variant="secondary"
                          icon={<Edit3 className="h-4 w-4" />}
                          disabled={savingFindingId === currentFinding.findingId}
                          onClick={() => openEditForm(currentFinding)}
                          aria-label="Edit finding (shortcut E)"
                          className="px-2 text-sm"
                        >
                          Edit
                        </BigButton>
                      </div>
                    </>
                  ) : (
                    <form onSubmit={(e) => void handleEditSubmit(e)} className="space-y-4">
                      <div>
                        <label
                          htmlFor="edit-description"
                          className="mb-1 block text-xs font-semibold text-[var(--ap-text-secondary)]"
                        >
                          Description
                        </label>
                        <textarea
                          id="edit-description"
                          rows={3}
                          value={editDescription}
                          onChange={(e) => setEditDescription(e.target.value)}
                          className="w-full rounded-2xl border border-[var(--ap-border-strong)] bg-[var(--ap-bg)] px-3.5 py-2.5 text-sm text-[var(--ap-text)]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="edit-severity"
                          className="mb-1 block text-xs font-semibold text-[var(--ap-text-secondary)]"
                        >
                          Severity (1–5)
                        </label>
                        <select
                          id="edit-severity"
                          value={editSeverity}
                          onChange={(e) =>
                            setEditSeverity(Number(e.target.value) as 1 | 2 | 3 | 4 | 5)
                          }
                          className="min-h-[48px] w-full rounded-2xl border border-[var(--ap-border-strong)] bg-[var(--ap-bg)] px-3.5 text-sm text-[var(--ap-text)]"
                        >
                          {([1, 2, 3, 4, 5] as const).map((level) => (
                            <option key={level} value={level}>
                              {SEVERITY_LABELS[level]}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="edit-measured-value"
                          className="mb-1 block text-xs font-semibold text-[var(--ap-text-secondary)]"
                        >
                          Measured value (optional
                          {currentFinding.estimate
                            ? `, ${ESTIMATE_META[currentFinding.estimate.quantity].unit}`
                            : ''}
                          )
                        </label>
                        <input
                          id="edit-measured-value"
                          type="number"
                          min="0"
                          step="any"
                          value={editMeasuredValue}
                          onChange={(e) => setEditMeasuredValue(e.target.value)}
                          placeholder={
                            currentFinding.estimate
                              ? `AI estimate: ${currentFinding.estimate.value}`
                              : 'Enter measured value if known'
                          }
                          className="min-h-[48px] w-full rounded-2xl border border-[var(--ap-border-strong)] bg-[var(--ap-bg)] px-3.5 text-sm tabular-nums text-[var(--ap-text)]"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <BigButton
                          type="submit"
                          variant="primary"
                          disabled={savingFindingId === currentFinding.findingId}
                          fullWidth
                        >
                          Save edit
                        </BigButton>
                        <BigButton
                          type="button"
                          variant="secondary"
                          onClick={() => {
                            setIsEditing(false);
                            setActionError(null);
                          }}
                          fullWidth
                        >
                          Cancel
                        </BigButton>
                      </div>
                    </form>
                  )}
                </div>

                <section aria-labelledby="publish-heading" className="ap-card space-y-3 p-5">
                  <div className="space-y-1">
                    <h2 id="publish-heading" className="text-base font-bold">
                      Publish Audit
                    </h2>
                    <p className="text-xs leading-relaxed text-[var(--ap-text-secondary)] sm:text-sm">
                      {pendingCount === 0
                        ? 'All findings have been reviewed. Publish to update the live verdict and report.'
                        : `${pendingCount} finding${pendingCount === 1 ? '' : 's'} still pending. Review every finding first to enable publishing.`}
                    </p>
                  </div>
                  <BigButton
                    variant="primary"
                    icon={<CheckCircle2 className="h-5 w-5" />}
                    disabled={publishing || pendingCount > 0 || !user || audit.contributorUid !== user.uid}
                    onClick={() => void handlePublish()}
                    fullWidth
                  >
                    {publishing ? 'Publishing audit…' : 'Publish Audit'}
                  </BigButton>
                </section>
              </div>
            </article>
          )}
        </>
      )}

      {totalCount === 0 && (
        <section aria-labelledby="publish-heading-empty" className="ap-card mx-auto max-w-xl space-y-3 p-5">
          <div className="space-y-1">
            <h2 id="publish-heading-empty" className="text-base font-bold">
              Publish Audit
            </h2>
            <p className="text-sm text-[var(--ap-text-secondary)]">
              Publish to make this clean entrance audit visible to everyone.
            </p>
          </div>
          <BigButton
            variant="primary"
            icon={<CheckCircle2 className="h-5 w-5" />}
            disabled={publishing || !user || audit.contributorUid !== user.uid}
            onClick={() => void handlePublish()}
            fullWidth
          >
            {publishing ? 'Publishing audit…' : 'Publish Audit'}
          </BigButton>
        </section>
      )}
    </div>
  );
}
