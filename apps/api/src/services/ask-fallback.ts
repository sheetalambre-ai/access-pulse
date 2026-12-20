import type { GoogleGenAI } from '@google/genai';
import {
  type Audit,
  type BarrierType,
  type EntranceSummaryCard,
  type Finding,
  type LanguageCode,
  type MobilityProfile,
  type Place,
  type PositiveFeature,
  type PositiveType,
  type VerdictStatus,
} from '@accesspulse/shared';
import { MODEL_CONFIG, getGenAIClient, hasGeminiApiKey } from '../config/models.js';
import type { StorageBundle } from '../storage/index.js';
import { buildEntranceSummaryCard, sortEntranceCardsBestFirst } from '../verdict/index.js';
import { ServiceError } from './errors.js';
import {
  normalizePlaceNameKey,
  searchPlacesWithBaseline,
} from './places-service.js';
import { stripTimestampsForSpeech, synthesizeSpeech } from './tts-service.js';
import { localizeAccessibilityText } from './localize.js';

export interface AskFallbackRequest {
  queryText?: string;
  audioBuffer?: Buffer;
  audioMimeType?: string;
  language: LanguageCode;
  profile: MobilityProfile;
  placeId?: string;
  includeAudio?: boolean;
}

export interface AskFallbackResponse {
  transcript: string;
  answerText: string;
  audioBase64: string;
  citedPlaceId?: string;
  citedEntranceId?: string;
  citedFindingId?: string;
}

interface HydratedEntranceRecord {
  card: EntranceSummaryCard;
  audit: Audit | null;
  activeFindings: Finding[];
  positives: PositiveFeature[];
  unclear: string[];
}

type TopicKey =
  | 'restroom'
  | 'parking'
  | 'lift'
  | 'tactile'
  | 'ramp'
  | 'steps'
  | 'handrail'
  | 'kerb'
  | 'drain'
  | 'door_width'
  | 'lighting'
  | 'seating'
  | 'unclear';

interface TopicDescriptor {
  key: TopicKey;
  labelEn: string;
  labelHi: string;
  labelMr: string;
  pattern: RegExp;
  barrierTypes: BarrierType[];
  positiveTypes: PositiveType[];
  unclearKeywords: RegExp;
}

