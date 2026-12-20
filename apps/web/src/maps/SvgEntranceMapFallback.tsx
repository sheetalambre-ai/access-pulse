import { useId, useMemo } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  MapPin,
  XCircle,
} from 'lucide-react';
import type { EntranceSummaryCard, Place, VerdictStatus } from '@accesspulse/shared';
import { useAnnouncer } from '../lib/live-region';

export const VERDICT_PIN_STYLES: Record<
  VerdictStatus,
  {
    bg: string;
    border: string;
    text: string;
    label: string;
    hexFill: string;
    hexStroke: string;
    hexText: string;
    Icon: typeof CheckCircle2;
  }
> = {
  usable: {
    bg: 'var(--ap-usable-bg)',
    border: 'var(--ap-usable-border)',
    text: 'var(--ap-usable-text)',
    label: 'Usable',
    hexFill: '#ecfdf5',
    hexStroke: '#059669',
    hexText: '#065f46',
    Icon: CheckCircle2,
  },
  usable_with_help: {
    bg: 'var(--ap-help-bg)',
    border: 'var(--ap-help-border)',
    text: 'var(--ap-help-text)',
    label: 'With help',
    hexFill: '#fffbeb',
    hexStroke: '#d97706',
    hexText: '#92400e',
    Icon: AlertTriangle,
  },
  not_usable: {
    bg: 'var(--ap-not-usable-bg)',
    border: 'var(--ap-not-usable-border)',
    text: 'var(--ap-not-usable-text)',
    label: 'Not usable',
    hexFill: '#fef2f2',
    hexStroke: '#dc2626',
    hexText: '#991b1b',
    Icon: XCircle,
  },
  unknown: {
    bg: 'var(--ap-unknown-bg)',
    border: 'var(--ap-unknown-border)',
    text: 'var(--ap-unknown-text)',
    label: 'Unchecked',
    hexFill: '#f1f5f9',
    hexStroke: '#64748b',
    hexText: '#334155',
    Icon: HelpCircle,
  },
};

export function shortGateLabel(label: string, index: number): string {
  const match = label.match(/Gate\s*\d+/i);
  if (match) return match[0];
  if (/main/i.test(label)) return 'Main Gate';
  if (/east/i.test(label)) return 'East Ramp';
  if (/west/i.test(label)) return 'West Gate';
  if (/rear/i.test(label)) return 'Rear Gate';
  return `Gate ${index + 1}`;
}

interface PositionedPin {
  id: string;
  xPct: number;
  yPct: number;
  dropXPct: number;
  dropYPct: number;
}

function projectEntrances(place: Place, cards: EntranceSummaryCard[]): PositionedPin[] {
  const points = cards.flatMap((c) => {
    const arr: Array<{ lat: number; lng: number }> = [];
    if (c.entrance.location) arr.push(c.entrance.location);
    if (c.entrance.dropOffPoint) arr.push(c.entrance.dropOffPoint);
    return arr;
  });

  if (points.length === 0) {
    return cards.map((c, idx) => {
      const spread = cards.length === 1 ? 50 : 25 + (idx / (cards.length - 1)) * 50;
      return {
        id: c.entrance.entranceId,
        xPct: spread,
        yPct: 45,
        dropXPct: spread,
        dropYPct: 80,
      };
    });
  }

  const lats = [...points.map((p) => p.lat), place.location.lat];
  const lngs = [...points.map((p) => p.lng), place.location.lng];
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const latSpan = Math.max(0.0004, maxLat - minLat);
  const lngSpan = Math.max(0.0004, maxLng - minLng);

  const raw = cards.map((c, idx) => {
    const loc = c.entrance.location ?? place.location;
    const drop = c.entrance.dropOffPoint ?? { lat: loc.lat - 0.00012, lng: loc.lng };
    const nx = (loc.lng - minLng) / lngSpan;
    const ny = 1 - (loc.lat - minLat) / latSpan;
    const dx = (drop.lng - minLng) / lngSpan;
    const dy = 1 - (drop.lat - minLat) / latSpan;

    let xPct = 22 + nx * 56;
    const yPct = Math.max(26, Math.min(58, 24 + ny * 34));
    const dropXPct = Math.max(18, Math.min(82, 20 + dx * 60));
    const dropYPct = Math.max(72, Math.min(85, 70 + dy * 15));

    if (cards.length === 2 && Math.abs(lngSpan) < 0.0008) {
      xPct = idx === 0 ? 30 : 70;
    }

    return {
      id: c.entrance.entranceId,
      xPct: Math.max(22, Math.min(78, xPct)),
      yPct,
      dropXPct,
      dropYPct,
    };
  });

  const sorted = [...raw].sort((a, b) => a.xPct - b.xPct);
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1]!;
    const curr = sorted[i]!;
    if (Math.abs(curr.xPct - prev.xPct) < 28 && Math.abs(curr.yPct - prev.yPct) < 16) {
      prev.xPct = Math.max(22, prev.xPct - 12);
      curr.xPct = Math.min(78, curr.xPct + 12);
    }
  }
  return raw;
}

