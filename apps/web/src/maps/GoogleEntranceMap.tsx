import { useEffect, useRef } from 'react';
import { MapPin } from 'lucide-react';
import type { EntranceSummaryCard, Place, VerdictStatus } from '@accesspulse/shared';
import { useAnnouncer } from '../lib/live-region';
import { useTheme } from '../lib/theme-context';
import {
  getGoogleMaps,
  onGoogleMapsAuthFailure,
  type GoogleInfoWindowInstance,
  type GoogleLatLngLiteral,
  type GoogleMapInstance,
  type GoogleMapTypeStyle,
  type GoogleMarkerInstance,
  type GooglePolylineInstance,
} from './googleMapsLoader';
import { shortGateLabel, VERDICT_PIN_STYLES } from './SvgEntranceMapFallback';

const DARK_MAP_STYLES: GoogleMapTypeStyle[] = [
  { elementType: 'geometry', stylers: [{ color: '#141d2f' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#141d2f' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#94a3b8' }] },
  {
    featureType: 'road',
    elementType: 'geometry',
    stylers: [{ color: '#24324d' }],
  },
  {
    featureType: 'road.highway',
    elementType: 'geometry',
    stylers: [{ color: '#2d3f60' }],
  },
  {
    featureType: 'water',
    elementType: 'geometry',
    stylers: [{ color: '#0f172a' }],
  },
  {
    featureType: 'poi.park',
    elementType: 'geometry',
    stylers: [{ color: '#122926' }],
  },
];

const LIGHT_MAP_STYLES: GoogleMapTypeStyle[] = [
  { featureType: 'poi.business', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit.station', stylers: [{ visibility: 'on' }] },
];

function verdictGlyphPath(status: VerdictStatus): string {
  switch (status) {
    case 'usable':
      return '<path d="M13 18.5l3.2 3.2L23.5 14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>';
    case 'usable_with_help':
      return '<path d="M18 12.2v6.6" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><circle cx="18" cy="22.5" r="1.5" fill="currentColor"/>';
    case 'not_usable':
      return '<path d="M14 14l8 8M22 14l-8 8" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>';
    case 'unknown':
    default:
      return '<path d="M15.4 15.2a2.8 2.8 0 0 1 5.4.8c0 1.8-2.8 2.1-2.8 4" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><circle cx="18" cy="23.2" r="1.4" fill="currentColor"/>';
  }
}

function buildEntranceMarkerSvg(
  status: VerdictStatus,
  selected: boolean,
  isBest: boolean,
): string {
  const palette = VERDICT_PIN_STYLES[status];
  const bg = selected ? '#0d6e66' : palette.hexFill;
  const stroke = selected ? '#ffffff' : palette.hexStroke;
  const fg = selected ? '#ffffff' : palette.hexText;
  const outerRing = selected
    ? '<circle cx="18" cy="18" r="16.5" fill="none" stroke="#0d6e66" stroke-width="2.5" opacity="0.45"/>'
    : isBest
      ? '<circle cx="18" cy="18" r="16.5" fill="none" stroke="#059669" stroke-width="1.8" stroke-dasharray="3 2" opacity="0.7"/>'
      : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="44" viewBox="0 0 36 44">
    ${outerRing}
    <path d="M18 42 L13 31 L23 31 Z" fill="${selected ? '#0d6e66' : palette.hexStroke}"/>
    <circle cx="18" cy="18" r="13.5" fill="${bg}" stroke="${stroke}" stroke-width="2.4"/>
    <g style="color:${fg}" color="${fg}">${verdictGlyphPath(status)}</g>
  </svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function buildDropOffMarkerSvg(selected: boolean): string {
  const color = selected ? '#0d6e66' : '#475569';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="8" fill="#ffffff" stroke="${color}" stroke-width="3"/>
    <circle cx="12" cy="12" r="3" fill="${color}"/>
  </svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function buildPlaceMarkerSvg(selected: boolean): string {
  const fill = selected ? '#0d6e66' : '#ffffff';
  const stroke = selected ? '#ffffff' : '#0d6e66';
  const inner = selected ? '#ffffff' : '#0d6e66';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="44" viewBox="0 0 36 44">
    ${selected ? '<circle cx="18" cy="18" r="16.5" fill="none" stroke="#0d6e66" stroke-width="2.5" opacity="0.4"/>' : ''}
    <path d="M18 42 L13 31 L23 31 Z" fill="#0d6e66"/>
    <circle cx="18" cy="18" r="13" fill="${fill}" stroke="${stroke}" stroke-width="2.5"/>
    <circle cx="18" cy="18" r="4.5" fill="${inner}"/>
  </svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function createEntranceInfoContent(card: EntranceSummaryCard, isBest: boolean): HTMLElement {
  const style = VERDICT_PIN_STYLES[card.verdict.status];
  const wrapper = document.createElement('div');
  wrapper.style.fontFamily = '"Plus Jakarta Sans", system-ui, sans-serif';
  wrapper.style.maxWidth = '220px';
  wrapper.style.color = '#0f172a';
  wrapper.style.lineHeight = '1.35';

  const title = document.createElement('div');
  title.style.fontWeight = '700';
  title.style.fontSize = '13px';
  title.textContent = card.entrance.label;
  wrapper.appendChild(title);

  const badge = document.createElement('div');
  badge.style.fontSize = '11px';
  badge.style.fontWeight = '700';
  badge.style.color = style.hexText;
  badge.style.marginTop = '2px';
  badge.textContent = isBest ? `${style.label} · Recommended` : style.label;
  wrapper.appendChild(badge);

  if (card.entrance.dropOffLandmark) {
    const landmark = document.createElement('div');
    landmark.style.fontSize = '11px';
    landmark.style.color = '#475569';
    landmark.style.marginTop = '4px';
    landmark.textContent = `Drop-off: ${card.entrance.dropOffLandmark}`;
    wrapper.appendChild(landmark);
  }
  return wrapper;
}

function createPlaceInfoContent(place: Place): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.style.fontFamily = '"Plus Jakarta Sans", system-ui, sans-serif';
  wrapper.style.maxWidth = '220px';
  wrapper.style.color = '#0f172a';
  wrapper.style.lineHeight = '1.35';

  const title = document.createElement('div');
  title.style.fontWeight = '700';
  title.style.fontSize = '13px';
  title.textContent = place.name;
  wrapper.appendChild(title);

  const meta = document.createElement('div');
  meta.style.fontSize = '11px';
  meta.style.color = '#475569';
  meta.style.marginTop = '2px';
  meta.textContent = place.category ?? 'Public place';
  wrapper.appendChild(meta);

  return wrapper;
}

export interface GoogleEntranceMapProps {
  place: Place;
  entrances: EntranceSummaryCard[];
  bestEntranceId: string | null;
  selectedEntranceId: string | null;
  onSelectEntrance: (entranceId: string) => void;
  onMapError: (reason: string) => void;
}

export function GoogleEntranceMap({
  place,
  entrances,
  bestEntranceId,
  selectedEntranceId,
  onSelectEntrance,
  onMapError,
}: GoogleEntranceMapProps) {
  const { announce } = useAnnouncer();
  const { theme } = useTheme();

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<GoogleMapInstance | null>(null);
  const infoWindowRef = useRef<GoogleInfoWindowInstance | null>(null);
  const markersRef = useRef<GoogleMarkerInstance[]>([]);
  const polylineRef = useRef<GooglePolylineInstance | null>(null);
  const onSelectRef = useRef(onSelectEntrance);
  const onErrorRef = useRef(onMapError);
  const announceRef = useRef(announce);
  const boundsFittedKeyRef = useRef<string>('');

  onSelectRef.current = onSelectEntrance;
  onErrorRef.current = onMapError;
  announceRef.current = announce;

  const activeId = selectedEntranceId ?? bestEntranceId ?? entrances[0]?.entrance.entranceId ?? null;

  // Listen for runtime auth failures from Google Maps SDK
  useEffect(() => {
    return onGoogleMapsAuthFailure((reason) => {
      onErrorRef.current(reason);
    });
  }, []);

  // Initialize map instance once
  useEffect(() => {
    const maps = getGoogleMaps();
    const el = containerRef.current;
    if (!maps || !el) {
      onErrorRef.current('Interactive map SDK is unavailable.');
      return;
    }

    try {
      const map = new maps.Map(el, {
        center: place.location,
        zoom: 18,
        styles: theme === 'dark' ? DARK_MAP_STYLES : LIGHT_MAP_STYLES,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
        zoomControl: true,
        gestureHandling: 'cooperative',
        clickableIcons: false,
        backgroundColor: theme === 'dark' ? '#0f1626' : '#f1f5f9',
      });
      mapRef.current = map;
      infoWindowRef.current = new maps.InfoWindow({ maxWidth: 240 });
    } catch {
      onErrorRef.current('Interactive map could not be initialized.');
    }

    return () => {
      markersRef.current.forEach((m) => {
        try {
          maps.event.clearInstanceListeners(m);
          m.setMap(null);
        } catch {
          // ignore
        }
      });
      markersRef.current = [];
      if (polylineRef.current) {
        polylineRef.current.setMap(null);
        polylineRef.current = null;
      }
      if (infoWindowRef.current) {
        infoWindowRef.current.close();
        infoWindowRef.current = null;
      }
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync dark/light map styling
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    try {
      map.setOptions({
        styles: theme === 'dark' ? DARK_MAP_STYLES : LIGHT_MAP_STYLES,
        backgroundColor: theme === 'dark' ? '#0f1626' : '#f1f5f9',
      });
    } catch {
      // ignore style update error
    }
  }, [theme]);

  // Render markers, drop-off polyline, and fit bounds
  useEffect(() => {
    const maps = getGoogleMaps();
    const map = mapRef.current;
    if (!maps || !map) return;

    try {
      // Clear previous overlays
      markersRef.current.forEach((m) => {
        maps.event.clearInstanceListeners(m);
        m.setMap(null);
      });
      markersRef.current = [];
      if (polylineRef.current) {
        polylineRef.current.setMap(null);
        polylineRef.current = null;
      }
      infoWindowRef.current?.close();

      const bounds = new maps.LatLngBounds();
      let pointCount = 0;

      entrances.forEach((card, idx) => {
        const isSelected = card.entrance.entranceId === activeId;
        const isBest =
          card.entrance.entranceId === bestEntranceId && card.verdict.status !== 'not_usable';
        const gatePos: GoogleLatLngLiteral = card.entrance.location ?? place.location;
        const dropPos = card.entrance.dropOffPoint;
        const style = VERDICT_PIN_STYLES[card.verdict.status];

        bounds.extend(gatePos);
        pointCount += 1;

        const markerSize = isSelected ? 42 : 34;
        const markerHeight = isSelected ? 52 : 42;

        const gateMarker = new maps.Marker({
          position: gatePos,
          map,
          title: `${card.entrance.label} — ${style.label}${isBest ? ' (Recommended)' : ''}`,
          zIndex: isSelected ? 30 : isBest ? 20 : 10 + idx,
          icon: {
            url: buildEntranceMarkerSvg(card.verdict.status, isSelected, isBest),
            scaledSize: new maps.Size(markerSize, markerHeight),
            anchor: new maps.Point(markerSize / 2, markerHeight - 2),
          },
        });

        gateMarker.addListener('click', () => {
          onSelectRef.current(card.entrance.entranceId);
          announceRef.current(
            `${card.entrance.label}: ${style.label}. ${card.verdict.oneLineReason}`,
          );
          if (infoWindowRef.current) {
            infoWindowRef.current.setContent(createEntranceInfoContent(card, isBest));
            infoWindowRef.current.open({ anchor: gateMarker, map });
          }
        });

        markersRef.current.push(gateMarker);

        if (dropPos) {
          bounds.extend(dropPos);
          pointCount += 1;

          const dropMarker = new maps.Marker({
            position: dropPos,
            map,
            title: `Drop-off point for ${card.entrance.label}`,
            zIndex: isSelected ? 25 : 5,
            icon: {
              url: buildDropOffMarkerSvg(isSelected),
              scaledSize: new maps.Size(isSelected ? 22 : 16, isSelected ? 22 : 16),
              anchor: new maps.Point(isSelected ? 11 : 8, isSelected ? 11 : 8),
            },
          });

          dropMarker.addListener('click', () => {
            onSelectRef.current(card.entrance.entranceId);
            announceRef.current(
              `Drop-off point for ${card.entrance.label}. ${
                card.entrance.dropOffLandmark ?? place.formattedAddress
              }`,
            );
          });

          markersRef.current.push(dropMarker);

          if (isSelected) {
            const lineColor =
              card.verdict.status === 'usable'
                ? '#059669'
                : card.verdict.status === 'usable_with_help'
                  ? '#d97706'
                  : card.verdict.status === 'not_usable'
                    ? '#dc2626'
                    : '#64748b';

            polylineRef.current = new maps.Polyline({
              path: [dropPos, gatePos],
              map,
              geodesic: true,
              strokeOpacity: 0,
              zIndex: 15,
              icons: [
                {
                  icon: {
                    path: 'M 0,-1 0,1',
                    strokeOpacity: 0.95,
                    strokeColor: lineColor,
                    strokeWeight: 3.5,
                    scale: 3.2,
                  },
                  offset: '0',
                  repeat: '14px',
                },
              ],
            });
          }
        }

      });

      const fitKey = `${place.placeId}:${entrances.map((e) => e.entrance.entranceId).join(',')}`;
      if (boundsFittedKeyRef.current !== fitKey) {
        boundsFittedKeyRef.current = fitKey;
        if (pointCount <= 1) {
          map.setCenter(pointCount === 1 && entrances[0]?.entrance.location ? entrances[0].entrance.location : place.location);
          map.setZoom(18);
        } else {
          map.fitBounds(bounds, { top: 44, right: 44, bottom: 44, left: 44 });
          maps.event.addListenerOnce(map, 'idle', () => {
            const z = map.getZoom();
            if (typeof z === 'number' && z > 19) {
              map.setZoom(19);
            }
          });
        }
      }

      // InfoWindow opens on explicit marker click (prevents clipping on narrow mobile canvases)
    } catch {
      onErrorRef.current('Interactive map encountered a rendering error.');
    }
  }, [place, entrances, bestEntranceId, activeId]);

  return (
    <div className="w-full">
      <div
        ref={containerRef}
        data-testid="google-entrance-map-canvas"
        aria-label={`Interactive Google Map showing entrances for ${place.name}`}
        className="h-64 sm:h-72 w-full bg-[var(--ap-map-ground)]"
      />

      {/* Always-available keyboard & screen-reader entrance selector strip */}
      <div
        role="group"
        aria-label="Select entrance on map"
        className="flex flex-wrap items-center gap-2 border-t border-[var(--ap-border)] bg-[var(--ap-surface)] px-4 py-3"
      >
        {entrances.map((card, idx) => {
          const style = VERDICT_PIN_STYLES[card.verdict.status];
          const Icon = style.Icon;
          const isSelected = card.entrance.entranceId === activeId;
          const isBest =
            card.entrance.entranceId === bestEntranceId && card.verdict.status !== 'not_usable';
          const shortName = shortGateLabel(card.entrance.label, idx);

          return (
            <button
              key={card.entrance.entranceId}
              type="button"
              aria-pressed={isSelected}
              onClick={() => {
                onSelectEntrance(card.entrance.entranceId);
                announce(`${card.entrance.label}: ${style.label}. ${card.verdict.oneLineReason}`);
              }}
              style={
                isSelected
                  ? {
                      backgroundColor: 'var(--ap-primary)',
                      borderColor: 'var(--ap-primary)',
                      color: 'var(--ap-primary-fg)',
                    }
                  : {
                      backgroundColor: style.bg,
                      borderColor: style.border,
                      color: style.text,
                    }
              }
              className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold transition-all focus-visible:outline-2"
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">{shortName}</span>
              <span className="sr-only">
                — {card.entrance.label}, {style.label}
                {isBest ? ', recommended entrance' : ''}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export interface GooglePlacesOverviewMapProps {
  places: Place[];
  selectedPlaceId: string | null;
  onSelectPlace: (placeId: string) => void;
  onMapError: (reason: string) => void;
}

export function GooglePlacesOverviewMap({
  places,
  selectedPlaceId,
  onSelectPlace,
  onMapError,
}: GooglePlacesOverviewMapProps) {
  const { announce } = useAnnouncer();
  const { theme } = useTheme();

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<GoogleMapInstance | null>(null);
  const infoWindowRef = useRef<GoogleInfoWindowInstance | null>(null);
  const markersRef = useRef<GoogleMarkerInstance[]>([]);
  const onSelectRef = useRef(onSelectPlace);
  const onErrorRef = useRef(onMapError);
  const announceRef = useRef(announce);
  const boundsFittedKeyRef = useRef<string>('');

  onSelectRef.current = onSelectPlace;
  onErrorRef.current = onMapError;
  announceRef.current = announce;

  const activeId = selectedPlaceId ?? places[0]?.placeId ?? null;

  useEffect(() => {
    return onGoogleMapsAuthFailure((reason) => {
      onErrorRef.current(reason);
    });
  }, []);

  useEffect(() => {
    const maps = getGoogleMaps();
    const el = containerRef.current;
    if (!maps || !el) {
      onErrorRef.current('Interactive map SDK is unavailable.');
      return;
    }

    try {
      const center = places[0]?.location ?? { lat: 18.5284, lng: 73.8567 };
      const map = new maps.Map(el, {
        center,
        zoom: 13,
        styles: theme === 'dark' ? DARK_MAP_STYLES : LIGHT_MAP_STYLES,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
        zoomControl: true,
        gestureHandling: 'cooperative',
        clickableIcons: false,
        backgroundColor: theme === 'dark' ? '#0f1626' : '#f1f5f9',
      });
      mapRef.current = map;
      infoWindowRef.current = new maps.InfoWindow({ maxWidth: 240 });
    } catch {
      onErrorRef.current('Interactive map could not be initialized.');
    }

    return () => {
      markersRef.current.forEach((m) => {
        try {
          maps.event.clearInstanceListeners(m);
          m.setMap(null);
        } catch {
          // ignore
        }
      });
      markersRef.current = [];
      if (infoWindowRef.current) {
        infoWindowRef.current.close();
        infoWindowRef.current = null;
      }
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    try {
      map.setOptions({
        styles: theme === 'dark' ? DARK_MAP_STYLES : LIGHT_MAP_STYLES,
        backgroundColor: theme === 'dark' ? '#0f1626' : '#f1f5f9',
      });
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    const maps = getGoogleMaps();
    const map = mapRef.current;
    if (!maps || !map || places.length === 0) return;

    try {
      markersRef.current.forEach((m) => {
        maps.event.clearInstanceListeners(m);
        m.setMap(null);
      });
      markersRef.current = [];
      infoWindowRef.current?.close();

      const bounds = new maps.LatLngBounds();
      let selectedMarker: GoogleMarkerInstance | null = null;
      let selectedPlace: Place | null = null;

      places.forEach((place, idx) => {
        const isSelected = place.placeId === activeId;
        bounds.extend(place.location);
        const size = isSelected ? 40 : 32;
        const height = isSelected ? 48 : 40;

        const marker = new maps.Marker({
          position: place.location,
          map,
          title: place.name,
          zIndex: isSelected ? 30 : 10 + idx,
          icon: {
            url: buildPlaceMarkerSvg(isSelected),
            scaledSize: new maps.Size(size, height),
            anchor: new maps.Point(size / 2, height - 2),
          },
        });

        marker.addListener('click', () => {
          onSelectRef.current(place.placeId);
          announceRef.current(`${place.name}. ${place.category ?? 'Public place'}.`);
          if (infoWindowRef.current) {
            infoWindowRef.current.setContent(createPlaceInfoContent(place));
            infoWindowRef.current.open({ anchor: marker, map });
          }
        });

        markersRef.current.push(marker);
        if (isSelected) {
          selectedMarker = marker;
          selectedPlace = place;
        }
      });

      const fitKey = places.map((p) => p.placeId).join(',');
      if (boundsFittedKeyRef.current !== fitKey) {
        boundsFittedKeyRef.current = fitKey;
        if (places.length === 1) {
          map.setCenter(places[0]!.location);
          map.setZoom(15);
        } else {
          map.fitBounds(bounds, { top: 44, right: 44, bottom: 44, left: 44 });
        }
      }

      if (selectedMarker && selectedPlace && infoWindowRef.current) {
        infoWindowRef.current.setContent(createPlaceInfoContent(selectedPlace));
        infoWindowRef.current.open({ anchor: selectedMarker, map });
      }
    } catch {
      onErrorRef.current('Interactive map encountered a rendering error.');
    }
  }, [places, activeId]);

  return (
    <div className="w-full">
      <div
        ref={containerRef}
        data-testid="google-places-overview-canvas"
        aria-label="Interactive Google Map of verified places"
        className="h-64 lg:h-80 w-full bg-[var(--ap-map-ground)]"
      />

      {/* Keyboard & screen-reader place selector strip */}
      <div
        role="group"
        aria-label="Select place on map"
        className="flex flex-wrap items-center gap-2 border-t border-[var(--ap-border)] bg-[var(--ap-surface)] px-4 py-3"
      >
        {places.slice(0, 8).map((place) => {
          const isSelected = place.placeId === activeId;
          return (
            <button
              key={place.placeId}
              type="button"
              aria-pressed={isSelected}
              onClick={() => {
                onSelectPlace(place.placeId);
                announce(`${place.name}. ${place.category ?? 'Public place'}.`);
              }}
              className={`inline-flex min-h-[48px] max-w-full items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold transition-all ${
                isSelected
                  ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                  : 'border-[var(--ap-border)] bg-[var(--ap-surface-muted)] text-[var(--ap-text)] hover:border-[var(--ap-primary)]'
              }`}
            >
              <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-[160px]">{place.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
