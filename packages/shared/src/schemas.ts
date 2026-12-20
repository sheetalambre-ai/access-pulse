import { z } from 'zod';
import {
  BARRIER_TYPES,
  CONFIDENCE_LEVELS,
  CONTRIBUTOR_VERDICTS,
  EVIDENCE_PROVENANCE_CLASSES,
  FRESHNESS_LABELS,
  INFORMATION_SOURCE_TYPES,
  POSITIVE_TYPES,
  PROFILE_PRESET_IDS,
  PULSE_STATUSES,
  REDUCED_MOTION_PREFS,
  REMEDIATION_STATUSES,
  TEXT_SCALE_LEVELS,
  VERIFICATION_STATUSES,
  VISUAL_DISCOVERY_STATUSES,
  VISUAL_EVIDENCE_SOURCE_TYPES,
  VISION_FEATURE_CATEGORIES,
  DISCOVERY_CATEGORIES,
  ACCESSIBILITY_ATTRIBUTE_KEYS,
  ATTRIBUTE_MATCH_STATES,
  DISCOVERY_RESULT_CLASSIFICATIONS,
  ASSISTANCE_REQUEST_STATUSES,
  SYNTHETIC_BUILDING_TYPES,
} from './types.js';

export const MmSsSchema = z
  .string()
  .regex(/^\d{1,2}:[0-5]\d$/, 'Timestamp must be in MM:SS format');

export const SegmentLabelSchema = z.enum([
  'drop-off',
  'path',
  'approach',
  'entrance',
  'inside',
]);

export const MeasurementEstimateSchema = z.object({
  quantity: z.enum(['step_count', 'step_height_cm', 'ramp_slope', 'width_cm']),
  value: z.number().finite().min(0),
  basis: z.string().min(1),
});

export const GeminiFindingSchema = z.object({
  type: z.enum(BARRIER_TYPES),
  severity: z.number().int().min(1).max(5),
  start: MmSsSchema,
  end: MmSsSchema,
  description: z.string().min(3),
  estimate: MeasurementEstimateSchema.optional(),
  confidence: z.enum(CONFIDENCE_LEVELS),
  alternatives_seen: z.string().default(''),
});

export const GeminiPositiveSchema = z.object({
  type: z.enum(POSITIVE_TYPES),
  start: MmSsSchema,
  description: z.string().min(2),
});

export const GeminiSegmentSchema = z.object({
  label: SegmentLabelSchema,
  start: MmSsSchema,
  end: MmSsSchema,
});

/**
 * Exact structured output schema expected from Gemini video analysis (Blueprint p. 14).
 */
export const GeminiAnalysisOutputSchema = z.object({
  route_summary: z.string().min(5),
  segments: z.array(GeminiSegmentSchema).min(1),
  findings: z.array(GeminiFindingSchema),
  positives: z.array(GeminiPositiveSchema).default([]),
  unclear: z.array(z.string()).default([]),
});

export type GeminiAnalysisOutput = z.infer<typeof GeminiAnalysisOutputSchema>;

export const LanguageCodeSchema = z.enum(['en', 'hi', 'mr']);
export const ArrivalModeSchema = z.enum(['auto', 'cab', 'bus', 'metro', 'foot']);

export const MobilityThresholdsSchema = z.object({
  maxStepCount: z.number().int().min(0).max(20),
  maxStepHeightCm: z.number().min(0).max(40),
  canUseSteepRampAlone: z.boolean(),
  needsHandrails: z.boolean(),
  needsTactilePaving: z.boolean(),
  needsGoodLighting: z.boolean(),
  minWidthCm: z.number().min(50).max(200),
  maxWalkMeters: z.number().min(10).max(2000),
});

export const TextScaleLevelSchema = z.enum(TEXT_SCALE_LEVELS);
export const ReducedMotionPrefSchema = z.enum(REDUCED_MOTION_PREFS);

export const AccessibilityPreferencesSchema = z.object({
  lowVisionMode: z.boolean().default(false),
  textScale: TextScaleLevelSchema.default('default'),
  highContrast: z.boolean().default(false),
  strongFocus: z.boolean().default(false),
  largerControls: z.boolean().default(false),
  voiceFirstMode: z.boolean().default(false),
  screenReaderSupport: z.boolean().default(false),
  reducedMotion: ReducedMotionPrefSchema.default('system'),
  simplifiedInterface: z.boolean().default(false),
  captionsEnabled: z.boolean().default(true),
  showTranscriptHistory: z.boolean().default(false),
  visualAudioAlerts: z.boolean().default(false),
});

