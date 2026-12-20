import type { LanguageCode, VerdictStatus } from '@accesspulse/shared';

export interface AskCopy {
  micIdle: string;
  micConnecting: string;
  micListening: string;
  micSpeaking: string;
  modeLive: string;
  modeFallback: string;
  statusIdle: string;
  statusConnecting: string;
  statusListening: string;
  statusSpeaking: string;
  statusFallback: string;
  statusError: string;
  fallbackHint: string;
  bargeInHint: string;
  stopBtn: string;
  repeatBtn: string;
  handsFreeToggle: string;
  transcriptLabel: string;
  typeLabel: string;
  typePlaceholder: string;
  askSubmitBtn: string;
  openPlaceBtn: string;
  openEvidenceBtn: string;
  sampleChipsHeading: string;
  sampleQueries: string[];
  placeSampleQueries: string[];
  loadingPlaces: string;
  apiErrorTitle: string;
  noPlacesTitle: string;
  noPlacesDesc: string;
  backToPlaces: string;
  loadingPlace: string;
  placeUnavailableTitle: string;
  placeUnavailableDesc: string;
  mapsWheelchairYes: string;
  mapsWheelchairNo: string;
  mapsWheelchairUnknown: string;
  bestEntranceFor: (profileLabel: string) => string;
  tryAnotherProfile: string;
  stopReadingBtn: string;
  entrancesHeading: string;
  askSheetTitle: (placeName: string) => string;
  askSheetClose: string;
  verdictLabels: Record<VerdictStatus, string>;
  hearDetailsTemplate: (placeName: string, status: string, reason: string, mapsLine: string) => string;
}

