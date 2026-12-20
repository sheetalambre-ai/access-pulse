import { z } from 'zod';
import {
  BARRIER_TYPES,
  CONFIDENCE_LEVELS,
  CONTRIBUTOR_VERDICTS,
  FRESHNESS_LABELS,
  INFORMATION_SOURCE_TYPES,
  POSITIVE_TYPES,
  PROFILE_PRESET_IDS,
  PULSE_STATUSES,
  REDUCED_MOTION_PREFS,
  REMEDIATION_STATUSES,
  TEXT_SCALE_LEVELS,
  VERIFICATION_STATUSES,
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
export const VerificationStatusSchema = z.enum(VERIFICATION_STATUSES);
export const FreshnessLabelSchema = z.enum(FRESHNESS_LABELS);

export const ProvenanceInformationItemSchema = z.object({
  id: z.string().min(1),
  sourceType: InformationSourceTypeSchema,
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
