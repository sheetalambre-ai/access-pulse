import { useCallback, useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Camera,
  Compass,
  ExternalLink,
  Eye,
  HandHelping,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Play,
  RefreshCw,
  ShieldAlert,
  Video,
  Youtube,
} from 'lucide-react';
import type {
  EvidenceProvenanceClass,
  LanguageCode,
  MobilityProfile,
  Place,
  PlacePhotoReference,
  PublicVideoReference,
  VisionAssistResponse,
  VisualAccessDiscoveryResponse,
} from '@accesspulse/shared';
import { analyzeVisionSnapshot, getPlaceVisualDiscovery } from '../lib/api';
import { useAnnouncer } from '../lib/live-region';
import { prepareCameraSnapshot } from '../ask/VoiceAskPanel';
import { AssistanceRequestModal } from './AssistanceRequestModal';
import { StreetViewInspector } from './StreetViewInspector';

type DiscoveryTabId = 'street_view' | 'photos' | 'videos' | 'camera';

const TAB_ORDER: DiscoveryTabId[] = ['street_view', 'photos', 'videos', 'camera'];

interface VisualAccessDiscoverySectionProps {
  place: Place;
  hasVerifiedAudit: boolean;
  captureUrl: string;
  profile: MobilityProfile;
  language: LanguageCode;
}

const FEATURE_LABELS: Record<string, string> = {
  steps: 'Steps',
  kerb: 'Kerb',
  ramp: 'Ramp',
  obstruction: 'Obstruction',
  doorway: 'Doorway',
  surface: 'Surface',
  lighting: 'Lighting',
  other: 'Observation',
};

function formatDate(iso: string | undefined): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatRetrievedAt(iso: string): string {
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

const PROVENANCE_CLASS_LABEL: Record<EvidenceProvenanceClass, string> = {
  VERIFIED_ACCESSPULSE_AUDIT: 'VERIFIED_ACCESSPULSE_AUDIT',
  GOOGLE_PLACES_INFORMATION: 'GOOGLE_PLACES_INFORMATION',
  STREET_VIEW_IMAGERY: 'STREET_VIEW_IMAGERY',
  EXTERNAL_YOUTUBE_VIDEO: 'EXTERNAL_YOUTUBE_VIDEO',
  COMMUNITY_REPORT: 'COMMUNITY_REPORT',
  SYNTHETIC_DEMO: 'Synthetic Demo',
  UNKNOWN: 'UNKNOWN',
};

function PhotoCard({ photo }: { photo: PlacePhotoReference }) {
  const [failed, setFailed] = useState(false);

  return (
    <figure className="ap-card-interactive flex flex-col overflow-hidden rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface)]">
      <div className="ap-img-zoom relative aspect-[4/3] w-full bg-[var(--ap-surface-muted)]">
        {failed ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 p-4 text-center text-xs text-[var(--ap-text-muted)]">
            <ImageIcon className="h-6 w-6" aria-hidden="true" />
            <span>Preview could not load</span>
          </div>
        ) : (
          <img
            src={photo.proxyUrl}
            alt={`Google Maps contributor photo of this destination (by ${photo.provenance.attributions[0]?.displayName ?? 'contributor'})`}
            loading="lazy"
            onError={() => setFailed(true)}
            className="h-full w-full object-cover"
          />
        )}
      </div>

      <figcaption className="flex flex-1 flex-col justify-between gap-2 p-3 text-xs text-[var(--ap-text-secondary)]">
        <div className="space-y-1.5">
          <span className="inline-block rounded-full bg-[var(--ap-primary-soft)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--ap-primary)]">
            {PROVENANCE_CLASS_LABEL[photo.provenance.provenanceClass ?? 'GOOGLE_PLACES_INFORMATION']}
          </span>
          <p className="font-semibold text-[var(--ap-text)]">
            Photo by{' '}
            {photo.provenance.attributions.map((attr, i) => (
              <span key={`${attr.displayName}-${i}`}>
                {i > 0 ? ', ' : ''}
                {attr.uri ? (
                  <a
                    href={attr.uri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[48px] items-center text-[var(--ap-primary)] underline-offset-2 hover:underline"
                  >
                    {attr.displayName}
                  </a>
                ) : (
                  attr.displayName
                )}
              </span>
            ))}
          </p>
          <p className="text-[11px] text-[var(--ap-text-muted)]">
            May not show the accessible entrance or current conditions. Capture date not provided by Google Places.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ap-border)] pt-2 text-[11px]">
          <span>Retrieved {formatDate(photo.provenance.retrievedAt) ?? 'now'}</span>
          {photo.googleMapsUri && (
            <a
              href={photo.googleMapsUri}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[48px] items-center gap-1 px-2 font-bold text-[var(--ap-primary)] underline-offset-2 hover:underline"
            >
              <span>Google Maps</span>
              <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
            </a>
          )}
        </div>
      </figcaption>
    </figure>
  );
}

