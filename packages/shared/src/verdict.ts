import type {
  DecidingFinding,
  Finding,
  FindingImpact,
  MobilityProfile,
  PositiveFeature,
  VerdictResult,
  VerdictStatus,
} from './types.js';
import { PROFILE_PRESETS } from './profiles.js';

export const STALE_AFTER_DAYS = 90;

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

/**
 * Evaluates one finding deterministically against a user's mobility thresholds.
 */
export function evaluateFindingForProfile(
  finding: Finding,
  profile: MobilityProfile,
  context?: { hasRampPositive?: boolean; hasLiftPositive?: boolean; hasHandrailFinding?: boolean },
): FindingEvaluation {
  const t = profile.thresholds;
  const sev = finding.severity;
  const hasStepFreeAlternative = Boolean(context?.hasRampPositive || context?.hasLiftPositive);

  switch (finding.type) {
    case 'steps': {
      if (hasStepFreeAlternative) {
        return { impact: 'informational', reason: 'Alternative ramp or lift reported on this route' };
      }
      const estimatedSteps =
        finding.estimate?.quantity === 'step_count' ? finding.estimate.value : sev >= 4 ? 3 : 1;
      const estimatedHeight =
        finding.estimate?.quantity === 'step_height_cm' ? finding.estimate.value : undefined;

      if (t.maxStepCount === 0) {
        return {
          impact: 'blocks',
          reason: `Requires step-free access; ${estimatedSteps} step(s) in path`,
        };
      }
      if (
        estimatedSteps > t.maxStepCount ||
        (estimatedHeight !== undefined && estimatedHeight > t.maxStepHeightCm)
      ) {
        return {
          impact: 'blocks',
          reason: `Exceeds your limit of ${t.maxStepCount} step(s)`,
        };
      }
      if (t.needsHandrails && context?.hasHandrailFinding) {
        return {
          impact: 'blocks',
          reason: 'Steps have no handrail for support',
        };
      }
      return {
        impact: 'caution',
        reason: `Manageable with care (${estimatedSteps} step(s))`,
      };
    }

    case 'kerb': {
      if (t.maxStepCount === 0 && sev >= 3) {
        return { impact: 'blocks', reason: 'High or broken kerb blocks step-free entry' };
      }
      if (t.maxStepCount === 0 || t.needsTactilePaving) {
        return { impact: 'caution', reason: 'Kerb transition requires care at drop-off' };
      }
      return { impact: sev >= 4 ? 'caution' : 'informational', reason: 'Uneven kerb edge' };
    }

    case 'ramp_obstructed': {
      if (t.maxStepCount === 0) {
        return { impact: 'blocks', reason: 'Ramp is currently blocked' };
      }
      return { impact: sev >= 4 ? 'caution' : 'informational', reason: 'Ramp obstruction noted' };
    }

    case 'steep_ramp': {
      if (t.maxStepCount === 0 && !t.canUseSteepRampAlone) {
        return { impact: 'caution', reason: 'Ramp is steep; likely needs assistance' };
      }
      if (!t.canUseSteepRampAlone && sev >= 4) {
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
          impact: sev >= 4 ? 'caution' : 'caution',
          reason: 'Missing handrail reduces stability support',
        };
      }
      return { impact: 'informational', reason: 'No handrail along path' };
    }

    case 'narrow_passage':
    case 'door_heavy_or_narrow': {
      const estWidth =
        finding.estimate?.quantity === 'width_cm' ? finding.estimate.value : undefined;
      if (estWidth !== undefined && estWidth < t.minWidthCm) {
        return {
          impact: 'blocks',
          reason: `Clear width (~${estWidth} cm) is below your ${t.minWidthCm} cm threshold`,
        };
      }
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
          impact: sev >= 4 ? 'caution' : 'caution',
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
      if (sev >= 5 && t.maxStepCount === 0) {
        return { impact: 'blocks', reason: 'Severely broken surface impassable by wheelchair' };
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
  now?: Date;
}

/**
 * Pure deterministic verdict engine. Compares verified (non-rejected) findings
 * against a mobility profile's thresholds. Never calls an LLM.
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
  const hasRampPositive = positives.some((p) => p.type === 'ramp');
  const hasLiftPositive = positives.some((p) => p.type === 'lift');
  const hasHandrailFinding = activeFindings.some((f) => f.type === 'no_handrail');

  const evaluated: DecidingFinding[] = activeFindings.map((finding) => {
    const evalResult = evaluateFindingForProfile(finding, profile, {
      hasRampPositive,
      hasLiftPositive,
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

  // Sort: blocks first, then caution, then severity descending, then timestamp
  const rank: Record<FindingImpact, number> = { blocks: 0, caution: 1, informational: 2 };
  evaluated.sort((a, b) => {
    if (rank[a.impact] !== rank[b.impact]) return rank[a.impact] - rank[b.impact];
    if (b.severity !== a.severity) return b.severity - a.severity;
    return a.startSeconds - b.startSeconds;
  });

  const blockers = evaluated.filter((f) => f.impact === 'blocks');
  const cautions = evaluated.filter((f) => f.impact === 'caution');

  let status: VerdictStatus = 'usable';
  let oneLineReason = 'Clear step-free path recorded for your profile.';
  let decidingFindings: DecidingFinding[] = [];

  if (blockers.length > 0) {
    status = 'not_usable';
    decidingFindings = blockers.slice(0, 3);
    const first = blockers[0]!;
    oneLineReason = `${first.description} (${first.start})`;
  } else if (cautions.length > 0) {
    status = 'usable_with_help';
    decidingFindings = cautions.slice(0, 3);
    const first = cautions[0]!;
    oneLineReason = `${first.description} (${first.start})`;
  } else {
    const presetLabel = PROFILE_PRESETS[profile.preset].shortLabel.toLowerCase();
    oneLineReason = `No major barriers found for ${presetLabel}.`;
    decidingFindings = evaluated.slice(0, 2);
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
