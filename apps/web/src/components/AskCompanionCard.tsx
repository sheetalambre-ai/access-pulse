import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  CarFront,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  ExternalLink,
  HelpCircle,
  Info,
  Loader2,
  MapPin,
  MessageSquarePlus,
  Navigation,
  PlayCircle,
  ShieldAlert,
  ShieldCheck,
  Square,
  Video,
  Volume2,
} from 'lucide-react';
import {
  PROFILE_PRESETS,
  type AskCompanionPayload,
  type AskDataCoverage,
  type EntranceSummaryCard,
  type LanguageCode,
  type PulseStatus,
} from '@accesspulse/shared';
import { submitEntrancePulse, submitPlacePulse } from '../lib/api';
import { useAnnouncer } from '../lib/live-region';
import { useAccessibility } from '../lib/accessibility-context';
import { speakWithFallback, stopSpeaking } from '../live';
import { EntranceWayfindingMap } from './EntranceWayfindingMap';
import { LatestAvailableInfoCard } from './LatestAvailableInfoCard';
import { VerdictBanner } from './VerdictBanner';

type ActivePanel = 'none' | 'map' | 'driver' | 'questions' | 'latest' | 'pulse';

const COVERAGE_META: Record<
  AskDataCoverage,
  { label: string; bg: string; border: string; text: string }
> = {
  verified: {
    label: 'Verified route video',
    bg: 'var(--ap-usable-bg)',
    border: 'var(--ap-usable-border)',
    text: 'var(--ap-usable-text)',
  },
  incomplete_verified: {
    label: 'Verified · Some details missing',
    bg: 'var(--ap-help-bg)',
    border: 'var(--ap-help-border)',
    text: 'var(--ap-help-text)',
  },
  stale_verified: {
    label: 'Older audit · Re-confirm',
    bg: 'var(--ap-help-bg)',
    border: 'var(--ap-help-border)',
    text: 'var(--ap-help-text)',
  },
  community_only: {
    label: 'Community Pulse only · Unverified route',
    bg: 'var(--ap-help-bg)',
    border: 'var(--ap-help-border)',
    text: 'var(--ap-help-text)',
  },
  external_only: {
    label: 'No verified entrance audit available · External info only',
    bg: 'var(--ap-primary-soft)',
    border: 'var(--ap-primary-border)',
    text: 'var(--ap-primary)',
  },
  unavailable: {
    label: 'No verified route yet',
    bg: 'var(--ap-unknown-bg)',
    border: 'var(--ap-unknown-border)',
    text: 'var(--ap-unknown-text)',
  },
};

const PULSE_CHOICES: ReadonlyArray<{ status: PulseStatus; label: string }> = [
  { status: 'clear', label: 'Clear right now' },
  { status: 'blocked_temporarily', label: 'Temporarily blocked' },
  { status: 'hazard_new', label: 'New hazard' },
  { status: 'lift_out', label: 'Lift out' },
];

/**
 * Defensively splits any semicolon-joined legacy items and normalizes double punctuation
 * (e.g. `".; "` or `".."`) so every bullet renders cleanly and scannably.
 */
function cleanBulletItems(items: string[]): string[] {
  const out: string[] = [];
  for (const raw of items) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const prefixMatch = /^(Not visible in (?:recorded )?video:\s*)(.+)$/i.exec(trimmed);
    if (prefixMatch && prefixMatch[2]!.includes(';')) {
      const parts = prefixMatch[2]!
        .split(/\s*;\s*/)
        .map((p) => p.trim().replace(/\.+$/, ''))
        .filter(Boolean);
      for (const part of parts) {
        out.push(`Not visible in video: ${part}.`);
      }
      continue;
    }
    out.push(trimmed.replace(/\.{2,}$/g, '.').replace(/\.\s*;/g, ';'));
  }
  return out;
}

const DRIVER_LANGS: ReadonlyArray<{ code: LanguageCode; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'mr', label: 'मराठी' },
];

function copyText(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => false);
  }
  return Promise.resolve(false);
}

export interface AskCompanionCardProps {
  companion: AskCompanionPayload;
  language: LanguageCode;
  onNavigate?: () => void;
}

