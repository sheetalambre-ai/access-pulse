import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Compass,
  ExternalLink,
  Eye,
  Loader2,
  MapPin,
} from 'lucide-react';
import type { Place, StreetViewPointCheck, VisualAccessDiscoveryResponse } from '@accesspulse/shared';
import { getGoogleMaps, loadGoogleMaps } from '../maps/googleMapsLoader';

interface StreetViewInspectorProps {
  place: Place;
  streetView: VisualAccessDiscoveryResponse['streetView'];
}

interface ResolvedPanorama {
  panoId: string;
  imageryDate?: string;
  copyright: string;
  sourceUrl: string;
  isOutdated: boolean;
  monthsOld: number | null;
  source: 'server' | 'maps_js';
}

function formatImageryDate(raw: string | undefined): string {
  if (!raw) return 'Date unavailable';
  const match = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(raw.trim());
  if (!match) return raw;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return raw;
  }
  const d = new Date(Date.UTC(year, month - 1, 1));
  return d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function computeClientMonthsOld(raw: string | undefined): number | null {
  if (!raw) return null;
  const match = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(raw.trim());
  if (!match) return null;
  const now = new Date();
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return null;
  return Math.max(0, (now.getUTCFullYear() - year) * 12 + (now.getUTCMonth() + 1 - month));
}

function formatRetrievedTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  });
}

