import crypto from 'node:crypto';
import {
  PROFILE_PRESETS,
  type AccessibilityAttributeKey,
  type AssistanceRequest,
  type AssistanceRequestStatus,
  type DiscoveryCategory,
  type GeoPoint,
  type LanguageCode,
  type ProfilePresetId,
} from '@accesspulse/shared';
import type { StorageBundle } from '../storage/index.js';
import type { AuthenticatedUser } from './auth-service.js';
import { ATTRIBUTE_LABELS } from './discovery-service.js';
import { ServiceError } from './errors.js';

const REQUEST_TTL_DAYS = 30;

export const ALLOWED_ASSISTANCE_TRANSITIONS: Record<
  AssistanceRequestStatus,
  AssistanceRequestStatus[]
> = {
  requested: ['assigned', 'evidence_submitted'],
  assigned: ['evidence_submitted', 'requested'],
  evidence_submitted: ['reviewed', 'assigned'],
  reviewed: ['resolved', 'evidence_submitted'],
  resolved: [],
};

export function buildFacilityEnquiryDraft(input: {
  placeName: string;
  profilePreset: ProfilePresetId;
  missingAttributes: AccessibilityAttributeKey[];
  customNote?: string;
  language?: LanguageCode;
}): string {
  const profileLabel = PROFILE_PRESETS[input.profilePreset].label;
  const attrs = input.missingAttributes.map((k) => ATTRIBUTE_LABELS[k] ?? k);
  const bulletLines = attrs.map((a) => `- ${a}`).join('\n');
  const noteLine = input.customNote?.trim() ? `\nAdditional note: ${input.customNote.trim()}\n` : '';

  if (input.language === 'hi') {
    return [
      `नमस्ते ${input.placeName} टीम,`,
      `मैं ${profileLabel} उपयोगकर्ता के रूप में आपके स्थान पर आने की योजना बना रहा/रही हूँ। आने से पहले कृपया निम्नलिखित जानकारी की पुष्टि करें:`,
      bulletLines,
      noteLine.trim(),
      'सहायता के लिए धन्यवाद। (यह केवल तैयार ड्राफ्ट है — AccessPulse ने कोई ईमेल या कॉल नहीं भेजा है।)',
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (input.language === 'mr') {
    return [
      `नमस्कार ${input.placeName} टीम,`,
      `मी ${profileLabel} वापरकर्ता म्हणून आपल्या ठिकाणी येण्याचा विचार करत आहे. येण्यापूर्वी कृपया खालील माहितीची खात्री करून द्या:`,
      bulletLines,
      noteLine.trim(),
      'मदतीबद्दल धन्यवाद. (हा फक्त तयार मसुदा आहे — AccessPulse ने कोणताही ईमेल किंवा कॉल पाठवलेला नाही.)',
    ]
      .filter(Boolean)
      .join('\n');
  }

  return [
    `Hello ${input.placeName} team,`,
    `I am planning a visit requiring ${profileLabel} accessibility. Before travelling, could you please confirm the following details?`,
    bulletLines,
    noteLine.trim(),
    'Thank you for your help. (Draft prepared by AccessPulse — no email or call has been sent automatically.)',
  ]
    .filter(Boolean)
    .join('\n');
}

export async function createAssistanceRequestRecord(
  storage: StorageBundle,
  input: {
    placeId: string;
    placeName: string;
    placeAddress: string;
    placeLocation: GeoPoint;
    profilePreset: ProfilePresetId;
    category?: DiscoveryCategory;
    missingAttributes: AccessibilityAttributeKey[];
    customNote?: string;
    shareWithCommunity: boolean;
    consentGiven: true;
    language?: LanguageCode;
  },
  authUser: AuthenticatedUser | null,
  now: Date = new Date(),
): Promise<AssistanceRequest> {
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + REQUEST_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const requestId = `req_${crypto.randomBytes(6).toString('hex')}`;
  const facilityEnquiryDraft = buildFacilityEnquiryDraft({
    placeName: input.placeName,
    profilePreset: input.profilePreset,
    missingAttributes: input.missingAttributes,
    customNote: input.customNote,
    language: input.language,
  });

  const record: AssistanceRequest = {
    requestId,
    placeId: input.placeId,
    placeName: input.placeName,
    placeAddress: input.placeAddress,
    placeLocation: input.placeLocation,
    ...(authUser ? { requesterUid: authUser.uid, requesterName: authUser.displayName } : {}),
    profilePreset: input.profilePreset,
    ...(input.category ? { category: input.category } : {}),
    missingAttributes: Array.from(new Set(input.missingAttributes)),
    ...(input.customNote?.trim() ? { customNote: input.customNote.trim() } : {}),
    facilityEnquiryDraft,
    shareWithCommunity: input.shareWithCommunity,
    consentGiven: true,
    consentTimestamp: nowIso,
    status: 'requested',
    createdAt: nowIso,
    updatedAt: nowIso,
    expiresAt,
    history: [
      {
        status: 'requested',
        changedAt: nowIso,
        ...(authUser ? { actorUid: authUser.uid, actorName: authUser.displayName } : {}),
        note: input.shareWithCommunity
          ? 'Verification request created and shared with local contributors.'
          : 'Private verification request and facility enquiry draft created.',
      },
    ],
  };

  return storage.repo.createAssistanceRequest(record);
}

export async function transitionAssistanceRequest(
  storage: StorageBundle,
  requestId: string,
  update: {
    status: AssistanceRequestStatus;
    note?: string;
    linkedAuditId?: string;
    assignToSelf?: boolean;
  },
  authUser: AuthenticatedUser,
  now: Date = new Date(),
): Promise<AssistanceRequest> {
  const existing = await storage.repo.getAssistanceRequest(requestId);
  if (!existing) {
    throw new ServiceError('Assistance request not found.', 404, 'ASSISTANCE_REQUEST_NOT_FOUND');
  }

  const allowed = ALLOWED_ASSISTANCE_TRANSITIONS[existing.status] ?? [];
  if (update.status !== existing.status && !allowed.includes(update.status)) {
    throw new ServiceError(
      `Invalid status transition from "${existing.status}" to "${update.status}". Allowed next states: ${allowed.join(', ') || 'none'}.`,
      400,
      'INVALID_STATUS_TRANSITION',
    );
  }

  const nowIso = now.toISOString();
  const next: AssistanceRequest = {
    ...existing,
    status: update.status,
    updatedAt: nowIso,
    ...(update.status === 'assigned' || update.assignToSelf
      ? { assignedToUid: authUser.uid, assignedToName: authUser.displayName }
      : {}),
    ...(update.linkedAuditId ? { linkedAuditId: update.linkedAuditId } : {}),
    history: [
      ...existing.history,
      {
        status: update.status,
        changedAt: nowIso,
        actorUid: authUser.uid,
        actorName: authUser.displayName,
        ...(update.note?.trim() ? { note: update.note.trim() } : {}),
      },
    ],
  };

  return storage.repo.upsertAssistanceRequest(next);
}
