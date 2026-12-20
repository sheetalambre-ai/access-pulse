import { describe, expect, it } from 'vitest';
import {
  GeminiAnalysisOutputSchema,
  PROFILE_PRESET_IDS,
  computeVerdict,
  createProfileFromPreset,
  formatFindingForScreenReader,
  normalizeRampSlopeDenominator,
  parseTimestampToSeconds,
  type Finding,
  type PositiveFeature,
  type RouteSegment,
} from '../src/index.js';

function makeFinding(overrides: Partial<Finding>): Finding {
  return {
    findingId: 'f1',
    auditId: 'a1',
    type: 'steps',
    severity: 5,
    start: '00:42',
    end: '00:48',
    startSeconds: 42,
    description: 'Three steps at the main gate with no ramp',
    confidence: 'high',
    alternativesSeen: '',
    guidelineClause: 'HG 2021 §4.2',
    contributorVerdict: 'confirmed',
    ...overrides,
  };
}

const LEVEL_ENTRY_POSITIVE: PositiveFeature = {
  type: 'level_entry',
  start: '00:25',
  description: 'Flush level entry through wide entrance doors',
};

const FULL_ROUTE_SEGMENTS: RouteSegment[] = [
  { label: 'drop-off', start: '00:00', end: '00:10' },
  { label: 'approach', start: '00:10', end: '00:22' },
  { label: 'entrance', start: '00:22', end: '00:35' },
];

