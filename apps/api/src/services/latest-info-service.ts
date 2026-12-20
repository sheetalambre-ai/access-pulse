import type { GoogleGenAI } from '@google/genai';
import type {
  AccessPulseCheckIn,
  Audit,
  EntranceSummaryCard,
  FreshnessLabel,
  GeoPoint,
  GooglePlaceSupplement,
  InformationSourceType,
  LatestAvailableInformation,
  LivePulseSummary,
  Place,
  ProvenanceInformationItem,
} from '@accesspulse/shared';
import { MODEL_CONFIG, getGenAIClient, hasGeminiApiKey } from '../config/models.js';

const STALE_AUDIT_DAYS = 30;
const WEB_CACHE_TTL_MS = 15 * 60 * 1000;
const webInfoCache = new Map<string, { value: ProvenanceInformationItem | null; expiresAt: number }>();

export function clearWebGroundingCache(): void {
  webInfoCache.clear();
}

function isSafeHttpUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function parseValidIsoDate(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const parsed = Date.parse(raw);
  if (!Number.isFinite(parsed)) return undefined;
  return new Date(parsed).toISOString();
}

function daysBetween(olderIso: string, now: Date): number | null {
  const ts = Date.parse(olderIso);
  if (!Number.isFinite(ts)) return null;
  return Math.max(0, Math.floor((now.getTime() - ts) / (24 * 60 * 60 * 1000)));
}

function hasAnyGoogleAccessibilityFlag(place: Place): boolean {
  const o = place.googleAccessibilityOptions ?? {};
  return (
    o.wheelchairAccessibleEntrance !== undefined ||
    o.wheelchairAccessibleParking !== undefined ||
    o.wheelchairAccessibleRestroom !== undefined ||
    o.wheelchairAccessibleSeating !== undefined
  );
}

function formatBusinessStatus(status?: string): string | undefined {
  if (!status) return undefined;
  if (status === 'OPERATIONAL') return 'Open / operational';
  if (status === 'CLOSED_TEMPORARILY') return 'Temporarily closed';
  if (status === 'CLOSED_PERMANENTLY') return 'Permanently closed';
  return status.replace(/_/g, ' ').toLowerCase();
}

function pulseLabel(status: AccessPulseCheckIn['status']): string {
  switch (status) {
    case 'clear':
      return 'Clear right now';
    case 'blocked_temporarily':
      return 'Temporarily blocked';
    case 'hazard_new':
      return 'New hazard reported';
    case 'lift_out':
      return 'Lift out of order';
  }
}

/**
 * Optional Gemini Google Search grounding for recent public accessibility context
 * about an unfilmed destination. NEVER converts web snippets into confirmed physical
 * measurements or safety verdicts; requires real grounding URLs and only records
 * `publishedAt` if explicitly present.
 */
