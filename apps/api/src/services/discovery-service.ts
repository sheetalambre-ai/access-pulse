import { Type, type Schema } from '@google/genai';
import {
  ACCESSIBILITY_ATTRIBUTE_KEYS,
  DISCOVERY_CATEGORIES,
  PROFILE_PRESETS,
  computeVerdict,
  type AccessibilityAttributeKey,
  type AttributeEvaluation,
  type AttributeMatchState,
  type Audit,
  type DiscoveryCategory,
  type DiscoveryPlaceResult,
  type DiscoveryResultClassification,
  type Entrance,
  type Finding,
  type GeoPoint,
  type MobilityProfile,
  type Place,
  type PossibleAccessPoint,
  type ProfilePresetId,
  type ScenarioDiscoveryResponse,
  type VerdictResult,
} from '@accesspulse/shared';
import { MODEL_CONFIG, getGenAIClient, hasGeminiApiKey } from '../config/models.js';
import type { StorageBundle } from '../storage/index.js';
import { detectInlineProfilePreset } from './ask-companion.js';
import {
  fetchGooglePlaceSupplement,
  normalizePlaceNameKey,
  searchNearbyGooglePlaces,
  type NearbyGooglePlaceRecord,
} from './places-service.js';
import { summarizeActivePulses } from './pulse-service.js';

export const DEFAULT_DISCOVERY_CENTER: GeoPoint = { lat: 18.5289, lng: 73.8744 }; // Pune center fallback
export const DEFAULT_DISCOVERY_CENTER_LABEL = 'Pune (default center — enable location for nearby results)';
export const DISCOVERY_SAFETY_DISCLAIMER =
  'Discovery ranks places strictly by evidence completeness and verified matching — never by star ratings. Google Places attributes do not prove a full step-free route, and missing information is always shown as Unknown.';

export const CATEGORY_META: Record<
  DiscoveryCategory,
  { label: string; googleIncludedTypes: string[]; textQueryFallback?: string }
> = {
  hospital: { label: 'Hospitals & Clinics', googleIncludedTypes: ['hospital'], textQueryFallback: 'hospital' },
  bank: { label: 'Banks', googleIncludedTypes: ['bank'], textQueryFallback: 'bank' },
  restaurant: { label: 'Restaurants', googleIncludedTypes: ['restaurant'], textQueryFallback: 'restaurant' },
  food_court: {
    label: 'Food Courts',
    googleIncludedTypes: ['restaurant', 'cafe'],
    textQueryFallback: 'food court',
  },
  mall: { label: 'Shopping Malls', googleIncludedTypes: ['shopping_mall'], textQueryFallback: 'shopping mall' },
  railway_station: {
    label: 'Railway Stations',
    googleIncludedTypes: ['train_station'],
    textQueryFallback: 'railway station',
  },
  metro_station: {
    label: 'Metro Stations',
    googleIncludedTypes: ['subway_station', 'transit_station'],
    textQueryFallback: 'metro station',
  },
  government_office: {
    label: 'Government Offices',
    googleIncludedTypes: ['local_government_office', 'city_hall'],
    textQueryFallback: 'government office',
  },
  pharmacy: { label: 'Pharmacies', googleIncludedTypes: ['pharmacy'], textQueryFallback: 'pharmacy' },
  public_building: {
    label: 'Public Buildings',
    googleIncludedTypes: ['local_government_office', 'library', 'post_office'],
    textQueryFallback: 'public building',
  },
  cafe: { label: 'Cafes', googleIncludedTypes: ['cafe'], textQueryFallback: 'cafe' },
  atm: { label: 'ATMs', googleIncludedTypes: ['atm'], textQueryFallback: 'ATM' },
  other: { label: 'Places', googleIncludedTypes: [] },
};

export const ATTRIBUTE_LABELS: Record<AccessibilityAttributeKey, string> = {
  step_free_entrance: 'Step-free entrance',
  accessible_parking: 'Accessible parking',
  accessible_restroom: 'Accessible restroom',
  accessible_seating: 'Accessible seating',
  lift_elevator: 'Lift / elevator',
  wide_doorway: 'Wide doorway',
  handrails: 'Handrails',
  tactile_paving: 'Tactile paving',
  good_lighting: 'Good lighting',
  ramp_access: 'Ramp access',
};

const PROFILE_DEFAULT_ATTRIBUTES: Record<ProfilePresetId, AccessibilityAttributeKey[]> = {
  manual_wheelchair: ['step_free_entrance', 'ramp_access', 'wide_doorway'],
  power_wheelchair: ['step_free_entrance', 'ramp_access', 'wide_doorway', 'lift_elevator'],
  walker_crutches: ['step_free_entrance', 'handrails'],
  low_vision: ['good_lighting', 'tactile_paving', 'handrails'],
  blind_cane: ['tactile_paving', 'handrails'],
  elderly_fatigue: ['step_free_entrance', 'handrails', 'accessible_seating'],
};

const SCENARIO_GEMINI_SCHEMA: Schema = {
  type: Type.OBJECT,
  required: ['category', 'requiredAttributes'],
  properties: {
    category: { type: Type.STRING, enum: [...DISCOVERY_CATEGORIES] },
    profilePreset: {
      type: Type.STRING,
      enum: ['manual_wheelchair', 'power_wheelchair', 'walker_crutches', 'low_vision', 'blind_cane', 'elderly_fatigue'],
      nullable: true,
    },
    requiredAttributes: {
      type: Type.ARRAY,
      items: { type: Type.STRING, enum: [...ACCESSIBILITY_ATTRIBUTE_KEYS] },
    },
    radiusMeters: { type: Type.INTEGER, nullable: true },
    openNowOnly: { type: Type.BOOLEAN, nullable: true },
    locationQuery: { type: Type.STRING, nullable: true },
  },
};