describe('computeVerdict', () => {
  const now = new Date('2026-12-19T12:00:00Z');
  const recent = '2026-12-10T10:00:00Z';

  it('returns unknown when no audit data exists', () => {
    const res = computeVerdict([], createProfileFromPreset('manual_wheelchair'), { now });
    expect(res.status).toBe('unknown');
    expect(res.isStale).toBe(false);
  });

  it('returns unknown (NOT usable) when recorded audit has no positive route/entrance evidence', () => {
    // Blank/fake clip with recordedAt set, 0 findings, 0 positives
    expect(
      computeVerdict([], createProfileFromPreset('manual_wheelchair'), {
        recordedAt: recent,
        now,
      }).status,
    ).toBe('unknown');

    // Seating bench alone does not prove an accessible entrance
    expect(
      computeVerdict([], createProfileFromPreset('manual_wheelchair'), {
        recordedAt: recent,
        positives: [{ type: 'seating', start: '00:15', description: 'Bench near gate' }],
        now,
      }).status,
    ).toBe('unknown');

    // Video segments that never reach approach/entrance return unknown
    expect(
      computeVerdict([], createProfileFromPreset('manual_wheelchair'), {
        recordedAt: recent,
        positives: [LEVEL_ENTRY_POSITIVE],
        segments: [{ label: 'path', start: '00:00', end: '00:12' }],
        now,
      }).status,
    ).toBe('unknown');
  });

  it('marks 3 steps as not_usable for manual and power wheelchairs', () => {
    const findings = [
      makeFinding({
        type: 'steps',
        estimate: { quantity: 'step_count', value: 3, basis: 'counted visually' },
      }),
    ];
    expect(
      computeVerdict(findings, createProfileFromPreset('manual_wheelchair'), {
        recordedAt: recent,
        now,
      }).status,
    ).toBe('not_usable');
    expect(
      computeVerdict(findings, createProfileFromPreset('power_wheelchair'), {
        recordedAt: recent,
        now,
      }).status,
    ).toBe('not_usable');
  });

  it('does NOT allow an interior lift beyond steps or a blocked ramp to cancel entrance steps', () => {
    const entranceSteps = makeFinding({
      type: 'steps',
      start: '00:25',
      end: '00:30',
      startSeconds: 25,
      description: 'Three concrete steps at the entrance porch',
      estimate: { quantity: 'step_count', value: 3, basis: 'counted' },
    });

    // 1. Lift inside the lobby (beyond the steps) must NOT cancel entrance steps
    const withInteriorLift = computeVerdict(
      [entranceSteps],
      createProfileFromPreset('manual_wheelchair'),
      {
        recordedAt: recent,
        positives: [
          { type: 'lift', start: '00:50', description: 'Passenger lift inside the main lobby' },
        ],
        segments: [
          { label: 'approach', start: '00:00', end: '00:20' },
          { label: 'entrance', start: '00:20', end: '00:35' },
          { label: 'inside', start: '00:35', end: '00:55' },
        ],
        now,
      },
    );
    expect(withInteriorLift.status).toBe('not_usable');

    // 2. Ramp beside steps that is obstructed must NOT cancel entrance steps
    const blockedRampFinding = makeFinding({
      findingId: 'f_blocked_ramp',
      type: 'ramp_obstructed',
      severity: 3,
      start: '00:26',
      end: '00:30',
      startSeconds: 26,
      description: 'Scooters parked across the adjacent ramp',
    });
    const withBlockedRamp = computeVerdict(
      [entranceSteps, blockedRampFinding],
      createProfileFromPreset('walker_crutches'),
      {
        recordedAt: recent,
        positives: [
          { type: 'ramp', start: '00:26', description: 'Concrete ramp beside the steps' },
        ],
        now,
      },
    );
    expect(withBlockedRamp.status).toBe('not_usable');

    // 3. Genuine unobstructed ramp right beside the steps DOES bypass them
    const withValidBypass = computeVerdict(
      [
        makeFinding({
          type: 'steps',
          start: '00:25',
          end: '00:30',
          startSeconds: 25,
          description: 'Two porch steps with adjacent wheelchair ramp',
          alternativesSeen: 'Gentle ramp immediately beside the steps',
          estimate: { quantity: 'step_count', value: 2, basis: 'counted' },
        }),
      ],
      createProfileFromPreset('manual_wheelchair'),
      {
        recordedAt: recent,
        positives: [
          { type: 'ramp', start: '00:26', description: 'Gentle ramp beside the steps' },
        ],
        segments: FULL_ROUTE_SEGMENTS,
        now,
      },
    );
    expect(withValidBypass.status).toBe('usable');
  });

  it('enforces width_cm (72 cm gap blocks 90 cm wheelchair) and step_height_cm (18 cm kerb blocks 15 cm walker)', () => {
    // 72 cm gap/passage blocks manual_wheelchair (minWidthCm = 90)
    const gap72 = makeFinding({
      type: 'gap_or_grating',
      severity: 2,
      description: '72 cm clear gap between bollards',
      estimate: { quantity: 'width_cm', value: 72, basis: 'visual comparison' },
    });
    expect(
      computeVerdict([gap72], createProfileFromPreset('manual_wheelchair'), {
        recordedAt: recent,
        positives: [LEVEL_ENTRY_POSITIVE],
        now,
      }).status,
    ).toBe('not_usable');

    // 18 cm kerb blocks walker_crutches (maxStepHeightCm = 15)
    const kerb18 = makeFinding({
      type: 'kerb',
      severity: 2,
      description: '18 cm roadside kerb without flush cut',
      estimate: { quantity: 'step_height_cm', value: 18, basis: 'measured against wheel' },
    });
    expect(
      computeVerdict([kerb18], createProfileFromPreset('walker_crutches'), {
        recordedAt: recent,
        positives: [LEVEL_ENTRY_POSITIVE],
        now,
      }).status,
    ).toBe('not_usable');
  });

  it('enforces maxWalkMeters and AI confidence levels', () => {
    // Elderly profile maxWalkMeters = 50 -> 120 m walk without seating is not_usable
    const longWalk = computeVerdict([], createProfileFromPreset('elderly_fatigue'), {
      recordedAt: recent,
      positives: [LEVEL_ENTRY_POSITIVE],
      segments: FULL_ROUTE_SEGMENTS,
      walkDistanceMeters: 120,
      now,
    });
    expect(longWalk.status).toBe('not_usable');

    // Moderate walk exceedance (60 m > 50 m) with seating becomes usable_with_help
    const moderateWalk = computeVerdict([], createProfileFromPreset('elderly_fatigue'), {
      recordedAt: recent,
      positives: [
        LEVEL_ENTRY_POSITIVE,
        { type: 'seating', start: '00:15', description: 'Shaded bench' },
      ],
      segments: FULL_ROUTE_SEGMENTS,
      walkDistanceMeters: 60,
      now,
    });
    expect(moderateWalk.status).toBe('usable_with_help');

    // Low AI confidence on an otherwise informational finding downgrades usable -> usable_with_help
    const lowConfFinding = makeFinding({
      type: 'crowd',
      severity: 2,
      confidence: 'low',
      description: 'Possible obstruction in shadow near entrance',
    });
    const lowConfRes = computeVerdict(
      [lowConfFinding],
      createProfileFromPreset('manual_wheelchair'),
      {
        recordedAt: recent,
        positives: [LEVEL_ENTRY_POSITIVE],
        segments: FULL_ROUTE_SEGMENTS,
        now,
      },
    );
    expect(lowConfRes.status).toBe('usable_with_help');
    expect(lowConfRes.oneLineReason).toMatch(/low confidence/i);
  });

  it('marks 3 steps with no handrail as not_usable for walker_crutches', () => {
    const findings = [
      makeFinding({
        type: 'steps',
        estimate: { quantity: 'step_count', value: 3, basis: 'counted visually' },
      }),
      makeFinding({
        findingId: 'f2',
        type: 'no_handrail',
        severity: 4,
        description: 'No handrail beside the steps',
      }),
    ];
    expect(
      computeVerdict(findings, createProfileFromPreset('walker_crutches'), {
        recordedAt: recent,
        now,
      }).status,
    ).toBe('not_usable');
  });

  it('changes verdict cleanly when switching from wheelchair to low_vision / blind_cane', () => {
    const findings = [
      makeFinding({
        type: 'no_tactile',
        severity: 3,
        description: 'No tactile paving guiding to the entrance',
      }),
    ];
    expect(
      computeVerdict(findings, createProfileFromPreset('manual_wheelchair'), {
        recordedAt: recent,
        positives: [LEVEL_ENTRY_POSITIVE],
        segments: FULL_ROUTE_SEGMENTS,
        now,
      }).status,
    ).toBe('usable');
    expect(
      computeVerdict(findings, createProfileFromPreset('low_vision'), {
        recordedAt: recent,
        positives: [LEVEL_ENTRY_POSITIVE],
        segments: FULL_ROUTE_SEGMENTS,
        now,
      }).status,
    ).toBe('usable_with_help');
    expect(
      computeVerdict(findings, createProfileFromPreset('blind_cane'), {
        recordedAt: recent,
        positives: [LEVEL_ENTRY_POSITIVE],
        segments: FULL_ROUTE_SEGMENTS,
        now,
      }).status,
    ).toBe('usable_with_help');
  });

  it('ignores rejected findings during verdict computation (and requires positive evidence for usable)', () => {
    const findings = [
      makeFinding({
        type: 'steps',
        contributorVerdict: 'rejected',
      }),
    ];
    // Without positive entry evidence -> unknown (safe)
    expect(
      computeVerdict(findings, createProfileFromPreset('manual_wheelchair'), {
        recordedAt: recent,
        now,
      }).status,
    ).toBe('unknown');

    // With verified level_entry positive -> usable
    expect(
      computeVerdict(findings, createProfileFromPreset('manual_wheelchair'), {
        recordedAt: recent,
        positives: [LEVEL_ENTRY_POSITIVE],
        segments: FULL_ROUTE_SEGMENTS,
        now,
      }).status,
    ).toBe('usable');
  });

  it('normalizes ramp_slope safely so steep percentage slopes never invert into gentle ratios', () => {
    expect(normalizeRampSlopeDenominator(6, 'visual estimate 1:6 steep ramp')).toBe(6);
    expect(normalizeRampSlopeDenominator(12, 'gentle 1:12 ramp')).toBe(12);
    expect(normalizeRampSlopeDenominator(15, 'approx 15% gradient')).toBeCloseTo(6.7, 1);
    expect(normalizeRampSlopeDenominator(12, 'roughly 1:8 / 12% slope')).toBe(12);

    const steepRatio = makeFinding({
      type: 'steep_ramp',
      severity: 3,
      estimate: { quantity: 'ramp_slope', value: 6, basis: '1:6 steep concrete ramp' },
    });
    expect(
      computeVerdict([steepRatio], createProfileFromPreset('manual_wheelchair'), {
        recordedAt: recent,
        positives: [{ type: 'ramp', start: '00:25', description: 'Concrete ramp' }],
        segments: FULL_ROUTE_SEGMENTS,
        now,
      }).status,
    ).toBe('not_usable');

    const gentleRatio = makeFinding({
      type: 'steep_ramp',
      severity: 2,
      estimate: { quantity: 'ramp_slope', value: 12, basis: 'gentle 1:12 ramp' },
    });
    expect(
      computeVerdict([gentleRatio], createProfileFromPreset('manual_wheelchair'), {
        recordedAt: recent,
        positives: [{ type: 'ramp', start: '00:25', description: 'Concrete ramp' }],
        segments: FULL_ROUTE_SEGMENTS,
        now,
      }).status,
    ).toBe('usable_with_help');

    const legacyPercent = makeFinding({
      type: 'steep_ramp',
      severity: 3,
      estimate: { quantity: 'ramp_slope', value: 15, basis: 'approx 15% gradient' },
    });
    expect(
      computeVerdict([legacyPercent], createProfileFromPreset('manual_wheelchair'), {
        recordedAt: recent,
        positives: [{ type: 'ramp', start: '00:25', description: 'Concrete ramp' }],
        segments: FULL_ROUTE_SEGMENTS,
        now,
      }).status,
    ).toBe('not_usable');
  });

  it('evaluates steep_ramp differently for manual vs power wheelchair', () => {
    const findings = [
      makeFinding({
        type: 'steep_ramp',
        severity: 3,
        description: 'Ramp feels steep near the top landing',
      }),
    ];
    const rampPositive: PositiveFeature = {
      type: 'ramp',
      start: '00:25',
      description: 'Concrete ramp to entrance',
    };
    expect(
      computeVerdict(findings, createProfileFromPreset('manual_wheelchair'), {
        recordedAt: recent,
        positives: [rampPositive],
        segments: FULL_ROUTE_SEGMENTS,
        now,
      }).status,
    ).toBe('usable_with_help');
    expect(
      computeVerdict(findings, createProfileFromPreset('power_wheelchair'), {
        recordedAt: recent,
        positives: [rampPositive],
        segments: FULL_ROUTE_SEGMENTS,
        now,
      }).status,
    ).toBe('usable');
  });

  it('flags audits older than 90 days as stale', () => {
    const oldDate = '2026-08-01T10:00:00Z';
    const res = computeVerdict([], createProfileFromPreset('elderly_fatigue'), {
      recordedAt: oldDate,
      positives: [LEVEL_ENTRY_POSITIVE],
      segments: FULL_ROUTE_SEGMENTS,
      now,
    });
    expect(res.isStale).toBe(true);
    expect(res.daysSinceChecked).toBeGreaterThan(90);
  });

  it('works deterministically across all 6 presets when positive entry evidence exists', () => {
    for (const preset of PROFILE_PRESET_IDS) {
      const res = computeVerdict([], createProfileFromPreset(preset), {
        recordedAt: recent,
        positives: [LEVEL_ENTRY_POSITIVE],
        segments: FULL_ROUTE_SEGMENTS,
        now,
      });
      expect(res.status).toBe('usable');
    }
  });

  it('formats screen reader descriptions clearly', () => {
    const text = formatFindingForScreenReader(
      makeFinding({ description: 'three steps without handrail' }),
      'blocks',
      'Manual wheelchair',
    );
    expect(text).toBe('00:42, three steps without handrail, high confidence, blocks manual wheelchair');
  });
});