const TOPIC_DESCRIPTORS: TopicDescriptor[] = [
  {
    key: 'unclear',
    labelEn: 'Unshown route details',
    labelHi: 'वीडियो में न दिखी जानकारी',
    labelMr: 'व्हिडिओमध्ये न दिसलेली माहिती',
    pattern:
      /what\s+did\s+the\s+video\s+not\s+show|not\s+shown\s+in\s+video|what\s+was\s+unclear|क्या\s+साफ़\s+नहीं\s+दिखा|काय\s+स्पष्ट\s+दिसले\s+नाही/i,
    barrierTypes: [],
    positiveTypes: [],
    unclearKeywords: /.+/,
  },
  {
    key: 'restroom',
    labelEn: 'Restroom / toilet accessibility',
    labelHi: 'शौचालय की सुविधा',
    labelMr: 'स्वच्छतागृहाची सुविधा',
    pattern: /\b(restrooms?|washrooms?|toilets?|lavator(?:y|ies)|bathrooms?)\b|शौचालय|वॉशरूम|स्वच्छतागृह/i,
    barrierTypes: [],
    positiveTypes: [],
    unclearKeywords: /\b(restroom|washroom|toilet|lavatory|bathroom)\b/i,
  },
  {
    key: 'parking',
    labelEn: 'Accessible parking',
    labelHi: 'पार्किंग सुविधा',
    labelMr: 'पार्किंग सुविधा',
    pattern: /\b(parking|car\s*park)\b|पार्किंग/i,
    barrierTypes: ['vehicle_obstruction'],
    positiveTypes: [],
    unclearKeywords: /\bparking\b/i,
  },
  {
    key: 'lift',
    labelEn: 'Lift / elevator',
    labelHi: 'लिफ़्ट',
    labelMr: 'लिफ्ट',
    pattern: /\b(lifts?|elevators?)\b|लिफ़्ट|लिफ्ट|उद्वाहन/i,
    barrierTypes: [],
    positiveTypes: ['lift'],
    unclearKeywords: /\b(lift|elevator)\b/i,
  },
  {
    key: 'tactile',
    labelEn: 'Tactile paving',
    labelHi: 'स्पर्श टाइल (टैक्टाइल पथ)',
    labelMr: 'स्पर्श टाइल्स',
    pattern: /\b(tactile|braille|guiding\s+tiles?|guiding\s+path|warning\s+tiles?)\b|स्पर्श|टैक्टाइल/i,
    barrierTypes: ['no_tactile'],
    positiveTypes: ['tactile'],
    unclearKeywords: /\b(tactile|braille)\b/i,
  },
  {
    key: 'ramp',
    labelEn: 'Ramp access',
    labelHi: 'रैंप',
    labelMr: 'रॅम्प',
    pattern: /\b(ramps?|slopes?|gradients?)\b|रैंप|रॅम्प|ढलान/i,
    barrierTypes: ['steep_ramp', 'ramp_obstructed'],
    positiveTypes: ['ramp'],
    unclearKeywords: /\b(ramp|slope|gradient)\b/i,
  },
  {
    key: 'steps',
    labelEn: 'Steps / step-free entry',
    labelHi: 'सीढ़ियाँ / समतल प्रवेश',
    labelMr: 'पायऱ्या / समतल प्रवेश',
    pattern: /\b(steps?|stairs?|staircase|step[\s-]?free|level\s+entry)\b|सीढ़ी|सीढ़ियाँ|पायऱ्या|पायरी/i,
    barrierTypes: ['steps'],
    positiveTypes: ['level_entry', 'ramp', 'lift'],
    unclearKeywords: /\b(steps?|stairs?)\b/i,
  },
  {
    key: 'handrail',
    labelEn: 'Handrails',
    labelHi: 'रेलिंग / हैंडरेल',
    labelMr: 'रेलिंग / कठडा',
    pattern: /\b(handrails?|railings?|banisters?)\b|रेलिंग|हैंडरेल|कठडा/i,
    barrierTypes: ['no_handrail'],
    positiveTypes: ['handrail'],
    unclearKeywords: /\b(handrail|railing)\b/i,
  },
  {
    key: 'kerb',
    labelEn: 'Kerb cut / drop-off edge',
    labelHi: 'फुटपाथ किनारा (कर्ब)',
    labelMr: 'फुटपाथ कडा',
    pattern: /\b(kerbs?|curbs?)\b|कर्ब/i,
    barrierTypes: ['kerb'],
    positiveTypes: ['level_entry'],
    unclearKeywords: /\b(kerb|curb)\b/i,
  },
  {
    key: 'drain',
    labelEn: 'Drains or gratings',
    labelHi: 'नाली या जाली',
    labelMr: 'नाला किंवा जाळी',
    pattern: /\b(drains?|gratings?|gutters?|gaps?)\b|नाली|गटर/i,
    barrierTypes: ['open_drain', 'gap_or_grating'],
    positiveTypes: [],
    unclearKeywords: /\b(drain|grating|gutter|gap)\b/i,
  },
  {
    key: 'door_width',
    labelEn: 'Door / passage width',
    labelHi: 'दरवाज़े या रास्ते की चौड़ाई',
    labelMr: 'दरवाजा किंवा मार्गाची रुंदी',
    pattern: /\b(doors?|narrow|width|clearance)\b|दरवाज़ा|दरवाजा|चौड़ाई|रुंदी/i,
    barrierTypes: ['door_heavy_or_narrow', 'narrow_passage', 'vehicle_obstruction'],
    positiveTypes: [],
    unclearKeywords: /\b(door|width|narrow|corridor|counter)\b/i,
  },
  {
    key: 'lighting',
    labelEn: 'Lighting',
    labelHi: 'रोशनी',
    labelMr: 'प्रकाश',
    pattern: /\b(lighting|lights?|dark|dim|night|evening)\b|रोशनी|अंधेरा|प्रकाश/i,
    barrierTypes: ['poor_lighting'],
    positiveTypes: [],
    unclearKeywords: /\b(lighting|light|night|evening|dark)\b/i,
  },
  {
    key: 'seating',
    labelEn: 'Rest seating',
    labelHi: 'बैठने की व्यवस्था',
    labelMr: 'बसण्याची सोय',
    pattern: /\b(seating|seats?|bench|benches)\b|बैठने|बेंच|आसन/i,
    barrierTypes: [],
    positiveTypes: ['seating'],
    unclearKeywords: /\b(seat|seating|bench)\b/i,
  },
];

const VERDICT_WORD: Record<LanguageCode, Record<VerdictStatus, string>> = {
  en: {
    usable: 'Usable',
    usable_with_help: 'Usable with help',
    not_usable: 'Not usable',
    unknown: 'Not recorded',
  },
  hi: {
    usable: 'उपयोगी',
    usable_with_help: 'मदद के साथ उपयोगी',
    not_usable: 'उपयोगी नहीं',
    unknown: 'रिकॉर्ड नहीं किया गया',
  },
  mr: {
    usable: 'वापरण्यास योग्य',
    usable_with_help: 'मदतीने वापरण्यास योग्य',
    not_usable: 'वापरण्यास अयोग्य',
    unknown: 'नोंदवलेले नाही',
  },
};

const DETAILS_CUE: Record<LanguageCode, string> = {
  en: 'Want the details?',
  hi: 'क्या विस्तार से सुनना चाहेंगे?',
  mr: 'सविस्तर माहिती हवी का?',
};

const STALE_NOTE: Record<LanguageCode, string> = {
  en: 'Check may be outdated.',
  hi: 'यह जानकारी पुरानी हो सकती है।',
  mr: 'ही माहिती जुनी असू शकते.',
};

const PLACE_SEARCH_STOP_WORDS = new Set([
  'the', 'is', 'are', 'can', 'i', 'get', 'into', 'to', 'at', 'of', 'for', 'a', 'an', 'in',
  'by', 'with', 'wheelchair', 'walker', 'ramp', 'entrance', 'entrances', 'gate', 'gates',
  'door', 'doors', 'step', 'steps', 'accessible', 'access', 'check', 'how', 'about',
  'what', 'which', 'there', 'near', 'please', 'tell', 'me', 'my', 'go', 'use', 'usable',
  'and', 'or', 'on', 'do', 'does', 'have', 'has', 'any', 'blocked', 'open', 'lift',
  'elevator', 'tactile', 'path', 'toilet', 'restroom', 'washroom', 'parking', 'lighting',
  'handrail', 'kerb', 'drain', 'main', 'east', 'west', 'north', 'south', 'rear', 'side',
  'opd', 'video', 'show', 'not',
]);

