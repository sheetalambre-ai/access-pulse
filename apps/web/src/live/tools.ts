import type { MobilityProfile } from '@accesspulse/shared';
import {
  getEntranceDetail,
  getFindingDetail,
  getPlacePulses,
  getPlaceSummary,
  searchPlaces,
} from '../lib/api';

export interface VoiceCitations {
  placeId?: string;
  entranceId?: string;
  findingId?: string;
}

export interface ToolExecutionResult {
  response: Record<string, unknown>;
  citations: VoiceCitations;
}

function asStringArg(args: Record<string, unknown> | undefined, key: string): string {
  const val = args?.[key];
  return typeof val === 'string' ? val.trim() : '';
}

/**
 * Browser-executed Gemini Live tool router matching docs/api.md Section 4.
 * Always grounds answers in the deterministic AccessPulse REST API.
 */
export async function executeLiveToolCall(
  name: string,
  args: Record<string, unknown> | undefined,
  profile: MobilityProfile,
  defaultPlaceId?: string,
): Promise<ToolExecutionResult> {
  try {
    switch (name) {
      case 'find_place': {
        const query = asStringArg(args, 'query');
        const { places } = await searchPlaces(query);
        const firstPlace = places[0];
        return {
          response: {
            places: places.slice(0, 5).map((p) => ({
              placeId: p.placeId,
              name: p.name,
              formattedAddress: p.formattedAddress,
              category: p.category,
              googleMapsWheelchairEntrance: p.googleAccessibilityOptions.wheelchairAccessibleEntrance,
            })),
          },
          citations: firstPlace ? { placeId: firstPlace.placeId } : {},
        };
      }

      case 'get_place_summary': {
        const placeId = asStringArg(args, 'placeId') || defaultPlaceId || '';
        if (!placeId) {
          return {
            response: { error: 'Missing placeId argument' },
            citations: {},
          };
        }
        const summary = await getPlaceSummary(placeId, profile);
        const topFindingId = summary.entrances[0]?.topFindings[0]?.findingId;
        return {
          response: {
            place: {
              placeId: summary.place.placeId,
              name: summary.place.name,
              formattedAddress: summary.place.formattedAddress,
            },
            googleMapsBaseline: summary.googleMapsBaseline,
            latestInfo: summary.latestInfo ?? null,
            overallVerdict: summary.overallVerdict,
            bestEntranceId: summary.bestEntranceId,
            entrances: summary.entrances.map((e) => ({
              entranceId: e.entrance.entranceId,
              label: e.entrance.label,
              arrivalMode: e.entrance.arrivalMode,
              verdict: e.verdict,
              findingCount: e.findingCount,
              topFindings: e.topFindings,
              hasVideo: e.hasVideo,
              livePulse: e.livePulse ?? null,
            })),
          },
          citations: {
            placeId: summary.place.placeId,
            ...(summary.bestEntranceId ? { entranceId: summary.bestEntranceId } : {}),
            ...(topFindingId ? { findingId: topFindingId } : {}),
          },
        };
      }

      case 'get_entrance_details': {
        const entranceId = asStringArg(args, 'entranceId');
        if (!entranceId) {
          return {
            response: { error: 'Missing entranceId argument' },
            citations: {},
          };
        }
        const detail = await getEntranceDetail(entranceId, profile);
        return {
          response: {
            placeId: detail.place.placeId,
            placeName: detail.place.name,
            entrance: {
              entranceId: detail.entrance.entranceId,
              label: detail.entrance.label,
              arrivalMode: detail.entrance.arrivalMode,
              dropOffLandmark: detail.entrance.dropOffLandmark ?? null,
            },
            verdict: detail.verdict,
            livePulse: detail.livePulse ?? null,
            routeSummary: detail.audit?.routeSummary ?? null,
            positives: detail.positives,
            unclear: detail.unclear,
            findings: detail.findings.map((f) => ({
              findingId: f.findingId,
              type: f.type,
              start: f.start,
              severity: f.severity,
              impactOnProfile: f.impactOnProfile,
              impactReason: f.impactReason,
              description: f.description,
              confidence: f.confidence,
              estimate: f.estimate,
              alternativesSeen: f.alternativesSeen,
              guidelineClause: f.guidelineClause,
            })),
          },
          citations: {
            placeId: detail.place.placeId,
            entranceId: detail.entrance.entranceId,
            ...(detail.findings[0]?.findingId
              ? { findingId: detail.findings[0].findingId }
              : {}),
          },
        };
      }

      case 'get_finding': {
        const findingId = asStringArg(args, 'findingId');
        if (!findingId) {
          return {
            response: { error: 'Missing findingId argument' },
            citations: {},
          };
        }
        const detail = await getFindingDetail(findingId, profile);
        return {
          response: {
            finding: detail.finding,
            impactOnProfile: detail.impactOnProfile,
            impactReason: detail.impactReason,
            guidelineClause: detail.guidelineClause,
          },
          citations: {
            findingId: detail.finding.findingId,
          },
        };
      }

      case 'get_live_pulse': {
        const placeId = asStringArg(args, 'placeId') || defaultPlaceId || '';
        if (!placeId) {
          return {
            response: { error: 'Missing placeId argument' },
            citations: {},
          };
        }
        const { pulses, summaries } = await getPlacePulses(placeId);
        return {
          response: {
            placeId,
            summaries,
            recentPulses: pulses.slice(0, 5),
          },
          citations: { placeId },
        };
      }

      default:
        return {
          response: { error: `Unknown tool: ${name}` },
          citations: {},
        };
    }
  } catch (err) {
    return {
      response: {
        error: err instanceof Error ? err.message : 'Unable to fetch accessibility data',
      },
      citations: {},
    };
  }
}
