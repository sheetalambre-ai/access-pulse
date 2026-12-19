import type { BarrierType, GuidelineReference } from './types.js';

const STANDARD = 'Harmonised Guidelines and Space Standards for Universal Accessibility in India 2021';

export const HARMONISED_GUIDELINES: Record<BarrierType, GuidelineReference> = {
  steps: {
    clause: 'HG 2021 §4.2 / §4.3',
    title: 'Accessible Entrance & Step-Free Access',
    priority: 'P0',
    remediation: 'Provide an accessible ramp (max 1:12 gradient) or platform lift alongside the stepped entrance.',
    standard: STANDARD,
  },
  kerb: {
    clause: 'HG 2021 §3.4.3',
    title: 'Kerb Ramps at Drop-Off & Crossings',
    priority: 'P0',
    remediation: 'Install a flush dropped kerb ramp (min 1200 mm wide) with tactile warning tiles.',
    standard: STANDARD,
  },
  steep_ramp: {
    clause: 'HG 2021 §4.4',
    title: 'Ramp Gradient & Landings',
    priority: 'P1',
    remediation: 'Re-grade ramp to 1:12 or gentler with level landings every 9 m and double-height handrails.',
    standard: STANDARD,
  },
  ramp_obstructed: {
    clause: 'HG 2021 §4.4.1',
    title: 'Unobstructed Ramp Approach',
    priority: 'P0',
    remediation: 'Clear parked vehicles, chains, or storage blocking the ramp and add no-parking signage.',
    standard: STANDARD,
  },
  no_handrail: {
    clause: 'HG 2021 §4.5',
    title: 'Handrails on Steps and Ramps',
    priority: 'P1',
    remediation: 'Install continuous dual-height handrails (760 mm and 900 mm) on both sides with 300 mm extensions.',
    standard: STANDARD,
  },
  surface_broken: {
    clause: 'HG 2021 §3.3',
    title: 'Accessible Pathway Surface',
    priority: 'P1',
    remediation: 'Repair cracked tiles, potholes, or uneven pavers to maintain a firm, slip-resistant, flush surface.',
    standard: STANDARD,
  },
  open_drain: {
    clause: 'HG 2021 §3.3.4',
    title: 'Pathway Drainage & Edge Safety',
    priority: 'P0',
    remediation: 'Cover open drains with flush gratings (slot gaps <= 12 mm perpendicular to travel) and edge guards.',
    standard: STANDARD,
  },
  gap_or_grating: {
    clause: 'HG 2021 §3.3.4',
    title: 'Gratings and Surface Gaps',
    priority: 'P1',
    remediation: 'Replace wide-slot gratings or bridge threshold gaps exceeding 12 mm width.',
    standard: STANDARD,
  },
  narrow_passage: {
    clause: 'HG 2021 §3.2',
    title: 'Minimum Clear Pathway Width',
    priority: 'P0',
    remediation: 'Maintain at least 1200 mm clear unobstructed width (900 mm minimum pinch point for wheelchair access).',
    standard: STANDARD,
  },
  door_heavy_or_narrow: {
    clause: 'HG 2021 §4.6',
    title: 'Accessible Doors & Thresholds',
    priority: 'P0',
    remediation: 'Provide minimum 900 mm clear door opening width, lever handles, and low opening force.',
    standard: STANDARD,
  },
  no_tactile: {
    clause: 'HG 2021 §3.6',
    title: 'Tactile Guiding & Warning Paving (TGSI)',
    priority: 'P1',
    remediation: 'Lay continuous tactile guiding blocks from drop-off to entrance and blister warning tiles before steps/hazards.',
    standard: STANDARD,
  },
  poor_lighting: {
    clause: 'HG 2021 §7.2',
    title: 'Illumination & Visual Contrast',
    priority: 'P1',
    remediation: 'Upgrade entrance pathway lighting to glare-free uniform illumination (minimum 100 lux at steps and doors).',
    standard: STANDARD,
  },
  vehicle_obstruction: {
    clause: 'HG 2021 §3.1 / §3.5',
    title: 'Protected Pedestrian Drop-Off Zone',
    priority: 'P1',
    remediation: 'Add bollards and painted enforcement lines to prevent two-wheelers or cars from blocking pedestrian access.',
    standard: STANDARD,
  },
  crowd: {
    clause: 'HG 2021 §3.2.2',
    title: 'Queue & Congestion Management',
    priority: 'P2',
    remediation: 'Provide a demarcated priority lane at busy gates so wheelchairs, walkers, and cane users can pass safely.',
    standard: STANDARD,
  },
  other: {
    clause: 'HG 2021 General',
    title: 'Universal Accessibility Provision',
    priority: 'P2',
    remediation: 'Inspect barrier on site and remediate according to Universal Accessibility standards.',
    standard: STANDARD,
  },
};

export function getGuidelineForBarrier(type: BarrierType): GuidelineReference {
  return HARMONISED_GUIDELINES[type];
}