function VideoCard({ video }: { video: PublicVideoReference }) {
  const [loaded, setLoaded] = useState(false);
  const pubDate = formatDate(video.publishedAt);
  const isEntranceFocused = video.relevanceTier === 'entrance_focused';

  return (
    <article className="ap-card-interactive flex flex-col overflow-hidden rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface)]">
      <div className="ap-img-zoom relative aspect-video w-full bg-slate-900">
        {loaded ? (
          <iframe
            src={video.embedUrl}
            title={video.title}
            className="h-full w-full border-0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        ) : (
          <button
            type="button"
            data-testid={`video-facade-play-${video.videoId}`}
            onClick={() => setLoaded(true)}
            aria-label={`Play public video: ${video.title} by ${video.channelTitle}`}
            className="group relative flex h-full w-full items-center justify-center focus-visible:outline-3 focus-visible:outline-offset-[-3px] focus-visible:outline-[var(--ap-focus)]"
          >
            {video.thumbnailUrl ? (
              <img
                src={video.thumbnailUrl}
                alt=""
                loading="lazy"
                className="h-full w-full object-cover opacity-85 transition-opacity group-hover:opacity-100"
              />
            ) : (
              <div className="h-full w-full bg-slate-800" />
            )}
            <span className="absolute inline-flex min-h-[48px] min-w-[48px] items-center justify-center gap-2 rounded-full bg-[var(--ap-primary)] px-4 text-xs font-bold text-[var(--ap-primary-fg)] shadow-lg transition-transform group-hover:scale-105">
              <Play className="h-4 w-4 fill-current" aria-hidden="true" />
              <span>Load video</span>
            </span>
          </button>
        )}
      </div>

      <div className="flex flex-1 flex-col justify-between gap-2 p-3.5 text-xs">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-[var(--ap-primary-soft)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--ap-primary)]">
              {PROVENANCE_CLASS_LABEL[video.provenance.provenanceClass ?? 'EXTERNAL_YOUTUBE_VIDEO']}
            </span>
            {video.relevanceTier && (
              <span
                className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                  isEntranceFocused
                    ? 'border-[var(--ap-usable-border)]/50 bg-[var(--ap-usable-bg)] text-[var(--ap-usable-text)]'
                    : 'border-[var(--ap-help-border)] bg-[var(--ap-help-bg)] text-[var(--ap-help-text)]'
                }`}
              >
                {isEntranceFocused ? 'Entrance & access match' : 'General tour only'}
              </span>
            )}
            {video.isOutdated && (
              <span className="rounded-full border border-[var(--ap-help-border)] bg-[var(--ap-help-bg)] px-2 py-0.5 text-[10px] font-bold text-[var(--ap-help-text)]">
                Outdated (&gt;3 yrs)
              </span>
            )}
          </div>
          <h3 className="line-clamp-2 text-sm font-bold leading-snug text-[var(--ap-text)]">
            {video.title}
          </h3>
          <p className="text-[var(--ap-text-secondary)]">
            Channel:{' '}
            {video.provenance.attributions[0]?.uri ? (
              <a
                href={video.provenance.attributions[0].uri}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[48px] items-center font-semibold text-[var(--ap-primary)] underline-offset-2 hover:underline"
              >
                {video.channelTitle}
              </a>
            ) : (
              <span className="font-semibold">{video.channelTitle}</span>
            )}
            {pubDate ? ` · Published ${pubDate}` : ' · Date unavailable'}
          </p>
          <p className="text-[11px] text-[var(--ap-text-muted)]">
            {video.relevanceReason ??
              'Third-party public video · Unverified · Does not prove current accessibility.'}
          </p>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-[var(--ap-border)] pt-2 text-[11px]">
          <span className="text-[var(--ap-text-muted)]">
            Retrieved {formatDate(video.provenance.retrievedAt) ?? 'now'}
          </span>
          <a
            href={video.watchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[48px] items-center gap-1 px-2 font-bold text-[var(--ap-primary)] underline-offset-2 hover:underline"
          >
            <span>YouTube</span>
            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
          </a>
        </div>
      </div>
    </article>
  );
}

export function VisualAccessDiscoverySection({
  place,
  hasVerifiedAudit,
  captureUrl,
  profile,
  language,
}: VisualAccessDiscoverySectionProps) {
  const { announce } = useAnnouncer();
  const [data, setData] = useState<VisualAccessDiscoveryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<DiscoveryTabId>('street_view');
  const [assistanceOpen, setAssistanceOpen] = useState(false);

  // Camera Assist inline state
  const [cameraQuestion, setCameraQuestion] = useState('');
  const [cameraBusy, setCameraBusy] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraResult, setCameraResult] = useState<VisionAssistResponse | null>(null);
  const [cameraPreviewUrl, setCameraPreviewUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const fetchDiscovery = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getPlaceVisualDiscovery(place.placeId);
      setData(res);
      // Pick the most useful initial tab when Street View has no items
      if (res.streetView.status === 'no_coverage' || res.streetView.points.length === 0) {
        if (res.photos.items.length > 0) {
          setActiveTab('photos');
        } else if (res.publicVideos.items.length > 0) {
          setActiveTab('videos');
        } else {
          setActiveTab('camera');
        }
      } else {
        setActiveTab('street_view');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load visual references.');
    } finally {
      setLoading(false);
    }
  }, [place.placeId]);

  useEffect(() => {
    void fetchDiscovery();
  }, [fetchDiscovery]);

  useEffect(() => {
    return () => {
      if (cameraPreviewUrl) {
        URL.revokeObjectURL(cameraPreviewUrl);
      }
    };
  }, [cameraPreviewUrl]);

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx = idx;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % TAB_ORDER.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + TAB_ORDER.length) % TAB_ORDER.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = TAB_ORDER.length - 1;
    else return;
    e.preventDefault();
    const nextTab = TAB_ORDER[nextIdx]!;
    setActiveTab(nextTab);
    tabRefs.current[nextIdx]?.focus();
  };

  const handleCameraFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (cameraPreviewUrl) {
      URL.revokeObjectURL(cameraPreviewUrl);
    }
    if (typeof URL.createObjectURL === 'function') {
      setCameraPreviewUrl(URL.createObjectURL(file));
    }

    setCameraBusy(true);
    setCameraError(null);
    announce('Analyzing photograph with Gemini Camera Assist…');
    try {
      const { base64, mimeType } = await prepareCameraSnapshot(file);
      const res = await analyzeVisionSnapshot({
        imageBase64: base64,
        mimeType,
        language,
        profile,
        ...(cameraQuestion.trim() ? { question: cameraQuestion.trim() } : {}),
      });
      setCameraResult(res);
      announce('Photo observations ready. Remember these are observations, not physical measurements.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not analyze photograph.';
      setCameraError(msg);
      announce(msg, 'assertive');
    } finally {
      setCameraBusy(false);
    }
  };

  const allExternalEmpty =
    data !== null &&
    data.streetView.status !== 'available' &&
    data.photos.items.length === 0 &&
    data.publicVideos.items.length === 0 &&
    !(data.streetView.allowClientMapsFallback && data.streetView.status === 'unavailable');

  return (
    <section
      data-testid="visual-access-discovery"
      aria-labelledby="visual-discovery-heading"
      className="ap-card space-y-5 p-4 sm:p-6"
    >
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ap-primary-soft)] px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[var(--ap-primary)]">
              <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>External Visual References · Unverified</span>
            </span>
            {!hasVerifiedAudit && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[var(--ap-help-border)] bg-[var(--ap-help-bg)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--ap-help-text)]">
                Recommended for unaudited place
              </span>
            )}
          </div>
          <h2
            id="visual-discovery-heading"
            className="text-xl font-extrabold tracking-tight text-[var(--ap-text)]"
          >
            Visual Access Discovery
          </h2>
          <p className="max-w-2xl text-sm text-[var(--ap-text-secondary)]">
            Inspect exterior surroundings using Street View, place photos, public walkthrough videos, or a live camera photo.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void fetchDiscovery()}
          disabled={loading}
          aria-label="Refresh visual references"
          className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 self-start rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-xs font-bold text-[var(--ap-text)] transition-colors hover:border-[var(--ap-primary)] hover:bg-[var(--ap-primary-soft)] disabled:opacity-60"
        >
          <RefreshCw
            className={`h-4 w-4 shrink-0 ${loading ? 'motion-safe:animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>Refresh</span>
        </button>
      </div>

      {/* Deterministic Safety Boundary Banner */}
      <div
        role="note"
        className="flex items-start gap-2.5 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/75 px-4 py-3 text-xs leading-relaxed text-[var(--ap-text-secondary)]"
      >
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ap-primary)]" aria-hidden="true" />
        <p>
          <strong className="font-bold text-[var(--ap-text)]">Separate from verified Access audits:</strong>{' '}
          {data?.safetyDisclaimer ??
            'External imagery, public videos, and single-photo camera checks are for self-inspection only. They cannot verify a complete route or generate a positive accessibility verdict.'}
        </p>
      </div>

      {/* Loading skeleton */}
      {loading && !data && (
        <div className="space-y-3" aria-busy="true" aria-label="Loading visual discovery sources">
          <div className="h-12 w-full rounded-full bg-[var(--ap-surface-muted)] motion-safe:animate-pulse" />
          <div className="h-56 w-full rounded-2xl bg-[var(--ap-surface-muted)] motion-safe:animate-pulse" />
        </div>
      )}

      {/* Error state */}
      {error && !loading && (
        <div className="flex flex-col items-start gap-3 rounded-2xl border border-[var(--ap-not-usable-border)]/50 bg-[var(--ap-not-usable-bg)] p-4 text-sm text-[var(--ap-not-usable-text)] sm:flex-row sm:items-center sm:justify-between">
          <p>{error}</p>
          <button
            type="button"
            onClick={() => void fetchDiscovery()}
            className="inline-flex min-h-[48px] shrink-0 items-center justify-center rounded-full bg-[var(--ap-surface)] px-4 text-xs font-bold text-[var(--ap-text)]"
          >
            Try again
          </button>
        </div>
      )}

      {data && (
        <div className="space-y-5">
          {/* Google Places Supplementary Details Strip */}
          {data.placesInfo && (
            <div
              data-testid="vd-places-info-strip"
              className="flex flex-col gap-2 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface)] px-4 py-3 text-xs text-[var(--ap-text-secondary)] sm:flex-row sm:flex-wrap sm:items-center sm:justify-between"
            >
              <div className="flex flex-wrap items-center gap-2">
                <MapPin className="h-4 w-4 shrink-0 text-[var(--ap-primary)]" aria-hidden="true" />
                <span className="rounded-full bg-[var(--ap-primary-soft)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--ap-primary)]">
                  {data.placesInfo.provenanceClass}
                </span>
                <span className="font-semibold text-[var(--ap-text)]">
                  {data.placesInfo.entranceCount} entrance pin(s) · {data.placesInfo.navigationPointCount} drop-off point(s)
                </span>
              </div>
              <span className="text-[11px] text-[var(--ap-text-muted)]">
                Retrieved {formatRetrievedAt(data.placesInfo.retrievedAt)}
              </span>
            </div>
          )}

          {/* Useful Fallback Banner when all external visual sources are empty */}
          {allExternalEmpty && (
            <div
              data-testid="visual-discovery-empty-fallback"
              className="space-y-3 rounded-2xl border border-[var(--ap-primary)]/30 bg-[var(--ap-primary-soft)]/50 p-4 sm:p-5"
            >
              <p className="text-sm font-extrabold text-[var(--ap-text)]">
                No external Street View, photos, or public walkthrough videos are available yet
              </p>
              <p className="text-xs leading-relaxed text-[var(--ap-text-secondary)]">
                You can still inspect the entrance safely when you arrive using Gemini Camera Assist, request community verification, or film a short walkthrough to help future travellers.
              </p>
              <div className="flex flex-wrap gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setActiveTab('camera')}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-full bg-[var(--ap-primary)] px-4 text-xs font-bold text-[var(--ap-primary-fg)] transition-colors hover:bg-[var(--ap-primary-hover)]"
                >
                  <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Inspect with Camera Assist</span>
                </button>
                <button
                  type="button"
                  data-testid="vd-request-assistance-btn"
                  onClick={() => setAssistanceOpen(true)}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-xs font-bold text-[var(--ap-text)] transition-colors hover:border-[var(--ap-primary)]"
                >
                  <HandHelping className="h-4 w-4 shrink-0 text-[var(--ap-primary)]" aria-hidden="true" />
                  <span>Request verification</span>
                </button>
                <Link
                  to={captureUrl}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-xs font-bold text-[var(--ap-text)] transition-colors hover:border-[var(--ap-primary)]"
                >
                  <Video className="h-4 w-4 shrink-0 text-[var(--ap-primary)]" aria-hidden="true" />
                  <span>Film entrance walkthrough</span>
                </Link>
              </div>
            </div>
          )}

          {/* Accessible Tab Bar */}
          <div
            role="tablist"
            aria-label="Visual discovery sources"
            className="flex flex-wrap gap-2 border-b border-[var(--ap-border)] pb-3"
          >
            {TAB_ORDER.map((tabId, idx) => {
              const selected = activeTab === tabId;
              const label =
                tabId === 'street_view'
                  ? 'Street View'
                  : tabId === 'photos'
                    ? `Place Photos (${data.photos.items.length})`
                    : tabId === 'videos'
                      ? `Public Videos (${data.publicVideos.items.length})`
                      : 'Camera Assist';
              const Icon =
                tabId === 'street_view'
                  ? Compass
                  : tabId === 'photos'
                    ? ImageIcon
                    : tabId === 'videos'
                      ? Youtube
                      : Camera;

              return (
                <button
                  key={tabId}
                  ref={(el) => {
                    tabRefs.current[idx] = el;
                  }}
                  id={`vd-tab-${tabId}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`vd-panel-${tabId}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActiveTab(tabId)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  className={`inline-flex min-h-[48px] items-center gap-2 rounded-full border px-4 text-xs font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ap-focus)] ${
                    selected
                      ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)] shadow-[var(--ap-shadow-xs)]'
                      : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)] hover:bg-[var(--ap-primary-soft)]/50'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {/* Tab Panel 1: Street View */}
          <div
            id="vd-panel-street_view"
            role="tabpanel"
            aria-labelledby="vd-tab-street_view"
            hidden={activeTab !== 'street_view'}
          >
            {activeTab === 'street_view' && (
              <StreetViewInspector place={place} streetView={data.streetView} />
            )}
          </div>

          {/* Tab Panel 2: Google Places Photos */}
          <div
            id="vd-panel-photos"
            role="tabpanel"
            aria-labelledby="vd-tab-photos"
            hidden={activeTab !== 'photos'}
            className="space-y-4"
          >
            <p className="text-xs leading-relaxed text-[var(--ap-text-secondary)]">
              {data.photos.note}
            </p>
            {data.photos.items.length === 0 ? (
              <div
                data-testid="places-photos-empty"
                className="flex flex-col items-start gap-2 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/60 p-5 text-xs text-[var(--ap-text-secondary)]"
              >
                <p className="text-sm font-bold text-[var(--ap-text)]">No Google Places photos available</p>
                <p>{data.photos.note}</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {data.photos.items.map((photo) => (
                  <PhotoCard key={photo.photoId} photo={photo} />
                ))}
              </div>
            )}
          </div>

          {/* Tab Panel 3: Public YouTube Walkthroughs */}
          <div
            id="vd-panel-videos"
            role="tabpanel"
            aria-labelledby="vd-tab-videos"
            hidden={activeTab !== 'videos'}
            className="space-y-4"
          >
            <p className="text-xs leading-relaxed text-[var(--ap-text-secondary)]">
              {data.publicVideos.note}
            </p>
            {data.publicVideos.items.length === 0 ? (
              <div
                data-testid="public-videos-empty"
                className="flex flex-col items-start gap-2 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/60 p-5 text-xs text-[var(--ap-text-secondary)]"
              >
                <p className="text-sm font-bold text-[var(--ap-text)]">
                  {data.publicVideos.status === 'unavailable'
                    ? 'Public video search is not enabled yet'
                    : 'No public walkthrough videos found'}
                </p>
                <p>{data.publicVideos.note}</p>
                <div className="flex flex-wrap gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setAssistanceOpen(true)}
                    className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-xs font-bold text-[var(--ap-text)] hover:border-[var(--ap-primary)]"
                  >
                    <HandHelping className="h-4 w-4 shrink-0 text-[var(--ap-primary)]" aria-hidden="true" />
                    <span>Request verification</span>
                  </button>
                  <Link
                    to={captureUrl}
                    className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-xs font-bold text-[var(--ap-primary)] hover:border-[var(--ap-primary)]"
                  >
                    <Video className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Film a verified walkthrough instead</span>
                  </Link>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {data.publicVideos.items.map((video) => (
                  <VideoCard key={video.videoId} video={video} />
                ))}
              </div>
            )}
          </div>

          {/* Tab Panel 4: Gemini Camera Assist (User-provided photo) */}
          <div
            id="vd-panel-camera"
            role="tabpanel"
            aria-labelledby="vd-tab-camera"
            hidden={activeTab !== 'camera'}
            className="space-y-4"
          >
            <div className="rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/60 p-4 sm:p-5">
              <div className="space-y-3">
                <div className="space-y-1">
                  <h3 className="text-sm font-extrabold text-[var(--ap-text)]">
                    Inspect a photo with Gemini Camera Assist
                  </h3>
                  <p className="text-xs leading-relaxed text-[var(--ap-text-secondary)]">
                    {data.cameraAssist.note}
                  </p>
                </div>

                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="flex-1 space-y-1">
                    <label
                      htmlFor={`vd-camera-q-${place.placeId}`}
                      className="block text-xs font-semibold text-[var(--ap-text)]"
                    >
                      Optional question about the photo
                    </label>
                    <input
                      id={`vd-camera-q-${place.placeId}`}
                      type="text"
                      value={cameraQuestion}
                      onChange={(e) => setCameraQuestion(e.target.value)}
                      placeholder="e.g., Are there steps or a kerb in front of this door?"
                      className="min-h-[48px] w-full rounded-xl border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-3.5 text-sm text-[var(--ap-text)] placeholder:text-[var(--ap-text-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ap-focus)]"
                    />
                  </div>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    data-testid="vd-camera-input"
                    className="sr-only"
                    aria-label="Take or upload an entrance photo for Gemini Camera Assist inspection"
                    onChange={(e) => void handleCameraFile(e)}
                  />
                  <button
                    type="button"
                    data-testid="vd-camera-upload-btn"
                    disabled={cameraBusy}
                    aria-busy={cameraBusy}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-full bg-[var(--ap-primary)] px-5 text-sm font-bold text-[var(--ap-primary-fg)] transition-colors hover:bg-[var(--ap-primary-hover)] disabled:opacity-60"
                  >
                    {cameraBusy ? (
                      <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
                    ) : (
                      <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                    <span>{cameraBusy ? 'Inspecting photo…' : 'Take or upload photo'}</span>
                  </button>
                </div>

                {cameraError && (
                  <p role="alert" className="text-xs font-semibold text-[var(--ap-not-usable-text)]">
                    {cameraError}
                  </p>
                )}

                <ul className="space-y-1 text-[11px] text-[var(--ap-text-muted)]">
                  {data.cameraAssist.limitations.map((lim) => (
                    <li key={lim} className="flex items-start gap-1.5">
                      <span aria-hidden="true">•</span>
                      <span>{lim}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {cameraResult && (
              <div
                data-testid="vd-camera-result"
                className="space-y-4 rounded-2xl border border-[var(--ap-primary)]/35 bg-[var(--ap-surface)] p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--ap-help-border)] bg-[var(--ap-help-bg)] px-3 py-1 text-[11px] font-bold text-[var(--ap-help-text)]">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Observation only · Not measured</span>
                  </span>
                  <span className="rounded-full bg-[var(--ap-surface-muted)] px-3 py-1 text-[11px] font-semibold text-[var(--ap-text-secondary)]">
                    Cannot verify full route from one photo
                  </span>
                </div>

                <div className="flex flex-col gap-4 sm:flex-row">
                  {cameraPreviewUrl && (
                    <img
                      src={cameraPreviewUrl}
                      alt="Uploaded entrance photo being inspected"
                      className="h-32 w-32 shrink-0 rounded-xl border border-[var(--ap-border)] object-cover"
                    />
                  )}
                  <div className="space-y-2">
                    <p className="text-sm font-semibold leading-relaxed text-[var(--ap-text)]">
                      {cameraResult.answerText}
                    </p>
                    {cameraResult.detectedHazards.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {cameraResult.detectedHazards.map((hazard) => (
                          <span
                            key={hazard}
                            className="rounded-full border border-[var(--ap-not-usable-border)]/50 bg-[var(--ap-not-usable-bg)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--ap-not-usable-text)]"
                          >
                            {hazard}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {cameraResult.visibleFeatures && cameraResult.visibleFeatures.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-xs font-extrabold uppercase tracking-wider text-[var(--ap-text-muted)]">
                      Visible Features (Visual Observations Only)
                    </h4>
                    <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {cameraResult.visibleFeatures.map((feat, idx) => (
                        <li
                          key={`${feat.category}-${idx}`}
                          className="rounded-xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/60 p-3 text-xs"
                        >
                          <div className="mb-1 flex items-center justify-between gap-2">
                            <span className="font-bold text-[var(--ap-primary)]">
                              {FEATURE_LABELS[feat.category] ?? 'Observation'}
                            </span>
                            <span className="rounded bg-[var(--ap-surface)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--ap-text-muted)]">
                              Not measured
                            </span>
                          </div>
                          <p className="text-[var(--ap-text)]">{feat.observation}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {cameraResult.limitations && cameraResult.limitations.length > 0 && (
                  <div className="rounded-xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/50 p-3 text-[11px] text-[var(--ap-text-secondary)]">
                    <p className="mb-1 font-bold text-[var(--ap-text)]">Limitations & Provenance</p>
                    <ul className="space-y-0.5">
                      {cameraResult.limitations.map((lim) => (
                        <li key={lim}>• {lim}</li>
                      ))}
                    </ul>
                    {cameraResult.provenance && (
                      <p className="mt-1.5 text-[var(--ap-text-muted)]">
                        Source: {cameraResult.provenance.sourceName} · Analyzed{' '}
                        {formatRetrievedAt(cameraResult.provenance.retrievedAt)}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <p className="text-right text-[11px] text-[var(--ap-text-muted)]">
            Visual references retrieved {formatRetrievedAt(data.retrievedAt)}
          </p>
        </div>
      )}

      <AssistanceRequestModal
        open={assistanceOpen}
        onClose={() => setAssistanceOpen(false)}
        place={{
          placeId: place.placeId,
          name: place.name,
          formattedAddress: place.formattedAddress,
          location: place.location,
        }}
        profilePreset={profile.preset}
        language={language}
      />
    </section>
  );
}