const GENERIC_PLACE_TOKENS = new Set([
  'hall', 'building', 'road', 'rd', 'main', 'office', 'clinic', 'hospital',
  'station', 'center', 'centre', 'plaza', 'mall', 'complex', 'park', 'pune',
  'maharashtra', 'india',
]);

const DEVANAGARI_ALIAS_ENTRIES: Array<[RegExp, string]> = [
  [/रूबी|रुबी/g, ' ruby '],
  [/हॉल|हाल/g, ' hall '],
  [/क्लिनिक|क्लिनिकमध्ये|क्लिनिकला/g, ' clinic '],
  [/ससून|सासून/g, ' sassoon '],
  [/पुणे\s*महानगरपालिका|महानगरपालिका|महापालिका|पीएमसी/g, ' pmc '],
  [/शिवाजीनगर/g, ' shivajinagar '],
  [/मेट्रो/g, ' metro '],
  [/स्टेशन|स्थानक/g, ' station '],
  [/अस्पताल|रुग्णालय/g, ' hospital '],
  [/ओपीडी/g, ' opd '],
  [/मुख्य\s*(?:गेट|द्वार|प्रवेशद्वार)/g, ' main gate '],
  [/गेट\s*[१1]/g, ' gate 1 '],
  [/गेट\s*[२2]/g, ' gate 2 '],
  [/गेट\s*[३3]/g, ' gate 3 '],
  [/गेट\s*[४4]/g, ' gate 4 '],
  [/पूर्व/g, ' east '],
  [/पश्चिम/g, ' west '],
  [/उत्तर/g, ' north '],
  [/दक्षिण/g, ' south '],
  [/पिछला|मागील/g, ' rear '],
];

function transliterateDevanagariKeywords(input: string): string {
  let out = input;
  for (const [pattern, replacement] of DEVANAGARI_ALIAS_ENTRIES) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

async function transcribeAudioQuery(
  audioBuffer: Buffer,
  mimeType: string,
  language: LanguageCode,
  options?: { client?: Pick<GoogleGenAI, 'models'> },
): Promise<string> {
  if (!options?.client && !hasGeminiApiKey()) {
    throw new ServiceError(
      'GEMINI_API_KEY is not configured to transcribe voice queries.',
      503,
      'GEMINI_KEY_MISSING',
    );
  }

  const client = options?.client ?? getGenAIClient({ beta: true });
  const prompt = `Transcribe this short spoken accessibility question accurately. Expected language hint: ${language}. Output only the transcribed text.`;

  try {
    const response = await client.models.generateContent({
      model: MODEL_CONFIG.transcribe,
      contents: [
        {
          inlineData: {
            data: audioBuffer.toString('base64'),
            mimeType: mimeType || 'audio/webm',
          },
        },
        prompt,
      ],
    });

    const parts = response.candidates?.[0]?.content?.parts ?? [];
    const joined = parts
      .map((p) => {
        const partWithTx = p as { audioTranscription?: { text?: string }; text?: string };
        return partWithTx.audioTranscription?.text ?? partWithTx.text ?? '';
      })
      .filter((t) => t.trim().length > 0)
      .join(' ')
      .trim();

    return joined || (response.text ?? '').trim();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new ServiceError(`Audio transcription failed: ${msg}`, 502, 'TRANSCRIBE_FAILED');
  }
}

async function resolveTargetPlace(
  storage: StorageBundle,
  queryText: string,
  placeId?: string,
): Promise<Place | null> {
  if (placeId) {
    const direct = await storage.repo.getPlace(placeId);
    if (direct) return direct;
  }

  const trimmed = queryText.trim();
  if (!trimmed) return null;

  const transliterated = transliterateDevanagariKeywords(trimmed);

  // 1. Direct substring match on local places
  const localDirect = await storage.repo.searchPlaces(trimmed);
  if (localDirect[0]) return localDirect[0];

  const allLocal = await storage.repo.searchPlaces();
  const tokens = transliterated
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 2 && !PLACE_SEARCH_STOP_WORDS.has(tok));

  if (tokens.length > 0) {
    let bestPlace: Place | null = null;
    let bestScore = 0;
    let bestDistinctive = 0;

    for (const place of allLocal) {
      const haystack = `${place.name} ${place.formattedAddress} ${place.category ?? ''}`.toLowerCase();
      // Support abbreviations like "pmc" matching "(PMC)"
      let score = 0;
      let distinctive = 0;
      for (const tok of tokens) {
        if (haystack.includes(tok)) {
          score += 1;
          if (!GENERIC_PLACE_TOKENS.has(tok)) distinctive += 1;
        }
      }
      if (
        distinctive > bestDistinctive ||
        (distinctive === bestDistinctive && score > bestScore)
      ) {
        bestDistinctive = distinctive;
        bestScore = score;
        bestPlace = place;
      }
    }

    if (bestPlace && bestDistinctive > 0 && (bestScore >= 1 || tokens.length === 1)) {
      return bestPlace;
    }
  }

  // 2. Fallback to Google Places API (New) when configured
  const remoteSearch = await searchPlacesWithBaseline(storage.repo, { q: trimmed });
  const first = remoteSearch[0] ?? null;
  if (!first) return null;

  const normFirst = normalizePlaceNameKey(first.name);
  const matchingLocal = allLocal.find((p) => {
    const normLocal = normalizePlaceNameKey(p.name);
    return (
      normFirst === normLocal ||
      (normLocal.length >= 10 && normFirst.includes(normLocal)) ||
      (normFirst.length >= 10 && normLocal.includes(normFirst))
    );
  });
  return matchingLocal ?? first;
}

