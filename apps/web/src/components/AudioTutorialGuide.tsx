import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Camera,
  CarFront,
  CheckCircle2,
  Compass,
  Headphones,
  MapPin,
  Mic,
  PlayCircle,
  ShieldCheck,
  Sparkles,
  Square,
  UserCheck,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import type { LanguageCode } from '@accesspulse/shared';
import { useI18n } from '../lib/i18n';
import { useProfile } from '../lib/profile-context';
import { useAnnouncer } from '../lib/live-region';
import { useAccessibility } from '../lib/accessibility-context';
import { useTutorial } from '../lib/tutorial-context';
import { speakWithFallback, stopSpeaking } from '../live';

export interface AudioTutorialGuideProps {
  open: boolean;
  onClose: () => void;
  initialStep?: number;
}

interface TutorialStepCopy {
  badge: string;
  title: string;
  summary: string;
  bullets: string[];
  spokenScript: string;
  ctaLabel?: string;
  ctaTo?: string;
}

interface TutorialLocale {
  dialogTitle: string;
  dialogSubtitle: string;
  stepOf: (current: number, total: number) => string;
  closeLabel: string;
  listenStepLabel: string;
  stopAudioLabel: string;
  playAllLabel: string;
  playingTourLabel: string;
  prevLabel: string;
  nextLabel: string;
  doneLabel: string;
  accessTag: string;
  accessMini: string;
  pulseTag: string;
  pulseMini: string;
  profileChips: string[];
  askChip: string;
  driverChip: string;
  pulseLiveChips: [string, string];
  audioStatusPlaying: string;
  audioStatusLoading: string;
  audioStatusError: string;
  steps: TutorialStepCopy[];
}

const LANG_OPTIONS: ReadonlyArray<{ code: LanguageCode; native: string; langAttr: string }> = [
  { code: 'en', native: 'English', langAttr: 'en' },
  { code: 'hi', native: 'हिन्दी', langAttr: 'hi' },
  { code: 'mr', native: 'मराठी', langAttr: 'mr' },
];