export function haversineDistanceMeters(a: GeoPoint, b: GeoPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return Math.round(2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)));
}

function detectCategoryDeterministic(query: string): DiscoveryCategory {
  const q = query.toLowerCase();
  if (/\b(food\s*courts?)\b|फूड\s*कोर्ट/.test(q)) return 'food_court';
  if (/\b(metro\s*stations?|metro|subway)\b|मेट्रो/.test(q)) return 'metro_station';
  if (/\b(railway\s*stations?|train\s*stations?|railway|train)\b|रेल्वे|रेलवे/.test(q)) return 'railway_station';
  if (/\b(hospitals?|clinics?|dawakhana|davakhana|medical|health\s*cent(?:er|re))\b|अस्पताल|हॉस्पिटल|रुग्णालय|दवाखाना/.test(q)) return 'hospital';
  if (/\b(banks?)\b|बैंक|बँक/.test(q)) return 'bank';
  if (/\b(atms?)\b|एटीएम/.test(q)) return 'atm';
  if (/\b(malls?|shopping\s*malls?|shopping\s*cent(?:er|re))\b|मॉल/.test(q)) return 'mall';
  if (/\b(government|govt|municipal|pmc|collector|passport|civic|rto|city\s*hall)\b|सरकारी|महानगरपालिका|कार्यालय/.test(q)) return 'government_office';
  if (/\b(public\s*buildings?|librar(?:y|ies)|post\s*office|courthouse|museum)\b|सार्वजनिक/.test(q)) return 'public_building';
  if (/\b(pharmac(?:y|ies)|chemist|medical\s*store)\b|औषध|मेडिकल/.test(q)) return 'pharmacy';
  if (/\b(cafes?|coffee\s*shops?)\b|कॅफे|कैफे/.test(q)) return 'cafe';
  if (/\b(restaurants?|dining|eater(?:y|ies)|diner)\b|रेस्टॉरंट|रेस्तरां|हॉटेल/.test(q)) return 'restaurant';
  return 'other';
}

function detectRequiredAttributesDeterministic(
  query: string,
  profilePreset: ProfilePresetId,
  profileExplicitlySpecified: boolean,
): AccessibilityAttributeKey[] {
  const q = query.toLowerCase();
  const attrs = new Set<AccessibilityAttributeKey>();

  if (/\b(step[\s-]?free|no\s+steps?|level\s+entry|without\s+steps?|wheelchair[\s-]?accessible\s+entrance)\b|पायऱ्यांशिवाय|बिना\s*सीढ़/.test(q)) {
    attrs.add('step_free_entrance');
  }
  if (/\b(ramp|ramps|slope)\b|रॅम्प|रैंप/.test(q)) {
    attrs.add('ramp_access');
  }
  if (/\b(parking|park)\b|पार्किंग/.test(q)) {
    attrs.add('accessible_parking');
  }
  if (/\b(restrooms?|toilets?|washrooms?|bathrooms?|loos?)\b|शौचालय|टॉयलेट|वॉशरूम/.test(q)) {
    attrs.add('accessible_restroom');
  }
  if (/\b(seating|seat|chairs?|tables?|rest\s+area|bench)\b|आसन|बैठने/.test(q)) {
    attrs.add('accessible_seating');
  }
  if (/\b(lifts?|elevators?)\b|लिफ्ट/.test(q)) {
    attrs.add('lift_elevator');
  }
  if (/\b(wide\s+doors?|doorways?|narrow|width)\b|रुंद\s*दार|चौड़ा\s*दरवाज़ा/.test(q)) {
    attrs.add('wide_doorway');
  }
  if (/\b(handrails?|railings?|grab\s*bars?|support\s*rails?)\b|हँडरेल|रेलिंग/.test(q)) {
    attrs.add('handrails');
  }
  if (/\b(tactile|braille|blind\s+path|guiding\s+strip)\b|स्पर्श|टैक्टाइल/.test(q)) {
    attrs.add('tactile_paving');
  }
  if (/\b(lighting|well[\s-]?lit|bright|light)\b|प्रकाश|रोशनी/.test(q)) {
    attrs.add('good_lighting');
  }

  // Only fill profile defaults when no specific attributes were requested, or user explicitly named a profile
  if (attrs.size === 0 || (profileExplicitlySpecified && attrs.size === 0)) {
    for (const def of PROFILE_DEFAULT_ATTRIBUTES[profilePreset]) {
      attrs.add(def);
    }
  }
  return Array.from(attrs);
}

function detectRadiusMeters(query: string): number {
  const kmMatch = /\bwithin\s+(\d+(?:\.\d+)?)\s*km\b/i.exec(query);
  if (kmMatch) {
    return Math.max(500, Math.min(25000, Math.round(Number(kmMatch[1]) * 1000)));
  }
  const mMatch = /\bwithin\s+(\d{3,5})\s*m(?:et(?:er|re)s?)?\b/i.exec(query);
  if (mMatch) {
    return Math.max(500, Math.min(25000, Math.round(Number(mMatch[1]))));
  }
  return 5000;
}