export const MobilityProfileSchema = z.object({
  uid: z.string().min(1).optional(),
  preset: z.enum(PROFILE_PRESET_IDS),
  thresholds: MobilityThresholdsSchema,
  language: LanguageCodeSchema.default('en'),
  speechRate: z.number().min(0.75).max(1.5).default(1.0),
  handsFree: z.boolean().default(false),
  accessibility: AccessibilityPreferencesSchema.optional(),
  updatedAt: z.string().optional(),
});

export const FindingReviewRequestSchema = z.object({
  verdict: z.enum(CONTRIBUTOR_VERDICTS).refine((v) => v !== 'pending', {
    message: 'Review verdict must be confirmed, rejected, or edited',
  }),
  description: z.string().min(3).optional(),
  severity: z.number().int().min(1).max(5).optional(),
  measuredValue: z.number().finite().min(0).optional(),
});

export const CreateAuditFieldsSchema = z.object({
  placeId: z.string().min(1),
  placeName: z.string().min(1),
  formattedAddress: z.string().optional(),
  entranceLabel: z.string().min(1),
  arrivalMode: ArrivalModeSchema.default('auto'),
  contributorUid: z.string().default('anonymous'),
});

export const LiveTokenRequestSchema = z.object({
  language: LanguageCodeSchema.default('en'),
  profile: MobilityProfileSchema,
  placeId: z.string().optional(),
});

export const SpeakRequestSchema = z.object({
  text: z.string().min(1).max(1000),
  language: LanguageCodeSchema.default('en'),
  speechRate: z.number().min(0.75).max(1.5).default(1.0),
});

export const GeoPointSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
});

export const PulseStatusSchema = z.enum(PULSE_STATUSES);
export const PulseReporterRoleSchema = z.enum(['community', 'contributor', 'institution']);

export const CreatePulseRequestSchema = z.object({
  status: PulseStatusSchema,
  note: z.string().trim().max(240).optional(),
});

export const RemediationStatusSchema = z.enum(REMEDIATION_STATUSES);

export const CreateRemediationRequestSchema = z.object({
  findingId: z.string().min(1),
  beforeAuditId: z.string().min(1),
  institutionNote: z.string().trim().max(500).optional(),
});

export const UpdateRemediationRequestSchema = z.object({
  status: RemediationStatusSchema,
  institutionNote: z.string().trim().max(500).optional(),
  afterAuditId: z.string().min(1).optional(),
});

export const DriverNoteMapSchema = z.object({
  en: z.string().trim().max(300).optional(),
  hi: z.string().trim().max(300).optional(),
  mr: z.string().trim().max(300).optional(),
});

export const EntranceUpdateRequestSchema = z.object({
  location: GeoPointSchema.optional(),
  dropOffPoint: GeoPointSchema.optional(),
  dropOffLandmark: z.string().trim().max(200).optional(),
  driverNote: DriverNoteMapSchema.optional(),
  entranceVerified: z.boolean().optional(),
});

export const InformationSourceTypeSchema = z.enum(INFORMATION_SOURCE_TYPES);
export const EvidenceProvenanceClassSchema = z.enum(EVIDENCE_PROVENANCE_CLASSES);
export const VerificationStatusSchema = z.enum(VERIFICATION_STATUSES);
export const FreshnessLabelSchema = z.enum(FRESHNESS_LABELS);

export const ProvenanceInformationItemSchema = z.object({
  id: z.string().min(1),
  sourceType: InformationSourceTypeSchema,
  provenanceClass: EvidenceProvenanceClassSchema.optional(),
  sourceName: z.string().min(1),
  summary: z.string().min(1),
  details: z.array(z.string()).optional(),
  observedAt: z.string().optional(),
  reviewedAt: z.string().optional(),
  reportedAt: z.string().optional(),
  retrievedAt: z.string().min(1),
  publishedAt: z.string().optional(),
  expiresAt: z.string().optional(),
  confidence: z.enum(CONFIDENCE_LEVELS),
  verificationStatus: VerificationStatusSchema,
  freshnessLabel: FreshnessLabelSchema,
  sourceUrl: z.string().optional(),
  conflictsWithVerified: z.boolean().optional(),
});