const TUTORIAL_COPY: Record<LanguageCode, TutorialLocale> = {
  en: {
    dialogTitle: 'AccessPulse Audio Guide',
    dialogSubtitle: 'A quick 1-minute walkthrough to get comfortable with AccessPulse.',
    stepOf: (current, total) => `Step ${current} of ${total}`,
    closeLabel: 'Close guide',
    listenStepLabel: 'Listen to this step',
    stopAudioLabel: 'Stop audio',
    playAllLabel: 'Play full audio tour',
    playingTourLabel: 'Playing tour — Stop',
    prevLabel: 'Back',
    nextLabel: 'Next',
    doneLabel: 'Done',
    accessTag: 'ACCESS',
    accessMini: 'Video-verified last 100m',
    pulseTag: 'PULSE',
    pulseMini: 'Live 6-hour status',
    profileChips: ['Wheelchair', 'Power chair', 'Walker', 'Low vision', 'Blind / Cane', 'Elderly'],
    askChip: '"Is the east gate ramp clear?"',
    driverChip: 'Marathi & Hindi audio for driver',
    pulseLiveChips: ['Clear right now', 'Temporarily blocked'],
    audioStatusPlaying: 'Playing audio caption',
    audioStatusLoading: 'Loading voice audio…',
    audioStatusError: 'Audio unavailable right now — read the caption below.',
    steps: [
      {
        badge: 'Intro',
        title: 'What is Access & What is Pulse?',
        summary:
          'Maps usually stop at the building pin. AccessPulse covers the last 100 metres from drop-off to the actual door — combining two signals.',
        bullets: [
          'Access is permanent, video-verified proof of steps, ramps, door widths, and kerbs — tailored to your mobility profile.',
          'Pulse is the live 6-hour community heartbeat showing if an entrance is clear right now, blocked by parked scooters, or if a lift is out.',
        ],
        spokenScript:
          'Welcome to AccessPulse. Access means verified physical entry across the last one hundred metres, from drop-off to the actual door, checking steps, ramps, and door width for your mobility needs with video proof. Pulse is the live six hour heartbeat of that entrance, with quick community updates telling you if a ramp is clear right now or temporarily blocked.',
      },
      {
        badge: 'Profile',
        title: 'Set Your Mobility Profile',
        summary:
          'Tell AccessPulse how you get around so every gate verdict matches your exact needs instead of a generic wheelchair icon.',
        bullets: [
          'Choose from Wheelchair, Power Chair, Walker, Low Vision, Blind / Cane, or Elderly presets.',
          'Pick English, Hindi, or Marathi and adjust your preferred speaking speed.',
        ],
        spokenScript:
          'Step one. Set your mobility profile. Pick whether you use a manual wheelchair, power chair, walker, cane, or prefer low vision and elderly support. You can also choose English, Hindi, or Marathi and set a comfortable speaking speed.',
        ctaLabel: 'Choose my profile',
        ctaTo: '/onboarding',
      },
      {
        badge: 'Ask',
        title: 'Ask by Voice, Text, or Camera',
        summary:
          'No long forms. Speak naturally like you are asking a helpful friend, type a quick gate question, or snap a photo of an obstacle.',
        bullets: [
          'Tap the large luminous microphone orb to speak and hear instant spoken replies.',
          'Use Camera Assist to snap a doorway, kerb, or ramp and get immediate guidance.',
        ],
        spokenScript:
          'Step two. Ask by voice, text, or camera. Tap the glowing microphone orb to speak your question naturally, or type it in the box. If you are standing at a gate, tap Camera Assist to take a photo of a ramp, step, or doorway for instant guidance.',
        ctaLabel: 'Try Ask now',
        ctaTo: '/',
      },
      {
        badge: 'Verify',
        title: 'Check Maps, Video Proof & Driver Card',
        summary:
          'Never guess at the curb. Compare every gate visually, watch real timestamped video barriers, and hand clear directions to your driver.',
        bullets: [
          'Switch between Google Maps pins and an accessible entrance diagram.',
          'Open evidence videos at the exact barrier moment and play Marathi or Hindi drop-off audio for auto or cab drivers.',
        ],
        spokenScript:
          'Step three. Check maps, video proof, and the driver card. Open any checked place to compare gates on the map, watch short route videos right at the barrier moment, and play a Marathi or Hindi Driver Handoff card so your auto or cab driver drops you at the best gate.',
        ctaLabel: 'Explore Ruby Hall Clinic',
        ctaTo: '/places/place_ruby_hall_pune',
      },
      {
        badge: 'Contribute',
        title: 'Share Live Pulse or Record a Route',
        summary:
          'Help the next visitor in seconds. Report temporary changes right away or film a short walkthrough video so institutions can fix barriers.',
        bullets: [
          'Tap Clear right now or Blocked to update the live 6-hour Pulse for any entrance.',
          'Record a 60 to 90 second route video in Capture — AI flags barriers and protects privacy automatically.',
        ],
        spokenScript:
          'Step four. Share a live pulse or record a route. If you visit an entrance, leave a one tap check in saying whether it is clear or blocked right now. You can also record a short route video from drop off to the door to help others and guide institutions to fix barriers. You are ready to explore AccessPulse.',
        ctaLabel: 'Record a route',
        ctaTo: '/capture',
      },
    ],
  },
  hi: {
    dialogTitle: 'AccessPulse ऑडियो गाइड',
    dialogSubtitle: 'AccessPulse को आसानी से समझने के लिए 1 मिनट का त्वरित मार्गदर्शन।',
    stepOf: (current, total) => `चरण ${current} / ${total}`,
    closeLabel: 'गाइड बंद करें',
    listenStepLabel: 'यह चरण सुनें',
    stopAudioLabel: 'आवाज़ रोकें',
    playAllLabel: 'पूरा ऑडियो टूर सुनें',
    playingTourLabel: 'टूर चल रहा है — रोकें',
    prevLabel: 'पीछे',
    nextLabel: 'आगे',
    doneLabel: 'पूर्ण',
    accessTag: 'एक्सेस',
    accessMini: 'वीडियो-प्रमाणित आखिरी 100 मीटर',
    pulseTag: 'पल्स',
    pulseMini: 'लाइव 6-घंटे की स्थिति',
    profileChips: ['व्हीलचेयर', 'पावर चेयर', 'वॉकर', 'कम दृष्टि', 'ब्लाइंड / छड़ी', 'वरिष्ठ'],
    askChip: '"क्या पूर्वी गेट का रैंप खुला है?"',
    driverChip: 'ड्राइवर के लिए मराठी व हिन्दी ऑडियो',
    pulseLiveChips: ['अभी बिल्कुल खुला है', 'अस्थायी रूप से बंद'],
    audioStatusPlaying: 'ऑडियो चल रहा है',
    audioStatusLoading: 'आवाज़ तैयार हो रही है…',
    audioStatusError: 'अभी आवाज़ उपलब्ध नहीं है — नीचे लिखा विवरण पढ़ें।',
    steps: [
      {
        badge: 'परिचय',
        title: 'Access क्या है और Pulse क्या है?',
        summary:
          'मैप आमतौर पर सिर्फ़ बिल्डिंग तक छोड़ देते हैं। AccessPulse ड्रॉप-ऑफ़ से असली दरवाज़े तक आखिरी 100 मीटर की दो तरह से जानकारी देता है।',
        bullets: [
          'Access यानी वीडियो-प्रमाणित पक्की जानकारी — सीढ़ियां, रैंप, दरवाज़े की चौड़ाई और कर्ब, आपकी प्रोफ़ाइल के हिसाब से।',
          'Pulse यानी उस गेट की लाइव 6-घंटे की धड़कन — समुदाय से तुरंत पता चलता है कि रास्ता अभी खुला है, स्कूटर से बंद है या लिफ्ट खराब है।',
        ],
        spokenScript:
          'AccessPulse में आपका स्वागत है। एक्सेस का मतलब है ड्रॉप ऑफ से असली दरवाज़े तक आखिरी सौ मीटर की पक्की जानकारी, जिसमें वीडियो सबूत के साथ सीढ़ियां, रैंप और दरवाज़े की चौड़ाई जांची जाती है। पल्स का मतलब है उस गेट की लाइव छह घंटे की स्थिति, जिससे तुरंत पता चलता है कि रास्ता अभी खुला है या किसी वजह से बंद है।',
      },
      {
        badge: 'प्रोफ़ाइल',
        title: 'अपनी मोबिलिटी प्रोफ़ाइल चुनें',
        summary:
          'बताएं कि आप कैसे चलते हैं ताकि हर गेट का नतीजा आपकी असली ज़रूरत के अनुसार हो।',
        bullets: [
          'व्हीलचेयर, पावर चेयर, वॉकर, कम दृष्टि, छड़ी या वरिष्ठ नागरिक विकल्प चुनें।',
          'हिन्दी, मराठी या अंग्रेज़ी चुनें और बोलने की गति तय करें।',
        ],
        spokenScript:
          'चरण एक। अपनी मोबिलिटी प्रोफ़ाइल चुनें। आप व्हीलचेयर, पावर चेयर, वॉकर, छड़ी या वरिष्ठ सहायता चुन सकते हैं। यहीं से हिन्दी, मराठी या अंग्रेज़ी भाषा और बोलने की गति भी बदल सकते हैं।',
        ctaLabel: 'मेरी प्रोफ़ाइल चुनें',
        ctaTo: '/onboarding',
      },
      {
        badge: 'पूछें',
        title: 'बोलकर, लिखकर या कैमरे से पूछें',
        summary:
          'कोई लंबा फॉर्म नहीं। बस आवाज़ से पूछें, टाइप करें या सामने दिख रही बाधा की फ़ोटो लें।',
        bullets: [
          'बड़े माइक बटन को दबाएं और तुरंत बोली हुई जानकारी सुनें।',
          'गेट या रैंप पर खड़े होकर कैमरा असिस्ट से तुरंत सलाह पाएं।',
        ],
        spokenScript:
          'चरण दो। बोलकर, लिखकर या कैमरे से पूछें। माइक बटन दबाकर अपना सवाल सामान्य तरीके से बोलें या टाइप करें। अगर आप किसी दरवाज़े या रैंप के पास हैं तो कैमरा असिस्ट से फ़ोटो खींचकर तुरंत मार्गदर्शन लें।',
        ctaLabel: 'पूछकर देखें',
        ctaTo: '/',
      },
      {
        badge: 'जांचें',
        title: 'मैप, वीडियो सबूत और ड्राइवर कार्ड देखें',
        summary:
          'सड़क पर अंदाज़ा लगाने की ज़रूरत नहीं। गेट तुलना करें, वीडियो सबूत देखें और ड्राइवर को सही जगह बताएं।',
        bullets: [
          'Google Maps और सरल प्रवेश आरेख के बीच आसानी से बदलें।',
          'सटीक बाधा वाले समय पर वीडियो देखें और ऑटो या कैब ड्राइवर को हिन्दी या मराठी ऑडियो सुनाएं।',
        ],
        spokenScript:
          'चरण तीन। मैप, वीडियो सबूत और ड्राइवर कार्ड देखें। किसी भी जांची गई जगह पर जाकर गेट की तुलना करें, वीडियो में बाधा का सही पल देखें और ड्राइवर हैंडऑफ़ कार्ड से ऑटो या कैब ड्राइवर को सही दरवाज़ा बताएं।',
        ctaLabel: 'रूबी हॉल क्लिनिक देखें',
        ctaTo: '/places/place_ruby_hall_pune',
      },
      {
        badge: 'योगदान',
        title: 'लाइव पल्स साझा करें या वीडियो रिकॉर्ड करें',
        summary:
          'अगले व्यक्ति की मदद सिर्फ़ एक टैप में करें। तुरंत स्थिति अपडेट करें या छोटा रूट वीडियो बनाएं।',
        bullets: [
          'एक टैप से बताएं कि गेट अभी खुला है या अस्थायी रूप से बंद है।',
          '60 से 90 सेकंड का वीडियो रिकॉर्ड करें — AI बाधाएं पहचानकर गोपनीयता सुरक्षित रखता है।',
        ],
        spokenScript:
          'चरण चार। लाइव पल्स साझा करें या नया रास्ता रिकॉर्ड करें। एक टैप से बताएं कि अभी रैंप खुला है या बंद। आप छोटा रूट वीडियो भी रिकॉर्ड कर सकते हैं ताकि दूसरे लोगों और संस्थाओं को सुधार में मदद मिले। अब आप AccessPulse इस्तेमाल करने के लिए तैयार हैं।',
        ctaLabel: 'रास्ता रिकॉर्ड करें',
        ctaTo: '/capture',
      },
    ],
  },
  mr: {
    dialogTitle: 'AccessPulse ऑडिओ मार्गदर्शक',
    dialogSubtitle: 'AccessPulse सहज समजण्यासाठी 1 मिनिटाची सोपी माहिती.',
    stepOf: (current, total) => `टप्पा ${current} / ${total}`,
    closeLabel: 'मार्गदर्शक बंद करा',
    listenStepLabel: 'हा टप्पा ऐका',
    stopAudioLabel: 'आवाज थांबवा',
    playAllLabel: 'पूर्ण ऑडिओ टूर ऐका',
    playingTourLabel: 'टूर सुरू आहे — थांबवा',
    prevLabel: 'मागे',
    nextLabel: 'पुढे',
    doneLabel: 'पूर्ण',
    accessTag: 'अ‍ॅक्सेस',
    accessMini: 'व्हिडिओ-पडताळलेले शेवटचे 100 मी',
    pulseTag: 'पल्स',
    pulseMini: 'थेट 6-तासांची स्थिती',
    profileChips: ['व्हीलचेअर', 'पॉवर चेअर', 'वॉकर', 'कमी दृष्टी', 'काठी / अंध', 'ज्येष्ठ'],
    askChip: '"पूर्व गेटचा रॅम्प खुला आहे का?"',
    driverChip: 'ड्रायव्हरसाठी मराठी व हिन्दी ऑडिओ',
    pulseLiveChips: ['आता मोकळा आहे', 'तात्पुरता बंद'],
    audioStatusPlaying: 'ऑडिओ सुरू आहे',
    audioStatusLoading: 'आवाज तयार होत आहे…',
    audioStatusError: 'सध्या आवाज उपलब्ध नाही — खालील माहिती वाचा.',
    steps: [
      {
        badge: 'ओळख',
        title: 'Access म्हणजे काय आणि Pulse म्हणजे काय?',
        summary:
          'नकाशे सहसा फक्त इमारतीपर्यंत दाखवतात. AccessPulse ड्रॉप-ऑफपासून मुख्य दारापर्यंत शेवटच्या 100 मीटरची दोन प्रकारे माहिती देते.',
        bullets: [
          'Access म्हणजे व्हिडिओ-पुराव्यासह कायमस्वरूपी तपासणी — पायऱ्या, रॅम्प, दाराची रुंदी आणि कर्ब, तुमच्या प्रोफाइलनुसार.',
          'Pulse म्हणजे गेटची थेट 6-तासांची स्थिती — आत्ता रॅम्प मोकळा आहे का, गाड्यांनी अडवला आहे का किंवा लिफ्ट बंद आहे का ते कळते.',
        ],
        spokenScript:
          'AccessPulse मध्ये तुमचे स्वागत आहे. अ‍ॅक्सेस म्हणजे ड्रॉप ऑफपासून प्रत्यक्ष दारापर्यंत शेवटच्या शंभर मीटरची व्हिडिओ पुराव्यासह तपासलेली माहिती, ज्यात पायऱ्या, रॅम्प आणि दाराची रुंदी तपासली जाते. पल्स म्हणजे त्या गेटची थेट सहा तासांची स्थिती, ज्यामुळे रस्ता आत्ता मोकळा आहे की तात्पुरता बंद हे लगेच समजते.',
      },
      {
        badge: 'प्रोफाइल',
        title: 'तुमची मोबिलिटी प्रोफाइल निवडा',
        summary:
          'तुम्ही कसा प्रवास करता ते सांगा म्हणजे प्रत्येक गेटचा निकाल तुमच्या गरजेनुसार मिळेल.',
        bullets: [
          'व्हीलचेअर, पॉवर चेअर, वॉकर, कमी दृष्टी, काठी किंवा ज्येष्ठ पर्याय निवडा.',
          'मराठी, हिन्दी किंवा इंग्रजी भाषा व बोलण्याचा वेग निवडा.',
        ],
        spokenScript:
          'टप्पा एक. तुमची मोबिलिटी प्रोफाइल निवडा. तुम्ही व्हीलचेअर, पॉवर चेअर, वॉकर, काठी किंवा ज्येष्ठ सहाय्य निवडू शकता. तसेच मराठी, हिन्दी किंवा इंग्रजी भाषा आणि बोलण्याचा वेग ठरवू शकता.',
        ctaLabel: 'माझी प्रोफाइल निवडा',
        ctaTo: '/onboarding',
      },
      {
        badge: 'विचारा',
        title: 'बोलून, लिहून किंवा कॅमेऱ्याने विचारा',
        summary:
          'मोठे फॉर्म भरण्याची गरज नाही. थेट बोलून विचारा, टाईप करा किंवा अडथळ्याचा फोटो काढा.',
        bullets: [
          'मोठ्या माइक बटणावर दाबा आणि लगेच आवाजात उत्तर ऐका.',
          'कॅमेरा असिस्टने गेट किंवा रॅम्पचा फोटो काढून तत्काळ मार्गदर्शन घ्या.',
        ],
        spokenScript:
          'टप्पा दोन. बोलून, लिहून किंवा कॅमेऱ्याने विचारा. माइक बटण दाबून तुमचा प्रश्न सहज बोला किंवा टाईप करा. गेटवर असाल तर कॅमेरा असिस्टने फोटो काढून लगेच मदत घ्या.',
        ctaLabel: 'विचारून पहा',
        ctaTo: '/',
      },
      {
        badge: 'पडताळणी',
        title: 'नकाशा, व्हिडिओ पुरावा आणि ड्रायव्हर कार्ड',
        summary:
          'रस्त्यावर अंदाज बांधू नका. गेटची तुलना करा, व्हिडिओ पहा आणि ड्रायव्हरला अचूक सूचना ऐकवा.',
        bullets: [
          'Google Maps आणि सोप्या प्रवेश आकृतीमध्ये सहज बदल करा.',
          'अडथळ्याच्या अचूक वेळेचा व्हिडिओ पहा आणि रिक्षा किंवा कॅब ड्रायव्हरसाठी मराठी ऑडिओ चालवा.',
        ],
        spokenScript:
          'टप्पा तीन. नकाशा, व्हिडिओ पुरावा आणि ड्रायव्हर कार्ड पहा. तपासलेल्या कोणत्याही ठिकाणावर जाऊन गेटची तुलना करा, व्हिडिओमध्ये अडथळ्याचा अचूक क्षण पहा आणि ड्रायव्हर हँडऑफ कार्डने रिक्षा किंवा कॅब ड्रायव्हरला योग्य गेट सांगा.',
        ctaLabel: 'रुबी हॉल क्लिनिक पहा',
        ctaTo: '/places/place_ruby_hall_pune',
      },
      {
        badge: 'सहभाग',
        title: 'थेट पल्स शेअर करा किंवा मार्ग रेकॉर्ड करा',
        summary:
          'पुढील प्रवाशांना एका टॅपमध्ये मदत करा. सध्याची स्थिती कळवा किंवा छोटा मार्ग व्हिडिओ बनवा.',
        bullets: [
          'गेट आत्ता मोकळा आहे की बंद, हे एका टॅपने शेअर करा.',
          '60 ते 90 सेकंदांचा व्हिडिओ रेकॉर्ड करा — AI अडथळे शोधतो आणि गोपनीयता जपतो.',
        ],
        spokenScript:
          'टप्पा चार. थेट पल्स शेअर करा किंवा मार्ग रेकॉर्ड करा. एका टॅपवर सांगा की रॅम्प आत्ता मोकळा आहे की बंद. तुम्ही छोटा व्हिडिओही रेकॉर्ड करू शकता जेणेकरून इतरांना आणि संस्थांना दुरुस्तीसाठी मदत होईल. आता तुम्ही AccessPulse वापरण्यासाठी तयार आहात.',
        ctaLabel: 'मार्ग रेकॉर्ड करा',
        ctaTo: '/capture',
      },
    ],
  },
};