describe('GeminiAnalysisOutputSchema & helpers', () => {
  it('parses valid structured output', () => {
    const sample = {
      route_summary: 'Short path from auto drop-off to OPD ramp.',
      segments: [{ label: 'drop-off', start: '00:00', end: '00:12' }],
      findings: [
        {
          type: 'steps',
          severity: 5,
          start: '00:42',
          end: '00:48',
          description: 'Three concrete steps without a handrail.',
          estimate: { quantity: 'step_count', value: 3, basis: 'counted visually' },
          confidence: 'high',
          alternatives_seen: 'East side OPD ramp mentioned on sign',
        },
      ],
      positives: [{ type: 'seating', start: '00:15', description: 'Bench near security desk' }],
      unclear: ['Interior reception door width not visible'],
    };
    expect(GeminiAnalysisOutputSchema.safeParse(sample).success).toBe(true);
  });

  it('rejects invalid timestamp format', () => {
    const bad = {
      route_summary: 'Bad timestamp test.',
      segments: [{ label: 'drop-off', start: '0:99', end: '00:12' }],
      findings: [],
      positives: [],
      unclear: [],
    };
    expect(GeminiAnalysisOutputSchema.safeParse(bad).success).toBe(false);
    expect(parseTimestampToSeconds('01:30')).toBe(90);
  });
});
