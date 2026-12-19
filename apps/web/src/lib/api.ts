import {
  encodeProfileQuery,
  type Audit,
  type Entrance,
  type EntranceDetailResponse,
  type Finding,
  type FindingImpact,
  type GuidelineReference,
  type InstitutionReport,
  type LanguageCode,
  type MobilityProfile,
  type Place,
  type PlaceSummaryResponse,
} from '@accesspulse/shared';

const BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';

// In dev, Vite proxies /api and /media to localhost:8080 when BASE is blank or same-origin.
// If VITE_API_BASE_URL is explicitly provided for production, use it.
export function apiUrl(path: string): string {
  if (import.meta.env.DEV) return path;
  return `${BASE.replace(/\/$/, '')}${path}`;
}

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(apiUrl(path), init);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const message = (body as { error?: string }).error ?? `Request failed (${res.status})`;
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export function searchPlaces(query = ''): Promise<{ places: Place[] }> {
  const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
  return fetchJson<{ places: Place[] }>(`/api/places/search${qs}`);
}

export function getPlaceSummary(
  placeId: string,
  profile: MobilityProfile,
): Promise<PlaceSummaryResponse> {
  const encoded = encodeURIComponent(encodeProfileQuery(profile));
  return fetchJson<PlaceSummaryResponse>(`/api/places/${placeId}/summary?profile=${encoded}`);
}

export function getEntranceDetail(
  entranceId: string,
  profile: MobilityProfile,
): Promise<EntranceDetailResponse> {
  const encoded = encodeURIComponent(encodeProfileQuery(profile));
  return fetchJson<EntranceDetailResponse>(`/api/entrances/${entranceId}?profile=${encoded}`);
}

export interface FindingDetailResponse {
  finding: Finding;
  frameUrl?: string;
  videoUrl?: string;
  impactOnProfile: FindingImpact;
  impactReason: string;
  guidelineClause: GuidelineReference;
}

export function getFindingDetail(
  findingId: string,
  profile: MobilityProfile,
): Promise<FindingDetailResponse> {
  const encoded = encodeURIComponent(encodeProfileQuery(profile));
  return fetchJson<FindingDetailResponse>(`/api/findings/${findingId}?profile=${encoded}`);
}

export function getAuditReport(auditId: string): Promise<InstitutionReport> {
  return fetchJson<InstitutionReport>(`/api/audits/${auditId}/report`);
}

export function createAudit(
  formData: FormData,
): Promise<{ auditId: string; entranceId: string; status: 'analyzing' }> {
  return fetchJson<{ auditId: string; entranceId: string; status: 'analyzing' }>('/api/audits', {
    method: 'POST',
    body: formData,
  });
}

export interface AuditStatusResponse {
  audit: Audit;
  findings: Array<Finding & { frameUrl?: string }>;
  progressStage: string;
}

export function getAudit(auditId: string): Promise<AuditStatusResponse> {
  return fetchJson<AuditStatusResponse>(`/api/audits/${auditId}`);
}

export interface FindingReviewBody {
  verdict: 'confirmed' | 'rejected' | 'edited';
  description?: string;
  severity?: number;
  measuredValue?: number;
}

export function reviewFinding(
  findingId: string,
  body: FindingReviewBody,
): Promise<{ finding: Finding }> {
  return fetchJson<{ finding: Finding }>(`/api/findings/${findingId}/review`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export function publishAudit(
  auditId: string,
): Promise<{ audit: Audit; entrance: Entrance }> {
  return fetchJson<{ audit: Audit; entrance: Entrance }>(`/api/audits/${auditId}/publish`, {
    method: 'POST',
  });
}

export interface LiveTokenRequest {
  language: LanguageCode;
  profile: MobilityProfile;
  placeId?: string;
}

export interface LiveTokenResponse {
  token: string;
  model: string;
  expiresAt: string;
  systemInstruction: string;
  tools: unknown[];
}

export function mintLiveToken(body: LiveTokenRequest): Promise<LiveTokenResponse> {
  return fetchJson<LiveTokenResponse>('/api/live-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export interface SpeakRequest {
  text: string;
  language: LanguageCode;
  speechRate?: number;
}

export async function speakText(body: SpeakRequest): Promise<Blob> {
  const res = await fetch(apiUrl('/api/speak'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    const message = (errBody as { error?: string }).error ?? `TTS request failed (${res.status})`;
    throw new Error(message);
  }
  return res.blob();
}

export interface AskFallbackJsonBody {
  queryText: string;
  language: LanguageCode;
  profile: MobilityProfile;
  placeId?: string;
}

export interface AskFallbackResponse {
  transcript: string;
  answerText: string;
  audioBase64?: string;
  citedPlaceId?: string;
  citedEntranceId?: string;
  citedFindingId?: string;
}

export function askFallback(
  payload: FormData | AskFallbackJsonBody,
): Promise<AskFallbackResponse> {
  if (payload instanceof FormData) {
    return fetchJson<AskFallbackResponse>('/api/ask-fallback', {
      method: 'POST',
      body: payload,
    });
  }
  return fetchJson<AskFallbackResponse>('/api/ask-fallback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function getProfile(uid: string): Promise<{ profile: MobilityProfile }> {
  return fetchJson<{ profile: MobilityProfile }>(`/api/profiles/${encodeURIComponent(uid)}`);
}

export function saveProfile(
  uid: string,
  profile: MobilityProfile,
): Promise<{ profile: MobilityProfile }> {
  return fetchJson<{ profile: MobilityProfile }>(`/api/profiles/${encodeURIComponent(uid)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(profile),
  });
}

export function getHealth(): Promise<{
  status: string;
  storageMode: string;
  configured: { geminiKey: boolean; mapsKey: boolean };
}> {
  return fetchJson('/api/health');
}
