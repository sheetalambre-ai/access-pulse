import type {
  GeoPoint,
  Place,
  PlacePhotoReference,
  PublicVideoReference,
  StreetViewPointCheck,
  VisualAccessDiscoveryResponse,
  VisualDiscoveryStatus,
  VisualEvidenceAttribution,
} from '@accesspulse/shared';
import { env } from '../config/env.js';
import { hasGeminiApiKey } from '../config/models.js';
import {
  GOOGLE_PLACE_PHOTO_NAME_REGEX,
  fetchGooglePlacePhotos,
} from './places-service.js';

export const STREET_VIEW_OUTDATED_MONTHS = 24;
export const YOUTUBE_VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

const STREET_VIEW_METADATA_URL = 'https://maps.googleapis.com/maps/api/streetview/metadata';
const YOUTUBE_SEARCH_URL = 'https://www.googleapis.com/youtube/v3/search';
const PUBLIC_VIDEO_CACHE_TTL_MS = 30 * 60 * 1000;

const publicVideoCache = new Map<
  string,
  {
    value: VisualAccessDiscoveryResponse['publicVideos'];
    expiresAt: number;
  }
>();

export function clearPublicVideoCache(): void {
  publicVideoCache.clear();
}

export const VISUAL_DISCOVERY_SAFETY_DISCLAIMER =
  'External imagery, public videos, and single-photo camera checks are for self-inspection only. They cannot verify a complete route or generate a positive accessibility verdict.';

export const CAMERA_ASSIST_LIMITATIONS = [
  'Single-photo visual observation only — not a physical measurement and cannot verify a complete entrance route.',
  'Cannot see stairs, ramps, kerbs, or obstacles outside the frame or around corners.',
  'Temporary conditions such as parked vehicles, crowds, wet floors, or closed gates can change at any time.',
];

/**
 * Computes age in whole months for a Street View imagery date ("YYYY-MM" or "YYYY-MM-DD").
 * Returns null if the date is missing or unparseable — never fabricates timestamps.
 */
export function computeImageryAgeMonths(imageryDate: string | undefined, now: Date): number | null {
  if (!imageryDate) return null;
  const match = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(imageryDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return null;
  }
  const diffMonths = (now.getUTCFullYear() - year) * 12 + (now.getUTCMonth() + 1 - month);
  return Math.max(0, diffMonths);
}

function isValidCoordinate(point: GeoPoint | undefined): point is GeoPoint {
  if (!point) return false;
  if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) return false;
  if (Math.abs(point.lat) > 90 || Math.abs(point.lng) > 180) return false;
  if (point.lat === 0 && point.lng === 0) return false;
  return true;
}

function streetViewLimitations(isOutdated: boolean): string[] {
  const base = [
    'External Google Street View panorama for self-inspection only — NOT analyzed by AI or used for verdicts.',
    'May not show the interior doorway, side gates, or current temporary barriers.',
  ];
  if (isOutdated) {
    base.unshift(
      `Imagery is more than ${STREET_VIEW_OUTDATED_MONTHS} months old; entrances, ramps, or kerbs may have changed since capture.`,
    );
  }
  return base;
}

interface StreetViewMetadataJson {
  status?: string;
  pano_id?: string;
  date?: string;
  copyright?: string;
  location?: { lat?: number; lng?: number };
  error_message?: string;
}

/**
 * Checks Google Street View Static metadata (free metadata SKU) for up to 3 approach points.
 * Never downloads Street View imagery bytes and never feeds Street View into Gemini.
 */
