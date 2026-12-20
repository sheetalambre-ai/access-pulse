import fs from 'node:fs';
import path from 'node:path';
import {
  computeVerdict,
  getGuidelineForBarrier,
  type ContributorVerdict,
  type Finding,
  type MobilityProfile,
  type PositiveFeature,
  type PositiveType,
  type SyntheticBuildingType,
  type SyntheticDemoEvaluationResponse,
  type SyntheticDemoMetadata,
  type SyntheticObservation,
} from '@accesspulse/shared';

const DEFAULT_SYNTHETIC_DIR = path.resolve(process.cwd(), '..', '..', 'synthetic-dataset');

function resolveSyntheticDatasetDir(overrideDir?: string): string {
  if (overrideDir) return overrideDir;
  if (process.env.SYNTHETIC_DATASET_DIR) return path.resolve(process.env.SYNTHETIC_DATASET_DIR);
  const candidates = [
    path.resolve(process.cwd(), 'synthetic-dataset'),
    DEFAULT_SYNTHETIC_DIR,
  ];
  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return candidates[0]!;
}

let cachedCatalog: { dir: string; items: SyntheticDemoMetadata[] } | null = null;

export function clearSyntheticDemoCache(): void {
  cachedCatalog = null;
}

const VALID_POSITIVE_TYPES = new Set<string>([
  'ramp',
  'lift',
  'handrail',
  'tactile',
  'level_entry',
  'seating',
]);

function normalizePositiveType(raw: string): PositiveType | null {
  if (VALID_POSITIVE_TYPES.has(raw)) return raw as PositiveType;
  if (raw === 'ramp_present') return 'ramp';
  if (raw === 'lift_present') return 'lift';
  if (raw === 'handrail_present') return 'handrail';
  if (raw === 'tactile_paving') return 'tactile';
  if (raw === 'level_entrance' || raw === 'level_threshold') return 'level_entry';
  return null;
}

function normalizeAlternativesSeen(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw)) return raw.filter(Boolean).join('; ');
  return '';
}

/**
 * Loads the strictly isolated read-only catalog of synthetic walkthrough scenarios
 * from `synthetic-dataset/*.meta.json`. NEVER writes to or reads from the real
 * Places / Audits / Findings repository.
 */
