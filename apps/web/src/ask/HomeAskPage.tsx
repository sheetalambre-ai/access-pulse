import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Search,
  ArrowUpRight,
  MapPin,
  Map,
  Building2,
  Hospital,
  TrainFront,
  Accessibility,
  Sparkles,
  Compass,
  Eye,
  ShieldCheck,
  AlertCircle,
  ArrowDown,
  Video,
} from 'lucide-react';
import type { Place } from '@accesspulse/shared';
import { searchPlaces } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useAccessibility } from '../lib/accessibility-context';
import { useAuth } from '../lib/auth-context';
import { useTutorial } from '../lib/tutorial-context';
import { useAnnouncer } from '../lib/live-region';
import { StatusCard } from '../components/StatusCard';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { PlacesOverviewMap } from '../components/EntranceWayfindingMap';
import { AccessPulseExplainer } from '../components/AccessPulseExplainer';
import { PulseWaveRibbon } from '../components/PulseVisuals';
import { VoiceAskPanel } from './VoiceAskPanel';
import { ASK_STRINGS } from './strings';

function categoryIcon(category?: string) {
  const c = (category ?? '').toLowerCase();
  if (c.includes('hospital') || c.includes('clinic')) return Hospital;
  if (c.includes('metro') || c.includes('station') || c.includes('transit')) return TrainFront;
  return Building2;
}

/**
 * Screen 2 — Home Ask
 * Gemini-inspired conversational companion stage, destination search,
 * interactive Pune wayfinding map, and responsive multi-column place grid.
 */
const PLACES_CACHE_KEY = 'accesspulse_places_cache_v1';

function readCachedPlaces(): Place[] {
  try {
    const raw = sessionStorage.getItem(PLACES_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Place[]) : [];
  } catch {
    return [];
  }
}