export async function discoverStreetViewMetadata(
  points: Array<{ label: string; location: GeoPoint }>,
  options?: {
    fetchImpl?: typeof fetch;
    apiKey?: string;
    allowClientMapsFallback?: boolean;
    now?: Date;
    logger?: { warn: (msg: string) => void };
  },
): Promise<VisualAccessDiscoveryResponse['streetView']> {
  const now = options?.now ?? new Date();
  const retrievedAt = now.toISOString();
  const apiKey = options?.apiKey ?? env.GOOGLE_MAPS_API_KEY;
  const allowClientMapsFallback =
    options?.allowClientMapsFallback ?? Boolean(env.VITE_GOOGLE_MAPS_API_KEY || apiKey);

  const validPoints = points.filter((p) => isValidCoordinate(p.location)).slice(0, 3);
  if (validPoints.length === 0) {
    return {
      status: 'no_coverage',
      note: 'No valid coordinates are available to check Street View coverage.',
      allowClientMapsFallback: false,
      points: [],
    };
  }

  if (!apiKey || (!options?.fetchImpl && process.env.DISABLE_LIVE_PLACES === 'true')) {
    return {
      status: 'unavailable',
      note: allowClientMapsFallback
        ? 'Server-side Street View metadata check is unavailable; you can still inspect coverage directly in the interactive map.'
        : 'Google Street View metadata API key is not configured.',
      allowClientMapsFallback,
      points: validPoints.map((p) => ({
        label: p.label,
        requestedLocation: p.location,
        status: 'api_not_enabled',
        provenance: {
          sourceType: 'google_street_view',
          sourceName: 'Google Street View',
          retrievedAt,
          attributions: [{ displayName: 'Google Street View' }],
          verificationStatus: 'external_unverified',
          limitations: streetViewLimitations(false),
        },
      })),
    };
  }

  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  const checks: StreetViewPointCheck[] = [];
  const seenPanoIds = new Set<string>();

  for (const pt of validPoints) {
    try {
      const url =
        `${STREET_VIEW_METADATA_URL}?location=${encodeURIComponent(`${pt.location.lat},${pt.location.lng}`)}` +
        `&radius=60&source=outdoor&key=${encodeURIComponent(apiKey)}`;
      const res = await fetchFn(url, { method: 'GET' });
      if (!res.ok) {
        checks.push({
          label: pt.label,
          requestedLocation: pt.location,
          status: 'error',
          provenance: {
            sourceType: 'google_street_view',
            sourceName: 'Google Street View',
            retrievedAt,
            attributions: [{ displayName: 'Google Street View' }],
            verificationStatus: 'external_unverified',
            limitations: streetViewLimitations(false),
          },
        });
        continue;
      }

      const json = (await res.json()) as StreetViewMetadataJson;
      const svStatus = json.status ?? 'UNKNOWN';

      if (svStatus === 'OK' && json.pano_id) {
        // Deduplicate repeated panoramas across nearby approach coordinates
        if (seenPanoIds.has(json.pano_id)) {
          continue;
        }
        seenPanoIds.add(json.pano_id);

        const imageryDate = typeof json.date === 'string' && json.date.trim() ? json.date.trim() : undefined;
        const monthsOld = computeImageryAgeMonths(imageryDate, now);
        const isOutdated = monthsOld !== null && monthsOld > STREET_VIEW_OUTDATED_MONTHS;
        const panoLocation =
          typeof json.location?.lat === 'number' && typeof json.location?.lng === 'number'
            ? { lat: json.location.lat, lng: json.location.lng }
            : pt.location;
        const copyright = json.copyright?.trim() || '© Google';
        const sourceUrl = `https://www.google.com/maps/@?api=1&map_action=pano&pano=${encodeURIComponent(json.pano_id)}`;

        checks.push({
          label: pt.label,
          requestedLocation: pt.location,
          status: 'available',
          panoId: json.pano_id,
          location: panoLocation,
          ...(imageryDate ? { imageryDate } : {}),
          isOutdated,
          monthsOld,
          copyright,
          provenance: {
            sourceType: 'google_street_view',
            sourceName: 'Google Street View',
            sourceUrl,
            externalId: json.pano_id,
            ...(imageryDate ? { capturedAt: imageryDate } : {}),
            retrievedAt,
            attributions: [{ displayName: copyright, uri: sourceUrl }],
            verificationStatus: 'external_unverified',
            limitations: streetViewLimitations(isOutdated),
          },
        });
      } else if (svStatus === 'ZERO_RESULTS' || svStatus === 'NOT_FOUND') {
        checks.push({
          label: pt.label,
          requestedLocation: pt.location,
          status: 'no_coverage',
          provenance: {
            sourceType: 'google_street_view',
            sourceName: 'Google Street View',
            retrievedAt,
            attributions: [{ displayName: 'Google Street View' }],
            verificationStatus: 'external_unverified',
            limitations: ['No outdoor Street View panorama was found within 60 m of this coordinate.'],
          },
        });
      } else if (svStatus === 'REQUEST_DENIED') {
        options?.logger?.warn(
          'Street View Static metadata returned REQUEST_DENIED (API may not be enabled on this project).',
        );
        checks.push({
          label: pt.label,
          requestedLocation: pt.location,
          status: 'api_not_enabled',
          provenance: {
            sourceType: 'google_street_view',
            sourceName: 'Google Street View',
            retrievedAt,
            attributions: [{ displayName: 'Google Street View' }],
            verificationStatus: 'external_unverified',
            limitations: [
              'Server-side Street View Static metadata API is not enabled on this project; interactive Google Maps JS fallback may still load coverage in the browser.',
            ],
          },
        });
      } else {
        checks.push({
          label: pt.label,
          requestedLocation: pt.location,
          status: 'error',
          provenance: {
            sourceType: 'google_street_view',
            sourceName: 'Google Street View',
            retrievedAt,
            attributions: [{ displayName: 'Google Street View' }],
            verificationStatus: 'external_unverified',
            limitations: [`Street View metadata check returned status ${svStatus}.`],
          },
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      options?.logger?.warn(`Street View metadata lookup failed (${msg}).`);
      checks.push({
        label: pt.label,
        requestedLocation: pt.location,
        status: 'error',
        provenance: {
          sourceType: 'google_street_view',
          sourceName: 'Google Street View',
          retrievedAt,
          attributions: [{ displayName: 'Google Street View' }],
          verificationStatus: 'external_unverified',
          limitations: ['Could not reach the Street View metadata endpoint right now.'],
        },
      });
    }
  }

  let status: VisualDiscoveryStatus = 'no_coverage';
  let note = 'No outdoor Street View panorama was found near this destination.';

  if (checks.some((c) => c.status === 'available')) {
    status = 'available';
    const anyOutdated = checks.some((c) => c.isOutdated);
    note = anyOutdated
      ? 'Street View coverage is available, but some imagery is over 24 months old. Inspect carefully and confirm current conditions on arrival.'
      : 'Interactive Street View coverage is available for self-inspection of the exterior approach.';
  } else if (checks.some((c) => c.status === 'api_not_enabled')) {
    status = 'unavailable';
    note = allowClientMapsFallback
      ? 'Server-side Street View Static metadata check is not enabled yet. Attempting live lookup via Google Maps JS in your browser.'
      : 'Street View Static metadata API is not enabled on the Google Cloud project.';
  } else if (checks.some((c) => c.status === 'error')) {
    status = 'error';
    note = 'Street View coverage could not be checked right now. Try again later or open Google Maps directly.';
  }

  return {
    status,
    note,
    allowClientMapsFallback,
    points: checks,
  };
}

/**
 * Discovers Google Places API (New) photos with strict author attribution and zero local persistence.
 */
export async function discoverPlacePhotos(
  placeId: string,
  options?: { fetchImpl?: typeof fetch; now?: Date; logger?: { warn: (msg: string) => void } },
): Promise<VisualAccessDiscoveryResponse['photos']> {
  const result = await fetchGooglePlacePhotos(placeId, options);
  if (!result) {
    const isSynthetic = placeId.startsWith('place_') || placeId.startsWith('custom_');
    return {
      status: isSynthetic ? 'no_coverage' : 'unavailable',
      note: isSynthetic
        ? 'No linked Google Place photo gallery is available for this local record.'
        : 'Google Places photos are currently unavailable.',
      items: [],
    };
  }

  const validPhotos = result.photos
    .filter((p): p is typeof p & { name: string } => typeof p.name === 'string' && GOOGLE_PLACE_PHOTO_NAME_REGEX.test(p.name))
    .slice(0, 6);

  if (validPhotos.length === 0) {
    return {
      status: 'no_coverage',
      note: 'Google Places returned no public photos for this destination.',
      items: [],
    };
  }

  const items: PlacePhotoReference[] = validPhotos.map((p, idx) => {
    const segments = p.name.split('/');
    const photoId = segments[segments.length - 1] || `photo_${idx + 1}`;
    const attributions: VisualEvidenceAttribution[] = (p.authorAttributions ?? [])
      .filter((a) => typeof a.displayName === 'string' && a.displayName.trim().length > 0)
      .map((a) => ({
        displayName: a.displayName!.trim(),
        ...(a.uri ? { uri: a.uri } : {}),
        ...(a.photoUri ? { photoUri: a.photoUri } : {}),
      }));

    if (attributions.length === 0) {
      attributions.push({
        displayName: 'Google Maps contributor',
        ...(p.googleMapsUri || result.googleMapsUri
          ? { uri: p.googleMapsUri || result.googleMapsUri }
          : {}),
      });
    }

    const sourceUrl = p.googleMapsUri || result.googleMapsUri;
    return {
      photoId,
      photoName: p.name,
      proxyUrl: `/api/places/photo?name=${encodeURIComponent(p.name)}&maxWidthPx=800`,
      ...(typeof p.widthPx === 'number' ? { widthPx: p.widthPx } : {}),
      ...(typeof p.heightPx === 'number' ? { heightPx: p.heightPx } : {}),
      ...(sourceUrl ? { googleMapsUri: sourceUrl } : {}),
      ...(p.flagContentUri ? { flagContentUri: p.flagContentUri } : {}),
      provenance: {
        sourceType: 'google_places_photo',
        sourceName: 'Google Places API (New)',
        ...(sourceUrl ? { sourceUrl } : {}),
        externalId: p.name,
        retrievedAt: result.retrievedAt,
        attributions,
        verificationStatus: 'external_unverified',
        limitations: [
          'External photo from Google Places — may not depict the accessible entrance or drop-off route.',
          'Photo capture date is not provided by Google Places; physical conditions may have changed.',
        ],
      },
    };
  });

  return {
    status: 'available',
    note: 'External place photos from Google Maps contributors. Check author attributions — photos may show interiors, signage, or older conditions rather than the step-free entrance.',
    items,
  };
}

interface YouTubeSearchResponse {
  items?: Array<{
    id?: { videoId?: string };
    snippet?: {
      title?: string;
      channelTitle?: string;
      channelId?: string;
      publishedAt?: string;
      thumbnails?: {
        high?: { url?: string };
        medium?: { url?: string };
        default?: { url?: string };
      };
    };
  }>;
  error?: { message?: string };
}

function buildVideoQuery(place: Place): string {
  const parts = [place.name.trim()];
  const cityToken = place.formattedAddress
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(-3, -1)
    .find((s) => !/\d{5,}/.test(s));
  if (cityToken && !place.name.toLowerCase().includes(cityToken.toLowerCase())) {
    parts.push(cityToken);
  }
  parts.push('entrance walkthrough');
  return parts.join(' ');
}

/**
 * Discovers publicly embeddable walkthrough videos via YouTube Data API v3 only.
 * Never scrapes YouTube HTML, downloads videos, or feeds third-party videos into Gemini.
 */
export async function discoverPublicWalkthroughVideos(
  place: Place,
  options?: {
    fetchImpl?: typeof fetch;
    apiKey?: string;
    now?: Date;
    logger?: { warn: (msg: string) => void };
  },
): Promise<VisualAccessDiscoveryResponse['publicVideos']> {
  const apiKey = options?.apiKey ?? env.YOUTUBE_API_KEY;
  if (!apiKey || (!options?.fetchImpl && process.env.DISABLE_LIVE_EXTERNAL === 'true')) {
    return {
      status: 'unavailable',
      note: 'Public YouTube walkthrough discovery requires enabling YouTube Data API v3 and setting YOUTUBE_API_KEY. No videos were scraped.',
      items: [],
    };
  }

  const now = options?.now ?? new Date();
  const nowMs = now.getTime();
  if (!options?.fetchImpl) {
    const cached = publicVideoCache.get(place.placeId);
    if (cached && cached.expiresAt > nowMs) {
      return cached.value;
    }
  }

  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  const query = buildVideoQuery(place);
  try {
    const url =
      `${YOUTUBE_SEARCH_URL}?part=snippet&type=video&videoEmbeddable=true&safeSearch=strict&maxResults=3` +
      `&q=${encodeURIComponent(query)}&key=${encodeURIComponent(apiKey)}`;
    const res = await fetchFn(url, { method: 'GET' });
    if (res.status === 403 || res.status === 429) {
      options?.logger?.warn(`YouTube Data API v3 returned HTTP ${res.status} for ${place.placeId}.`);
      return {
        status: 'unavailable',
        note: 'YouTube Data API v3 is currently unavailable or quota-limited. Check again later.',
        items: [],
      };
    }
    if (!res.ok) {
      options?.logger?.warn(`YouTube Data API v3 returned HTTP ${res.status} for ${place.placeId}.`);
      return {
        status: 'error',
        note: 'Could not search public walkthrough videos right now.',
        items: [],
      };
    }

    const json = (await res.json()) as YouTubeSearchResponse;
    const retrievedAt = now.toISOString();
    const items: PublicVideoReference[] = (json.items ?? [])
      .map((item): PublicVideoReference | null => {
        const videoId = item.id?.videoId?.trim() ?? '';
        if (!YOUTUBE_VIDEO_ID_REGEX.test(videoId)) return null;
        const title = item.snippet?.title?.trim() || 'Untitled video';
        const channelTitle = item.snippet?.channelTitle?.trim() || 'YouTube creator';
        const channelId = item.snippet?.channelId?.trim() || undefined;
        const publishedAt = item.snippet?.publishedAt?.trim() || undefined;
        const thumbnailUrl =
          item.snippet?.thumbnails?.high?.url ||
          item.snippet?.thumbnails?.medium?.url ||
          item.snippet?.thumbnails?.default?.url ||
          undefined;
        const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
        const embedUrl = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}`;

        return {
          videoId,
          title,
          channelTitle,
          ...(channelId ? { channelId } : {}),
          embedUrl,
          watchUrl,
          ...(thumbnailUrl ? { thumbnailUrl } : {}),
          ...(publishedAt ? { publishedAt } : {}),
          provenance: {
            sourceType: 'youtube_public_video',
            sourceName: 'YouTube Data API v3',
            sourceUrl: watchUrl,
            externalId: videoId,
            ...(publishedAt ? { publishedAt } : {}),
            retrievedAt,
            attributions: [
              {
                displayName: channelTitle,
                uri: channelId ? `https://www.youtube.com/channel/${encodeURIComponent(channelId)}` : watchUrl,
              },
            ],
            verificationStatus: 'external_unverified',
            limitations: [
              'Third-party public YouTube video — not independently reviewed or verified by AccessPulse.',
              'Does not guarantee current entrance conditions or physical accessibility measurements.',
            ],
          },
        };
      })
      .filter((v): v is PublicVideoReference => v !== null);

    const payload: VisualAccessDiscoveryResponse['publicVideos'] =
      items.length > 0
        ? {
            status: 'available',
            note: 'Public embeddable walkthrough videos from YouTube. Attribution belongs to each creator; videos are not automatically analyzed or verified.',
            items,
          }
        : {
            status: 'no_coverage',
            note: 'No embeddable public walkthrough videos were found for this destination.',
            items: [],
          };

    if (!options?.fetchImpl) {
      publicVideoCache.set(place.placeId, { value: payload, expiresAt: nowMs + PUBLIC_VIDEO_CACHE_TTL_MS });
    }
    return payload;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    options?.logger?.warn(`YouTube walkthrough lookup failed (${msg}).`);
    return {
      status: 'error',
      note: 'Public walkthrough search failed due to a network error.',
      items: [],
    };
  }
}

