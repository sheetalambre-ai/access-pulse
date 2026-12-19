import { describe, expect, it } from 'vitest';
import {
  GeminiAnalysisOutputSchema,
  PROFILE_PRESET_IDS,
  computeVerdict,
  createProfileFromPreset,
  formatFindingForScreenReader,
  parseTimestampToSeconds,
  type Finding,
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

describe('computeVerdict', () => {
  const now = new Date('2026-12-19T12:00:00Z');
  const recent = '2026-12-10T10:00:00Z';

  it('returns unknown when no audit data exists', () => {
    const res = computeVerdict([], createProfileFromPreset('manual_wheelchair'), { now });
    expect(res.status).toBe('unknown');
    expect(res.isStale).toBe(false);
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
        now,
      }).status,
    ).toBe('usable');
    expect(
      computeVerdict(findings, createProfileFromPreset('low_vision'), {
        recordedAt: recent,
        now,
      }).status,
    ).toBe('usable_with_help');
    expect(
      computeVerdict(findings, createProfileFromPreset('blind_cane'), {
        recordedAt: recent,
        now,
      }).status,
    ).toBe('usable_with_help');
  });

  it('ignores rejected findings during verdict computation', () => {
    const findings = [
      makeFinding({
        type: 'steps',
        contributorVerdict: 'rejected',
      }),
    ];
    const res = computeVerdict(findings, createProfileFromPreset('manual_wheelchair'), {
      recordedAt: recent,
      now,
    });
    expect(res.status).toBe('usable');
  });

  it('evaluates steep_ramp differently for manual vs power wheelchair', () => {
    const findings = [
      makeFinding({
        type: 'steep_ramp',
        severity: 3,
        description: 'Ramp feels steep near the top landing',
      }),
    ];
    expect(
      computeVerdict(findings, createProfileFromPreset('manual_wheelchair'), {
        recordedAt: recent,
        now,
      }).status,
    ).toBe('usable_with_help');
    expect(
      computeVerdict(findings, createProfileFromPreset('power_wheelchair'), {
        recordedAt: recent,
        now,
      }).status,
    ).toBe('usable');
  });

  it('flags audits older than 90 days as stale', () => {
    const oldDate = '2026-08-01T10:00:00Z';
    const res = computeVerdict([], createProfileFromPreset('elderly_fatigue'), {
      recordedAt: oldDate,
      now,
    });
    expect(res.isStale).toBe(true);
    expect(res.daysSinceChecked).toBeGreaterThan(90);
  });

  it('works deterministically across all 6 presets', () => {
    for (const preset of PROFILE_PRESET_IDS) {
      const res = computeVerdict([], createProfileFromPreset(preset), {
        recordedAt: recent,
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