type GateResolution =
  | { kind: 'none' }
  | { kind: 'matched'; record: HydratedEntranceRecord }
  | { kind: 'unrecorded_gate'; requestedGateLabel: string };

function resolveRequestedGate(
  queryText: string,
  records: HydratedEntranceRecord[],
): GateResolution {
  const norm = transliterateDevanagariKeywords(queryText).toLowerCase();

  // 1. Explicit numbered gate (e.g., "gate 1", "gate 2", "gate 3")
  const gateNumMatch = /\bgate\s*(?:no\.?\s*|number\s*)?(\d+)\b/i.exec(norm);
  if (gateNumMatch) {
    const num = gateNumMatch[1]!;
    const exactGateRe = new RegExp(`\\bgate\\s*${num}\\b`, 'i');
    const found = records.find((r) => exactGateRe.test(r.card.entrance.label));
    if (found) return { kind: 'matched', record: found };
    return { kind: 'unrecorded_gate', requestedGateLabel: `Gate ${num}` };
  }

  // 2. Directional / named gate cues ("main gate", "east side", "west gate", "north gate", "south gate", "rear gate", "opd")
  const namedCues: Array<{ pattern: RegExp; matchLabel: RegExp; display: string }> = [
    {
      pattern: /\bmain\s+(?:citizen\s+)?(?:gate|entrance|door)\b/i,
      matchLabel: /\bmain\b/i,
      display: 'Main Gate',
    },
    {
      pattern: /\b(?:east(?:\s+side)?(?:\s+ramp|\s+gate|\s+entrance)?|opd(?:\s+ramp|\s+gate|\s+entrance)?)\b/i,
      matchLabel: /\b(east|opd)\b/i,
      display: 'East / OPD Entrance',
    },
    {
      pattern: /\bwest(?:\s+side)?\s+(?:gate|entrance|ramp|door)\b/i,
      matchLabel: /\bwest\b/i,
      display: 'West Gate',
    },
    {
      pattern: /\bnorth(?:\s+side)?\s+(?:gate|entrance|ramp|door)\b/i,
      matchLabel: /\bnorth\b/i,
      display: 'North Gate',
    },
    {
      pattern: /\bsouth(?:\s+side)?\s+(?:gate|entrance|ramp|door)\b/i,
      matchLabel: /\bsouth\b/i,
      display: 'South Gate',
    },
    {
      pattern: /\b(?:rear|back)\s+(?:gate|entrance|ramp|door)\b/i,
      matchLabel: /\b(rear|back)\b/i,
      display: 'Rear Gate',
    },
  ];

  for (const cue of namedCues) {
    if (cue.pattern.test(norm)) {
      const found = records.find((r) => cue.matchLabel.test(r.card.entrance.label));
      if (found) return { kind: 'matched', record: found };
      return { kind: 'unrecorded_gate', requestedGateLabel: cue.display };
    }
  }

  return { kind: 'none' };
}

function detectTopics(queryText: string): TopicDescriptor[] {
  const norm = transliterateDevanagariKeywords(queryText);
  return TOPIC_DESCRIPTORS.filter((d) => d.pattern.test(queryText) || d.pattern.test(norm));
}

function formatBlockedEntrancesWarning(
  blocked: HydratedEntranceRecord[],
  excludeEntranceId: string | undefined,
  language: LanguageCode,
): string {
  const relevant = blocked.filter((b) => b.card.entrance.entranceId !== excludeEntranceId);
  if (relevant.length === 0) return '';

  const summaries = relevant.map((b) => {
    const top = b.card.verdict.decidingFindings[0];
    const detail = top ? top.description.replace(/\.$/, '') : b.card.verdict.oneLineReason;
    return `${b.card.entrance.label} (${detail})`;
  });

  if (language === 'hi') {
    return `ध्यान दें — अवरुद्ध प्रवेश द्वार से बचें: ${summaries.join('; ')}।`;
  }
  if (language === 'mr') {
    return `लक्षात ठेवा — अडथळा असलेले प्रवेशद्वार टाळा: ${summaries.join('; ')}.`;
  }
  return `Avoid blocked entrance${relevant.length > 1 ? 's' : ''}: ${summaries.join('; ')}.`;
}

