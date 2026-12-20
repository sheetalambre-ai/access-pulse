import type { GoogleGenAI } from '@google/genai';
import {
  PROFILE_PRESETS,
  createProfileFromPreset,
  type AccessPulseCheckIn,
  type AskCompanionPayload,
  type Audit,
  type BarrierType,
  type EntranceSummaryCard,
  type Finding,
  type GooglePlaceSupplement,
  type LanguageCode,
  type LatestAvailableInformation,
  type MobilityProfile,
  type Place,
  type PositiveFeature,
  type PositiveType,
  type VerdictResult,
  type VerdictStatus,
} from '@accesspulse/shared';
import { MODEL_CONFIG, getGenAIClient, hasGeminiApiKey } from '../config/models.js';
import type { StorageBundle } from '../storage/index.js';
import { buildEntranceSummaryCard, sortEntranceCardsBestFirst } from '../verdict/index.js';
import { ServiceError } from './errors.js';
import {
  fetchGooglePlaceSupplement,
  normalizePlaceNameKey,
  searchPlacesWithBaseline,
} from './places-service.js';
import {
  buildLatestAvailableInformation,
  fetchGroundedPublicWebInfo,
} from './latest-info-service.js';
import { summarizeActivePulses } from './pulse-service.js';
import {
  buildAskCompanionPayload,
  detectAskIntent,
  detectInlineProfilePreset,
  extractDestinationQuery,
} from './ask-companion.js';
import { stripTimestampsForSpeech, synthesizeSpeech } from './tts-service.js';
import { localizeAccessibilityText } from './localize.js';
import { runScenarioDiscovery } from './discovery-service.js';

function isScenarioDiscoveryQuery(queryText: string): boolean {
  const q = queryText.toLowerCase();
  const hasDiscoverIntent =
    /\b(find|search|show|list|discover|recommend|where\s+can\s+i\s+go|nearby|near\s+me|suitable\s+for|which|what|any|is\s+there(?:\s+a|\s+any)?|are\s+there(?:\s+any)?|with|having|has|have)\b|खोजें|ढूँढें|ढूंढें|बताओ|जवळचे|आसपास|शोधा|कहाँ\s+जा\s+सकत|कहां\s+जा\s+सकत|कुठे\s+जाऊ\s+शकत|कुठल्या|कोणत्या|कोणते|कुठे|कोठे|किस|कौन\s*से|कौन\s*सी|कहाँ|कहां|आहे|आहेत|है|हैं|वाले|वाला|असलेले/i.test(q);
  const hasCategory =
    /\b(hospitals?|clinics?|banks?|atms?|restaurants?|food\s*courts?|malls?|railway|metro|stations?|government|offices?|public\s+buildings?|pharmacies?|cafes?|places?)\b|अस्पताल|हॉस्पिटल|रुग्णालय|दवाखाना|बैंक|बँक|रेस्टॉरंट|रेस्तरां|हॉटेल|फूड\s*कोर्ट|मॉल|मेट्रो|रेल्वे|रेलवे|सरकारी|कार्यालय|स्थान|जगह|ठिकाण/i.test(q);
  return hasDiscoverIntent && hasCategory;
}

async function hasExplicitLocalPlaceMatch(
  storage: StorageBundle,
  queryText: string,
): Promise<boolean> {
  const normQuery = transliterateDevanagariKeywords(queryText)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .trim();
  if (!normQuery) return false;

  const tokens = normQuery
    .split(/\s+/)
    .filter((tok) => tok.length >= 2 && !PLACE_SEARCH_STOP_WORDS.has(tok));
  if (tokens.length === 0) return false;

  const allLocal = await storage.repo.searchPlaces();
  for (const place of allLocal) {
    const haystack = `${place.name} ${place.formattedAddress}`.toLowerCase();
    let distinctiveHits = 0;
    for (const tok of tokens) {
      if (!GENERIC_PLACE_TOKENS.has(tok) && haystack.includes(tok)) {
        distinctiveHits += 1;
      }
    }
    if (distinctiveHits > 0) return true;
  }
  return false;
}