export async function parseDiscoveryScenario(
  input: {
    query: string;
    profile?: MobilityProfile;
    radiusMeters?: number;
    categoryOverride?: DiscoveryCategory;
    requiredAttributesOverride?: AccessibilityAttributeKey[];
    openNowOnly?: boolean;
  },
  options?: { enableGemini?: boolean },
): Promise<ScenarioDiscoveryResponse['scenario']> {
  const rawQuery = input.query.trim();
  const inlineProfile = detectInlineProfilePreset(rawQuery);
  const profilePreset: ProfilePresetId =
    inlineProfile ?? input.profile?.preset ?? 'manual_wheelchair';
  const profileExplicitlySpecified = Boolean(inlineProfile);

  let category = input.categoryOverride ?? detectCategoryDeterministic(rawQuery);
  let requiredAttributes =
    input.requiredAttributesOverride && input.requiredAttributesOverride.length > 0
      ? Array.from(new Set(input.requiredAttributesOverride))
      : detectRequiredAttributesDeterministic(rawQuery, profilePreset, profileExplicitlySpecified);
  let radiusMeters = input.radiusMeters ?? detectRadiusMeters(rawQuery);
  let openNowOnly =
    input.openNowOnly ?? /\b(open\s+now|currently\s+open|open\s+today)\b/i.test(rawQuery);
  let locationQuery: string | undefined;
  let parserSource: 'gemini' | 'deterministic' = 'deterministic';
  const notes: string[] = [];

  if (
    options?.enableGemini !== false &&
    hasGeminiApiKey() &&
    process.env.DISABLE_LIVE_SCENARIO_PARSER !== 'true'
  ) {
    try {
      const ai = getGenAIClient();
      const prompt = [
        'Parse this accessibility place discovery request into structured JSON.',
        `Query: "${rawQuery}"`,
        'Rules:',
        '- Choose the best matching category from the enum.',
        '- Only set profilePreset if the query EXPLICITLY mentions a mobility device or accessibility need. Never guess a disability.',
        '- Only include requiredAttributes explicitly requested by the query or directly required by an explicitly stated profile.',
        '- Leave radiusMeters and locationQuery null if not mentioned.',
      ].join('\n');

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      try {
        const res = await ai.models.generateContent({
          model: MODEL_CONFIG.report,
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          config: {
            responseMimeType: 'application/json',
            responseSchema: SCENARIO_GEMINI_SCHEMA,
            temperature: 0,
            abortSignal: controller.signal,
          },
        });
        const text = (res.text ?? '').trim();
        if (text) {
          const parsed = JSON.parse(text) as {
            category?: DiscoveryCategory;
            profilePreset?: ProfilePresetId | null;
            requiredAttributes?: AccessibilityAttributeKey[];
            radiusMeters?: number | null;
            openNowOnly?: boolean | null;
            locationQuery?: string | null;
          };
          if (
            !input.categoryOverride &&
            parsed.category &&
            DISCOVERY_CATEGORIES.includes(parsed.category) &&
            parsed.category !== 'other'
          ) {
            category = parsed.category;
          }
          if (
            !input.requiredAttributesOverride?.length &&
            Array.isArray(parsed.requiredAttributes) &&
            parsed.requiredAttributes.length > 0
          ) {
            const validAttrs = parsed.requiredAttributes.filter((a) =>
              ACCESSIBILITY_ATTRIBUTE_KEYS.includes(a),
            );
            if (validAttrs.length > 0) {
              requiredAttributes = Array.from(new Set(validAttrs));
            }
          }
          if (!input.radiusMeters && typeof parsed.radiusMeters === 'number' && parsed.radiusMeters >= 500) {
            radiusMeters = Math.min(25000, Math.round(parsed.radiusMeters));
          }
          if (input.openNowOnly === undefined && typeof parsed.openNowOnly === 'boolean') {
            openNowOnly = parsed.openNowOnly;
          }
          if (typeof parsed.locationQuery === 'string' && parsed.locationQuery.trim()) {
            locationQuery = parsed.locationQuery.trim();
          }
          parserSource = 'gemini';
        }
      } finally {
        clearTimeout(timer);
      }
    } catch {
      notes.push('Used fast local scenario parser.');
    }
  }

  const meta = CATEGORY_META[category];
  return {
    rawQuery,
    category,
    categoryLabel: meta.label,
    googleIncludedTypes: meta.googleIncludedTypes,
    profilePreset,
    profileExplicitlySpecified,
    requiredAttributes,
    radiusMeters,
    ...(locationQuery ? { locationQuery } : {}),
    openNowOnly,
    parserSource,
    ...(notes.length > 0 ? { notes } : {}),
  };
}

interface VerifiedPlaceBundle {
  place: Place;
  entrances: Entrance[];
  audits: Audit[];
  findingsByAudit: Map<string, Finding[]>;
}

const CLASSIFICATION_PRIORITY: Record<DiscoveryResultClassification, number> = {
  confirmed_match: 4,
  partial_match: 3,
  unknown: 2,
  known_barrier: 1,
};