export interface SvgEntranceMapFallbackProps {
  place: Place;
  entrances: EntranceSummaryCard[];
  bestEntranceId: string | null;
  selectedEntranceId: string | null;
  onSelectEntrance: (entranceId: string) => void;
}

export function SvgEntranceMapFallback({
  place,
  entrances,
  bestEntranceId,
  selectedEntranceId,
  onSelectEntrance,
}: SvgEntranceMapFallbackProps) {
  const { announce } = useAnnouncer();
  const patternId = useId();

  const pins = useMemo(() => projectEntrances(place, entrances), [place, entrances]);
  const activeId = selectedEntranceId ?? bestEntranceId ?? entrances[0]?.entrance.entranceId ?? null;

  return (
    <div
      data-testid="svg-entrance-map"
      role="region"
      aria-label={`Accessible schematic entrance map for ${place.name}`}
      className="relative h-64 sm:h-72 w-full select-none overflow-hidden"
      style={{ backgroundColor: 'var(--ap-map-ground)' }}
    >
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full"
      >
        <defs>
          <pattern id={patternId} width="8" height="8" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="0.35" fill="var(--ap-border-strong)" opacity="0.35" />
          </pattern>
        </defs>
        <rect width="100" height="100" fill={`url(#${patternId})`} />

        {/* Soft ambient glow around building */}
        <ellipse cx="50" cy="34" rx="40" ry="24" fill="var(--ap-aura-1)" />

        {/* Building footprint */}
        <rect
          x="14"
          y="10"
          width="72"
          height="42"
          rx="5"
          fill="var(--ap-map-building)"
          stroke="var(--ap-map-building-stroke)"
          strokeWidth="0.7"
        />

        {/* Drop-off road band */}
        <rect x="0" y="75" width="100" height="18" fill="var(--ap-map-road)" />
        <line
          x1="0"
          y1="84"
          x2="100"
          y2="84"
          stroke="var(--ap-surface)"
          strokeWidth="0.55"
          strokeDasharray="3 3"
          opacity="0.85"
        />

        {/* Smooth curved Bezier approach paths */}
        {entrances.map((card) => {
          const pin = pins.find((p) => p.id === card.entrance.entranceId);
          if (!pin) return null;
          const isBest = card.entrance.entranceId === bestEntranceId;
          const isSelected = card.entrance.entranceId === activeId;
          const midY = (pin.dropYPct + pin.yPct) / 2;
          const strokeColor =
            card.verdict.status === 'usable'
              ? 'var(--ap-usable-border)'
              : card.verdict.status === 'usable_with_help'
                ? 'var(--ap-help-border)'
                : card.verdict.status === 'not_usable'
                  ? 'var(--ap-not-usable-border)'
                  : 'var(--ap-unknown-border)';

          return (
            <g key={`path-${card.entrance.entranceId}`}>
              <path
                d={`M ${pin.dropXPct} ${pin.dropYPct} C ${pin.dropXPct} ${midY}, ${pin.xPct} ${midY}, ${pin.xPct} ${pin.yPct}`}
                fill="none"
                stroke={strokeColor}
                strokeWidth={isSelected || isBest ? 1.5 : 0.85}
                strokeDasharray={
                  card.verdict.status === 'not_usable' ? '2 2' : isBest ? 'none' : '2.4 1.8'
                }
                strokeLinecap="round"
                opacity={isSelected || isBest ? 0.95 : 0.55}
              />
              <circle
                cx={pin.dropXPct}
                cy={pin.dropYPct}
                r="1.6"
                fill="var(--ap-surface)"
                stroke={strokeColor}
                strokeWidth="0.9"
              />
            </g>
          );
        })}
      </svg>

      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-4 -translate-x-1/2 truncate max-w-[66%] rounded-full border border-[var(--ap-border)] bg-[var(--ap-surface)]/90 px-3 py-0.5 text-[10px] font-bold uppercase tracking-widest text-[var(--ap-text-muted)] shadow-2xs"
      >
        {place.category ?? 'Destination Footprint'}
      </span>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-1.5 left-3.5 rounded-full bg-[var(--ap-surface)]/90 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--ap-text-muted)]"
      >
        Drop-off zone · Auto / Cab / Metro
      </span>

      {/* Interactive Entrance Pins (>=48px) */}
      {entrances.map((card, idx) => {
        const pin = pins.find((p) => p.id === card.entrance.entranceId);
        if (!pin) return null;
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
            title={`${card.entrance.label}: ${style.label}`}
            onClick={() => {
              onSelectEntrance(card.entrance.entranceId);
              announce(`${card.entrance.label}: ${style.label}. ${card.verdict.oneLineReason}`);
            }}
            style={{
              left: `${pin.xPct}%`,
              top: `${pin.yPct}%`,
              transform: 'translate(-50%, -50%)',
              backgroundColor: isSelected ? 'var(--ap-primary)' : style.bg,
              borderColor: isSelected ? 'var(--ap-primary)' : style.border,
              color: isSelected ? 'var(--ap-primary-fg)' : style.text,
            }}
            className={`absolute flex min-h-[48px] min-w-[92px] items-center justify-center gap-1.5 rounded-full border px-3.5 text-xs font-bold shadow-md transition-all ${
              isSelected
                ? 'z-20 scale-105 ring-4 ring-[var(--ap-primary)]/20'
                : 'z-10 hover:scale-105'
            }`}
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
  );
}

export interface SvgPlacesOverviewFallbackProps {
  places: Place[];
  selectedPlaceId: string | null;
  onSelectPlace: (placeId: string) => void;
}

export function SvgPlacesOverviewFallback({
  places,
  selectedPlaceId,
  onSelectPlace,
}: SvgPlacesOverviewFallbackProps) {
  const { announce } = useAnnouncer();
  const patternId = useId();

  const projected = useMemo(() => {
    if (places.length === 0) return [];
    const lats = places.map((p) => p.location.lat);
    const lngs = places.map((p) => p.location.lng);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const latSpan = Math.max(0.008, maxLat - minLat);
    const lngSpan = Math.max(0.015, maxLng - minLng);

    const items = places.slice(0, 8).map((place) => {
      const xPct = 16 + ((place.location.lng - minLng) / lngSpan) * 68;
      const yPct = 20 + (1 - (place.location.lat - minLat) / latSpan) * 58;
      return { place, xPct, yPct };
    });

    // Fan out clustered pins so nearby destinations remain individually clickable
    for (let i = 0; i < items.length; i += 1) {
      for (let j = i + 1; j < items.length; j += 1) {
        const a = items[i]!;
        const b = items[j]!;
        const dx = b.xPct - a.xPct;
        const dy = b.yPct - a.yPct;
        if (Math.hypot(dx, dy) < 12) {
          const angle = ((j - i) * Math.PI) / 2.2;
          b.xPct = Math.max(14, Math.min(86, a.xPct + Math.cos(angle) * 13));
          b.yPct = Math.max(18, Math.min(82, a.yPct + Math.sin(angle) * 13));
        }
      }
    }

    return items;
  }, [places]);

  const activeId = selectedPlaceId ?? places[0]?.placeId ?? null;

  return (
    <div
      data-testid="svg-places-overview-map"
      role="region"
      aria-label="Accessible schematic overview map of verified places"
      className="relative h-64 lg:h-80 w-full overflow-hidden"
      style={{ backgroundColor: 'var(--ap-map-ground)' }}
    >
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="absolute inset-0 h-full w-full"
      >
        <defs>
          <pattern id={patternId} width="8" height="8" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="0.35" fill="var(--ap-border-strong)" opacity="0.35" />
          </pattern>
        </defs>
        <rect width="100" height="100" fill={`url(#${patternId})`} />
        <path
          d="M 0 68 Q 42 46 100 58"
          fill="none"
          stroke="var(--ap-map-road)"
          strokeWidth="4"
        />
        <path
          d="M 35 0 Q 48 50 58 100"
          fill="none"
          stroke="var(--ap-map-road)"
          strokeWidth="3"
        />
        <path
          d="M 10 24 Q 55 32 92 18"
          fill="none"
          stroke="var(--ap-map-road)"
          strokeWidth="2"
        />
      </svg>

      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-3.5 top-3 rounded-full border border-[var(--ap-border)] bg-[var(--ap-surface)]/90 px-3 py-0.5 text-[11px] font-semibold text-[var(--ap-text-muted)]"
      >
        Pune Verified Network
      </span>

      {projected.map(({ place, xPct, yPct }) => {
        const active = activeId === place.placeId;
        return (
          <button
            key={place.placeId}
            type="button"
            aria-pressed={active}
            title={place.name}
            onClick={() => {
              onSelectPlace(place.placeId);
              announce(`${place.name}. ${place.category ?? 'Public place'}.`);
            }}
            style={{ left: `${xPct}%`, top: `${yPct}%`, transform: 'translate(-50%, -50%)' }}
            className={`absolute flex min-h-[48px] min-w-[48px] items-center justify-center rounded-full border shadow-md transition-all ${
              active
                ? 'z-20 scale-110 border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)] ring-4 ring-[var(--ap-primary)]/25'
                : 'z-10 border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-primary)] hover:scale-105'
            }`}
          >
            <MapPin className="h-5 w-5" aria-hidden="true" />
            <span className="sr-only">{place.name}</span>
          </button>
        );
      })}
    </div>
  );
}
