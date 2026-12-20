import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const workspaceRoot = 'c:/Users/Sheetal/Desktop/Code/access-pulse';
const require = createRequire(`${workspaceRoot}/apps/api/package.json`);
const ffmpegPath = require('ffmpeg-static');

const outDir = path.join(workspaceRoot, 'synthetic-dataset');
const thumbsDir = path.join(outDir, 'thumbs');
fs.mkdirSync(thumbsDir, { recursive: true });

const brainRoot = 'C:/Users/Sheetal/.gemini/antigravity/brain';
const parentArt = path.join(brainRoot, 'c21bd279-fa1e-4f85-b716-10fdf76f9d62');

const SCENARIOS = [
  {
    scenarioId: 'syn_01_hospital_steps',
    buildingType: 'hospital',
    buildingTypeLabel: 'Hospital',
    fictionalPlaceTitle: 'Simulated Clinic Wing A (Fictional)',
    intendedVisualConditions:
      'Morning daylight hospital entrance approached from interlocking-paver drop-off, with three grey granite concrete steps and no ramp or handrails.',
    routeSummary:
      'Fictional walkthrough from an interlocking-paver drop-off driveway straight to a shaded portico entrance accessed exclusively by three concrete steps with no bypass ramp.',
    frames: [
      path.join(parentArt, 'syn_01_dropoff_1797780125956.png'),
      path.join(parentArt, 'syn_01_midroute_1797780208384.png'),
      path.join(parentArt, 'syn_01_entrance_1797780241049.png'),
    ],
    timestamps: [
      { start: '00:00', end: '00:19', feature: 'Drop-off & approach', description: 'Flat interlocking-paver vehicle drop-off lane facing the unbranded entrance portico.' },
      { start: '00:20', end: '00:39', feature: 'Three concrete steps', description: 'Three distinct grey granite risers lead up to the porch landing with no ramp on either side and no handrails.' },
      { start: '00:40', end: '00:59', feature: 'Glass double doorway', description: 'Double tinted glass entrance doors framed in brushed aluminum on the raised landing.' },
    ],
    positives: [],
    expectedObservations: [
      {
        findingId: 'syn_fnd_01_1',
        auditId: 'syn_01_hospital_steps',
        type: 'steps',
        start: '00:20',
        end: '00:39',
        startSeconds: 20,
        severity: 5,
        confidence: 'high',
        description: 'Three grey granite steps lead to the entrance porch with no bypass ramp visible on either side.',
        estimate: { quantity: 'step_count', value: 3, basis: 'Visual count of risers in mid-route view (synthetic simulation)', isMeasured: false },
        alternativesSeen: [],
        framePath: 'thumbs/syn_01_hospital_steps_02.jpg',
        frameUrl: '/media/synthetic/thumbs/syn_01_hospital_steps_02.jpg',
        contributorVerdict: 'pending',
        provenance: 'synthetic_demo',
      },
      {
        findingId: 'syn_fnd_01_2',
        auditId: 'syn_01_hospital_steps',
        type: 'no_handrail',
        start: '00:22',
        end: '00:38',
        startSeconds: 22,
        severity: 4,
        confidence: 'high',
        description: 'No handrails are installed along either side of the three entrance steps.',
        alternativesSeen: [],
        framePath: 'thumbs/syn_01_hospital_steps_02.jpg',
        frameUrl: '/media/synthetic/thumbs/syn_01_hospital_steps_02.jpg',
        contributorVerdict: 'pending',
        provenance: 'synthetic_demo',
      },
    ],
    unobservableProperties: [
      'Exact step riser heights in centimetres',
      'Exact doorway clear opening width and door-closer push force',
      'Whether an alternative rear or ambulance-bay step-free entrance exists off-camera',
      'Interior lobby floor level, lift availability, and accessible restroom presence',
    ],
    matchCategories: ['hospital', 'clinic', 'medical', 'healthcare', 'diagnostic'],
    matchKeywords: ['hospital', 'clinic', 'steps', 'stairs', 'no ramp', 'wheelchair', 'opd'],
  },
  {
    scenarioId: 'syn_02_hospital_ramp_handrails',
    buildingType: 'hospital',
    buildingTypeLabel: 'Hospital',
    fictionalPlaceTitle: 'Simulated Outpatient Wing B (Fictional)',
    intendedVisualConditions:
      'Daylight outpatient clinic entrance with a flush kerb cut, wide brushed-concrete ramp with anti-slip grooves, continuous dual-height stainless handrails on both sides, and wide double glass doors.',
    routeSummary:
      'Fictional walkthrough from a level paved drop-off bay up a wide concrete ramp fitted with continuous dual-height stainless steel handrails on both sides onto a flat landing at double glass entrance doors.',
    frames: [
      path.join(parentArt, 'syn_02_dropoff_1797780130455.png'),
      path.join(parentArt, 'syn_02_midroute_1797780161586.png'),
      path.join(parentArt, 'syn_02_entrance_1797780193634.png'),
    ],
    timestamps: [
      { start: '00:00', end: '00:19', feature: 'Level drop-off & kerb cut', description: 'Level asphalt and interlocking-paver drop-off bay with a flush kerb transition.' },
      { start: '00:20', end: '00:39', feature: 'Concrete ramp & handrails', description: 'Wide brushed-concrete ramp with anti-slip grooves and continuous dual-height stainless handrails along both sides.' },
      { start: '00:40', end: '00:59', feature: 'Flat landing & glass doors', description: 'Level tiled landing leading into double glass doors with push bars and a flush threshold.' },
    ],
    positives: ['ramp_present', 'handrail_present', 'level_entrance', 'wide_doorway', 'good_lighting'],
    expectedObservations: [
      {
        findingId: 'syn_fnd_02_1',
        auditId: 'syn_02_hospital_ramp_handrails',
        type: 'no_tactile_paving',
        start: '00:04',
        end: '00:18',
        startSeconds: 4,
        severity: 2,
        confidence: 'medium',
        description: 'Tactile warning blisters are not clearly visible at the bottom transition of the ramp.',
        alternativesSeen: ['Continuous dual-height stainless handrails on both sides of the concrete ramp'],
        framePath: 'thumbs/syn_02_hospital_ramp_handrails_01.jpg',
        frameUrl: '/media/synthetic/thumbs/syn_02_hospital_ramp_handrails_01.jpg',
        contributorVerdict: 'pending',
        provenance: 'synthetic_demo',
      },
    ],
    unobservableProperties: [
      'Exact ramp gradient percentage (cannot confirm <= 1:12 ratio from monocular video)',
      'Exact clear width between handrails in centimetres',
      'Door opening pull/push force in Newtons',
      'Whether parking enforcement keeps the drop-off bay unobstructed during peak hours',
    ],
    matchCategories: ['hospital', 'clinic', 'medical', 'healthcare', 'pharmacy'],
    matchKeywords: ['hospital', 'clinic', 'ramp', 'handrail', 'step-free', 'wheelchair', 'accessible'],
  },
  {
    scenarioId: 'syn_03_mall_narrow_door',
    buildingType: 'mall',
    buildingTypeLabel: 'Mall',
    fictionalPlaceTitle: 'Simulated Retail Arcade (Fictional)',
    intendedVisualConditions:
      'Smooth level granite plaza approach from drop-off leading directly to a single-leaf propped-open glass entrance door flanked by fixed glass side panels.',
    routeSummary:
      'Fictional walkthrough across a wide, flat granite drop-off plaza with zero steps leading up to a single-leaf glass doorway whose active opening may restrict wider mobility devices.',
    frames: [
      path.join(parentArt, 'syn_03_dropoff_1797780133913.png'),
      path.join(parentArt, 'syn_03_midroute_1797780165959.png'),
      path.join(parentArt, 'syn_03_entrance_1797780267069.png'),
    ],
    timestamps: [
      { start: '00:00', end: '00:19', feature: 'Level drop-off apron', description: 'Flat granite drop-off lane bordered by steel bollards outside the retail arcade.' },
      { start: '00:20', end: '00:39', feature: 'Step-free plaza approach', description: 'Wide smooth granite walkway with no steps or kerbs leading straight to the vestibule.' },
      { start: '00:40', end: '00:59', feature: 'Single-leaf glass doorway', description: 'Single-leaf propped-open glass entrance flanked by fixed glass side panels and metal mullions.' },
    ],
    positives: ['level_entrance', 'good_lighting'],
    expectedObservations: [
      {
        findingId: 'syn_fnd_03_1',
        auditId: 'syn_03_mall_narrow_door',
        type: 'door_heavy_or_narrow',
        start: '00:41',
        end: '00:58',
        startSeconds: 41,
        severity: 4,
        confidence: 'medium',
        description: 'Only a single glass door leaf is open; active clear opening width may be restrictive for wider power wheelchairs and requires tape measurement.',
        estimate: { quantity: 'width_cm', value: 78, basis: 'Unverified visual estimate relative to single-leaf glass panel (synthetic simulation)', isMeasured: false },
        alternativesSeen: ['Level granite approach with no steps'],
        framePath: 'thumbs/syn_03_mall_narrow_door_03.jpg',
        frameUrl: '/media/synthetic/thumbs/syn_03_mall_narrow_door_03.jpg',
        contributorVerdict: 'pending',
        provenance: 'synthetic_demo',
      },
    ],
    unobservableProperties: [
      'Exact doorway clear opening width in millimetres/centimetres',
      'Whether adjacent fixed-looking panels unlock during peak hours',
      'Interior lift dimensions, floor surface slipperiness when wet, and restroom accessibility',
    ],
    matchCategories: ['mall', 'shopping', 'retail', 'food_court', 'supermarket'],
    matchKeywords: ['mall', 'shopping', 'food court', 'narrow door', 'doorway', 'level', 'power chair'],
  },
  {
    scenarioId: 'syn_04_office_broken_kerb',
    buildingType: 'public_office',
    buildingTypeLabel: 'Public Office',
    fictionalPlaceTitle: 'Simulated Civic Office Block (Fictional)',
    intendedVisualConditions:
      'Daylight approach to an ochre-and-white civic office compound with a cracked broken concrete kerb, tree-root heave, bollard pinch point, and stacked bricks obstructing the footpath.',
    routeSummary:
      'Fictional walkthrough from an asphalt street drop-off onto a broken concrete kerb and paver pathway narrowed by stacked construction bricks, roots, and a concrete bollard before reaching the porch doorway.',
    frames: [
      path.join(parentArt, 'syn_04_dropoff_1797780132441.png'),
      path.join(parentArt, 'syn_04_midroute_1797780206739.png'),
      path.join(parentArt, 'syn_04_entrance_1797780270747.png'),
    ],
    timestamps: [
      { start: '00:00', end: '00:19', feature: 'Street drop-off & gate', description: 'Asphalt street edge facing the open compound gate in dappled tree shade.' },
      { start: '00:20', end: '00:39', feature: 'Broken kerb & blocked path', description: 'Cracked crumbling kerb, heaved pavers from tree roots, bollard, and stacked bricks obstructing clear passage.' },
      { start: '00:40', end: '00:59', feature: 'Porch & double doorway', description: 'Wooden-and-glass double entrance doorway beneath a weathered concrete porch.' },
    ],
    positives: [],
    expectedObservations: [
      {
        findingId: 'syn_fnd_04_1',
        auditId: 'syn_04_office_broken_kerb',
        type: 'kerb_no_cut',
        start: '00:20',
        end: '00:30',
        startSeconds: 20,
        severity: 4,
        confidence: 'high',
        description: 'Broken concrete footpath kerb crumbles into loose rubble with no flush kerb cut.',
        alternativesSeen: [],
        framePath: 'thumbs/syn_04_office_broken_kerb_02.jpg',
        frameUrl: '/media/synthetic/thumbs/syn_04_office_broken_kerb_02.jpg',
        contributorVerdict: 'pending',
        provenance: 'synthetic_demo',
      },
      {
        findingId: 'syn_fnd_04_2',
        auditId: 'syn_04_office_broken_kerb',
        type: 'blocked_path',
        start: '00:25',
        end: '00:39',
        startSeconds: 25,
        severity: 4,
        confidence: 'high',
        description: 'Stacked red construction bricks, a concrete bollard, and tree roots obstruct the paver walkway.',
        alternativesSeen: [],
        framePath: 'thumbs/syn_04_office_broken_kerb_02.jpg',
        frameUrl: '/media/synthetic/thumbs/syn_04_office_broken_kerb_02.jpg',
        contributorVerdict: 'pending',
        provenance: 'synthetic_demo',
      },
    ],
    unobservableProperties: [
      'Exact remaining clear passage width around the brick stack',
      'Height of the broken kerb lip in centimetres',
      'How long temporary construction materials will remain on the path',
      'Interior counter heights and upper-floor lift access',
    ],
    matchCategories: ['government_office', 'public_office', 'office', 'bank', 'civic'],
    matchKeywords: ['office', 'government', 'bank', 'kerb', 'broken', 'obstructed', 'footpath', 'bricks'],
  },
  {
    scenarioId: 'syn_05_railway_uneven_ramp',
    buildingType: 'railway_station',
    buildingTypeLabel: 'Railway Station',
    fictionalPlaceTitle: 'Simulated Suburban Rail Concourse (Fictional)',
    intendedVisualConditions:
      'Sandstone-and-concrete railway entrance approached from an auto drop-off bay up a wide access ramp with cracked, uneven, sunken slabs and one weathered pipe rail.',
    routeSummary:
      'Fictional walkthrough from an auto-rickshaw lane up a wide concrete access ramp whose surface tiles are cracked and uneven before opening into the arched stone concourse entrance.',
    frames: [
      path.join(parentArt, 'syn_05_dropoff_1797780158555.png'),
      path.join(parentArt, 'syn_05_midroute_1797780189113.png'),
      path.join(parentArt, 'syn_05_entrance_1797780217508.png'),
    ],
    timestamps: [
      { start: '00:00', end: '00:19', feature: 'Auto drop-off lane', description: 'Approach from the vehicle drop-off bay toward the sandstone station canopy.' },
      { start: '00:20', end: '00:39', feature: 'Ramp with uneven surface', description: 'Concrete ramp displaying cracked, sunken tile patches, loose aggregate, and a single pipe rail.' },
      { start: '00:40', end: '00:59', feature: 'Arched concourse entry', description: 'Wide open arched stone doorway leading into the station concourse.' },
    ],
    positives: ['ramp_present', 'wide_doorway'],
    expectedObservations: [
      {
        findingId: 'syn_fnd_05_1',
        auditId: 'syn_05_railway_uneven_ramp',
        type: 'uneven_surface',
        start: '00:20',
        end: '00:39',
        startSeconds: 20,
        severity: 4,
        confidence: 'high',
        description: 'Access ramp surface shows cracked, sunken tiles and loose aggregate creating vibration and trip hazards.',
        alternativesSeen: ['Single weathered pipe rail along one side of the ramp'],
        framePath: 'thumbs/syn_05_railway_uneven_ramp_02.jpg',
        frameUrl: '/media/synthetic/thumbs/syn_05_railway_uneven_ramp_02.jpg',
        contributorVerdict: 'pending',
        provenance: 'synthetic_demo',
      },
      {
        findingId: 'syn_fnd_05_2',
        auditId: 'syn_05_railway_uneven_ramp',
        type: 'no_handrail',
        start: '00:24',
        end: '00:38',
        startSeconds: 24,
        severity: 3,
        confidence: 'medium',
        description: 'Only one side of the ramp has a pipe rail; the opposite edge lacks a continuous dual-height handrail.',
        alternativesSeen: [],
        framePath: 'thumbs/syn_05_railway_uneven_ramp_02.jpg',
        frameUrl: '/media/synthetic/thumbs/syn_05_railway_uneven_ramp_02.jpg',
        contributorVerdict: 'pending',
        provenance: 'synthetic_demo',
      },
    ],
    unobservableProperties: [
      'Exact ramp gradient and maximum slab lip height difference',
      'Platform gap width and lift functionality to distant platforms',
      'Crowd density during rush-hour train arrivals',
    ],
    matchCategories: ['railway_station', 'railway', 'train', 'transit', 'station'],
    matchKeywords: ['railway', 'train', 'station', 'platform', 'uneven', 'cracked', 'ramp'],
  },
  {
    scenarioId: 'syn_06_metro_stairs_separate_lift',
    buildingType: 'metro_station',
    buildingTypeLabel: 'Metro Station',
    fictionalPlaceTitle: 'Simulated Elevated Transit Gate (Fictional)',
    intendedVisualConditions:
      'Modern elevated metro street entrance clearly showing wide concrete stairs on the left and a separate recessed brushed-steel-and-glass lift vestibule at ground level on the right with tactile paving.',
    routeSummary:
      'Fictional walkthrough from a street-side drop-off bay across a bollard-lined footpath past main concrete stairs on the left to a separate flush-threshold ground-level lift entrance on the right.',
    frames: [
      path.join(parentArt, 'syn_06_dropoff_1797780192605.png'),
      path.join(parentArt, 'syn_06_midroute_1797780219234.png'),
      path.join(parentArt, 'syn_06_entrance_1797780252883.png'),
    ],
    timestamps: [
      { start: '00:00', end: '00:19', feature: 'Street drop-off & footpath', description: 'Clean tiled footpath with bollards and tactile paving approaching the station canopy.' },
      { start: '00:20', end: '00:39', feature: 'Stairs vs. separate lift', description: 'Wide granite concrete stairs ascend on the left while a separate ground-level glass lift vestibule sits on the right.' },
      { start: '00:40', end: '00:59', feature: 'Side lift doors', description: 'Brushed stainless sliding glass lift doors with a flush threshold and tactile strip.' },
    ],
    positives: ['lift_present', 'tactile_paving', 'level_entrance', 'handrail_present', 'good_lighting'],
    expectedObservations: [
      {
        findingId: 'syn_fnd_06_1',
        auditId: 'syn_06_metro_stairs_separate_lift',
        type: 'steps',
        start: '00:20',
        end: '00:38',
        startSeconds: 20,
        severity: 4,
        confidence: 'high',
        description: 'Main direct entry uses wide concrete stairs; step-free access requires taking the separate ground-level lift lobby on the right.',
        alternativesSeen: ['Separate ground-level glass lift vestibule visible immediately on the right side with flush threshold'],
        framePath: 'thumbs/syn_06_metro_stairs_separate_lift_02.jpg',
        frameUrl: '/media/synthetic/thumbs/syn_06_metro_stairs_separate_lift_02.jpg',
        contributorVerdict: 'pending',
        provenance: 'synthetic_demo',
      },
    ],
    unobservableProperties: [
      'Whether the elevator is currently powered and operational (check Live Pulse)',
      'Internal lift cabin turning diameter and braille/audio floor announcements',
      'Fare-gate width and platform-to-train gap',
    ],
    matchCategories: ['metro_station', 'metro', 'transit', 'station', 'subway'],
    matchKeywords: ['metro', 'lift', 'elevator', 'tactile', 'stairs', 'station', 'separate'],
  },
  {
    scenarioId: 'syn_07_college_steep_ramp',
    buildingType: 'college',
    buildingTypeLabel: 'College',
    fictionalPlaceTitle: 'Simulated Academic Block (Fictional)',
    intendedVisualConditions:
      'Red-brick and cream-plaster campus wing featuring a visibly steep, narrow raw-concrete ramp rising to a veranda landing with bare open edges and no handrails.',
    routeSummary:
      'Fictional walkthrough from a shaded campus driveway up a visibly steep concrete ramp lacking side handrails or edge kerbs to reach the double teakwood academic doors.',
    frames: [
      path.join(parentArt, 'syn_07_dropoff_png_1797780157090.png'),
      path.join(parentArt, 'syn_07_midroute_png_1797780221439.png'),
      path.join(parentArt, 'syn_07_entrance_png_1797780255957.png'),
    ],
    timestamps: [
      { start: '00:00', end: '00:19', feature: 'Campus driveway', description: 'Shaded paved driveway approaching the brick-and-plaster academic wing under neem trees.' },
      { start: '00:20', end: '00:39', feature: 'Steep ramp, no handrails', description: 'Narrow raw-concrete ramp ascends sharply with bare open sides and zero handrails.' },
      { start: '00:40', end: '00:59', feature: 'Veranda & teakwood doors', description: 'Top veranda landing facing plain double teakwood-and-glass entrance doors.' },
    ],
    positives: [],
    expectedObservations: [
      {
        findingId: 'syn_fnd_07_1',
        auditId: 'syn_07_college_steep_ramp',
        type: 'steep_ramp',
        start: '00:20',
        end: '00:39',
        startSeconds: 20,
        severity: 5,
        confidence: 'medium',
        description: 'Concrete ramp appears visibly steeper than comfortable self-propulsion slope and needs clinometer measurement.',
        estimate: { quantity: 'ramp_slope', value: 18, basis: 'Unverified visual slope estimate from ground-to-veranda rise (synthetic simulation)', isMeasured: false },
        alternativesSeen: [],
        framePath: 'thumbs/syn_07_college_steep_ramp_02.jpg',
        frameUrl: '/media/synthetic/thumbs/syn_07_college_steep_ramp_02.jpg',
        contributorVerdict: 'pending',
        provenance: 'synthetic_demo',
      },
      {
        findingId: 'syn_fnd_07_2',
        auditId: 'syn_07_college_steep_ramp',
        type: 'no_handrail',
        start: '00:22',
        end: '00:38',
        startSeconds: 22,
        severity: 4,
        confidence: 'high',
        description: 'Ramp has bare open edges with no handrails on either side, creating roll-off and balance hazards.',
        alternativesSeen: [],
        framePath: 'thumbs/syn_07_college_steep_ramp_02.jpg',
        frameUrl: '/media/synthetic/thumbs/syn_07_college_steep_ramp_02.jpg',
        contributorVerdict: 'pending',
        provenance: 'synthetic_demo',
      },
    ],
    unobservableProperties: [
      'Exact ramp gradient angle in degrees or rise-over-run ratio',
      'Exact ramp clear width between bare edges',
      'Doorway threshold lip height and classroom/elevator access inside',
    ],
    matchCategories: ['college', 'university', 'school', 'education', 'library'],
    matchKeywords: ['college', 'university', 'school', 'campus', 'steep ramp', 'missing handrail'],
  },
  {
    scenarioId: 'syn_08_garden_uneven_narrow',
    buildingType: 'garden',
    buildingTypeLabel: 'Garden / Park',
    fictionalPlaceTitle: 'Simulated Municipal Garden Gate (Fictional)',
    intendedVisualConditions:
      'Dappled morning sunlight at a wrought-iron park gateway leading onto a narrow winding flagstone path heaved by tree roots and pinched by brick planter borders.',
    routeSummary:
      'Fictional walkthrough from the roadside curb through a wrought-iron garden gate along rough, uneven sandstone flagstones pinched by brick planters to an inner pavilion arch.',
    frames: [
      path.join(parentArt, 'syn_08_dropoff_1797780165391.png'),
      path.join(parentArt, 'syn_08_midroute_1797780200945.png'),
      path.join(parentArt, 'syn_08_entrance_1797780263058.png'),
    ],
    timestamps: [
      { start: '00:00', end: '00:19', feature: 'Wrought-iron park gate', description: 'Roadside curb drop-off facing the open wrought-iron gateway and sandstone pillars.' },
      { start: '00:20', end: '00:39', feature: 'Uneven narrow path', description: 'Shifted sandstone flagstones heaved by tree roots and narrowed by low brick planters.' },
      { start: '00:40', end: '00:59', feature: 'Inner pavilion arch', description: 'Sandstone pavilion arch along the narrow flagstone walkway beside shrubs and stone benches.' },
    ],
    positives: ['level_entrance'],
    expectedObservations: [
      {
        findingId: 'syn_fnd_08_1',
        auditId: 'syn_08_garden_uneven_narrow',
        type: 'uneven_surface',
        start: '00:20',
        end: '00:39',
        startSeconds: 20,
        severity: 4,
        confidence: 'high',
        description: 'Rough sandstone flagstones are cracked and lifted by tree roots along the main garden path.',
        alternativesSeen: [],
        framePath: 'thumbs/syn_08_garden_uneven_narrow_02.jpg',
        frameUrl: '/media/synthetic/thumbs/syn_08_garden_uneven_narrow_02.jpg',
        contributorVerdict: 'pending',
        provenance: 'synthetic_demo',
      },
      {
        findingId: 'syn_fnd_08_2',
        auditId: 'syn_08_garden_uneven_narrow',
        type: 'narrow_passage',
        start: '00:25',
        end: '00:54',
        startSeconds: 25,
        severity: 3,
        confidence: 'medium',
        description: 'Low brick planter borders and overhanging foliage pinch the clear walkway width.',
        estimate: { quantity: 'width_cm', value: 82, basis: 'Unverified visual estimate between brick planter borders (synthetic simulation)', isMeasured: false },
        alternativesSeen: [],
        framePath: 'thumbs/syn_08_garden_uneven_narrow_02.jpg',
        frameUrl: '/media/synthetic/thumbs/syn_08_garden_uneven_narrow_02.jpg',
        contributorVerdict: 'pending',
        provenance: 'synthetic_demo',
      },
    ],
    unobservableProperties: [
      'Exact narrowest clear width between planters in centimetres',
      'Surface traction after monsoon rain',
      'Lighting adequacy after sunset',
    ],
    matchCategories: ['garden', 'park', 'outdoor', 'recreation', 'botanical'],
    matchKeywords: ['garden', 'park', 'uneven', 'narrow', 'roots', 'flagstone', 'pathway'],
  },
  {
    scenarioId: 'syn_09_temple_steps_side_ramp',
    buildingType: 'temple',
    buildingTypeLabel: 'Temple',
    fictionalPlaceTitle: 'Simulated Stone Courtyard Temple (Fictional)',
    intendedVisualConditions:
      'Warm morning sunlight at a carved basalt courtyard gate opening to central stone steps with a separate smooth side ramp and steel handrail on the right.',
    routeSummary:
      'Fictional walkthrough from a cobbled street through an arched courtyard gate showing central carved stone steps bypassed by a separate right-hand side ramp with handrail leading to the inner pavilion.',
    frames: [
      path.join(parentArt, 'syn_09_dropoff_1797780215876.png'),
      path.join(parentArt, 'syn_09_midroute_1797780253802.png'),
      path.join(parentArt, 'syn_09_entrance_1797780288790.png'),
    ],
    timestamps: [
      { start: '00:00', end: '00:19', feature: 'Cobbled drop-off & arch', description: 'Cobbled street drop-off facing the carved stone courtyard arch.' },
      { start: '00:20', end: '00:39', feature: 'Central steps + side ramp', description: 'Wide carved stone steps sit in the center, bypassed by a separate side ramp with steel handrail on the right.' },
      { start: '00:40', end: '00:59', feature: 'Upper granite landing', description: 'Top of the side ramp opens across a smooth granite landing toward the inner carved pavilion.' },
    ],
    positives: ['ramp_present', 'handrail_present'],
    expectedObservations: [
      {
        findingId: 'syn_fnd_09_1',
        auditId: 'syn_09_temple_steps_side_ramp',
        type: 'steps',
        start: '00:20',
        end: '00:38',
        startSeconds: 20,
        severity: 4,
        confidence: 'high',
        description: 'Central courtyard approach has carved stone steps; a separate concrete side ramp with a steel handrail bypasses them on the right.',
        alternativesSeen: ['Separate concrete side ramp with painted steel handrail bypassing the central steps on the right'],
        framePath: 'thumbs/syn_09_temple_steps_side_ramp_02.jpg',
        frameUrl: '/media/synthetic/thumbs/syn_09_temple_steps_side_ramp_02.jpg',
        contributorVerdict: 'pending',
        provenance: 'synthetic_demo',
      },
    ],
    unobservableProperties: [
      'Exact side-ramp gradient ratio and clear width',
      'Footwear-removal seating or indoor mobility-aid policies',
      'Inner sanctum threshold height beyond the pavilion door',
    ],
    matchCategories: ['temple', 'religious', 'shrine', 'worship', 'heritage'],
    matchKeywords: ['temple', 'mandir', 'heritage', 'steps', 'side ramp', 'handrail', 'courtyard'],
  },
  {
    scenarioId: 'syn_10_complex_blocked_ramp',
    buildingType: 'shopping_complex',
    buildingTypeLabel: 'Shopping Complex',
    fictionalPlaceTitle: 'Simulated Neighbourhood Arcade (Fictional)',
    intendedVisualConditions:
      'Beige-and-blue tiled shopping complex whose concrete entrance ramp with stainless rails is temporarily blocked at the base by parked two-wheelers and stacked blue delivery crates.',
    routeSummary:
      'Fictional walkthrough from an asphalt parking driveway up to a concrete entrance ramp temporarily obstructed by parked scooters and stacked plastic delivery crates.',
    frames: [
      path.join(parentArt, 'syn_10_dropoff_1797780194438.png'),
      path.join(parentArt, 'syn_10_midroute_1797780290205.png'),
      path.join(parentArt, 'syn_10_entrance_1797780318561.png'),
    ],
    timestamps: [
      { start: '00:00', end: '00:19', feature: 'Parking driveway', description: 'Asphalt driveway approaching the tiled arcade facade and entrance ramp.' },
      { start: '00:20', end: '00:39', feature: 'Blocked access ramp', description: 'Two parked scooters and stacked blue plastic delivery crates block the bottom half of the stainless-rail ramp.' },
      { start: '00:40', end: '00:59', feature: 'Arcade glass entrance', description: 'Frameless double glass entrance doors inside the recessed corridor porch.' },
    ],
    positives: ['ramp_present', 'handrail_present'],
    expectedObservations: [
      {
        findingId: 'syn_fnd_10_1',
        auditId: 'syn_10_complex_blocked_ramp',
        type: 'blocked_path',
        start: '00:20',
        end: '00:39',
        startSeconds: 20,
        severity: 5,
        confidence: 'high',
        description: 'Concrete entrance ramp is temporarily blocked across its lower section by parked scooters and stacked delivery crates.',
        alternativesSeen: [],
        framePath: 'thumbs/syn_10_complex_blocked_ramp_02.jpg',
        frameUrl: '/media/synthetic/thumbs/syn_10_complex_blocked_ramp_02.jpg',
        contributorVerdict: 'pending',
        provenance: 'synthetic_demo',
      },
    ],
    unobservableProperties: [
      'How frequently deliveries or parking block this ramp (check Live Pulse for current status)',
      'Exact ramp gradient once obstructions are removed',
      'Shopfront interior aisle widths and restroom facilities',
    ],
    matchCategories: ['shopping_complex', 'shopping', 'mall', 'market', 'retail', 'restaurant'],
    matchKeywords: ['shopping complex', 'blocked ramp', 'scooter', 'obstruction', 'temporary', 'crates', 'pulse'],
  },
  {
    scenarioId: 'syn_11_building_unclear_door',
    buildingType: 'public_building',
    buildingTypeLabel: 'Public Building',
    fictionalPlaceTitle: 'Simulated Reading Hall (Fictional)',
    intendedVisualConditions:
      'Flat sandstone plaza leading to a deeply shadowed angled portico vestibule where dark half-open wooden doors make the exact clear doorway width visually unclear.',
    routeSummary:
      'Fictional walkthrough across a wide smooth sandstone plaza into deep awning shade where half-open dark wooden doors and harsh shadows obscure exact doorway clearance.',
    frames: [
      path.join(parentArt, 'syn_11_dropoff_1797780223984.png'),
      path.join(parentArt, 'syn_11_midroute_1797780277497.png'),
      path.join(parentArt, 'syn_11_entrance_1797780366475.png'),
    ],
    timestamps: [
      { start: '00:00', end: '00:19', feature: 'Flat drop-off apron', description: 'Flush brushed-concrete drop-off apron facing the sandstone civic hall facade.' },
      { start: '00:20', end: '00:39', feature: 'Smooth shaded plaza', description: 'Wide level pale sandstone plaza leading toward the shaded veranda columns.' },
      { start: '00:40', end: '00:59', feature: 'Shadowed angled doorway', description: 'Deep shadows and an angled half-open dark wooden door obscure clear opening width.' },
    ],
    positives: ['level_entrance'],
    expectedObservations: [
      {
        findingId: 'syn_fnd_11_1',
        auditId: 'syn_11_building_unclear_door',
        type: 'poor_lighting',
        start: '00:40',
        end: '00:59',
        startSeconds: 40,
        severity: 3,
        confidence: 'medium',
        description: 'Deep shadow under the portico awning obscures the doorway frame and threshold edge, making clear opening width impossible to confirm visually.',
        alternativesSeen: ['Smooth level sandstone plaza approach'],
        framePath: 'thumbs/syn_11_building_unclear_door_03.jpg',
        frameUrl: '/media/synthetic/thumbs/syn_11_building_unclear_door_03.jpg',
        contributorVerdict: 'pending',
        provenance: 'synthetic_demo',
      },
    ],
    unobservableProperties: [
      'Exact doorway clear width in centimetres (obscured by deep shadow and camera angle)',
      'Exact height of the recessed porch threshold/plinth edge',
      'Whether interior lighting turns on earlier in the day or evening',
      'Whether both wooden leaves open freely without a central removable mullion',
    ],
    matchCategories: ['public_building', 'library', 'hall', 'civic', 'community', 'museum'],
    matchKeywords: ['public building', 'unclear width', 'shadow', 'lighting', 'doorway', 'library', 'unknown'],
  },
  {
    scenarioId: 'syn_12_multi_entrance',
    buildingType: 'public_building',
    buildingTypeLabel: 'Public Building',
    fictionalPlaceTitle: 'Simulated Civic Centre (Fictional)',
    intendedVisualConditions:
      'Wide frontage showing two entrances side-by-side: a main left portico with four granite steps and no ramp, and a right secondary glazed doorway with a smooth wide paved ramp and continuous stainless handrails.',
    routeSummary:
      'Fictional walkthrough demonstrating entrance-level contrast on one building: the left main portico requires climbing four granite steps, while the right secondary doorway provides a wide step-free ramp with handrails.',
    frames: [
      path.join(parentArt, 'syn_12_dropoff_1797780195507.png'),
      path.join(parentArt, 'syn_12_midroute_1797780228828.png'),
      path.join(parentArt, 'syn_12_entrance_1797780248709.png'),
    ],
    timestamps: [
      { start: '00:00', end: '00:19', feature: 'Two side-by-side gates', description: 'Wide driveway view comparing the stepped left portico against the ramped right doorway.' },
      { start: '00:20', end: '00:39', feature: 'Left entrance: 4 steps', description: 'Main left portico ascends four grey granite steps with no ramp and no handrail.' },
      { start: '00:40', end: '00:59', feature: 'Right entrance: ramp', description: 'Secondary right glazed entrance features a wide paved ramp with continuous stainless steel handrails.' },
    ],
    positives: ['ramp_present', 'handrail_present', 'level_entrance'],
    expectedObservations: [
      {
        findingId: 'syn_fnd_12_1',
        auditId: 'syn_12_multi_entrance',
        type: 'steps',
        start: '00:20',
        end: '00:39',
        startSeconds: 20,
        severity: 5,
        confidence: 'high',
        description: 'Left main entrance has four grey granite steps with no handrail; step-free travellers must use the right-hand ramped glazed entrance instead.',
        estimate: { quantity: 'step_count', value: 4, basis: 'Visual count of granite steps on left portico (synthetic simulation)', isMeasured: false },
        alternativesSeen: ['Right-hand secondary glazed entrance provides a gentle wide paved ramp with continuous stainless handrails'],
        framePath: 'thumbs/syn_12_multi_entrance_02.jpg',
        frameUrl: '/media/synthetic/thumbs/syn_12_multi_entrance_02.jpg',
        contributorVerdict: 'pending',
        provenance: 'synthetic_demo',
      },
    ],
    unobservableProperties: [
      'Whether the right-hand secondary glazed entrance stays unlocked during all public hours',
      'Exact ramp gradient ratio and clear width in centimetres',
      'Internal hallway link between the two entrances',
    ],
    matchCategories: ['public_building', 'civic', 'government_office', 'hospital', 'office'],
    matchKeywords: ['multiple entrances', 'two gates', 'step-free', 'stairs', 'alternate entrance', 'ramp'],
  },
];

