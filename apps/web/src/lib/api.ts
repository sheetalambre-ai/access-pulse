import {
  encodeProfileQuery,
  type AccessPulseCheckIn,
  type AskCompanionPayload,
  type Audit,
  type Entrance,
  type EntranceDetailResponse,
  type Finding,
  type FindingImpact,
  type GuidelineReference,
  type InstitutionReport,
  type LanguageCode,
  type LivePulseSummary,
  type MobilityProfile,
  type Place,
  type PlaceSummaryResponse,
  type PulseStatus,
  type RemediationCase,
  type RemediationStatus,
  type VisionAssistResponse,
  type VisualAccessDiscoveryResponse,
  type AccessibilityAttributeKey,
  type AssistanceRequest,
  type AssistanceRequestStatus,
  type DiscoveryCategory,
  type GeoPoint,
  type ProfilePresetId,
  type ScenarioDiscoveryResponse,
  type SyntheticBuildingType,
  type SyntheticDemoEvaluationResponse,
  type SyntheticDemoMetadata,
  type ContributorVerdict,
} from '@accesspulse/shared';

const BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';
export const AUTH_STORAGE_KEY = 'accesspulse_auth_v1';

export interface AuthUser {
  uid: string;
  email: string;
  displayName: string;
}

export interface StoredAuthSession {
  user: AuthUser;
  token: string;
  expiresAt: string;
}

export function readStoredAuthSession(): StoredAuthSession | null {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredAuthSession>;
    if (!parsed.token || !parsed.user?.uid || !parsed.user?.email) return null;
    if (parsed.expiresAt && Date.parse(parsed.expiresAt) <= Date.now()) {
      localStorage.removeItem(AUTH_STORAGE_KEY);
      return null;
    }
    return {
      token: parsed.token,
      expiresAt: parsed.expiresAt ?? '',
      user: {
        uid: parsed.user.uid,
        email: parsed.user.email,
        displayName: parsed.user.displayName ?? parsed.user.email,
      },
    };
  } catch {
    return null;
  }
}

export function getAuthToken(): string | null {
  return readStoredAuthSession()?.token ?? null;
}

