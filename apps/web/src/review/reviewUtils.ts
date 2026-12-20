import type { BarrierType, ContributorVerdict, EstimateQuantity } from '@accesspulse/shared';

export const BARRIER_TYPE_LABELS: Record<BarrierType, string> = {
  steps: 'Steps',
  kerb: 'Kerb',
  steep_ramp: 'Steep ramp',
  ramp_obstructed: 'Ramp obstructed',
  no_handrail: 'Missing handrail',
  surface_broken: 'Broken surface',
  open_drain: 'Open drain',
  gap_or_grating: 'Gap or grating',
  narrow_passage: 'Narrow passage',
  door_heavy_or_narrow: 'Heavy or narrow door',
  no_tactile: 'Missing tactile paving',
  poor_lighting: 'Poor lighting',
  vehicle_obstruction: 'Vehicle obstruction',
  crowd: 'Crowd obstruction',
  other: 'Other barrier',
};

export const SEVERITY_LABELS: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: '1 — Minor',
  2: '2 — Low',
  3: '3 — Moderate',
  4: '4 — Major',
  5: '5 — Critical',
};

export const ESTIMATE_META: Record<EstimateQuantity, { label: string; unit: string }> = {
  step_count: { label: 'Step count', unit: 'steps' },
  step_height_cm: { label: 'Step height', unit: 'cm' },
  ramp_slope: { label: 'Ramp slope (1:x)', unit: '1:x' },
  width_cm: { label: 'Clear width', unit: 'cm' },
};

export function formatEstimateValue(quantity: EstimateQuantity, value: number): string {
  if (quantity === 'ramp_slope') return `1:${value}`;
  if (quantity === 'step_count') return `${value} ${value === 1 ? 'step' : 'steps'}`;
  return `${value} cm`;
}

export function verdictDisplayLabel(verdict: ContributorVerdict): string {
  switch (verdict) {
    case 'confirmed':
      return 'Confirmed';
    case 'rejected':
      return 'Rejected';
    case 'edited':
      return 'Edited';
    case 'pending':
      return 'Pending';
  }
}

export function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if (target.isContentEditable) return true;
  return false;
}