function StepIllustration({
  stepIndex,
  copy,
}: {
  stepIndex: number;
  copy: TutorialLocale;
}) {
  if (stepIndex === 0) {
    return (
      <div
        aria-hidden="true"
        className="grid grid-cols-1 gap-3 sm:grid-cols-2"
      >
        <div className="flex items-center gap-3 rounded-2xl border border-[var(--ap-primary-border)] bg-[var(--ap-primary-soft)] p-3.5">
          <span className="ap-animate-float flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--ap-primary)] text-[var(--ap-primary-fg)] shadow-sm">
            <ShieldCheck className="h-6 w-6" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-extrabold tracking-widest text-[var(--ap-primary)]">
              {copy.accessTag}
            </p>
            <p className="text-sm font-semibold text-[var(--ap-text)]">
              {copy.accessMini}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 rounded-2xl border border-[var(--ap-usable-border)]/50 bg-[var(--ap-usable-bg)] p-3.5">
          <span className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--ap-surface)] text-[var(--ap-usable-text)] shadow-sm">
            <span className="ap-pulse-halo absolute inset-0 rounded-2xl bg-[var(--ap-usable-border)]/40" />
            <Activity className="relative h-6 w-6" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-extrabold tracking-widest text-[var(--ap-usable-text)]">
              {copy.pulseTag}
            </p>
            <p className="text-sm font-semibold text-[var(--ap-text)]">
              {copy.pulseMini}
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (stepIndex === 1) {
    return (
      <div
        aria-hidden="true"
        className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/60 p-4"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--ap-primary)] text-[var(--ap-primary-fg)] shadow-xs">
          <UserCheck className="h-5 w-5" />
        </span>
        {copy.profileChips.map((chip, idx) => (
          <span
            key={chip}
            className={`ap-animate-scale-in rounded-full border px-3 py-1.5 text-xs font-semibold ${
              idx === 0
                ? 'border-[var(--ap-primary)] bg-[var(--ap-primary-soft)] text-[var(--ap-primary)]'
                : 'border-[var(--ap-border-strong)]/60 bg-[var(--ap-surface)] text-[var(--ap-text)]'
            }`}
            style={{ animationDelay: `${idx * 45}ms` }}
          >
            {chip}
          </span>
        ))}
      </div>
    );
  }

  if (stepIndex === 2) {
    return (
      <div
        aria-hidden="true"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--ap-primary-border)] bg-[var(--ap-primary-soft)]/70 p-4"
      >
        <div className="flex items-center gap-3">
          <span className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-white shadow-md">
            <span className="ap-pulse-halo absolute -inset-1 rounded-full bg-[var(--ap-primary)]/30" />
            <span
              className="ap-luminous-orb relative flex h-14 w-14 items-center justify-center rounded-full"
            >
              <Mic className="h-6 w-6" />
            </span>
          </span>
          <span className="rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface)] px-3.5 py-2 text-sm font-semibold text-[var(--ap-text)] shadow-xs">
            {copy.askChip}
          </span>
        </div>

        <span className="inline-flex items-center gap-2 rounded-xl border border-[var(--ap-border-strong)]/60 bg-[var(--ap-surface)] px-3 py-2 text-xs font-bold text-[var(--ap-text)]">
          <Camera className="h-4 w-4 text-[var(--ap-primary)]" />
          <span>Camera Assist</span>
        </span>
      </div>
    );
  }

  if (stepIndex === 3) {
    return (
      <div
        aria-hidden="true"
        className="grid grid-cols-1 gap-2.5 sm:grid-cols-3"
      >
        <div className="flex items-center gap-2.5 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/70 p-3">
          <MapPin className="h-5 w-5 shrink-0 text-[var(--ap-primary)]" />
          <span className="text-xs font-bold text-[var(--ap-text)]">Gate comparison map</span>
        </div>
        <div className="flex items-center gap-2.5 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/70 p-3">
          <PlayCircle className="h-5 w-5 shrink-0 text-[var(--ap-primary)]" />
          <span className="text-xs font-bold text-[var(--ap-text)]">Timestamped video proof</span>
        </div>
        <div className="flex items-center gap-2.5 rounded-2xl border border-[var(--ap-primary-border)] bg-[var(--ap-primary-soft)] p-3">
          <CarFront className="h-5 w-5 shrink-0 text-[var(--ap-primary)]" />
          <span className="text-xs font-bold text-[var(--ap-primary)]">{copy.driverChip}</span>
        </div>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/60 p-4"
    >
      <span className="inline-flex items-center gap-2 rounded-full border border-[var(--ap-usable-border)] bg-[var(--ap-usable-bg)] px-3.5 py-1.5 text-xs font-bold text-[var(--ap-usable-text)]">
        <span className="relative flex h-2.5 w-2.5">
          <span className="ap-pulse-halo absolute inline-flex h-full w-full rounded-full bg-[var(--ap-usable-border)]" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[var(--ap-usable-border)]" />
        </span>
        <span>{copy.pulseLiveChips[0]}</span>
      </span>
      <span className="inline-flex items-center gap-2 rounded-full border border-[var(--ap-not-usable-border)] bg-[var(--ap-not-usable-bg)] px-3.5 py-1.5 text-xs font-bold text-[var(--ap-not-usable-text)]">
        <Activity className="h-3.5 w-3.5" />
        <span>{copy.pulseLiveChips[1]}</span>
      </span>
      <span className="inline-flex items-center gap-2 rounded-full border border-[var(--ap-primary-border)] bg-[var(--ap-primary-soft)] px-3.5 py-1.5 text-xs font-bold text-[var(--ap-primary)]">
        <Video className="h-3.5 w-3.5" />
        <span>60–90s route capture</span>
      </span>
    </div>
  );
}