export function loadSyntheticDemoCatalog(overrideDir?: string): SyntheticDemoMetadata[] {
  const dir = resolveSyntheticDatasetDir(overrideDir);
  if (cachedCatalog && cachedCatalog.dir === dir) {
    return cachedCatalog.items;
  }

  if (!fs.existsSync(dir)) {
    return [];
  }

  const files = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.meta.json'))
    .sort();

  const items: SyntheticDemoMetadata[] = [];
  for (const file of files) {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) as Record<string, unknown>;
      const scenarioId = String(raw.scenarioId ?? '');
      const videoFilename = String(raw.videoFilename ?? `${scenarioId}_synthetic.mp4`);
      const rawPositives = Array.isArray(raw.positives) ? (raw.positives as string[]) : [];
      const positives = rawPositives
        .map(normalizePositiveType)
        .filter((p): p is PositiveType => p !== null);

      const rawObs = Array.isArray(raw.expectedObservations)
        ? (raw.expectedObservations as Array<Record<string, unknown>>)
        : [];

      const expectedObservations: SyntheticObservation[] = rawObs.map((obs) => {
        const type = String(obs.type ?? 'other') as Finding['type'];
        const guideline = getGuidelineForBarrier(type) ?? getGuidelineForBarrier('other');
        const start = String(obs.start ?? '00:20');
        const end = String(obs.end ?? '00:39');
        return {
          findingId: String(obs.findingId ?? `syn_fnd_${scenarioId}`),
          auditId: String(obs.auditId ?? scenarioId),
          type,
          severity: Number(obs.severity ?? 3) as 1 | 2 | 3 | 4 | 5,
          start,
          end,
          startSeconds: Number(obs.startSeconds ?? 20),
          ...(obs.framePath ? { framePath: String(obs.framePath) } : {}),
          frameUrl: String(obs.frameUrl ?? `/media/synthetic/thumbs/${scenarioId}_02.jpg`),
          description: String(obs.description ?? ''),
          ...(obs.estimate ? { estimate: obs.estimate as Finding['estimate'] } : {}),
          confidence: (obs.confidence as Finding['confidence']) ?? 'medium',
          alternativesSeen: normalizeAlternativesSeen(obs.alternativesSeen),
          guidelineClause: String(obs.guidelineClause ?? guideline.clause),
          contributorVerdict: (obs.contributorVerdict as ContributorVerdict) ?? 'pending',
          // Immutable provenance stamp
          provenance: 'synthetic_demo',
        };
      });

      const stamped: SyntheticDemoMetadata = {
        scenarioId,
        provenance: 'synthetic_demo',
        isSyntheticSimulation: true,
        buildingType: raw.buildingType as SyntheticBuildingType,
        buildingTypeLabel: String(raw.buildingTypeLabel ?? ''),
        fictionalPlaceTitle: String(raw.fictionalPlaceTitle ?? ''),
        intendedVisualConditions: String(raw.intendedVisualConditions ?? ''),
        durationSeconds: Number(raw.durationSeconds ?? 60),
        videoFilename,
        videoUrl: `/media/synthetic/${videoFilename}`,
        thumbnailUrl: `/media/synthetic/thumbs/${scenarioId}_01.jpg`,
        routeSummary: String(raw.routeSummary ?? ''),
        timestamps: (raw.timestamps as SyntheticDemoMetadata['timestamps']) ?? [],
        expectedObservations,
        positives,
        unobservableProperties: (raw.unobservableProperties as string[]) ?? [],
        matchCategories: (raw.matchCategories as string[]) ?? [],
        matchKeywords: (raw.matchKeywords as string[]) ?? [],
      };
      items.push(stamped);
    } catch {
      // Skip malformed metadata files without breaking the catalog
    }
  }

  cachedCatalog = { dir, items };
  return items;
}

export function listSyntheticDemos(
  params?: { buildingType?: SyntheticBuildingType; q?: string },
  overrideDir?: string,
): SyntheticDemoMetadata[] {
  const all = loadSyntheticDemoCatalog(overrideDir);
  const typeFilter = params?.buildingType;
  const query = (params?.q ?? '').trim().toLowerCase();

  return all.filter((item) => {
    if (typeFilter && item.buildingType !== typeFilter) return false;
    if (!query) return true;
    const haystack = [
      item.scenarioId,
      item.buildingTypeLabel,
      item.fictionalPlaceTitle,
      item.intendedVisualConditions,
      item.routeSummary,
      ...item.matchKeywords,
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  });
}

export function getSyntheticDemoById(
  scenarioId: string,
  overrideDir?: string,
): SyntheticDemoMetadata | null {
  const all = loadSyntheticDemoCatalog(overrideDir);
  return all.find((item) => item.scenarioId === scenarioId) ?? null;
}

export function matchSyntheticDemos(
  params: { category?: string; query?: string; limit?: number },
  overrideDir?: string,
): SyntheticDemoMetadata[] {
  const all = loadSyntheticDemoCatalog(overrideDir);
  if (all.length === 0) return [];

  const cat = (params.category ?? '').trim().toLowerCase();
  const q = (params.query ?? '').trim().toLowerCase();
  const tokens = `${cat} ${q}`
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);
  const limit = Math.max(1, Math.min(params.limit ?? 3, 12));

  const scored = all.map((item) => {
    let score = 0;

    if (cat) {
      if (item.buildingType.replace(/_/g, ' ') === cat.replace(/_/g, ' ')) {
        score += 10;
      } else if (
        item.matchCategories.some(
          (mc) => cat.includes(mc.toLowerCase()) || mc.toLowerCase().includes(cat),
        )
      ) {
        score += 8;
      }
    }

    for (const kw of item.matchKeywords) {
      const lowerKw = kw.toLowerCase();
      if (q && q.includes(lowerKw)) {
        score += 5;
      } else if (tokens.some((tok) => lowerKw.includes(tok) || tok.includes(lowerKw))) {
        score += 2;
      }
    }

    if (item.buildingTypeLabel.toLowerCase().split(/\s+/).some((w) => tokens.includes(w))) {
      score += 4;
    }

    return { item, score };
  });

  scored.sort((a, b) => b.score - a.score || a.item.scenarioId.localeCompare(b.item.scenarioId));
  return scored.slice(0, limit).map((s) => s.item);
}