export const LatestAvailableInformationSchema = z.object({
  hasVerifiedAudit: z.boolean(),
  hasRecentPulse: z.boolean(),
  primarySourceType: z.union([InformationSourceTypeSchema, z.literal('unknown')]),
  headline: z.string().min(1),
  safetyNotice: z.string().min(1),
  freshnessSummary: z.string().min(1),
  conflictNotice: z.string().optional(),
  recommendedDropOffPoint: GeoPointSchema.optional(),
  dropOffSourceType: InformationSourceTypeSchema.optional(),
  businessStatus: z.string().optional(),
  openNow: z.boolean().optional(),
  items: z.array(ProvenanceInformationItemSchema),
  retrievedAt: z.string().min(1),
});

export const GoogleAccessibilityOptionsSchema = z.object({
  wheelchairAccessibleEntrance: z.boolean().optional(),
  wheelchairAccessibleParking: z.boolean().optional(),
  wheelchairAccessibleRestroom: z.boolean().optional(),
  wheelchairAccessibleSeating: z.boolean().optional(),
});

export const CreatePlacePulseRequestSchema = z.object({
  status: PulseStatusSchema,
  note: z.string().trim().max(240).optional(),
  place: z
    .object({
      name: z.string().trim().min(1).max(200),
      formattedAddress: z.string().trim().max(400).default(''),
      location: GeoPointSchema,
      category: z.string().trim().max(120).optional(),
      googleAccessibilityOptions: GoogleAccessibilityOptionsSchema.optional(),
    })
    .optional(),
});

export const VisualEvidenceSourceTypeSchema = z.enum(VISUAL_EVIDENCE_SOURCE_TYPES);
export const VisualDiscoveryStatusSchema = z.enum(VISUAL_DISCOVERY_STATUSES);
export const VisionFeatureCategorySchema = z.enum(VISION_FEATURE_CATEGORIES);

export const VisualEvidenceAttributionSchema = z.object({
  displayName: z.string().min(1),
  uri: z.string().optional(),
  photoUri: z.string().optional(),
});

export const VisualEvidenceProvenanceSchema = z.object({
  sourceType: VisualEvidenceSourceTypeSchema,
  provenanceClass: EvidenceProvenanceClassSchema.optional(),
  sourceName: z.string().min(1),
  sourceUrl: z.string().optional(),
  externalId: z.string().optional(),
  capturedAt: z.string().optional(),
  publishedAt: z.string().optional(),
  retrievedAt: z.string().min(1),
  attributions: z.array(VisualEvidenceAttributionSchema),
  verificationStatus: VerificationStatusSchema,
  limitations: z.array(z.string()),
});

export const StreetViewPointCheckSchema = z.object({
  label: z.string().min(1),
  requestedLocation: GeoPointSchema,
  status: z.enum(['available', 'no_coverage', 'api_not_enabled', 'error']),
  panoId: z.string().optional(),
  location: GeoPointSchema.optional(),
  imageryDate: z.string().optional(),
  isOutdated: z.boolean().optional(),
  monthsOld: z.number().nullable().optional(),
  copyright: z.string().optional(),
  provenance: VisualEvidenceProvenanceSchema,
});

export const PlacePhotoReferenceSchema = z.object({
  photoId: z.string().min(1),
  photoName: z.string().min(1),
  proxyUrl: z.string().min(1),
  widthPx: z.number().optional(),
  heightPx: z.number().optional(),
  googleMapsUri: z.string().optional(),
  flagContentUri: z.string().optional(),
  provenance: VisualEvidenceProvenanceSchema,
});

export const PublicVideoReferenceSchema = z.object({
  videoId: z.string().min(1),
  title: z.string().min(1),
  channelTitle: z.string().min(1),
  channelId: z.string().optional(),
  embedUrl: z.string().min(1),
  watchUrl: z.string().min(1),
  thumbnailUrl: z.string().optional(),
  publishedAt: z.string().optional(),
  descriptionSnippet: z.string().optional(),
  relevanceTier: z.enum(['entrance_focused', 'general_tour']).optional(),
  relevanceScore: z.number().optional(),
  relevanceReason: z.string().optional(),
  isOutdated: z.boolean().optional(),
  ageMonths: z.number().nullable().optional(),
  provenance: VisualEvidenceProvenanceSchema,
});

export const VisualDiscoveryPlacesInfoSchema = z.object({
  provenanceClass: z.enum(['GOOGLE_PLACES_INFORMATION', 'UNKNOWN']),
  accessibilityOptions: GoogleAccessibilityOptionsSchema,
  businessStatus: z.string().optional(),
  openNow: z.boolean().optional(),
  entranceCount: z.number().int().min(0),
  navigationPointCount: z.number().int().min(0),
  googleMapsUri: z.string().optional(),
  retrievedAt: z.string().min(1),
  limitations: z.array(z.string()),
});

