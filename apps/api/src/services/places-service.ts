import type { GoogleAccessibilityOptions, Place } from '@accesspulse/shared';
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

const PLACES_DETAIL_FIELD_MASK = [
  'id',
  'displayName',
  'formattedAddress',
  'location',
  'primaryTypeDisplayName',
  'accessibilityOptions',
].join(',');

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

async function hasConfirmedAuditForPlace(repo: DataRepository, placeId: string): Promise<boolean> {
  const entrances = await repo.listEntrancesByPlace(placeId);
  for (const entrance of entrances) {
    if (!entrance.latestAuditId) continue;
    const audit = await repo.getAudit(entrance.latestAuditId);
    if (audit && audit.status === 'confirmed') {
      return true;
    }
  }
  return false;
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
        'X-Goog-FieldMask': PLACES_DETAIL_FIELD_MASK,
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
  const allLocalPlaces = await repo.searchPlaces();
  const localPlaces = query ? await repo.searchPlaces(query) : allLocalPlaces;

  const auditedFlags = await Promise.all(
    localPlaces.map((p) => hasConfirmedAuditForPlace(repo, p.placeId)),
  );

  const auditedLocal: Place[] = [];
  const otherLocal: Place[] = [];
  localPlaces.forEach((place, idx) => {
    if (auditedFlags[idx]) {
      auditedLocal.push(place);
    } else {
      otherLocal.push(place);
    }
  });

  const orderedLocal = [...auditedLocal, ...otherLocal];

  if (!query || !hasMapsApiKey()) {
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
      merged.push(existing ?? remote);
    }

    return merged;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    options.logger?.warn(`Google Places API (New) lookup failed (${msg}); falling back to local places.`);
    return orderedLocal;
  }
}
