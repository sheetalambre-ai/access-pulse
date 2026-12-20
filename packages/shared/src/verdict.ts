import type {
  ConfidenceLevel,
  DecidingFinding,
  Finding,
  FindingImpact,
  MobilityProfile,
  PositiveFeature,
  RouteSegment,
  SegmentLabel,
  VerdictResult,
  VerdictStatus,
} from './types.js';
import { PROFILE_PRESETS } from './profiles.js';

export const STALE_AFTER_DAYS = 90;

/**
 * Canonical `ramp_slope` is denominator `x` in `1:x` (e.g. `12` = 1:12 gentle, `6` = 1:6 steep).
 * Guards against legacy/percentage basis strings (e.g. `"approx 15% gradient"`) so a steep
 * percentage slope is never misclassified as a gentle `1:15` ratio.
 */
export function normalizeRampSlopeDenominator(value: number, basis?: string): number {
  if (!Number.isFinite(value) || value <= 0) return value;
  const text = basis ?? '';
  const hasExplicitRatio = /1\s*:\s*\d+(?:\.\d+)?/.test(text);
  const looksLikePercentage = /%|\bpercent(?:age)?\b/i.test(text);
  if (looksLikePercentage && !hasExplicitRatio && value <= 50) {
    return Math.round((100 / value) * 10) / 10;
  }
  return value;
}

export function parseTimestampToSeconds(mmss: string): number {
  const parts = mmss.trim().split(':');
  if (parts.length !== 2) return 0;
  const minutes = Number(parts[0]);
  const seconds = Number(parts[1]);
  if (!Number.isFinite(minutes) || !Number.isFinite(seconds)) return 0;
  return Math.max(0, Math.floor(minutes * 60 + seconds));
}

