import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Compass,
  HandHelping,
  HelpCircle,
  Loader2,
  LocateFixed,
  Map as MapIcon,
  List as ListIcon,
  MapPin,
  Phone,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  ASSISTANCE_REQUEST_STATUSES,
  DISCOVERY_CATEGORIES,
  type AccessibilityAttributeKey,
  type AssistanceRequest,
  type AssistanceRequestStatus,
  type AttributeEvaluation,
  type DiscoveryCategory,
  type DiscoveryPlaceResult,
  type DiscoveryResultClassification,
  type GeoPoint,
  type ScenarioDiscoveryResponse,
} from '@accesspulse/shared';
import {
  discoverAccessiblePlaces,
  listAssistanceRequests,
  updateAssistanceRequest,
} from '../lib/api';
import { useProfile } from '../lib/profile-context';
import { useI18n } from '../lib/i18n';
import { useAuth } from '../lib/auth-context';
import { useAnnouncer } from '../lib/live-region';
import { getGoogleMaps, loadGoogleMaps } from '../maps/googleMapsLoader';
import { ProfileQuickBar } from '../components/ProfileQuickBar';
import { AssistanceRequestModal } from '../components/AssistanceRequestModal';
import { PageHeader } from '../components/PageHeader';
import { LoadingSkeleton } from '../components/LoadingSkeleton';

const STARTER_SCENARIOS = [
  'Find hospitals near me suitable for a manual wheelchair',
  'Find banks with step-free access and accessible parking',
  'Find food courts with wheelchair-accessible seating and restrooms',
  'Find places suitable for someone with low vision',
  'Find nearby public buildings with lifts and tactile navigation',
];

const CATEGORY_LABELS: Record<DiscoveryCategory, string> = {
  hospital: 'Hospitals',
  bank: 'Banks',
  restaurant: 'Restaurants',
  food_court: 'Food courts',
  mall: 'Malls',
  railway_station: 'Railway',
  metro_station: 'Metro',
  government_office: 'Gov. offices',
  pharmacy: 'Pharmacies',
  public_building: 'Public buildings',
  cafe: 'Cafes',
  atm: 'ATMs',
  other: 'All',
};

const RADIUS_OPTIONS = [1000, 3000, 5000, 10000];

const CLASSIFICATION_META: Record<
  DiscoveryResultClassification,
  { label: string; short: string; Icon: typeof CheckCircle2; bg: string; border: string; text: string; pin: string }
> = {
  confirmed_match: {
    label: 'Confirmed Match',
    short: 'Confirmed',
    Icon: ShieldCheck,
    bg: 'var(--ap-usable-bg)',
    border: 'var(--ap-usable-border)',
    text: 'var(--ap-usable-text)',
    pin: '#0f766e',
  },
  partial_match: {
    label: 'Partial Match',
    short: 'Partial',
    Icon: AlertTriangle,
    bg: 'var(--ap-help-bg)',
    border: 'var(--ap-help-border)',
    text: 'var(--ap-help-text)',
    pin: '#b45309',
  },
  unknown: {
    label: 'Unknown',
    short: 'Unknown',
    Icon: HelpCircle,
    bg: 'var(--ap-surface-muted)',
    border: 'var(--ap-border-strong)',
    text: 'var(--ap-text-secondary)',
    pin: '#64748b',
  },
  known_barrier: {
    label: 'Known Barrier',
    short: 'Barrier',
    Icon: XCircle,
    bg: 'var(--ap-not-usable-bg)',
    border: 'var(--ap-not-usable-border)',
    text: 'var(--ap-not-usable-text)',
    pin: '#b91c1c',
  },
};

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
  requested: { status: 'assigned', label: 'Claim / Assign to me' },
  assigned: { status: 'evidence_submitted', label: 'Mark evidence submitted' },
  evidence_submitted: { status: 'reviewed', label: 'Mark reviewed' },
  reviewed: { status: 'resolved', label: 'Mark resolved' },
  resolved: null,
};

function formatDistance(meters: number | null): string {
  if (meters === null) return 'Distance unavailable';
  if (meters < 1000) return `${meters} m away`;
  return `${(meters / 1000).toFixed(1)} km away`;
}