function buildGoogleMapsExternalUrl(point: StreetViewPointCheck): string {
  if (point.panoId) {
    return `https://www.google.com/maps/@?api=1&map_action=pano&pano=${encodeURIComponent(point.panoId)}`;
  }
  return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${encodeURIComponent(
    `${point.requestedLocation.lat},${point.requestedLocation.lng}`,
  )}`;
}

export function StreetViewInspector({ place, streetView }: StreetViewInspectorProps) {
  const points = streetView.points;
  const initialIndex = useMemo(() => {
    const firstAvailable = points.findIndex((p) => p.status === 'available' && p.panoId);
    return firstAvailable >= 0 ? firstAvailable : 0;
  }, [points]);

  const [activeIdx, setActiveIdx] = useState(initialIndex);
  const [viewerState, setViewerState] = useState<'loading' | 'ready' | 'no_coverage' | 'unavailable'>('loading');
  const [resolved, setResolved] = useState<ResolvedPanorama | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const panoContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setActiveIdx(initialIndex);
  }, [initialIndex, place.placeId]);

  const activePoint = points[activeIdx] ?? null;

  useEffect(() => {
    if (!activePoint) {
      setViewerState('no_coverage');
      setResolved(null);
      setStatusMessage('No coordinates available for Street View lookup.');
      return;
    }

    let cancelled = false;

    const mountPanorama = async () => {
      setViewerState('loading');
      setResolved(null);

      // Server explicitly confirmed no coverage
      if (activePoint.status === 'no_coverage') {
        setViewerState('no_coverage');
        setStatusMessage('No outdoor Street View panorama was found within 60 m of this pin.');
        return;
      }

      const loadRes = await loadGoogleMaps();
      if (cancelled) return;

      const maps = getGoogleMaps();
      const hasMapsPano = Boolean(maps && typeof maps.StreetViewPanorama === 'function');

      // Case 1: Server already returned verified metadata + panoId
      if (activePoint.status === 'available' && activePoint.panoId) {
        const meta: ResolvedPanorama = {
          panoId: activePoint.panoId,
          imageryDate: activePoint.imageryDate,
          copyright: activePoint.copyright || '© Google',
          sourceUrl: buildGoogleMapsExternalUrl(activePoint),
          isOutdated: Boolean(activePoint.isOutdated),
          monthsOld: activePoint.monthsOld ?? null,
          source: 'server',
        };
        setResolved(meta);

        if (loadRes.status === 'ready' && hasMapsPano && panoContainerRef.current && maps?.StreetViewPanorama) {
          try {
            new maps.StreetViewPanorama(panoContainerRef.current, {
              pano: activePoint.panoId,
              pov: { heading: 0, pitch: 0 },
              zoom: 1,
              addressControl: false,
              fullscreenControl: true,
              motionTracking: false,
              motionTrackingControl: false,
              enableCloseButton: false,
            });
            setViewerState('ready');
            setStatusMessage('');
          } catch {
            setViewerState('unavailable');
            setStatusMessage('Interactive Street View failed to render in this browser. Open it directly in Google Maps.');
          }
        } else {
          setViewerState('unavailable');
          setStatusMessage('Street View metadata is available, but the interactive Google Maps viewer could not load here.');
        }
        return;
      }

      // Case 2: Server-side Street View Static Metadata API not enabled yet — try Maps JS StreetViewService fallback
      if (
        (activePoint.status === 'api_not_enabled' || activePoint.status === 'error') &&
        streetView.allowClientMapsFallback &&
        loadRes.status === 'ready' &&
        hasMapsPano &&
        maps?.StreetViewService &&
        maps.StreetViewPanorama
      ) {
        try {
          const service = new maps.StreetViewService();
          service.getPanorama(
            {
              location: activePoint.requestedLocation,
              radius: 60,
              source: maps.StreetViewSource?.OUTDOOR ?? 'outdoor',
            },
            (data, status) => {
              if (cancelled) return;
              const panoId = data?.location?.pano;
              if (status === 'OK' && panoId && panoContainerRef.current && maps.StreetViewPanorama) {
                const imageryDate = data?.imageDate?.trim() || undefined;
                const monthsOld = computeClientMonthsOld(imageryDate);
                const isOutdated = monthsOld !== null && monthsOld > 24;
                const sourceUrl = `https://www.google.com/maps/@?api=1&map_action=pano&pano=${encodeURIComponent(panoId)}`;
                setResolved({
                  panoId,
                  imageryDate,
                  copyright: data?.copyright?.trim() || '© Google',
                  sourceUrl,
                  isOutdated,
                  monthsOld,
                  source: 'maps_js',
                });
                new maps.StreetViewPanorama(panoContainerRef.current, {
                  pano: panoId,
                  pov: { heading: 0, pitch: 0 },
                  zoom: 1,
                  addressControl: false,
                  fullscreenControl: true,
                  motionTracking: false,
                  motionTrackingControl: false,
                  enableCloseButton: false,
                });
                setViewerState('ready');
                setStatusMessage('');
              } else if (status === 'ZERO_RESULTS' || status === 'NOT_FOUND') {
                setViewerState('no_coverage');
                setStatusMessage('No outdoor Street View panorama was found within 60 m of this location.');
              } else {
                setViewerState('unavailable');
                setStatusMessage(
                  'Google Street View could not be loaded automatically here. You can still open the coordinates directly in Google Maps.',
                );
              }
            },
          );
          return;
        } catch {
          // Fall through to unavailable state
        }
      }

      setViewerState('unavailable');
      setStatusMessage(streetView.note || 'Street View is unavailable for this location right now.');
    };

    void mountPanorama();
    return () => {
      cancelled = true;
    };
  }, [activePoint, streetView.allowClientMapsFallback, streetView.note]);

  if (points.length === 0) {
    return (
      <div
        data-testid="streetview-no-coverage"
        className="rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/60 p-5 text-sm text-[var(--ap-text-secondary)]"
      >
        <div className="flex items-start gap-3">
          <Compass className="mt-0.5 h-5 w-5 shrink-0 text-[var(--ap-text-muted)]" aria-hidden="true" />
          <div className="space-y-2">
            <p className="font-bold text-[var(--ap-text)]">No Street View coverage available</p>
            <p>{streetView.note}</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Approach / entrance coordinate selector */}
      {points.length > 1 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Select Street View viewpoint">
          {points.map((pt, idx) => {
            const selected = idx === activeIdx;
            return (
              <button
                key={`${pt.label}-${idx}`}
                type="button"
                aria-pressed={selected}
                onClick={() => setActiveIdx(idx)}
                className={`inline-flex min-h-[48px] items-center gap-2 rounded-full border px-4 text-xs font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ap-focus)] ${
                  selected
                    ? 'border-[var(--ap-primary)] bg-[var(--ap-primary-soft)] text-[var(--ap-primary)]'
                    : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text-secondary)] hover:border-[var(--ap-primary)]'
                }`}
              >
                <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{pt.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Imagery date & outdated warning banner */}
      {resolved && (
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <span
            data-testid="streetview-imagery-date"
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--ap-border)] bg-[var(--ap-surface)] px-3 py-1 font-semibold text-[var(--ap-text)]"
          >
            <Calendar className="h-3.5 w-3.5 shrink-0 text-[var(--ap-primary)]" aria-hidden="true" />
            <span>Imagery captured: {formatImageryDate(resolved.imageryDate)}</span>
          </span>

          {resolved.isOutdated && (
            <span
              data-testid="streetview-outdated-badge"
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--ap-help-border)] bg-[var(--ap-help-bg)] px-3 py-1 font-bold text-[var(--ap-help-text)]"
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                Outdated imagery
                {resolved.monthsOld !== null ? ` (~${Math.floor(resolved.monthsOld / 12)}y old)` : ''}
              </span>
            </span>
          )}

          <span className="inline-flex items-center gap-1 rounded-full border border-[var(--ap-border)] bg-[var(--ap-surface-muted)] px-3 py-1 font-semibold text-[var(--ap-text-secondary)]">
            <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Unverified · Self-inspection only</span>
          </span>
        </div>
      )}

      {/* Interactive Street View viewport */}
      <div className="relative overflow-hidden rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]">
        <div
          ref={panoContainerRef}
          data-testid="streetview-panorama-container"
          aria-label={`Interactive Google Street View near ${activePoint?.label ?? place.name}`}
          className={`h-[280px] w-full sm:h-[340px] ${viewerState === 'ready' ? 'block' : 'hidden'}`}
        />

        {viewerState === 'loading' && (
          <div className="flex h-[240px] flex-col items-center justify-center gap-2 p-6 text-center text-sm text-[var(--ap-text-secondary)]">
            <Loader2 className="h-6 w-6 text-[var(--ap-primary)] motion-safe:animate-spin" aria-hidden="true" />
            <p className="font-semibold">Loading interactive Street View…</p>
          </div>
        )}

        {(viewerState === 'no_coverage' || viewerState === 'unavailable') && activePoint && (
          <div
            data-testid={viewerState === 'no_coverage' ? 'streetview-no-coverage' : 'streetview-unavailable'}
            className="flex min-h-[200px] flex-col items-center justify-center gap-3 p-6 text-center"
          >
            <Compass className="h-8 w-8 text-[var(--ap-text-muted)]" aria-hidden="true" />
            <div className="max-w-md space-y-1">
              <p className="text-sm font-bold text-[var(--ap-text)]">
                {viewerState === 'no_coverage'
                  ? 'No Street View coverage at this coordinate'
                  : 'Interactive Street View preview unavailable'}
              </p>
              <p className="text-xs leading-relaxed text-[var(--ap-text-secondary)]">
                {statusMessage || streetView.note}
              </p>
            </div>
            <a
              href={buildGoogleMapsExternalUrl(activePoint)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-xs font-bold text-[var(--ap-primary)] transition-colors hover:border-[var(--ap-primary)] hover:bg-[var(--ap-primary-soft)]"
            >
              <span>Open location in Google Maps</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </a>
          </div>
        )}
      </div>

      {/* Provenance & attribution strip */}
      {activePoint && (
        <div className="space-y-1.5 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface)]/80 px-4 py-3 text-xs text-[var(--ap-text-secondary)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold text-[var(--ap-text)]">
              Source: Google Street View · {resolved?.copyright || activePoint.copyright || '© Google'}
            </p>
            <a
              href={resolved?.sourceUrl || buildGoogleMapsExternalUrl(activePoint)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[48px] items-center gap-1 px-2 font-semibold text-[var(--ap-primary)] underline-offset-2 hover:underline"
            >
              <span>View on Google Maps</span>
              <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
            </a>
          </div>
          <p>
            Metadata checked {formatRetrievedTime(activePoint.provenance.retrievedAt)}. Street View imagery is
            NOT analyzed by AI or used to compute accessibility verdicts.
          </p>
        </div>
      )}
    </div>
  );
}