export function HomeAskPage() {
  const { language, t } = useI18n();
  const { user } = useAuth();
  const { prefs, setLowVisionMode } = useAccessibility();
  const { startTour } = useTutorial();
  const { announce } = useAnnouncer();
  const copy = ASK_STRINGS[language];

  const [query, setQuery] = useState('');
  const [places, setPlaces] = useState<Place[]>(() => readCachedPlaces());
  const [loading, setLoading] = useState<boolean>(() => places.length === 0);
  const [error, setError] = useState<string | null>(null);
  const [showMap, setShowMap] = useState(false);
  const [verifiedOnly, setVerifiedOnly] = useState(false);

  const fetchPlaces = useCallback(
    async (searchText: string) => {
      setLoading((prev) => (searchText.trim() ? true : prev));
      setError(null);
      try {
        const res = await searchPlaces(searchText);
        setPlaces(res.places);
        if (!searchText.trim()) {
          try {
            sessionStorage.setItem(PLACES_CACHE_KEY, JSON.stringify(res.places));
          } catch {
            // ignore storage errors
          }
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : copy.apiErrorTitle);
      } finally {
        setLoading(false);
      }
    },
    [copy.apiErrorTitle],
  );

  useEffect(() => {
    const timer = window.setTimeout(
      () => {
        void fetchPlaces(query);
      },
      query ? 180 : 0,
    );
    return () => window.clearTimeout(timer);
  }, [query, fetchPlaces]);

  const visiblePlaces = verifiedOnly
    ? places.filter((p) => p.hasVerifiedAudit === true)
    : places;

  return (
    <div className="space-y-10 pb-12 sm:space-y-12 sm:pb-14">
      {/* Gemini-style Conversational Hero Stage (Main Ask Page) */}
      <section className="mx-auto max-w-3xl space-y-3.5 pt-0.5 sm:space-y-4 sm:pt-1 md:flex md:min-h-[calc(100dvh-9.5rem)] md:flex-col md:justify-center">
        <div className="ap-animate-fade-up space-y-2 text-center">
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <p className="ap-secondary-detail inline-flex min-h-[48px] w-full items-center justify-center gap-1.5 rounded-full border border-[var(--ap-primary)]/20 bg-[var(--ap-primary-soft)] px-4 text-xs font-bold tracking-wide text-[var(--ap-primary)] sm:w-[216px]">
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Accessibility Intelligence</span>
            </p>
            <button
              type="button"
              data-testid="hero-interactive-tour-btn"
              onClick={startTour}
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-1.5 rounded-full border border-[var(--ap-primary-border)] bg-[var(--ap-surface)] px-4 text-xs font-bold text-[var(--ap-primary)] shadow-[var(--ap-shadow-xs)] transition-colors hover:border-[var(--ap-primary)] hover:bg-[var(--ap-primary-soft)] sm:w-[216px]"
            >
              <Compass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {language === 'hi'
                  ? 'इंटरैक्टिव टूर'
                  : language === 'mr'
                    ? 'इंटरअ‍ॅक्टिव्ह टूर'
                    : 'Interactive Tour'}
              </span>
            </button>
            <button
              type="button"
              aria-pressed={prefs.lowVisionMode}
              data-testid="home-quick-low-vision-btn"
              onClick={() => {
                const next = !prefs.lowVisionMode;
                setLowVisionMode(next);
                announce(next ? 'Low Vision Mode enabled' : 'Low Vision Mode turned off');
              }}
              className={`inline-flex min-h-[48px] w-full items-center justify-center gap-1.5 rounded-full border px-4 text-xs font-bold transition-colors sm:w-[216px] ${
                prefs.lowVisionMode
                  ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                  : 'border-[var(--ap-border-strong)]/60 bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)]'
              }`}
            >
              <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{prefs.lowVisionMode ? 'Low Vision: On' : 'Low Vision Mode'}</span>
            </button>
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight text-[var(--ap-text)] sm:text-4xl lg:text-[2.5rem] lg:leading-[1.15]">
            <span className="ap-text-gradient ap-gradient-animated">
              {user?.displayName && language === 'en'
                ? `Hi ${user.displayName.split(' ')[0]}, where are you headed?`
                : t('askHeroTitle')}
            </span>
          </h1>
          <p className="ap-secondary-detail mx-auto max-w-2xl text-sm leading-relaxed text-[var(--ap-text-muted)] sm:text-base">
            {t('askHeroSubtitle')}
          </p>
        </div>

        <div className="ap-animate-fade-up ap-stagger-1">
          <VoiceAskPanel />
        </div>

        <PulseWaveRibbon className="mt-2 h-12 w-full opacity-90 sm:h-14" />

        {/* Subtle below-the-fold quick jumps so Ask owns the main viewport */}
        <div
          aria-label="Quick sections"
          className="ap-secondary-detail flex flex-wrap items-center justify-center gap-2 pt-1"
        >
          <Link
            to="/discover"
            className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-primary-border)] bg-[var(--ap-primary-soft)] px-4 text-xs font-bold text-[var(--ap-primary)] shadow-[var(--ap-shadow-xs)] transition-colors hover:bg-[var(--ap-primary)] hover:text-[var(--ap-primary-fg)]"
          >
            <Compass className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {language === 'hi'
                ? 'आसपास के स्थान खोजें'
                : language === 'mr'
                  ? 'जवळची ठिकाणे शोधा'
                  : 'Discover nearby places'}
            </span>
          </Link>
          <a
            href="#checked-places"
            className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-border)] bg-[var(--ap-surface)]/85 px-4 text-xs font-semibold text-[var(--ap-text-secondary)] shadow-[var(--ap-shadow-xs)] transition-colors hover:border-[var(--ap-primary)] hover:text-[var(--ap-primary)]"
          >
            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {language === 'hi'
                ? 'जांची गई जगहें देखें'
                : language === 'mr'
                  ? 'तपासलेली ठिकाणे पहा'
                  : 'Explore checked places'}
            </span>
          </a>
          <a
            href="#how-it-works"
            className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-border)] bg-[var(--ap-surface)]/85 px-4 text-xs font-semibold text-[var(--ap-text-secondary)] shadow-[var(--ap-shadow-xs)] transition-colors hover:border-[var(--ap-primary)] hover:text-[var(--ap-primary)]"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {language === 'hi'
                ? 'Access + Pulse क्या है?'
                : language === 'mr'
                  ? 'Access + Pulse म्हणजे काय?'
                  : 'What is Access + Pulse?'}
            </span>
          </a>
          <Link
            to="/capture"
            className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-border)] bg-[var(--ap-surface)]/85 px-4 text-xs font-semibold text-[var(--ap-text-secondary)] shadow-[var(--ap-shadow-xs)] transition-colors hover:border-[var(--ap-primary)] hover:text-[var(--ap-primary)]"
          >
            <Video className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {language === 'hi'
                ? 'रास्ता रिकॉर्ड करें'
                : language === 'mr'
                  ? 'मार्ग रेकॉर्ड करा'
                  : 'Record a route'}
            </span>
          </Link>
        </div>
      </section>

      {/* First-time Friendly "What is Access + Pulse?" Explainer */}
      <div id="how-it-works" className="scroll-mt-24">
        <AccessPulseExplainer />
      </div>

      {/* Destination Explorer & Responsive Grid */}
      <section
        id="checked-places"
        aria-labelledby="recent-heading"
        data-testid="tour-places-grid"
        className="ap-animate-fade-up ap-stagger-3 scroll-mt-24 space-y-6"
      >
        <div className="flex flex-col gap-3 border-t border-[var(--ap-border)] pt-8 sm:pt-9 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2
              id="recent-heading"
              className="text-xl font-bold tracking-tight text-[var(--ap-text)] sm:text-2xl"
            >
              {t('recentPlaces')}
            </h2>
            {!loading && visiblePlaces.length > 0 && (
              <span className="rounded-full bg-[var(--ap-surface-muted)] px-2.5 py-0.5 text-xs font-semibold text-[var(--ap-text-muted)]">
                {visiblePlaces.length}
              </span>
            )}
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="relative flex-1 sm:w-72 lg:w-80">
              <label htmlFor="place-search" className="sr-only">
                {t('searchPlaceholder')}
              </label>
              <Search
                className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ap-text-muted)]"
                aria-hidden="true"
              />
              <input
                id="place-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('searchPlaceholder')}
                className="min-h-[48px] w-full rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] pl-11 pr-4 text-sm text-[var(--ap-text)] shadow-[var(--ap-shadow-xs)] transition-colors placeholder:text-[var(--ap-text-muted)] focus:border-[var(--ap-primary)] sm:text-base"
              />
            </div>

            <button
              type="button"
              data-testid="places-verified-filter"
              aria-pressed={verifiedOnly}
              onClick={() => setVerifiedOnly((v) => !v)}
              className={`inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors ${
                verifiedOnly
                  ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)] shadow-[var(--ap-shadow-sm)]'
                  : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)]'
              }`}
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>{verifiedOnly ? 'Video verified only' : 'Video verified'}</span>
            </button>

            {visiblePlaces.length > 0 && (
              <button
                type="button"
                aria-expanded={showMap}
                onClick={() => setShowMap((v) => !v)}
                className={`inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors ${
                  showMap
                    ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)] shadow-[var(--ap-shadow-sm)]'
                    : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)]'
                }`}
              >
                <Map className="h-4 w-4" aria-hidden="true" />
                <span>{showMap ? 'Hide map' : 'Map view'}</span>
              </button>
            )}
          </div>
        </div>

        {loading && <LoadingSkeleton variant="place-list" label={copy.loadingPlaces} />}

        {error && (
          <StatusCard
            tone="error"
            title={copy.apiErrorTitle}
            description={error}
            onRetry={() => void fetchPlaces(query)}
          />
        )}

        {!loading && !error && visiblePlaces.length === 0 && (
          <StatusCard
            icon={<MapPin className="h-8 w-8" />}
            title={verifiedOnly ? 'No video-verified places match yet' : copy.noPlacesTitle}
            description={
              verifiedOnly
                ? 'Switch off the Video verified filter to inspect Google Maps baselines or film a 60s route video.'
                : copy.noPlacesDesc
            }
          />
        )}

        {!loading && !error && visiblePlaces.length > 0 && (
          <div
            className={
              showMap
                ? 'grid grid-cols-1 items-start gap-6 lg:grid-cols-12'
                : 'block'
            }
          >
            {showMap && (
              <div className="lg:sticky lg:top-24 lg:col-span-5">
                <PlacesOverviewMap places={visiblePlaces} />
              </div>
            )}

            <ul
              className={`grid gap-5 ${
                showMap
                  ? 'grid-cols-1 sm:grid-cols-2 lg:col-span-7'
                  : 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3'
              }`}
            >
              {visiblePlaces.map((place, idx) => {
                const Icon = categoryIcon(place.category);
                const mapsWheelchair =
                  place.googleAccessibilityOptions.wheelchairAccessibleEntrance;
                const hasMapsBaseline =
                  mapsWheelchair !== undefined ||
                  place.googleAccessibilityOptions.wheelchairAccessibleParking !== undefined ||
                  place.googleAccessibilityOptions.wheelchairAccessibleRestroom !== undefined ||
                  place.googleAccessibilityOptions.wheelchairAccessibleSeating !== undefined;
                return (
                  <li
                    key={place.placeId}
                    className="ap-animate-fade-up h-full"
                    style={{ animationDelay: `${Math.min(idx, 5) * 55}ms` }}
                  >
                    <Link
                      to={`/places/${place.placeId}`}
                      className="ap-card ap-card-interactive group flex h-full flex-col p-5 sm:p-6"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <span
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--ap-primary-soft)] text-[var(--ap-primary)] transition-transform group-hover:scale-105"
                          aria-hidden="true"
                        >
                          <Icon className="h-5 w-5" />
                        </span>
                        <span
                          aria-hidden="true"
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--ap-surface-muted)] text-[var(--ap-text-muted)] transition-colors group-hover:bg-[var(--ap-primary-soft)] group-hover:text-[var(--ap-primary)]"
                        >
                          <ArrowUpRight className="h-4 w-4" />
                        </span>
                      </div>

                      <div className="mt-4 min-w-0 flex-1 space-y-1.5">
                        <p className="text-base font-bold leading-snug text-[var(--ap-text)] sm:text-lg">
                          {place.name}
                        </p>
                        <p className="line-clamp-2 text-sm text-[var(--ap-text-muted)]">
                          {place.formattedAddress}
                        </p>
                      </div>

                      <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-[var(--ap-border)]/60 pt-3.5">
                        {place.hasVerifiedAudit ? (
                          <span
                            data-testid="badge-video-verified"
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--ap-primary-border)] bg-[var(--ap-primary-soft)] px-2.5 py-0.5 text-xs font-bold text-[var(--ap-primary)]"
                          >
                            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                            <span>Video verified</span>
                          </span>
                        ) : hasMapsBaseline ? (
                          <span
                            data-testid="badge-maps-baseline"
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--ap-help-border)]/60 bg-[var(--ap-help-bg)] px-2.5 py-0.5 text-xs font-semibold text-[var(--ap-help-text)]"
                          >
                            <Accessibility className="h-3 w-3" aria-hidden="true" />
                            <span>Maps baseline</span>
                          </span>
                        ) : (
                          <span
                            data-testid="badge-needs-video"
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface-muted)] px-2.5 py-0.5 text-xs font-semibold text-[var(--ap-text-muted)]"
                          >
                            <AlertCircle className="h-3 w-3" aria-hidden="true" />
                            <span>Needs route video</span>
                          </span>
                        )}
                        {place.category && (
                          <span className="rounded-full bg-[var(--ap-surface-muted)] px-2.5 py-0.5 text-xs font-semibold text-[var(--ap-text-muted)]">
                            {place.category}
                          </span>
                        )}
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