function formatShortTime(iso: string | undefined): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function SourceBadge({ attr }: { attr: AttributeEvaluation }) {
  const shortSource =
    attr.sourceType === 'verified_audit'
      ? 'Verified Audit'
      : attr.sourceType === 'community_pulse'
        ? 'Live Pulse'
        : attr.sourceType === 'google_places'
          ? 'Google Places'
          : 'Unknown';

  const toneClass =
    attr.state === 'confirmed_present' && attr.sourceType === 'verified_audit'
      ? 'border-[var(--ap-usable-border)] bg-[var(--ap-usable-bg)] text-[var(--ap-usable-text)]'
      : attr.state === 'confirmed_present'
        ? 'border-[var(--ap-primary)]/40 bg-[var(--ap-primary-soft)] text-[var(--ap-primary)]'
        : attr.state === 'confirmed_absent'
          ? 'border-[var(--ap-not-usable-border)]/60 bg-[var(--ap-not-usable-bg)] text-[var(--ap-not-usable-text)]'
          : attr.state === 'conflicting_or_outdated'
            ? 'border-[var(--ap-help-border)] bg-[var(--ap-help-bg)] text-[var(--ap-help-text)]'
            : 'border-[var(--ap-border)] bg-[var(--ap-surface-muted)] text-[var(--ap-text)]';

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${toneClass}`}>
      <span>{attr.label}</span>
      <span className="font-medium">· {shortSource}</span>
    </span>
  );
}

function DiscoveryMap({
  center,
  results,
  selectedPlaceId,
  onSelectPlace,
}: {
  center: GeoPoint;
  results: DiscoveryPlaceResult[];
  selectedPlaceId: string | null;
  onSelectPlace: (placeId: string) => void;
}) {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const [mapsReady, setMapsReady] = useState<'loading' | 'ready' | 'fallback'>('loading');

  useEffect(() => {
    let cancelled = false;
    void loadGoogleMaps().then((res) => {
      if (cancelled) return;
      setMapsReady(res.status === 'ready' && getGoogleMaps() ? 'ready' : 'fallback');
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (mapsReady !== 'ready' || !mapElRef.current) return;
    const maps = getGoogleMaps();
    if (!maps) return;
    try {
      const map = new maps.Map(mapElRef.current, {
        center,
        zoom: 13,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: true,
        gestureHandling: 'cooperative',
      });
      const bounds = new maps.LatLngBounds();
      bounds.extend(center);

      for (const r of results) {
        if (r.place.location.lat === 0 && r.place.location.lng === 0) continue;
        bounds.extend(r.place.location);
        const meta = CLASSIFICATION_META[r.classification];
        const marker = new maps.Marker({
          position: r.place.location,
          map,
          title: `${r.place.name} — ${meta.label}`,
          zIndex: r.place.placeId === selectedPlaceId ? 100 : 10,
        });
        marker.addListener('click', () => onSelectPlace(r.place.placeId));
      }
      if (results.length > 0 && !bounds.isEmpty()) {
        map.fitBounds(bounds, 48);
      }
    } catch {
      setMapsReady('fallback');
    }
  }, [center, mapsReady, onSelectPlace, results, selectedPlaceId]);

  if (mapsReady === 'fallback') {
    const lats = [center.lat, ...results.map((r) => r.place.location.lat).filter((n) => n !== 0)];
    const lngs = [center.lng, ...results.map((r) => r.place.location.lng).filter((n) => n !== 0)];
    const minLat = Math.min(...lats) - 0.004;
    const maxLat = Math.max(...lats) + 0.004;
    const minLng = Math.min(...lngs) - 0.004;
    const maxLng = Math.max(...lngs) + 0.004;
    const toX = (lng: number) => 24 + ((lng - minLng) / Math.max(0.001, maxLng - minLng)) * 312;
    const toY = (lat: number) => 24 + (1 - (lat - minLat) / Math.max(0.001, maxLat - minLat)) * 212;

    return (
      <div
        data-testid="discover-map-fallback"
        className="space-y-2 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface)] p-3"
      >
        <p className="text-xs font-bold text-[var(--ap-text)]">
          Accessible Discovery Map (Schematic View)
        </p>
        <svg
          viewBox="0 0 360 260"
          role="img"
          aria-label={`Discovery map showing ${results.length} matching destinations`}
          className="h-[260px] w-full rounded-xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]"
        >
          <circle cx={toX(center.lng)} cy={toY(center.lat)} r={6} fill="#6258B5" stroke="#fff" strokeWidth={2} />
          {results.map((r, idx) => {
            if (r.place.location.lat === 0 && r.place.location.lng === 0) return null;
            const meta = CLASSIFICATION_META[r.classification];
            const isSel = r.place.placeId === selectedPlaceId;
            return (
              <g
                key={r.place.placeId}
                transform={`translate(${toX(r.place.location.lng)}, ${toY(r.place.location.lat)})`}
                onClick={() => onSelectPlace(r.place.placeId)}
                style={{ cursor: 'pointer' }}
              >
                <circle r={isSel ? 12 : 9} fill={meta.pin} stroke="#fff" strokeWidth={2} />
                <text
                  textAnchor="middle"
                  dy="4"
                  fontSize="9"
                  fontWeight="bold"
                  fill="#fff"
                >
                  {idx + 1}
                </text>
              </g>
            );
          })}
        </svg>
        <div className="flex flex-wrap gap-2 text-[11px] font-semibold text-[var(--ap-text-secondary)]">
          {Object.values(CLASSIFICATION_META).map((m) => (
            <span key={m.label} className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: m.pin }} aria-hidden="true" />
              <span>{m.short}</span>
            </span>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface)]">
      <div
        ref={mapElRef}
        data-testid="discover-google-map"
        role="region"
        className="h-[340px] w-full lg:h-[440px]"
        aria-label="Interactive Google Map of discovered destinations"
      />
      <div className="flex flex-wrap items-center gap-3 border-t border-[var(--ap-border)] px-3 py-2 text-[11px] font-semibold text-[var(--ap-text-secondary)]">
        {Object.values(CLASSIFICATION_META).map((m) => (
          <span key={m.label} className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: m.pin }} aria-hidden="true" />
            <span>{m.label}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

export function DiscoverPage() {
  const { language } = useI18n();
  const { profile, switchPreset } = useProfile();
  const { user, openAuthModal } = useAuth();
  const { announce } = useAnnouncer();

  const [query, setQuery] = useState(STARTER_SCENARIOS[0]!);
  const [selectedCategory, setSelectedCategory] = useState<DiscoveryCategory | null>(null);
  const [radiusMeters, setRadiusMeters] = useState(5000);
  const [userLocation, setUserLocation] = useState<GeoPoint | undefined>(undefined);
  const [locationLabel, setLocationLabel] = useState<string | undefined>(undefined);
  const [locating, setLocating] = useState(false);

  const [response, setResponse] = useState<ScenarioDiscoveryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [classFilter, setClassFilter] = useState<DiscoveryResultClassification | 'all'>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'verified' | 'google' | 'needs_verification'>('all');
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [mobileView, setMobileView] = useState<'list' | 'map'>('list');

  // Assistance request modal & tracker
  const [modalTarget, setModalTarget] = useState<{
    place: { placeId: string; name: string; formattedAddress: string; location: GeoPoint };
    missingAttributes: AccessibilityAttributeKey[];
    category?: DiscoveryCategory;
  } | null>(null);
  const [requests, setRequests] = useState<AssistanceRequest[]>([]);
  const [reqBusyId, setReqBusyId] = useState<string | null>(null);

  const loadRequests = useCallback(async () => {
    try {
      const res = await listAssistanceRequests({ community: true });
      setRequests(res.requests);
    } catch {
      // Non-blocking
    }
  }, []);

  const runSearch = useCallback(
    async (opts?: { overrideQuery?: string; overrideCat?: DiscoveryCategory | null; overrideRadius?: number }) => {
      const activeQuery = (opts?.overrideQuery ?? query).trim();
      if (!activeQuery) return;
      const cat = opts?.overrideCat !== undefined ? opts.overrideCat : selectedCategory;
      const rad = opts?.overrideRadius ?? radiusMeters;

      setLoading(true);
      setError(null);
      try {
        const res = await discoverAccessiblePlaces({
          query: activeQuery,
          profile,
          language,
          radiusMeters: rad,
          ...(cat ? { categoryOverride: cat } : {}),
          ...(userLocation ? { location: userLocation, locationLabel } : {}),
        });
        setResponse(res);
        setClassFilter('all');
        setSourceFilter('all');
        setSelectedPlaceId(res.results[0]?.place.placeId ?? null);
        announce(
          `Found ${res.totalCandidates} ${res.scenario.categoryLabel.toLowerCase()}: ${res.confirmedCount} confirmed match, ${res.partialCount} partial match.`,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Discovery search failed.';
        setError(msg);
        announce(msg, 'assertive');
      } finally {
        setLoading(false);
      }
    },
    [announce, language, locationLabel, profile, query, radiusMeters, selectedCategory, userLocation],
  );

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const handleUseMyLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      announce('Geolocation is not supported in this browser.', 'assertive');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setUserLocation(coords);
        setLocationLabel('Your current location');
        setLocating(false);
        announce('Using your current location for nearby discovery.');
      },
      () => {
        setLocating(false);
        announce('Location permission denied. Using Pune default center.', 'assertive');
      },
      { timeout: 8000 },
    );
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runSearch();
  };

  const handleAdvanceRequest = async (req: AssistanceRequest) => {
    const nextAction = NEXT_STATUS_ACTION[req.status];
    if (!nextAction) return;
    if (!user) {
      openAuthModal();
      return;
    }
    setReqBusyId(req.requestId);
    try {
      await updateAssistanceRequest(req.requestId, {
        status: nextAction.status,
        assignToSelf: nextAction.status === 'assigned',
        note: `Updated to ${STATUS_LABELS[nextAction.status]} from Discover tracker.`,
      });
      await loadRequests();
      announce(`Request updated to ${STATUS_LABELS[nextAction.status]}.`);
    } catch (err) {
      announce(err instanceof Error ? err.message : 'Could not update request.', 'assertive');
    } finally {
      setReqBusyId(null);
    }
  };

  const filteredResults = useMemo(() => {
    const list = response?.results ?? [];
    return list.filter((r) => {
      if (classFilter !== 'all' && r.classification !== classFilter) return false;
      if (sourceFilter === 'verified') {
        return Boolean(r.evidenceTimestamps.verifiedAuditAt);
      }
      if (sourceFilter === 'google') {
        return r.allAttributes.some((a) => a.sourceType === 'google_places');
      }
      if (sourceFilter === 'needs_verification') {
        return !r.evidenceTimestamps.verifiedAuditAt;
      }
      return true;
    });
  }, [classFilter, sourceFilter, response]);

  const openAssistanceForPlace = (r: DiscoveryPlaceResult) => {
    const missing = r.missingOrUnverifiedAttributes.map((a) => a.key);
    setModalTarget({
      place: {
        placeId: r.place.placeId,
        name: r.place.name,
        formattedAddress: r.place.formattedAddress,
        location: r.place.location,
      },
      missingAttributes:
        missing.length > 0 ? missing : response?.scenario.requiredAttributes ?? ['step_free_entrance'],
      category: response?.scenario.category,
    });
  };

  const openGenericAssistance = () => {
    const center = response?.searchCenter ?? userLocation ?? { lat: 18.5289, lng: 73.8744 };
    const label = response?.scenario.categoryLabel ?? 'Requested place';
    setModalTarget({
      place: {
        placeId: `custom_${response?.scenario.category ?? 'place'}`,
        name: `Unlisted ${label}`,
        formattedAddress: response?.searchCenterLabel ?? 'Pune',
        location: center,
      },
      missingAttributes: response?.scenario.requiredAttributes ?? ['step_free_entrance'],
      category: response?.scenario.category,
    });
  };

  return (
    <div className="space-y-6 pb-8">
      <PageHeader
        eyebrow="Scenario-Based Discovery"
        eyebrowIcon={<Compass className="h-3.5 w-3.5" />}
        title="Find places that match your needs"
        subtitle="Describe where you want to go and what accessibility features matter. Results combine AccessPulse verified audits, live Pulse check-ins, and Google Places data — clearly separating proof from unknowns."
        metaBadges={
          <span className="rounded-full border border-[var(--ap-border)] bg-[var(--ap-surface)] px-3 py-1 text-xs font-semibold text-[var(--ap-text-secondary)]">
            Evidence-ranked · Never by star ratings
          </span>
        }
      />

      {/* Scenario Input & Controls */}
      <section aria-label="Accessibility scenario search" className="ap-card space-y-4 p-4 sm:p-6">
        <form onSubmit={handleSubmit} className="flex flex-col gap-3 sm:flex-row">
          <div className="flex-1">
            <label htmlFor="discover-scenario-input" className="sr-only">
              Describe your destination and accessibility needs
            </label>
            <input
              id="discover-scenario-input"
              data-testid="discover-scenario-input"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g., Find hospitals near me suitable for a manual wheelchair"
              className="min-h-[52px] w-full rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-5 text-sm text-[var(--ap-text)] placeholder:text-[var(--ap-text-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ap-focus)] sm:text-base"
            />
          </div>
          <button
            type="submit"
            data-testid="discover-submit-btn"
            disabled={loading}
            className="inline-flex min-h-[52px] shrink-0 items-center justify-center gap-2 rounded-full bg-[var(--ap-primary)] px-6 text-sm font-bold text-[var(--ap-primary-fg)] hover:bg-[var(--ap-primary-hover)] disabled:opacity-60"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{loading ? 'Searching…' : 'Discover places'}</span>
          </button>
        </form>

        {/* Starter scenario chips */}
        <div className="flex flex-wrap gap-2" aria-label="Example scenarios">
          {STARTER_SCENARIOS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                setQuery(s);
                setSelectedCategory(null);
                void runSearch({ overrideQuery: s, overrideCat: null });
              }}
              className="inline-flex min-h-[48px] items-center rounded-full border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/70 px-3.5 text-left text-xs font-semibold text-[var(--ap-text)] transition-colors hover:border-[var(--ap-primary)] hover:bg-[var(--ap-primary-soft)]"
            >
              {s}
            </button>
          ))}
        </div>

        {/* Explicit Profile Switcher */}
        <ProfileQuickBar
          activePreset={profile.preset}
          onSelect={(preset) => void switchPreset(preset)}
          label="Your accessibility profile (never inferred automatically)"
        />

        {/* Category + Radius + Location Opt-in */}
        <div className="flex flex-col gap-3 border-t border-[var(--ap-border)] pt-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Category filter">
            {DISCOVERY_CATEGORIES.filter((c) => c !== 'other').slice(0, 8).map((cat) => {
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedCategory(active ? null : cat)}
                  className={`inline-flex min-h-[48px] items-center rounded-full border px-3 text-xs font-bold transition-colors ${
                    active
                      ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                      : 'border-[var(--ap-border)] bg-[var(--ap-surface)] text-[var(--ap-text-secondary)] hover:border-[var(--ap-primary)]'
                  }`}
                >
                  {CATEGORY_LABELS[cat]}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="discover-radius" className="text-xs font-bold text-[var(--ap-text-muted)]">
              Radius:
            </label>
            <select
              id="discover-radius"
              value={radiusMeters}
              onChange={(e) => setRadiusMeters(Number(e.target.value))}
              className="min-h-[48px] rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-3.5 text-xs font-bold text-[var(--ap-text)]"
            >
              {RADIUS_OPTIONS.map((r) => (
                <option key={r} value={r}>
                  {r / 1000} km
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleUseMyLocation}
              disabled={locating}
              className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-3.5 text-xs font-bold text-[var(--ap-primary)] hover:border-[var(--ap-primary)]"
            >
              <LocateFixed className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{locating ? 'Locating…' : userLocation ? 'Location on' : 'Use my location'}</span>
            </button>
          </div>
        </div>
      </section>

      {error && (
        <div role="alert" className="rounded-2xl border border-[var(--ap-not-usable-border)] bg-[var(--ap-not-usable-bg)] p-4 text-sm font-semibold text-[var(--ap-not-usable-text)]">
          {error}
        </div>
      )}

      {loading && !response && (
        <LoadingSkeleton variant="discover" label="Searching accessible destinations…" />
      )}

      {/* Results Area */}
      {response && (
        <section aria-labelledby="discover-results-heading" className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-1">
              <h2 id="discover-results-heading" className="text-xl font-extrabold">
                {response.scenario.categoryLabel} ({response.totalCandidates})
              </h2>
              <p className="text-xs text-[var(--ap-text-secondary)]">
                Center: {response.searchCenterLabel} · Radius: {response.scenario.radiusMeters / 1000} km · Parsed via{' '}
                {response.scenario.parserSource === 'gemini' ? 'Gemini' : 'local rules'}
              </p>
            </div>

            {/* Mobile list/map toggle */}
            <div className="flex gap-2 lg:hidden">
              <button
                type="button"
                aria-pressed={mobileView === 'list'}
                onClick={() => setMobileView('list')}
                className={`inline-flex min-h-[48px] items-center gap-1.5 rounded-full border px-4 text-xs font-bold ${
                  mobileView === 'list'
                    ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                    : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)]'
                }`}
              >
                <ListIcon className="h-4 w-4" aria-hidden="true" />
                <span>List</span>
              </button>
              <button
                type="button"
                aria-pressed={mobileView === 'map'}
                onClick={() => setMobileView('map')}
                className={`inline-flex min-h-[48px] items-center gap-1.5 rounded-full border px-4 text-xs font-bold ${
                  mobileView === 'map'
                    ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                    : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)]'
                }`}
              >
                <MapIcon className="h-4 w-4" aria-hidden="true" />
                <span>Map</span>
              </button>
            </div>
          </div>

          {/* Safety disclaimer */}
          <div className="flex items-start gap-2.5 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/75 px-4 py-3 text-xs text-[var(--ap-text-secondary)]">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ap-primary)]" aria-hidden="true" />
            <p>{response.safetyDisclaimer}</p>
          </div>

          {/* Classification & Evidence Source Filter Bars */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter results by match classification">
              {(
                [
                  ['all', `All (${response.totalCandidates})`],
                  ['confirmed_match', `Confirmed Match (${response.confirmedCount})`],
                  ['partial_match', `Partial Match (${response.partialCount})`],
                  ['unknown', `Unknown (${response.unknownCount})`],
                  ['known_barrier', `Known Barrier (${response.knownBarrierCount})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={classFilter === key}
                  onClick={() => setClassFilter(key)}
                  className={`ap-btn-interactive inline-flex min-h-[48px] items-center rounded-full border px-3.5 text-xs font-bold ${
                    classFilter === key
                      ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                      : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter results by evidence source">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--ap-text-muted)]">
                Source:
              </span>
              {(
                [
                  ['all', 'All sources'],
                  ['verified', 'Verified AccessPulse'],
                  ['google', 'Google Places'],
                  ['needs_verification', 'Needs verification'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={sourceFilter === key}
                  onClick={() => setSourceFilter(key)}
                  className={`ap-btn-interactive inline-flex min-h-[48px] items-center rounded-full border px-3 text-xs font-semibold ${
                    sourceFilter === key
                      ? 'border-[var(--ap-primary)] bg-[var(--ap-primary-soft)] text-[var(--ap-primary)]'
                      : 'border-[var(--ap-border)] bg-[var(--ap-surface)] text-[var(--ap-text-secondary)] hover:border-[var(--ap-primary)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Prominent Request Assistance banner when no confirmed match exists */}
          {response.assistanceRecommended && (
            <div
              data-testid="discover-assistance-banner"
              className="flex flex-col gap-3 rounded-2xl border border-[var(--ap-help-border)] bg-[var(--ap-help-bg)] p-4 text-[var(--ap-help-text)] sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="space-y-1">
                <p className="text-sm font-extrabold">
                  No fully verified match found yet — Request Accessibility Assistance
                </p>
                <p className="text-xs leading-relaxed">
                  Never guess at the entrance. Request community verification for any place below or prepare a facility enquiry draft for the exact missing attributes.
                </p>
              </div>
              <button
                type="button"
                onClick={openGenericAssistance}
                className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-full bg-[var(--ap-primary)] px-4 text-xs font-bold text-[var(--ap-primary-fg)] hover:bg-[var(--ap-primary-hover)]"
              >
                <HandHelping className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Request Assistance</span>
              </button>
            </div>
          )}

          {/* Responsive List + Sticky Map Grid */}
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
            <div className={`space-y-4 lg:col-span-7 ${mobileView === 'map' ? 'hidden lg:block' : ''}`}>
              {filteredResults.length === 0 ? (
                <div className="ap-card space-y-3 p-6 text-center">
                  <p className="text-base font-bold">No destinations match this filter</p>
                  <p className="text-xs text-[var(--ap-text-secondary)]">
                    Widen your search radius, pick "All", or request verification of a specific place.
                  </p>
                </div>
              ) : (
                filteredResults.map((r, idx) => {
                  const meta = CLASSIFICATION_META[r.classification];
                  const ClassIcon = meta.Icon;
                  const isSel = r.place.placeId === selectedPlaceId;
                  return (
                    <article
                      key={r.place.placeId}
                      data-testid={`discover-result-${r.classification}`}
                      onClick={() => setSelectedPlaceId(r.place.placeId)}
                      style={{ ['--stagger-index' as string]: idx }}
                      className={`ap-card ap-card-interactive ap-stagger-item space-y-3.5 p-4 sm:p-5 ${
                        isSel ? 'border-[var(--ap-primary)] ring-2 ring-[var(--ap-primary)]/20' : ''
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <span
                            style={{
                              backgroundColor: meta.bg,
                              borderColor: meta.border,
                              color: meta.text,
                            }}
                            className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-extrabold"
                          >
                            <ClassIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>{meta.label}</span>
                          </span>
                          <h3 className="text-lg font-extrabold leading-snug text-[var(--ap-text)]">
                            {r.place.name}
                          </h3>
                          <p className="flex flex-wrap items-center gap-2 text-xs text-[var(--ap-text-secondary)]">
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              {r.place.formattedAddress}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-bold text-[var(--ap-text)]">
                              {formatDistance(r.distanceMeters)}
                            </span>
                            {r.contact?.openNow !== undefined && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 font-semibold">
                                  <Clock className="h-3 w-3" aria-hidden="true" />
                                  {r.contact.openNow ? 'Open now' : 'Closed now'}
                                </span>
                              </>
                            )}
                          </p>
                        </div>

                        <div className="text-right text-[11px] font-bold text-[var(--ap-text-muted)]">
                          <p>Evidence: {r.evidenceCompletenessScore}%</p>
                          <p>Match: {r.matchScore}%</p>
                        </div>
                      </div>

                      <p className="text-xs leading-relaxed text-[var(--ap-text)] sm:text-sm">
                        {r.explanation}
                      </p>

                      <div className="flex flex-wrap gap-1.5">
                        {r.allAttributes.map((attr) => (
                          <SourceBadge key={attr.key} attr={attr} />
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--ap-text-muted)]">
                        <span>{r.possibleEntrances.length} entrance / drop-off pin(s)</span>
                        {r.evidenceTimestamps.verifiedAuditAt && (
                          <span>Verified audit: {formatShortTime(r.evidenceTimestamps.verifiedAuditAt)}</span>
                        )}
                        {r.livePulseSummary && r.livePulseSummary.activeCount > 0 && (
                          <span>Live Pulse: {r.livePulseSummary.activeCount} active report(s)</span>
                        )}
                        <span>Google checked: {formatShortTime(r.evidenceTimestamps.googleRetrievedAt)}</span>
                      </div>

                      <div className="flex flex-wrap gap-2 pt-1">
                        <Link
                          to={`/places/${encodeURIComponent(r.place.placeId)}`}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full bg-[var(--ap-primary)] px-4 text-xs font-bold text-[var(--ap-primary-fg)] hover:bg-[var(--ap-primary-hover)]"
                        >
                          <span>Evidence & Journey Plan</span>
                          <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                        </Link>

                        {r.classification !== 'confirmed_match' && (
                          <button
                            type="button"
                            data-testid="request-verification-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              openAssistanceForPlace(r);
                            }}
                            className="ap-btn-interactive inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-xs font-bold text-[var(--ap-primary)] hover:border-[var(--ap-primary)]"
                          >
                            <HandHelping className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>Request verification</span>
                          </button>
                        )}

                        <Link
                          to={`/pulse?placeId=${encodeURIComponent(r.place.placeId)}`}
                          onClick={(e) => e.stopPropagation()}
                          className="ap-btn-interactive inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-border)] bg-[var(--ap-surface)] px-3.5 text-xs font-semibold text-[var(--ap-text)] hover:border-[var(--ap-primary)]"
                        >
                          <Radio className="h-3.5 w-3.5 shrink-0 text-[var(--ap-primary)]" aria-hidden="true" />
                          <span>Report Pulse</span>
                        </Link>

                        {r.contact?.phoneNumber && (
                          <a
                            href={`tel:${r.contact.phoneNumber.replace(/\s+/g, '')}`}
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-border)] bg-[var(--ap-surface)] px-3.5 text-xs font-semibold text-[var(--ap-text)]"
                          >
                            <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>{r.contact.phoneNumber}</span>
                          </a>
                        )}
                      </div>
                    </article>
                  );
                })
              )}
            </div>

            <div className={`lg:sticky lg:top-24 lg:col-span-5 ${mobileView === 'list' ? 'hidden lg:block' : ''}`}>
              <DiscoveryMap
                center={response.searchCenter}
                results={filteredResults}
                selectedPlaceId={selectedPlaceId}
                onSelectPlace={(id) => {
                  setSelectedPlaceId(id);
                  setMobileView('list');
                }}
              />
            </div>
          </div>
        </section>
      )}

      {/* Community Assistance Request Tracker */}
      <section aria-labelledby="requests-tracker-heading" className="ap-card space-y-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="requests-tracker-heading" className="text-lg font-extrabold">
              Community Verification Requests ({requests.length})
            </h2>
            <p className="text-xs text-[var(--ap-text-secondary)]">
              Lifecycle: {ASSISTANCE_REQUEST_STATUSES.map((s) => STATUS_LABELS[s]).join(' → ')}
            </p>
          </div>
        </div>

        {requests.length === 0 ? (
          <p className="text-xs text-[var(--ap-text-muted)]">
            No active community verification requests yet. Request verification on any partial or unknown destination above.
          </p>
        ) : (
          <ul className="space-y-3" data-testid="assistance-requests-list">
            {requests.map((req) => {
              const nextAction = NEXT_STATUS_ACTION[req.status];
              return (
                <li
                  key={req.requestId}
                  className="flex flex-col gap-2 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/40 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-extrabold text-[var(--ap-text)]">{req.placeName}</span>
                      <span className="rounded-full border border-[var(--ap-primary)]/40 bg-[var(--ap-primary-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--ap-primary)]">
                        {STATUS_LABELS[req.status]}
                      </span>
                    </div>
                    <p className="text-[var(--ap-text-secondary)]">
                      Missing: {req.missingAttributes.join(', ')} · Updated {formatShortTime(req.updatedAt)}
                    </p>
                    {req.assignedToName && (
                      <p className="text-[var(--ap-text-muted)]">Assigned to: {req.assignedToName}</p>
                    )}
                  </div>

                  {nextAction && (
                    <button
                      type="button"
                      disabled={reqBusyId === req.requestId}
                      onClick={() => void handleAdvanceRequest(req)}
                      className="inline-flex min-h-[48px] shrink-0 items-center justify-center rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-xs font-bold text-[var(--ap-primary)] hover:border-[var(--ap-primary)] disabled:opacity-60"
                    >
                      {nextAction.label}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {modalTarget && (
        <AssistanceRequestModal
          open={Boolean(modalTarget)}
          onClose={() => setModalTarget(null)}
          place={modalTarget.place}
          profilePreset={profile.preset}
          category={modalTarget.category}
          language={language}
          initialMissingAttributes={modalTarget.missingAttributes}
          onCreated={() => void loadRequests()}
        />
      )}
    </div>
  );
}
