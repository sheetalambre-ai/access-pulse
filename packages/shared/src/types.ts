export type LanguageCode = 'en' | 'hi' | 'mr';

export type ArrivalMode = 'auto' | 'cab' | 'bus' | 'metro' | 'foot';

export type SegmentLabel = 'drop-off' | 'path' | 'approach' | 'entrance' | 'inside';

export const BARRIER_TYPES = [
  'steps',
  'kerb',
  'steep_ramp',
  'ramp_obstructed',
  'no_handrail',
  'surface_broken',
  'open_drain',
  'gap_or_grating',
  'narrow_passage',
  'door_heavy_or_narrow',
  'no_tactile',
  'poor_lighting',
  'vehicle_obstruction',
  'crowd',
  'other',
] as const;

export type BarrierType = (typeof BARRIER_TYPES)[number];

export const POSITIVE_TYPES = [
  'ramp',
  'handrail',
  'tactile',
  'lift',
  'level_entry',
  'seating',
] as const;

export type PositiveType = (typeof POSITIVE_TYPES)[number];

export const CONFIDENCE_LEVELS = ['low', 'medium', 'high'] as const;
export type ConfidenceLevel = (typeof CONFIDENCE_LEVELS)[number];

export const CONTRIBUTOR_VERDICTS = ['pending', 'confirmed', 'rejected', 'edited'] as const;
export type ContributorVerdict = (typeof CONTRIBUTOR_VERDICTS)[number];

export const AUDIT_STATUSES = ['analyzing', 'draft', 'confirmed', 'failed'] as const;
export type AuditStatus = (typeof AUDIT_STATUSES)[number];

export type VerdictStatus = 'usable' | 'usable_with_help' | 'not_usable' | 'unknown';

export const PROFILE_PRESET_IDS = [
  'manual_wheelchair',
  'power_wheelchair',
  'walker_crutches',
  'low_vision',
  'blind_cane',
  'elderly_fatigue',
] as const;

export type ProfilePresetId = (typeof PROFILE_PRESET_IDS)[number];

export type EstimateQuantity = 'step_count' | 'step_height_cm' | 'ramp_slope' | 'width_cm';

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface GoogleAccessibilityOptions {
  wheelchairAccessibleEntrance?: boolean;
  wheelchairAccessibleParking?: boolean;
  wheelchairAccessibleRestroom?: boolean;
  wheelchairAccessibleSeating?: boolean;
}

export interface Place {
  placeId: string;
  name: string;
  formattedAddress: string;
  location: GeoPoint;
  googleAccessibilityOptions: GoogleAccessibilityOptions;
  category?: string;
  hasVerifiedAudit?: boolean;
  verifiedEntranceCount?: number;
  updatedAt: string;
}

export interface Entrance {
  entranceId: string;
  placeId: string;
  label: string;
  arrivalMode: ArrivalMode;
  location?: GeoPoint;
  dropOffPoint?: GeoPoint;
  dropOffLandmark?: string;
  driverNote?: Partial<Record<LanguageCode, string>>;
  entranceVerified?: boolean;
  latestAuditId?: string;
  latestConfirmedAt?: string;
}

export const PULSE_STATUSES = [
  'clear',
  'blocked_temporarily',
  'hazard_new',
  'lift_out',
] as const;
export type PulseStatus = (typeof PULSE_STATUSES)[number];

export type PulseReporterRole = 'community' | 'contributor' | 'institution';

export interface AccessPulseCheckIn {
  pulseId: string;
  placeId: string;
  entranceId: string;
  status: PulseStatus;
  note?: string;
  reporterUid?: string;
  reporterRole: PulseReporterRole;
  createdAt: string;
  expiresAt: string;
}

export interface LivePulseSummary {
  activeCount: number;
  consensusStatus: PulseStatus | null;
  latestNote?: string;
  latestReportedAt?: string;
  counts: Record<PulseStatus, number>;
}

