import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  Building2,
  Compass,
  Hospital,
  Map as MapIcon,
  MapPin,
  Search,
  ShieldCheck,
  TrainFront,
  Video,
} from 'lucide-react';
import type { Place, PlaceSummaryResponse } from '@accesspulse/shared';
import { getPlaceSummary, searchPlaces } from '../lib/api';
import { useProfile } from '../lib/profile-context';
import { useAnnouncer } from '../lib/live-region';
import { PageHeader } from '../components/PageHeader';
import { BadgePill } from '../components/BadgePill';
import { ProfileQuickBar } from '../components/ProfileQuickBar';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { StatusCard } from '../components/StatusCard';
import { EntranceWayfindingMap, PlacesOverviewMap } from '../components/EntranceWayfindingMap';
import { VerdictBanner } from '../components/VerdictBanner';

function categoryIcon(category?: string) {
  const c = (category ?? '').toLowerCase();
  if (c.includes('hospital') || c.includes('clinic')) return Hospital;
  if (c.includes('metro') || c.includes('station') || c.includes('transit')) return TrainFront;
  return Building2;
}

export function MapExplorerPage() {
  const { profile, switchPreset } = useProfile();
  const { announce } = useAnnouncer();

  const [query, setQuery] = useState('');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [places, setPlaces] = useState<Place[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [selectedEntranceId, setSelectedEntranceId] = useState<string | null>(null);
  const [summary, setSummary] = useState<PlaceSummaryResponse | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);

  const loadPlaces = useCallback(async (searchText: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await searchPlaces(searchText);
      setPlaces(res.places);
      setSelectedPlaceId((prev) =>
        prev && res.places.some((p) => p.placeId === prev)
          ? prev
          : res.places[0]?.placeId ?? null,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load map places.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadPlaces(query), query ? 200 : 0);
    return () => window.clearTimeout(timer);
  }, [query, loadPlaces]);

  useEffect(() => {
    if (!selectedPlaceId) {
      setSummary(null);
      return;
    }
    let active = true;
    setSummaryLoading(true);
    getPlaceSummary(selectedPlaceId, profile)
      .then((res) => {
        if (!active) return;
        setSummary(res);
        setSelectedEntranceId(res.bestEntranceId ?? res.entrances[0]?.entrance.entranceId ?? null);
      })
      .catch(() => {
        if (active) setSummary(null);
      })
      .finally(() => {
        if (active) setSummaryLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedPlaceId, profile]);

  const visiblePlaces = verifiedOnly
    ? places.filter((p) => p.hasVerifiedAudit === true)
    : places;

  return (
    <div className="space-y-6 pb-8">
      <PageHeader
        eyebrow="Interactive Map"
        eyebrowIcon={<MapIcon className="h-3.5 w-3.5" />}
        title="Accessibility Map"
        subtitle="Explore nearby places and inspect entrance-level pins, vehicle drop-off points, and profile-specific verdicts. Switches cleanly between Google Maps and an accessible schematic view."
        primaryAction={
          <Link
            to="/discover"
            className="ap-btn-interactive inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[var(--ap-primary)] px-5 text-sm font-bold text-[var(--ap-primary-fg)] hover:bg-[var(--ap-primary-hover)]"
          >
            <Compass className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Scenario Discover</span>
          </Link>
        }
      />

      {/* Search & Filters */}
      <section aria-label="Map search and filters" className="ap-card space-y-4 p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <label htmlFor="map-place-search" className="sr-only">
              Search places on the map
            </label>
            <Search
              className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ap-text-muted)]"
              aria-hidden="true"
            />
            <input
              id="map-place-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search hospitals, offices, metro stations…"
              className="min-h-[48px] w-full rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] pl-11 pr-4 text-sm text-[var(--ap-text)] placeholder:text-[var(--ap-text-muted)]"
            />
          </div>

          <button
            type="button"
            aria-pressed={verifiedOnly}
            onClick={() => setVerifiedOnly((v) => !v)}
            className={`ap-btn-interactive inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-full border px-4 text-sm font-semibold ${
              verifiedOnly
                ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)]'
            }`}
          >
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{verifiedOnly ? 'Video verified only' : 'Video verified'}</span>
          </button>
        </div>

        <ProfileQuickBar
          activePreset={profile.preset}
          onSelect={(preset) => void switchPreset(preset)}
          label="Show entrance verdicts for"
        />
      </section>

      {loading && <LoadingSkeleton variant="discover" label="Loading map places…" />}

      {error && (
        <StatusCard
          tone="error"
          title="Map unavailable"
          description={error}
          onRetry={() => void loadPlaces(query)}
        />
      )}

      {!loading && !error && visiblePlaces.length === 0 && (
        <StatusCard
          icon={<MapPin className="h-8 w-8" />}
          title="No places match your filter"
          description="Clear the search text or turn off Video verified only to view all destinations."
        />
      )}

      {!loading && !error && visiblePlaces.length > 0 && (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          {/* Map Column */}
          <div className="space-y-5 lg:col-span-7">
            <PlacesOverviewMap places={visiblePlaces} />

            {summary && (
              <div className="space-y-4">
                <EntranceWayfindingMap
                  place={summary.place}
                  entrances={summary.entrances}
                  bestEntranceId={summary.bestEntranceId}
                  selectedEntranceId={selectedEntranceId}
                  onSelectEntrance={(id) => {
                    setSelectedEntranceId(id);
                    const found = summary.entrances.find((e) => e.entrance.entranceId === id);
                    if (found) announce(`Selected ${found.entrance.label}`);
                  }}
                />
              </div>
            )}
          </div>

          {/* Place List & Selected Entrance Summary */}
          <div className="space-y-4 lg:col-span-5">
            {summaryLoading && (
              <div className="ap-card p-4 text-xs font-semibold text-[var(--ap-text-muted)]">
                Loading entrance details…
              </div>
            )}

            {summary && !summaryLoading && (
              <section
                aria-label={`Selected place: ${summary.place.name}`}
                className="ap-card space-y-4 border-[var(--ap-primary-border)] p-4 sm:p-5"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <BadgePill
                      tone={summary.entrances.some((e) => Boolean(e.auditId)) ? 'verified' : 'google'}
                      icon={
                        summary.entrances.some((e) => Boolean(e.auditId)) ? (
                          <ShieldCheck className="h-3 w-3" />
                        ) : (
                          <MapPin className="h-3 w-3" />
                        )
                      }
                    >
                      {summary.entrances.some((e) => Boolean(e.auditId))
                        ? 'Video verified'
                        : 'Google Maps baseline'}
                    </BadgePill>
                  </div>
                  <h2 className="text-lg font-extrabold text-[var(--ap-text)]">
                    {summary.place.name}
                  </h2>
                  <p className="text-xs text-[var(--ap-text-secondary)]">
                    {summary.place.formattedAddress}
                  </p>
                </div>

                <VerdictBanner verdict={summary.overallVerdict} compact />

                <div className="flex flex-wrap gap-2">
                  <Link
                    to={`/places/${encodeURIComponent(summary.place.placeId)}`}
                    className="ap-btn-interactive inline-flex min-h-[48px] flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--ap-primary)] px-4 text-xs font-bold text-[var(--ap-primary-fg)] hover:bg-[var(--ap-primary-hover)]"
                  >
                    <span>Open full details</span>
                    <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </Link>
                  <Link
                    to={`/capture?placeId=${encodeURIComponent(summary.place.placeId)}&placeName=${encodeURIComponent(summary.place.name)}&address=${encodeURIComponent(summary.place.formattedAddress)}`}
                    className="ap-btn-interactive inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-xs font-bold text-[var(--ap-text)] hover:border-[var(--ap-primary)]"
                  >
                    <Video className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Film route</span>
                  </Link>
                </div>
              </section>
            )}

            <div className="space-y-2">
              <h2 className="px-1 text-sm font-extrabold text-[var(--ap-text)]">
                Places ({visiblePlaces.length})
              </h2>
              <ul className="space-y-2.5">
                {visiblePlaces.map((place, index) => {
                  const Icon = categoryIcon(place.category);
                  const isSelected = place.placeId === selectedPlaceId;
                  return (
                    <li
                      key={place.placeId}
                      className="ap-stagger-item"
                      style={{ ['--stagger-index' as string]: index }}
                    >
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => {
                          setSelectedPlaceId(place.placeId);
                          announce(`Selected ${place.name}`);
                        }}
                        className={`ap-card ap-card-interactive flex min-h-[48px] w-full items-start gap-3 p-3.5 text-left ${
                          isSelected
                            ? 'border-[var(--ap-primary)] bg-[var(--ap-primary-soft)]/50 ring-2 ring-[var(--ap-primary)]/20'
                            : ''
                        }`}
                      >
                        <span
                          className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--ap-primary-soft)] text-[var(--ap-primary)]"
                          aria-hidden="true"
                        >
                          <Icon className="h-4.5 w-4.5" />
                        </span>
                        <span className="min-w-0 flex-1 space-y-1">
                          <span className="block truncate text-sm font-bold text-[var(--ap-text)]">
                            {place.name}
                          </span>
                          <span className="block line-clamp-1 text-xs text-[var(--ap-text-secondary)]">
                            {place.formattedAddress}
                          </span>
                          <span className="inline-flex flex-wrap gap-1.5 pt-0.5">
                            {place.hasVerifiedAudit ? (
                              <BadgePill tone="verified" icon={<ShieldCheck className="h-3 w-3" />}>
                                Video verified
                              </BadgePill>
                            ) : (
                              <BadgePill tone="google" icon={<MapPin className="h-3 w-3" />}>
                                Maps baseline
                              </BadgePill>
                            )}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
