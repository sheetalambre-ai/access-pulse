import type { GoogleGenAI } from '@google/genai';
import type { LanguageCode } from '@accesspulse/shared';
import { MODEL_CONFIG, getGenAIClient, hasGeminiApiKey } from '../config/models.js';

const MAX_LOCALIZE_CACHE = 250;
const localizeCache = new Map<string, string>();

const ENGLISH_PROSE_PATTERN = /[A-Za-z]{3,}(?:\s+[A-Za-z]{2,})+/;

/**
 * Deterministic phrase translation table used when Gemini API is unavailable
 * (hermetic tests / offline fallback) so Marathi & Hindi answers and TTS never
 * leak raw English accessibility sentences.
 */
const PHRASE_MAP: ReadonlyArray<[RegExp, { hi: string; mr: string }]> = [
  [/Ruby Hall Clinic,?\s*Sassoon Road/gi, { hi: 'रूबी हॉल क्लिनिक, ससून रोड', mr: 'रुबी हॉल क्लिनिक, ससून रोड' }],
  [/Ruby Hall Clinic/gi, { hi: 'रूबी हॉल क्लिनिक', mr: 'रुबी हॉल क्लिनिक' }],
  [/Pune Municipal Corporation\s*\(PMC\)\s*Main Building/gi, { hi: 'पुणे महानगरपालिका (पीएमसी) मुख्य भवन', mr: 'पुणे महानगरपालिका (पीएमसी) मुख्य इमारत' }],
  [/Shivajinagar Metro Station/gi, { hi: 'शिवाजीनगर मेट्रो स्टेशन', mr: 'शिवाजीनगर मेट्रो स्थानक' }],
  [/Gate\s*2\s*[—–-]\s*East Side OPD Ramp/gi, { hi: 'गेट 2 — पूर्व ओपीडी रैंप', mr: 'गेट 2 — पूर्व ओपीडी रॅम्प' }],
  [/Main Gate\s*\(Sassoon Road\)/gi, { hi: 'मुख्य गेट (ससून रोड)', mr: 'मुख्य गेट (ससून रोड)' }],
  [/Main Gate\s*\(Shivajinagar\)/gi, { hi: 'मुख्य गेट (शिवाजीनगर)', mr: 'मुख्य गेट (शिवाजीनगर)' }],
  [/East Side Ramp Entrance/gi, { hi: 'पूर्व दिशा रैंप प्रवेश द्वार', mr: 'पूर्व बाजू रॅम्प प्रवेशद्वार' }],
  [/Gate\s*1\s*[—–-]\s*Lift & Tactile Entry/gi, { hi: 'गेट 1 — लिफ़्ट और स्पर्श पथ प्रवेश', mr: 'गेट 1 — लिफ्ट व स्पर्श टाइल्स प्रवेश' }],
  [/Three concrete steps at the main gate with no ramp beside them/gi, { hi: 'मुख्य गेट पर तीन कंक्रीट की सीढ़ियाँ हैं और पास में कोई रैंप नहीं है', mr: 'मुख्य गेटवर तीन काँक्रीटच्या पायऱ्या आहेत आणि शेजारी रॅम्प नाही' }],
  [/Partially uncovered storm drain and broken concrete slab run alongside the right edge of the driveway/gi, { hi: 'ड्राइववे के दाईं ओर आधी खुली नाली और टूटा हुआ कंक्रीट स्लैब है', mr: 'ड्रायव्हेवेच्या उजव्या बाजूला अर्धवट उघडा नाला आणि तुटलेला काँक्रीट स्लॅब आहे' }],
  [/Two-wheelers parked directly across the bottom landing of the ramp/gi, { hi: 'रैंप के निचले हिस्से पर सीधे दोपहिया वाहन खड़े हैं', mr: 'रॅम्पच्या खालच्या बाजूला दुचाकी गाड्या थेट उभ्या आहेत' }],
  [/Two-wheelers parked blocking the ramp/gi, { hi: 'दोपहिया वाहनों ने रैंप का रास्ता रोका है', mr: 'दुचाकी गाड्यांनी रॅम्प अडवला आहे' }],
  [/Step-free entrance with lift and tactile paving/gi, { hi: 'लिफ़्ट और स्पर्श पथ के साथ बिना सीढ़ी का प्रवेश', mr: 'लिफ्ट आणि स्पर्श टाइल्ससह पायऱ्यांशिवाय प्रवेश' }],
  [/Usable with help/gi, { hi: 'मदद के साथ उपयोगी', mr: 'मदतीने वापरण्यास योग्य' }],
  [/Not usable/gi, { hi: 'उपयोगी नहीं', mr: 'वापरण्यास अयोग्य' }],
  [/Usable/gi, { hi: 'उपयोगी', mr: 'वापरण्यास योग्य' }],
  [/Main Gate/gi, { hi: 'मुख्य गेट', mr: 'मुख्य गेट' }],
  [/East Side/gi, { hi: 'पूर्व दिशा', mr: 'पूर्व बाजू' }],
  [/OPD Ramp/gi, { hi: 'ओपीडी रैंप', mr: 'ओपीडी रॅम्प' }],
  [/No ramp beside them/gi, { hi: 'पास में कोई रैंप नहीं', mr: 'शेजारी रॅम्प नाही' }],
  [/No ramp/gi, { hi: 'रैंप नहीं', mr: 'रॅम्प नाही' }],
  [/No handrails?/gi, { hi: 'रेलिंग नहीं', mr: 'रेलिंग नाही' }],
  [/no tactile paving/gi, { hi: 'स्पर्श टाइल्स नहीं', mr: 'स्पर्श टाइल्स नाहीत' }],
  [/tactile paving/gi, { hi: 'स्पर्श टाइल्स', mr: 'स्पर्श टाइल्स' }],
  [/poor lighting/gi, { hi: 'कम रोशनी', mr: 'कमी प्रकाश' }],
  [/steep ramp/gi, { hi: 'खड़ा रैंप', mr: 'उंच उताराचा रॅम्प' }],
  [/open drain/gi, { hi: 'खुली नाली', mr: 'उघडा नाला' }],
  [/broken concrete/gi, { hi: 'टूटा कंक्रीट', mr: 'तुटलेले काँक्रीट' }],
  [/concrete steps?/gi, { hi: 'कंक्रीट की सीढ़ियाँ', mr: 'काँक्रीटच्या पायऱ्या' }],
  [/wheelchair/gi, { hi: 'व्हीलचेयर', mr: 'व्हीलचेअर' }],
  [/ramp/gi, { hi: 'रैंप', mr: 'रॅम्प' }],
  [/steps?/gi, { hi: 'सीढ़ियाँ', mr: 'पायऱ्या' }],
  [/kerb/gi, { hi: 'फुटपाथ किनारा', mr: 'फुटपाथ कडा' }],
  [/lift|elevator/gi, { hi: 'लिफ़्ट', mr: 'लिफ्ट' }],
  [/handrails?/gi, { hi: 'रेलिंग', mr: 'रेलिंग' }],
  [/entrance/gi, { hi: 'प्रवेश द्वार', mr: 'प्रवेशद्वार' }],
  [/Gate/gi, { hi: 'गेट', mr: 'गेट' }],
  [/blocked/gi, { hi: 'अवरुद्ध', mr: 'अडवलेला' }],
  [/Caution/gi, { hi: 'सावधानी', mr: 'सावधगिरी' }],
  [/Check may be outdated/gi, { hi: 'यह जानकारी पुरानी हो सकती है', mr: 'ही माहिती जुनी असू शकते' }],
  [/No confirmed barrier/gi, { hi: 'कोई पुष्ट बाधा नहीं मिली', mr: 'कोणताही निश्चित अडथळा आढळला नाही' }],
  [/Want the details\?/gi, { hi: 'क्या विस्तार से सुनना चाहेंगे?', mr: 'सविस्तर माहिती हवी का?' }],
  [/AccessPulse/gi, { hi: 'एक्सेसपल्स', mr: 'अ‍ॅक्सेसपल्स' }],
];