export function AskCompanionCard({
  companion,
  language,
  onNavigate,
}: AskCompanionCardProps) {
  const { announce } = useAnnouncer();
  const { speechRate } = useAccessibility();

  // Default to no panel open for clean density, except open Questions automatically when no place matched
  const [activePanel, setActivePanel] = useState<ActivePanel>(() =>
    companion.place ? 'none' : 'questions',
  );
  const [selectedEntranceId, setSelectedEntranceId] = useState<string | null>(
    companion.bestEntranceId ?? companion.entrances[0]?.entrance.entranceId ?? null,
  );
  const [driverLang, setDriverLang] = useState<LanguageCode>(language);
  const [speakingKind, setSpeakingKind] = useState<'none' | 'driver' | 'questions'>('none');
  const [copiedKey, setCopiedKey] = useState<'none' | 'driver' | 'questions'>('none');

  // Live Pulse reporting state
  const [pulseStatus, setPulseStatus] = useState<PulseStatus>('clear');
  const [pulseNote, setPulseNote] = useState('');
  const [pulseSubmitting, setPulseSubmitting] = useState(false);
  const [pulseMessage, setPulseMessage] = useState<string | null>(null);
  const [pulseError, setPulseError] = useState<string | null>(null);

  const coverage = COVERAGE_META[companion.dataCoverage];
  const profileLabel = PROFILE_PRESETS[companion.effectiveProfilePreset].label;

  // Adapt unverified Google Places / building pins into EntranceSummaryCard entries strictly marked `unknown`
  const mapEntrances: EntranceSummaryCard[] = useMemo(() => {
    if (companion.entrances.length > 0) return companion.entrances;
    if (!companion.place) return [];
    const fallbackPoints = companion.possiblePoints.filter((p) => p.kind !== 'verified_entrance');
    return fallbackPoints.map((pt) => ({
      entrance: {
        entranceId: pt.id,
        placeId: companion.place!.placeId,
        label: pt.label,
        arrivalMode: 'auto',
        location: pt.location,
        entranceVerified: false,
      },
      verdict: {
        status: 'unknown',
        oneLineReason: pt.note,
        decidingFindings: [],
        isStale: false,
        daysSinceChecked: null,
        checkedAt: null,
      },
      findingCount: 0,
      positiveCount: 0,
      topFindings: [],
      hasVideo: false,
    }));
  }, [companion.entrances, companion.place, companion.possiblePoints]);

  const togglePanel = (panel: ActivePanel) => {
    setActivePanel((prev) => (prev === panel ? 'none' : panel));
  };

  const handleSpeakText = async (text: string, lang: LanguageCode, kind: 'driver' | 'questions') => {
    if (speakingKind === kind) {
      stopSpeaking();
      setSpeakingKind('none');
      return;
    }
    setSpeakingKind(kind);
    try {
      await speakWithFallback({
        text,
        language: lang,
        speechRate,
        onStateChange: (s) => {
          if (s === 'idle') setSpeakingKind('none');
        },
      });
    } finally {
      setSpeakingKind('none');
    }
  };

  const handleCopy = async (text: string, key: 'driver' | 'questions') => {
    const ok = await copyText(text);
    if (ok) {
      setCopiedKey(key);
      announce(key === 'driver' ? 'Driver instructions copied.' : 'Facility questions copied.');
      window.setTimeout(() => setCopiedKey('none'), 2200);
    }
  };

  const handleSubmitPulse = async () => {
    if (!companion.place || pulseSubmitting) return;
    setPulseSubmitting(true);
    setPulseError(null);
    setPulseMessage(null);
    try {
      const existingEntrance = companion.entrances[0]?.entrance;
      if (existingEntrance) {
        await submitEntrancePulse(companion.place.placeId, existingEntrance.entranceId, {
          status: pulseStatus,
          ...(pulseNote.trim() ? { note: pulseNote.trim() } : {}),
        });
      } else {
        await submitPlacePulse(companion.place.placeId, {
          status: pulseStatus,
          ...(pulseNote.trim() ? { note: pulseNote.trim() } : {}),
          place: {
            name: companion.place.name,
            formattedAddress: companion.place.formattedAddress,
            location: companion.place.location,
            ...(companion.place.category ? { category: companion.place.category } : {}),
            googleAccessibilityOptions: companion.place.googleAccessibilityOptions,
          },
        });
      }
      setPulseMessage('Thank you — live 6-hour status shared for other travellers.');
      setPulseNote('');
      announce('Live condition reported.');
    } catch (err) {
      setPulseError(
        err instanceof Error ? err.message : 'Unable to save condition right now. Please try again.',
      );
    } finally {
      setPulseSubmitting(false);
    }
  };

  const hasVerifiedVideo =
    companion.dataCoverage === 'verified' ||
    companion.dataCoverage === 'incomplete_verified' ||
    companion.dataCoverage === 'stale_verified';

  const captureUrl = companion.place
    ? `/capture?placeId=${encodeURIComponent(companion.place.placeId)}`
    : '/capture';

  const driverPinLabel =
    companion.driverBrief?.pinProvenance === 'verified_dropoff'
      ? 'Verified drop-off pin'
      : companion.driverBrief?.pinProvenance === 'google_places_unverified'
        ? 'Google Places pin · Unverified route'
        : 'Building pin · Unverified entrance';

  const driverText = companion.driverBrief?.[driverLang] ?? '';
  const allQuestionsText = companion.facilityQuestions.map((q, i) => `${i + 1}. ${q.question}`).join('\n');
  const cleanedKnownFacts = useMemo(() => cleanBulletItems(companion.knownFacts), [companion.knownFacts]);
  const cleanedUnknownItems = useMemo(() => cleanBulletItems(companion.unknownItems), [companion.unknownItems]);

  return (
    <section
      data-testid="ask-companion-card"
      aria-label="Actionable mobility guidance"
      className="ap-card ap-animate-fade-up space-y-4 border-[var(--ap-primary-border)]/70 p-4 text-left sm:p-6"
    >
      {/* Clean Full-Width Place Summary Header */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            data-testid="companion-coverage-badge"
            className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold"
            style={{
              backgroundColor: coverage.bg,
              borderColor: coverage.border,
              color: coverage.text,
            }}
          >
            {hasVerifiedVideo ? (
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{coverage.label}</span>
          </span>
          <span className="rounded-full bg-[var(--ap-surface-muted)] px-2.5 py-0.5 text-xs font-semibold text-[var(--ap-text-muted)]">
            {profileLabel}
          </span>
        </div>

        {companion.place ? (
          <div className="space-y-0.5">
            <h3 className="text-xl font-extrabold leading-snug tracking-tight text-[var(--ap-text)]">
              {companion.place.name}
            </h3>
            {companion.place.formattedAddress && (
              <p className="flex items-center gap-1.5 text-xs text-[var(--ap-text-muted)] sm:text-sm">
                <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{companion.place.formattedAddress}</span>
              </p>
            )}
          </div>
        ) : (
          <h3 className="text-base font-extrabold leading-snug text-[var(--ap-text)] sm:text-lg">
            Plan ahead for “{companion.detectedDestinationQuery || 'your destination'}”
          </h3>
        )}
      </div>

      {/* Full-Width Horizontal Verdict Strip (never cramped) */}
      {companion.overallVerdict && (
        <VerdictBanner verdict={companion.overallVerdict} compact />
      )}

      {/* Known vs Needs Confirmation */}
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
        <div className="rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/45 p-4 sm:p-5">
          <p className="mb-2.5 inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[var(--ap-primary)]">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>What is known</span>
          </p>
          {cleanedKnownFacts.length > 0 ? (
            <ul className="space-y-2.5 text-xs leading-relaxed text-[var(--ap-text)] sm:text-sm">
              {cleanedKnownFacts.map((fact) => (
                <li key={fact} className="flex items-start gap-2.5">
                  <span
                    aria-hidden="true"
                    className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ap-primary)]"
                  />
                  <span>{fact}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs leading-relaxed text-[var(--ap-text-muted)] sm:text-sm">
              No verified audit, live Pulse, or Google Places accessibility data was found yet.
            </p>
          )}
        </div>

        <div className="rounded-2xl border border-[var(--ap-help-border)]/50 bg-[var(--ap-help-bg)]/60 p-4 sm:p-5">
          <p className="mb-2.5 inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[var(--ap-help-text)]">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Still needs confirmation</span>
          </p>
          <ul className="space-y-2.5 text-xs leading-relaxed text-[var(--ap-text)] sm:text-sm">
            {cleanedUnknownItems.map((item) => (
              <li key={item} className="flex items-start gap-2.5">
                <span
                  aria-hidden="true"
                  className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ap-help-border)]"
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Explicit Deterministic Safety Banner */}
      <p
        data-testid="companion-safety-disclaimer"
        className="flex items-start gap-2.5 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-bg-subtle)] px-4 py-3 text-xs font-medium leading-relaxed text-[var(--ap-text-secondary)]"
      >
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ap-primary)]" aria-hidden="true" />
        <span>{companion.safetyDisclaimer}</span>
      </p>

      {/* Contextual Action Pills (>= 48px touch targets) */}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Next helpful actions">
        {companion.place && mapEntrances.length > 0 && (
          <button
            type="button"
            data-testid="companion-action-map"
            aria-expanded={activePanel === 'map'}
            onClick={() => togglePanel('map')}
            className={`inline-flex min-h-[48px] items-center gap-1.5 rounded-full border px-4 text-xs font-bold transition-colors sm:text-sm ${
              activePanel === 'map'
                ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                : 'border-[var(--ap-primary-border)] bg-[var(--ap-primary-soft)] text-[var(--ap-primary)] hover:border-[var(--ap-primary)]'
            }`}
          >
            <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{hasVerifiedVideo ? 'Map & Gates' : 'Possible Entrances'}</span>
          </button>
        )}

        {companion.driverBrief && (
          <button
            type="button"
            data-testid="companion-action-driver"
            aria-expanded={activePanel === 'driver'}
            onClick={() => togglePanel('driver')}
            className={`inline-flex min-h-[48px] items-center gap-1.5 rounded-full border px-4 text-xs font-bold transition-colors sm:text-sm ${
              activePanel === 'driver'
                ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)]'
            }`}
          >
            <CarFront className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Driver Instructions</span>
          </button>
        )}

        <button
          type="button"
          data-testid="companion-action-questions"
          aria-expanded={activePanel === 'questions'}
          onClick={() => togglePanel('questions')}
          className={`inline-flex min-h-[48px] items-center gap-1.5 rounded-full border px-4 text-xs font-bold transition-colors sm:text-sm ${
            activePanel === 'questions'
              ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
              : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)]'
          }`}
        >
          <ClipboardList className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Questions to Ask</span>
        </button>

        {companion.latestInfo && (
          <button
            type="button"
            data-testid="companion-action-latest"
            aria-expanded={activePanel === 'latest'}
            onClick={() => togglePanel('latest')}
            className={`inline-flex min-h-[48px] items-center gap-1.5 rounded-full border px-4 text-xs font-bold transition-colors sm:text-sm ${
              activePanel === 'latest'
                ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)]'
            }`}
          >
            <HelpCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Sources & Freshness</span>
          </button>
        )}

        {companion.place && (
          <button
            type="button"
            data-testid="companion-action-pulse"
            aria-expanded={activePanel === 'pulse'}
            onClick={() => togglePanel('pulse')}
            className={`inline-flex min-h-[48px] items-center gap-1.5 rounded-full border px-4 text-xs font-bold transition-colors sm:text-sm ${
              activePanel === 'pulse'
                ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)]'
            }`}
          >
            <MessageSquarePlus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Report Condition</span>
          </button>
        )}
      </div>

      {/* Expandable Focused Panel */}
      {activePanel === 'map' && companion.place && (
        <div data-testid="companion-panel-map" className="space-y-3 pt-1">
          <EntranceWayfindingMap
            place={companion.place}
            entrances={mapEntrances}
            bestEntranceId={companion.bestEntranceId ?? null}
            selectedEntranceId={selectedEntranceId}
            onSelectEntrance={setSelectedEntranceId}
            fallbackDropOffPoint={companion.latestInfo?.recommendedDropOffPoint}
            dropOffSourceType={companion.latestInfo?.dropOffSourceType}
          />
          {companion.possiblePoints.length > 0 && (
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {companion.possiblePoints.map((pt) => (
                <li
                  key={pt.id}
                  className="rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/40 p-3 text-xs"
                >
                  <p className="font-bold text-[var(--ap-text)]">{pt.label}</p>
                  <p className="mt-0.5 text-[var(--ap-text-muted)]">{pt.note}</p>
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&destination=${pt.location.lat},${pt.location.lng}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 inline-flex min-h-[48px] items-center gap-1.5 font-bold text-[var(--ap-primary)] hover:underline"
                  >
                    <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Open pin in Maps</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {activePanel === 'driver' && companion.driverBrief && (
        <div
          data-testid="companion-panel-driver"
          className="space-y-3 rounded-2xl border border-[var(--ap-primary-border)] bg-[var(--ap-primary-soft)]/50 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--ap-primary-border)] bg-[var(--ap-surface)] px-3 py-1 text-xs font-bold text-[var(--ap-primary)]">
              <CarFront className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{driverPinLabel}</span>
            </span>

            <div className="flex items-center gap-1" role="group" aria-label="Driver language">
              {DRIVER_LANGS.map((opt) => (
                <button
                  key={opt.code}
                  type="button"
                  aria-pressed={driverLang === opt.code}
                  onClick={() => setDriverLang(opt.code)}
                  className={`min-h-[48px] rounded-full border px-3 text-xs font-bold transition-colors ${
                    driverLang === opt.code
                      ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                      : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <p
            lang={driverLang}
            className="rounded-xl border border-[var(--ap-border)] bg-[var(--ap-surface)] p-3.5 text-sm font-semibold leading-relaxed text-[var(--ap-text)] sm:text-base"
          >
            {driverText}
          </p>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleSpeakText(driverText, driverLang, 'driver')}
              className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full bg-[var(--ap-primary)] px-4 text-xs font-bold text-[var(--ap-primary-fg)] hover:bg-[var(--ap-primary-hover)] sm:text-sm"
            >
              {speakingKind === 'driver' ? (
                <>
                  <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <span>Stop audio</span>
                </>
              ) : (
                <>
                  <Volume2 className="h-4 w-4" aria-hidden="true" />
                  <span>Play for driver</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleCopy(driverText, 'driver')}
              className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-xs font-bold text-[var(--ap-text)] sm:text-sm"
            >
              {copiedKey === 'driver' ? (
                <>
                  <Check className="h-4 w-4 text-[var(--ap-usable-text)]" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  <span>Copy</span>
                </>
              )}
            </button>

            <a
              href={companion.driverBrief.directionsUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-xs font-bold text-[var(--ap-primary)] hover:border-[var(--ap-primary)] sm:text-sm"
            >
              <Navigation className="h-4 w-4" aria-hidden="true" />
              <span>Open drop-off in Maps</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        </div>
      )}

      {activePanel === 'questions' && (
        <div
          data-testid="companion-panel-questions"
          className="space-y-3 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/40 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-extrabold uppercase tracking-wider text-[var(--ap-primary)]">
              Confirm these before you travel
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleSpeakText(allQuestionsText, language, 'questions')}
                className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-primary-border)] bg-[var(--ap-surface)] px-3.5 text-xs font-bold text-[var(--ap-primary)]"
              >
                {speakingKind === 'questions' ? (
                  <>
                    <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    <span>Stop</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Listen</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => void handleCopy(allQuestionsText, 'questions')}
                className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-3.5 text-xs font-bold text-[var(--ap-text)]"
              >
                {copiedKey === 'questions' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[var(--ap-usable-text)]" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copy all</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <ol className="space-y-2">
            {companion.facilityQuestions.map((q, idx) => (
              <li
                key={q.id}
                className="rounded-xl border border-[var(--ap-border)] bg-[var(--ap-surface)] p-3"
              >
                <p className="text-sm font-bold text-[var(--ap-text)]">
                  {idx + 1}. {q.question}
                </p>
                <p className="mt-0.5 text-xs text-[var(--ap-text-muted)]">{q.reason}</p>
              </li>
            ))}
          </ol>
        </div>
      )}

      {activePanel === 'latest' && companion.latestInfo && (
        <div data-testid="companion-panel-latest" className="pt-1">
          <LatestAvailableInfoCard
            latestInfo={companion.latestInfo}
            captureUrl={captureUrl}
            compact
          />
        </div>
      )}

      {activePanel === 'pulse' && companion.place && (
        <div
          data-testid="companion-panel-pulse"
          className="space-y-3 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/40 p-4"
        >
          <p className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[var(--ap-primary)]">
            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Share live 6-hour condition (no sign-in needed)</span>
          </p>

          <div className="flex flex-wrap gap-2" role="group" aria-label="Current condition">
            {PULSE_CHOICES.map((choice) => (
              <button
                key={choice.status}
                type="button"
                aria-pressed={pulseStatus === choice.status}
                onClick={() => setPulseStatus(choice.status)}
                className={`min-h-[48px] rounded-full border px-3.5 text-xs font-bold transition-colors ${
                  pulseStatus === choice.status
                    ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                    : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)]'
                }`}
              >
                {choice.label}
              </button>
            ))}
          </div>

          <div>
            <label htmlFor="companion-pulse-note" className="sr-only">
              Optional note about current conditions
            </label>
            <input
              id="companion-pulse-note"
              type="text"
              maxLength={240}
              value={pulseNote}
              onChange={(e) => setPulseNote(e.target.value)}
              placeholder="Optional note (e.g., auto parked across ramp)…"
              className="min-h-[48px] w-full rounded-xl border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-3.5 text-sm text-[var(--ap-text)] placeholder:text-[var(--ap-text-muted)]"
            />
          </div>

          <button
            type="button"
            data-testid="companion-submit-pulse-btn"
            disabled={pulseSubmitting}
            onClick={() => void handleSubmitPulse()}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-full bg-[var(--ap-primary)] px-5 text-sm font-bold text-[var(--ap-primary-fg)] hover:bg-[var(--ap-primary-hover)] disabled:opacity-50"
          >
            {pulseSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            <span>Post 6-hour update</span>
          </button>

          {pulseMessage && (
            <p role="status" className="text-xs font-bold text-[var(--ap-usable-text)] sm:text-sm">
              {pulseMessage}
            </p>
          )}
          {pulseError && (
            <p role="alert" className="text-xs font-bold text-[var(--ap-not-usable-text)] sm:text-sm">
              {pulseError}
            </p>
          )}
        </div>
      )}

      {/* Quiet Optional Footer Row (Video contribution is NEVER forced) */}
      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--ap-border)] pt-3">
        {companion.place && (
          <Link
            to={`/places/${encodeURIComponent(companion.place.placeId)}`}
            onClick={onNavigate}
            className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-xs font-bold text-[var(--ap-text)] hover:border-[var(--ap-primary)] sm:text-sm"
          >
            <MapPin className="h-4 w-4 text-[var(--ap-primary)]" aria-hidden="true" />
            <span>Place details</span>
          </Link>
        )}

        {hasVerifiedVideo && companion.bestEntranceId && (
          <Link
            to={`/evidence/${encodeURIComponent(companion.bestEntranceId)}`}
            onClick={onNavigate}
            className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-xs font-bold text-[var(--ap-text)] hover:border-[var(--ap-primary)] sm:text-sm"
          >
            <PlayCircle className="h-4 w-4 text-[var(--ap-primary)]" aria-hidden="true" />
            <span>Watch video evidence</span>
          </Link>
        )}

        <Link
          to={captureUrl}
          onClick={onNavigate}
          className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-[var(--ap-text-muted)] underline-offset-4 hover:text-[var(--ap-primary)] hover:underline sm:ml-auto"
        >
          <Video className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Contribute a 60s route video (optional)</span>
        </Link>
      </div>
    </section>
  );
}
