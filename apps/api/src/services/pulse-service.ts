import crypto from 'node:crypto';
import type {
  AccessPulseCheckIn,
  LivePulseSummary,
  PulseReporterRole,
  PulseStatus,
} from '@accesspulse/shared';
import type { DataRepository } from '../storage/types.js';

export const PULSE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
export const PULSE_RECENCY_WINDOW_MS = 45 * 60 * 1000; // 45 minutes

/** Ordered highest safety alert priority first so warnings are never drowned out on ties. */
const ALERT_PRIORITY_ORDER: readonly PulseStatus[] = [
  'lift_out',
  'blocked_temporarily',
  'hazard_new',
  'clear',
];

/**
 * Summarizes active (non-expired) Access Pulse check-ins into a LivePulseSummary.
 * Never mutates structural audit verdicts.
 */
export function summarizeActivePulses(
  pulses: AccessPulseCheckIn[],
  now: Date = new Date(),
): LivePulseSummary {
  const nowMs = now.getTime();
  const active = pulses
    .filter((p) => Date.parse(p.expiresAt) > nowMs)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const counts: Record<PulseStatus, number> = {
    clear: 0,
    blocked_temporarily: 0,
    hazard_new: 0,
    lift_out: 0,
  };

  if (active.length === 0) {
    return {
      activeCount: 0,
      consensusStatus: null,
      counts,
    };
  }

  for (const pulse of active) {
    counts[pulse.status] = (counts[pulse.status] ?? 0) + 1;
  }

  const maxCount = Math.max(...Object.values(counts));
  const newest = active[0]!;
  const newestAgeMs = nowMs - Date.parse(newest.createdAt);
  const newestIsRecent = Number.isFinite(newestAgeMs) && newestAgeMs <= PULSE_RECENCY_WINDOW_MS;

  // Prefer the newest check-in if it is within the last 45 minutes and tied for highest count
  // (e.g., a newer "Clear right now" updates an older "Temporarily blocked" report).
  // Otherwise, break ties by alert priority so older/simultaneous safety warnings aren't drowned out.
  const hasSameTimestampTiedAlert =
    active.length > 1 &&
    active.some(
      (p) =>
        p.createdAt === newest.createdAt &&
        p.status !== newest.status &&
        counts[p.status] === maxCount &&
        ALERT_PRIORITY_ORDER.indexOf(p.status) < ALERT_PRIORITY_ORDER.indexOf(newest.status),
    );

  const consensusStatus: PulseStatus =
    newestIsRecent && counts[newest.status] === maxCount && !hasSameTimestampTiedAlert
      ? newest.status
      : ALERT_PRIORITY_ORDER.reduce<PulseStatus>(
          (best, status) => (counts[status] > counts[best] ? status : best),
          ALERT_PRIORITY_ORDER[0]!,
        );

  const noteMatchingConsensus = active.find(
    (p) => p.status === consensusStatus && typeof p.note === 'string' && p.note.trim().length > 0,
  );
  const firstWithNote =
    noteMatchingConsensus ??
    active.find((p) => typeof p.note === 'string' && p.note.trim().length > 0);

  return {
    activeCount: active.length,
    consensusStatus,
    ...(firstWithNote?.note ? { latestNote: firstWithNote.note.trim() } : {}),
    latestReportedAt: newest.createdAt,
    counts,
  };
}

export interface CreatePulseInput {
  placeId: string;
  entranceId: string;
  status: PulseStatus;
  note?: string;
  reporterUid?: string;
  reporterRole: PulseReporterRole;
  now?: Date;
}

export async function createAccessPulseCheckIn(
  repo: DataRepository,
  input: CreatePulseInput,
): Promise<{ pulse: AccessPulseCheckIn; livePulse: LivePulseSummary }> {
  const now = input.now ?? new Date();
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + PULSE_TTL_MS).toISOString();
  const trimmedNote = input.note?.trim();

  const pulse: AccessPulseCheckIn = {
    pulseId: `pls_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
    placeId: input.placeId,
    entranceId: input.entranceId,
    status: input.status,
    ...(trimmedNote ? { note: trimmedNote } : {}),
    ...(input.reporterUid ? { reporterUid: input.reporterUid } : {}),
    reporterRole: input.reporterRole,
    createdAt,
    expiresAt,
  };

  await repo.createPulse(pulse);
  const activePulses = await repo.listActivePulsesByEntrance(input.entranceId, createdAt);
  const livePulse = summarizeActivePulses(activePulses, now);

  return { pulse, livePulse };
}