function buildVideo(sc) {
  for (const frame of sc.frames) {
    if (!fs.existsSync(frame)) {
      throw new Error(`Missing keyframe for ${sc.scenarioId}: ${frame}`);
    }
  }

  // Export 3 web-optimized thumbnails (1280x720 JPEG)
  sc.frames.forEach((frame, idx) => {
    const thumbPath = path.join(thumbsDir, `${sc.scenarioId}_0${idx + 1}.jpg`);
    execFileSync(
      ffmpegPath,
      [
        '-i', frame,
        '-vf', 'scale=960:540:force_original_aspect_ratio=increase,crop=960:540',
        '-q:v', '4',
        '-y', thumbPath,
      ],
      { stdio: 'pipe' },
    );
  });

  // Encode continuous 60-second walkthrough MP4 (3 shots x 20.6s with 0.9s smooth crossfade = 60.0s exact)
  // Uses 12fps output for fast encoding + compact file size while keeping smooth forward walking motion.
  const fps = 12;
  const shotFrames = 247; // ~20.58s each; xfade offsets at 19.68s and 39.36s -> ~59.94s (~60s)
  const outVideo = path.join(outDir, `${sc.scenarioId}_synthetic.mp4`);

  const args = [];
  for (const frame of sc.frames) {
    args.push('-i', frame);
  }

  const filters = sc.frames.map(
    (_, i) =>
      `[${i}:v]scale=1344:756:force_original_aspect_ratio=increase,crop=1344:756,zoompan=z='min(1.0+on*0.00052,1.12)':d=${shotFrames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)+sin(on/8)*3':s=960x540:fps=${fps},setsar=1,format=yuv420p[v${i}]`,
  );
  filters.push('[v0][v1]xfade=transition=fade:duration=0.9:offset=19.68[x1]');
  filters.push('[x1][v2]xfade=transition=fade:duration=0.9:offset=39.36[vout]');

  args.push(
    '-filter_complex', filters.join(';'),
    '-map', '[vout]',
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-crf', '28',
    '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    '-an',
    '-y',
    outVideo,
  );

  execFileSync(ffmpegPath, args, { stdio: 'pipe' });

  const sizeMb = (fs.statSync(outVideo).size / (1024 * 1024)).toFixed(2);
  console.log(`[OK] ${sc.scenarioId}_synthetic.mp4 (${sizeMb} MB)`);

  // Write separate metadata JSON file
  const metadata = {
    scenarioId: sc.scenarioId,
    provenance: 'synthetic_demo',
    isSyntheticSimulation: true,
    buildingType: sc.buildingType,
    buildingTypeLabel: sc.buildingTypeLabel,
    fictionalPlaceTitle: sc.fictionalPlaceTitle,
    intendedVisualConditions: sc.intendedVisualConditions,
    durationSeconds: 60,
    videoFilename: `${sc.scenarioId}_synthetic.mp4`,
    videoUrl: `/media/synthetic/${sc.scenarioId}_synthetic.mp4`,
    thumbnailUrl: `/media/synthetic/thumbs/${sc.scenarioId}_01.jpg`,
    routeSummary: sc.routeSummary,
    timestamps: sc.timestamps,
    positives: sc.positives,
    expectedObservations: sc.expectedObservations,
    unobservableProperties: sc.unobservableProperties,
    matchCategories: sc.matchCategories,
    matchKeywords: sc.matchKeywords,
    disclaimer:
      'Synthetic AI-generated simulation video for software testing and model evaluation only. Not a recording of a real building and never published as a real accessibility audit.',
  };

  fs.writeFileSync(
    path.join(outDir, `${sc.scenarioId}.meta.json`),
    JSON.stringify(metadata, null, 2),
    'utf8',
  );
}

console.log(`Building ${SCENARIOS.length} synthetic 60-second walkthrough videos into ${outDir}...`);
for (const sc of SCENARIOS) {
  buildVideo(sc);
}
console.log('Done! All 12 synthetic videos, 36 thumbnails, and 12 .meta.json files generated.');
