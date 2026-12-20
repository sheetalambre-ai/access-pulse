import { useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronRight,
  Compass,
  ExternalLink,
  Info,
  Layers,
  Loader2,
  Map as MapIcon,
  Navigation,
} from 'lucide-react';
import type { EntranceSummaryCard, GeoPoint, InformationSourceType, Place } from '@accesspulse/shared';
import { useAnnouncer } from '../lib/live-region';
import { useAccessibility } from '../lib/accessibility-context';
import { GoogleEntranceMap, GooglePlacesOverviewMap } from '../maps/GoogleEntranceMap';
import {
  SvgEntranceMapFallback,
  SvgPlacesOverviewFallback,
  VERDICT_PIN_STYLES,
} from '../maps/SvgEntranceMapFallback';
import { useGoogleMapsMode } from '../maps/useGoogleMapsMode';

function buildDirectionsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}

interface EntranceWayfindingMapProps {
  place: Place;
  entrances: EntranceSummaryCard[];
  bestEntranceId: string | null;
  selectedEntranceId: string | null;
  onSelectEntrance: (entranceId: string) => void;
  fallbackDropOffPoint?: GeoPoint;
  dropOffSourceType?: InformationSourceType;
}

export function EntranceWayfindingMap({
  place,
  entrances,
  bestEntranceId,
  selectedEntranceId,
  onSelectEntrance,
  fallbackDropOffPoint,
  dropOffSourceType,
}: EntranceWayfindingMapProps) {
  const { announce } = useAnnouncer();
  const { prefs } = useAccessibility();
  const headingId = useId();
  const {
    effectiveMode,
    fallbackNotice,
    isLoading,
    toggleMode,
    reportMapError,
  } = useGoogleMapsMode({ preferSchematic: prefs.screenReaderSupport });

  const activeId = selectedEntranceId ?? bestEntranceId ?? entrances[0]?.entrance.entranceId ?? null;
  const activeCard =
    entrances.find((c) => c.entrance.entranceId === activeId) ?? entrances[0] ?? null;

  const directionsUrl = useMemo(() => {
    const target =
      activeCard?.entrance.dropOffPoint ??
      activeCard?.entrance.location ??
      fallbackDropOffPoint ??
      place.location;
    return buildDirectionsUrl(target.lat, target.lng);
  }, [activeCard, fallbackDropOffPoint, place.location]);

  const unverifiedDropOffNote =
    !activeCard?.entrance.dropOffPoint &&
    dropOffSourceType === 'google_places' &&
    fallbackDropOffPoint
      ? 'Google Places drop-off (unverified route)'
      : null;

  const handleToggleMode = () => {
    const result = toggleMode();
    announce(result.announcement);
  };

  return (
    <section
      data-testid="entrance-map-container"
      data-map-mode={effectiveMode}
      aria-labelledby={headingId}
      className="ap-card overflow-hidden rounded-3xl"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--ap-border)] px-4 py-3.5 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--ap-primary-soft)] text-[var(--ap-primary)]"
            aria-hidden="true"
          >
            <Compass className="h-4.5 w-4.5" />
          </span>
          <div className="min-w-0">
            <h2 id={headingId} className="truncate text-sm font-bold leading-tight text-[var(--ap-text)]">
              Last 100m Spatial Map
            </h2>
            <p className="text-xs text-[var(--ap-text-muted)]">
              {effectiveMode === 'google'
                ? 'Interactive Google Map · pin-accurate gates'
                : 'Select a gate pin to preview drop-off path'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="map-mode-toggle"
            aria-label={
              effectiveMode === 'google'
                ? 'Switch to Accessible Schematic map'
                : 'Switch to Interactive Map'
            }
            onClick={handleToggleMode}
            className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-border)] bg-[var(--ap-surface-muted)] px-3.5 text-xs font-semibold text-[var(--ap-text)] transition-colors hover:border-[var(--ap-primary)] hover:text-[var(--ap-primary)]"
          >
            {effectiveMode === 'google' ? (
              <>
                <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Accessible Schematic</span>
              </>
            ) : (
              <>
                <MapIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Interactive Map</span>
              </>
            )}
          </button>

          <a
            href={directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            title="Open drop-off directions in Google Maps"
            className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-border)] bg-[var(--ap-surface-muted)] px-3.5 text-xs font-semibold text-[var(--ap-text)] transition-colors hover:border-[var(--ap-primary)]"
          >
            <Navigation className="h-3.5 w-3.5 shrink-0 text-[var(--ap-primary)]" aria-hidden="true" />
            <span>Directions</span>
            <ExternalLink className="h-3 w-3 shrink-0 opacity-70" aria-hidden="true" />
          </a>
        </div>
      </div>

      {/* Non-alarmist fallback notice */}
      {unverifiedDropOffNote && (
        <div
          role="status"
          className="flex items-start gap-2 border-b border-[var(--ap-help-border)]/40 bg-[var(--ap-help-bg)] px-4 py-2 text-xs font-semibold text-[var(--ap-help-text)] sm:px-5"
        >
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{unverifiedDropOffNote}</span>
        </div>
      )}
      {fallbackNotice && effectiveMode === 'schematic' && (
        <div
          data-testid="map-fallback-notice"
          role="status"
          className="flex items-start gap-2 border-b border-[var(--ap-border)] bg-[var(--ap-primary-soft)]/70 px-4 py-2 text-xs text-[var(--ap-text)] sm:px-5"
        >
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ap-primary)]" aria-hidden="true" />
          <span>{fallbackNotice}</span>
        </div>
      )}

      {/* Subtle loading strip while Google Maps initializes */}
      {isLoading && (
        <div
          role="status"
          className="flex items-center gap-2 border-b border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/70 px-4 py-2 text-xs text-[var(--ap-text-muted)] sm:px-5"
        >
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--ap-primary)]" aria-hidden="true" />
          <span>Loading interactive map…</span>
        </div>
      )}

      {/* Map Canvas */}
      {effectiveMode === 'google' ? (
        <GoogleEntranceMap
          place={place}
          entrances={entrances}
          bestEntranceId={bestEntranceId}
          selectedEntranceId={selectedEntranceId}
          onSelectEntrance={onSelectEntrance}
          onMapError={reportMapError}
        />
      ) : (
        <SvgEntranceMapFallback
          place={place}
          entrances={entrances}
          bestEntranceId={bestEntranceId}
          selectedEntranceId={selectedEntranceId}
          onSelectEntrance={onSelectEntrance}
        />
      )}

      {/* Accessible structured entrance list for Screen Reader Support */}
      {prefs.screenReaderSupport && entrances.length > 0 && (
        <div
          data-testid="sr-entrance-list"
          className="border-t border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/40 px-4 py-3.5 sm:px-5"
        >
          <p className="mb-2 text-xs font-extrabold uppercase tracking-wider text-[var(--ap-primary)]">
            Accessible Entrance List (screen-reader order)
          </p>
          <ol className="space-y-2">
            {entrances.map((card) => {
              const style = VERDICT_PIN_STYLES[card.verdict.status];
              const isSelected = card.entrance.entranceId === activeId;
              return (
                <li key={card.entrance.entranceId}>
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      onSelectEntrance(card.entrance.entranceId);
                      announce(`${card.entrance.label}: ${style.label}. ${card.verdict.oneLineReason}`);
                    }}
                    className={`flex min-h-[48px] w-full flex-col items-start gap-0.5 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                      isSelected
                        ? 'border-[var(--ap-primary)] bg-[var(--ap-primary-soft)] text-[var(--ap-text)]'
                        : 'border-[var(--ap-border-strong)]/60 bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)]'
                    }`}
                  >
                    <span className="text-sm font-bold">
                      {card.entrance.label} — {style.label}
                    </span>
                    <span className="text-xs text-[var(--ap-text-muted)]">
                      {card.entrance.dropOffLandmark
                        ? `Drop-off: ${card.entrance.dropOffLandmark}. `
                        : ''}
                      {card.verdict.oneLineReason}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {/* Selected entrance quick bar */}
      {activeCard && (
        <div className="flex items-center justify-between gap-3 border-t border-[var(--ap-border)] bg-[var(--ap-surface)] px-4 py-3.5 sm:px-5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-[var(--ap-text)]">
                {activeCard.entrance.label}
              </span>
              {activeCard.entrance.entranceId === bestEntranceId &&
                activeCard.verdict.status !== 'not_usable' && (
                  <span className="rounded-full bg-[var(--ap-primary-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--ap-primary)]">
                    Recommended
                  </span>
                )}
            </div>
            <p className="mt-0.5 truncate text-xs text-[var(--ap-text-muted)]">
              {activeCard.findingCount} barrier(s) · {activeCard.positiveCount} positive feature(s)
            </p>
          </div>
          <Link
            to={`/evidence/${activeCard.entrance.entranceId}`}
            className="inline-flex min-h-[48px] shrink-0 items-center gap-1 rounded-full bg-[var(--ap-primary)] px-4 text-xs font-semibold text-[var(--ap-primary-fg)] transition-colors hover:bg-[var(--ap-primary-hover)]"
          >
            <span>Evidence</span>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      )}

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/60 px-4 py-2 text-[11px] font-medium text-[var(--ap-text-muted)] sm:px-5">
        {(['usable', 'usable_with_help', 'not_usable', 'unknown'] as const).map((status) => {
          const style = VERDICT_PIN_STYLES[status];
          const Icon = style.Icon;
          return (
            <span key={status} className="inline-flex items-center gap-1">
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
    </section>
  );
}

interface PlacesOverviewMapProps {
  places: Place[];
}

export function PlacesOverviewMap({ places }: PlacesOverviewMapProps) {
  const { announce } = useAnnouncer();
  const [selectedId, setSelectedId] = useState<string | null>(places[0]?.placeId ?? null);
  const {
    effectiveMode,
    fallbackNotice,
    isLoading,
    toggleMode,
    reportMapError,
  } = useGoogleMapsMode();

  const activePlace = places.find((p) => p.placeId === selectedId) ?? places[0];
  if (places.length === 0) return null;

  const handleToggleMode = () => {
    const result = toggleMode();
    announce(result.announcement);
  };

  return (
    <div
      data-testid="places-overview-map-container"
      data-map-mode={effectiveMode}
      className="ap-card overflow-hidden rounded-3xl"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ap-border)] px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <p className="text-sm font-bold text-[var(--ap-text)]">Verified Places Map</p>
          <p className="text-xs text-[var(--ap-text-muted)]">
            {effectiveMode === 'google'
              ? 'Interactive Google Map'
              : 'Accessible schematic overview'}
          </p>
        </div>

        <button
          type="button"
          data-testid="map-mode-toggle"
          aria-label={
            effectiveMode === 'google'
              ? 'Switch to Accessible Schematic map'
              : 'Switch to Interactive Map'
          }
          onClick={handleToggleMode}
          className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-border)] bg-[var(--ap-surface-muted)] px-3.5 text-xs font-semibold text-[var(--ap-text)] transition-colors hover:border-[var(--ap-primary)] hover:text-[var(--ap-primary)]"
        >
          {effectiveMode === 'google' ? (
            <>
              <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Accessible Schematic</span>
            </>
          ) : (
            <>
              <MapIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Interactive Map</span>
            </>
          )}
        </button>
      </div>

      {fallbackNotice && effectiveMode === 'schematic' && (
        <div
          data-testid="map-fallback-notice"
          role="status"
          className="flex items-start gap-2 border-b border-[var(--ap-border)] bg-[var(--ap-primary-soft)]/70 px-4 py-2 text-xs text-[var(--ap-text)] sm:px-5"
        >
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ap-primary)]" aria-hidden="true" />
          <span>{fallbackNotice}</span>
        </div>
      )}

      {isLoading && (
        <div
          role="status"
          className="flex items-center gap-2 border-b border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/70 px-4 py-2 text-xs text-[var(--ap-text-muted)] sm:px-5"
        >
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--ap-primary)]" aria-hidden="true" />
          <span>Loading interactive map…</span>
        </div>
      )}

      {effectiveMode === 'google' ? (
        <GooglePlacesOverviewMap
          places={places}
          selectedPlaceId={activePlace?.placeId ?? null}
          onSelectPlace={setSelectedId}
          onMapError={reportMapError}
        />
      ) : (
        <SvgPlacesOverviewFallback
          places={places}
          selectedPlaceId={activePlace?.placeId ?? null}
          onSelectPlace={setSelectedId}
        />
      )}

      {activePlace && (
        <div className="flex items-center justify-between gap-3 border-t border-[var(--ap-border)] bg-[var(--ap-surface)] px-4 py-3.5 sm:px-5">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-[var(--ap-text)]">{activePlace.name}</p>
            <p className="truncate text-xs text-[var(--ap-text-muted)]">
              {activePlace.category ?? 'Public place'} · {activePlace.formattedAddress}
            </p>
          </div>
          <Link
            to={`/places/${activePlace.placeId}`}
            className="inline-flex min-h-[48px] shrink-0 items-center gap-1 rounded-full bg-[var(--ap-primary)] px-4 text-xs font-semibold text-[var(--ap-primary-fg)] hover:bg-[var(--ap-primary-hover)]"
          >
            <span>Open</span>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      )}
    </div>
  );
}
