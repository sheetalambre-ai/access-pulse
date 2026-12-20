import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  FileText,
  PlayCircle,
  Volume2,
  Square,
  ArrowLeft,
  MessageSquare,
  X,
  MapPin,
  ShieldCheck,
  Video,
  HandHelping,
  FlaskConical,
  Globe,
  ArrowUpRight,
} from 'lucide-react';
import {
  PROFILE_PRESETS,
  type LivePulseSummary,
  type PlaceSummaryResponse,
  type SyntheticDemoMetadata,
} from '@accesspulse/shared';
import { getPlaceSummary, matchSyntheticDemos } from '../lib/api';
import { useProfile } from '../lib/profile-context';
import { useI18n } from '../lib/i18n';
import { useAnnouncer } from '../lib/live-region';
import { useAccessibility } from '../lib/accessibility-context';
import { triggerVerdictHaptic } from '../lib/haptics';
import { VerdictBanner } from '../components/VerdictBanner';
import { BigButton } from '../components/BigButton';
import { CaptionedBanner } from '../components/CaptionedBanner';
import { StatusCard } from '../components/StatusCard';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { ProfileQuickBar } from '../components/ProfileQuickBar';
import { EntranceWayfindingMap } from '../components/EntranceWayfindingMap';
import { DriverHandoffCard } from '../components/DriverHandoffCard';
import { AccessPulsePanel, PULSE_STATUS_META } from '../components/AccessPulsePanel';
import { LatestAvailableInfoCard } from '../components/LatestAvailableInfoCard';
import { VisualAccessDiscoverySection } from '../components/VisualAccessDiscoverySection';
import { AssistanceRequestModal } from '../components/AssistanceRequestModal';
import { EditorialMetricBar, SculptedMetricRing } from '../components/PulseVisuals';
import { readVoicePrefs, speakWithFallback, stopSpeaking } from '../live';
import { VoiceAskPanel } from './VoiceAskPanel';
import { ASK_STRINGS } from './strings';

/**
 * Screen 3 — Place Detail
 * Responsive 2-column intelligent accessibility brief:
 * Personal verdict, Google Maps ground-truth comparison, profile switcher,
 * Entrance Directory, and sticky interactive Last-100m Wayfinding Map.
 */
function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 1024px)').matches
      : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(min-width: 1024px)');
    const onChange = (event: MediaQueryListEvent) => setIsDesktop(event.matches);
    setIsDesktop(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  return isDesktop;
}