export const REMEDIATION_STATUSES = [
  'open',
  'in_progress',
  'verification_submitted',
  'verified_fixed',
] as const;
export type RemediationStatus = (typeof REMEDIATION_STATUSES)[number];

export interface RemediationCase {
  remediationId: string;
  placeId: string;
  entranceId: string;
  findingId: string;
  beforeAuditId: string;
  beforeFramePath?: string;
  beforeFrameUrl?: string;
  status: RemediationStatus;
  institutionNote?: string;
  afterAuditId?: string;
  afterFramePath?: string;
  afterFrameUrl?: string;
  updatedByUid?: string;
  verifiedByUid?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RouteSegment {
  label: SegmentLabel;
  start: string;
  end: string;
}

export interface MeasurementEstimate {
  quantity: EstimateQuantity;
  value: number;
  basis: string;
  isMeasured?: boolean;
}

export interface Finding {
  findingId: string;
  auditId: string;
  type: BarrierType;
  severity: 1 | 2 | 3 | 4 | 5;
  start: string;
  end: string;
  startSeconds: number;
  framePath?: string;
  description: string;
  estimate?: MeasurementEstimate;
  confidence: ConfidenceLevel;
  alternativesSeen: string;
  guidelineClause: string;
  contributorVerdict: ContributorVerdict;
}

export interface PositiveFeature {
  type: PositiveType;
  start: string;
  description: string;
}

export interface Audit {
  auditId: string;
  placeId: string;
  entranceId: string;
  contributorUid: string;
  recordedAt: string;
  videoPath?: string;
  modelId: string;
  status: AuditStatus;
  progressStage?: string;
  errorMessage?: string;
  routeSummary: string;
  segments: RouteSegment[];
  positives: PositiveFeature[];
  unclear: string[];
  voiceNoteTranscript?: string;
  createdAt: string;
}

export interface MobilityThresholds {
  maxStepCount: number;
  maxStepHeightCm: number;
  canUseSteepRampAlone: boolean;
  needsHandrails: boolean;
  needsTactilePaving: boolean;
  needsGoodLighting: boolean;
  minWidthCm: number;
  maxWalkMeters: number;
}

export const TEXT_SCALE_LEVELS = ['default', 'large', 'xlarge', 'xxlarge'] as const;
export type TextScaleLevel = (typeof TEXT_SCALE_LEVELS)[number];

export const REDUCED_MOTION_PREFS = ['system', 'reduce', 'allow'] as const;
export type ReducedMotionPref = (typeof REDUCED_MOTION_PREFS)[number];

export interface AccessibilityPreferences {
  lowVisionMode: boolean;
  textScale: TextScaleLevel;
  highContrast: boolean;
  strongFocus: boolean;
  largerControls: boolean;
  voiceFirstMode: boolean;
  screenReaderSupport: boolean;
  reducedMotion: ReducedMotionPref;
  simplifiedInterface: boolean;
  captionsEnabled: boolean;
  showTranscriptHistory: boolean;
  visualAudioAlerts: boolean;
}

export const DEFAULT_ACCESSIBILITY_PREFERENCES: AccessibilityPreferences = {
  lowVisionMode: false,
  textScale: 'default',
  highContrast: false,
  strongFocus: false,
  largerControls: false,
  voiceFirstMode: false,
  screenReaderSupport: false,
  reducedMotion: 'system',
  simplifiedInterface: false,
  captionsEnabled: true,
  showTranscriptHistory: false,
  visualAudioAlerts: false,
};

export interface MobilityProfile {
  uid?: string;
  preset: ProfilePresetId;
  thresholds: MobilityThresholds;
  language: LanguageCode;
  speechRate: number;
  handsFree: boolean;
  accessibility?: AccessibilityPreferences;
  updatedAt?: string;
}

export type FindingImpact = 'blocks' | 'caution' | 'informational';

export interface DecidingFinding {
  findingId: string;
  type: BarrierType;
  start: string;
  startSeconds: number;
  severity: 1 | 2 | 3 | 4 | 5;
  description: string;
  impact: FindingImpact;
  reason: string;
  confidence: ConfidenceLevel;
}

export interface VerdictResult {
  status: VerdictStatus;
  oneLineReason: string;
  decidingFindings: DecidingFinding[];
  isStale: boolean;
  daysSinceChecked: number | null;
  checkedAt: string | null;
}

export interface EntranceSummaryCard {
  entrance: Entrance;
  verdict: VerdictResult;
  findingCount: number;
  positiveCount: number;
  topFindings: DecidingFinding[];
  auditId?: string;
  recordedAt?: string;
  hasVideo: boolean;
  livePulse?: LivePulseSummary;
}

export const INFORMATION_SOURCE_TYPES = [
  'verified_audit',
  'community_pulse',
  'google_places',
  'public_web',
] as const;
export type InformationSourceType = (typeof INFORMATION_SOURCE_TYPES)[number];

export const EVIDENCE_PROVENANCE_CLASSES = [
  'VERIFIED_ACCESSPULSE_AUDIT',
  'GOOGLE_PLACES_INFORMATION',
  'STREET_VIEW_IMAGERY',
  'EXTERNAL_YOUTUBE_VIDEO',
  'COMMUNITY_REPORT',
  'SYNTHETIC_DEMO',
  'UNKNOWN',
] as const;
export type EvidenceProvenanceClass = (typeof EVIDENCE_PROVENANCE_CLASSES)[number];

export const VERIFICATION_STATUSES = [
  'verified',
  'community_reported',
  'external_unverified',
  'unknown',
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const FRESHNESS_LABELS = [
  'recently_reported',
  'older_information',
  'no_recent_updates',
  'retrieved_now',
  'unavailable',
] as const;
export type FreshnessLabel = (typeof FRESHNESS_LABELS)[number];

export interface GooglePlaceEntrance {
  location: GeoPoint;
  buildingId?: string;
}

export interface GooglePlaceNavigationPoint {
  location: GeoPoint;
  restrictedTravelModes?: string[];
}

export interface GooglePlaceSupplement {
  businessStatus?: string;
  openNow?: boolean;
  weekdayDescriptions?: string[];
  entrances?: GooglePlaceEntrance[];
  navigationPoints?: GooglePlaceNavigationPoint[];
  googleMapsUri?: string;
  retrievedAt: string;
}

export interface ProvenanceInformationItem {
  id: string;
  sourceType: InformationSourceType;
  provenanceClass?: EvidenceProvenanceClass;
  sourceName: string;
  summary: string;
  details?: string[];
  observedAt?: string;
  reviewedAt?: string;
  reportedAt?: string;
  retrievedAt: string;
  publishedAt?: string;
  expiresAt?: string;
  confidence: ConfidenceLevel;
  verificationStatus: VerificationStatus;
  freshnessLabel: FreshnessLabel;
  sourceUrl?: string;
  conflictsWithVerified?: boolean;
}

export interface LatestAvailableInformation {
  hasVerifiedAudit: boolean;
  hasRecentPulse: boolean;
  primarySourceType: InformationSourceType | 'unknown';
  headline: string;
  safetyNotice: string;
  freshnessSummary: string;
  conflictNotice?: string;
  recommendedDropOffPoint?: GeoPoint;
  dropOffSourceType?: InformationSourceType;
  businessStatus?: string;
  openNow?: boolean;
  items: ProvenanceInformationItem[];
  retrievedAt: string;
}

export interface PlaceSummaryResponse {
  place: Place;
  profile: MobilityProfile;
  overallVerdict: VerdictResult;
  bestEntranceId: string | null;
  entrances: EntranceSummaryCard[];
  googleMapsBaseline: GoogleAccessibilityOptions;
  latestInfo?: LatestAvailableInformation;
}

export interface EnrichedFinding extends Finding {
  frameUrl?: string;
  impactOnProfile: FindingImpact;
  impactReason: string;
  screenReaderText: string;
  guidelineTitle: string;
  guidelinePriority: 'P0' | 'P1' | 'P2';
}

export interface EntranceDetailResponse {
  place: Place;
  entrance: Entrance;
  audit: Audit | null;
  videoUrl?: string;
  findings: EnrichedFinding[];
  positives: PositiveFeature[];
  unclear: string[];
  verdict: VerdictResult;
  livePulse?: LivePulseSummary;
  latestInfo?: LatestAvailableInformation;
}

export interface GuidelineReference {
  clause: string;
  title: string;
  priority: 'P0' | 'P1' | 'P2';
  remediation: string;
  standard: string;
}

export interface PriorityFixItem {
  findingId: string;
  type: BarrierType;
  priority: 'P0' | 'P1' | 'P2';
  severity: 1 | 2 | 3 | 4 | 5;
  start: string;
  description: string;
  frameUrl?: string;
  guideline: GuidelineReference;
  recommendedAction: string;
}

export interface InstitutionReport {
  audit: Audit;
  place: Place;
  entrance: Entrance;
  summary: string;
  findingsWithFrames: Array<Finding & { frameUrl?: string; guideline: GuidelineReference }>;
  fixList: PriorityFixItem[];
  sugamyaBharatPayload: {
    placeName: string;
    address: string;
    entranceLabel: string;
    recordedAt: string;
    issueCount: number;
    portalUrl: string;
    summaryText: string;
  };
  shareUrl: string;
  remediations?: RemediationCase[];
}

export interface ApiErrorResponse {
  error: string;
  code: string;
  details?: unknown;
}

/* =====================================================================
 * Actionable Ask Mobility Companion Contracts
 * ===================================================================== */

export const ASK_INTENTS = [
  'accessibility_check',
  'directions_dropoff',
  'entrance_selection',
  'travel_planning',
  'live_status',
  'facility_questions',
] as const;
export type AskIntent = (typeof ASK_INTENTS)[number];

export const ASK_DATA_COVERAGES = [
  'verified',
  'stale_verified',
  'incomplete_verified',
  'community_only',
  'external_only',
  'unavailable',
] as const;
export type AskDataCoverage = (typeof ASK_DATA_COVERAGES)[number];

export type PossibleAccessPointKind =
  | 'verified_entrance'
  | 'google_entrance'
  | 'google_dropoff'
  | 'building_pin';

export interface PossibleAccessPoint {
  id: string;
  label: string;
  kind: PossibleAccessPointKind;
  location: GeoPoint;
  verified: boolean;
  verdictStatus?: VerdictStatus;
  note: string;
  sourceType: InformationSourceType | 'unknown';
}

export interface AskFacilityQuestion {
  id: string;
  question: string;
  reason: string;
}

export type DriverPinProvenance =
  | 'verified_dropoff'
  | 'google_places_unverified'
  | 'building_pin_unverified';

export interface AskDriverBrief {
  en: string;
  hi: string;
  mr: string;
  pinProvenance: DriverPinProvenance;
  directionsUrl: string;
  targetPoint: GeoPoint;
}

export type AskCompanionActionId =
  | 'show_map'
  | 'driver_handoff'
  | 'facility_questions'
  | 'latest_info'
  | 'report_pulse'
  | 'open_evidence'
  | 'open_place'
  | 'contribute_video';

export interface AskCompanionAction {
  id: AskCompanionActionId;
  label: string;
  emphasis: 'primary' | 'secondary' | 'optional';
}

export interface AskCompanionPayload {
  intent: AskIntent;
  dataCoverage: AskDataCoverage;
  effectiveProfilePreset: ProfilePresetId;
  detectedDestinationQuery?: string;
  place?: Place;
  overallVerdict?: VerdictResult;
  bestEntranceId?: string | null;
  entrances: EntranceSummaryCard[];
  possiblePoints: PossibleAccessPoint[];
  knownFacts: string[];
  unknownItems: string[];
  safetyDisclaimer: string;
  facilityQuestions: AskFacilityQuestion[];
  driverBrief?: AskDriverBrief;
  latestInfo?: LatestAvailableInformation;
  suggestedActions: AskCompanionAction[];
}

/* =====================================================================
 * Visual Access Discovery — External Visual Evidence Contracts
 * ===================================================================== */

export const VISUAL_EVIDENCE_SOURCE_TYPES = [
  'google_street_view',
  'google_places_photo',
  'youtube_public_video',
  'user_camera_assist',
] as const;
export type VisualEvidenceSourceType = (typeof VISUAL_EVIDENCE_SOURCE_TYPES)[number];

export const VISUAL_DISCOVERY_STATUSES = [
  'available',
  'no_coverage',
  'unavailable',
  'error',
] as const;
export type VisualDiscoveryStatus = (typeof VISUAL_DISCOVERY_STATUSES)[number];

export const VISION_FEATURE_CATEGORIES = [
  'steps',
  'kerb',
  'ramp',
  'obstruction',
  'doorway',
  'surface',
  'lighting',
  'other',
] as const;
export type VisionFeatureCategory = (typeof VISION_FEATURE_CATEGORIES)[number];

export interface VisualEvidenceAttribution {
  displayName: string;
  uri?: string;
  photoUri?: string;
}

export interface VisualEvidenceProvenance {
  sourceType: VisualEvidenceSourceType;
  provenanceClass?: EvidenceProvenanceClass;
  sourceName: string;
  sourceUrl?: string;
  externalId?: string;
  capturedAt?: string;
  publishedAt?: string;
  retrievedAt: string;
  attributions: VisualEvidenceAttribution[];
  verificationStatus: VerificationStatus;
  limitations: string[];
}

export interface StreetViewPointCheck {
  label: string;
  requestedLocation: GeoPoint;
  status: 'available' | 'no_coverage' | 'api_not_enabled' | 'error';
  panoId?: string;
  location?: GeoPoint;
  imageryDate?: string;
  isOutdated?: boolean;
  monthsOld?: number | null;
  copyright?: string;
  provenance: VisualEvidenceProvenance;
}

export interface PlacePhotoReference {
  photoId: string;
  photoName: string;
  proxyUrl: string;
  widthPx?: number;
  heightPx?: number;
  googleMapsUri?: string;
  flagContentUri?: string;
  provenance: VisualEvidenceProvenance;
}

export interface PublicVideoReference {
  videoId: string;
  title: string;
  channelTitle: string;
  channelId?: string;
  embedUrl: string;
  watchUrl: string;
  thumbnailUrl?: string;
  publishedAt?: string;
  descriptionSnippet?: string;
  relevanceTier?: 'entrance_focused' | 'general_tour';
  relevanceScore?: number;
  relevanceReason?: string;
  isOutdated?: boolean;
  ageMonths?: number | null;
  provenance: VisualEvidenceProvenance;
}

export interface VisualDiscoveryPlacesInfo {
  provenanceClass: 'GOOGLE_PLACES_INFORMATION' | 'UNKNOWN';
  accessibilityOptions: GoogleAccessibilityOptions;
  businessStatus?: string;
  openNow?: boolean;
  entranceCount: number;
  navigationPointCount: number;
  googleMapsUri?: string;
  retrievedAt: string;
  limitations: string[];
}

export interface VisualAccessDiscoveryResponse {
  placeId: string;
  placeName: string;
  hasVerifiedAudit: boolean;
  retrievedAt: string;
  safetyDisclaimer: string;
  placesInfo?: VisualDiscoveryPlacesInfo;
  streetView: {
    status: VisualDiscoveryStatus;
    note: string;
    allowClientMapsFallback: boolean;
    points: StreetViewPointCheck[];
  };
  photos: {
    status: VisualDiscoveryStatus;
    note: string;
    items: PlacePhotoReference[];
  };
  publicVideos: {
    status: VisualDiscoveryStatus;
    note: string;
    filteredOutCount?: number;
    items: PublicVideoReference[];
  };
  cameraAssist: {
    available: boolean;
    recommended: boolean;
    note: string;
    limitations: string[];
  };
}

export interface VisionAssistVisibleFeature {
  category: VisionFeatureCategory;
  observation: string;
  isMeasurement: false;
}

export interface VisionAssistResponse {
  answerText: string;
  detectedHazards: string[];
  modelId: string;
  visibleFeatures?: VisionAssistVisibleFeature[];
  observations?: string[];
  limitations?: string[];
  provenance?: VisualEvidenceProvenance;
}

/* =====================================================================
 * Scenario-Based Accessible Place Discovery & Assistance Requests
 * ===================================================================== */

export const DISCOVERY_CATEGORIES = [
  'hospital',
  'bank',
  'restaurant',
  'food_court',
  'mall',
  'railway_station',
  'metro_station',
  'government_office',
  'pharmacy',
  'public_building',
  'cafe',
  'atm',
  'other',
] as const;
export type DiscoveryCategory = (typeof DISCOVERY_CATEGORIES)[number];

export const ACCESSIBILITY_ATTRIBUTE_KEYS = [
  'step_free_entrance',
  'accessible_parking',
  'accessible_restroom',
  'accessible_seating',
  'lift_elevator',
  'wide_doorway',
  'handrails',
  'tactile_paving',
  'good_lighting',
  'ramp_access',
] as const;
export type AccessibilityAttributeKey = (typeof ACCESSIBILITY_ATTRIBUTE_KEYS)[number];

export const ATTRIBUTE_MATCH_STATES = [
  'confirmed_present',
  'confirmed_absent',
  'unknown',
  'conflicting_or_outdated',
] as const;
export type AttributeMatchState = (typeof ATTRIBUTE_MATCH_STATES)[number];

export const DISCOVERY_RESULT_CLASSIFICATIONS = [
  'confirmed_match',
  'partial_match',
  'unknown',
  'known_barrier',
] as const;
export type DiscoveryResultClassification = (typeof DISCOVERY_RESULT_CLASSIFICATIONS)[number];

export const ASSISTANCE_REQUEST_STATUSES = [
  'requested',
  'assigned',
  'evidence_submitted',
  'reviewed',
  'resolved',
] as const;
export type AssistanceRequestStatus = (typeof ASSISTANCE_REQUEST_STATUSES)[number];

export interface AttributeEvaluation {
  key: AccessibilityAttributeKey;
  label: string;
  required: boolean;
  state: AttributeMatchState;
  sourceType: InformationSourceType | 'unknown';
  sourceName: string;
  observedAt?: string;
  retrievedAt: string;
  explanation: string;
}

export interface ParsedDiscoveryScenario {
  rawQuery: string;
  category: DiscoveryCategory;
  categoryLabel: string;
  googleIncludedTypes: string[];
  profilePreset: ProfilePresetId;
  profileExplicitlySpecified: boolean;
  requiredAttributes: AccessibilityAttributeKey[];
  radiusMeters: number;
  locationQuery?: string;
  openNowOnly?: boolean;
  parserSource: 'gemini' | 'deterministic';
  notes?: string[];
}

export interface DiscoveryPlaceResult {
  place: Place;
  distanceMeters: number | null;
  classification: DiscoveryResultClassification;
  matchScore: number;
  evidenceCompletenessScore: number;
  explanation: string;
  matchingAttributes: AttributeEvaluation[];
  missingOrUnverifiedAttributes: AttributeEvaluation[];
  conflictingOrBarrierAttributes: AttributeEvaluation[];
  allAttributes: AttributeEvaluation[];
  overallVerdict?: VerdictResult;
  bestEntranceId?: string | null;
  possibleEntrances: PossibleAccessPoint[];
  livePulseSummary?: {
    activeCount: number;
    consensusStatus: PulseStatus | null;
    latestCreatedAt?: string;
  };
  contact?: {
    phoneNumber?: string;
    websiteUri?: string;
    googleMapsUri?: string;
    openNow?: boolean;
    weekdayDescriptions?: string[];
  };
  photoPreview?: {
    proxyUrl: string;
    attributionDisplayName: string;
    attributionUri?: string;
  };
  evidenceTimestamps: {
    verifiedAuditAt?: string;
    latestPulseAt?: string;
    googleRetrievedAt: string;
  };
}

export interface ScenarioDiscoveryResponse {
  scenario: ParsedDiscoveryScenario;
  searchCenter: GeoPoint;
  searchCenterLabel: string;
  totalCandidates: number;
  confirmedCount: number;
  partialCount: number;
  unknownCount: number;
  knownBarrierCount: number;
  results: DiscoveryPlaceResult[];
  safetyDisclaimer: string;
  retrievedAt: string;
  assistanceRecommended: boolean;
}

export interface AssistanceRequestHistoryEntry {
  status: AssistanceRequestStatus;
  changedAt: string;
  actorUid?: string;
  actorName?: string;
  note?: string;
}

export interface AssistanceRequest {
  requestId: string;
  placeId: string;
  placeName: string;
  placeAddress: string;
  placeLocation: GeoPoint;
  requesterUid?: string;
  requesterName?: string;
  profilePreset: ProfilePresetId;
  category?: DiscoveryCategory;
  missingAttributes: AccessibilityAttributeKey[];
  customNote?: string;
  facilityEnquiryDraft: string;
  shareWithCommunity: boolean;
  consentGiven: boolean;
  consentTimestamp: string;
  status: AssistanceRequestStatus;
  assignedToUid?: string;
  assignedToName?: string;
  linkedAuditId?: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  history: AssistanceRequestHistoryEntry[];
}

/* =====================================================================
 * Synthetic Demo Library (STRICTLY ISOLATED — NEVER REAL AUDITS)
 * ===================================================================== */

export const SYNTHETIC_BUILDING_TYPES = [
  'hospital',
  'mall',
  'public_office',
  'railway_station',
  'metro_station',
  'college',
  'garden',
  'temple',
  'shopping_complex',
  'public_building',
] as const;
export type SyntheticBuildingType = (typeof SYNTHETIC_BUILDING_TYPES)[number];

export interface SyntheticTimestampMarker {
  start: string;
  end: string;
  feature: string;
  description: string;
}

export interface SyntheticObservation extends Finding {
  provenance: 'synthetic_demo';
  frameUrl: string;
}

export interface SyntheticDemoMetadata {
  scenarioId: string;
  provenance: 'synthetic_demo';
  isSyntheticSimulation: true;
  buildingType: SyntheticBuildingType;
  buildingTypeLabel: string;
  fictionalPlaceTitle: string;
  intendedVisualConditions: string;
  durationSeconds: number;
  videoFilename: string;
  videoUrl: string;
  thumbnailUrl: string;
  routeSummary: string;
  timestamps: SyntheticTimestampMarker[];
  expectedObservations: SyntheticObservation[];
  positives: PositiveType[];
  unobservableProperties: string[];
  matchCategories: string[];
  matchKeywords: string[];
}

export interface SyntheticDemoEvaluationResponse {
  scenario: SyntheticDemoMetadata;
  profile: MobilityProfile;
  observations: SyntheticObservation[];
  verdict: VerdictResult;
  provenance: 'synthetic_demo';
  canPublishToRealAudits: false;
}