export function formatSecondsToTimestamp(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export interface FindingEvaluation {
  impact: FindingImpact;
  reason: string;
}

export interface EvaluateFindingContext {
  positives?: PositiveFeature[];
  activeFindings?: Finding[];
  segments?: RouteSegment[];
  hasHandrailFinding?: boolean;
}

const INTERIOR_DESC_RE =
  /\b(inside|interior|lobby|foyer|upper\s+floor|first\s+floor|second\s+floor|beyond\s+the\s+steps|past\s+the\s+steps|after\s+the\s+steps)\b/i;

const BLOCKED_DESC_RE =
  /\b(blocked|obstructed|locked|closed|out\s+of\s+service|out\s+of\s+order|not\s+working|inoperable)\b/i;

const NO_BYPASS_STEP_DESC_RE =
  /\b(no\s+(visible\s+)?(ramp|lift)|without\s+(a\s+)?(ramp|lift))\b/i;

const EXPLICIT_BYPASS_DESC_RE =
  /\b(bypass(?:es|ing)?|beside\s+(?:the\s+)?steps|next\s+to\s+(?:the\s+)?steps|adjacent\s+to\s+(?:the\s+)?steps|parallel\s+to\s+(?:the\s+)?steps|avoids?\s+(?:the\s+)?steps)\b/i;

const MISSING_ENTRANCE_UNCLEAR_RE =
  /\b(no\s+(?:usable\s+)?(?:route|entrance|door|gate)|(?:entrance|door|gate|route)\s+(?:was\s+|is\s+)?not\s+(?:shown|visible|filmed|recorded|clear)|could\s*not\s+see\s+(?:the\s+)?(?:entrance|door|gate|route)|(?:video|clip)\s+(?:does|did)\s+not\s+show\s+(?:any\s+|a\s+|the\s+)?(?:usable\s+)?(?:route|entrance|door|gate))\b/i;

const INTERIOR_ONLY_UNCLEAR_RE =
  /\b(interior|inside|reception|counter|restroom|washroom|toilet|volume|announcement|afternoon|evening|night)\b/i;

function findSegmentAtTimestamp(
  seconds: number,
  segments?: RouteSegment[],
): SegmentLabel | null {
  if (!segments || segments.length === 0) return null;
  for (const seg of segments) {
    const start = parseTimestampToSeconds(seg.start);
    const end = parseTimestampToSeconds(seg.end);
    if (seconds >= start && seconds <= end) {
      return seg.label;
    }
  }
  return null;
}

function isPositiveBlocked(
  pos: PositiveFeature,
  activeFindings: Finding[],
  minWidthCm: number,
): boolean {
  if (BLOCKED_DESC_RE.test(pos.description)) return true;
  const posSec = parseTimestampToSeconds(pos.start);

  if (pos.type === 'ramp') {
    if (activeFindings.some((f) => f.type === 'ramp_obstructed')) {
      return true;
    }
    // Check if a narrow/vehicle obstruction overlaps the ramp and narrows width below minWidthCm
    const overlappingBlocker = activeFindings.some((f) => {
      const fEnd = Math.max(f.startSeconds, parseTimestampToSeconds(f.end));
      const nearInTime = Math.abs(posSec - f.startSeconds) <= 8 || (posSec >= f.startSeconds - 3 && posSec <= fEnd + 3);
      if (!nearInTime) return false;
      if (f.type === 'vehicle_obstruction' && f.severity >= 4) return true;
      if (f.estimate?.quantity === 'width_cm' && f.estimate.value < minWidthCm) return true;
      return false;
    });
    if (overlappingBlocker) return true;
  }

  return false;
}

/**
 * Determines whether a recorded positive ramp or lift genuinely bypasses a specific
 * set of steps (rather than being blocked or located inside beyond the steps).
 */
export function findStepBypassPositive(
  stepFinding: Finding,
  profile: MobilityProfile,
  context?: EvaluateFindingContext,
): PositiveFeature | null {
  // Never cancel steps when the finding explicitly notes there is no ramp/lift beside them.
  if (NO_BYPASS_STEP_DESC_RE.test(stepFinding.description)) {
    return null;
  }

  const positives = context?.positives ?? [];
  if (positives.length === 0) return null;

  const activeFindings = context?.activeFindings ?? [];
  const segments = context?.segments;
  const stepStart = stepFinding.startSeconds;
  const stepEnd = Math.max(stepStart, parseTimestampToSeconds(stepFinding.end));
  const stepSeg = findSegmentAtTimestamp(stepStart, segments);

  // Check whether alternativesSeen refers to a co-located bypass on THIS entrance (not "Gate 2" elsewhere)
  const altText = stepFinding.alternativesSeen ?? '';
  const refersToDifferentGate = /\b(gate\s*\d+|other\s+gate|east\s+side|west\s+side|rear\s+gate|another\s+entrance)\b/i.test(
    altText,
  );
  const altMentionsLocalBypass =
    !refersToDifferentGate &&
    /\b(ramp|lift|elevator)\b/i.test(altText) &&
    !/\bno\s+(?:ramp|lift)\b/i.test(altText);

  for (const pos of positives) {
    if (pos.type !== 'ramp' && pos.type !== 'lift') continue;
    if (isPositiveBlocked(pos, activeFindings, profile.thresholds.minWidthCm)) continue;

    const posSec = parseTimestampToSeconds(pos.start);
    const posSeg = findSegmentAtTimestamp(posSec, segments);

    // A lift or ramp inside the building (when steps are outside/at the entrance) is BEYOND the steps.
    if (posSeg === 'inside' && stepSeg !== 'inside') {
      continue;
    }
    if (INTERIOR_DESC_RE.test(pos.description) && posSec >= stepStart) {
      continue;
    }

    const explicitBypass = EXPLICIT_BYPASS_DESC_RE.test(pos.description) || altMentionsLocalBypass;
    const coLocatedAtSteps =
      posSec <= stepEnd + 6 &&
      Math.abs(posSec - stepStart) <= 10 &&
      !INTERIOR_DESC_RE.test(pos.description);

    if (explicitBypass || coLocatedAtSteps) {
      return pos;
    }
  }

  return null;
}

function extractWalkMetersFromText(text: string): number | null {
  // Match explicit walk/route/approach distances in metres (avoiding cm/mm/min)
  const regex = /\b(\d{2,4}(?:\.\d+)?)\s*(?:m|meters|metres)\b(?!\s*\/)/gi;
  let match: RegExpExecArray | null;
  let maxFound: number | null = null;
  while ((match = regex.exec(text)) !== null) {
    const val = Number(match[1]);
    if (Number.isFinite(val) && val >= 15 && val <= 5000) {
      if (maxFound === null || val > maxFound) maxFound = val;
    }
  }
  return maxFound;
}

function applyConfidenceAdjustment(
  base: FindingEvaluation,
  finding: Finding,
): FindingEvaluation {
  const isUserVerifiedMeasurement = Boolean(finding.estimate?.isMeasured);
  if (finding.confidence !== 'low' || isUserVerifiedMeasurement || finding.contributorVerdict === 'edited') {
    return base;
  }

  // Low AI confidence should never quietly pass as informational/usable without warning
  if (base.impact === 'informational') {
    return {
      impact: 'caution',
      reason: `${base.reason} (low AI confidence — verify on site)`,
    };
  }

  // Unconfirmed low-confidence blockers become caution until contributor confirms
  if (base.impact === 'blocks' && finding.contributorVerdict === 'pending') {
    return {
      impact: 'caution',
      reason: `${base.reason} (low AI confidence — needs confirmation)`,
    };
  }

  return {
    impact: base.impact,
    reason: `${base.reason} (low AI confidence)`,
  };
}

/**
 * Evaluates one finding deterministically against a user's mobility thresholds.
 */
export function evaluateFindingForProfile(
  finding: Finding,
  profile: MobilityProfile,
  context?: EvaluateFindingContext,
): FindingEvaluation {
  const result = evaluateFindingRaw(finding, profile, context);
  return applyConfidenceAdjustment(result, finding);
}

function evaluateFindingRaw(
  finding: Finding,
  profile: MobilityProfile,
  context?: EvaluateFindingContext,
): FindingEvaluation {
  const t = profile.thresholds;
  const sev = finding.severity;
  const activeFindings = context?.activeFindings ?? [];
  const hasHandrailFinding =
    context?.hasHandrailFinding ?? activeFindings.some((f) => f.type === 'no_handrail');

  const estSteps =
    finding.estimate?.quantity === 'step_count' ? finding.estimate.value : undefined;
  const estHeight =
    finding.estimate?.quantity === 'step_height_cm' ? finding.estimate.value : undefined;
  const estWidth =
    finding.estimate?.quantity === 'width_cm' ? finding.estimate.value : undefined;
  const estSlope =
    finding.estimate?.quantity === 'ramp_slope'
      ? normalizeRampSlopeDenominator(finding.estimate.value, finding.estimate.basis)
      : undefined;

  // 1. Universal width_cm check across ALL barrier types
  if (estWidth !== undefined) {
    if (finding.type === 'gap_or_grating' && estWidth < 30) {
      // Horizontal slot / drainage grate opening width in the ground
      if (estWidth >= 2 && (t.maxStepCount === 0 || t.needsTactilePaving || t.needsHandrails)) {
        return {
          impact: 'blocks',
          reason: `Surface gap (~${estWidth} cm) can trap wheels, canes, or walker tips`,
        };
      }
      if (estWidth > 1.2) {
        return {
          impact: 'caution',
          reason: `Surface gap (~${estWidth} cm) requires careful crossing`,
        };
      }
    } else if (estWidth < t.minWidthCm) {
      return {
        impact: 'blocks',
        reason: `Clear width (~${estWidth} cm) is below your ${t.minWidthCm} cm requirement`,
      };
    } else if (estWidth < t.minWidthCm + 5) {
      return {
        impact: 'caution',
        reason: `Tight passing width (~${estWidth} cm) near your ${t.minWidthCm} cm minimum`,
      };
    }
  }

  // 2. Universal step_height_cm check on non-step vertical transitions (kerbs, ledges, broken surfaces)
  if (finding.type !== 'steps' && estHeight !== undefined) {
    if (estHeight > t.maxStepHeightCm) {
      return {
        impact: 'blocks',
        reason: `Vertical height (~${estHeight} cm) exceeds your ${t.maxStepHeightCm} cm limit`,
      };
    }
    if (estHeight > 0 && (t.maxStepCount === 0 || estHeight >= Math.max(5, t.maxStepHeightCm * 0.7))) {
      return {
        impact: 'caution',
        reason: `Vertical step/kerb (~${estHeight} cm) requires care`,
      };
    }
  }

  // 3. Universal ramp_slope check (1:x where smaller x is steeper; HG 2021 accessible ramp is 1:12)
  if (estSlope !== undefined && estSlope > 0) {
    if (estSlope < 8) {
      if (!t.canUseSteepRampAlone) {
        return {
          impact: 'blocks',
          reason: `Very steep gradient (~1:${estSlope}) cannot be used safely alone`,
        };
      }
      return {
        impact: 'caution',
        reason: `Very steep gradient (~1:${estSlope}); proceed carefully`,
      };
    }
    if (estSlope < 12 && !t.canUseSteepRampAlone) {
      return {
        impact: 'caution',
        reason: `Ramp slope (~1:${estSlope}) is steeper than 1:12; likely needs assistance`,
      };
    }
  }

  switch (finding.type) {
    case 'steps': {
      const bypass = findStepBypassPositive(finding, profile, context);
      if (bypass) {
        // If bypassed by a steep ramp and user cannot use steep ramps alone, warn with caution
        const hasSteepRamp = activeFindings.some((f) => f.type === 'steep_ramp');
        if (bypass.type === 'ramp' && hasSteepRamp && !t.canUseSteepRampAlone) {
          return {
            impact: 'caution',
            reason: 'Steps bypassed by adjacent ramp, which is steep and may need help',
          };
        }
        return {
          impact: 'informational',
          reason: `Unobstructed ${bypass.type} bypasses these steps (${bypass.start})`,
        };
      }

      const stepCount = estSteps ?? (sev >= 4 ? 3 : 1);

      if (t.maxStepCount === 0) {
        return {
          impact: 'blocks',
          reason: `Requires step-free access; ${stepCount} step(s) in path`,
        };
      }
      if (stepCount > t.maxStepCount) {
        return {
          impact: 'blocks',
          reason: `Exceeds your limit of ${t.maxStepCount} step(s) (${stepCount} steps)`,
        };
      }
      if (estHeight !== undefined && estHeight > t.maxStepHeightCm) {
        return {
          impact: 'blocks',
          reason: `Step height (~${estHeight} cm) exceeds your ${t.maxStepHeightCm} cm limit`,
        };
      }
      if (t.needsHandrails && hasHandrailFinding) {
        return {
          impact: 'blocks',
          reason: 'Steps have no handrail for support',
        };
      }
      return {
        impact: 'caution',
        reason: `Manageable with care (${stepCount} step(s))`,
      };
    }

    case 'kerb': {
      if (t.maxStepCount === 0 && sev >= 3) {
        return { impact: 'blocks', reason: 'High or broken kerb blocks step-free entry' };
      }
      if (t.maxStepCount === 0 || t.needsTactilePaving || t.needsHandrails) {
        return { impact: 'caution', reason: 'Kerb transition requires care at drop-off' };
      }
      return { impact: sev >= 3 ? 'caution' : 'informational', reason: 'Uneven kerb edge' };
    }

    case 'ramp_obstructed': {
      if (t.maxStepCount === 0 || t.needsHandrails) {
        return { impact: 'blocks', reason: 'Ramp is currently blocked' };
      }
      return { impact: sev >= 4 ? 'caution' : 'informational', reason: 'Ramp obstruction noted' };
    }

    case 'steep_ramp': {
      if (sev >= 5 && !t.canUseSteepRampAlone) {
        return { impact: 'blocks', reason: 'Severely steep ramp unsafe without assistance' };
      }
      if (t.maxStepCount === 0 && !t.canUseSteepRampAlone) {
        return { impact: 'caution', reason: 'Ramp is steep; likely needs assistance' };
      }
      if (!t.canUseSteepRampAlone && sev >= 3) {
        return { impact: 'caution', reason: 'Steep gradient may be difficult alone' };
      }
      if (t.canUseSteepRampAlone && sev >= 5) {
        return { impact: 'caution', reason: 'Very steep ramp; proceed slowly' };
      }
      return { impact: 'informational', reason: 'Moderate ramp gradient' };
    }

    case 'no_handrail': {
      if (t.needsHandrails) {
        return {
          impact: 'caution',
          reason: 'Missing handrail reduces stability support',
        };
      }
      return { impact: 'informational', reason: 'No handrail along path' };
    }

    case 'narrow_passage':
    case 'door_heavy_or_narrow': {
      if (t.maxStepCount === 0 && sev >= 4) {
        return { impact: 'blocks', reason: 'Passage or door appears too narrow/heavy to pass' };
      }
      return {
        impact: sev >= 3 ? 'caution' : 'informational',
        reason: 'Tight passage or heavy door may need help',
      };
    }

    case 'open_drain': {
      if (sev >= 4 && (t.needsTactilePaving || t.maxStepCount === 0 || t.needsHandrails)) {
        return { impact: 'blocks', reason: 'Serious open drain hazard along the path' };
      }
      return { impact: 'caution', reason: 'Open drain near pathway edge' };
    }

    case 'gap_or_grating': {
      if (t.maxStepCount === 0 && sev >= 4) {
        return { impact: 'blocks', reason: 'Wide gap or grating can trap wheelchair wheels' };
      }
      return {
        impact: sev >= 3 ? 'caution' : 'informational',
        reason: 'Gap or grating requires careful crossing',
      };
    }

    case 'no_tactile': {
      if (t.needsTactilePaving) {
        return {
          impact: 'caution',
          reason: 'No tactile guiding path for low-vision or cane navigation',
        };
      }
      return { impact: 'informational', reason: 'No tactile paving present' };
    }

    case 'poor_lighting': {
      if (t.needsGoodLighting) {
        return {
          impact: 'caution',
          reason: 'Poor lighting reduces visibility of steps and edges',
        };
      }
      return { impact: 'informational', reason: 'Dim lighting noted' };
    }

    case 'vehicle_obstruction': {
      if (sev >= 4 && (t.maxStepCount === 0 || t.needsTactilePaving)) {
        return { impact: 'blocks', reason: 'Parked vehicle blocks the main path' };
      }
      return {
        impact: sev >= 3 ? 'caution' : 'informational',
        reason: 'Vehicles partially obstruct the route',
      };
    }

    case 'surface_broken': {
      if (sev >= 5 && (t.maxStepCount === 0 || t.needsHandrails)) {
        return { impact: 'blocks', reason: 'Severely broken surface impassable safely' };
      }
      return {
        impact: sev >= 3 ? 'caution' : 'informational',
        reason: 'Uneven or broken surface along route',
      };
    }

    case 'crowd': {
      return {
        impact: sev >= 4 ? 'caution' : 'informational',
        reason: 'Crowded section may slow passage',
      };
    }

    case 'other':
    default: {
      const descWalkMeters = extractWalkMetersFromText(finding.description);
      if (descWalkMeters !== null && descWalkMeters > t.maxWalkMeters) {
        return {
          impact: descWalkMeters > t.maxWalkMeters * 1.4 ? 'blocks' : 'caution',
          reason: `Route distance (~${Math.round(descWalkMeters)} m) exceeds your ${t.maxWalkMeters} m limit`,
        };
      }
      return {
        impact: sev >= 4 ? 'caution' : 'informational',
        reason: finding.description,
      };
    }
  }
}

export interface ComputeVerdictOptions {
  recordedAt?: string | null;
  positives?: PositiveFeature[];
  segments?: RouteSegment[];
  unclear?: string[];
  routeSummary?: string;
  walkDistanceMeters?: number;
  now?: Date;
}

const CONFIDENCE_RANK: Record<ConfidenceLevel, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

function estimateRouteWalkMeters(options: ComputeVerdictOptions): number | null {
  if (options.walkDistanceMeters !== undefined && Number.isFinite(options.walkDistanceMeters)) {
    return options.walkDistanceMeters;
  }
  if (options.routeSummary) {
    const fromSummary = extractWalkMetersFromText(options.routeSummary);
    if (fromSummary !== null) return fromSummary;
  }
  if (options.segments && options.segments.length > 0) {
    const exteriorSegments = options.segments.filter((s) => s.label !== 'inside');
    if (exteriorSegments.length > 0) {
      const minStart = Math.min(...exteriorSegments.map((s) => parseTimestampToSeconds(s.start)));
      const maxEnd = Math.max(...exteriorSegments.map((s) => parseTimestampToSeconds(s.end)));
      const spanSeconds = Math.max(0, maxEnd - minStart);
      // Contributor steady filming pace averages ~0.85 m/s
      return Math.round(spanSeconds * 0.85);
    }
  }
  return null;
}

function hasVerifiedUsableEntranceEvidence(
  activeFindings: Finding[],
  positives: PositiveFeature[],
  minWidthCm: number,
  options: ComputeVerdictOptions,
): { ok: boolean; reason?: string } {
  // 1. Check if unclear items explicitly report that the route or entrance was not visible/filmed
  if (options.unclear && options.unclear.length > 0) {
    const missingRouteNote = options.unclear.find(
      (u) => MISSING_ENTRANCE_UNCLEAR_RE.test(u) && !INTERIOR_ONLY_UNCLEAR_RE.test(u),
    );
    if (missingRouteNote) {
      return {
        ok: false,
        reason: `Route or entrance could not be verified: ${missingRouteNote}`,
      };
    }
  }

  // 2. If segments were supplied from an audit, the video must actually reach an approach/entrance
  if (options.segments && options.segments.length > 0) {
    const reachedEntrance = options.segments.some(
      (s) => s.label === 'entrance' || s.label === 'approach',
    );
    if (!reachedEntrance) {
      return {
        ok: false,
        reason: 'Video did not show an approach or entrance door.',
      };
    }
  }

  // 3. To declare an entrance "usable", there must be positive evidence of usable entry
  //    (an unobstructed level_entry, ramp, or exterior/concourse lift).
  const hasUnobstructedEntryPositive = positives.some((p) => {
    if (p.type !== 'level_entry' && p.type !== 'ramp' && p.type !== 'lift') return false;
    if (isPositiveBlocked(p, activeFindings, minWidthCm)) return false;
    // An interior-only lift does not prove how one gets past the front entrance threshold
    const pSec = parseTimestampToSeconds(p.start);
    const pSeg = findSegmentAtTimestamp(pSec, options.segments);
    if (p.type === 'lift' && (pSeg === 'inside' || INTERIOR_DESC_RE.test(p.description))) {
      return false;
    }
    return true;
  });

  if (!hasUnobstructedEntryPositive) {
    return {
      ok: false,
      reason: 'Video shows no verified step-free entrance, ramp, or level entry.',
    };
  }

  return { ok: true };
}

/**
 * Pure deterministic verdict engine. Compares verified (non-rejected) findings,
 * positive route evidence, and route distance against a mobility profile's thresholds.
 * Never calls an LLM.
 */
export function computeVerdict(
  findings: Finding[],
  profile: MobilityProfile,
  options: ComputeVerdictOptions = {},
): VerdictResult {
  const checkedAt = options.recordedAt ?? null;
  let daysSinceChecked: number | null = null;
  let isStale = false;

  if (checkedAt) {
    const parsed = new Date(checkedAt);
    const now = options.now ?? new Date();
    if (!Number.isNaN(parsed.getTime())) {
      daysSinceChecked = Math.max(
        0,
        Math.floor((now.getTime() - parsed.getTime()) / (1000 * 60 * 60 * 24)),
      );
      isStale = daysSinceChecked > STALE_AFTER_DAYS;
    }
  }

  // No recorded audit data yet
  if (!checkedAt && findings.length === 0 && (!options.positives || options.positives.length === 0)) {
    return {
      status: 'unknown',
      oneLineReason: 'Not checked yet. Ask a volunteer or caregiver to film this entrance.',
      decidingFindings: [],
      isStale: false,
      daysSinceChecked: null,
      checkedAt: null,
    };
  }

  const activeFindings = findings.filter((f) => f.contributorVerdict !== 'rejected');
  const positives = options.positives ?? [];
  const hasHandrailFinding = activeFindings.some((f) => f.type === 'no_handrail');

  const evaluated: DecidingFinding[] = activeFindings.map((finding) => {
    const evalResult = evaluateFindingForProfile(finding, profile, {
      positives,
      activeFindings,
      segments: options.segments,
      hasHandrailFinding,
    });
    return {
      findingId: finding.findingId,
      type: finding.type,
      start: finding.start,
      startSeconds: finding.startSeconds,
      severity: finding.severity,
      description: finding.description,
      impact: evalResult.impact,
      reason: evalResult.reason,
      confidence: finding.confidence,
    };
  });

  // Sort: blocks first, then caution, then higher confidence, then severity descending, then timestamp
  const rank: Record<FindingImpact, number> = { blocks: 0, caution: 1, informational: 2 };
  evaluated.sort((a, b) => {
    if (rank[a.impact] !== rank[b.impact]) return rank[a.impact] - rank[b.impact];
    if (CONFIDENCE_RANK[b.confidence] !== CONFIDENCE_RANK[a.confidence]) {
      return CONFIDENCE_RANK[b.confidence] - CONFIDENCE_RANK[a.confidence];
    }
    if (b.severity !== a.severity) return b.severity - a.severity;
    return a.startSeconds - b.startSeconds;
  });

  const blockers = evaluated.filter((f) => f.impact === 'blocks');
  const cautions = evaluated.filter((f) => f.impact === 'caution');

  // Evaluate walking distance threshold
  const walkMeters = estimateRouteWalkMeters(options);
  const maxWalk = profile.thresholds.maxWalkMeters;
  const hasSeating = positives.some((p) => p.type === 'seating');
  let walkExceedsStatus: 'blocks' | 'caution' | null = null;
  let walkReason = '';

  if (walkMeters !== null && walkMeters > maxWalk) {
    if (walkMeters > maxWalk * (hasSeating ? 2.0 : 1.4)) {
      walkExceedsStatus = 'blocks';
      walkReason = `Route walking distance (~${walkMeters} m) exceeds your ${maxWalk} m limit.`;
    } else {
      walkExceedsStatus = 'caution';
      walkReason = hasSeating
        ? `Route walk (~${walkMeters} m) is above your ${maxWalk} m limit, with seating along the way.`
        : `Route walk (~${walkMeters} m) is above your ${maxWalk} m comfort limit.`;
    }
  }

  let status: VerdictStatus;
  let oneLineReason: string;
  let decidingFindings: DecidingFinding[] = [];

  if (blockers.length > 0) {
    status = 'not_usable';
    decidingFindings = blockers.slice(0, 3);
    const first = blockers[0]!;
    const lowConfSuffix = first.confidence === 'low' ? ' [low confidence]' : '';
    oneLineReason = `${first.description} (${first.start})${lowConfSuffix}`;
  } else if (walkExceedsStatus === 'blocks') {
    status = 'not_usable';
    decidingFindings = cautions.slice(0, 2);
    oneLineReason = walkReason;
  } else {
    // Before returning usable_with_help or usable, verify we aren't hiding a missing entrance
    const evidenceCheck = hasVerifiedUsableEntranceEvidence(
      activeFindings,
      positives,
      profile.thresholds.minWidthCm,
      options,
    );

    if (cautions.length > 0) {
      // If unclear explicitly states no route/entrance was filmed at all, return unknown
      if (
        options.unclear?.some(
          (u) => MISSING_ENTRANCE_UNCLEAR_RE.test(u) && !INTERIOR_ONLY_UNCLEAR_RE.test(u),
        )
      ) {
        status = 'unknown';
        oneLineReason = evidenceCheck.reason ?? 'Entrance or route was not clearly visible in the video.';
        decidingFindings = cautions.slice(0, 2);
      } else {
        status = 'usable_with_help';
        decidingFindings = cautions.slice(0, 3);
        const first = cautions[0]!;
        const lowConfSuffix = first.confidence === 'low' ? ' [low confidence — verify on site]' : '';
        oneLineReason = `${first.description} (${first.start})${lowConfSuffix}`;
      }
    } else if (walkExceedsStatus === 'caution') {
      if (!evidenceCheck.ok) {
        status = 'unknown';
        oneLineReason = evidenceCheck.reason ?? 'Video shows no usable route or entrance.';
      } else {
        status = 'usable_with_help';
        oneLineReason = walkReason;
      }
    } else if (!evidenceCheck.ok) {
      status = 'unknown';
      oneLineReason = evidenceCheck.reason ?? 'Video shows no usable route or entrance.';
      decidingFindings = evaluated.slice(0, 2);
    } else {
      status = 'usable';
      const presetLabel = PROFILE_PRESETS[profile.preset].shortLabel.toLowerCase();
      oneLineReason = `No major barriers found for ${presetLabel}.`;
      decidingFindings = evaluated.slice(0, 2);
    }
  }

  return {
    status,
    oneLineReason,
    decidingFindings,
    isStale,
    daysSinceChecked,
    checkedAt,
  };
}

export function formatFindingForScreenReader(
  finding: Pick<Finding, 'start' | 'description' | 'confidence' | 'estimate'>,
  impact: FindingImpact,
  profileLabel: string,
): string {
  const estimateNote = finding.estimate
    ? finding.estimate.isMeasured
      ? 'measured'
      : 'estimated'
    : '';
  const impactPhrase =
    impact === 'blocks'
      ? `blocks ${profileLabel.toLowerCase()}`
      : impact === 'caution'
        ? `needs care for ${profileLabel.toLowerCase()}`
        : `informational for ${profileLabel.toLowerCase()}`;

  return [
    finding.start,
    finding.description,
    estimateNote,
    `${finding.confidence} confidence`,
    impactPhrase,
  ]
    .filter(Boolean)
    .join(', ');
}