function evaluateAttributeFromSources(
  key: AccessibilityAttributeKey,
  required: boolean,
  params: {
    place: Place;
    verified?: VerifiedPlaceBundle;
    bestVerdict?: VerdictResult;
    hasActiveBlockedPulse: boolean;
    latestPulseAt?: string;
    retrievedAt: string;
  },
): AttributeEvaluation {
  const label = ATTRIBUTE_LABELS[key];
  const { place, verified, bestVerdict, hasActiveBlockedPulse, latestPulseAt, retrievedAt } = params;
  const gOpts = place.googleAccessibilityOptions ?? {};

  // Gather verified audit facts strictly from confirmed AccessPulse audits
  const hasVerifiedAudit = Boolean(verified && verified.audits.length > 0);
  const verifiedAuditAt = verified?.audits[0]?.recordedAt;
  const verifiedFindings: Finding[] = [];
  const verifiedPositiveTypes = new Set<string>();
  if (verified) {
    for (const a of verified.audits) {
      for (const p of a.positives ?? []) verifiedPositiveTypes.add(p.type);
      const list = verified.findingsByAudit.get(a.auditId) ?? [];
      for (const f of list) {
        if (f.contributorVerdict !== 'rejected') verifiedFindings.push(f);
      }
    }
  }

  const hasBarrierType = (types: string[]) => verifiedFindings.some((f) => types.includes(f.type));
  const auditStale = Boolean(bestVerdict?.isStale);

  // Check verified audit first (highest trust)
  if (hasVerifiedAudit) {
    if (key === 'step_free_entrance') {
      if (bestVerdict?.status === 'usable') {
        if (hasActiveBlockedPulse) {
          return {
            key,
            label,
            required,
            state: 'conflicting_or_outdated',
            sourceType: 'community_pulse',
            sourceName: 'Live Pulse vs. Verified Audit',
            observedAt: latestPulseAt ?? verifiedAuditAt,
            retrievedAt,
            explanation: 'Verified audit showed a usable entrance, but a recent community Pulse reports a blockage or hazard.',
          };
        }
        return {
          key,
          label,
          required,
          state: auditStale ? 'conflicting_or_outdated' : 'confirmed_present',
          sourceType: 'verified_audit',
          sourceName: 'AccessPulse Verified Audit',
          observedAt: verifiedAuditAt,
          retrievedAt,
          explanation: auditStale
            ? 'Verified audit is older than 90 days; re-check before travelling.'
            : 'Human-reviewed AccessPulse route audit confirms a usable entrance.',
        };
      }
      if (bestVerdict?.status === 'not_usable') {
        return {
          key,
          label,
          required,
          state: 'confirmed_absent',
          sourceType: 'verified_audit',
          sourceName: 'AccessPulse Verified Audit',
          observedAt: verifiedAuditAt,
          retrievedAt,
          explanation: bestVerdict.oneLineReason,
        };
      }
      if (bestVerdict?.status === 'usable_with_help') {
        return {
          key,
          label,
          required,
          state: 'conflicting_or_outdated',
          sourceType: 'verified_audit',
          sourceName: 'AccessPulse Verified Audit',
          observedAt: verifiedAuditAt,
          retrievedAt,
          explanation: `Usable with help: ${bestVerdict.oneLineReason}`,
        };
      }
    }

    if (key === 'ramp_access') {
      if (verifiedPositiveTypes.has('ramp')) {
        return {
          key,
          label,
          required,
          state: hasActiveBlockedPulse || auditStale ? 'conflicting_or_outdated' : 'confirmed_present',
          sourceType: 'verified_audit',
          sourceName: 'AccessPulse Verified Audit',
          observedAt: verifiedAuditAt,
          retrievedAt,
          explanation: hasActiveBlockedPulse
            ? 'Ramp documented in verified audit, but a recent Pulse reports a temporary blockage.'
            : 'Ramp documented in human-reviewed video audit.',
        };
      }
      if (hasBarrierType(['steep_ramp'])) {
        return {
          key,
          label,
          required,
          state: 'conflicting_or_outdated',
          sourceType: 'verified_audit',
          sourceName: 'AccessPulse Verified Audit',
          observedAt: verifiedAuditAt,
          retrievedAt,
          explanation: 'A steep ramp was recorded in the verified audit — assistance may be needed.',
        };
      }
      if (hasBarrierType(['steps', 'no_ramp'])) {
        return {
          key,
          label,
          required,
          state: 'confirmed_absent',
          sourceType: 'verified_audit',
          sourceName: 'AccessPulse Verified Audit',
          observedAt: verifiedAuditAt,
          retrievedAt,
          explanation: 'Steps without a usable bypass ramp were recorded in the verified audit.',
        };
      }
    }

    if (key === 'lift_elevator') {
      if (verifiedPositiveTypes.has('lift')) {
        return {
          key,
          label,
          required,
          state: hasActiveBlockedPulse || auditStale ? 'conflicting_or_outdated' : 'confirmed_present',
          sourceType: 'verified_audit',
          sourceName: 'AccessPulse Verified Audit',
          observedAt: verifiedAuditAt,
          retrievedAt,
          explanation: hasActiveBlockedPulse
            ? 'Lift verified in audit, but a recent Pulse reports a temporary issue.'
            : 'Lift documented in human-reviewed video audit.',
        };
      }
    }

    if (key === 'handrails') {
      if (verifiedPositiveTypes.has('handrail')) {
        return {
          key,
          label,
          required,
          state: auditStale ? 'conflicting_or_outdated' : 'confirmed_present',
          sourceType: 'verified_audit',
          sourceName: 'AccessPulse Verified Audit',
          observedAt: verifiedAuditAt,
          retrievedAt,
          explanation: 'Handrails documented in human-reviewed video audit.',
        };
      }
    }

    if (key === 'tactile_paving') {
      if (verifiedPositiveTypes.has('tactile_paving')) {
        return {
          key,
          label,
          required,
          state: auditStale ? 'conflicting_or_outdated' : 'confirmed_present',
          sourceType: 'verified_audit',
          sourceName: 'AccessPulse Verified Audit',
          observedAt: verifiedAuditAt,
          retrievedAt,
          explanation: 'Tactile guiding strip documented in human-reviewed video audit.',
        };
      }
    }

    if (key === 'good_lighting') {
      if (hasBarrierType(['poor_lighting'])) {
        return {
          key,
          label,
          required,
          state: 'confirmed_absent',
          sourceType: 'verified_audit',
          sourceName: 'AccessPulse Verified Audit',
          observedAt: verifiedAuditAt,
          retrievedAt,
          explanation: 'Poor lighting flagged in human-reviewed video audit.',
        };
      }
    }

    if (key === 'wide_doorway') {
      if (hasBarrierType(['narrow_gap', 'door_threshold'])) {
        return {
          key,
          label,
          required,
          state: 'confirmed_absent',
          sourceType: 'verified_audit',
          sourceName: 'AccessPulse Verified Audit',
          observedAt: verifiedAuditAt,
          retrievedAt,
          explanation: 'Narrow passage or door threshold recorded in verified audit.',
        };
      }
    }
  }

  // Google Places accessibility attributes (external metadata only — never treated as
  // independently verified route accessibility without an AccessPulse route video).
  // Unlisted attributes (e.g. lift, tactile paving, lighting, doorway width) strictly remain 'unknown'.
  const mapGoogleBool = (val: boolean | undefined, labelText: string): AttributeEvaluation | null => {
    if (val === true) {
      return {
        key,
        label,
        required,
        state: hasActiveBlockedPulse ? 'conflicting_or_outdated' : 'confirmed_present',
        sourceType: 'google_places',
        sourceName: 'Google Places (external metadata)',
        retrievedAt,
        explanation: hasActiveBlockedPulse
          ? `Google Places lists ${labelText}, but a recent community Pulse reports a temporary barrier.`
          : `Google Places lists ${labelText} (external metadata only — no verified entrance audit available yet).`,
      };
    }
    if (val === false) {
      return {
        key,
        label,
        required,
        state: 'confirmed_absent',
        sourceType: 'google_places',
        sourceName: 'Google Places (external metadata)',
        retrievedAt,
        explanation: `Google Places indicates no ${labelText} (external metadata only — no verified entrance audit available yet).`,
      };
    }
    return null;
  };

  if (key === 'step_free_entrance') {
    const g = mapGoogleBool(gOpts.wheelchairAccessibleEntrance, 'wheelchair-accessible entrance');
    if (g) return g;
  }
  if (key === 'accessible_parking') {
    const g = mapGoogleBool(gOpts.wheelchairAccessibleParking, 'wheelchair-accessible parking');
    if (g) return g;
  }
  if (key === 'accessible_restroom') {
    const g = mapGoogleBool(gOpts.wheelchairAccessibleRestroom, 'wheelchair-accessible restroom');
    if (g) return g;
  }
  if (key === 'accessible_seating') {
    const g = mapGoogleBool(gOpts.wheelchairAccessibleSeating, 'wheelchair-accessible seating');
    if (g) return g;
  }

  // Default: strictly UNKNOWN (never fabricate low-vision, tactile, lighting, lift, or doorway facts!)
  return {
    key,
    label,
    required,
    state: 'unknown',
    sourceType: 'unknown',
    sourceName: 'Not recorded',
    retrievedAt,
    explanation: `No verified audit or Google Places attribute establishes ${label.toLowerCase()}.`,
  };
}