export function writeStoredAuthSession(session: StoredAuthSession | null): void {
  try {
    if (!session) {
      localStorage.removeItem(AUTH_STORAGE_KEY);
    } else {
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // ignore storage errors
  }
}

// In dev, Vite proxies /api and /media to localhost:8080 when BASE is blank or same-origin.
// If VITE_API_BASE_URL is explicitly provided for production, use it.
export function apiUrl(path: string): string {
  if (import.meta.env.DEV) return path;
  return `${BASE.replace(/\/$/, '')}${path}`;
}

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const session = readStoredAuthSession();
  const headers = new Headers(init?.headers);
  if (session?.token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${session.token}`);
  }

  const res = await fetch(apiUrl(path), {
    ...init,
    headers,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const message = (body as { error?: string }).error ?? `Request failed (${res.status})`;
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export function registerAccount(input: {
  email: string;
  password: string;
  displayName: string;
}): Promise<StoredAuthSession> {
  return fetchJson<StoredAuthSession>('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function loginAccount(input: {
  email: string;
  password: string;
}): Promise<StoredAuthSession> {
  return fetchJson<StoredAuthSession>('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function getCurrentUser(): Promise<{ user: AuthUser }> {
  return fetchJson<{ user: AuthUser }>('/api/auth/me');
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
  includeAudio?: boolean;
}

export interface AskFallbackResponse {
  transcript: string;
  answerText: string;
  audioBase64?: string;
  citedPlaceId?: string;
  citedEntranceId?: string;
  citedFindingId?: string;
  companion?: AskCompanionPayload;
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

export function getPlacePulses(
  placeId: string,
): Promise<{ pulses: AccessPulseCheckIn[]; summaries: Record<string, LivePulseSummary> }> {
  return fetchJson<{ pulses: AccessPulseCheckIn[]; summaries: Record<string, LivePulseSummary> }>(
    `/api/places/${encodeURIComponent(placeId)}/pulses`,
  );
}

export function submitEntrancePulse(
  placeId: string,
  entranceId: string,
  payload: { status: PulseStatus; note?: string },
): Promise<{ pulse: AccessPulseCheckIn; livePulse: LivePulseSummary }> {
  return fetchJson<{ pulse: AccessPulseCheckIn; livePulse: LivePulseSummary }>(
    `/api/places/${encodeURIComponent(placeId)}/entrances/${encodeURIComponent(entranceId)}/pulses`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
}

export function submitPlacePulse(
  placeId: string,
  payload: {
    status: PulseStatus;
    note?: string;
    place?: {
      name: string;
      formattedAddress: string;
      location: { lat: number; lng: number };
      category?: string;
      googleAccessibilityOptions?: Place['googleAccessibilityOptions'];
    };
  },
): Promise<{ pulse: AccessPulseCheckIn; livePulse: LivePulseSummary; entranceId: string }> {
  return fetchJson<{ pulse: AccessPulseCheckIn; livePulse: LivePulseSummary; entranceId: string }>(
    `/api/places/${encodeURIComponent(placeId)}/pulses`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
}

export function updateEntranceMetadata(
  placeId: string,
  entranceId: string,
  payload: Partial<
    Pick<
      Entrance,
      'location' | 'dropOffPoint' | 'dropOffLandmark' | 'driverNote' | 'entranceVerified'
    >
  >,
): Promise<{ entrance: Entrance }> {
  return fetchJson<{ entrance: Entrance }>(
    `/api/places/${encodeURIComponent(placeId)}/entrances/${encodeURIComponent(entranceId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
}

export function getAuditRemediations(
  auditId: string,
): Promise<{ remediations: RemediationCase[] }> {
  return fetchJson<{ remediations: RemediationCase[] }>(
    `/api/audits/${encodeURIComponent(auditId)}/remediations`,
  );
}

export function createRemediation(payload: {
  findingId: string;
  beforeAuditId: string;
  institutionNote?: string;
}): Promise<{ remediation: RemediationCase }> {
  return fetchJson<{ remediation: RemediationCase }>('/api/remediations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function updateRemediation(
  remediationId: string,
  payload: {
    status: RemediationStatus;
    institutionNote?: string;
    afterAuditId?: string;
  },
): Promise<{ remediation: RemediationCase }> {
  return fetchJson<{ remediation: RemediationCase }>(
    `/api/remediations/${encodeURIComponent(remediationId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
}

export function uploadRemediationAfterFrame(
  remediationId: string,
  photo: File,
): Promise<{ remediation: RemediationCase; privacyBlurredRegions: number }> {
  const formData = new FormData();
  formData.append('photo', photo);
  return fetchJson<{ remediation: RemediationCase; privacyBlurredRegions: number }>(
    `/api/remediations/${encodeURIComponent(remediationId)}/after-frame`,
    {
      method: 'POST',
      body: formData,
    },
  );
}

export function getPlaceVisualDiscovery(placeId: string): Promise<VisualAccessDiscoveryResponse> {
  return fetchJson<VisualAccessDiscoveryResponse>(
    `/api/places/${encodeURIComponent(placeId)}/visual-discovery`,
  );
}

export function discoverAccessiblePlaces(payload: {
  query: string;
  location?: GeoPoint;
  locationLabel?: string;
  radiusMeters?: number;
  categoryOverride?: DiscoveryCategory;
  requiredAttributesOverride?: AccessibilityAttributeKey[];
  openNowOnly?: boolean;
  profile?: MobilityProfile;
  language?: LanguageCode;
}): Promise<ScenarioDiscoveryResponse> {
  return fetchJson<ScenarioDiscoveryResponse>('/api/discover', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function createAssistanceRequest(payload: {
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
}): Promise<{ request: AssistanceRequest }> {
  return fetchJson<{ request: AssistanceRequest }>('/api/assistance-requests', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function listAssistanceRequests(filter?: {
  placeId?: string;
  status?: AssistanceRequestStatus;
  community?: boolean;
  mine?: boolean;
}): Promise<{ requests: AssistanceRequest[] }> {
  const params = new URLSearchParams();
  if (filter?.placeId) params.set('placeId', filter.placeId);
  if (filter?.status) params.set('status', filter.status);
  if (filter?.community) params.set('community', 'true');
  if (filter?.mine) params.set('mine', 'true');
  const qs = params.toString();
  return fetchJson<{ requests: AssistanceRequest[] }>(
    `/api/assistance-requests${qs ? `?${qs}` : ''}`,
  );
}

export function updateAssistanceRequest(
  requestId: string,
  payload: {
    status: AssistanceRequestStatus;
    note?: string;
    linkedAuditId?: string;
    assignToSelf?: boolean;
  },
): Promise<{ request: AssistanceRequest }> {
  return fetchJson<{ request: AssistanceRequest }>(
    `/api/assistance-requests/${encodeURIComponent(requestId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
}

export function analyzeVisionSnapshot(payload: {
  imageBase64: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  language: LanguageCode;
  profile: MobilityProfile;
  question?: string;
}): Promise<VisionAssistResponse> {
  return fetchJson<VisionAssistResponse>(
    '/api/vision-assist',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
}

export function getHealth(): Promise<{
  status: string;
  storageMode: string;
  configured: { geminiKey: boolean; mapsKey: boolean };
}> {
  return fetchJson('/api/health');
}

/* =====================================================================
 * Synthetic Demo Library (STRICTLY ISOLATED — NEVER REAL AUDITS)
 * ===================================================================== */

export function listSyntheticDemos(params?: {
  buildingType?: SyntheticBuildingType;
  q?: string;
}): Promise<{
  provenance: 'synthetic_demo';
  isSyntheticSimulation: true;
  notice: string;
  demos: SyntheticDemoMetadata[];
  total: number;
}> {
  const qs = new URLSearchParams();
  if (params?.buildingType) qs.set('buildingType', params.buildingType);
  if (params?.q) qs.set('q', params.q);
  const s = qs.toString();
  return fetchJson(`/api/synthetic-demos${s ? `?${s}` : ''}`);
}

export function matchSyntheticDemos(params: {
  category?: string;
  q?: string;
  limit?: number;
}): Promise<{
  provenance: 'synthetic_demo';
  isSyntheticSimulation: true;
  matches: SyntheticDemoMetadata[];
}> {
  const qs = new URLSearchParams();
  if (params.category) qs.set('category', params.category);
  if (params.q) qs.set('q', params.q);
  if (params.limit) qs.set('limit', String(params.limit));
  const s = qs.toString();
  return fetchJson(`/api/synthetic-demos/match${s ? `?${s}` : ''}`);
}

export function getSyntheticDemo(
  scenarioId: string,
  profile: MobilityProfile,
): Promise<SyntheticDemoEvaluationResponse> {
  const encoded = encodeURIComponent(encodeProfileQuery(profile));
  return fetchJson<SyntheticDemoEvaluationResponse>(
    `/api/synthetic-demos/${encodeURIComponent(scenarioId)}?profile=${encoded}`,
  );
}

export function simulateSyntheticReview(
  scenarioId: string,
  payload: {
    profile: MobilityProfile;
    overrides: Array<{
      findingId: string;
      verdict: ContributorVerdict;
      description?: string;
      severity?: number;
    }>;
  },
): Promise<SyntheticDemoEvaluationResponse> {
  return fetchJson<SyntheticDemoEvaluationResponse>(
    `/api/synthetic-demos/${encodeURIComponent(scenarioId)}/simulate-review`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
}