export async function fetchGroundedPublicWebInfo(
  place: Place,
  options?: {
    client?: Pick<GoogleGenAI, 'models'>;
    now?: Date;
    timeoutMs?: number;
  },
): Promise<ProvenanceInformationItem | null> {
  if (!options?.client && (!hasGeminiApiKey() || process.env.DISABLE_LIVE_WEB_GROUNDING === 'true')) {
    return null;
  }

  const now = options?.now ?? new Date();
  const cacheKey = `${place.placeId}:${place.name}`;
  if (!options?.client) {
    const cached = webInfoCache.get(cacheKey);
    if (cached && cached.expiresAt > now.getTime()) {
      return cached.value;
    }
  }

  const retrievedAt = now.toISOString();
  const timeoutMs = options?.timeoutMs ?? 4000;

  try {
    const client = options?.client ?? getGenAIClient();
    const prompt = [
      `Find any recent public accessibility notice, ramp/lift outage, or official accessibility statement for "${place.name}" (${place.formattedAddress}).`,
      'Return a short 1-sentence factual summary grounded ONLY in search results. Never guess steps, ramp slopes, or door widths.',
      'If no reliable public source mentions accessibility, reply EXACTLY: NO_SOURCE',
    ].join('\n');

    const callPromise = client.models.generateContent({
      model: MODEL_CONFIG.report,
      contents: prompt,
      config: {
        tools: [{ googleSearch: {} }],
        temperature: 0.1,
        maxOutputTokens: 160,
      },
    });

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Web grounding timeout')), timeoutMs),
    );

    const response = await Promise.race([callPromise, timeoutPromise]);
    const text = (response.text ?? '').trim();
    if (!text || text.toUpperCase().includes('NO_SOURCE')) {
      if (!options?.client) {
        webInfoCache.set(cacheKey, { value: null, expiresAt: now.getTime() + WEB_CACHE_TTL_MS });
      }
      return null;
    }

    const candidate = response.candidates?.[0] as
      | {
          groundingMetadata?: {
            groundingChunks?: Array<{
              web?: { uri?: string; title?: string; publishedDate?: string };
            }>;
          };
        }
      | undefined;
    const chunks = candidate?.groundingMetadata?.groundingChunks ?? [];
    const firstValidChunk = chunks.find((c) => isSafeHttpUrl(c.web?.uri));
    const sourceUrl = firstValidChunk?.web?.uri;
    const sourceTitle = firstValidChunk?.web?.title?.trim() || 'Public web source (Google Search)';
    const publishedAt = parseValidIsoDate(firstValidChunk?.web?.publishedDate);

    // Require at least one verifiable URL — never emit unsourced web claims
    if (!sourceUrl) {
      return null;
    }

    const item: ProvenanceInformationItem = {
      id: `web_${place.placeId}`,
      sourceType: 'public_web',
      sourceName: sourceTitle,
      summary: text.slice(0, 280),
      retrievedAt,
      ...(publishedAt ? { publishedAt } : {}),
      confidence: 'low',
      verificationStatus: 'external_unverified',
      freshnessLabel: publishedAt
        ? (daysBetween(publishedAt, now) ?? 999) <= 30
          ? 'recently_reported'
          : 'older_information'
        : 'retrieved_now',
      sourceUrl,
    };

    if (!options?.client) {
      webInfoCache.set(cacheKey, { value: item, expiresAt: now.getTime() + WEB_CACHE_TTL_MS });
    }
    return item;
  } catch {
    return null;
  }
}

export interface BuildLatestInfoInput {
  place: Place;
  entrances: EntranceSummaryCard[];
  audits?: Array<{
    audit: Audit;
    entranceLabel: string;
    confirmedAt?: string;
  }>;
  pulses?: AccessPulseCheckIn[];
  livePulse?: LivePulseSummary;
  googleSupplement?: GooglePlaceSupplement | null;
  publicWebItem?: ProvenanceInformationItem | null;
  now?: Date;
}

/**
 * Assembles the layered, provenance-aware Latest Available Information payload
 * strictly in priority order:
 *   1. Human-reviewed published Access audits
 *   2. Unexpired recent community Pulse check-ins
 *   3. Google Places API (New) supplementary metadata
 *   4. Optional Gemini Google Search grounded public web context
 *   5. Explicit Unknown / Not available state
 *
 * Never fabricates timestamps or lets external sources overwrite verified audits.
 */