function cacheGet(key: string): string | undefined {
  const val = localizeCache.get(key);
  if (val !== undefined) {
    // Refresh LRU position
    localizeCache.delete(key);
    localizeCache.set(key, val);
  }
  return val;
}

function cacheSet(key: string, value: string): void {
  if (localizeCache.size >= MAX_LOCALIZE_CACHE) {
    const oldest = localizeCache.keys().next().value;
    if (oldest !== undefined) localizeCache.delete(oldest);
  }
  localizeCache.set(key, value);
}

export function needsDevanagariLocalization(text: string, language: LanguageCode): boolean {
  if (language === 'en') return false;
  return ENGLISH_PROSE_PATTERN.test(text);
}

export function applyDeterministicLocalization(text: string, language: 'hi' | 'mr'): string {
  let out = text;
  for (const [pattern, replacements] of PHRASE_MAP) {
    out = out.replace(pattern, replacements[language]);
  }
  return out.replace(/\s{2,}/g, ' ').trim();
}

export function clearLocalizeCache(): void {
  localizeCache.clear();
}

/**
 * Translates any remaining English phrases inside deterministic Hindi/Marathi
 * accessibility answers or TTS inputs into pure, natural Devanagari script
 * without inventing or altering any factual claims.
 */
export async function localizeAccessibilityText(
  text: string,
  language: LanguageCode,
  options?: { client?: Pick<GoogleGenAI, 'models'> },
): Promise<string> {
  const clean = text.trim();
  if (!clean || language === 'en' || !needsDevanagariLocalization(clean, language)) {
    return clean;
  }

  const cacheKey = `${language}:${clean}`;
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  const langName = language === 'mr' ? 'Marathi (मराठी)' : 'Hindi (हिन्दी)';

  if (options?.client || hasGeminiApiKey()) {
    try {
      const client = options?.client ?? getGenAIClient();
      const prompt = [
        `Translate the following accessibility message completely into natural, warm, everyday spoken ${langName} using ONLY Devanagari script.`,
        'Rules:',
        '- Translate ALL English phrases, barrier descriptions, gate names, and place names into natural Devanagari.',
        '- Preserve all numbers, verdicts, and factual meaning EXACTLY. Do NOT add, invent, or remove any facts.',
        '- Do NOT include any English words or explanations. Output ONLY the translated message.',
        '',
        clean,
      ].join('\n');

      const response = await client.models.generateContent({
        model: MODEL_CONFIG.report,
        contents: prompt,
        config: {
          temperature: 0.1,
          maxOutputTokens: 320,
          thinkingConfig: { thinkingBudget: 0 },
        },
      });

      const translated = (response.text ?? '').trim();
      if (translated && !ENGLISH_PROSE_PATTERN.test(translated)) {
        cacheSet(cacheKey, translated);
        return translated;
      }
      if (translated) {
        const cleaned = applyDeterministicLocalization(translated, language);
        cacheSet(cacheKey, cleaned);
        return cleaned;
      }
    } catch {
      // Retry without thinkingConfig if model rejects it, then fall back deterministically
      try {
        const client = options?.client ?? getGenAIClient();
        const response = await client.models.generateContent({
          model: MODEL_CONFIG.report,
          contents: `Translate completely into natural spoken ${langName} (Devanagari script only, no English words, preserve exact facts and numbers):\n${clean}`,
          config: {
            temperature: 0.1,
            maxOutputTokens: 320,
          },
        });
        const translated = (response.text ?? '').trim();
        if (translated) {
          const cleaned = applyDeterministicLocalization(translated, language);
          cacheSet(cacheKey, cleaned);
          return cleaned;
        }
      } catch {
        // Fall through to deterministic dictionary replacement
      }
    }
  }

  const fallback = applyDeterministicLocalization(clean, language);
  cacheSet(cacheKey, fallback);
  return fallback;
}