export function evaluatePlaceForDiscovery(input: {
  place: Place;
  scenario: ScenarioDiscoveryResponse['scenario'];
  profile: MobilityProfile;
  searchCenter: GeoPoint;
  verified?: VerifiedPlaceBundle;
  googleRecord?: NearbyGooglePlaceRecord;
  googleSupplementEntrances?: Array<{ location: GeoPoint; buildingId?: string }>;
  googleSupplementNavPoints?: Array<{ location: GeoPoint; restrictedTravelModes?: string[] }>;
  livePulseSummary?: DiscoveryPlaceResult['livePulseSummary'];
  retrievedAt: string;
}): DiscoveryPlaceResult {
  const { place, scenario, profile, searchCenter, verified, googleRecord, livePulseSummary, retrievedAt } = input;
  const distanceMeters =
    place.location.lat !== 0 || place.location.lng !== 0
      ? haversineDistanceMeters(searchCenter, place.location)
      : null;

  const hasActiveBlockedPulse =
    livePulseSummary?.consensusStatus === 'blocked_temporarily' ||
    livePulseSummary?.consensusStatus === 'lift_out' ||
    livePulseSummary?.consensusStatus === 'hazard_new';

  // Compute deterministic verdict if verified audits exist
  let bestVerdict: VerdictResult | undefined;
  let bestEntranceId: string | null = null;
  let verifiedAuditAt: string | undefined;

  const possibleEntrances: PossibleAccessPoint[] = [];

  if (verified && verified.audits.length > 0) {
    let bestRank = -1;
    const rankStatus = (s: VerdictResult['status']) =>
      s === 'usable' ? 4 : s === 'usable_with_help' ? 3 : s === 'unknown' ? 2 : 1;

    for (const entrance of verified.entrances) {
      if (!entrance.latestAuditId) continue;
      const audit = verified.audits.find((a) => a.auditId === entrance.latestAuditId);
      if (!audit || audit.status !== 'confirmed') continue;
      const findings = verified.findingsByAudit.get(audit.auditId) ?? [];
      const v = computeVerdict(findings, profile, {
        recordedAt: audit.recordedAt,
        positives: audit.positives,
        segments: audit.segments,
        unclear: audit.unclear,
        routeSummary: audit.routeSummary,
      });
      if (!verifiedAuditAt || audit.recordedAt > verifiedAuditAt) {
        verifiedAuditAt = audit.recordedAt;
      }
      if (rankStatus(v.status) > bestRank) {
        bestRank = rankStatus(v.status);
        bestVerdict = v;
        bestEntranceId = entrance.entranceId;
      }
      if (entrance.location) {
        possibleEntrances.push({
          id: entrance.entranceId,
          label: entrance.label,
          kind: 'verified_entrance',
          location: entrance.location,
          verified: true,
          verdictStatus: v.status,
          note: v.oneLineReason,
          sourceType: 'verified_audit',
        });
      }
    }
  }

  for (const [idx, e] of (input.googleSupplementEntrances ?? []).entries()) {
    possibleEntrances.push({
      id: `google_ent_${idx + 1}`,
      label: `Google entrance pin ${idx + 1} (unverified)`,
      kind: 'google_entrance',
      location: e.location,
      verified: false,
      note: 'Reported by Google Places — entrance accessibility not independently audited.',
      sourceType: 'google_places',
    });
  }
  for (const [idx, n] of (input.googleSupplementNavPoints ?? []).entries()) {
    possibleEntrances.push({
      id: `google_nav_${idx + 1}`,
      label: `Possible drop-off point ${idx + 1} (unverified)`,
      kind: 'google_dropoff',
      location: n.location,
      verified: false,
      note: 'Navigation point from Google Places — verify kerb and path on arrival.',
      sourceType: 'google_places',
    });
  }
  if (possibleEntrances.length === 0 && (place.location.lat !== 0 || place.location.lng !== 0)) {
    possibleEntrances.push({
      id: `pin_${place.placeId}`,
      label: 'Building map pin (unverified entrance)',
      kind: 'building_pin',
      location: place.location,
      verified: false,
      note: 'Only building pin coordinates exist — exact accessible entrance not verified.',
      sourceType: 'google_places',
    });
  }

  // Evaluate required + standard contextual attributes
  const evalKeys = new Set<AccessibilityAttributeKey>(scenario.requiredAttributes);
  for (const k of ['step_free_entrance', 'accessible_parking', 'accessible_restroom', 'accessible_seating'] as const) {
    evalKeys.add(k);
  }

  const allAttributes = Array.from(evalKeys).map((key) =>
    evaluateAttributeFromSources(key, scenario.requiredAttributes.includes(key), {
      place,
      verified,
      bestVerdict,
      hasActiveBlockedPulse,
      latestPulseAt: livePulseSummary?.latestCreatedAt,
      retrievedAt,
    }),
  );

  const requiredEvals = allAttributes.filter((a) => a.required);
  const matchingAttributes = allAttributes.filter((a) => a.state === 'confirmed_present');
  const missingOrUnverifiedAttributes = allAttributes.filter((a) => a.state === 'unknown');
  const conflictingOrBarrierAttributes = allAttributes.filter(
    (a) => a.state === 'confirmed_absent' || a.state === 'conflicting_or_outdated',
  );

  const reqPresent = requiredEvals.filter((a) => a.state === 'confirmed_present');
  const reqAbsent = requiredEvals.filter((a) => a.state === 'confirmed_absent');
  const reqVerifiedPresent = reqPresent.filter((a) => a.sourceType === 'verified_audit');
  const reqUnknown = requiredEvals.filter((a) => a.state === 'unknown');
  const reqConflicting = requiredEvals.filter((a) => a.state === 'conflicting_or_outdated');

  // Uploaded & human-reviewed route video ALWAYS wins; when no route video exists yet,
  // Google Places attributes act as verified baseline ONLY for attributes Google Places explicitly lists.
  let classification: DiscoveryResultClassification;
  let explanation: string;
  const hasUploadedAudit = Boolean(verified && verified.audits.length > 0);

  if (
    hasActiveBlockedPulse ||
    bestVerdict?.status === 'not_usable' ||
    reqAbsent.length > 0
  ) {
    classification = 'known_barrier';
    if (hasActiveBlockedPulse) {
      explanation = 'Recent live community Pulse reports a blockage, broken lift, or new hazard.';
    } else if (bestVerdict?.status === 'not_usable') {
      explanation =
        place.googleAccessibilityOptions.wheelchairAccessibleEntrance === true
          ? `Google Places lists a wheelchair-accessible entrance, but AccessPulse verified route video found barriers blocking entry (${bestVerdict.oneLineReason}). Trust the verified route video.`
          : `Verified audit barrier: ${bestVerdict.oneLineReason}`;
    } else {
      explanation = `Missing required feature(s): ${reqAbsent.map((a) => a.label).join(', ')}.`;
    }
  } else if (
    hasUploadedAudit &&
    bestVerdict?.status === 'usable' &&
    !bestVerdict.isStale &&
    reqVerifiedPresent.length === requiredEvals.length &&
    reqConflicting.length === 0
  ) {
    classification = 'confirmed_match';
    explanation = `Verified by AccessPulse video audit for ${PROFILE_PRESETS[profile.preset].label}. All requested requirements confirmed.`;
  } else if (
    !hasUploadedAudit &&
    requiredEvals.length > 0 &&
    reqPresent.length === requiredEvals.length &&
    reqConflicting.length === 0
  ) {
    // External Google Places metadata alone must NEVER classify a place as 'confirmed_match'.
    classification = 'partial_match';
    explanation = `No verified entrance audit available. Google Places lists ${reqPresent.map((a) => a.label.toLowerCase()).join(', ')} (external metadata only — route not independently verified).`;
  } else if (reqPresent.length > 0 || reqConflicting.length > 0 || bestVerdict?.status === 'usable_with_help') {
    classification = 'partial_match';
    const hasOnlyGoogle = reqVerifiedPresent.length === 0;
    if (hasOnlyGoogle) {
      explanation = `No verified entrance audit available. Google Places lists ${reqPresent.map((a) => a.label.toLowerCase()).join(', ') || 'limited access info'} (external metadata only; ${reqUnknown.length} requirement(s) unknown).`;
    } else {
      explanation = `${reqPresent.length}/${requiredEvals.length} required feature(s) supported; ${reqUnknown.length} unknown and ${reqConflicting.length} need caution.`;
    }
  } else {
    classification = 'unknown';
    explanation = `No verified audit or Google Places attribute confirms your requested requirements (${reqUnknown.map((a) => a.label).slice(0, 3).join(', ')}).`;
  }

  // Evidence completeness (0–100): rewards verified audits > live Pulse > Google attributes
  const knownCount = allAttributes.filter((a) => a.state !== 'unknown').length;
  const verifiedBonus = verified && verified.audits.length > 0 ? 40 : 0;
  const pulseBonus = livePulseSummary && livePulseSummary.activeCount > 0 ? 10 : 0;
  const evidenceCompletenessScore = Math.min(
    100,
    Math.round((knownCount / Math.max(1, allAttributes.length)) * 50) + verifiedBonus + pulseBonus,
  );

  // Requirement match score (0–100): uploaded route video (1.0) ranks above Google-only baseline (0.85)
  const reqScore = requiredEvals.reduce((sum, a) => {
    if (a.state === 'confirmed_present') return sum + (a.sourceType === 'verified_audit' ? 1 : 0.85);
    if (a.state === 'conflicting_or_outdated') return sum + 0.35;
    return sum;
  }, 0);
  const matchScore = Math.round((reqScore / Math.max(1, requiredEvals.length)) * 100);

  const firstPhoto = googleRecord?.firstPhoto;
  const photoPreview = firstPhoto?.name
    ? {
        proxyUrl: `/api/places/photo?name=${encodeURIComponent(firstPhoto.name)}&maxWidthPx=400`,
        attributionDisplayName:
          firstPhoto.authorAttributions?.[0]?.displayName?.trim() || 'Google Maps contributor',
        ...(firstPhoto.authorAttributions?.[0]?.uri
          ? { attributionUri: firstPhoto.authorAttributions[0].uri }
          : {}),
      }
    : undefined;

  return {
    place,
    distanceMeters,
    classification,
    matchScore,
    evidenceCompletenessScore,
    explanation,
    matchingAttributes,
    missingOrUnverifiedAttributes,
    conflictingOrBarrierAttributes,
    allAttributes,
    ...(bestVerdict ? { overallVerdict: bestVerdict } : {}),
    ...(bestEntranceId !== null ? { bestEntranceId } : {}),
    possibleEntrances,
    ...(livePulseSummary ? { livePulseSummary } : {}),
    ...(googleRecord
      ? {
          contact: {
            ...(googleRecord.phoneNumber ? { phoneNumber: googleRecord.phoneNumber } : {}),
            ...(googleRecord.websiteUri ? { websiteUri: googleRecord.websiteUri } : {}),
            ...(googleRecord.googleMapsUri ? { googleMapsUri: googleRecord.googleMapsUri } : {}),
            ...(googleRecord.openNow !== undefined ? { openNow: googleRecord.openNow } : {}),
            ...(googleRecord.weekdayDescriptions ? { weekdayDescriptions: googleRecord.weekdayDescriptions } : {}),
          },
        }
      : {}),
    ...(photoPreview ? { photoPreview } : {}),
    evidenceTimestamps: {
      ...(verifiedAuditAt ? { verifiedAuditAt } : {}),
      ...(livePulseSummary?.latestCreatedAt ? { latestPulseAt: livePulseSummary.latestCreatedAt } : {}),
      googleRetrievedAt: googleRecord?.retrievedAt ?? retrievedAt,
    },
  };
}