function buildNoPlaceReply(queryText: string, language: LanguageCode): string {
  if (language === 'hi') {
    return 'इस स्थान का डेटा अभी रिकॉर्ड नहीं किया गया है। कृपया किसी जाँचे गए स्थान का नाम लें या छोटा रूट वीडियो रिकॉर्ड करें।';
  }
  if (language === 'mr') {
    return 'या ठिकाणाची माहिती अद्याप नोंदवलेली नाही. कृपया ठिकाणाचे नाव सांगा किंवा मार्ग व्हिडिओ नोंदवा.';
  }
  const clean = queryText.trim().slice(0, 60);
  return `I could not find a checked place for "${clean}" — accessibility data is not recorded yet. Ask a volunteer to film the entrance.`;
}

function formatRetrievedIstShort(iso: string): string {
  try {
    const dt = new Date(iso);
    if (!Number.isFinite(dt.getTime())) return iso;
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(dt);
  } catch {
    return iso.slice(0, 10);
  }
}

function buildUnrecordedPlaceReply(place: Place, language: LanguageCode): string {
  const retrievedOn = formatRetrievedIstShort(new Date().toISOString());
  const opts = place.googleAccessibilityOptions ?? {};
  const listedYes: string[] = [];
  const listedNo: string[] = [];

  const checkOpt = (val: boolean | undefined, en: string, hi: string, mr: string) => {
    const label = language === 'hi' ? hi : language === 'mr' ? mr : en;
    if (val === true) listedYes.push(label);
    else if (val === false) listedNo.push(label);
  };

  checkOpt(opts.wheelchairAccessibleEntrance, 'wheelchair entrance', 'व्हीलचेयर प्रवेश', 'व्हीलचेअर प्रवेश');
  checkOpt(opts.wheelchairAccessibleParking, 'accessible parking', 'पार्किंग', 'पार्किंग');
  checkOpt(opts.wheelchairAccessibleRestroom, 'accessible restroom', 'शौचालय', 'स्वच्छतागृह');
  checkOpt(opts.wheelchairAccessibleSeating, 'accessible seating', 'बैठने की व्यवस्था', 'बसण्याची सोय');

  if (language === 'hi') {
    const baseline =
      listedYes.length > 0 || listedNo.length > 0
        ? `बाहरी स्रोत Google Places के अनुसार (${retrievedOn} को प्राप्त) ${listedYes.length > 0 ? `उपलब्ध: ${listedYes.join(', ')}` : ''}${listedYes.length > 0 && listedNo.length > 0 ? '; ' : ''}${listedNo.length > 0 ? `सूचीबद्ध नहीं: ${listedNo.join(', ')}` : ''}।`
        : 'Google Places पर भी प्रवेश की पुष्टि नहीं मिली।';
    return `${place.name} का कोई प्रमाणित प्रवेश ऑडिट अभी उपलब्ध नहीं है और हाल के कोई सामुदायिक अपडेट नहीं हैं। ${baseline} ड्रॉप-ऑफ़ से दरवाज़े तक का रास्ता स्वतंत्र रूप से सत्यापित नहीं है — गेट पर कैमरा असिस्ट से फ़ोटो जाँचें या छोटा रूट वीडियो रिकॉर्ड करें।`;
  }
  if (language === 'mr') {
    const baseline =
      listedYes.length > 0 || listedNo.length > 0
        ? `बाह्य स्रोत Google Places नुसार (${retrievedOn} रोजी मिळालेले) ${listedYes.length > 0 ? `उपलब्ध: ${listedYes.join(', ')}` : ''}${listedYes.length > 0 && listedNo.length > 0 ? '; ' : ''}${listedNo.length > 0 ? `नमूद नाही: ${listedNo.join(', ')}` : ''}.`
        : 'Google Places वरही प्रवेशाची नोंद उपलब्ध नाही.';
    return `${place.name} चे कोणतेही पडताळलेले प्रवेशद्वार ऑडिट अद्याप उपलब्ध नाही आणि अलीकडील समुदाय अपडेट्स नाहीत. ${baseline} ड्रॉप-ऑफ ते दारापर्यंतचा मार्ग स्वतंत्रपणे तपासलेला नाही — गेटवर कॅमेरा असिस्टने फोटो तपासा किंवा लहान मार्ग व्हिडिओ नोंदवा.`;
  }
  const baseline =
    listedYes.length > 0 || listedNo.length > 0
      ? `External source — Google Places (retrieved on ${retrievedOn}) lists ${listedYes.length > 0 ? `available: ${listedYes.join(', ')}` : ''}${listedYes.length > 0 && listedNo.length > 0 ? '; ' : ''}${listedNo.length > 0 ? `not listed: ${listedNo.join(', ')}` : ''}.`
      : 'No Google Places accessibility attributes are listed either.';
  return `No verified entrance audit is available yet for ${place.name}, and no recent community updates are available. ${baseline} The entrance-to-drop-off route has not been independently verified — use Camera Assist at the gate or film a 60-second route video.`;
}

function topicLabelForLang(topic: TopicDescriptor, language: LanguageCode): string {
  if (language === 'hi') return topic.labelHi;
  if (language === 'mr') return topic.labelMr;
  return topic.labelEn;
}

