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
  type MobilityProfile,
  type PositiveFeature,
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
): EnrichedFinding[] {
  const hasRampPositive = positives.some((p) => p.type === 'ramp');
  const hasLiftPositive = positives.some((p) => p.type === 'lift');
  const hasHandrailFinding = findings.some(
    (f) => f.contributorVerdict !== 'rejected' && f.type === 'no_handrail',
  );
  const presetLabel = PROFILE_PRESETS[profile.preset].label;

  return findings
    .filter((f) => f.contributorVerdict !== 'rejected')
    .sort((a, b) => a.startSeconds - b.startSeconds)
    .map((finding) => {
      const evaluation = evaluateFindingForProfile(finding, profile, {
        hasRampPositive,
        hasLiftPositive,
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

export function buildEntranceSummaryCard(
  entrance: Entrance,
  findings: Finding[],
  profile: MobilityProfile,
  options?: { auditId?: string; recordedAt?: string; positives?: PositiveFeature[]; hasVideo?: boolean },
): EntranceSummaryCard {
  const verdict = computeVerdict(findings, profile, {
    recordedAt: options?.recordedAt ?? null,
    positives: options?.positives ?? [],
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
  };
}
