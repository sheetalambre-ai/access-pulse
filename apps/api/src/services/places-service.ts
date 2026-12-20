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

const SUPPLEMENT_CACHE_TTL_MS = 5 * 60 * 1000;
const supplementCache = new Map<
  string,
  { value: { place?: Place; supplement: GooglePlaceSupplement }; expiresAt: number }
>();

export function clearPlaceSupplementCache(): void {
  supplementCache.clear();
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