/**
 * Interactive 5-step multilingual Audio Tutorial Guide modal.
 * Uses Gemini TTS via speakWithFallback() with clean captions, zero preamble,
 * and full sequential "Play full audio tour" auto-advance.
 */
export function AudioTutorialGuide({
  open,
  onClose,
  initialStep = 0,
}: AudioTutorialGuideProps) {
  const { language } = useI18n();
  const { profile } = useProfile();
  const { announce } = useAnnouncer();
  const { speechRate } = useAccessibility();
  const { startTour } = useTutorial();
  const navigate = useNavigate();

  const titleId = useId();
  const descId = useId();
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const tourSessionRef = useRef(0);
  const autoStartedOpenRef = useRef(false);

  const [guideLang, setGuideLang] = useState<LanguageCode>(language);
  const [stepIndex, setStepIndex] = useState(() =>
    Math.max(0, Math.min(4, initialStep)),
  );
  const [audioMode, setAudioMode] = useState<'idle' | 'loading' | 'playing' | 'error'>('idle');
  const [tourPlaying, setTourPlaying] = useState(false);
  const [caption, setCaption] = useState('');

  const copy = TUTORIAL_COPY[guideLang];
  const step = copy.steps[stepIndex] ?? copy.steps[0]!;
  const totalSteps = copy.steps.length;

  const stopAudio = useCallback(() => {
    tourSessionRef.current += 1;
    stopSpeaking();
    setTourPlaying(false);
    setAudioMode('idle');
  }, []);

  // Sync language & starting step whenever modal opens
  useEffect(() => {
    if (!open) {
      autoStartedOpenRef.current = false;
      return;
    }
    const clampedStart = Math.max(0, Math.min(4, initialStep));
    setGuideLang(language);
    setStepIndex(clampedStart);
    setCaption('');
    setAudioMode('idle');
    setTourPlaying(false);
  }, [open, language, initialStep]);

  // Focus capture/restore & unmount cleanup
  useEffect(() => {
    if (!open) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      closeBtnRef.current?.focus();
    }, 0);

    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      tourSessionRef.current += 1;
      stopSpeaking();
      previousFocusRef.current?.focus();
    };
  }, [open]);

  const handleClose = useCallback(() => {
    stopAudio();
    onClose();
  }, [onClose, stopAudio]);

  const speakSingleStep = useCallback(
    async (index: number, lang: LanguageCode, sessionId: number): Promise<boolean> => {
      const targetStep = TUTORIAL_COPY[lang].steps[index];
      if (!targetStep) return false;

      setAudioMode('loading');
      setCaption(targetStep.spokenScript);
      announce(targetStep.title);

      try {
        const result = await speakWithFallback({
          text: targetStep.spokenScript,
          language: lang,
          speechRate: speechRate ?? profile.speechRate ?? 1.0,
          onCaption: (text) => {
            if (tourSessionRef.current === sessionId) setCaption(text);
          },
          onStateChange: (state) => {
            if (tourSessionRef.current !== sessionId) return;
            setAudioMode(state === 'speaking' ? 'playing' : 'idle');
          },
        });
        if (tourSessionRef.current !== sessionId) return false;
        if (result.source === 'cancelled') return false;
        if (result.source === 'caption-only') {
          setAudioMode('error');
          return false;
        }
        return true;
      } catch {
        if (tourSessionRef.current === sessionId) {
          setAudioMode('error');
        }
        return false;
      }
    },
    [announce, profile.speechRate, speechRate],
  );

  const handlePlayStep = useCallback(() => {
    if (audioMode === 'playing' || audioMode === 'loading' || tourPlaying) {
      stopAudio();
      return;
    }
    const sessionId = ++tourSessionRef.current;
    void speakSingleStep(stepIndex, guideLang, sessionId);
  }, [audioMode, guideLang, speakSingleStep, stepIndex, stopAudio, tourPlaying]);

  // Immediately enable audio when the Audio Guide opens; pauses on Stop, Next, or Close.
  useEffect(() => {
    if (!open || autoStartedOpenRef.current) return;
    autoStartedOpenRef.current = true;
    const clampedStart = Math.max(0, Math.min(4, initialStep));
    const sessionId = ++tourSessionRef.current;
    void speakSingleStep(clampedStart, language, sessionId);
  }, [initialStep, language, open, speakSingleStep]);

  const handlePlayAll = useCallback(async () => {
    if (tourPlaying) {
      stopAudio();
      return;
    }
    stopSpeaking();
    const sessionId = ++tourSessionRef.current;
    setTourPlaying(true);

    for (let i = 0; i < totalSteps; i += 1) {
      if (tourSessionRef.current !== sessionId) break;
      setStepIndex(i);
      const ok = await speakSingleStep(i, guideLang, sessionId);
      if (tourSessionRef.current !== sessionId || !ok) break;
    }

    if (tourSessionRef.current === sessionId) {
      setTourPlaying(false);
      setAudioMode('idle');
    }
  }, [guideLang, speakSingleStep, stopAudio, totalSteps, tourPlaying]);

  const handleGoStep = useCallback(
    (nextIndex: number) => {
      stopAudio();
      const clamped = Math.max(0, Math.min(totalSteps - 1, nextIndex));
      setStepIndex(clamped);
      const target = copy.steps[clamped];
      if (target) {
        announce(`${copy.stepOf(clamped + 1, totalSteps)}: ${target.title}`);
        const sessionId = ++tourSessionRef.current;
        void speakSingleStep(clamped, guideLang, sessionId);
      }
    },
    [announce, copy, guideLang, speakSingleStep, stopAudio, totalSteps],
  );

  const handleLanguageChange = useCallback(
    (nextLang: LanguageCode) => {
      stopAudio();
      setGuideLang(nextLang);
      setCaption('');
      const target = TUTORIAL_COPY[nextLang].steps[stepIndex];
      if (target) {
        announce(`${TUTORIAL_COPY[nextLang].dialogTitle} — ${target.title}`);
      }
    },
    [announce, stepIndex, stopAudio],
  );

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        handleClose();
      } else if (event.key === 'ArrowRight' && stepIndex < totalSteps - 1) {
        event.preventDefault();
        handleGoStep(stepIndex + 1);
      } else if (event.key === 'ArrowLeft' && stepIndex > 0) {
        event.preventDefault();
        handleGoStep(stepIndex - 1);
      }
    },
    [handleClose, handleGoStep, stepIndex, totalSteps],
  );

  const handleTryCta = useCallback(
    (to: string) => {
      stopAudio();
      onClose();
      navigate(to);
    },
    [navigate, onClose, stopAudio],
  );

  if (!open || typeof document === 'undefined') return null;

  const isBusySpeaking = audioMode === 'playing' || audioMode === 'loading';

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        data-testid="audio-tutorial-dialog"
        onKeyDown={handleKeyDown}
        className="ap-animate-scale-in relative flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-[var(--ap-radius-lg)] border border-[var(--ap-border-strong)]/60 bg-[var(--ap-surface)] text-[var(--ap-text)] shadow-2xl"
      >
        {/* Top bar */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/40 px-4 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="ap-luminous-orb ap-luminous-orb-sm flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
              aria-hidden="true"
            >
              <Headphones className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2
                id={titleId}
                className="truncate text-lg font-extrabold tracking-tight text-[var(--ap-text)] sm:text-xl"
              >
                {copy.dialogTitle}
              </h2>
              <p id={descId} className="text-xs text-[var(--ap-text-muted)] sm:text-sm">
                {copy.dialogSubtitle}
              </p>
            </div>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={handleClose}
            aria-label={copy.closeLabel}
            data-testid="tutorial-close-btn"
            className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[var(--ap-border-strong)]/60 bg-[var(--ap-surface)] text-[var(--ap-text)] transition-colors hover:border-[var(--ap-primary)] hover:bg-[var(--ap-primary-soft)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable content body */}
        <div className="flex-1 space-y-3.5 overflow-y-auto px-4 py-3.5 sm:px-6 sm:py-4">
          {/* Language switcher + progress */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div
              role="group"
              aria-label="Guide language"
              className="inline-flex w-full gap-1.5 sm:w-auto"
            >
              {LANG_OPTIONS.map((opt) => {
                const selected = guideLang === opt.code;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    lang={opt.langAttr}
                    aria-pressed={selected}
                    data-testid={`tutorial-lang-${opt.code}`}
                    onClick={() => handleLanguageChange(opt.code)}
                    className={`min-h-[48px] flex-1 rounded-full border px-3.5 text-sm font-bold transition-colors sm:flex-none ${
                      selected
                        ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)] shadow-xs'
                        : 'border-[var(--ap-border-strong)]/70 bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)]'
                    }`}
                  >
                    {opt.native}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-3 sm:justify-end">
              <span
                data-testid="tutorial-step-counter"
                className="text-xs font-bold uppercase tracking-wider text-[var(--ap-text-muted)]"
              >
                {copy.stepOf(stepIndex + 1, totalSteps)}
              </span>
              <div
                role="progressbar"
                aria-label={copy.stepOf(stepIndex + 1, totalSteps)}
                aria-valuenow={stepIndex + 1}
                aria-valuemin={1}
                aria-valuemax={totalSteps}
                className="flex items-center gap-1.5"
              >
                {copy.steps.map((s, idx) => (
                  <span
                    key={s.badge}
                    aria-hidden="true"
                    className={`h-2 rounded-full transition-all duration-300 ${
                      idx === stepIndex
                        ? 'w-7 bg-[var(--ap-primary)]'
                        : idx < stepIndex
                          ? 'w-2.5 bg-[var(--ap-primary)]/50'
                          : 'w-2.5 bg-[var(--ap-border-strong)]/50'
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Animated active step content */}
          <div
            key={`${guideLang}-${stepIndex}`}
            className="ap-animate-fade-up space-y-3 rounded-[var(--ap-radius)] border border-[var(--ap-border)] bg-[var(--ap-bg)]/70 p-3.5 sm:p-4"
          >
            <div className="space-y-1.5">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--ap-primary-border)] bg-[var(--ap-primary-soft)] px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-[var(--ap-primary)]">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{step.badge}</span>
              </span>
              <h3
                data-testid="tutorial-step-title"
                className="text-xl font-extrabold tracking-tight text-[var(--ap-text)] sm:text-2xl"
              >
                {step.title}
              </h3>
              <p className="text-sm leading-relaxed text-[var(--ap-text-muted)] sm:text-base">
                {step.summary}
              </p>
            </div>

            <StepIllustration stepIndex={stepIndex} copy={copy} />

            <ul className="space-y-2">
              {step.bullets.map((bullet) => (
                <li
                  key={bullet}
                  className="flex items-start gap-2.5 text-sm leading-relaxed text-[var(--ap-text)]"
                >
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ap-primary)]"
                    aria-hidden="true"
                  />
                  <span>{bullet}</span>
                </li>
              ))}
            </ul>

            {step.ctaLabel && step.ctaTo && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => handleTryCta(step.ctaTo!)}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[var(--ap-primary)] bg-[var(--ap-primary-soft)] px-4 text-sm font-bold text-[var(--ap-primary)] transition-colors hover:bg-[var(--ap-primary)] hover:text-[var(--ap-primary-fg)]"
                >
                  <span>{step.ctaLabel}</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          {/* Audio controls & live caption */}
          <div className="space-y-3 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/40 p-3.5 sm:p-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                data-testid="tutorial-play-step"
                onClick={handlePlayStep}
                aria-pressed={isBusySpeaking && !tourPlaying}
                className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full bg-[var(--ap-primary)] px-4 text-sm font-bold text-[var(--ap-primary-fg)] shadow-sm transition-colors hover:bg-[var(--ap-primary-hover)] sm:flex-none"
              >
                {isBusySpeaking && !tourPlaying ? (
                  <>
                    <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                    <span>{copy.stopAudioLabel}</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="h-4 w-4" aria-hidden="true" />
                    <span>{copy.listenStepLabel}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                data-testid="tutorial-play-all"
                onClick={() => void handlePlayAll()}
                aria-pressed={tourPlaying}
                className={`inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full border px-4 text-sm font-bold transition-colors sm:flex-none ${
                  tourPlaying
                    ? 'border-[var(--ap-not-usable-border)] bg-[var(--ap-not-usable-bg)] text-[var(--ap-not-usable-text)]'
                    : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)] hover:bg-[var(--ap-primary-soft)]'
                }`}
              >
                {tourPlaying ? (
                  <>
                    <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                    <span>{copy.playingTourLabel}</span>
                  </>
                ) : (
                  <>
                    <PlayCircle className="h-4 w-4 text-[var(--ap-primary)]" aria-hidden="true" />
                    <span>{copy.playAllLabel}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  stopAudio();
                  startTour();
                }}
                className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full border border-[var(--ap-primary-border)] bg-[var(--ap-primary-soft)] px-4 text-sm font-bold text-[var(--ap-primary)] transition-colors hover:bg-[var(--ap-primary)] hover:text-[var(--ap-primary-fg)] sm:flex-none"
              >
                <Compass className="h-4 w-4" aria-hidden="true" />
                <span>
                  {guideLang === 'hi'
                    ? 'इंटरैक्टिव टूर'
                    : guideLang === 'mr'
                      ? 'इंटरअ‍ॅक्टिव्ह टूर'
                      : 'Interactive Tour'}
                </span>
              </button>
            </div>

            {(caption || audioMode !== 'idle') && (
              <div
                role="status"
                aria-live="polite"
                data-testid="tutorial-audio-caption"
                className="flex items-start gap-3 rounded-xl border border-[var(--ap-primary-border)]/70 bg-[var(--ap-surface)] p-3"
              >
                <span
                  aria-hidden="true"
                  className="mt-0.5 flex h-5 shrink-0 items-end gap-0.5"
                >
                  <span className={`w-1 rounded-full bg-[var(--ap-primary)] ${audioMode === 'playing' ? 'ap-eq-bar-1 h-5' : 'h-2 opacity-60'}`} />
                  <span className={`w-1 rounded-full bg-[var(--ap-primary)] ${audioMode === 'playing' ? 'ap-eq-bar-2 h-5' : 'h-3.5 opacity-60'}`} />
                  <span className={`w-1 rounded-full bg-[var(--ap-primary)] ${audioMode === 'playing' ? 'ap-eq-bar-3 h-5' : 'h-2.5 opacity-60'}`} />
                  <span className={`w-1 rounded-full bg-[var(--ap-primary)] ${audioMode === 'playing' ? 'ap-eq-bar-4 h-5' : 'h-4 opacity-60'}`} />
                </span>
                <div className="min-w-0 space-y-0.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--ap-primary)]">
                    {audioMode === 'loading'
                      ? copy.audioStatusLoading
                      : audioMode === 'error'
                        ? copy.audioStatusError
                        : copy.audioStatusPlaying}
                  </p>
                  {caption && (
                    <p className="text-xs leading-relaxed text-[var(--ap-text)] sm:text-sm">
                      {caption}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer step navigation */}
        <div className="flex items-center justify-between gap-3 border-t border-[var(--ap-border)] bg-[var(--ap-surface)] px-4 py-3 sm:px-6">
          <button
            type="button"
            data-testid="tutorial-prev-btn"
            onClick={() => handleGoStep(stepIndex - 1)}
            disabled={stepIndex === 0}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-sm font-bold text-[var(--ap-text)] transition-colors hover:border-[var(--ap-primary)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{copy.prevLabel}</span>
          </button>

          {stepIndex < totalSteps - 1 ? (
            <button
              type="button"
              data-testid="tutorial-next-btn"
              onClick={() => handleGoStep(stepIndex + 1)}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[var(--ap-primary)] px-6 text-sm font-bold text-[var(--ap-primary-fg)] shadow-sm transition-colors hover:bg-[var(--ap-primary-hover)]"
            >
              <span>{copy.nextLabel}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              data-testid="tutorial-done-btn"
              onClick={handleClose}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[var(--ap-primary)] px-6 text-sm font-bold text-[var(--ap-primary-fg)] shadow-sm transition-colors hover:bg-[var(--ap-primary-hover)]"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>{copy.doneLabel}</span>
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