export function buildLatestAvailableInformation(
  input: BuildLatestInfoInput,
): LatestAvailableInformation {
  const now = input.now ?? new Date();
  const retrievedAt = now.toISOString();
  const items: ProvenanceInformationItem[] = [];

  const confirmedAudits = (input.audits ?? []).filter((a) => a.audit.status === 'confirmed');
  const verifiedEntranceCards = input.entrances.filter(
    (e) => e.verdict.status !== 'unknown' && Boolean(e.auditId),
  );
  const hasVerifiedAudit = confirmedAudits.length > 0 || verifiedEntranceCards.length > 0;

  let auditFreshness: FreshnessLabel = 'unavailable';

  // Layer 1: Human-reviewed, published Access audits
  if (confirmedAudits.length > 0) {
    const newest = [...confirmedAudits].sort(
      (a, b) => Date.parse(b.audit.recordedAt) - Date.parse(a.audit.recordedAt),
    )[0]!;
    const ageDays = daysBetween(newest.audit.recordedAt, now);
    auditFreshness = ageDays !== null && ageDays <= STALE_AUDIT_DAYS
      ? 'recently_reported'
      : 'older_information';

    const matchedCard = input.entrances.find((c) => c.auditId === newest.audit.auditId);
    const verdictNote = matchedCard ? ` Profile verdict: ${matchedCard.verdict.status.replace(/_/g, ' ')}.` : '';

    items.push({
      id: `audit_${newest.audit.auditId}`,
      sourceType: 'verified_audit',
      sourceName: 'AccessPulse Verified Audit',
      summary: `${newest.entranceLabel}: ${newest.audit.routeSummary || 'Human-reviewed route audit.'}${verdictNote}`,
      observedAt: newest.audit.recordedAt,
      ...(newest.confirmedAt ? { reviewedAt: newest.confirmedAt } : {}),
      retrievedAt,
      confidence: 'high',
      verificationStatus: 'verified',
      freshnessLabel: auditFreshness,
    });
  } else if (verifiedEntranceCards.length > 0) {
    const topCard = verifiedEntranceCards[0]!;
    const observedAt = topCard.recordedAt ?? topCard.verdict.checkedAt ?? undefined;
    const ageDays = observedAt ? daysBetween(observedAt, now) : null;
    auditFreshness =
      ageDays !== null && ageDays <= STALE_AUDIT_DAYS
        ? 'recently_reported'
        : 'older_information';

    items.push({
      id: `audit_${topCard.auditId ?? topCard.entrance.entranceId}`,
      sourceType: 'verified_audit',
      sourceName: 'AccessPulse Verified Audit',
      summary: `${topCard.entrance.label}: ${topCard.verdict.oneLineReason}`,
      ...(observedAt ? { observedAt } : {}),
      ...(topCard.entrance.latestConfirmedAt ? { reviewedAt: topCard.entrance.latestConfirmedAt } : {}),
      retrievedAt,
      confidence: 'high',
      verificationStatus: 'verified',
      freshnessLabel: auditFreshness,
    });
  }

  // Layer 2: Recent, unexpired community Pulse check-ins
  const activePulses = (input.pulses ?? []).filter((p) => {
    const exp = Date.parse(p.expiresAt);
    return Number.isFinite(exp) && exp > now.getTime();
  });

  const sortedPulses = [...activePulses].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  );
  const newestPulse = sortedPulses[0];
  const hasRecentPulse = Boolean(newestPulse || (input.livePulse && input.livePulse.activeCount > 0));

  let hasBlockedPulseConflict = false;
  if (newestPulse) {
    const isNegativePulse = newestPulse.status !== 'clear';
    const hasPositiveVerified = input.entrances.some(
      (c) => c.verdict.status === 'usable' || c.verdict.status === 'usable_with_help',
    );
    if (isNegativePulse && hasPositiveVerified) {
      hasBlockedPulseConflict = true;
    }

    items.push({
      id: `pulse_${newestPulse.pulseId}`,
      sourceType: 'community_pulse',
      sourceName: 'AccessPulse Community Pulse',
      summary: `${pulseLabel(newestPulse.status)}${newestPulse.note ? ` — "${newestPulse.note}"` : ''}`,
      ...(activePulses.length > 1 ? { details: [`${activePulses.length} active check-ins in the last 6 hours.`] } : {}),
      reportedAt: newestPulse.createdAt,
      expiresAt: newestPulse.expiresAt,
      retrievedAt,
      confidence: 'medium',
      verificationStatus: 'community_reported',
      freshnessLabel: 'recently_reported',
      ...(hasBlockedPulseConflict ? { conflictsWithVerified: true } : {}),
    });
  } else if (input.livePulse && input.livePulse.activeCount > 0 && input.livePulse.consensusStatus) {
    const isNegativePulse = input.livePulse.consensusStatus !== 'clear';
    const hasPositiveVerified = input.entrances.some(
      (c) => c.verdict.status === 'usable' || c.verdict.status === 'usable_with_help',
    );
    if (isNegativePulse && hasPositiveVerified) {
      hasBlockedPulseConflict = true;
    }

    items.push({
      id: `pulse_summary_${input.place.placeId}`,
      sourceType: 'community_pulse',
      sourceName: 'AccessPulse Community Pulse',
      summary: `${pulseLabel(input.livePulse.consensusStatus)}${input.livePulse.latestNote ? ` — "${input.livePulse.latestNote}"` : ''}`,
      ...(input.livePulse.latestReportedAt ? { reportedAt: input.livePulse.latestReportedAt } : {}),
      retrievedAt,
      confidence: 'medium',
      verificationStatus: 'community_reported',
      freshnessLabel: 'recently_reported',
      ...(hasBlockedPulseConflict ? { conflictsWithVerified: true } : {}),
    });
  }

  // Layer 3: Google Places API (New) supplementary info
  const opts = input.place.googleAccessibilityOptions ?? {};
  const supp = input.googleSupplement ?? undefined;
  const hasGoogleAccessFlags = hasAnyGoogleAccessibilityFlag(input.place);
  const googleDetails: string[] = [];

  if (opts.wheelchairAccessibleEntrance === true) {
    googleDetails.push('Google Places lists a wheelchair-accessible entrance.');
  } else if (opts.wheelchairAccessibleEntrance === false) {
    googleDetails.push('Google Places indicates no wheelchair-accessible entrance is listed.');
  }
  if (opts.wheelchairAccessibleParking === true) {
    googleDetails.push('Wheelchair-accessible parking is listed.');
  }
  if (opts.wheelchairAccessibleRestroom === true) {
    googleDetails.push('Wheelchair-accessible restroom is listed.');
  }
  if (opts.wheelchairAccessibleSeating === true) {
    googleDetails.push('Wheelchair-accessible seating is listed.');
  }
  const formattedStatus = formatBusinessStatus(supp?.businessStatus);
  if (formattedStatus) {
    googleDetails.push(`Business status: ${formattedStatus}.`);
  }
  if (supp?.openNow === true) {
    googleDetails.push('Listed as open right now.');
  } else if (supp?.openNow === false) {
    googleDetails.push('Listed as currently closed.');
  }
  if (supp?.navigationPoints?.length) {
    googleDetails.push(`${supp.navigationPoints.length} Google navigation drop-off point(s) available (unverified route).`);
  }
  if (supp?.entrances?.length) {
    googleDetails.push(`${supp.entrances.length} Google entrance pin(s) available (unverified route).`);
  }

  const allVerifiedBlocked =
    hasVerifiedAudit &&
    input.entrances.length > 0 &&
    input.entrances.every((e) => e.verdict.status === 'not_usable' || e.verdict.status === 'unknown') &&
    input.entrances.some((e) => e.verdict.status === 'not_usable');

  const googleConflictsWithVerified =
    allVerifiedBlocked && opts.wheelchairAccessibleEntrance === true;

  if (hasGoogleAccessFlags || googleDetails.length > 0) {
    const primarySummary =
      opts.wheelchairAccessibleEntrance === true
        ? googleConflictsWithVerified || hasVerifiedAudit
          ? 'Google Places lists a wheelchair-accessible entrance.'
          : 'Google Places suggests a wheelchair-accessible entrance (treated as verified unless an uploaded route video says otherwise), but there is no latest entrance video yet.'
        : opts.wheelchairAccessibleEntrance === false
          ? hasVerifiedAudit
            ? 'Google Places does not list a wheelchair-accessible entrance.'
            : 'Google Places suggests no wheelchair-accessible entrance, and there is no latest entrance video yet.'
          : hasGoogleAccessFlags
            ? hasVerifiedAudit
              ? 'Google Places lists partial accessibility attributes.'
              : 'Google Places suggests partial accessibility attributes (treated as verified baseline), but there is no latest entrance video yet.'
            : 'Google Places returned general venue metadata with no accessibility attributes.';

    items.push({
      id: `google_${input.place.placeId}`,
      sourceType: 'google_places',
      sourceName: 'Google Places API (New)',
      summary: primarySummary,
      ...(googleDetails.length > 0 ? { details: googleDetails } : {}),
      // Never fabricate observedAt / publishedAt for Google Places
      retrievedAt: supp?.retrievedAt ?? retrievedAt,
      confidence: hasGoogleAccessFlags && !googleConflictsWithVerified ? 'medium' : 'low',
      verificationStatus:
        googleConflictsWithVerified
          ? 'external_unverified'
          : hasGoogleAccessFlags
            ? 'verified'
            : 'unknown',
      freshnessLabel: hasGoogleAccessFlags ? 'retrieved_now' : 'unavailable',
      ...(supp?.googleMapsUri && isSafeHttpUrl(supp.googleMapsUri)
        ? { sourceUrl: supp.googleMapsUri }
        : {}),
      ...(googleConflictsWithVerified ? { conflictsWithVerified: true } : {}),
    });
  }

  // Layer 4: Optional Gemini Google Search grounded public web context
  if (input.publicWebItem) {
    items.push(input.publicWebItem);
  }

  // Drop-off fallback: verified entrance dropOffPoint > Google navigationPoints > Google entrances
  let recommendedDropOffPoint: GeoPoint | undefined;
  let dropOffSourceType: InformationSourceType | undefined;

  const verifiedDropOffCard = input.entrances.find((e) => Boolean(e.entrance.dropOffPoint));
  if (verifiedDropOffCard?.entrance.dropOffPoint) {
    recommendedDropOffPoint = verifiedDropOffCard.entrance.dropOffPoint;
    dropOffSourceType = 'verified_audit';
  } else if (supp?.navigationPoints?.[0]?.location) {
    recommendedDropOffPoint = supp.navigationPoints[0].location;
    dropOffSourceType = 'google_places';
  } else if (supp?.entrances?.[0]?.location) {
    recommendedDropOffPoint = supp.entrances[0].location;
    dropOffSourceType = 'google_places';
  }

  // Determine primary source (strictly distinguishing verified vs external vs unknown)
  let primarySourceType: InformationSourceType | 'unknown' = 'unknown';
  if (hasVerifiedAudit) {
    primarySourceType = 'verified_audit';
  } else if (hasRecentPulse) {
    primarySourceType = 'community_pulse';
  } else if (hasGoogleAccessFlags) {
    primarySourceType = 'google_places';
  } else if (input.publicWebItem) {
    primarySourceType = 'public_web';
  }

  // Build conflict notice (if any) without overwriting verified data
  let conflictNotice: string | undefined;
  if (hasBlockedPulseConflict && newestPulse) {
    conflictNotice = `Recent community Pulse reports "${pulseLabel(newestPulse.status)}" over an existing verified entrance audit. Check current conditions carefully before arriving.`;
  } else if (hasBlockedPulseConflict && input.livePulse?.consensusStatus) {
    conflictNotice = `Recent community Pulse reports "${pulseLabel(input.livePulse.consensusStatus)}" over an existing verified entrance audit. Check current conditions carefully before arriving.`;
  } else if (googleConflictsWithVerified) {
    conflictNotice =
      'Google Places lists a wheelchair-accessible entrance, but AccessPulse verified audits found barriers blocking entry. Trust the verified route video.';
  }

  // Headline & safety notice
  const headline = hasVerifiedAudit
    ? 'Verified entrance-level audit available.'
    : hasRecentPulse
      ? 'Recent community update available — no verified route video yet.'
      : hasGoogleAccessFlags
        ? 'Verified via Google Places — no latest entrance video yet.'
        : 'No verified entrance audit is available yet.';

  const safetyNotice = hasVerifiedAudit
    ? hasRecentPulse
      ? 'Showing verified route audit alongside live 6-hour community updates.'
      : 'No recent community updates are available. Showing verified route audit.'
    : !hasRecentPulse && hasGoogleAccessFlags
      ? 'Google Places suggests accessibility support (treated as verified baseline), but there is no latest entrance video yet. An uploaded route video will override this if barriers exist.'
      : 'The entrance-to-drop-off route has not been independently verified.';

  const freshnessSummary = hasRecentPulse
    ? 'Recently reported'
    : hasVerifiedAudit
      ? auditFreshness === 'recently_reported'
        ? 'Recently reported'
        : 'Older information'
      : 'No recent updates';

  return {
    hasVerifiedAudit,
    hasRecentPulse,
    primarySourceType,
    headline,
    safetyNotice,
    freshnessSummary,
    ...(conflictNotice ? { conflictNotice } : {}),
    ...(recommendedDropOffPoint ? { recommendedDropOffPoint } : {}),
    ...(dropOffSourceType ? { dropOffSourceType } : {}),
    ...(supp?.businessStatus ? { businessStatus: supp.businessStatus } : {}),
    ...(typeof supp?.openNow === 'boolean' ? { openNow: supp.openNow } : {}),
    items,
    retrievedAt,
  };
}
