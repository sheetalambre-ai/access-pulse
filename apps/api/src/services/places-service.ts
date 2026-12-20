import type {
  GoogleAccessibilityOptions,
  GooglePlaceEntrance,
  GooglePlaceNavigationPoint,
  GooglePlaceSupplement,
  Place,
} from '@accesspulse/shared';
import { env } from '../config/env.js';
import { hasMapsApiKey } from '../config/models.js';
import type { DataRepository } from '../storage/types.js';

export interface SearchPlacesOptions {
  q?: string;
  lat?: number;
  lng?: number;
  fetchImpl?: typeof fetch;
  logger?: { warn: (msg: string) => void };
}

interface GooglePlaceItem {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
  primaryTypeDisplayName?: { text?: string };
  accessibilityOptions?: GoogleAccessibilityOptions;
  businessStatus?: string;
  currentOpeningHours?: { openNow?: boolean };
  regularOpeningHours?: { weekdayDescriptions?: string[] };
  googleMapsUri?: string;
  entrances?: Array<{
    location?: { latitude?: number; longitude?: number };
    buildingId?: string;
  }>;
  navigationPoints?: Array<{
    location?: { latitude?: number; longitude?: number };
    restrictedTravelModes?: string[];
  }>;
  nationalPhoneNumber?: string;
  websiteUri?: string;
  photos?: RawGooglePlacePhoto[];
}

export interface NearbyGooglePlaceRecord {
  place: Place;
  businessStatus?: string;
  openNow?: boolean;
  weekdayDescriptions?: string[];
  phoneNumber?: string;
  websiteUri?: string;
  googleMapsUri?: string;
  firstPhoto?: RawGooglePlacePhoto;
  retrievedAt: string;
}

const PLACES_NEARBY_URL = 'https://places.googleapis.com/v1/places:searchNearby';
const PLACES_NEARBY_FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.location',
  'places.primaryTypeDisplayName',
  'places.accessibilityOptions',
  'places.businessStatus',
  'places.currentOpeningHours.openNow',
  'places.regularOpeningHours.weekdayDescriptions',
  'places.nationalPhoneNumber',
  'places.websiteUri',
  'places.googleMapsUri',
  'places.photos',
].join(',');

const NEARBY_CACHE_TTL_MS = 3 * 60 * 1000;
const nearbyCache = new Map<string, { value: NearbyGooglePlaceRecord[]; expiresAt: number }>();

export function clearNearbyPlacesCache(): void {
  nearbyCache.clear();
}

function mapNearbyRecord(item: GooglePlaceItem, retrievedAt: string): NearbyGooglePlaceRecord | null {
  const place = mapGooglePlace(item);
  if (!place) return null;
  const firstPhoto = Array.isArray(item.photos)
    ? item.photos.find((p) => typeof p.name === 'string' && GOOGLE_PLACE_PHOTO_NAME_REGEX.test(p.name))
    : undefined;
  return {
    place,
    ...(item.businessStatus ? { businessStatus: item.businessStatus } : {}),
    ...(typeof item.currentOpeningHours?.openNow === 'boolean'
      ? { openNow: item.currentOpeningHours.openNow }
      : {}),
    ...(item.regularOpeningHours?.weekdayDescriptions?.length
      ? { weekdayDescriptions: item.regularOpeningHours.weekdayDescriptions.slice(0, 7) }
      : {}),
    ...(item.nationalPhoneNumber ? { phoneNumber: item.nationalPhoneNumber } : {}),
    ...(item.websiteUri ? { websiteUri: item.websiteUri } : {}),
    ...(item.googleMapsUri ? { googleMapsUri: item.googleMapsUri } : {}),
    ...(firstPhoto ? { firstPhoto } : {}),
    retrievedAt,
  };
}

/**
 * Discovers nearby destinations via Google Places API (New) Nearby Search + optional bounded Text Search fallback.
 * Cached strictly in memory (3-min TTL) — never persisted to Firestore or local DB.
 */