export function PlaceDetailPage() {
  const { placeId = '' } = useParams();
  const isDesktop = useIsDesktop();
  const { profile, switchPreset } = useProfile();
  const { language, t } = useI18n();
  const { speechRate: prefSpeechRate } = useAccessibility();
  const { announce } = useAnnouncer();
  const copy = ASK_STRINGS[language];

  const [data, setData] = useState<PlaceSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [isSpeakingDetails, setIsSpeakingDetails] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [askSheetOpen, setAskSheetOpen] = useState(false);
  const [assistanceModalOpen, setAssistanceModalOpen] = useState(false);
  const [selectedEntranceId, setSelectedEntranceId] = useState<string | null>(null);
  const [evidenceTab, setEvidenceTab] = useState<'real' | 'external' | 'synthetic'>('real');
  const [matchedDemos, setMatchedDemos] = useState<SyntheticDemoMetadata[]>([]);

  const askTriggerRef = useRef<HTMLButtonElement | null>(null);
  const closeSheetRef = useRef<HTMLButtonElement | null>(null);
  const hasLoadedRef = useRef(false);

  useEffect(() => {
    hasLoadedRef.current = false;
    setSelectedEntranceId(null);
  }, [placeId]);

  useEffect(() => {
    return () => {
      stopSpeaking();
    };
  }, []);

  const fetchSummary = useCallback(async () => {
    if (!placeId) return;
    if (hasLoadedRef.current) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const res = await getPlaceSummary(placeId, profile);
      setData(res);
      setSelectedEntranceId((prev) =>
        prev && res.entrances.some((e) => e.entrance.entranceId === prev)
          ? prev
          : res.bestEntranceId ?? res.entrances[0]?.entrance.entranceId ?? null,
      );
      triggerVerdictHaptic(res.overallVerdict.status);
      const statusWord = copy.verdictLabels[res.overallVerdict.status];
      announce(
        `${res.place.name}: ${statusWord} — ${PROFILE_PRESETS[profile.preset].label}. ${res.overallVerdict.oneLineReason}`,
      );
      hasLoadedRef.current = true;
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.placeUnavailableDesc);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [placeId, profile, announce, copy.verdictLabels, copy.placeUnavailableDesc]);

  useEffect(() => {
    void fetchSummary();
  }, [fetchSummary]);

  useEffect(() => {
    if (!data?.place) return;
    let active = true;
    matchSyntheticDemos({
      ...(data.place.category ? { category: data.place.category } : {}),
      q: data.place.name,
      limit: 3,
    })
      .then((res) => {
        if (active) setMatchedDemos(res.matches);
      })
      .catch(() => {
        if (active) setMatchedDemos([]);
      });
    return () => {
      active = false;
    };
  }, [data?.place]);

  useEffect(() => {
    if (!askSheetOpen) return;
    closeSheetRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setAskSheetOpen(false);
        askTriggerRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [askSheetOpen]);

  const handlePulseUpdated = useCallback((entranceId: string, livePulse: LivePulseSummary) => {
    setData((prev) =>
      prev
        ? {
            ...prev,
            entrances: prev.entrances.map((card) =>
              card.entrance.entranceId === entranceId ? { ...card, livePulse } : card,
            ),
          }
        : prev,
    );
  }, []);

  const closeSheet = () => {
    setAskSheetOpen(false);
    window.requestAnimationFrame(() => askTriggerRef.current?.focus());
  };

  if (loading && !data) {
    return <LoadingSkeleton variant="place-detail" label={copy.loadingPlace} />;
  }

  if (error || !data) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-extrabold">{copy.placeUnavailableTitle}</h1>
        <StatusCard
          tone="error"
          title={copy.placeUnavailableTitle}
          description={error ?? copy.placeUnavailableDesc}
          onRetry={() => void fetchSummary()}
        />
      </div>
    );
  }

  const mapsWheelchair = data.googleMapsBaseline.wheelchairAccessibleEntrance;
  const mapsLine =
    mapsWheelchair === true
      ? copy.mapsWheelchairYes
      : mapsWheelchair === false
        ? copy.mapsWheelchairNo
        : copy.mapsWheelchairUnknown;

  const captureUrl = `/capture?placeId=${encodeURIComponent(data.place.placeId)}&placeName=${encodeURIComponent(data.place.name)}&address=${encodeURIComponent(data.place.formattedAddress)}`;
  const selectedEntranceCard =
    data.entrances.find((e) => e.entrance.entranceId === selectedEntranceId) ??
    data.entrances[0] ??
    null;
  const hasVerifiedAudit = data.entrances.some((e) => Boolean(e.auditId));

  const handleHearDetails = async () => {
    if (isSpeakingDetails || isLoadingAudio) {
      stopSpeaking();
      setIsSpeakingDetails(false);
      setIsLoadingAudio(false);
      return;
    }
    const statusWord = copy.verdictLabels[data.overallVerdict.status];
    const spokenText = copy.hearDetailsTemplate(
      data.place.name,
      statusWord,
      data.overallVerdict.oneLineReason,
      mapsLine,
    );
    const speechRate = Number.isFinite(prefSpeechRate) ? prefSpeechRate : readVoicePrefs().speechRate;
    setIsLoadingAudio(true);
    try {
      await speakWithFallback({
        text: spokenText,
        language,
        speechRate,
        onCaption: (text) => {
          setCaption(text);
        },
        onStateChange: (s) => {
          if (s === 'speaking') {
            setIsSpeakingDetails(true);
          } else {
            setIsSpeakingDetails(false);
            setIsLoadingAudio(false);
          }
        },
      });
    } finally {
      setIsLoadingAudio(false);
    }
  };

  return (
    <div className="space-y-6 pb-6">
      {/* Top Breadcrumb + Place Hero */}
      <div className="space-y-3">
        <Link
          to="/"
          className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-[var(--ap-primary)] transition-colors hover:bg-[var(--ap-primary-soft)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{copy.backToPlaces}</span>
        </Link>

        <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-1.5">
            {data.place.category && (
              <p className="inline-block rounded-full bg-[var(--ap-primary-soft)] px-3 py-0.5 text-xs font-bold uppercase tracking-wider text-[var(--ap-primary)]">
                {data.place.category}
              </p>
            )}
            <h1 className="text-2xl font-extrabold leading-tight tracking-tight text-[var(--ap-text)] sm:text-3xl lg:text-4xl">
              {data.place.name}
            </h1>
            <p className="flex items-center gap-1.5 text-sm text-[var(--ap-text-secondary)] sm:text-base">
              <MapPin className="h-4 w-4 shrink-0 text-[var(--ap-text-muted)]" aria-hidden="true" />
              <span>{data.place.formattedAddress}</span>
            </p>
          </div>

          <Link
            to={captureUrl}
            className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 self-start rounded-full border border-[var(--ap-primary)]/35 bg-[var(--ap-primary-soft)] px-4 text-sm font-bold text-[var(--ap-primary)] transition-colors hover:bg-[var(--ap-primary)] hover:text-[var(--ap-primary-fg)] lg:self-auto"
          >
            <Video className="h-4 w-4" aria-hidden="true" />
            <span>+ Film entrance</span>
          </Link>
        </header>

        {/* Ground-Truth Comparison Strip */}
        <div className="flex flex-col gap-2 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface)]/85 px-4 py-3 text-sm shadow-[var(--ap-shadow-xs)] sm:flex-row sm:flex-wrap sm:items-center sm:gap-6">
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 shrink-0 text-[var(--ap-text-muted)]" aria-hidden="true" />
            <p className="font-semibold text-[var(--ap-text)]">
              {t('googleMapsSays')}:{' '}
              <span className="font-normal text-[var(--ap-text-secondary)]">{mapsLine}</span>
            </p>
          </div>
          <span
            aria-hidden="true"
            className="hidden h-4 w-px bg-[var(--ap-border-strong)] sm:inline-block"
          />
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--ap-primary)]" aria-hidden="true" />
            <p className="font-semibold text-[var(--ap-text)]">
              AccessPulse:{' '}
              <span className="font-normal text-[var(--ap-text-secondary)]">
                {data.entrances.length} gate(s) mapped with timestamped video proof
              </span>
            </p>
          </div>
        </div>
      </div>

      {/* Instant Profile Switcher */}
      <ProfileQuickBar
        activePreset={profile.preset}
        onSelect={switchPreset}
        label={copy.tryAnotherProfile}
        refreshing={refreshing}
      />

      {/* Sculpted Entrance Readiness Telemetry Bar (hidden in Simplified mode) */}
      {data.entrances.length > 0 && (() => {
        const usableGates = data.entrances.filter(
          (e) => e.verdict.status === 'usable' || e.verdict.status === 'usable_with_help',
        ).length;
        const totalPositives = data.entrances.reduce((sum, e) => sum + e.positiveCount, 0);
        const totalBarriers = data.entrances.reduce((sum, e) => sum + e.findingCount, 0);
        const totalPulses = data.entrances.reduce(
          (sum, e) => sum + (e.livePulse?.activeCount ?? 0),
          0,
        );
        const metricMax = Math.max(1, totalPositives + totalBarriers);
        return (
          <section
            aria-label="Entrance readiness overview"
            className="ap-secondary-detail ap-card grid grid-cols-1 items-center gap-5 p-4 sm:grid-cols-12 sm:p-5"
          >
            <div className="flex items-center justify-around gap-4 sm:col-span-5">
              <SculptedMetricRing
                value={usableGates}
                max={data.entrances.length}
                displayValue={`${usableGates}/${data.entrances.length}`}
                label="Accessible gates"
                sublabel="For your profile"
                tone={usableGates > 0 ? 'teal' : 'danger'}
                size="sm"
              />
              <SculptedMetricRing
                value={totalPulses}
                max={Math.max(3, totalPulses)}
                label="Live Pulse"
                sublabel="Last 6 hours"
                tone={totalPulses > 0 ? 'usable' : 'charcoal'}
                size="sm"
              />
            </div>
            <div className="space-y-2.5 sm:col-span-7">
              <EditorialMetricBar
                label="Verified positive features (ramps, handrails, lifts)"
                count={totalPositives}
                total={metricMax}
                tone="teal"
              />
              <EditorialMetricBar
                label="Documented barriers across mapped gates"
                count={totalBarriers}
                total={metricMax}
                tone="charcoal"
              />
            </div>
          </section>
        );
      })()}

      {/* Responsive 2-Column Workspace */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-8">
        {/* Left Column: Personal Verdict, Conversational Actions & Entrances */}
        <div className="space-y-6 lg:col-span-7">
          <VerdictBanner
            verdict={data.overallVerdict}
            title={copy.bestEntranceFor(PROFILE_PRESETS[profile.preset].label)}
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <BigButton
              variant="secondary"
              fullWidth
              aria-busy={isLoadingAudio}
              icon={
                isSpeakingDetails ? (
                  <Square className="h-4 w-4" />
                ) : (
                  <Volume2 className="h-5 w-5 text-[var(--ap-primary)]" />
                )
              }
              onClick={() => void handleHearDetails()}
            >
              {isLoadingAudio && !isSpeakingDetails
                ? 'Loading audio…'
                : isSpeakingDetails
                  ? copy.stopReadingBtn
                  : t('hearDetails')}
            </BigButton>

            <button
              ref={askTriggerRef}
              type="button"
              onClick={() => {
                stopSpeaking();
                setIsSpeakingDetails(false);
                setAskSheetOpen(true);
              }}
              className="inline-flex min-h-[52px] w-full items-center justify-center gap-2.5 rounded-full bg-[var(--ap-primary)] px-5 py-3 text-base font-bold leading-tight text-[var(--ap-primary-fg)] shadow-[var(--ap-shadow-sm)] transition-all hover:bg-[var(--ap-primary-hover)] active:scale-[0.99]"
            >
              <MessageSquare className="h-5 w-5" aria-hidden="true" />
              <span>{t('askQuestion')}</span>
            </button>
          </div>

          <CaptionedBanner text={caption} />

          {/* Mobile Map Placement (mounted once below lg so mobile users see wayfinding above entrances) */}
          {!isDesktop && data.entrances.length > 0 && (
            <EntranceWayfindingMap
              place={data.place}
              entrances={data.entrances}
              bestEntranceId={data.bestEntranceId}
              selectedEntranceId={selectedEntranceId}
              onSelectEntrance={setSelectedEntranceId}
            />
          )}

          {/* 3-Way Evidence Source Switcher */}
          <div
            role="tablist"
            aria-label="Evidence source view"
            data-testid="evidence-source-switcher"
            className="flex flex-wrap gap-2 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/60 p-1.5"
          >
            {(
              [
                {
                  id: 'real' as const,
                  label: 'Real-world evidence',
                  testId: 'tab-real-evidence',
                  Icon: ShieldCheck,
                },
                {
                  id: 'external' as const,
                  label: 'External information',
                  testId: 'tab-external-info',
                  Icon: Globe,
                },
                {
                  id: 'synthetic' as const,
                  label: 'Synthetic demonstrations',
                  testId: 'tab-synthetic-demos',
                  Icon: FlaskConical,
                },
              ]
            ).map(({ id, label, testId, Icon }) => {
              const active = evidenceTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={testId}
                  onClick={() => setEvidenceTab(id)}
                  className={`ap-btn-interactive inline-flex min-h-[48px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-bold sm:text-sm ${
                    active
                      ? 'bg-[var(--ap-surface)] text-[var(--ap-primary)] shadow-[var(--ap-shadow-xs)]'
                      : 'text-[var(--ap-text-secondary)] hover:text-[var(--ap-text)]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {/* Synthetic Demonstrations Tab Panel */}
          {evidenceTab === 'synthetic' && (
            <section
              role="tabpanel"
              data-testid="synthetic-demos-panel"
              aria-label="Simulated entrance demonstrations"
              className="ap-card space-y-4 border-[var(--ap-help-border)]/70 p-4 sm:p-5"
            >
              <div className="space-y-1">
                <p className="inline-flex items-center gap-1.5 rounded-full border border-[var(--ap-help-border)] bg-[var(--ap-help-bg)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--ap-help-text)]">
                  <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>provenance: synthetic_demo · Fictional simulations</span>
                </p>
                <h2 className="text-lg font-extrabold text-[var(--ap-text)]">
                  Explore a similar simulated entrance
                </h2>
                <p className="text-xs leading-relaxed text-[var(--ap-text-secondary)]">
                  These fictional AI-generated walkthroughs match the building type for{' '}
                  <strong>{data.place.name}</strong>. They demonstrate how AccessPulse evaluates
                  video evidence and <strong>never</strong> represent or alter real destination verdicts.
                </p>
              </div>

              {matchedDemos.length === 0 ? (
                <Link
                  to="/demos"
                  className="ap-btn-interactive inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[var(--ap-primary)] px-5 text-xs font-bold text-[var(--ap-primary-fg)]"
                >
                  <span>Browse all 12 simulated scenarios</span>
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              ) : (
                <ul className="space-y-3">
                  {matchedDemos.map((demo) => (
                    <li
                      key={demo.scenarioId}
                      className="flex flex-col gap-3 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-bg-subtle)] p-3.5 sm:flex-row sm:items-center"
                    >
                      <img
                        src={demo.thumbnailUrl}
                        alt={`Simulated preview: ${demo.fictionalPlaceTitle}`}
                        className="h-20 w-full shrink-0 rounded-xl object-cover sm:w-32"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-sm font-extrabold text-[var(--ap-text)]">
                          {demo.fictionalPlaceTitle}
                        </p>
                        <p className="line-clamp-2 text-xs text-[var(--ap-text-secondary)]">
                          {demo.intendedVisualConditions}
                        </p>
                      </div>
                      <Link
                        to={`/demos?scenario=${encodeURIComponent(demo.scenarioId)}&fromPlace=${encodeURIComponent(data.place.placeId)}`}
                        className="ap-btn-interactive inline-flex min-h-[48px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--ap-primary)] px-4 text-xs font-bold text-[var(--ap-primary-fg)] hover:bg-[var(--ap-primary-hover)]"
                      >
                        <span>Explore simulation</span>
                        <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {/* External Information Tab Panel */}
          {evidenceTab === 'external' && (
            <div role="tabpanel" className="space-y-4">
              {data.latestInfo && (
                <LatestAvailableInfoCard
                  latestInfo={data.latestInfo}
                  captureUrl={captureUrl}
                  onAskCamera={() => setAskSheetOpen(true)}
                />
              )}
              <VisualAccessDiscoverySection
                place={data.place}
                hasVerifiedAudit={hasVerifiedAudit}
                captureUrl={captureUrl}
                profile={profile}
                language={language}
              />
            </div>
          )}

          {/* Entrances Directory (Real-world evidence tab) */}
          {evidenceTab === 'real' && (
          <section aria-labelledby="entrances-heading" className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 id="entrances-heading" className="text-xl font-bold tracking-tight">
                {copy.entrancesHeading}
              </h2>
              <span className="text-xs font-semibold text-[var(--ap-text-muted)]">
                {data.entrances.length} {data.entrances.length === 1 ? 'gate' : 'gates'}
              </span>
            </div>

            {data.entrances.length === 0 ? (
              <div className="space-y-4">
                {matchedDemos[0] && (
                  <div
                    data-testid="explore-simulated-cta"
                    className="flex flex-col gap-3 rounded-2xl border border-[var(--ap-help-border)] bg-[var(--ap-help-bg)]/80 p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="space-y-1">
                      <p className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[var(--ap-help-text)]">
                        <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>No verified entrance audit available</span>
                      </p>
                      <p className="text-xs leading-relaxed text-[var(--ap-text)]">
                        Want to preview how a similar{' '}
                        <strong>{matchedDemos[0].buildingTypeLabel.toLowerCase()}</strong> entrance
                        is evaluated? Explore a clearly labelled fictional simulation.
                      </p>
                    </div>
                    <Link
                      to={`/demos?scenario=${encodeURIComponent(matchedDemos[0].scenarioId)}&fromPlace=${encodeURIComponent(data.place.placeId)}`}
                      data-testid="explore-simulated-entrance-link"
                      className="ap-btn-interactive inline-flex min-h-[48px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--ap-primary)] px-4 text-xs font-bold text-[var(--ap-primary-fg)] hover:bg-[var(--ap-primary-hover)]"
                    >
                      <FlaskConical className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Explore a similar simulated entrance</span>
                    </Link>
                  </div>
                )}
                {data.latestInfo && (
                  <LatestAvailableInfoCard
                    latestInfo={data.latestInfo}
                    captureUrl={captureUrl}
                    onAskCamera={() => setAskSheetOpen(true)}
                  />
                )}
                <div
                  data-testid="unverified-place-baseline"
                  className="ap-card space-y-3 border-[var(--ap-border)] p-4 sm:p-5"
                >
                  <p className="text-xs font-extrabold uppercase tracking-wider text-[var(--ap-text-muted)]">
                    Google Places Attributes (Supplementary · Unverified Route)
                  </p>
                  <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    {(
                      [
                        ['Entrance', data.googleMapsBaseline.wheelchairAccessibleEntrance],
                        ['Parking', data.googleMapsBaseline.wheelchairAccessibleParking],
                        ['Restroom', data.googleMapsBaseline.wheelchairAccessibleRestroom],
                        ['Seating', data.googleMapsBaseline.wheelchairAccessibleSeating],
                      ] as const
                    ).map(([label, val]) => (
                      <div
                        key={label}
                        className={`rounded-2xl border p-3 ${
                          val === true
                            ? 'border-[var(--ap-usable-border)]/60 bg-[var(--ap-usable-bg)] text-[var(--ap-usable-text)]'
                            : val === false
                              ? 'border-[var(--ap-not-usable-border)]/60 bg-[var(--ap-not-usable-bg)] text-[var(--ap-not-usable-text)]'
                              : 'border-[var(--ap-border)] bg-[var(--ap-surface-muted)] text-[var(--ap-text-muted)]'
                        }`}
                      >
                        <dt className="text-[11px] font-bold uppercase tracking-wider">{label}</dt>
                        <dd className="mt-0.5 text-sm font-extrabold">
                          {val === true ? 'Listed' : val === false ? 'Not listed' : 'Unknown'}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <button
                    type="button"
                    data-testid="place-request-verification-btn"
                    onClick={() => setAssistanceModalOpen(true)}
                    className="mt-2 inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[var(--ap-primary)] bg-[var(--ap-primary-soft)] px-4 text-xs font-bold text-[var(--ap-primary)] transition-colors hover:bg-[var(--ap-primary)] hover:text-[var(--ap-primary-fg)]"
                  >
                    <HandHelping className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Request verification for this place</span>
                  </button>
                </div>
                <VisualAccessDiscoverySection
                  place={data.place}
                  hasVerifiedAudit={hasVerifiedAudit}
                  captureUrl={captureUrl}
                  profile={profile}
                  language={language}
                />
              </div>
            ) : (
              <div className="space-y-4">
                {data.latestInfo && (
                  <LatestAvailableInfoCard
                    latestInfo={data.latestInfo}
                    captureUrl={captureUrl}
                    compact={!data.latestInfo.conflictNotice}
                  />
                )}
                {data.entrances.map((card) => {
                  const isSelected = card.entrance.entranceId === selectedEntranceId;
                  return (
                    <article
                      key={card.entrance.entranceId}
                      onClick={() => setSelectedEntranceId(card.entrance.entranceId)}
                      className={`ap-card space-y-4 p-4 sm:p-5 ${
                        isSelected
                          ? 'border-[var(--ap-primary)] ring-2 ring-[var(--ap-primary)]/20'
                          : ''
                      }`}
                    >
                      <VerdictBanner verdict={card.verdict} title={card.entrance.label} compact />

                      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--ap-text-secondary)]">
                        <span className="rounded-full bg-[var(--ap-surface-muted)] px-3 py-1 capitalize">
                          Arrival: {card.entrance.arrivalMode}
                        </span>
                        <span>{card.findingCount} finding(s)</span>
                        <span aria-hidden="true">·</span>
                        <span>{card.positiveCount} positive(s)</span>
                        {card.livePulse &&
                          card.livePulse.activeCount > 0 &&
                          card.livePulse.consensusStatus &&
                          (() => {
                            const pulseMeta = PULSE_STATUS_META[card.livePulse.consensusStatus];
                            const PulseIcon = pulseMeta.Icon;
                            return (
                              <span
                                data-testid="entrance-live-pulse-badge"
                                style={{
                                  backgroundColor: pulseMeta.bg,
                                  borderColor: pulseMeta.border,
                                  color: pulseMeta.text,
                                }}
                                className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold"
                              >
                                <PulseIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>Live: {pulseMeta.badgeLabel}</span>
                              </span>
                            );
                          })()}
                      </div>

                      {card.topFindings.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {card.topFindings.slice(0, 2).map((f) => (
                            <Link
                              key={f.findingId}
                              to={`/evidence/${card.entrance.entranceId}?finding=${encodeURIComponent(f.findingId)}`}
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex min-h-[48px] max-w-full items-center gap-2 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/60 px-3.5 py-2 text-xs font-semibold text-[var(--ap-text)] transition-colors hover:border-[var(--ap-primary)] hover:bg-[var(--ap-primary-soft)]/50"
                            >
                              <span className="shrink-0 rounded-md bg-[var(--ap-surface)] px-2 py-0.5 font-bold tabular-nums text-[var(--ap-primary)] shadow-[var(--ap-shadow-xs)]">
                                {f.start}
                              </span>
                              <span className="truncate">{f.description}</span>
                            </Link>
                          ))}
                        </div>
                      )}

                      <div
                        className={`grid gap-2.5 pt-1 ${
                          card.auditId ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
                        }`}
                      >
                        <Link
                          to={`/evidence/${card.entrance.entranceId}`}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-sm font-semibold text-[var(--ap-text)] transition-colors hover:border-[var(--ap-primary)] hover:bg-[var(--ap-primary-soft)]/40"
                        >
                          <PlayCircle
                            className="h-4 w-4 shrink-0 text-[var(--ap-primary)]"
                            aria-hidden="true"
                          />
                          <span>{t('showRouteVideo')}</span>
                        </Link>
                        {card.auditId && (
                          <Link
                            to={`/report/${card.auditId}`}
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-sm font-semibold text-[var(--ap-text)] transition-colors hover:border-[var(--ap-primary)] hover:bg-[var(--ap-primary-soft)]/40"
                          >
                            <FileText
                              className="h-4 w-4 shrink-0 text-[var(--ap-primary)]"
                              aria-hidden="true"
                            />
                            <span>{t('viewReport')}</span>
                          </Link>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
          )}

          {evidenceTab === 'real' && data.entrances.length > 0 && (
            <VisualAccessDiscoverySection
              place={data.place}
              hasVerifiedAudit={hasVerifiedAudit}
              captureUrl={captureUrl}
              profile={profile}
              language={language}
            />
          )}
        </div>

        {/* Right Column (Desktop Sticky Wayfinding Map & Driver Handoff Card) */}
        {selectedEntranceCard && (
          <div className="space-y-5 lg:sticky lg:top-24 lg:col-span-5">
            {isDesktop && data.entrances.length > 0 && (
              <EntranceWayfindingMap
                place={data.place}
                entrances={data.entrances}
                bestEntranceId={data.bestEntranceId}
                selectedEntranceId={selectedEntranceId}
                onSelectEntrance={setSelectedEntranceId}
                fallbackDropOffPoint={data.latestInfo?.recommendedDropOffPoint}
                dropOffSourceType={data.latestInfo?.dropOffSourceType}
              />
            )}
            <DriverHandoffCard
              place={data.place}
              entrance={selectedEntranceCard.entrance}
              language={language}
              dropOffPointFallback={data.latestInfo?.recommendedDropOffPoint}
              dropOffSourceType={data.latestInfo?.dropOffSourceType}
            />
            <AccessPulsePanel
              placeId={data.place.placeId}
              entrance={selectedEntranceCard.entrance}
              initialPulse={selectedEntranceCard.livePulse}
              onPulseUpdated={(livePulse) =>
                handlePulseUpdated(selectedEntranceCard.entrance.entranceId, livePulse)
              }
            />
          </div>
        )}
      </div>

      {/* Contextual Conversational Ask Modal */}
      {askSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-3 backdrop-blur-sm sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ask-sheet-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeSheet();
          }}
        >
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-[var(--ap-border)] bg-[var(--ap-bg)] p-6 shadow-2xl">
            <div className="mb-4 flex items-start justify-between gap-3">
              <h2
                id="ask-sheet-title"
                className="text-lg font-bold leading-snug text-[var(--ap-text)] sm:text-xl"
              >
                {copy.askSheetTitle(data.place.name)}
              </h2>
              <button
                ref={closeSheetRef}
                type="button"
                aria-label={copy.askSheetClose}
                onClick={closeSheet}
                className="flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] transition-colors hover:bg-[var(--ap-surface-muted)]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <VoiceAskPanel placeId={data.place.placeId} compact onCitedPlace={closeSheet} />
          </div>
        </div>
      )}

      <AssistanceRequestModal
        open={assistanceModalOpen}
        onClose={() => setAssistanceModalOpen(false)}
        place={{
          placeId: data.place.placeId,
          name: data.place.name,
          formattedAddress: data.place.formattedAddress,
          location: data.place.location,
        }}
        profilePreset={profile.preset}
        language={language}
      />
    </div>
  );
}
