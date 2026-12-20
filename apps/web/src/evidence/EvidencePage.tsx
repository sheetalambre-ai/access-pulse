import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileText,
  Film,
  ImageOff,
  Video,
} from 'lucide-react';
import {
  PROFILE_PRESETS,
  parseTimestampToSeconds,
  type EnrichedFinding,
  type EntranceDetailResponse,
  type ProfilePresetId,
} from '@accesspulse/shared';
import { getEntranceDetail } from '../lib/api';
import { triggerVerdictHaptic } from '../lib/haptics';
import { useAnnouncer } from '../lib/live-region';
import { useProfile } from '../lib/profile-context';
import { FindingRow } from '../components/FindingRow';
import { StatusCard } from '../components/StatusCard';
import { VerdictBanner } from '../components/VerdictBanner';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { ProfileQuickBar } from '../components/ProfileQuickBar';
import { DriverHandoffCard } from '../components/DriverHandoffCard';
import { AuditStageStepper } from '../components/AuditStageStepper';
import { AccessPulsePanel } from '../components/AccessPulsePanel';
import { LatestAvailableInfoCard } from '../components/LatestAvailableInfoCard';
import { IMPACT_STYLES, POSITIVE_META } from './evidenceUtils';

export function EvidencePage() {
  const { entranceId = '' } = useParams();
  const [searchParams] = useSearchParams();
  const requestedFindingId = searchParams.get('finding');
  const requestedTimestampRaw = searchParams.get('t');
  const requestedSeconds =
    requestedTimestampRaw !== null && Number.isFinite(Number(requestedTimestampRaw))
      ? Math.max(0, Number(requestedTimestampRaw))
      : null;

  const { profile, switchPreset } = useProfile();
  const { announce } = useAnnouncer();

  const [data, setData] = useState<EntranceDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeFindingId, setActiveFindingId] = useState<string | null>(null);
  const [videoFailed, setVideoFailed] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const showcaseRef = useRef<HTMLDivElement | null>(null);
  const hasLoadedOnceRef = useRef(false);
  const lastAnnouncedVerdictRef = useRef<string>('');
  const timelineRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const hasAppliedDeepLinkRef = useRef(false);

  useEffect(() => {
    hasLoadedOnceRef.current = false;
    hasAppliedDeepLinkRef.current = false;
    lastAnnouncedVerdictRef.current = '';
    setVideoFailed(false);
    setActiveFindingId(null);
  }, [entranceId, requestedFindingId, requestedSeconds]);

  const fetchEvidence = useCallback(() => {
    if (!entranceId) return;
    if (hasLoadedOnceRef.current) setRefreshing(true);
    else setLoading(true);
    setError(null);

    getEntranceDetail(entranceId, profile)
      .then((res) => {
        setData(res);
        setError(null);
        setVideoFailed(false);

        let deepLinkedFinding: EnrichedFinding | undefined;
        if (!hasAppliedDeepLinkRef.current) {
          if (requestedFindingId) {
            deepLinkedFinding = res.findings.find((f) => f.findingId === requestedFindingId);
          } else if (requestedSeconds !== null && res.findings.length > 0) {
            deepLinkedFinding = res.findings.reduce((closest, candidate) =>
              Math.abs(candidate.startSeconds - requestedSeconds) <
              Math.abs(closest.startSeconds - requestedSeconds)
                ? candidate
                : closest,
            );
          }
        }

        setActiveFindingId((prev) => {
          if (deepLinkedFinding) return deepLinkedFinding.findingId;
          if (prev && res.findings.some((f) => f.findingId === prev)) return prev;
          return res.findings[0]?.findingId ?? null;
        });

        if (!hasAppliedDeepLinkRef.current && (deepLinkedFinding || requestedSeconds !== null)) {
          hasAppliedDeepLinkRef.current = true;
          const targetSec = deepLinkedFinding ? deepLinkedFinding.startSeconds : requestedSeconds!;
          if (videoRef.current) {
            const vid = videoRef.current;
            const doSeek = () => {
              try {
                vid.currentTime = targetSec;
              } catch {
                // ignore seek error on unready video
              }
            };
            if (vid.readyState >= 1) doSeek();
            else {
              const onReady = () => {
                doSeek();
                vid.removeEventListener('loadedmetadata', onReady);
              };
              vid.addEventListener('loadedmetadata', onReady);
            }
          }
          if (deepLinkedFinding) {
            announce(`Jumped to ${deepLinkedFinding.start}: ${deepLinkedFinding.description}`);
          }
        }

        const verdictKey = `${profile.preset}:${res.verdict.status}:${res.verdict.oneLineReason}`;
        if (hasLoadedOnceRef.current && verdictKey !== lastAnnouncedVerdictRef.current) {
          triggerVerdictHaptic(res.verdict.status);
          announce(
            `Updated for ${PROFILE_PRESETS[profile.preset].label}: ${res.verdict.status.replace(/_/g, ' ')}. ${res.verdict.oneLineReason}`,
          );
        }
        lastAnnouncedVerdictRef.current = verdictKey;
        hasLoadedOnceRef.current = true;
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to load evidence');
      })
      .finally(() => {
        setLoading(false);
        setRefreshing(false);
      });
  }, [announce, entranceId, profile, requestedFindingId, requestedSeconds]);

  useEffect(() => {
    fetchEvidence();
  }, [fetchEvidence]);

  const findings = data?.findings ?? [];
  const activeIndex = Math.max(
    0,
    findings.findIndex((f) => f.findingId === activeFindingId),
  );
  const activeFinding: EnrichedFinding | null = findings[activeIndex] ?? null;

  const hasPlayableVideo = Boolean(data?.videoUrl) && !videoFailed;

  const selectFinding = useCallback(
    (finding: EnrichedFinding, options?: { focusShowcase?: boolean }) => {
      setActiveFindingId(finding.findingId);
      announce(finding.screenReaderText);

      if (hasPlayableVideo && videoRef.current) {
        try {
          if (videoRef.current.readyState >= 1) {
            videoRef.current.currentTime = finding.startSeconds;
          } else {
            const target = videoRef.current;
            const onReady = () => {
              target.currentTime = finding.startSeconds;
              target.removeEventListener('loadedmetadata', onReady);
            };
            target.addEventListener('loadedmetadata', onReady);
          }
          void videoRef.current.play().catch(() => undefined);
        } catch {
          // Ignore seek errors on unready media
        }
      } else if (options?.focusShowcase && showcaseRef.current) {
        showcaseRef.current.focus();
      }
    },
    [announce, hasPlayableVideo],
  );

  const handleTimelineKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (findings.length === 0) return;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      const next = (index + 1) % findings.length;
      const targetFinding = findings[next];
      if (targetFinding) {
        selectFinding(targetFinding);
        timelineRefs.current[next]?.focus();
      }
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      const prev = (index - 1 + findings.length) % findings.length;
      const targetFinding = findings[prev];
      if (targetFinding) {
        selectFinding(targetFinding);
        timelineRefs.current[prev]?.focus();
      }
    }
  };

  const handlePresetSwitch = (preset: ProfilePresetId) => {
    if (preset === profile.preset) return;
    switchPreset(preset);
    announce(`Switching profile to ${PROFILE_PRESETS[preset].label}…`);
  };

  if (loading && !data) {
    return <LoadingSkeleton variant="evidence" label="Loading evidence…" />;
  }
  if (error || !data) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-extrabold">Evidence View</h1>
        <StatusCard
          tone="error"
          title="Evidence unavailable"
          description={error ?? 'Not found.'}
          onRetry={fetchEvidence}
        />
      </div>
    );
  }

  const segments = data.audit?.segments ?? [];
  const activeSegmentIndex = (() => {
    if (!activeFinding || segments.length === 0) return -1;
    const tSec = activeFinding.startSeconds;
    return segments.findIndex(
      (s) => tSec >= parseTimestampToSeconds(s.start) && tSec <= parseTimestampToSeconds(s.end),
    );
  })();

  const routeDurationSec = (() => {
    const lastSegEnd =
      segments.length > 0 ? parseTimestampToSeconds(segments[segments.length - 1]!.end) : 0;
    const maxFindingSec = findings.reduce(
      (acc, f) => Math.max(acc, parseTimestampToSeconds(f.end), f.startSeconds + 4),
      0,
    );
    return Math.max(30, lastSegEnd, maxFindingSec);
  })();

  const handleVideoTimeUpdate = () => {
    const vid = videoRef.current;
    if (!vid || findings.length === 0) return;
    const current = vid.currentTime;
    const matching = findings.find(
      (f) => current >= f.startSeconds - 0.5 && current <= parseTimestampToSeconds(f.end) + 0.5,
    );
    if (matching && matching.findingId !== activeFindingId) {
      setActiveFindingId(matching.findingId);
    }
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Top Breadcrumb & Report Link */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to={`/places/${data.place.placeId}`}
          className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-[var(--ap-primary)] transition-colors hover:bg-[var(--ap-primary-soft)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to {data.place.name}</span>
        </Link>
        {data.audit && (
          <Link
            to={`/report/${data.audit.auditId}`}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-sm font-semibold text-[var(--ap-text)] shadow-[var(--ap-shadow-xs)] transition-colors hover:border-[var(--ap-primary)]"
          >
            <FileText className="h-4 w-4 text-[var(--ap-primary)]" aria-hidden="true" />
            <span>Fix-list report</span>
          </Link>
        )}
      </div>

      {/* Header */}
      <header className="space-y-1.5">
        <p className="text-xs font-bold uppercase tracking-wider text-[var(--ap-primary)]">
          {data.place.name} · Arrival via {data.entrance.arrivalMode}
        </p>
        <h1 className="text-2xl font-extrabold tracking-tight text-[var(--ap-text)] sm:text-3xl lg:text-4xl">
          {data.entrance.label}
        </h1>
        {data.audit?.routeSummary && (
          <p className="max-w-3xl text-sm leading-relaxed text-[var(--ap-text-secondary)] sm:text-base">
            {data.audit.routeSummary}
          </p>
        )}
      </header>

      {data.audit && <AuditStageStepper activeStage={5} compact />}

      {/* Instant Profile Switcher */}
      <ProfileQuickBar
        activePreset={profile.preset}
        onSelect={handlePresetSwitch}
        label="View verdict as"
        refreshing={refreshing}
      />

      {!data.audit ? (
        <div className="space-y-4">
          {data.latestInfo && (
            <LatestAvailableInfoCard
              latestInfo={data.latestInfo}
              captureUrl={`/capture?placeId=${encodeURIComponent(data.place.placeId)}&placeName=${encodeURIComponent(data.place.name)}`}
            />
          )}
          <StatusCard
            icon={<Video className="h-8 w-8" />}
            title="No audit recorded yet"
            description="Be the first contributor to walk this entrance from drop-off to door so people can check it for their mobility needs."
            action={
              <Link
                to={`/capture?placeId=${encodeURIComponent(data.place.placeId)}&placeName=${encodeURIComponent(data.place.name)}`}
                className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full bg-[var(--ap-primary)] px-6 text-base font-bold text-[var(--ap-primary-fg)]"
              >
                <Video className="h-5 w-5" aria-hidden="true" />
                <span>Record this entrance</span>
              </Link>
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-8">
          {data.latestInfo && (
            <div className="lg:col-span-12">
              <LatestAvailableInfoCard
                latestInfo={data.latestInfo}
                captureUrl={`/capture?placeId=${encodeURIComponent(data.place.placeId)}&placeName=${encodeURIComponent(data.place.name)}`}
                compact={!data.latestInfo.conflictNotice}
              />
            </div>
          )}
          {/* Left Column: Cinema Video / Frame Stage, Interactive Timeline & Route Track */}
          <div className="space-y-4 lg:sticky lg:top-24 lg:col-span-7">
            <section aria-labelledby="media-heading" className="space-y-4">
              <h2 id="media-heading" className="sr-only">
                Route video and evidence frames
              </h2>

              {hasPlayableVideo && data.videoUrl ? (
                <div className="overflow-hidden rounded-3xl border border-[var(--ap-border-strong)] bg-slate-950 shadow-[var(--ap-shadow-md)]">
                  <video
                    ref={videoRef}
                    src={data.videoUrl}
                    poster={activeFinding?.frameUrl}
                    controls
                    playsInline
                    preload="metadata"
                    onTimeUpdate={handleVideoTimeUpdate}
                    onError={() => {
                      setVideoFailed(true);
                      announce('Raw video unavailable. Showing still evidence frames instead.');
                    }}
                    className="aspect-video w-full object-contain"
                    aria-label={`Route walk video for ${data.entrance.label}`}
                  >
                    Your browser does not support embedded video playback. Use the findings list for a complete text breakdown.
                  </video>
                </div>
              ) : (
                <div
                  ref={showcaseRef}
                  tabIndex={-1}
                  aria-label={
                    activeFinding
                      ? `Active evidence frame at ${activeFinding.start}: ${activeFinding.description}`
                      : 'Evidence frame viewer'
                  }
                  className="overflow-hidden rounded-3xl border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] shadow-[var(--ap-shadow-md)] focus-visible:outline-none"
                >
                  <div className="flex items-center justify-between gap-2 bg-slate-900 px-4 py-2.5 text-xs font-medium text-slate-200">
                    <span className="inline-flex items-center gap-2">
                      <Film className="h-4 w-4 shrink-0 text-teal-400" aria-hidden="true" />
                      <span>
                        {videoFailed
                          ? 'Showing extracted evidence frames'
                          : 'Verified still-frame evidence'}
                      </span>
                    </span>
                    {findings.length > 0 && (
                      <span className="rounded-full bg-white/10 px-2.5 py-0.5 font-bold tabular-nums text-white">
                        Frame {activeIndex + 1} / {findings.length}
                      </span>
                    )}
                  </div>

                  {activeFinding ? (
                    <>
                      {activeFinding.frameUrl ? (
                        <img
                          src={activeFinding.frameUrl}
                          alt={`Evidence frame at ${activeFinding.start}: ${activeFinding.description}`}
                          className="aspect-video w-full bg-slate-950 object-cover"
                        />
                      ) : (
                        <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 bg-[var(--ap-surface-muted)] text-[var(--ap-text-muted)]">
                          <ImageOff className="h-8 w-8" aria-hidden="true" />
                          <span className="text-sm font-semibold">
                            No frame image for this timestamp
                          </span>
                        </div>
                      )}

                      <div className="space-y-3 p-4 sm:p-5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-full bg-[var(--ap-primary-soft)] px-3 py-0.5 text-xs font-bold tabular-nums text-[var(--ap-primary)]">
                              {activeFinding.start}
                            </span>
                            {(() => {
                              const style = IMPACT_STYLES[activeFinding.impactOnProfile];
                              const Icon = style.Icon;
                              return (
                                <span
                                  style={{
                                    backgroundColor: style.bg,
                                    borderColor: style.border,
                                    color: style.text,
                                  }}
                                  className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold"
                                >
                                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>{style.label}</span>
                                </span>
                              );
                            })()}
                          </div>

                          {findings.length > 1 && (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  const prev =
                                    (activeIndex - 1 + findings.length) % findings.length;
                                  const item = findings[prev];
                                  if (item) selectFinding(item);
                                }}
                                className="inline-flex min-h-[48px] items-center gap-1 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-3.5 text-xs font-semibold text-[var(--ap-text)] transition-colors hover:border-[var(--ap-primary)]"
                              >
                                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                                <span>Prev</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const next = (activeIndex + 1) % findings.length;
                                  const item = findings[next];
                                  if (item) selectFinding(item);
                                }}
                                className="inline-flex min-h-[48px] items-center gap-1 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-3.5 text-xs font-semibold text-[var(--ap-text)] transition-colors hover:border-[var(--ap-primary)]"
                              >
                                <span>Next</span>
                                <ChevronRight className="h-4 w-4" aria-hidden="true" />
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="space-y-1">
                          <p className="text-base font-bold leading-snug text-[var(--ap-text)] sm:text-lg">
                            {activeFinding.description}
                          </p>
                          <p className="text-sm text-[var(--ap-text-secondary)]">
                            {activeFinding.impactReason}
                          </p>
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="p-8 text-center text-sm text-[var(--ap-text-muted)]">
                      No barrier frames recorded on this entrance route.
                    </div>
                  )}
                </div>
              )}

              {/* Interactive Barrier Timeline */}
              {findings.length > 0 && (
                <div className="ap-card space-y-3.5 p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[var(--ap-text)]">
                      Interactive barrier timeline
                    </h3>
                    <span className="text-xs text-[var(--ap-text-muted)]">
                      Select a timestamp to {hasPlayableVideo ? 'seek video' : 'inspect frame'}
                    </span>
                  </div>

                  {/* Proportional visual track */}
                  <div
                    aria-hidden="true"
                    className="relative h-2.5 w-full rounded-full bg-[var(--ap-surface-muted)]"
                  >
                    {findings.map((f) => {
                      const leftPct = Math.min(
                        96,
                        Math.max(4, Math.round((f.startSeconds / routeDurationSec) * 100)),
                      );
                      const isSelected = f.findingId === activeFinding?.findingId;
                      const style = IMPACT_STYLES[f.impactOnProfile];
                      return (
                        <span
                          key={`dot-${f.findingId}`}
                          style={{
                            left: `${leftPct}%`,
                            backgroundColor: isSelected ? 'var(--ap-primary)' : style.border,
                          }}
                          className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-transform ${
                            isSelected
                              ? 'h-4 w-4 ring-4 ring-[var(--ap-primary)]/25'
                              : 'h-3 w-3 opacity-80'
                          }`}
                        />
                      );
                    })}
                  </div>

                  <div
                    role="group"
                    aria-label="Barrier timeline markers"
                    className="flex flex-wrap gap-2"
                  >
                    {findings.map((finding, idx) => {
                      const style = IMPACT_STYLES[finding.impactOnProfile];
                      const Icon = style.Icon;
                      const isSelected = finding.findingId === activeFinding?.findingId;
                      return (
                        <button
                          key={finding.findingId}
                          ref={(el) => {
                            timelineRefs.current[idx] = el;
                          }}
                          type="button"
                          title={`${finding.start} — ${finding.description}`}
                          aria-pressed={isSelected}
                          aria-label={`Jump to ${finding.start}, ${style.label}: ${finding.description}`}
                          onClick={() => selectFinding(finding)}
                          onKeyDown={(e) => handleTimelineKeyDown(e, idx)}
                          style={{
                            backgroundColor: isSelected ? 'var(--ap-primary)' : style.bg,
                            borderColor: isSelected ? 'var(--ap-primary)' : style.border,
                            color: isSelected ? 'var(--ap-primary-fg)' : style.text,
                          }}
                          className={`inline-flex min-h-[48px] min-w-[88px] items-center justify-center gap-1.5 rounded-full border px-3.5 text-sm font-bold tabular-nums transition-all ${
                            isSelected
                              ? 'shadow-[var(--ap-shadow-sm)] ring-2 ring-[var(--ap-primary)]/25'
                              : 'hover:opacity-90'
                          }`}
                        >
                          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>{finding.start}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap gap-x-4 gap-y-1 pt-0.5 text-xs text-[var(--ap-text-muted)]">
                    {(['blocks', 'caution', 'informational'] as const).map((level) => {
                      const style = IMPACT_STYLES[level];
                      const Icon = style.Icon;
                      return (
                        <span key={level} className="inline-flex items-center gap-1 font-medium">
                          <Icon
                            className="h-3.5 w-3.5 shrink-0"
                            style={{ color: style.border }}
                            aria-hidden="true"
                          />
                          <span>{style.label}</span>
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Route Segment Progression */}
              {segments.length > 0 && (
                <section
                  aria-label="Route segments from drop-off to entrance"
                  className="ap-card space-y-2.5 p-4"
                >
                  <p className="text-xs font-bold uppercase tracking-wider text-[var(--ap-text-muted)]">
                    Last-100m route progression
                  </p>
                  <ol
                    className="grid gap-2"
                    style={{
                      gridTemplateColumns: `repeat(${Math.min(segments.length, 4)}, minmax(0, 1fr))`,
                    }}
                  >
                    {segments.slice(0, 4).map((seg, idx) => {
                      const isSegActive = idx === activeSegmentIndex;
                      return (
                        <li
                          key={`${seg.label}-${seg.start}`}
                          className={`rounded-2xl border px-2.5 py-2 text-center transition-colors ${
                            isSegActive
                              ? 'border-[var(--ap-primary)] bg-[var(--ap-primary-soft)] text-[var(--ap-primary)]'
                              : 'border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/60 text-[var(--ap-text-secondary)]'
                          }`}
                        >
                          <span className="block truncate text-xs font-bold capitalize">
                            {seg.label}
                          </span>
                          <span className="block text-[11px] font-semibold tabular-nums">
                            {seg.start}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                </section>
              )}
            </section>
          </div>

          {/* Right Column: Personal Verdict, Organised Findings, Positives & Unclear */}
          <div className="space-y-5 lg:col-span-5">
            <VerdictBanner verdict={data.verdict} compact />

            <section aria-labelledby="findings-heading" className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 id="findings-heading" className="text-xl font-bold tracking-tight">
                  Findings ({findings.length})
                </h2>
                <span className="text-xs font-medium text-[var(--ap-text-muted)]">
                  Click any item to inspect
                </span>
              </div>

              {findings.length === 0 ? (
                <StatusCard
                  icon={<CheckCircle2 className="h-8 w-8" />}
                  title="No barriers recorded"
                  description="No barriers were flagged along this entrance route."
                />
              ) : (
                <div className="space-y-3">
                  {findings.map((finding) => {
                    const isActive = finding.findingId === activeFinding?.findingId;
                    return (
                      <FindingRow
                        key={finding.findingId}
                        finding={finding}
                        isActive={isActive}
                        onSelect={(f) => selectFinding(f, { focusShowcase: true })}
                      />
                    );
                  })}
                </div>
              )}
            </section>

            {/* Positive Features */}
            {data.positives.length > 0 && (
              <section
                aria-labelledby="positives-heading"
                className="space-y-3 rounded-3xl border border-[var(--ap-usable-border)]/45 bg-[var(--ap-usable-bg)] p-5 text-[var(--ap-usable-text)]"
              >
                <h2 id="positives-heading" className="flex items-center gap-2 text-base font-bold">
                  <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
                  <span>Positive features ({data.positives.length})</span>
                </h2>
                <ul className="space-y-2.5">
                  {data.positives.map((pos, idx) => {
                    const meta = POSITIVE_META[pos.type];
                    const Icon = meta.Icon;
                    return (
                      <li
                        key={`${pos.type}-${pos.start}-${idx}`}
                        className="flex items-start gap-2.5 text-sm leading-relaxed"
                      >
                        <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <div className="min-w-0">
                          <span className="mr-2 rounded-full bg-[var(--ap-surface)] px-2 py-0.5 text-xs font-bold tabular-nums text-[var(--ap-text)] shadow-2xs">
                            {pos.start}
                          </span>
                          <span className="font-bold">{meta.label}: </span>
                          <span>{pos.description}</span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {/* Honest Uncertainty Section */}
            {data.unclear.length > 0 && (
              <section aria-labelledby="unclear-heading" className="ap-card space-y-2.5 p-5">
                <h2
                  id="unclear-heading"
                  className="flex items-center gap-2 text-base font-bold text-[var(--ap-text)]"
                >
                  <AlertCircle
                    className="h-5 w-5 shrink-0 text-[var(--ap-text-muted)]"
                    aria-hidden="true"
                  />
                  <span>What the video did not show</span>
                </h2>
                <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-[var(--ap-text-secondary)]">
                  {data.unclear.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </section>
            )}

            <DriverHandoffCard
              place={data.place}
              entrance={data.entrance}
              language={profile.language}
            />
            <AccessPulsePanel
              placeId={data.place.placeId}
              entrance={data.entrance}
              initialPulse={data.livePulse}
              onPulseUpdated={(lp) =>
                setData((prev) => (prev ? { ...prev, livePulse: lp } : prev))
              }
            />
          </div>
        </div>
      )}
    </div>
  );
}
