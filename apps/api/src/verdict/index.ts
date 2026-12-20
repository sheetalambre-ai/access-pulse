import {
  computeVerdict,
  evaluateFindingForProfile,
  formatFindingForScreenReader,
  getGuidelineForBarrier,
  PROFILE_PRESETS,
  type EnrichedFinding,
  type Entrance,
  type EntranceSummaryCard,
  type Finding,
  type LivePulseSummary,
  type MobilityProfile,
  type PositiveFeature,
  type RouteSegment,
  type VerdictStatus,
} from '@accesspulse/shared';
import type { MediaStorage } from '../storage/types.js';

const VERDICT_SORT_RANK: Record<VerdictStatus, number> = {
  usable: 0,
  usable_with_help: 1,
  unknown: 2,
  not_usable: 3,
};

export function enrichFindingsForProfile(
  findings: Finding[],
  profile: MobilityProfile,
  media: MediaStorage,
  positives: PositiveFeature[] = [],
  segments?: RouteSegment[],
): EnrichedFinding[] {
  const activeFindings = findings.filter((f) => f.contributorVerdict !== 'rejected');
  const hasHandrailFinding = activeFindings.some((f) => f.type === 'no_handrail');
  const presetLabel = PROFILE_PRESETS[profile.preset].label;

  return activeFindings
    .sort((a, b) => a.startSeconds - b.startSeconds)
    .map((finding) => {
      const evaluation = evaluateFindingForProfile(finding, profile, {
        positives,
        activeFindings,
        segments,
        hasHandrailFinding,
      });
      const guideline = getGuidelineForBarrier(finding.type);
      return {
        ...finding,
        frameUrl: media.getPublicUrl(finding.framePath),
        impactOnProfile: evaluation.impact,
        impactReason: evaluation.reason,
        screenReaderText: formatFindingForScreenReader(finding, evaluation.impact, presetLabel),
        guidelineTitle: guideline.title,
        guidelinePriority: guideline.priority,
      };
    });
}

export function sortEntranceCardsBestFirst(cards: EntranceSummaryCard[]): EntranceSummaryCard[] {
  return [...cards].sort((a, b) => {
    const rankDiff = VERDICT_SORT_RANK[a.verdict.status] - VERDICT_SORT_RANK[b.verdict.status];
    if (rankDiff !== 0) return rankDiff;
    return a.entrance.label.localeCompare(b.entrance.label);
  });
}

export interface BuildEntranceCardOptions {
  auditId?: string;
  recordedAt?: string;
  positives?: PositiveFeature[];
  segments?: RouteSegment[];
  unclear?: string[];
  routeSummary?: string;
  hasVideo?: boolean;
  livePulse?: LivePulseSummary;
}

export function buildEntranceSummaryCard(
  entrance: Entrance,
  findings: Finding[],
  profile: MobilityProfile,
  options?: BuildEntranceCardOptions,
): EntranceSummaryCard {
  const verdict = computeVerdict(findings, profile, {
    recordedAt: options?.recordedAt ?? null,
    positives: options?.positives ?? [],
    ...(options?.segments !== undefined ? { segments: options.segments } : {}),
    ...(options?.unclear !== undefined ? { unclear: options.unclear } : {}),
    ...(options?.routeSummary !== undefined ? { routeSummary: options.routeSummary } : {}),
  });
  return {
    entrance,
    verdict,
    findingCount: findings.filter((f) => f.contributorVerdict !== 'rejected').length,
    positiveCount: (options?.positives ?? []).length,
    topFindings: verdict.decidingFindings,
    auditId: options?.auditId,
    recordedAt: options?.recordedAt,
    hasVideo: Boolean(options?.hasVideo),
    ...(options?.livePulse ? { livePulse: options.livePulse } : {}),
  };
}