export const ASK_STRINGS: Record<LanguageCode, AskCopy> = {
  en: {
    micIdle: 'Tap to ask by voice',
    micConnecting: 'Connecting voice assistant…',
    micListening: 'Listening — tap to stop',
    micSpeaking: 'Speaking — tap to interrupt',
    modeLive: 'Live Voice',
    modeFallback: 'Push-to-Talk Fallback',
    statusIdle: 'Ready',
    statusConnecting: 'Connecting…',
    statusListening: 'Listening',
    statusSpeaking: 'Speaking',
    statusFallback: 'Fallback ready',
    statusError: 'Voice issue',
    fallbackHint: 'Live voice is unavailable right now — tap the mic or type below.',
    bargeInHint: 'Say "stop" to pause or "repeat" to hear again.',
    stopBtn: 'Stop',
    repeatBtn: 'Repeat',
    handsFreeToggle: 'Hands-free mode',
    transcriptLabel: 'You asked',
    typeLabel: 'Type a question instead',
    typePlaceholder: 'Ask about any gate or entrance…',
    askSubmitBtn: 'Ask',
    openPlaceBtn: 'View place verdict',
    openEvidenceBtn: 'Watch route video',
    sampleChipsHeading: 'Try asking',
    sampleQueries: [
      'Can I enter Ruby Hall Clinic OPD in a wheelchair?',
      'Is the PMC main gate ramp blocked?',
      'Does Shivajinagar Metro have a lift and tactile path?',
    ],
    placeSampleQueries: [
      'Which entrance is best for me?',
      'Are there any steps or steep ramps?',
      'What did the video not show?',
    ],
    loadingPlaces: 'Loading places…',
    apiErrorTitle: 'Could not reach API',
    noPlacesTitle: 'No matching places yet',
    noPlacesDesc: 'Try another search term or film a short route video from the Capture tab.',
    backToPlaces: 'Back to places',
    loadingPlace: 'Loading entrance verdicts…',
    placeUnavailableTitle: 'Place unavailable',
    placeUnavailableDesc: 'No data found.',
    mapsWheelchairYes: 'Wheelchair-accessible entrance',
    mapsWheelchairNo: 'No wheelchair entrance listed',
    mapsWheelchairUnknown: 'No data',
    bestEntranceFor: (profileLabel) => `Best entrance for ${profileLabel}`,
    tryAnotherProfile: 'Try another profile',
    stopReadingBtn: 'Stop audio',
    entrancesHeading: 'Entrances (best first)',
    askSheetTitle: (placeName) => `Ask about ${placeName}`,
    askSheetClose: 'Close question panel',
    verdictLabels: {
      usable: 'Usable',
      usable_with_help: 'Usable with help',
      not_usable: 'Not usable',
      unknown: 'Not checked yet',
    },
    hearDetailsTemplate: (placeName, status, reason, mapsLine) =>
      `${placeName}. Verdict: ${status}. ${reason} Google Maps says: ${mapsLine}.`,
  },
  hi: {
    micIdle: 'बोलकर पूछने के लिए दबाएं',
    micConnecting: 'वॉइस सहायक से जुड़ रहा है…',
    micListening: 'सुन रहा हूँ — रोकने के लिए दबाएं',
    micSpeaking: 'बोल रहा हूँ — रोकने के लिए दबाएं',
    modeLive: 'लाइव वॉइस',
    modeFallback: 'पुश-टू-टॉक फ़ॉलबैक',
    statusIdle: 'तैयार',
    statusConnecting: 'जुड़ रहा है…',
    statusListening: 'सुन रहा है',
    statusSpeaking: 'बोल रहा है',
    statusFallback: 'फ़ॉलबैक तैयार',
    statusError: 'वॉइस समस्या',
    fallbackHint: 'लाइव वॉइस अभी उपलब्ध नहीं है — माइक दबाएं या नीचे लिखें।',
    bargeInHint: 'रोकने के लिए "रुको" या दोबारा सुनने के लिए "दोहराओ" कहें।',
    stopBtn: 'रुको',
    repeatBtn: 'दोहराओ',
    handsFreeToggle: 'हैंड्स-फ़्री मोड',
    transcriptLabel: 'आपने पूछा',
    typeLabel: 'लिखकर सवाल पूछें',
    typePlaceholder: 'किसी गेट या रास्ते के बारे में पूछें…',
    askSubmitBtn: 'पूछें',
    openPlaceBtn: 'जगह की स्थिति देखें',
    openEvidenceBtn: 'रास्ते का वीडियो देखें',
    sampleChipsHeading: 'यह पूछकर देखें',
    sampleQueries: [
      'क्या रूबी हॉल क्लिनिक ओपीडी में व्हीलचेयर जा सकती है?',
      'क्या पीएमसी मुख्य गेट का रैंप रुका हुआ है?',
      'क्या शिवाजीनगर मेट्रो में लिफ़्ट और स्पर्श टाइल है?',
    ],
    placeSampleQueries: [
      'मेरे लिए सबसे अच्छा गेट कौन सा है?',
      'क्या यहाँ सीढ़ियाँ या खड़ा रैंप है?',
      'वीडियो में क्या साफ़ नहीं दिखा?',
    ],
    loadingPlaces: 'जगहें लोड हो रही हैं…',
    apiErrorTitle: 'API से संपर्क नहीं हो सका',
    noPlacesTitle: 'कोई मिलती जगह नहीं मिली',
    noPlacesDesc: 'दूसरा नाम खोजें या रिकॉर्ड टैब से रास्ते का छोटा वीडियो बनाएं।',
    backToPlaces: 'जगहों पर वापस जाएं',
    loadingPlace: 'प्रवेश जांच लोड हो रही है…',
    placeUnavailableTitle: 'जगह उपलब्ध नहीं है',
    placeUnavailableDesc: 'कोई डेटा नहीं मिला।',
    mapsWheelchairYes: 'व्हीलचेयर प्रवेश उपलब्ध',
    mapsWheelchairNo: 'व्हीलचेयर प्रवेश दर्ज नहीं',
    mapsWheelchairUnknown: 'कोई डेटा नहीं',
    bestEntranceFor: (profileLabel) => `${profileLabel} के लिए सबसे अच्छा प्रवेश`,
    tryAnotherProfile: 'दूसरी प्रोफ़ाइल देखें',
    stopReadingBtn: 'ऑडियो रोकें',
    entrancesHeading: 'प्रवेश द्वार (सबसे बेहतर पहले)',
    askSheetTitle: (placeName) => `${placeName} के बारे में पूछें`,
    askSheetClose: 'सवाल पैनल बंद करें',
    verdictLabels: {
      usable: 'जा सकते हैं',
      usable_with_help: 'मदद के साथ संभव',
      not_usable: 'उपयोग योग्य नहीं',
      unknown: 'अभी जांच नहीं हुई',
    },
    hearDetailsTemplate: (placeName, status, reason, mapsLine) =>
      `${placeName}। स्थिति: ${status}। ${reason} Google Maps कहता है: ${mapsLine}।`,
  },
  mr: {
    micIdle: 'बोलून विचारण्यासाठी दाबा',
    micConnecting: 'व्हॉइस सहाय्यक जोडत आहे…',
    micListening: 'ऐकत आहे — थांबवण्यासाठी दाबा',
    micSpeaking: 'बोलत आहे — थांबवण्यासाठी दाबा',
    modeLive: 'लाईव्ह आवाज',
    modeFallback: 'पुश-टू-टॉक पर्याय',
    statusIdle: 'तयार',
    statusConnecting: 'जोडत आहे…',
    statusListening: 'ऐकत आहे',
    statusSpeaking: 'बोलत आहे',
    statusFallback: 'पर्याय तयार',
    statusError: 'आवाज समस्या',
    fallbackHint: 'लाईव्ह आवाज सध्या उपलब्ध नाही — माइक दाबा किंवा खाली टाइप करा.',
    bargeInHint: 'थांबवण्यासाठी "थांबा" किंवा पुन्हा ऐकण्यासाठी "पुन्हा सांगा" म्हणा.',
    stopBtn: 'थांबा',
    repeatBtn: 'पुन्हा सांगा',
    handsFreeToggle: 'हँड्स-फ्री मोड',
    transcriptLabel: 'तुम्ही विचारले',
    typeLabel: 'टाइप करून प्रश्न विचारा',
    typePlaceholder: 'कोणत्याही प्रवेशद्वाराबद्दल विचारा…',
    askSubmitBtn: 'विचारा',
    openPlaceBtn: 'ठिकाणाचा निर्णय पहा',
    openEvidenceBtn: 'मार्गाचा व्हिडिओ पहा',
    sampleChipsHeading: 'हे विचारून पहा',
    sampleQueries: [
      'रूबी हॉल क्लिनिक ओपीडीमध्ये व्हीलचेअरने जाता येईल का?',
      'पीएमसी मुख्य गेटचा रॅम्प अडला आहे का?',
      'शिवाजीनगर मेट्रोमध्ये लिफ्ट आणि स्पर्श टाइल्स आहेत का?',
    ],
    placeSampleQueries: [
      'माझ्यासाठी कोणते प्रवेशद्वार सर्वोत्तम आहे?',
      'येथे पायऱ्या किंवा तीव्र रॅम्प आहे का?',
      'व्हिडिओमध्ये काय स्पष्ट दिसले नाही?',
    ],
    loadingPlaces: 'ठिकाणे लोड होत आहेत…',
    apiErrorTitle: 'API शी संपर्क होऊ शकला नाही',
    noPlacesTitle: 'जुळणारे ठिकाण अद्याप नाही',
    noPlacesDesc: 'वेगळे नाव शोधा किंवा रेकॉर्ड टॅबमधून छोटा व्हिडिओ तयार करा.',
    backToPlaces: 'ठिकाणांकडे परत जा',
    loadingPlace: 'प्रवेशद्वार निर्णय लोड होत आहेत…',
    placeUnavailableTitle: 'ठिकाण उपलब्ध नाही',
    placeUnavailableDesc: 'माहिती सापडली नाही.',
    mapsWheelchairYes: 'व्हीलचेअर प्रवेश उपलब्ध',
    mapsWheelchairNo: 'व्हीलचेअर प्रवेश नोंद नाही',
    mapsWheelchairUnknown: 'माहिती नाही',
    bestEntranceFor: (profileLabel) => `${profileLabel} साठी सर्वोत्तम प्रवेशद्वार`,
    tryAnotherProfile: 'दुसरी प्रोफाइल पहा',
    stopReadingBtn: 'ऑडिओ थांबवा',
    entrancesHeading: 'प्रवेशद्वारे (सर्वोत्तम प्रथम)',
    askSheetTitle: (placeName) => `${placeName} बद्दल विचारा`,
    askSheetClose: 'प्रश्न पॅनेल बंद करा',
    verdictLabels: {
      usable: 'वापरण्यायोग्य',
      usable_with_help: 'मदतीने शक्य',
      not_usable: 'वापरण्यायोग्य नाही',
      unknown: 'अद्याप तपासले नाही',
    },
    hearDetailsTemplate: (placeName, status, reason, mapsLine) =>
      `${placeName}. निर्णय: ${status}. ${reason} Google Maps म्हणते: ${mapsLine}.`,
  },
};
