import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  Clock,
  FlaskConical,
  HelpCircle,
  Lock,
  Play,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  SYNTHETIC_BUILDING_TYPES,
  type ContributorVerdict,
  type SyntheticBuildingType,
  type SyntheticDemoEvaluationResponse,
  type SyntheticDemoMetadata,
} from '@accesspulse/shared';
import { getSyntheticDemo, listSyntheticDemos, simulateSyntheticReview } from '../lib/api';
import { useProfile } from '../lib/profile-context';
import { useAnnouncer } from '../lib/live-region';
import { PageHeader } from '../components/PageHeader';
import { BadgePill } from '../components/BadgePill';
import { ProfileQuickBar } from '../components/ProfileQuickBar';
import { VerdictBanner } from '../components/VerdictBanner';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { StatusCard } from '../components/StatusCard';

const BUILDING_LABELS: Record<SyntheticBuildingType, string> = {
  hospital: 'Hospital',
  mall: 'Mall',
  public_office: 'Public Office',
  railway_station: 'Railway',
  metro_station: 'Metro',
  college: 'College',
  garden: 'Garden',
  temple: 'Temple',
  shopping_complex: 'Shopping',
  public_building: 'Civic Building',
};

function parseMmSs(ts: string): number {
  const [m, s] = ts.split(':').map(Number);
  return (Number.isFinite(m) ? m! : 0) * 60 + (Number.isFinite(s) ? s! : 0);
}

export function SyntheticDemoLibraryPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { profile, switchPreset } = useProfile();
  const { announce } = useAnnouncer();

  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [demos, setDemos] = useState<SyntheticDemoMetadata[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [typeFilter, setTypeFilter] = useState<SyntheticBuildingType | 'all'>('all');
  const [activeId, setActiveId] = useState<string>(searchParams.get('scenario') ?? '');
  const [evaluation, setEvaluation] = useState<SyntheticDemoEvaluationResponse | null>(null);
  const [evalLoading, setEvalLoading] = useState(false);
  const [overrides, setOverrides] = useState<Record<string, ContributorVerdict>>({});

  const fromPlaceId = searchParams.get('fromPlace');

  const loadList = useCallback(async () => {
    setListLoading(true);
    setListError(null);
    try {
      const res = await listSyntheticDemos();
      setDemos(res.demos);
      setActiveId((prev) => {
        if (prev && res.demos.some((d) => d.scenarioId === prev)) return prev;
        return res.demos[0]?.scenarioId ?? '';
      });
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Could not load synthetic demo library.');
    } finally {
      setListLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    const param = searchParams.get('scenario');
    if (param && demos.some((d) => d.scenarioId === param)) {
      setActiveId(param);
    }
  }, [demos, searchParams]);

  const loadEvaluation = useCallback(
    async (scenarioId: string, nextOverrides: Record<string, ContributorVerdict>) => {
      if (!scenarioId) return;
      setEvalLoading(true);
      try {
        const overrideList = Object.entries(nextOverrides).map(([findingId, verdict]) => ({
          findingId,
          verdict,
        }));
        const res =
          overrideList.length > 0
            ? await simulateSyntheticReview(scenarioId, { profile, overrides: overrideList })
            : await getSyntheticDemo(scenarioId, profile);
        setEvaluation(res);
      } catch {
        setEvaluation(null);
      } finally {
        setEvalLoading(false);
      }
    },
    [profile],
  );

  useEffect(() => {
    if (!activeId) return;
    void loadEvaluation(activeId, overrides);
  }, [activeId, overrides, loadEvaluation]);

  const filteredDemos = useMemo(() => {
    if (typeFilter === 'all') return demos;
    return demos.filter((d) => d.buildingType === typeFilter);
  }, [demos, typeFilter]);

  const selectScenario = (scenarioId: string) => {
    setActiveId(scenarioId);
    setOverrides({});
    const next = new URLSearchParams(searchParams);
    next.set('scenario', scenarioId);
    setSearchParams(next, { replace: true });
    announce('Loaded simulated entrance scenario.');
  };

  const seekVideo = (ts: string) => {
    const sec = parseMmSs(ts);
    if (videoRef.current) {
      videoRef.current.currentTime = sec;
      void videoRef.current.play().catch(() => undefined);
    }
    announce(`Jumped to ${ts} in simulated walkthrough.`);
  };

  const setReviewDecision = (findingId: string, verdict: ContributorVerdict) => {
    setOverrides((prev) => ({ ...prev, [findingId]: verdict }));
    announce(`Simulated review marked as ${verdict}. Re-evaluating deterministic rules in memory.`);
  };

  return (
    <div className="space-y-6 pb-8">
      <PageHeader
        eyebrow="Synthetic Demo Library"
        eyebrowIcon={<FlaskConical className="h-3.5 w-3.5" />}
        title="Simulated Entrance Walkthroughs"
        subtitle="Explore 12 fictional Indian public-building walkthrough videos to inspect timestamped Gemini observations, human review cards, and deterministic rule evaluation — strictly isolated from real audits and verdicts."
        backTo={fromPlaceId ? `/places/${encodeURIComponent(fromPlaceId)}` : undefined}
        backLabel={fromPlaceId ? 'Back to real place' : undefined}
        metaBadges={
          <BadgePill
            tone="pulse"
            icon={<FlaskConical className="h-3 w-3" />}
            testId="synthetic-library-badge"
          >
            provenance: synthetic_demo
          </BadgePill>
        }
      />

      {/* Explicit Isolation Banner */}
      <div
        role="note"
        data-testid="synthetic-isolation-banner"
        className="flex items-start gap-3 rounded-2xl border border-[var(--ap-help-border)] bg-[var(--ap-help-bg)] p-4 text-xs font-semibold leading-relaxed text-[var(--ap-help-text)] sm:text-sm"
      >
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        <p>
          <strong>Simulation sandbox only:</strong> Every video, observation, and verdict on this
          page carries the immutable <code>synthetic_demo</code> provenance flag. Fictional scenarios
          are for software testing and evaluation only — they never enter the real audit database,
          never alter real destination verdicts, and cannot be published as verified evidence.
        </p>
      </div>

      {/* Building Type Filters */}
      <div
        className="flex flex-wrap gap-2"
        role="group"
        aria-label="Filter simulated scenarios by building type"
      >
        <button
          type="button"
          aria-pressed={typeFilter === 'all'}
          onClick={() => setTypeFilter('all')}
          className={`ap-btn-interactive inline-flex min-h-[48px] items-center rounded-full border px-4 text-xs font-bold ${
            typeFilter === 'all'
              ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
              : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)]'
          }`}
        >
          All ({demos.length})
        </button>

        {SYNTHETIC_BUILDING_TYPES.map((bt) => {
          const count = demos.filter((d) => d.buildingType === bt).length;
          if (count === 0) return null;
          const active = typeFilter === bt;
          return (
            <button
              key={bt}
              type="button"
              aria-pressed={active}
              onClick={() => setTypeFilter(bt)}
              className={`ap-btn-interactive inline-flex min-h-[48px] items-center rounded-full border px-3.5 text-xs font-bold ${
                active
                  ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                  : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)]'
              }`}
            >
              {BUILDING_LABELS[bt]} ({count})
            </button>
          );
        })}
      </div>

      {listLoading && <LoadingSkeleton variant="discover" label="Loading synthetic demo library…" />}

      {listError && (
        <StatusCard
          tone="error"
          title="Demo library unavailable"
          description={listError}
          onRetry={() => void loadList()}
        />
      )}

      {!listLoading && !listError && demos.length > 0 && (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          {/* Scenario Selector List */}
          <div className="space-y-3 lg:col-span-5">
            <h2 className="px-1 text-sm font-extrabold text-[var(--ap-text)]">
              Scenarios ({filteredDemos.length})
            </h2>
            <ul className="space-y-3">
              {filteredDemos.map((sc, idx) => {
                const selected = sc.scenarioId === activeId;
                return (
                  <li
                    key={sc.scenarioId}
                    className="ap-stagger-item"
                    style={{ ['--stagger-index' as string]: idx }}
                  >
                    <button
                      type="button"
                      data-testid={`synthetic-card-${sc.scenarioId}`}
                      aria-pressed={selected}
                      onClick={() => selectScenario(sc.scenarioId)}
                      className={`ap-card ap-card-interactive flex w-full flex-col overflow-hidden text-left sm:flex-row ${
                        selected
                          ? 'border-[var(--ap-primary)] bg-[var(--ap-primary-soft)]/45 ring-2 ring-[var(--ap-primary)]/20'
                          : ''
                      }`}
                    >
                      <div className="ap-img-zoom relative h-28 w-full shrink-0 bg-[var(--ap-surface-muted)] sm:h-auto sm:w-36">
                        <img
                          src={sc.thumbnailUrl}
                          alt={`Simulated preview: ${sc.fictionalPlaceTitle}`}
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                        <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-slate-950/80 px-2 py-0.5 text-[10px] font-bold text-white">
                          <Clock className="h-2.5 w-2.5" aria-hidden="true" />
                          {sc.durationSeconds}s
                        </span>
                      </div>

                      <div className="min-w-0 flex-1 space-y-1.5 p-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <BadgePill tone="pulse" icon={<FlaskConical className="h-2.5 w-2.5" />}>
                            synthetic_demo
                          </BadgePill>
                          <span className="text-[11px] font-bold text-[var(--ap-text-muted)]">
                            {sc.buildingTypeLabel}
                          </span>
                        </div>
                        <p className="text-sm font-extrabold leading-snug text-[var(--ap-text)]">
                          {sc.fictionalPlaceTitle}
                        </p>
                        <p className="line-clamp-2 text-xs text-[var(--ap-text-secondary)]">
                          {sc.intendedVisualConditions}
                        </p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Interactive Simulation Workbench */}
          <div className="space-y-5 lg:sticky lg:top-20 lg:col-span-7">
            {evaluation ? (
              <section
                aria-label="Simulated analysis workbench"
                data-testid="synthetic-workbench"
                className="ap-card space-y-5 p-4 sm:p-6"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <BadgePill tone="pulse" icon={<FlaskConical className="h-3 w-3" />}>
                      synthetic_demo · Simulation
                    </BadgePill>
                    <BadgePill tone="neutral">{evaluation.scenario.buildingTypeLabel}</BadgePill>
                    <span className="font-mono text-[11px] text-[var(--ap-text-muted)]">
                      {evaluation.scenario.scenarioId}
                    </span>
                  </div>
                  <h2 className="text-xl font-extrabold text-[var(--ap-text)]">
                    {evaluation.scenario.fictionalPlaceTitle}
                  </h2>
                  <p className="text-sm text-[var(--ap-text-secondary)]">
                    {evaluation.scenario.routeSummary}
                  </p>
                </div>

                {/* Video Player */}
                <div className="overflow-hidden rounded-2xl border border-[var(--ap-border-strong)] bg-slate-950">
                  <video
                    ref={videoRef}
                    key={evaluation.scenario.videoUrl}
                    src={evaluation.scenario.videoUrl}
                    poster={evaluation.scenario.thumbnailUrl}
                    controls
                    playsInline
                    preload="metadata"
                    className="aspect-video w-full"
                    aria-label={`Simulated walkthrough video: ${evaluation.scenario.fictionalPlaceTitle}`}
                  />
                </div>

                {/* Timestamp Jump Markers */}
                <div className="space-y-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-[var(--ap-text-muted)]">
                    Jump to timestamped feature
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {evaluation.scenario.timestamps.map((ts) => (
                      <button
                        key={`${ts.start}-${ts.feature}`}
                        type="button"
                        onClick={() => seekVideo(ts.start)}
                        className="ap-btn-interactive inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-bg-subtle)] px-3.5 text-xs font-bold text-[var(--ap-text)] hover:border-[var(--ap-primary)] hover:bg-[var(--ap-primary-soft)]"
                      >
                        <Play className="h-3 w-3 text-[var(--ap-primary)]" aria-hidden="true" />
                        <span className="tabular-nums text-[var(--ap-primary)]">{ts.start}</span>
                        <span>{ts.feature}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Profile Switcher & Live Simulated Rule Evaluation */}
                <div className="space-y-3 border-t border-[var(--ap-border)] pt-4">
                  <ProfileQuickBar
                    activePreset={profile.preset}
                    onSelect={switchPreset}
                    label="Evaluate deterministic rules as"
                    refreshing={evalLoading}
                  />

                  <VerdictBanner
                    verdict={evaluation.verdict}
                    title="Simulated Deterministic Evaluation (Not a real place)"
                    compact
                  />
                </div>

                {/* Interactive Gemini Observation Review Cards */}
                <div className="space-y-3 border-t border-[var(--ap-border)] pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Sparkles className="h-4 w-4 text-[var(--ap-primary)]" aria-hidden="true" />
                      <h3 className="text-sm font-extrabold text-[var(--ap-text)]">
                        Interactive Review Cards ({evaluation.observations.length})
                      </h3>
                    </div>
                    {Object.keys(overrides).length > 0 && (
                      <button
                        type="button"
                        onClick={() => setOverrides({})}
                        className="ap-btn-interactive inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-border)] bg-[var(--ap-surface)] px-3.5 text-xs font-bold text-[var(--ap-text)] hover:border-[var(--ap-primary)]"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Reset decisions</span>
                      </button>
                    )}
                  </div>

                  <ul className="space-y-3">
                    {evaluation.observations.map((obs) => (
                      <li
                        key={obs.findingId}
                        data-testid={`synthetic-obs-${obs.findingId}`}
                        className="space-y-3 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-bg-subtle)] p-4"
                      >
                        <div className="flex flex-wrap items-start gap-3">
                          <img
                            src={obs.frameUrl}
                            alt={`Simulated frame at ${obs.start}: ${obs.description}`}
                            className="h-16 w-24 shrink-0 rounded-xl border border-[var(--ap-border)] object-cover"
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => seekVideo(obs.start)}
                                className="inline-flex min-h-[48px] items-center rounded-full bg-[var(--ap-primary-soft)] px-3 text-xs font-bold tabular-nums text-[var(--ap-primary)]"
                              >
                                {obs.start}–{obs.end}
                              </button>
                              <BadgePill tone="neutral">{obs.type.replace(/_/g, ' ')}</BadgePill>
                              <BadgePill tone="pulse">synthetic_demo</BadgePill>
                            </div>
                            <p className="text-sm font-semibold text-[var(--ap-text)]">
                              {obs.description}
                            </p>
                            {obs.estimate && (
                              <p className="text-xs text-[var(--ap-text-muted)]">
                                Unverified visual estimate: {obs.estimate.value} ({obs.estimate.quantity}) — not measured.
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            aria-pressed={obs.contributorVerdict === 'confirmed'}
                            onClick={() => setReviewDecision(obs.findingId, 'confirmed')}
                            className={`ap-btn-interactive inline-flex min-h-[48px] items-center gap-1.5 rounded-full border px-4 text-xs font-bold ${
                              obs.contributorVerdict === 'confirmed'
                                ? 'border-[var(--ap-usable-border)] bg-[var(--ap-usable-bg)] text-[var(--ap-usable-text)]'
                                : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)]'
                            }`}
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Confirm barrier</span>
                          </button>

                          <button
                            type="button"
                            aria-pressed={obs.contributorVerdict === 'rejected'}
                            onClick={() => setReviewDecision(obs.findingId, 'rejected')}
                            className={`ap-btn-interactive inline-flex min-h-[48px] items-center gap-1.5 rounded-full border px-4 text-xs font-bold ${
                              obs.contributorVerdict === 'rejected'
                                ? 'border-[var(--ap-not-usable-border)] bg-[var(--ap-not-usable-bg)] text-[var(--ap-not-usable-text)]'
                                : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)]'
                            }`}
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Reject observation</span>
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>

                  {/* Locked Publish Notice */}
                  <div className="flex items-center gap-2.5 rounded-xl border border-[var(--ap-border-strong)] bg-[var(--ap-surface-muted)] px-4 py-3 text-xs font-semibold text-[var(--ap-text-secondary)]">
                    <Lock className="h-4 w-4 shrink-0 text-[var(--ap-text-muted)]" aria-hidden="true" />
                    <span>
                      Publish disabled — <code>synthetic_demo</code> simulations can never enter real
                      AccessPulse audits or alter real destination verdicts.
                    </span>
                  </div>
                </div>

                {/* Unobservable Properties */}
                <div className="space-y-2 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/55 p-4">
                  <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[var(--ap-text)]">
                    <HelpCircle className="h-4 w-4 text-[var(--ap-primary)]" aria-hidden="true" />
                    <span>Unobservable properties (must remain unknown)</span>
                  </div>
                  <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-[var(--ap-text-secondary)]">
                    {evaluation.scenario.unobservableProperties.map((prop) => (
                      <li key={prop}>{prop}</li>
                    ))}
                  </ul>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <Link
                    to="/capture"
                    className="ap-btn-interactive inline-flex min-h-[48px] items-center justify-center rounded-full bg-[var(--ap-primary)] px-5 text-xs font-bold text-[var(--ap-primary-fg)] hover:bg-[var(--ap-primary-hover)]"
                  >
                    Film a real walkthrough instead
                  </Link>
                </div>
              </section>
            ) : (
              <LoadingSkeleton variant="evidence" label="Loading simulated walkthrough…" />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