export const VisualAccessDiscoveryResponseSchema = z.object({
  placeId: z.string().min(1),
  placeName: z.string().min(1),
  hasVerifiedAudit: z.boolean(),
  retrievedAt: z.string().min(1),
  safetyDisclaimer: z.string().min(1),
  placesInfo: VisualDiscoveryPlacesInfoSchema.optional(),
  streetView: z.object({
    status: VisualDiscoveryStatusSchema,
    note: z.string(),
    allowClientMapsFallback: z.boolean(),
    points: z.array(StreetViewPointCheckSchema),
  }),
  photos: z.object({
    status: VisualDiscoveryStatusSchema,
    note: z.string(),
    items: z.array(PlacePhotoReferenceSchema),
  }),
  publicVideos: z.object({
    status: VisualDiscoveryStatusSchema,
    note: z.string(),
    filteredOutCount: z.number().int().min(0).optional(),
    items: z.array(PublicVideoReferenceSchema),
  }),
  cameraAssist: z.object({
    available: z.boolean(),
    recommended: z.boolean(),
    note: z.string(),
    limitations: z.array(z.string()),
  }),
});

export const VisionAssistVisibleFeatureSchema = z.object({
  category: VisionFeatureCategorySchema,
  observation: z.string().min(1),
  isMeasurement: z.literal(false),
});

export const DiscoveryCategorySchema = z.enum(DISCOVERY_CATEGORIES);
export const AccessibilityAttributeKeySchema = z.enum(ACCESSIBILITY_ATTRIBUTE_KEYS);
export const AttributeMatchStateSchema = z.enum(ATTRIBUTE_MATCH_STATES);
export const DiscoveryResultClassificationSchema = z.enum(DISCOVERY_RESULT_CLASSIFICATIONS);
export const AssistanceRequestStatusSchema = z.enum(ASSISTANCE_REQUEST_STATUSES);

export const DiscoveryRequestSchema = z.object({
  query: z.string().trim().min(1).max(400),
  location: GeoPointSchema.optional(),
  locationLabel: z.string().trim().max(120).optional(),
  radiusMeters: z.number().int().min(500).max(25000).optional(),
  categoryOverride: DiscoveryCategorySchema.optional(),
  requiredAttributesOverride: z.array(AccessibilityAttributeKeySchema).max(10).optional(),
  openNowOnly: z.boolean().optional(),
  profile: MobilityProfileSchema.optional(),
  language: z.enum(['en', 'hi', 'mr']).optional(),
});

export const CreateAssistanceRequestSchema = z.object({
  placeId: z.string().trim().min(1).max(200),
  placeName: z.string().trim().min(1).max(200),
  placeAddress: z.string().trim().max(400).default(''),
  placeLocation: GeoPointSchema,
  profilePreset: z.enum(PROFILE_PRESET_IDS),
  category: DiscoveryCategorySchema.optional(),
  missingAttributes: z.array(AccessibilityAttributeKeySchema).min(1).max(10),
  customNote: z.string().trim().max(500).optional(),
  shareWithCommunity: z.boolean().default(true),
  consentGiven: z.literal(true),
  language: z.enum(['en', 'hi', 'mr']).optional(),
});

export const UpdateAssistanceRequestSchema = z.object({
  status: AssistanceRequestStatusSchema,
  note: z.string().trim().max(400).optional(),
  linkedAuditId: z.string().trim().max(120).optional(),
  assignToSelf: z.boolean().optional(),
});

export const SyntheticBuildingTypeSchema = z.enum(SYNTHETIC_BUILDING_TYPES);

export const SyntheticTimestampMarkerSchema = z.object({
  start: MmSsSchema,
  end: MmSsSchema,
  feature: z.string().min(1),
  description: z.string().min(1),
});

export const SimulateSyntheticReviewRequestSchema = z.object({
  profile: MobilityProfileSchema.optional(),
  overrides: z
    .array(
      z.object({
        findingId: z.string().min(1),
        verdict: z.enum(CONTRIBUTOR_VERDICTS),
        description: z.string().min(3).max(500).optional(),
        severity: z.number().int().min(1).max(5).optional(),
      }),
    )
    .default([]),
});