function evaluateTopicOnRecord(
  topic: TopicDescriptor,
  record: HydratedEntranceRecord,
  language: LanguageCode,
): {
  recorded: boolean;
  summary: string;
  matchedFindingId?: string;
} {
  if (!record.audit || record.card.verdict.status === 'unknown') {
    const label = topicLabelForLang(topic, language);
    return {
      recorded: false,
      summary:
        language === 'hi'
          ? `${record.card.entrance.label} के लिए ${label} अभी रिकॉर्ड नहीं किया गया है।`
          : language === 'mr'
            ? `${record.card.entrance.label} साठी ${label} अद्याप नोंदवलेले नाही.`
            : `${label} is not recorded for ${record.card.entrance.label}.`,
    };
  }

  if (topic.key === 'unclear') {
    if (record.unclear.length === 0) {
      return {
        recorded: true,
        summary:
          language === 'hi'
            ? `${record.card.entrance.label} के वीडियो में कोई अस्पष्ट हिस्सा दर्ज नहीं है।`
            : language === 'mr'
              ? `${record.card.entrance.label} च्या व्हिडिओमध्ये कोणतीही अस्पष्ट बाब नोंदवलेली नाही.`
              : `No unshown items were flagged on ${record.card.entrance.label}.`,
      };
    }
    return {
      recorded: true,
      summary:
        language === 'hi'
          ? `${record.card.entrance.label} के वीडियो में यह रिकॉर्ड नहीं हो सका: ${record.unclear.join('; ')}।`
          : language === 'mr'
            ? `${record.card.entrance.label} च्या व्हिडिओमध्ये हे स्पष्ट दिसले नाही: ${record.unclear.join('; ')}.`
            : `Not recorded / not visible in the ${record.card.entrance.label} video: ${record.unclear.join('; ')}.`,
    };
  }

  const matchedFindings = record.activeFindings.filter((f) => topic.barrierTypes.includes(f.type));
  const matchedPositives = record.positives.filter((p) => topic.positiveTypes.includes(p.type));
  const matchedUnclear = record.unclear.find((u) => topic.unclearKeywords.test(u));

  // Special case: asking about steps on an audited entrance that has level_entry/ramp/lift and 0 steps
  if (topic.key === 'steps' && matchedFindings.length === 0 && matchedPositives.length > 0) {
    const pos = matchedPositives[0]!;
    return {
      recorded: true,
      summary:
        language === 'hi'
          ? `${record.card.entrance.label}: कोई सीढ़ी नहीं मिली — ${pos.description} (${pos.start})।`
          : language === 'mr'
            ? `${record.card.entrance.label}: पायऱ्या नाहीत — ${pos.description} (${pos.start}).`
            : `No steps on ${record.card.entrance.label} — ${pos.description} (${pos.start}).`,
    };
  }

  if (matchedFindings.length > 0 || matchedPositives.length > 0) {
    const parts: string[] = [];
    let matchedFindingId: string | undefined;

    for (const f of matchedFindings.slice(0, 2)) {
      if (!matchedFindingId) matchedFindingId = f.findingId;
      parts.push(`${f.description.replace(/\.$/, '')} (${f.start})`);
    }
    for (const p of matchedPositives.slice(0, 2)) {
      parts.push(`${p.description.replace(/\.$/, '')} (${p.start})`);
    }

    return {
      recorded: true,
      summary: `${record.card.entrance.label}: ${parts.join('; ')}.`,
      ...(matchedFindingId ? { matchedFindingId } : {}),
    };
  }

  const label = topicLabelForLang(topic, language);
  const unclearNote = matchedUnclear ? ` (${matchedUnclear})` : '';
  return {
    recorded: false,
    summary:
      language === 'hi'
        ? `${record.card.entrance.label} पर ${label} रिकॉर्ड नहीं किया गया है${unclearNote}।`
        : language === 'mr'
          ? `${record.card.entrance.label} वर ${label} नोंदवलेले नाही${unclearNote}.`
          : `${label} is not recorded for ${record.card.entrance.label}${unclearNote}.`,
  };
}

