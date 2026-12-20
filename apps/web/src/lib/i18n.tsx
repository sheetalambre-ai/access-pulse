import { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import type { LanguageCode } from '@accesspulse/shared';

const STORAGE_KEY = 'accesspulse_language';

const MESSAGES = {
  en: {
    appName: 'AccessPulse',
    skipToContent: 'Skip to main content',
    navAsk: 'Ask',
    navHome: 'Home & Voice',
    navDiscover: 'Discover',
    navMap: 'Map',
    navCapture: 'Capture',
    navAudits: 'Access Audits',
    navPulse: 'Live Pulse',
    navAssistance: 'Assistance',
    navProfile: 'Profile',
    navProfileFull: 'Profile & Preferences',
    navMore: 'More',
    navGuide: 'Guide',
    navAccessibility: 'Display',
    askHeroTitle: 'Hey traveller, where are you headed?',
    askHeroSubtitle:
      'Check step-free entrances, ramps, lifts, and live barriers for wheelchair, walker, cane, and low-vision journeys — backed by video proof.',
    micButtonLabel: 'Tap to ask by voice',
    micPlaceholderNote: 'Live voice (Agent C) plugs in here after model smoke test.',
    searchPlaceholder: 'Search hospitals, offices, metro stations…',
    recentPlaces: 'Checked places in Pune',
    verdictUsable: 'Usable',
    verdictHelp: 'Usable with help',
    verdictNotUsable: 'Not usable',
    verdictUnknown: 'Not checked yet',
    staleWarning: 'May be out of date — re-check needed',
    googleMapsSays: 'Google Maps says',
    hearDetails: 'Hear details',
    showRouteVideo: 'Show route video',
    askQuestion: 'Ask a question',
    chooseLanguage: 'Choose your language',
    howDoYouGetAround: 'How do you get around?',
    continueBtn: 'Save and continue',
    estimatedTag: 'Estimated',
    measuredTag: 'Measured',
    checkedOn: 'Checked',
    daysAgo: 'days ago',
    viewReport: 'Institution fix-list',
    noData: 'Not checked yet',
  },
  hi: {
    appName: 'AccessPulse',
    skipToContent: 'मुख्य सामग्री पर जाएं',
    navAsk: 'पूछें',
    navHome: 'होम और आवाज़',
    navDiscover: 'खोजें',
    navMap: 'नक्शा',
    navCapture: 'रिकॉर्ड करें',
    navAudits: 'एक्सेस ऑडिट',
    navPulse: 'लाइव पल्स',
    navAssistance: 'सहायता',
    navProfile: 'प्रोफ़ाइल',
    navProfileFull: 'प्रोफ़ाइल और सेटिंग्स',
    navMore: 'और',
    navGuide: 'गाइड',
    navAccessibility: 'सुगम्यता',
    askHeroTitle: 'नमस्ते यात्री, आप कहाँ जाना चाहते हैं?',
    askHeroSubtitle:
      'व्हीलचेयर, वॉकर, छड़ी और कम दृष्टि के लिए रैंप, लिफ्ट, प्रवेशद्वार और लाइव बाधाओं की वीडियो-प्रमाणित जानकारी पूछें।',
    micButtonLabel: 'बोलकर पूछने के लिए दबाएं',
    micPlaceholderNote: 'मॉडल जांच के बाद लाइव आवाज़ (Agent C) यहां जुड़ेगी।',
    searchPlaceholder: 'अस्पताल, दफ़्तर, मेट्रो स्टेशन खोजें…',
    recentPlaces: 'पुणे की जांची गई जगहें',
    verdictUsable: 'जा सकते हैं',
    verdictHelp: 'मदद के साथ संभव',
    verdictNotUsable: 'उपयोग योग्य नहीं',
    verdictUnknown: 'अभी जांच नहीं हुई',
    staleWarning: 'जानकारी पुरानी हो सकती है — दोबारा जांच करें',
    googleMapsSays: 'Google Maps कहता है',
    hearDetails: 'विस्तार सुनें',
    showRouteVideo: 'रास्ते का वीडियो देखें',
    askQuestion: 'सवाल पूछें',
    chooseLanguage: 'अपनी भाषा चुनें',
    howDoYouGetAround: 'आप कैसे चलते हैं?',
    continueBtn: 'सहेजें और आगे बढ़ें',
    estimatedTag: 'अनुमानित',
    measuredTag: 'मापा गया',
    checkedOn: 'जांचा गया',
    daysAgo: 'दिन पहले',
    viewReport: 'संस्था सुधार सूची',
    noData: 'अभी जांच नहीं हुई',
  },
  mr: {
    appName: 'AccessPulse',
    skipToContent: 'मुख्य मजकुरावर जा',
    navAsk: 'विचारा',
    navHome: 'होम आणि आवाज',
    navDiscover: 'शोधा',
    navMap: 'नकाशा',
    navCapture: 'रेकॉर्ड करा',
    navAudits: 'अ‍ॅक्सेस ऑडिट',
    navPulse: 'लाइव्ह पल्स',
    navAssistance: 'मदत',
    navProfile: 'प्रोफाइल',
    navProfileFull: 'प्रोफाइल व सेटिंग्ज',
    navMore: 'अधिक',
    navGuide: 'मार्गदर्शक',
    navAccessibility: 'सुलभता',
    askHeroTitle: 'नमस्कार प्रवासी, तुम्हाला कुठे जायचे आहे?',
    askHeroSubtitle:
      'व्हीलचेअर, वॉकर, काठी आणि कमी दृष्टीसाठी रॅम्प, लिफ्ट, प्रवेशद्वार व थेट अडथळ्यांची व्हिडिओ-प्रमाणित माहिती विचारा.',
    micButtonLabel: 'बोलून विचारण्यासाठी दाबा',
    micPlaceholderNote: 'मॉडेल तपासणीनंतर लाईव्ह आवाज (Agent C) येथे जोडला जाईल.',
    searchPlaceholder: 'रुग्णालये, कार्यालये, मेट्रो स्थानके शोधा…',
    recentPlaces: 'पुण्यातील तपासलेली ठिकाणे',
    verdictUsable: 'वापरण्यायोग्य',
    verdictHelp: 'मदतीने शक्य',
    verdictNotUsable: 'वापरण्यायोग्य नाही',
    verdictUnknown: 'अद्याप तपासले नाही',
    staleWarning: 'माहिती जुनी असू शकते — पुन्हा तपासा',
    googleMapsSays: 'Google Maps म्हणते',
    hearDetails: 'तपशील ऐका',
    showRouteVideo: 'मार्गाचा व्हिडिओ पहा',
    askQuestion: 'प्रश्न विचारा',
    chooseLanguage: 'तुमची भाषा निवडा',
    howDoYouGetAround: 'तुम्ही कसे प्रवास करता?',
    continueBtn: 'जतन करा आणि पुढे जा',
    estimatedTag: 'अंदाजे',
    measuredTag: 'मोजलेले',
    checkedOn: 'तपासले',
    daysAgo: 'दिवसांपूर्वी',
    viewReport: 'संस्था दुरुस्ती यादी',
    noData: 'अद्याप तपासले नाही',
  },
} as const;

export type TranslationKeys = keyof (typeof MESSAGES)['en'];

interface I18nContextValue {
  language: LanguageCode;
  setLanguage: (lang: LanguageCode) => void;
  t: (key: TranslationKeys) => string;
}

const I18nContext = createContext<I18nContextValue>({
  language: 'en',
  setLanguage: () => undefined,
  t: (key) => MESSAGES.en[key],
});

function readStoredLang(): LanguageCode {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    if (val === 'en' || val === 'hi' || val === 'mr') return val;
  } catch {
    // ignore storage errors
  }
  return 'en';
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<LanguageCode>(readStoredLang);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const setLanguage = (lang: LanguageCode) => {
    setLanguageState(lang);
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      // ignore
    }
  };

  const t = (key: TranslationKeys): string => MESSAGES[language][key] ?? MESSAGES.en[key];

  return (
    <I18nContext.Provider value={{ language, setLanguage, t }}>{children}</I18nContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