function localizeDiscoveryCategory(
  categoryLabel: string,
  language: LanguageCode,
): string {
  if (language === 'en') return categoryLabel;
  const lower = categoryLabel.toLowerCase();
  if (language === 'hi') {
    if (lower.includes('hospital') || lower.includes('clinic')) return 'अस्पताल और क्लिनिक';
    if (lower.includes('bank')) return 'बैंक';
    if (lower.includes('food court')) return 'फूड कोर्ट';
    if (lower.includes('restaurant')) return 'रेस्तरां';
    if (lower.includes('mall')) return 'शॉपिंग मॉल';
    if (lower.includes('metro')) return 'मेट्रो स्टेशन';
    if (lower.includes('railway')) return 'रेलवे स्टेशन';
    if (lower.includes('government')) return 'सरकारी कार्यालय';
    if (lower.includes('pharmacy')) return 'फार्मेसी';
    if (lower.includes('cafe')) return 'कैफ़े';
    return 'स्थान';
  }
  // Marathi
  if (lower.includes('hospital') || lower.includes('clinic')) return 'हॉस्पिटल आणि क्लिनिक';
  if (lower.includes('bank')) return 'बँक';
  if (lower.includes('food court')) return 'फूड कोर्ट';
  if (lower.includes('restaurant')) return 'रेस्टॉरंट';
  if (lower.includes('mall')) return 'शॉपिंग मॉल';
  if (lower.includes('metro')) return 'मेट्रो स्थानक';
  if (lower.includes('railway')) return 'रेल्वे स्थानक';
  if (lower.includes('government')) return 'सरकारी कार्यालय';
  if (lower.includes('pharmacy')) return 'मेडिकल स्टोअर';
  if (lower.includes('cafe')) return 'कॅफे';
  return 'ठिकाणे';
}