export async function runScenarioDiscovery(
  storage: StorageBundle,
  input: {
    query: string;
    location?: GeoPoint;
    locationLabel?: string;
    radiusMeters?: number;
    categoryOverride?: DiscoveryCategory;
    requiredAttributesOverride?: AccessibilityAttributeKey[];
    openNowOnly?: boolean;
    profile?: MobilityProfile;
  },
  options?: { fetchImpl?: typeof fetch; enableGemini?: boolean; logger?: { warn: (msg: string) => void }; now?: Date },
): Promise<ScenarioDiscoveryResponse> {
  const now = options?.now ?? new Date();
  const retrievedAt = now.toISOString();
  const searchCenter = input.location ?? DEFAULT_DISCOVERY_CENTER;
  const searchCenterLabel =
    input.locationLabel?.trim() ||
    (input.location ? 'Your selected location' : DEFAULT_DISCOVERY_CENTER_LABEL);

  const scenario = await parseDiscoveryScenario(
    {
      query: input.query,
      profile: input.profile,
      radiusMeters: input.radiusMeters,
      categoryOverride: input.categoryOverride,
      requiredAttributesOverride: input.requiredAttributesOverride,
      openNowOnly: input.openNowOnly,
    },
    { enableGemini: options?.enableGemini },
  );

  const effectiveProfile: MobilityProfile = input.profile
    ? { ...input.profile, preset: scenario.profilePreset }
    : {
        preset: scenario.profilePreset,
        language: 'en',
        speechRate: 1.0,
        handsFree: false,
        thresholds: {
          maxStepCount: scenario.profilePreset === 'walker_crutches' ? 1 : 0,
          maxStepHeightCm: scenario.profilePreset === 'walker_crutches' ? 12 : 2,
          canUseSteepRampAlone: scenario.profilePreset === 'power_wheelchair',
          needsHandrails:
            scenario.profilePreset === 'walker_crutches' ||
            scenario.profilePreset === 'elderly_fatigue' ||
            scenario.profilePreset === 'low_vision',
          needsTactilePaving:
            scenario.profilePreset === 'blind_cane' || scenario.profilePreset === 'low_vision',
          needsGoodLighting:
            scenario.profilePreset === 'low_vision' || scenario.profilePreset === 'elderly_fatigue',
          minWidthCm: scenario.profilePreset === 'power_wheelchair' ? 95 : 85,
          maxWalkMeters: scenario.profilePreset === 'elderly_fatigue' ? 120 : 400,
        },
      };

  const catMeta = CATEGORY_META[scenario.category];
  const [localPlaces, googleNearby] = await Promise.all([
    storage.repo.searchPlaces(),
    searchNearbyGooglePlaces(
      {
        includedTypes: catMeta.googleIncludedTypes,
        textQueryFallback: catMeta.textQueryFallback ?? scenario.rawQuery,
        location: searchCenter,
        radiusMeters: scenario.radiusMeters,
        maxResultCount: 12,
      },
      { fetchImpl: options?.fetchImpl, logger: options?.logger, now },
    ),
  ]);

  // Filter local places by category match or proximity within radius
  const localMatches = localPlaces.filter((p) => {
    const dist =
      p.location.lat !== 0 || p.location.lng !== 0
        ? haversineDistanceMeters(searchCenter, p.location)
        : Infinity;
    const withinRadius = dist <= scenario.radiusMeters;
    const localCat = detectCategoryDeterministic(`${p.name} ${p.category ?? ''}`);
    if (scenario.category === 'other') return withinRadius;
    return withinRadius && localCat === scenario.category;
  });

  // Load verified bundles for local matches
  const candidateMap = new Map<
    string,
    { place: Place; verified?: VerifiedPlaceBundle; googleRecord?: NearbyGooglePlaceRecord }
  >();
  const normNameToId = new Map<string, string>();

  for (const p of localMatches) {
    const entrances = await storage.repo.listEntrancesByPlace(p.placeId);
    const audits: Audit[] = [];
    const findingsByAudit = new Map<string, Finding[]>();
    for (const ent of entrances) {
      if (!ent.latestAuditId) continue;
      const audit = await storage.repo.getAudit(ent.latestAuditId);
      if (audit && audit.status === 'confirmed') {
        audits.push(audit);
        findingsByAudit.set(audit.auditId, await storage.repo.listFindingsByAudit(audit.auditId));
      }
    }
    candidateMap.set(p.placeId, {
      place: p,
      verified: { place: p, entrances, audits, findingsByAudit },
    });
    normNameToId.set(normalizePlaceNameKey(p.name), p.placeId);
  }

  for (const gRec of googleNearby) {
    if (scenario.openNowOnly && gRec.openNow === false) continue;
    const norm = normalizePlaceNameKey(gRec.place.name);
    const existingId = candidateMap.has(gRec.place.placeId)
      ? gRec.place.placeId
      : normNameToId.get(norm);
    if (existingId) {
      const existing = candidateMap.get(existingId)!;
      existing.googleRecord = gRec;
      // Enrich Google flags in memory only without overwriting verified audit facts
      existing.place = {
        ...existing.place,
        googleAccessibilityOptions: {
          ...existing.place.googleAccessibilityOptions,
          ...gRec.place.googleAccessibilityOptions,
        },
      };
    } else {
      candidateMap.set(gRec.place.placeId, { place: gRec.place, googleRecord: gRec });
      normNameToId.set(norm, gRec.place.placeId);
    }
  }

  // Enrich top 5 unaudited Google candidates with ephemeral entrances/navigationPoints
  const unauditedGoogleIds = Array.from(candidateMap.entries())
    .filter(([, c]) => !c.verified?.audits.length && c.googleRecord)
    .slice(0, 5)
    .map(([id]) => id);

  const supplementEntries = await Promise.all(
    unauditedGoogleIds.map(async (id) => {
      const supp = await fetchGooglePlaceSupplement(id, {
        fetchImpl: options?.fetchImpl,
        logger: options?.logger,
        now,
      });
      return [id, supp?.supplement] as const;
    }),
  );
  const supplementMap = new Map(supplementEntries);

  const results: DiscoveryPlaceResult[] = [];
  for (const [placeId, cand] of candidateMap.entries()) {
    const pulses = await storage.repo.listActivePulsesByPlace(placeId, retrievedAt);
    const pulseSummary = summarizeActivePulses(pulses, now);
    const supp = supplementMap.get(placeId);
    results.push(
      evaluatePlaceForDiscovery({
        place: cand.place,
        scenario,
        profile: effectiveProfile,
        searchCenter,
        verified: cand.verified,
        googleRecord: cand.googleRecord,
        googleSupplementEntrances: supp?.entrances,
        googleSupplementNavPoints: supp?.navigationPoints,
        livePulseSummary:
          pulseSummary.activeCount > 0
            ? {
                activeCount: pulseSummary.activeCount,
                consensusStatus: pulseSummary.consensusStatus,
                ...(pulses[0]?.createdAt ? { latestCreatedAt: pulses[0].createdAt } : {}),
              }
            : undefined,
        retrievedAt,
      }),
    );
  }

  // Rank strictly by classification priority, evidence completeness, requirement match, distance (NEVER star ratings!)
  results.sort((a, b) => {
    const classDiff = CLASSIFICATION_PRIORITY[b.classification] - CLASSIFICATION_PRIORITY[a.classification];
    if (classDiff !== 0) return classDiff;
    if (b.evidenceCompletenessScore !== a.evidenceCompletenessScore) {
      return b.evidenceCompletenessScore - a.evidenceCompletenessScore;
    }
    if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
    return (a.distanceMeters ?? Infinity) - (b.distanceMeters ?? Infinity);
  });

  const confirmedCount = results.filter((r) => r.classification === 'confirmed_match').length;
  const partialCount = results.filter((r) => r.classification === 'partial_match').length;
  const unknownCount = results.filter((r) => r.classification === 'unknown').length;
  const knownBarrierCount = results.filter((r) => r.classification === 'known_barrier').length;

  return {
    scenario,
    searchCenter,
    searchCenterLabel,
    totalCandidates: results.length,
    confirmedCount,
    partialCount,
    unknownCount,
    knownBarrierCount,
    results,
    safetyDisclaimer: DISCOVERY_SAFETY_DISCLAIMER,
    retrievedAt,
    assistanceRecommended: confirmedCount === 0,
  };
}