export async function handleAskFallback(
  req: AskFallbackRequest,
  storage: StorageBundle,
  options?: {
    client?: Pick<GoogleGenAI, 'models'>;
    enableGeminiPhrasing?: boolean;
  },
): Promise<AskFallbackResponse> {
  let transcript = (req.queryText ?? '').trim();

  if (!transcript && req.audioBuffer && req.audioBuffer.length > 0) {
    transcript = await transcribeAudioQuery(
      req.audioBuffer,
      req.audioMimeType ?? 'audio/webm',
      req.language,
      { client: options?.client },
    );
  }

  if (!transcript) {
    throw new ServiceError(
      'Please provide either a voice recording or a text question.',
      400,
      'EMPTY_QUERY',
    );
  }

  const place = await resolveTargetPlace(storage, transcript, req.placeId);

  let answerText: string;
  let citedPlaceId: string | undefined;
  let citedEntranceId: string | undefined;
  let citedFindingId: string | undefined;

  if (!place) {
    answerText = buildNoPlaceReply(transcript, req.language);
  } else {
    citedPlaceId = place.placeId;
    const entrances = await storage.repo.listEntrancesByPlace(place.placeId);

    if (entrances.length === 0) {
      answerText = buildUnrecordedPlaceReply(place, req.language);
    } else {
      const rawRecords: HydratedEntranceRecord[] = await Promise.all(
        entrances.map(async (entrance) => {
          if (!entrance.latestAuditId) {
            return {
              card: buildEntranceSummaryCard(entrance, [], req.profile),
              audit: null,
              activeFindings: [],
              positives: [],
              unclear: [],
            };
          }
          const audit = await storage.repo.getAudit(entrance.latestAuditId);
          if (!audit || audit.status !== 'confirmed') {
            return {
              card: buildEntranceSummaryCard(entrance, [], req.profile),
              audit: null,
              activeFindings: [],
              positives: [],
              unclear: [],
            };
          }
          const findings = await storage.repo.listFindingsByAudit(audit.auditId);
          const activeFindings = findings.filter((f) => f.contributorVerdict !== 'rejected');
          const card = buildEntranceSummaryCard(entrance, findings, req.profile, {
            auditId: audit.auditId,
            recordedAt: audit.recordedAt,
            positives: audit.positives,
            segments: audit.segments,
            unclear: audit.unclear,
            routeSummary: audit.routeSummary,
            hasVideo: Boolean(audit.videoPath),
          });
          return {
            card,
            audit,
            activeFindings,
            positives: audit.positives,
            unclear: audit.unclear,
          };
        }),
      );

      const sortedCards = sortEntranceCardsBestFirst(rawRecords.map((r) => r.card));
      const sortedRecords = sortedCards.map(
        (c) => rawRecords.find((r) => r.card.entrance.entranceId === c.entrance.entranceId)!,
      );

      const auditedRecords = sortedRecords.filter((r) => r.audit !== null);
      const blockedRecords = sortedRecords.filter((r) => r.card.verdict.status === 'not_usable');
      const bestRecord = sortedRecords[0]!;

      const gateResolution = resolveRequestedGate(transcript, sortedRecords);
      const topics = detectTopics(transcript);
      const cue = DETAILS_CUE[req.language];

      if (auditedRecords.length === 0) {
        answerText = buildUnrecordedPlaceReply(place, req.language);
      } else if (gateResolution.kind === 'unrecorded_gate') {
        citedEntranceId = bestRecord.card.entrance.entranceId;
        citedFindingId = bestRecord.card.verdict.decidingFindings[0]?.findingId;
        const bestWord = VERDICT_WORD[req.language][bestRecord.card.verdict.status];
        const blockedNote = formatBlockedEntrancesWarning(blockedRecords, undefined, req.language);

        if (req.language === 'hi') {
          answerText = `${place.name} पर ${gateResolution.requestedGateLabel} अभी रिकॉर्ड नहीं किया गया है। सबसे बेहतर जाँचा गया गेट: ${bestRecord.card.entrance.label} (${bestWord})। ${blockedNote} ${cue}`
            .replace(/\s+/g, ' ')
            .trim();
        } else if (req.language === 'mr') {
          answerText = `${place.name} येथे ${gateResolution.requestedGateLabel} अद्याप नोंदवलेले नाही. सर्वोत्तम तपासलेले प्रवेशद्वार: ${bestRecord.card.entrance.label} (${bestWord}). ${blockedNote} ${cue}`
            .replace(/\s+/g, ' ')
            .trim();
        } else {
          answerText = `${gateResolution.requestedGateLabel} is not recorded for ${place.name}. Best checked entrance: ${bestRecord.card.entrance.label} (${bestWord} — ${bestRecord.card.verdict.oneLineReason}). ${blockedNote} ${cue}`
            .replace(/\s+/g, ' ')
            .trim();
        }
      } else {
        const targetRecord =
          gateResolution.kind === 'matched' ? gateResolution.record : bestRecord;
        citedEntranceId = targetRecord.card.entrance.entranceId;
        citedFindingId = targetRecord.card.verdict.decidingFindings[0]?.findingId;

        // If user asked about a specific gate whose audit has not been recorded yet (e.g., PMC East Side Ramp Entrance)
        if (!targetRecord.audit || targetRecord.card.verdict.status === 'unknown') {
          const blockedNote = formatBlockedEntrancesWarning(
            blockedRecords,
            targetRecord.card.entrance.entranceId,
            req.language,
          );
          const altAudited = auditedRecords.find(
            (r) =>
              r.card.entrance.entranceId !== targetRecord.card.entrance.entranceId &&
              r.card.verdict.status !== 'not_usable',
          );
          const altText = altAudited
            ? req.language === 'en'
              ? `Try ${altAudited.card.entrance.label} (${VERDICT_WORD.en[altAudited.card.verdict.status]}).`
              : ''
            : '';

          if (req.language === 'hi') {
            answerText = `${place.name} — ${targetRecord.card.entrance.label} अभी रिकॉर्ड नहीं किया गया है। ${blockedNote} ${cue}`
              .replace(/\s+/g, ' ')
              .trim();
          } else if (req.language === 'mr') {
            answerText = `${place.name} — ${targetRecord.card.entrance.label} अद्याप नोंदवलेले नाही. ${blockedNote} ${cue}`
              .replace(/\s+/g, ' ')
              .trim();
          } else {
            answerText = `${targetRecord.card.entrance.label} at ${place.name} is not recorded yet. ${altText} ${blockedNote} ${cue}`
              .replace(/\s+/g, ' ')
              .trim();
          }
        } else if (topics.length > 0) {
          // Evaluate every requested topic accurately across the target gate (or best matching audited gate)
          const topicPieces: string[] = [];
          for (const topic of topics) {
            let evalRes = evaluateTopicOnRecord(topic, targetRecord, req.language);
            // If no specific gate was requested and bestRecord lacked this topic, check other audited entrances
            if (!evalRes.recorded && gateResolution.kind === 'none') {
              for (const candidate of auditedRecords) {
                if (candidate.card.entrance.entranceId === targetRecord.card.entrance.entranceId) {
                  continue;
                }
                const altEval = evaluateTopicOnRecord(topic, candidate, req.language);
                if (altEval.recorded) {
                  evalRes = altEval;
                  citedEntranceId = candidate.card.entrance.entranceId;
                  break;
                }
              }
            }
            if (evalRes.matchedFindingId && !citedFindingId) {
              citedFindingId = evalRes.matchedFindingId;
            } else if (evalRes.matchedFindingId) {
              citedFindingId = evalRes.matchedFindingId;
            }
            topicPieces.push(evalRes.summary);
          }

          const verdictWord = VERDICT_WORD[req.language][targetRecord.card.verdict.status];
          const stale = targetRecord.card.verdict.isStale ? ` ${STALE_NOTE[req.language]}` : '';
          const blockedNote = formatBlockedEntrancesWarning(
            blockedRecords,
            targetRecord.card.entrance.entranceId,
            req.language,
          );

          // If user asked about a blocked gate specifically, recommend a usable alternative if one exists
          const betterAlt =
            targetRecord.card.verdict.status === 'not_usable'
              ? auditedRecords.find((r) => r.card.verdict.status !== 'not_usable')
              : undefined;
          const betterAltNote = betterAlt
            ? req.language === 'hi'
              ? `इसके बजाय ${betterAlt.card.entrance.label} चुनें (${VERDICT_WORD.hi[betterAlt.card.verdict.status]})।`
              : req.language === 'mr'
                ? `त्याऐवजी ${betterAlt.card.entrance.label} वापरा (${VERDICT_WORD.mr[betterAlt.card.verdict.status]}).`
                : `Use ${betterAlt.card.entrance.label} instead (${VERDICT_WORD.en[betterAlt.card.verdict.status]}).`
            : '';

          answerText = `${place.name} (${verdictWord}) — ${topicPieces.join(' ')} ${betterAltNote} ${blockedNote}${stale} ${cue}`
            .replace(/\s+/g, ' ')
            .trim();
        } else {
          // General place or specific-gate usability question
          const verdictWord = VERDICT_WORD[req.language][targetRecord.card.verdict.status];
          const stale = targetRecord.card.verdict.isStale ? ` ${STALE_NOTE[req.language]}` : '';
          const reason = targetRecord.card.verdict.oneLineReason.replace(/\.$/, '').trim();
          const blockedNote = formatBlockedEntrancesWarning(
            blockedRecords,
            targetRecord.card.entrance.entranceId,
            req.language,
          );

          const betterAlt =
            targetRecord.card.verdict.status === 'not_usable'
              ? auditedRecords.find((r) => r.card.verdict.status !== 'not_usable')
              : undefined;
          const betterAltNote = betterAlt
            ? req.language === 'hi'
              ? `बेहतर विकल्प: ${betterAlt.card.entrance.label} (${VERDICT_WORD.hi[betterAlt.card.verdict.status]})।`
              : req.language === 'mr'
                ? `पर्यायी प्रवेशद्वार: ${betterAlt.card.entrance.label} (${VERDICT_WORD.mr[betterAlt.card.verdict.status]}).`
                : `Better option: ${betterAlt.card.entrance.label} (${VERDICT_WORD.en[betterAlt.card.verdict.status]}).`
            : '';

          if (req.language === 'hi') {
            answerText = `${place.name} — ${targetRecord.card.entrance.label}: ${verdictWord} (${reason})। ${betterAltNote} ${blockedNote}${stale} ${cue}`
              .replace(/\s+/g, ' ')
              .trim();
          } else if (req.language === 'mr') {
            answerText = `${place.name} — ${targetRecord.card.entrance.label}: ${verdictWord} (${reason}). ${betterAltNote} ${blockedNote}${stale} ${cue}`
              .replace(/\s+/g, ' ')
              .trim();
          } else {
            answerText = `${targetRecord.card.entrance.label} at ${place.name}: ${verdictWord} — ${reason}. ${betterAltNote} ${blockedNote}${stale} ${cue}`
              .replace(/\s+/g, ' ')
              .trim();
          }
        }
      }
    }
  }

  answerText = stripTimestampsForSpeech(answerText);

  if (req.language === 'hi' || req.language === 'mr') {
    answerText = await localizeAccessibilityText(answerText, req.language, {
      client: options?.client,
    });
  }

  let audioBase64 = '';
  if (req.includeAudio !== false) {
    try {
      const tts = await synthesizeSpeech(
        {
          text: answerText,
          language: req.language,
          speechRate: req.profile.speechRate,
        },
        storage,
        { client: options?.client },
      );
      audioBase64 = tts.audioBuffer.toString('base64');
    } catch {
      // Never fail captions/text answer if TTS is unavailable or API key is missing
      audioBase64 = '';
    }
  }

  return {
    transcript,
    answerText,
    audioBase64,
    ...(citedPlaceId ? { citedPlaceId } : {}),
    ...(citedEntranceId ? { citedEntranceId } : {}),
    ...(citedFindingId ? { citedFindingId } : {}),
  };
}