function formatSourceConflictWarning(
  place: Place,
  blockedRecords: HydratedEntranceRecord[],
  latestInfo: LatestAvailableInformation,
  language: LanguageCode,
): string {
  const googleSaysWheelchair =
    place.googleAccessibilityOptions?.wheelchairAccessibleEntrance === true;
  const hasAllBlockedConflict =
    googleSaysWheelchair &&
    Boolean(
      latestInfo.conflictNotice &&
        /Google Places lists a wheelchair-accessible entrance/i.test(latestInfo.conflictNotice),
    );
  const hasPulseConflict = Boolean(
    latestInfo.conflictNotice && /community Pulse reports/i.test(latestInfo.conflictNotice),
  );

  const parts: string[] = [];

  if (hasAllBlockedConflict) {
    if (language === 'hi') {
      parts.push(
        'Google Places पर व्हीलचेयर-सुलभ प्रवेश लिखा है, लेकिन AccessPulse के प्रमाणित रूट वीडियो में प्रवेश रोकने वाले अवरोध मिले हैं। प्रमाणित रूट वीडियो पर ही भरोसा करें।',
      );
    } else if (language === 'mr') {
      parts.push(
        'Google Places वर व्हीलचेअर-सुलभ प्रवेश नमूद आहे, पण AccessPulse च्या पडताळलेल्या मार्ग व्हिडिओमध्ये प्रवेश अडवणारे अडथळे आढळले आहेत. पडताळलेल्या मार्ग व्हिडिओवरच विश्वास ठेवा.',
      );
    } else {
      parts.push(
        'Google Places lists a wheelchair-accessible entrance, but AccessPulse verified audits found barriers blocking entry. Trust the verified route video.',
      );
    }
  } else if (googleSaysWheelchair && blockedRecords.length > 0) {
    const blockedNames = blockedRecords.map((b) => b.card.entrance.label).join(', ');
    if (language === 'hi') {
      parts.push(
        `ध्यान दें: Google Places पर व्हीलचेयर-सुलभ प्रवेश लिखा है, लेकिन AccessPulse के प्रमाणित रूट वीडियो में ${blockedNames} पर अवरोध मिले हैं — प्रमाणित रूट वीडियो पर भरोसा करें।`,
      );
    } else if (language === 'mr') {
      parts.push(
        `लक्षात ठेवा: Google Places वर व्हीलचेअर-सुलभ प्रवेश नमूद आहे, पण AccessPulse च्या पडताळलेल्या मार्ग व्हिडिओमध्ये ${blockedNames} वर अडथळे आढळले आहेत — पडताळलेल्या मार्ग व्हिडिओवर विश्वास ठेवा.`,
      );
    } else {
      parts.push(
        `Note: Google Places lists a wheelchair-accessible entrance here, but AccessPulse verified route video found barriers blocking ${blockedNames}. Trust the verified route video.`,
      );
    }
  }

  if (hasPulseConflict && latestInfo.conflictNotice) {
    parts.push(latestInfo.conflictNotice);
  }

  return parts.join(' ').trim();
}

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
  companion?: AskCompanionPayload;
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
  extractedDestination: string,
  placeId?: string,
  searchPlacesImpl?: typeof searchPlacesWithBaseline,
): Promise<Place | null> {
  if (placeId) {
    const direct = await storage.repo.getPlace(placeId);
    if (direct) return direct;
  }

  const trimmed = queryText.trim();
  const destQuery = extractedDestination.trim() || trimmed;
  if (!trimmed) return null;

  const transliterated = transliterateDevanagariKeywords(destQuery);

  // 1. Direct substring match on local places (try extracted destination first, then full query)
  const localDirect = await storage.repo.searchPlaces(destQuery);
  if (localDirect[0]) return localDirect[0];
  if (destQuery !== trimmed) {
    const localFull = await storage.repo.searchPlaces(trimmed);
    if (localFull[0]) return localFull[0];
  }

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

  // 2. Fallback to Google Places API (New) using the CLEAN extracted destination name
  const searchFn = searchPlacesImpl ?? searchPlacesWithBaseline;
  const remoteSearch = await searchFn(storage.repo, { q: destQuery });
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

function buildNoPlaceReply(
  destinationQuery: string,
  profile: MobilityProfile,
  language: LanguageCode,
): string {
  const clean = destinationQuery.trim().slice(0, 60);
  const profileLabel = PROFILE_PRESETS[profile.preset].label.toLowerCase();
  if (language === 'hi') {
    return `मुझे "${clean}" के लिए कोई सटीक स्थान या प्रमाणित प्रवेश जानकारी नहीं मिली। मैं अभी इसकी पुष्टि नहीं कर सकता कि रास्ता समतल है। नीचे दिए गए सवालों से आप पहले जगह पर फ़ोन करके पूछ सकते हैं, या पूरा पता व क्षेत्र का नाम जोड़कर दोबारा खोजें।`;
  }
  if (language === 'mr') {
    return `मला "${clean}" साठी अचूक ठिकाण किंवा पडताळलेली प्रवेश माहिती मिळाली नाही. मार्ग पायऱ्यांशिवाय आहे याची मी खात्री देऊ शकत नाही. खालील प्रश्नांनी तुम्ही जाण्यापूर्वी फोन करून विचारू शकता, किंवा परिसर/पत्त्यासह पुन्हा शोधा.`;
  }
  return `I could not locate "${clean}" or find verified ${profileLabel} entrance data yet, so I cannot confirm the route is step-free. Try adding the area name or road to narrow the search, or use the questions below to confirm access before travelling.`;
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

function buildUnrecordedPlaceReply(
  place: Place,
  profile: MobilityProfile,
  pulses: AccessPulseCheckIn[],
  googleSupplement: GooglePlaceSupplement | null,
  language: LanguageCode,
): string {
  const retrievedOn = formatRetrievedIstShort(googleSupplement?.retrievedAt ?? new Date().toISOString());
  const opts = place.googleAccessibilityOptions ?? {};
  const profileLabel = PROFILE_PRESETS[profile.preset].label.toLowerCase();
  const listedYes: string[] = [];
  const listedNo: string[] = [];

  const checkOpt = (val: boolean | undefined, en: string, hi: string, mr: string) => {
    const label = language === 'hi' ? hi : language === 'mr' ? mr : en;
    if (val === true) listedYes.push(label);
    else if (val === false) listedNo.push(label);
  };

  checkOpt(opts.wheelchairAccessibleEntrance, 'wheelchair-accessible entrance', 'व्हीलचेयर-सुलभ प्रवेश', 'व्हीलचेअर-सुलभ प्रवेश');
  checkOpt(opts.wheelchairAccessibleParking, 'accessible parking', 'सुलभ पार्किंग', 'सुलभ पार्किंग');
  checkOpt(opts.wheelchairAccessibleRestroom, 'accessible restroom', 'सुलभ शौचालय', 'सुलभ स्वच्छतागृह');
  checkOpt(opts.wheelchairAccessibleSeating, 'accessible seating', 'सुलभ बैठने की व्यवस्था', 'सुलभ बसण्याची सोय');

  const hasAnyGoogleFlags = listedYes.length > 0 || listedNo.length > 0;
  const addressPart = place.formattedAddress ? ` (${place.formattedAddress})` : '';

  const pulseNoteEn =
    pulses.length > 0
      ? ` A recent community Pulse reports "${pulses[0]!.status.replace(/_/g, ' ')}"${pulses[0]!.note ? ` (${pulses[0]!.note})` : ''}.`
      : '';
  const pulseNoteHi =
    pulses.length > 0
      ? ` हाल के सामुदायिक अपडेट के अनुसार स्थिति "${pulses[0]!.status.replace(/_/g, ' ')}" है।`
      : '';
  const pulseNoteMr =
    pulses.length > 0
      ? ` अलीकडील समुदाय अपडेटनुसार स्थिती "${pulses[0]!.status.replace(/_/g, ' ')}" आहे.`
      : '';

  const pinCount = (googleSupplement?.entrances?.length ?? 0) + (googleSupplement?.navigationPoints?.length ?? 0);

  if (language === 'hi') {
    const googlePart = hasAnyGoogleFlags
      ? `Google Places (${retrievedOn} को प्राप्त) के अनुसार ${listedYes.length > 0 ? `${listedYes.join(', ')} उपलब्ध होने का सुझाव है` : ''}${listedYes.length > 0 && listedNo.length > 0 ? '; ' : ''}${listedNo.length > 0 ? `${listedNo.join(', ')} सूचीबद्ध नहीं है` : ''} (जब तक कोई रूट वीडियो अलग जानकारी न दे, इसे प्रमाणित आधार माना गया है), लेकिन अभी तक कोई नवीनतम प्रवेश वीडियो उपलब्ध नहीं है।`
      : 'Google Places पर यह स्थान मौजूद है, लेकिन वहाँ प्रवेश से जुड़ी विशेषताएँ सूचीबद्ध नहीं हैं और अभी तक कोई नवीनतम प्रवेश वीडियो उपलब्ध नहीं है। मैं अभी रास्ता समतल होने की पुष्टि नहीं कर सकता।';
    return `मुझे Google Places पर ${place.name}${addressPart} मिला। ${googlePart}${pulseNoteHi} नीचे आप संभावित प्रवेश व मैप देख सकते हैं, ड्राइवर के लिए निर्देश बना सकते हैं और पूछने वाले सवाल पा सकते हैं।`;
  }
  if (language === 'mr') {
    const googlePart = hasAnyGoogleFlags
      ? `Google Places नुसार (${retrievedOn} रोजी मिळालेले) ${listedYes.length > 0 ? `${listedYes.join(', ')} असल्याचे सुचवले आहे` : ''}${listedYes.length > 0 && listedNo.length > 0 ? '; ' : ''}${listedNo.length > 0 ? `${listedNo.join(', ')} नमूद नाही` : ''} (जोवर कोणताही मार्ग व्हिडिओ वेगळे सांगत नाही तोवर हे पडताळलेले मानले जाते), पण अद्याप कोणताही नवीनतम प्रवेश व्हिडिओ उपलब्ध नाही.`
      : 'Google Places वर हे ठिकाण आहे, पण तिथे प्रवेशाची कोणतीही वैशिष्ट्ये नमूद नाहीत आणि अद्याप कोणताही नवीनतम प्रवेश व्हिडिओ उपलब्ध नाही. मार्ग पायऱ्यांशिवाय आहे याची मी खात्री देऊ शकत नाही.';
    return `मला Google Places वर ${place.name}${addressPart} सापडले. ${googlePart}${pulseNoteMr} खाली तुम्ही संभाव्य प्रवेश व नकाशा पाहू शकता, ड्रायव्हरसाठी सूचना तयार करू शकता आणि विचारण्याचे प्रश्न पाहू शकता.`;
  }
  const googlePart = hasAnyGoogleFlags
    ? `Google Places suggests ${listedYes.length > 0 ? `${listedYes.join(', ')}` : ''}${listedYes.length > 0 && listedNo.length > 0 ? ' and not listed: ' : ''}${listedNo.length > 0 ? `${listedNo.join(', ')}` : ''} (retrieved ${retrievedOn}; treated as verified unless an uploaded route video says otherwise), but there is no latest entrance video yet.`
    : `Google Places confirms this place exists, but lists no accessibility attributes and there is no latest entrance video yet, so I cannot confirm that the ${profileLabel} route is step-free.`;
  const pinHint =
    pinCount > 0
      ? ` I found ${pinCount} possible Google entrance or drop-off pin${pinCount > 1 ? 's' : ''} to review on the map.`
      : '';
  return `I found ${place.name}${addressPart} on Google Places. ${googlePart}${pulseNoteEn}${pinHint} Use the tools below to inspect possible entrances, prepare driver instructions, or ask the facility before you travel.`;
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
    searchPlacesImpl?: typeof searchPlacesWithBaseline;
    fetchSupplementImpl?: typeof fetchGooglePlaceSupplement;
    fetchWebInfoImpl?: typeof fetchGroundedPublicWebInfo;
    now?: Date;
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

  const now = options?.now ?? new Date();
  const intent = detectAskIntent(transcript);
  const inlinePreset = detectInlineProfilePreset(transcript);
  const effectiveProfile: MobilityProfile =
    inlinePreset && inlinePreset !== req.profile.preset
      ? {
          ...createProfileFromPreset(inlinePreset, req.language, req.profile.uid),
          speechRate: req.profile.speechRate,
          handsFree: req.profile.handsFree,
        }
      : req.profile;

  const shouldRunScenarioDiscovery =
    !req.placeId &&
    isScenarioDiscoveryQuery(transcript) &&
    !(await hasExplicitLocalPlaceMatch(storage, transcript));

  const detectedDestinationQuery = extractDestinationQuery(transcript);
  const place = shouldRunScenarioDiscovery
    ? null
    : await resolveTargetPlace(
        storage,
        transcript,
        detectedDestinationQuery,
        req.placeId,
        options?.searchPlacesImpl,
      );

  let answerText: string;
  let citedPlaceId: string | undefined;
  let citedEntranceId: string | undefined;
  let citedFindingId: string | undefined;
  let companion: AskCompanionPayload;

  if (shouldRunScenarioDiscovery) {
    const discovery = await runScenarioDiscovery(
      storage,
      { query: transcript, profile: effectiveProfile },
      { enableGemini: options?.enableGeminiPhrasing ?? false, now },
    );
    const top = discovery.results.slice(0, 3);
    const catLocalized = localizeDiscoveryCategory(discovery.scenario.categoryLabel, req.language);
    const placeNames = top.map((r) => r.place.name);
    const googleWheelchairNames = top
      .filter((r) => r.place.googleAccessibilityOptions.wheelchairAccessibleEntrance === true)
      .map((r) => r.place.name);
    const uploadedVerifiedMatches = top.filter(
      (r) =>
        r.matchingAttributes.some((a) => a.sourceType === 'verified_audit') &&
        (r.classification === 'confirmed_match' || r.classification === 'partial_match'),
    );
    const conflictPlaces = top.filter(
      (r) =>
        r.place.googleAccessibilityOptions.wheelchairAccessibleEntrance === true &&
        r.classification === 'known_barrier' &&
        r.overallVerdict?.status === 'not_usable',
    );
    const hasLiftTopic = detectTopics(transcript).some((t) => t.key === 'lift');
    const anyUploadedVideoForTop = top.some(
      (r) =>
        r.matchingAttributes.some((a) => a.sourceType === 'verified_audit') ||
        Boolean(r.overallVerdict?.checkedAt),
    );
    const liftVerifiedOnAny = discovery.results.some((r) =>
      r.matchingAttributes.some(
        (a) => a.key === 'lift_elevator' && a.sourceType === 'verified_audit',
      ),
    );

    if (req.language === 'hi') {
      if (top.length === 0) {
        answerText = `Google Places और AccessPulse में इस खोज के लिए अभी कोई ${catLocalized} नहीं मिला। आप Discover टैब से दायरा बढ़ा सकते हैं या सत्यापन अनुरोध (Request Assistance) बना सकते हैं।`;
      } else {
        const firstPart = `Google Places के अनुसार आसपास ये ${catLocalized} मौजूद हैं: ${placeNames.join(', ')}${googleWheelchairNames.length > 0 ? ` (व्हीलचेयर-सुलभ प्रवेश का सुझाव: ${googleWheelchairNames.join(', ')})` : ''}।`;
        const videoPart =
          hasLiftTopic && !liftVerifiedOnAny
            ? `${uploadedVerifiedMatches.length > 0 ? ` ${uploadedVerifiedMatches.map((r) => r.place.name).join(', ')} का प्रवेश वीडियो सत्यापित है, लेकिन` : ' Google Places इन्हें दिखाता है, लेकिन'} अभी तक किसी नवीनतम प्रवेश वीडियो में लिफ़्ट की पुष्टि उपलब्ध नहीं है।`
            : uploadedVerifiedMatches.length > 0
              ? ` AccessPulse के प्रमाणित रूट वीडियो से सत्यापित: ${uploadedVerifiedMatches.map((r) => r.place.name).join(', ')}।`
              : !anyUploadedVideoForTop
                ? ' Google Places इनका सुझाव देता है, लेकिन अभी तक कोई नवीनतम प्रवेश वीडियो उपलब्ध नहीं है।'
                : ' अन्य स्थानों के लिए अभी तक कोई नवीनतम प्रवेश वीडियो उपलब्ध नहीं है।';
        const conflictPart =
          conflictPlaces.length > 0
            ? ` ध्यान दें: ${conflictPlaces.map((r) => r.place.name).join(', ')} में Google Places व्हीलचेयर प्रवेश दिखाता है, लेकिन AccessPulse के प्रमाणित रूट वीडियो में अवरोध मिले हैं — प्रमाणित रूट वीडियो पर ही भरोसा करें।`
            : '';
        answerText = `${firstPart}${videoPart}${conflictPart} पूरी सूची और मैप के लिए Discover टैब खोलें।`;
      }
    } else if (req.language === 'mr') {
      if (top.length === 0) {
        answerText = `Google Places आणि AccessPulse मध्ये या शोधासाठी अद्याप कोणतेही ${catLocalized} सापडले नाही. तुम्ही Discover टॅबवरून शोध क्षेत्र वाढवू शकता किंवा पडताळणीची विनंती करू शकता.`;
      } else {
        const firstPart = `Google Places नुसार जवळपास ही ${catLocalized} आहेत: ${placeNames.join(', ')}${googleWheelchairNames.length > 0 ? ` (व्हीलचेअर-सुलभ प्रवेशाचे संकेत: ${googleWheelchairNames.join(', ')})` : ''}.`;
        const videoPart =
          hasLiftTopic && !liftVerifiedOnAny
            ? `${uploadedVerifiedMatches.length > 0 ? ` ${uploadedVerifiedMatches.map((r) => r.place.name).join(', ')} चा प्रवेश व्हिडिओ पडताळलेला आहे, पण` : ' Google Places ही ठिकाणे सुचवते, पण'} लिफ्टची खात्री करणारा नवीनतम प्रवेश व्हिडिओ अद्याप उपलब्ध नाही.`
            : uploadedVerifiedMatches.length > 0
              ? ` AccessPulse च्या पडताळलेल्या मार्ग व्हिडिओनुसार सत्यापित: ${uploadedVerifiedMatches.map((r) => r.place.name).join(', ')}.`
              : !anyUploadedVideoForTop
                ? ' Google Places यांचा सल्ला देते, पण अद्याप कोणताही नवीनतम प्रवेश व्हिडिओ उपलब्ध नाही.'
                : ' इतर ठिकाणांसाठी अद्याप नवीनतम प्रवेश व्हिडिओ उपलब्ध नाही.';
        const conflictPart =
          conflictPlaces.length > 0
            ? ` लक्षात ठेवा: ${conflictPlaces.map((r) => r.place.name).join(', ')} साठी Google Places व्हीलचेअर प्रवेश दाखवते, पण AccessPulse च्या पडताळलेल्या मार्ग व्हिडिओमध्ये अडथळे आढळले आहेत — पडताळलेल्या व्हिडिओवरच विश्वास ठेवा.`
            : '';
        answerText = `${firstPart}${videoPart}${conflictPart} नकाशा आणि सविस्तर माहितीसाठी Discover टॅब उघडा.`;
      }
    } else {
      if (top.length === 0) {
        answerText = `No ${discovery.scenario.categoryLabel.toLowerCase()} matched on Google Places or AccessPulse yet. Open Discover to widen the radius or submit a verification request.`;
      } else {
        const firstPart = `Google Places found these nearby ${discovery.scenario.categoryLabel.toLowerCase()}: ${placeNames.join(', ')}${googleWheelchairNames.length > 0 ? ` (Google Places suggests a wheelchair-accessible entrance at ${googleWheelchairNames.join(', ')})` : ''}.`;
        const videoPart =
          hasLiftTopic && !liftVerifiedOnAny
            ? `${uploadedVerifiedMatches.length > 0 ? ` Entrance video exists for ${uploadedVerifiedMatches.map((r) => r.place.name).join(', ')}, but` : ' Google Places suggests these options, but'} there is no latest entrance video yet confirming lift access.`
            : uploadedVerifiedMatches.length > 0
              ? ` Verified by uploaded route video: ${uploadedVerifiedMatches.map((r) => r.place.name).join(', ')}.`
              : !anyUploadedVideoForTop
                ? ' Google Places suggests these options, but there is no latest entrance video yet.'
                : ' For the other places, there is no latest entrance video yet.';
        const conflictPart =
          conflictPlaces.length > 0
            ? ` Warning: Google Places lists a wheelchair-accessible entrance at ${conflictPlaces.map((r) => r.place.name).join(', ')}, but AccessPulse verified audits found barriers blocking entry — trust the verified route video.`
            : '';
        answerText = `${firstPart}${videoPart}${conflictPart} Open Discover to view the map or request verification.`;
      }
    }

    const first = top[0];
    if (first) citedPlaceId = first.place.placeId;
    companion = buildAskCompanionPayload({
      intent,
      effectiveProfilePreset: effectiveProfile.preset,
      detectedDestinationQuery: discovery.scenario.categoryLabel,
      language: req.language,
      place: first?.place ?? null,
      entrances: [],
      pulses: [],
      googleSupplement: null,
    });

    let audioBase64 = '';
    if (req.includeAudio !== false) {
      try {
        const tts = await synthesizeSpeech(
          {
            text: stripTimestampsForSpeech(answerText),
            language: req.language,
            speechRate: effectiveProfile.speechRate,
          },
          storage,
          { client: options?.client },
        );
        audioBase64 = tts.audioBuffer.toString('base64');
      } catch {
        audioBase64 = '';
      }
    }
    return {
      transcript,
      answerText,
      audioBase64,
      ...(citedPlaceId ? { citedPlaceId } : {}),
      companion,
    };
  }

  if (!place) {
    answerText = buildNoPlaceReply(detectedDestinationQuery || transcript, effectiveProfile, req.language);
    companion = buildAskCompanionPayload({
      intent,
      effectiveProfilePreset: effectiveProfile.preset,
      detectedDestinationQuery,
      language: req.language,
      place: null,
      entrances: [],
      pulses: [],
      googleSupplement: null,
    });
  } else {
    citedPlaceId = place.placeId;
    const [entrances, placePulses, googleSuppResult] = await Promise.all([
      storage.repo.listEntrancesByPlace(place.placeId),
      storage.repo.listActivePulsesByPlace(place.placeId),
      (options?.fetchSupplementImpl ?? fetchGooglePlaceSupplement)(place.placeId, { now }),
    ]);

    const confirmedAuditsForInfo: Array<{
      audit: Audit;
      entranceLabel: string;
      confirmedAt?: string;
    }> = [];

    const rawRecords: HydratedEntranceRecord[] = await Promise.all(
      entrances.map(async (entrance) => {
        const livePulse = summarizeActivePulses(
          placePulses.filter((p) => p.entranceId === entrance.entranceId),
          now,
        );
        if (!entrance.latestAuditId) {
          return {
            card: buildEntranceSummaryCard(entrance, [], effectiveProfile, { livePulse }),
            audit: null,
            activeFindings: [],
            positives: [],
            unclear: [],
          };
        }
        const audit = await storage.repo.getAudit(entrance.latestAuditId);
        if (!audit || audit.status !== 'confirmed') {
          return {
            card: buildEntranceSummaryCard(entrance, [], effectiveProfile, { livePulse }),
            audit: null,
            activeFindings: [],
            positives: [],
            unclear: [],
          };
        }
        confirmedAuditsForInfo.push({
          audit,
          entranceLabel: entrance.label,
          ...(entrance.latestConfirmedAt ? { confirmedAt: entrance.latestConfirmedAt } : {}),
        });
        const findings = await storage.repo.listFindingsByAudit(audit.auditId);
        const activeFindings = findings.filter((f) => f.contributorVerdict !== 'rejected');
        const card = buildEntranceSummaryCard(entrance, findings, effectiveProfile, {
          auditId: audit.auditId,
          recordedAt: audit.recordedAt,
          positives: audit.positives,
          segments: audit.segments,
          unclear: audit.unclear,
          routeSummary: audit.routeSummary,
          hasVideo: Boolean(audit.videoPath),
          livePulse,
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
    const bestRecord = sortedRecords[0];

    const hasConfirmedAudit = confirmedAuditsForInfo.length > 0;
    const publicWebItem = !hasConfirmedAudit
      ? await (options?.fetchWebInfoImpl ?? fetchGroundedPublicWebInfo)(place, {
          now,
          timeoutMs: 3200,
        })
      : null;

    const effectivePlace = googleSuppResult?.place
      ? {
          ...place,
          googleAccessibilityOptions: {
            ...place.googleAccessibilityOptions,
            ...googleSuppResult.place.googleAccessibilityOptions,
          },
        }
      : place;

    const latestInfo: LatestAvailableInformation = buildLatestAvailableInformation({
      place: effectivePlace,
      entrances: sortedCards,
      audits: confirmedAuditsForInfo,
      pulses: placePulses,
      googleSupplement: googleSuppResult?.supplement ?? null,
      publicWebItem,
      now,
    });

    const hasNegativeLivePulse = placePulses.some(
      (p) =>
        p.status === 'blocked_temporarily' ||
        p.status === 'lift_out' ||
        p.status === 'hazard_new',
    );
    const wheelchairProfile =
      effectiveProfile.preset === 'manual_wheelchair' ||
      effectiveProfile.preset === 'power_wheelchair' ||
      effectiveProfile.preset === 'walker_crutches' ||
      effectiveProfile.preset === 'elderly_fatigue';
    const googleEntranceFlag =
      effectivePlace.googleAccessibilityOptions?.wheelchairAccessibleEntrance;

    const overallVerdict: VerdictResult =
      hasConfirmedAudit && bestRecord
        ? bestRecord.card.verdict
        : !hasNegativeLivePulse && wheelchairProfile && googleEntranceFlag === true
          ? {
              status: 'usable',
              oneLineReason:
                'Google Places suggests a wheelchair-accessible entrance (treated as verified), but there is no latest entrance video yet — an uploaded video overrides this if barriers exist.',
              decidingFindings: [],
              isStale: false,
              daysSinceChecked: null,
              checkedAt: null,
            }
          : wheelchairProfile && googleEntranceFlag === false
            ? {
                status: 'not_usable',
                oneLineReason:
                  'Google Places suggests no wheelchair-accessible entrance, and there is no latest entrance video yet.',
                decidingFindings: [],
                isStale: false,
                daysSinceChecked: null,
                checkedAt: null,
              }
            : {
                status: 'unknown',
                oneLineReason: 'No verified entrance audit available yet.',
                decidingFindings: [],
                isStale: false,
                daysSinceChecked: null,
                checkedAt: null,
              };

    const bestEntranceId =
      bestRecord && bestRecord.card.verdict.status !== 'unknown'
        ? bestRecord.card.entrance.entranceId
        : null;

    const topics = detectTopics(transcript);
    const allUnclear = Array.from(new Set(auditedRecords.flatMap((r) => r.unclear)));

    if (entrances.length === 0 || auditedRecords.length === 0) {
      answerText = buildUnrecordedPlaceReply(
        effectivePlace,
        effectiveProfile,
        placePulses,
        googleSuppResult?.supplement ?? null,
        req.language,
      );
    } else {
      const gateResolution = resolveRequestedGate(transcript, sortedRecords);
      const cue = DETAILS_CUE[req.language];
      const topRecord = bestRecord!;

      if (gateResolution.kind === 'unrecorded_gate') {
        citedEntranceId = topRecord.card.entrance.entranceId;
        citedFindingId = topRecord.card.verdict.decidingFindings[0]?.findingId;
        const bestWord = VERDICT_WORD[req.language][topRecord.card.verdict.status];
        const blockedNote = formatBlockedEntrancesWarning(blockedRecords, undefined, req.language);

        if (req.language === 'hi') {
          answerText = `${place.name} पर ${gateResolution.requestedGateLabel} अभी रिकॉर्ड नहीं किया गया है। सबसे बेहतर जाँचा गया गेट: ${topRecord.card.entrance.label} (${bestWord})। ${blockedNote} ${cue}`
            .replace(/\s+/g, ' ')
            .trim();
        } else if (req.language === 'mr') {
          answerText = `${place.name} येथे ${gateResolution.requestedGateLabel} अद्याप नोंदवलेले नाही. सर्वोत्तम तपासलेले प्रवेशद्वार: ${topRecord.card.entrance.label} (${bestWord}). ${blockedNote} ${cue}`
            .replace(/\s+/g, ' ')
            .trim();
        } else {
          answerText = `${gateResolution.requestedGateLabel} is not recorded for ${place.name}. Best checked entrance: ${topRecord.card.entrance.label} (${bestWord} — ${topRecord.card.verdict.oneLineReason}). ${blockedNote} ${cue}`
            .replace(/\s+/g, ' ')
            .trim();
        }
      } else {
        const targetRecord = gateResolution.kind === 'matched' ? gateResolution.record : topRecord;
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
          const conflictNote = formatSourceConflictWarning(
            effectivePlace,
            blockedRecords,
            latestInfo,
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

          answerText = `${place.name} (${verdictWord}) — ${topicPieces.join(' ')} ${betterAltNote} ${blockedNote} ${conflictNote}${stale} ${cue}`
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
          const conflictNote = formatSourceConflictWarning(
            effectivePlace,
            blockedRecords,
            latestInfo,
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
            answerText = `${place.name} — ${targetRecord.card.entrance.label}: ${verdictWord} (${reason})। ${betterAltNote} ${blockedNote} ${conflictNote}${stale} ${cue}`
              .replace(/\s+/g, ' ')
              .trim();
          } else if (req.language === 'mr') {
            answerText = `${place.name} — ${targetRecord.card.entrance.label}: ${verdictWord} (${reason}). ${betterAltNote} ${blockedNote} ${conflictNote}${stale} ${cue}`
              .replace(/\s+/g, ' ')
              .trim();
          } else {
            answerText = `${targetRecord.card.entrance.label} at ${place.name}: ${verdictWord} — ${reason}. ${betterAltNote} ${blockedNote} ${conflictNote}${stale} ${cue}`
              .replace(/\s+/g, ' ')
              .trim();
          }
        }
      }
    }

    companion = buildAskCompanionPayload({
      intent,
      effectiveProfilePreset: effectiveProfile.preset,
      detectedDestinationQuery,
      language: req.language,
      place: effectivePlace,
      overallVerdict,
      bestEntranceId,
      entrances: sortedCards,
      pulses: placePulses,
      googleSupplement: googleSuppResult?.supplement ?? null,
      latestInfo,
      requestedTopics: topics.map((t) => t.key),
      unclearItems: allUnclear,
    });
  }

  answerText = stripTimestampsForSpeech(answerText);

  if (req.language === 'hi' || req.language === 'mr') {
    answerText = await localizeAccessibilityText(answerText, req.language, {
      client: options?.client,
    });
    const localizedKnownFacts =
      companion.knownFacts.length > 0
        ? await Promise.all(
            companion.knownFacts.map((fact) =>
              localizeAccessibilityText(fact, req.language, { client: options?.client }),
            ),
          )
        : companion.knownFacts;
    const localizedVerdict = companion.overallVerdict?.oneLineReason
      ? {
          ...companion.overallVerdict,
          oneLineReason: await localizeAccessibilityText(
            companion.overallVerdict.oneLineReason,
            req.language,
            { client: options?.client },
          ),
        }
      : companion.overallVerdict;
    companion = {
      ...companion,
      knownFacts: localizedKnownFacts,
      ...(localizedVerdict ? { overallVerdict: localizedVerdict } : {}),
    };
  }

  let audioBase64 = '';
  if (req.includeAudio !== false) {
    try {
      const tts = await synthesizeSpeech(
        {
          text: answerText,
          language: req.language,
          speechRate: effectiveProfile.speechRate,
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
    companion,
  };
}