export async function buildVisualAccessDiscovery(
  input: {
    place: Place;
    hasVerifiedAudit: boolean;
    approachPoints?: Array<{ label: string; location: GeoPoint }>;
  },
  options?: {
    fetchImpl?: typeof fetch;
    mapsApiKey?: string;
    youtubeApiKey?: string;
    allowClientMapsFallback?: boolean;
    now?: Date;
    logger?: { warn: (msg: string) => void };
  },
): Promise<VisualAccessDiscoveryResponse> {
  const now = options?.now ?? new Date();
  const points =
    input.approachPoints && input.approachPoints.length > 0
      ? input.approachPoints
      : [{ label: input.place.name, location: input.place.location }];

  const [streetView, photos, publicVideos] = await Promise.all([
    discoverStreetViewMetadata(points, {
      fetchImpl: options?.fetchImpl,
      apiKey: options?.mapsApiKey,
      allowClientMapsFallback: options?.allowClientMapsFallback,
      now,
      logger: options?.logger,
    }),
    discoverPlacePhotos(input.place.placeId, {
      fetchImpl: options?.fetchImpl,
      now,
      logger: options?.logger,
    }),
    discoverPublicWalkthroughVideos(input.place, {
      fetchImpl: options?.fetchImpl,
      apiKey: options?.youtubeApiKey,
      now,
      logger: options?.logger,
    }),
  ]);

  const geminiAvailable = hasGeminiApiKey();

  return {
    placeId: input.place.placeId,
    placeName: input.place.name,
    hasVerifiedAudit: input.hasVerifiedAudit,
    retrievedAt: now.toISOString(),
    safetyDisclaimer: VISUAL_DISCOVERY_SAFETY_DISCLAIMER,
    streetView,
    photos,
    publicVideos,
    cameraAssist: {
      available: geminiAvailable,
      recommended: !input.hasVerifiedAudit,
      note: geminiAvailable
        ? input.hasVerifiedAudit
          ? 'Use Gemini Camera Assist on arrival to double-check for temporary obstructions like parked vehicles or wet floors.'
          : 'No verified audit exists yet — use Gemini Camera Assist with a live photo or upload to spot visible steps, kerbs, ramps, or obstructions.'
        : 'Live photo analysis requires a configured Gemini API key.',
      limitations: [...CAMERA_ASSIST_LIMITATIONS],
    },
  };
}