export interface SyntheticReviewOverride {
  findingId: string;
  verdict: ContributorVerdict;
  description?: string;
  severity?: number;
}

/**
 * Purely in-memory simulation of the contributor review & deterministic verdict
 * evaluation pipeline for a synthetic demo scenario. NEVER touches Firestore,
 * local-db, real audits, or real destination verdicts.
 */
export function evaluateSyntheticDemo(
  scenarioId: string,
  profile: MobilityProfile,
  overrides: SyntheticReviewOverride[] = [],
  overrideDir?: string,
): SyntheticDemoEvaluationResponse | null {
  const scenario = getSyntheticDemoById(scenarioId, overrideDir);
  if (!scenario) return null;

  const overrideMap = new Map(overrides.map((o) => [o.findingId, o]));

  const observations: SyntheticObservation[] = scenario.expectedObservations.map((obs) => {
    const ov = overrideMap.get(obs.findingId);
    if (!ov) return { ...obs, provenance: 'synthetic_demo' };
    return {
      ...obs,
      contributorVerdict: ov.verdict,
      ...(ov.description !== undefined ? { description: ov.description } : {}),
      ...(ov.severity !== undefined ? { severity: ov.severity as 1 | 2 | 3 | 4 | 5 } : {}),
      provenance: 'synthetic_demo',
    };
  });

  const findingsForRules: Finding[] = observations.map((obs) => ({
    findingId: obs.findingId,
    auditId: obs.auditId,
    type: obs.type,
    start: obs.start,
    end: obs.end,
    startSeconds: obs.startSeconds,
    severity: obs.severity,
    confidence: obs.confidence,
    description: obs.description,
    ...(obs.estimate ? { estimate: obs.estimate } : {}),
    alternativesSeen: obs.alternativesSeen,
    guidelineClause: obs.guidelineClause,
    ...(obs.framePath ? { framePath: obs.framePath } : {}),
    contributorVerdict: obs.contributorVerdict,
  }));

  const positiveFeatures: PositiveFeature[] = scenario.positives.map((type) => ({
    type,
    start: '00:20',
    description: `Simulated ${type.replace(/_/g, ' ')} visible in fictional walkthrough`,
  }));

  // Evaluate purely in memory using the real deterministic AccessPulse engine
  const verdict = computeVerdict(findingsForRules, profile, {
    recordedAt: '2026-12-20T00:00:00.000Z',
    now: new Date('2026-12-20T12:00:00.000Z'),
    positives: positiveFeatures,
    segments: [
      { label: 'drop-off', start: '00:00', end: '00:19' },
      { label: 'approach', start: '00:20', end: '00:39' },
      { label: 'entrance', start: '00:40', end: '00:59' },
    ],
  });

  const annotatedVerdict = {
    ...verdict,
    oneLineReason: `[Synthetic Demo — not a real place] ${verdict.oneLineReason}`,
  };

  return {
    scenario,
    profile,
    observations,
    verdict: annotatedVerdict,
    provenance: 'synthetic_demo',
    canPublishToRealAudits: false,
  };
}
