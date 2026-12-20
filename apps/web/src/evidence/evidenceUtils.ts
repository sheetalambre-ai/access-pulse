import {
  AlertTriangle,
  ArrowUpRight,
  Armchair,
  Circle,
  Footprints,
  GripHorizontal,
  Info,
  Layers,
  OctagonX,
} from 'lucide-react';
import type { FindingImpact, PositiveType, ProfilePresetId } from '@accesspulse/shared';

export interface ImpactStyle {
  label: string;
  shapeLabel: string;
  bg: string;
  border: string;
  text: string;
  Icon: typeof OctagonX;
}

export const IMPACT_STYLES: Record<FindingImpact, ImpactStyle> = {
  blocks: {
    label: 'Blocks',
    shapeLabel: 'octagon stop icon',
    bg: 'var(--ap-not-usable-bg)',
    border: 'var(--ap-not-usable-border)',
    text: 'var(--ap-not-usable-text)',
    Icon: OctagonX,
  },
  caution: {
    label: 'Caution',
    shapeLabel: 'triangle caution icon',
    bg: 'var(--ap-help-bg)',
    border: 'var(--ap-help-border)',
    text: 'var(--ap-help-text)',
    Icon: AlertTriangle,
  },
  informational: {
    label: 'Info',
    shapeLabel: 'circle info icon',
    bg: 'var(--ap-unknown-bg)',
    border: 'var(--ap-unknown-border)',
    text: 'var(--ap-unknown-text)',
    Icon: Circle,
  },
};

export const POSITIVE_META: Record<PositiveType, { label: string; Icon: typeof Info }> = {
  ramp: { label: 'Ramp', Icon: ArrowUpRight },
  handrail: { label: 'Handrail', Icon: GripHorizontal },
  tactile: { label: 'Tactile paving', Icon: Footprints },
  lift: { label: 'Lift', Icon: Layers },
  level_entry: { label: 'Level entry', Icon: Layers },
  seating: { label: 'Seating', Icon: Armchair },
};

/**
 * Ordering puts Manual wheelchair and Low vision first so judges can toggle them instantly.
 */
export const QUICK_SWITCH_PRESET_ORDER: ReadonlyArray<ProfilePresetId> = [
  'manual_wheelchair',
  'low_vision',
  'walker_crutches',
  'power_wheelchair',
  'blind_cane',
  'elderly_fatigue',
];

export function formatSecondsMmSs(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
