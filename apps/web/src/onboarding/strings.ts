import type { LanguageCode, ProfilePresetId } from '@accesspulse/shared';

export interface PresetCopy {
  label: string;
  description: string;
}

export interface OnboardingCopy {
  subtitle: string;
  languageConfirmed: string;
  previewVoiceBtn: string;
  profileAnnouncePrefix: string;
  presets: Record<ProfilePresetId, PresetCopy>;
  fineTuneHeading: string;
  fineTuneHint: string;
  maxStepCountLabel: string;
  maxStepCountValue: (n: number) => string;
  maxWalkMetersLabel: string;
  maxWalkMetersValue: (n: number) => string;
  canUseSteepRampLabel: string;
  needsHandrailsLabel: string;
  needsTactileLabel: string;
  needsGoodLightingLabel: string;
  voiceHeading: string;
  speechRateLabel: string;
  speechRateSlow: string;
  speechRateNormal: string;
  speechRateFast: string;
  handsFreeLabel: string;
  handsFreeDesc: string;
  savedNotice: string;
}

export const ONBOARDING_STRINGS: Record<LanguageCode, OnboardingCopy> = {
  en: {
    subtitle: 'Pick your language and how you move. You can change this anytime.',
    languageConfirmed: 'English selected. I will speak and reply in English.',
    previewVoiceBtn: 'Hear voice preview',
    profileAnnouncePrefix: 'Profile set to',
    presets: {
      manual_wheelchair: {
        label: 'Manual wheelchair',
        description: 'Needs step-free access, gentle ramps, and clear width of 90 cm or more.',
      },
      power_wheelchair: {
        label: 'Power wheelchair',
        description: 'Handles moderate slopes alone; needs 95 cm clear width and no steps.',
      },
      walker_crutches: {
        label: 'Walker or crutches',
        description: 'Can manage up to 2 low steps with steady handrails and even surfaces.',
      },
      low_vision: {
        label: 'Low vision',
        description: 'Needs good lighting, clear contrast, tactile cues, and no open drains.',
      },
      blind_cane: {
        label: 'Blind (with cane)',
        description: 'Relies on tactile guiding blocks, clear paths, and hazard alerts.',
      },
      elderly_fatigue: {
        label: 'Elderly or tire easily',
        description: 'Prefers short walking distance, handrails on steps, and resting benches.',
      },
    },
    fineTuneHeading: 'Optional fine-tuning',
    fineTuneHint: 'Adjust steps, ramps, distance, and voice preferences.',
    maxStepCountLabel: 'Maximum steps you can manage',
    maxStepCountValue: (n) => (n === 0 ? '0 steps (step-free only)' : `Up to ${n} steps`),
    maxWalkMetersLabel: 'Comfortable walking distance',
    maxWalkMetersValue: (n) => `${n} m`,
    canUseSteepRampLabel: 'Can use a steep ramp alone',
    needsHandrailsLabel: 'Needs steady handrails',
    needsTactileLabel: 'Needs tactile guiding tiles',
    needsGoodLightingLabel: 'Needs bright lighting',
    voiceHeading: 'Voice preferences',
    speechRateLabel: 'Voice speed',
    speechRateSlow: 'Slower',
    speechRateNormal: 'Normal',
    speechRateFast: 'Faster',
    handsFreeLabel: 'Hands-free listening mode',
    handsFreeDesc: 'Keep the microphone open during live conversations.',
    savedNotice: 'Profile saved.',
  },
  hi: {
    subtitle: 'अपनी भाषा और चलने का तरीका चुनें। इसे आप कभी भी बदल सकते हैं।',
    languageConfirmed: 'हिन्दी चुनी गई। मैं आपसे हिन्दी में बात करूँगा।',
    previewVoiceBtn: 'आवाज़ सुनें',
    profileAnnouncePrefix: 'प्रोफ़ाइल सेट की गई',
    presets: {
      manual_wheelchair: {
        label: 'मैनुअल व्हीलचेयर',
        description: 'बिना सीढ़ियों का रास्ता, ढलानदार रैंप और कम से कम 90 सेमी चौड़ाई चाहिए।',
      },
      power_wheelchair: {
        label: 'पावर व्हीलचेयर',
        description: 'हल्की ढलान अकेले चल सकती है; 95 सेमी चौड़ाई और बिना सीढ़ियों का रास्ता।',
      },
      walker_crutches: {
        label: 'वॉकर या बैसाखी',
        description: 'मज़बूत हैंडरेल और समतल सतह के साथ 2 नीची सीढ़ियाँ संभव।',
      },
      low_vision: {
        label: 'कम दृष्टि',
        description: 'अच्छी रोशनी, स्पष्ट अंतर, स्पर्श टाइल और खुली नाली से बचाव ज़रूरी।',
      },
      blind_cane: {
        label: 'दृष्टिबाधित (छड़ी के साथ)',
        description: 'स्पर्श मार्गदर्शक टाइल, खुला रास्ता और ख़तरे की चेतावनी ज़रूरी।',
      },
      elderly_fatigue: {
        label: 'वरिष्ठ या जल्दी थकान',
        description: 'कम पैदल दूरी, सीढ़ियों पर रेलिंग और बैठने की बेंच बेहतर।',
      },
    },
    fineTuneHeading: 'वैकल्पिक बारीक सेटिंग',
    fineTuneHint: 'सीढ़ियाँ, रैंप, दूरी और आवाज़ की सेटिंग बदलें।',
    maxStepCountLabel: 'अधिकतम सीढ़ियाँ जो आप चढ़ सकते हैं',
    maxStepCountValue: (n) => (n === 0 ? '0 सीढ़ियाँ (केवल बिना सीढ़ी)' : `${n} सीढ़ियों तक`),
    maxWalkMetersLabel: 'आरामदायक पैदल दूरी',
    maxWalkMetersValue: (n) => `${n} मीटर`,
    canUseSteepRampLabel: 'खड़े रैंप पर अकेले जा सकते हैं',
    needsHandrailsLabel: 'मज़बूत हैंडरेल ज़रूरी है',
    needsTactileLabel: 'स्पर्श मार्गदर्शक टाइल ज़रूरी है',
    needsGoodLightingLabel: 'तेज़ और अच्छी रोशनी ज़रूरी है',
    voiceHeading: 'आवाज़ की पसंद',
    speechRateLabel: 'बोलने की गति',
    speechRateSlow: 'धीमी',
    speechRateNormal: 'सामान्य',
    speechRateFast: 'तेज़',
    handsFreeLabel: 'हैंड्स-फ़्री सुनने का मोड',
    handsFreeDesc: 'लाइव बातचीत के दौरान माइक चालू रखें।',
    savedNotice: 'प्रोफ़ाइल सहेजी गई।',
  },
  mr: {
    subtitle: 'तुमची भाषा आणि प्रवासाची पद्धत निवडा. तुम्ही कधीही बदलू शकता.',
    languageConfirmed: 'मराठी निवडली आहे. मी तुमच्याशी मराठीत बोलेन.',
    previewVoiceBtn: 'आवाज ऐका',
    profileAnnouncePrefix: 'प्रोफाइल निवडली',
    presets: {
      manual_wheelchair: {
        label: 'मॅन्युअल व्हीलचेअर',
        description: 'पायऱ्यांशिवाय प्रवेश, सौम्य रॅम्प आणि किमान 90 सेमी रुंद मार्ग आवश्यक.',
      },
      power_wheelchair: {
        label: 'पॉवर व्हीलचेअर',
        description: 'मध्यम उतारावरून एकट्याने जाता येते; 95 सेमी रुंदी आणि पायऱ्या नको.',
      },
      walker_crutches: {
        label: 'वॉकर किंवा कुबड्या',
        description: 'मजबूत हँडरेल आणि सपाट पृष्ठभागासह 2 कमी उंचीच्या पायऱ्या शक्य.',
      },
      low_vision: {
        label: 'कमी दृष्टी',
        description: 'चांगला प्रकाश, स्पष्ट रंगसंगती, स्पर्श टाइल्स आणि उघडी गटारे नसणे गरजेचे.',
      },
      blind_cane: {
        label: 'दृष्टिहीन (काठीसह)',
        description: 'स्पर्श मार्गदर्शक टाइल्स, अडथळामुक्त रस्ता आणि धोक्याची सूचना आवश्यक.',
      },
      elderly_fatigue: {
        label: 'ज्येष्ठ किंवा लवकर थकवा',
        description: 'कमी चालण्याचे अंतर, पायऱ्यांवर रेलिंग आणि बसण्यासाठी बाके सोयीची.',
      },
    },
    fineTuneHeading: 'ऐच्छिक अचूक सेटिंग्ज',
    fineTuneHint: 'पायऱ्या, रॅम्प, अंतर आणि आवाजाची सेटिंग बदला.',
    maxStepCountLabel: 'जास्तीत जास्त चढता येणाऱ्या पायऱ्या',
    maxStepCountValue: (n) => (n === 0 ? '0 पायऱ्या (फक्त पायऱ्यांशिवाय)' : `${n} पायऱ्यांपर्यंत`),
    maxWalkMetersLabel: 'सोयीस्कर चालण्याचे अंतर',
    maxWalkMetersValue: (n) => `${n} मीटर`,
    canUseSteepRampLabel: 'तीव्र उताराचा रॅम्प एकट्याने वापरता येतो',
    needsHandrailsLabel: 'मजबूत हँडरेल आवश्यक आहे',
    needsTactileLabel: 'स्पर्श मार्गदर्शक टाइल्स आवश्यक आहेत',
    needsGoodLightingLabel: 'चांगला प्रकाश आवश्यक आहे',
    voiceHeading: 'आवाज सेटिंग्ज',
    speechRateLabel: 'बोलण्याचा वेग',
    speechRateSlow: 'हळू',
    speechRateNormal: 'सामान्य',
    speechRateFast: 'जलद',
    handsFreeLabel: 'हँड्स-फ्री ऐकण्याचा मोड',
    handsFreeDesc: 'थेट संभाषणादरम्यान माइक सुरू ठेवा.',
    savedNotice: 'प्रोफाइल जतन केली.',
  },
};