export async function searchNearbyGooglePlaces(
  input: {
    includedTypes: string[];
    textQueryFallback?: string;
    location: { lat: number; lng: number };
    radiusMeters: number;
    maxResultCount?: number;
  },
  options?: { fetchImpl?: typeof fetch; logger?: { warn: (msg: string) => void }; now?: Date },
): Promise<NearbyGooglePlaceRecord[]> {
  if (!options?.fetchImpl && (!hasMapsApiKey() || process.env.DISABLE_LIVE_PLACES === 'true')) {
    return [];
  }

  const radius = Math.max(500, Math.min(25000, Math.round(input.radiusMeters)));
  const maxResultCount = Math.max(1, Math.min(20, input.maxResultCount ?? 12));
  const cacheKey = `${input.includedTypes.join(',')}|${input.textQueryFallback ?? ''}|${input.location.lat.toFixed(3)},${input.location.lng.toFixed(3)}|${radius}|${maxResultCount}`;
  const nowMs = (options?.now ?? new Date()).getTime();
  if (!options?.fetchImpl) {
    const cached = nearbyCache.get(cacheKey);
    if (cached && cached.expiresAt > nowMs) {
      return cached.value;
    }
  }

  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  const retrievedAt = (options?.now ?? new Date()).toISOString();
  const byId = new Map<string, NearbyGooglePlaceRecord>();

  if (input.includedTypes.length > 0) {
    try {
      const res = await fetchFn(PLACES_NEARBY_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': env.GOOGLE_MAPS_API_KEY,
          'X-Goog-FieldMask': PLACES_NEARBY_FIELD_MASK,
        },
        body: JSON.stringify({
          includedTypes: input.includedTypes.slice(0, 5),
          maxResultCount,
          locationRestriction: {
            circle: {
              center: { latitude: input.location.lat, longitude: input.location.lng },
              radius,
            },
          },
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as GooglePlacesSearchResponse;
        for (const item of json.places ?? []) {
          const mapped = mapNearbyRecord(item, retrievedAt);
          if (mapped && !byId.has(mapped.place.placeId)) {
            byId.set(mapped.place.placeId, mapped);
          }
        }
      } else {
        options?.logger?.warn(`Google Places Nearby Search returned HTTP ${res.status}.`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      options?.logger?.warn(`Google Places Nearby Search failed (${msg}).`);
    }
  }

  // Bounded Text Search fallback for compound categories (e.g. "food court") or sparse nearby hits
  if (input.textQueryFallback && byId.size < 3) {
    try {
      const res = await fetchFn(PLACES_SEARCH_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': env.GOOGLE_MAPS_API_KEY,
          'X-Goog-FieldMask': PLACES_NEARBY_FIELD_MASK,
        },
        body: JSON.stringify({
          textQuery: input.textQueryFallback,
          pageSize: Math.min(10, maxResultCount),
          locationBias: {
            circle: {
              center: { latitude: input.location.lat, longitude: input.location.lng },
              radius,
            },
          },
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as GooglePlacesSearchResponse;
        for (const item of json.places ?? []) {
          const mapped = mapNearbyRecord(item, retrievedAt);
          if (mapped && !byId.has(mapped.place.placeId)) {
            byId.set(mapped.place.placeId, mapped);
          }
        }
      } else {
        options?.logger?.warn(`Google Places Text Search fallback returned HTTP ${res.status}.`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      options?.logger?.warn(`Google Places Text Search fallback failed (${msg}).`);
    }
  }

  const results = Array.from(byId.values());
  if (!options?.fetchImpl && results.length > 0) {
    nearbyCache.set(cacheKey, { value: results, expiresAt: nowMs + NEARBY_CACHE_TTL_MS });
  }
  return results;
}

interface GooglePlacesSearchResponse {
  places?: GooglePlaceItem[];
}

const PLACES_SEARCH_URL = 'https://places.googleapis.com/v1/places:searchText';
const PLACES_DETAILS_BASE_URL = 'https://places.googleapis.com/v1/places';
const PLACES_FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.location',
  'places.primaryTypeDisplayName',
  'places.accessibilityOptions',
].join(',');

const PLACES_DETAIL_CORE_FIELD_MASK = [
  'id',
  'displayName',
  'formattedAddress',
  'location',
  'primaryTypeDisplayName',
  'accessibilityOptions',
  'businessStatus',
  'currentOpeningHours.openNow',
  'regularOpeningHours.weekdayDescriptions',
  'googleMapsUri',
].join(',');

const PLACES_DETAIL_FULL_FIELD_MASK = [
  PLACES_DETAIL_CORE_FIELD_MASK,
  'entrances',
  'navigationPoints',
].join(',');

const PLACES_PHOTOS_FIELD_MASK = [
  'id',
  'displayName',
  'googleMapsUri',
  'photos',
].join(',');

export const GOOGLE_PLACE_PHOTO_NAME_REGEX =
  /^places\/[A-Za-z0-9_-]+\/photos\/[A-Za-z0-9_-]+$/;

export interface RawGooglePlacePhoto {
  name?: string;
  widthPx?: number;
  heightPx?: number;
  authorAttributions?: Array<{
    displayName?: string;
    uri?: string;
    photoUri?: string;
  }>;
  flagContentUri?: string;
  googleMapsUri?: string;
}

const SUPPLEMENT_CACHE_TTL_MS = 5 * 60 * 1000;
const supplementCache = new Map<
  string,
  { value: { place?: Place; supplement: GooglePlaceSupplement }; expiresAt: number }
>();

const photoCache = new Map<
  string,
  {
    value: { photos: RawGooglePlacePhoto[]; googleMapsUri?: string; retrievedAt: string };
    expiresAt: number;
  }
>();

export function clearPlaceSupplementCache(): void {
  supplementCache.clear();
}

export function clearPlacePhotoCache(): void {
  photoCache.clear();
}

/**
 * Fetches ephemeral Google Places API (New) photo metadata strictly for visual discovery.
 * Never persists photo metadata or image bytes to disk/Firestore/GCS.
 * Uses a dedicated field mask so /summary and /ask never incur unnecessary photo SKU charges.
 */
export async function fetchGooglePlacePhotos(
  placeId: string,
  options?: { fetchImpl?: typeof fetch; logger?: { warn: (msg: string) => void }; now?: Date },
): Promise<{ photos: RawGooglePlacePhoto[]; googleMapsUri?: string; retrievedAt: string } | null> {
  const trimmed = placeId.trim();
  if (!trimmed || trimmed.startsWith('place_') || trimmed.startsWith('custom_')) return null;
  if (!options?.fetchImpl && (!hasMapsApiKey() || process.env.DISABLE_LIVE_PLACES === 'true')) {
    return null;
  }

  const nowMs = (options?.now ?? new Date()).getTime();
  if (!options?.fetchImpl) {
    const cached = photoCache.get(trimmed);
    if (cached && cached.expiresAt > nowMs) {
      return cached.value;
    }
  }

  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  try {
    const res = await fetchFn(`${PLACES_DETAILS_BASE_URL}/${encodeURIComponent(trimmed)}`, {
      method: 'GET',
      headers: {
        'X-Goog-Api-Key': env.GOOGLE_MAPS_API_KEY,
        'X-Goog-FieldMask': PLACES_PHOTOS_FIELD_MASK,
      },
    });
    if (!res.ok) {
      options?.logger?.warn(
        `Google Places photos returned HTTP ${res.status} for ${trimmed}.`,
      );
      return null;
    }
    const item = (await res.json()) as GooglePlaceItem & { photos?: RawGooglePlacePhoto[] };
    const retrievedAt = (options?.now ?? new Date()).toISOString();
    const result = {
      photos: Array.isArray(item.photos) ? item.photos : [],
      ...(item.googleMapsUri ? { googleMapsUri: item.googleMapsUri } : {}),
      retrievedAt,
    };
    if (!options?.fetchImpl) {
      photoCache.set(trimmed, { value: result, expiresAt: nowMs + SUPPLEMENT_CACHE_TTL_MS });
    }
    return result;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    options?.logger?.warn(`Google Places photos lookup failed (${msg}).`);
    return null;
  }
}

/**
 * Resolves a validated Google Places API (New) photo resource name to a short-lived HTTPS photoUri
 * using skipHttpRedirect=true so the server never exposes GOOGLE_MAPS_API_KEY or stores raw bytes.
 */
export async function resolveGooglePlacePhotoUri(
  photoName: string,
  maxWidthPx = 800,
  options?: { fetchImpl?: typeof fetch; logger?: { warn: (msg: string) => void } },
): Promise<string | null> {
  const trimmed = photoName.trim();
  if (!GOOGLE_PLACE_PHOTO_NAME_REGEX.test(trimmed)) {
    return null;
  }
  if (!options?.fetchImpl && (!hasMapsApiKey() || process.env.DISABLE_LIVE_PLACES === 'true')) {
    return null;
  }

  const clampedWidth = Math.max(200, Math.min(1200, Math.round(Number.isFinite(maxWidthPx) ? maxWidthPx : 800)));
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  try {
    const res = await fetchFn(
      `${PLACES_DETAILS_BASE_URL}/${trimmed}/media?maxWidthPx=${clampedWidth}&skipHttpRedirect=true`,
      {
        method: 'GET',
        headers: {
          'X-Goog-Api-Key': env.GOOGLE_MAPS_API_KEY,
        },
      },
    );
    if (!res.ok) {
      options?.logger?.warn(`Google Places photo media returned HTTP ${res.status} for ${trimmed}.`);
      return null;
    }
    const json = (await res.json()) as { photoUri?: unknown };
    const uri = typeof json.photoUri === 'string' ? json.photoUri.trim() : '';
    if (!uri.startsWith('https://')) {
      return null;
    }
    return uri;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    options?.logger?.warn(`Google Places photo media lookup failed (${msg}).`);
    return null;
  }
}

function mapSupplement(item: GooglePlaceItem, retrievedAt: string): GooglePlaceSupplement {
  const entrances: GooglePlaceEntrance[] = (item.entrances ?? [])
    .filter(
      (e): e is { location: { latitude: number; longitude: number }; buildingId?: string } =>
        typeof e.location?.latitude === 'number' && typeof e.location?.longitude === 'number',
    )
    .map((e) => ({
      location: { lat: e.location.latitude, lng: e.location.longitude },
      ...(e.buildingId ? { buildingId: e.buildingId } : {}),
    }));

  const navigationPoints: GooglePlaceNavigationPoint[] = (item.navigationPoints ?? [])
    .filter(
      (n): n is { location: { latitude: number; longitude: number }; restrictedTravelModes?: string[] } =>
        typeof n.location?.latitude === 'number' && typeof n.location?.longitude === 'number',
    )
    .map((n) => ({
      location: { lat: n.location.latitude, lng: n.location.longitude },
      ...(n.restrictedTravelModes?.length ? { restrictedTravelModes: n.restrictedTravelModes } : {}),
    }));

  return {
    ...(item.businessStatus ? { businessStatus: item.businessStatus } : {}),
    ...(typeof item.currentOpeningHours?.openNow === 'boolean'
      ? { openNow: item.currentOpeningHours.openNow }
      : {}),
    ...(item.regularOpeningHours?.weekdayDescriptions?.length
      ? { weekdayDescriptions: item.regularOpeningHours.weekdayDescriptions.slice(0, 7) }
      : {}),
    ...(entrances.length > 0 ? { entrances } : {}),
    ...(navigationPoints.length > 0 ? { navigationPoints } : {}),
    ...(item.googleMapsUri ? { googleMapsUri: item.googleMapsUri } : {}),
    retrievedAt,
  };
}

/**
 * Fetches ephemeral supplementary Google Places API (New) metadata
 * (businessStatus, opening hours, entrances, navigationPoints, googleMapsUri).
 * Cached strictly in memory (5-min TTL) — never persisted to Firestore/local DB.
 * Retries once with core field mask if preview fields return HTTP 400.
 */
export async function fetchGooglePlaceSupplement(
  placeId: string,
  options?: { fetchImpl?: typeof fetch; logger?: { warn: (msg: string) => void }; now?: Date },
): Promise<{ place?: Place; supplement: GooglePlaceSupplement } | null> {
  const trimmed = placeId.trim();
  if (!trimmed || trimmed.startsWith('place_') || trimmed.startsWith('custom_')) return null;
  if (!options?.fetchImpl && (!hasMapsApiKey() || process.env.DISABLE_LIVE_PLACES === 'true')) {
    return null;
  }

  const nowMs = (options?.now ?? new Date()).getTime();
  if (!options?.fetchImpl) {
    const cached = supplementCache.get(trimmed);
    if (cached && cached.expiresAt > nowMs) {
      return cached.value;
    }
  }

  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  const doFetch = async (fieldMask: string) =>
    fetchFn(`${PLACES_DETAILS_BASE_URL}/${encodeURIComponent(trimmed)}`, {
      method: 'GET',
      headers: {
        'X-Goog-Api-Key': env.GOOGLE_MAPS_API_KEY,
        'X-Goog-FieldMask': fieldMask,
      },
    });

  try {
    let res = await doFetch(PLACES_DETAIL_FULL_FIELD_MASK);
    if (res.status === 400) {
      // Retry without preview fields (entrances / navigationPoints) if unsupported on key/project
      res = await doFetch(PLACES_DETAIL_CORE_FIELD_MASK);
    }
    if (!res.ok) {
      options?.logger?.warn(
        `Google Places supplement returned HTTP ${res.status} for ${trimmed}.`,
      );
      return null;
    }
    const item = (await res.json()) as GooglePlaceItem;
    const retrievedAt = (options?.now ?? new Date()).toISOString();
    const mappedPlace = mapGooglePlace(item) ?? undefined;
    const supplement = mapSupplement(item, retrievedAt);
    const result = { ...(mappedPlace ? { place: mappedPlace } : {}), supplement };
    if (!options?.fetchImpl) {
      supplementCache.set(trimmed, { value: result, expiresAt: nowMs + SUPPLEMENT_CACHE_TTL_MS });
    }
    return result;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    options?.logger?.warn(`Google Places supplement lookup failed (${msg}).`);
    return null;
  }
}

export function normalizePlaceNameKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isNameDuplicateOfLocal(remoteName: string, localNames: string[]): boolean {
  const normRemote = normalizePlaceNameKey(remoteName);
  if (!normRemote) return false;
  for (const normLocal of localNames) {
    if (!normLocal) continue;
    if (normRemote === normLocal) return true;
    // Treat names like "Ruby Hall Clinic - Sassoon Road" and "Ruby Hall Clinic, Sassoon Road"
    // or a shorter base name contained inside a longer qualified local name as duplicates.
    if (normLocal.length >= 10 && normRemote.includes(normLocal)) return true;
    if (normRemote.length >= 10 && normLocal.includes(normRemote)) return true;
  }
  return false;
}

function mapGooglePlace(item: GooglePlaceItem): Place | null {
  const id = item.id?.trim();
  const name = item.displayName?.text?.trim();
  if (!id || !name) return null;

  return {
    placeId: id,
    name,
    formattedAddress: item.formattedAddress?.trim() || '',
    location: {
      lat: item.location?.latitude ?? 0,
      lng: item.location?.longitude ?? 0,
    },
    category: item.primaryTypeDisplayName?.text?.trim() || undefined,
    googleAccessibilityOptions: {
      ...(item.accessibilityOptions?.wheelchairAccessibleEntrance !== undefined
        ? { wheelchairAccessibleEntrance: item.accessibilityOptions.wheelchairAccessibleEntrance }
        : {}),
      ...(item.accessibilityOptions?.wheelchairAccessibleParking !== undefined
        ? { wheelchairAccessibleParking: item.accessibilityOptions.wheelchairAccessibleParking }
        : {}),
      ...(item.accessibilityOptions?.wheelchairAccessibleRestroom !== undefined
        ? { wheelchairAccessibleRestroom: item.accessibilityOptions.wheelchairAccessibleRestroom }
        : {}),
      ...(item.accessibilityOptions?.wheelchairAccessibleSeating !== undefined
        ? { wheelchairAccessibleSeating: item.accessibilityOptions.wheelchairAccessibleSeating }
        : {}),
    },
    updatedAt: new Date().toISOString(),
  };
}

const AUDIT_CACHE_TTL_MS = 30_000;
const verifiedAuditCountCache = new Map<string, { count: number; expiresAt: number }>();
let defaultPlacesCache = new WeakMap<DataRepository, { places: Place[]; expiresAt: number }>();

export function invalidatePlaceAuditCache(placeId?: string): void {
  defaultPlacesCache = new WeakMap();
  if (placeId) {
    verifiedAuditCountCache.delete(placeId);
  } else {
    verifiedAuditCountCache.clear();
  }
}

async function getVerifiedEntranceCount(repo: DataRepository, placeId: string): Promise<number> {
  const now = Date.now();
  const cached = verifiedAuditCountCache.get(placeId);
  if (cached && cached.expiresAt > now) {
    return cached.count;
  }

  const entrances = await repo.listEntrancesByPlace(placeId);
  let count = 0;
  for (const entrance of entrances) {
    if (!entrance.latestAuditId) continue;
    const audit = await repo.getAudit(entrance.latestAuditId);
    if (audit && audit.status === 'confirmed') {
      count += 1;
    }
  }
  verifiedAuditCountCache.set(placeId, { count, expiresAt: now + AUDIT_CACHE_TTL_MS });
  return count;
}

/**
 * Fetches a single place by Google Place ID from Places API (New) and caches it in repo
 * so navigating directly to /places/:placeId never returns 404 for valid Google Places.
 */
export async function fetchGooglePlaceById(
  repo: DataRepository,
  placeId: string,
  options?: { fetchImpl?: typeof fetch; logger?: { warn: (msg: string) => void } },
): Promise<Place | null> {
  const trimmed = placeId.trim();
  if (!trimmed || !hasMapsApiKey()) return null;
  if (process.env.DISABLE_LIVE_PLACES === 'true' && !options?.fetchImpl) return null;

  // Avoid sending synthetic local IDs to Google Places API
  if (trimmed.startsWith('place_') || trimmed.startsWith('custom_')) return null;

  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  try {
    const res = await fetchFn(`${PLACES_DETAILS_BASE_URL}/${encodeURIComponent(trimmed)}`, {
      method: 'GET',
      headers: {
        'X-Goog-Api-Key': env.GOOGLE_MAPS_API_KEY,
        'X-Goog-FieldMask': PLACES_DETAIL_CORE_FIELD_MASK,
      },
    });
    if (!res.ok) {
      options?.logger?.warn(
        `Google Places API (New) details returned HTTP ${res.status} for ${trimmed}.`,
      );
      return null;
    }
    const item = (await res.json()) as GooglePlaceItem;
    const mapped = mapGooglePlace(item);
    if (!mapped) return null;
    await repo.upsertPlace(mapped);
    return mapped;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    options?.logger?.warn(`Google Places API (New) detail lookup failed (${msg}).`);
    return null;
  }
}

/**
 * Searches seeded/local places and optionally merges Google Places API (New) results.
 * Prioritizes local places that already have confirmed AccessPulse audits, deduplicates
 * against ALL local places (ignoring punctuation/dash variants), and caches newly
 * discovered Google places so selecting them never hits 404.
 */
export async function searchPlacesWithBaseline(
  repo: DataRepository,
  options: SearchPlacesOptions = {},
): Promise<Place[]> {
  const query = options.q?.trim() ?? '';
  if (!query) {
    const cached = defaultPlacesCache.get(repo);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.places;
    }
  }
  const allLocalPlaces = await repo.searchPlaces();
  const localPlaces = query ? await repo.searchPlaces(query) : allLocalPlaces;

  const verifiedCounts = await Promise.all(
    localPlaces.map((p) => getVerifiedEntranceCount(repo, p.placeId)),
  );

  const auditedLocal: Place[] = [];
  const otherLocal: Place[] = [];
  localPlaces.forEach((place, idx) => {
    const count = verifiedCounts[idx] ?? 0;
    const enriched: Place = {
      ...place,
      hasVerifiedAudit: count > 0,
      verifiedEntranceCount: count,
    };
    if (count > 0) {
      auditedLocal.push(enriched);
    } else {
      otherLocal.push(enriched);
    }
  });

  const orderedLocal = [...auditedLocal, ...otherLocal];

  if (!query) {
    defaultPlacesCache.set(repo, {
      places: orderedLocal,
      expiresAt: Date.now() + AUDIT_CACHE_TTL_MS,
    });
    return orderedLocal;
  }

  if (!hasMapsApiKey()) {
    return orderedLocal;
  }

  // Keep unit/integration tests hermetic unless a custom fetchImpl is injected.
  if (process.env.DISABLE_LIVE_PLACES === 'true' && !options.fetchImpl) {
    return orderedLocal;
  }

  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  try {
    const body: Record<string, unknown> = {
      textQuery: query,
      pageSize: 8,
    };

    if (
      options.lat !== undefined &&
      options.lng !== undefined &&
      Number.isFinite(options.lat) &&
      Number.isFinite(options.lng)
    ) {
      body.locationBias = {
        circle: {
          center: { latitude: options.lat, longitude: options.lng },
          radius: 15000.0,
        },
      };
    }

    const res = await fetchFn(PLACES_SEARCH_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': env.GOOGLE_MAPS_API_KEY,
        'X-Goog-FieldMask': PLACES_FIELD_MASK,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      options.logger?.warn(`Google Places API (New) returned HTTP ${res.status}; falling back to local places.`);
      return orderedLocal;
    }

    const json = (await res.json()) as GooglePlacesSearchResponse;
    const remotePlaces = (json.places ?? [])
      .map(mapGooglePlace)
      .filter((p): p is Place => p !== null);

    // Deduplicate against ALL local places, not just query-matched subset
    const seenIds = new Set(allLocalPlaces.map((p) => p.placeId));
    const allLocalNormNames = allLocalPlaces.map((p) => normalizePlaceNameKey(p.name));
    const seenNames = new Set(allLocalNormNames);
    const merged: Place[] = [...orderedLocal];

    for (const remote of remotePlaces) {
      const normName = normalizePlaceNameKey(remote.name);
      if (
        seenIds.has(remote.placeId) ||
        seenNames.has(normName) ||
        isNameDuplicateOfLocal(remote.name, allLocalNormNames)
      ) {
        continue;
      }
      seenIds.add(remote.placeId);
      seenNames.add(normName);

      // Do NOT pollute the primary local places store with transient search hits;
      // remote places are persisted only when explicitly opened via fetchGooglePlaceById().
      const existing = await repo.getPlace(remote.placeId);
      const base = existing ?? remote;
      merged.push({
        ...base,
        hasVerifiedAudit: false,
        verifiedEntranceCount: 0,
      });
    }

    return merged;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    options.logger?.warn(`Google Places API (New) lookup failed (${msg}); falling back to local places.`);
    return orderedLocal;
  }
}
