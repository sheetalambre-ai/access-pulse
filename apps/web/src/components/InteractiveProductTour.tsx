import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, CheckCircle2, Compass, Square, Volume2, X } from 'lucide-react';
import type { LanguageCode } from '@accesspulse/shared';
import { useI18n } from '../lib/i18n';
import { useAccessibility } from '../lib/accessibility-context';
import { useAnnouncer } from '../lib/live-region';
import { speakWithFallback, stopSpeaking } from '../live';

export interface InteractiveProductTourProps {
  open: boolean;
  onClose: () => void;
  mode?: 'auto' | 'modal';
}

interface TourStepDef {
  id: string;
  selectors: string[];
  shape?: 'circle' | 'rounded';
  copy: Record<LanguageCode, { title: string; body: string; spoken: string }>;
}

const TOUR_STEPS: TourStepDef[] = [
  {
    id: 'voice-orb',
    selectors: ['[data-testid="tour-voice-orb"] button', '[data-testid="tour-voice-orb"]'],
    shape: 'circle',
    copy: {
      en: {
        title: 'Voice Companion Orb',
        body: 'Tap here to speak naturally in English, Hindi, or Marathi. Say "stop" to pause or "repeat" to hear the last answer again.',
        spoken:
          'This is the voice companion orb. Tap here to ask about any gate or entrance in English, Hindi, or Marathi.',
      },
      hi: {
        title: 'वॉइस सहायक बटन',
        body: 'हिन्दी, मराठी या अंग्रेज़ी में बोलकर पूछने के लिए इसे दबाएं। रोकने के लिए "रुको" और दोहराने के लिए "दोहराओ" कहें।',
        spoken:
          'यह वॉइस सहायक बटन है। किसी भी गेट या रास्ते के बारे में हिन्दी, मराठी या अंग्रेज़ी में बोलकर पूछने के लिए इसे दबाएं।',
      },
      mr: {
        title: 'व्हॉईस सहाय्यक बटण',
        body: 'मराठी, हिन्दी किंवा इंग्रजीत बोलून विचारण्यासाठी येथे दाबा. थांबण्यासाठी "थांबा" आणि पुन्हा ऐकण्यासाठी "पुन्हा सांगा" म्हणा.',
        spoken:
          'हे व्हॉईस सहाय्यक बटण आहे. कोणत्याही गेट किंवा प्रवेशद्वाराबद्दल मराठी, हिन्दी किंवा इंग्रजीत बोलून विचारण्यासाठी येथे दाबा.',
      },
    },
  },
  {
    id: 'omnibar',
    selectors: ['[data-testid="tour-ask-omnibar"]'],
    copy: {
      en: {
        title: 'Type a Question & Instant Answers',
        body: 'Prefer typing? Ask about steps, ramps, lifts, or blocked gates here. Replies appear immediately while audio plays cleanly alongside.',
        spoken:
          'You can also type any question here. Answers appear instantly on screen while audio plays alongside.',
      },
      hi: {
        title: 'लिखकर तुरंत सवाल पूछें',
        body: 'टाइप करना चाहते हैं? सीढ़ियाँ, रैंप, लिफ़्ट या बंद गेट के बारे में यहाँ पूछें। जवाब तुरंत दिखता है और आवाज़ साथ में चलती है।',
        spoken:
          'आप यहाँ लिखकर भी सवाल पूछ सकते हैं। जवाब तुरंत स्क्रीन पर दिखता है और आवाज़ साथ में चलती है।',
      },
      mr: {
        title: 'टाईप करून त्वरित प्रश्न विचारा',
        body: 'टाईप करायचे आहे का? पायऱ्या, रॅम्प, लिफ्ट किंवा अडवलेल्या गेटबद्दल येथे विचारा. उत्तर लगेच दिसते आणि आवाज सोबत सुरू होतो.',
        spoken:
          'तुम्ही येथे टाईप करूनही प्रश्न विचारू शकता. उत्तर लगेच स्क्रीनवर दिसते आणि आवाज सोबत ऐकू येतो.',
      },
    },
  },
  {
    id: 'display-prefs',
    selectors: ['[data-testid="open-a11y-prefs-btn"]'],
    copy: {
      en: {
        title: 'Accessibility & Display Preferences',
        body: 'Open Display anytime to combine Low Vision Mode, text scaling (up to 138%), high contrast, Voice-First controls, reduced motion, simplified layout, and visual alerts.',
        spoken:
          'Open the Display button anytime to turn on Low Vision Mode, larger text, high contrast, voice controls, reduced motion, and visual alerts.',
      },
      hi: {
        title: 'सुगम्यता और डिस्प्ले सेटिंग्स',
        body: 'यहाँ से लो विज़न मोड, बड़ा टेक्स्ट, हाई कॉन्ट्रास्ट, वॉइस-फर्स्ट कंट्रोल, कम एनिमेशन, सरल लेआउट और विज़ुअल अलर्ट अपनी पसंद से मिलाएं।',
        spoken:
          'डिस्प्ले बटन से आप लो विज़न मोड, बड़ा टेक्स्ट, हाई कॉन्ट्रास्ट, वॉइस कंट्रोल और विज़ुअल अलर्ट चालू कर सकते हैं।',
      },
      mr: {
        title: 'सुलभता आणि डिस्प्ले सेटिंग्ज',
        body: 'येथून लो व्हिजन मोड, मोठा मजकूर, हाय कॉन्ट्रास्ट, व्हॉईस-फर्स्ट कंट्रोल, कमी अ‍ॅनिमेशन, सोपा लेआउट आणि व्हिज्युअल अलर्ट एकत्र वापरा.',
        spoken:
          'डिस्प्ले बटणावरून तुम्ही लो व्हिजन मोड, मोठा मजकूर, हाय कॉन्ट्रास्ट, व्हॉईस कंट्रोल आणि व्हिज्युअल अलर्ट सुरू करू शकता.',
      },
    },
  },
  {
    id: 'explainer',
    selectors: ['[data-testid="access-pulse-explainer"]'],
    copy: {
      en: {
        title: 'Access + Pulse Explained',
        body: 'Access is permanent video-verified proof of the last 100 metres. Pulse is the live 6-hour status telling you if a gate is clear or temporarily blocked right now.',
        spoken:
          'Access gives you permanent video proof of the last one hundred metres. Pulse gives you live six hour status updates from visitors.',
      },
      hi: {
        title: 'Access और Pulse का मतलब',
        body: 'Access यानी आखिरी 100 मीटर का वीडियो-प्रमाणित सबूत। Pulse यानी 6-घंटे की लाइव स्थिति जो बताती है कि गेट अभी खुला है या बंद।',
        spoken:
          'एक्सेस का मतलब है आखिरी सौ मीटर का वीडियो सबूत। पल्स का मतलब है छह घंटे की लाइव स्थिति।',
      },
      mr: {
        title: 'Access आणि Pulse चा अर्थ',
        body: 'Access म्हणजे शेवटच्या 100 मीटरचा व्हिडिओ पुरावा. Pulse म्हणजे गेट आत्ता मोकळा आहे की बंद, याची 6-तासांची थेट स्थिती.',
        spoken:
          'अ‍ॅक्सेस म्हणजे शेवटच्या शंभर मीटरचा व्हिडिओ पुरावा. पल्स म्हणजे सहा तासांची थेट स्थिती.',
      },
    },
  },
  {
    id: 'places-grid',
    selectors: ['[data-testid="tour-places-grid"]'],
    copy: {
      en: {
        title: 'Verified Places & Google Maps Baselines',
        body: 'Filter by "Video verified" to see filmed entrances with proof. Unfilmed places honestly show Google Maps baselines — never guesses.',
        spoken:
          'Use the Video verified filter to jump straight to filmed entrances. Unfilmed places honestly show only Google Maps baseline flags.',
      },
      hi: {
        title: 'प्रमाणित स्थान और मैप आधार जानकारी',
        body: 'फ़िल्माए गए गेट देखने के लिए "Video verified" चुनें। बिना वीडियो वाले स्थान ईमानदारी से केवल Google Maps जानकारी दिखाते हैं।',
        spoken:
          'वीडियो प्रमाणित जगहें देखने के लिए फ़िल्टर का उपयोग करें। बिना वीडियो वाली जगहें केवल Google Maps की जानकारी दिखाती हैं।',
      },
      mr: {
        title: 'पडताळलेली ठिकाणे आणि Google Maps माहिती',
        body: 'व्हिडिओ असलेले गेट पाहण्यासाठी "Video verified" निवडा. व्हिडिओ नसलेली ठिकाणे प्रामाणिकपणे फक्त Google Maps माहिती दाखवतात.',
        spoken:
          'व्हिडिओ असलेली ठिकाणे पाहण्यासाठी फिल्टर वापरा. व्हिडिओ नसलेली ठिकाणे फक्त Google Maps ची माहिती दाखवतात.',
      },
    },
  },
  {
    id: 'primary-nav',
    selectors: ['[data-testid="tour-primary-nav"]', 'nav[aria-label="Primary navigation"]'],
    copy: {
      en: {
        title: 'Ask, Capture & Profile Navigation',
        body: 'Switch between Ask (find gates), Capture (film a 60–90s route video to help others), and Profile (change your mobility needs or language anytime).',
        spoken:
          'Use this navigation bar to switch between Ask, Capture a new route video, and your Mobility Profile.',
      },
      hi: {
        title: 'पूछें, रिकॉर्ड करें और प्रोफ़ाइल',
        body: 'पूछें (गेट खोजें), रिकॉर्ड करें (नया रूट वीडियो बनाएं), और प्रोफ़ाइल (भाषा या मोबिलिटी सेटिंग बदलें) के बीच आसानी से जाएं।',
        spoken:
          'इस नेविगेशन बार से आप पूछें, नया वीडियो रिकॉर्ड करें और अपनी प्रोफ़ाइल के बीच बदल सकते हैं।',
      },
      mr: {
        title: 'विचारा, रेकॉर्ड करा आणि प्रोफाइल',
        body: 'विचारा (गेट शोधा), रेकॉर्ड करा (नवीन व्हिडिओ बनवा), आणि प्रोफाइल (भाषा किंवा गरज बदला) मध्ये सहज जा.',
        spoken:
          'या नेव्हिगेशन बारने तुम्ही विचारा, नवीन मार्ग रेकॉर्ड करा आणि प्रोफाइलमध्ये जाऊ शकता.',
      },
    },
  },
];

const UI_LABELS: Record<
  LanguageCode,
  {
    skip: string;
    back: string;
    next: string;
    finish: string;
    listen: string;
    stop: string;
    stepOf: (cur: number, total: number) => string;
  }
> = {
  en: {
    skip: 'Skip tour',
    back: 'Back',
    next: 'Next',
    finish: 'Finish',
    listen: 'Listen',
    stop: 'Stop',
    stepOf: (cur, total) => `Tour step ${cur} of ${total}`,
  },
  hi: {
    skip: 'टूर छोड़ें',
    back: 'पीछे',
    next: 'आगे',
    finish: 'पूर्ण',
    listen: 'सुनें',
    stop: 'रोकें',
    stepOf: (cur, total) => `टूर चरण ${cur} / ${total}`,
  },
  mr: {
    skip: 'टूर वगळा',
    back: 'मागे',
    next: 'पुढे',
    finish: 'पूर्ण',
    listen: 'ऐका',
    stop: 'थांबवा',
    stepOf: (cur, total) => `टूर टप्पा ${cur} / ${total}`,
  },
};

function findVisibleTarget(selectors: string[]): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  for (const sel of selectors) {
    const el = document.querySelector<HTMLElement>(sel);
    if (!el) continue;
    const style = window.getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    if (
      style.display !== 'none' &&
      style.visibility !== 'hidden' &&
      rect.width > 0 &&
      rect.height > 0
    ) {
      return el;
    }
  }
  return null;
}

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function InteractiveProductTour({
  open,
  onClose,
  mode = 'modal',
}: InteractiveProductTourProps) {
  const { language } = useI18n();
  const { speechRate, effectiveReducedMotion } = useAccessibility();
  const { announce } = useAnnouncer();
  const isAuto = mode === 'auto';

  const titleId = useId();
  const descId = useId();
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [activeSteps, setActiveSteps] = useState<TourStepDef[]>(TOUR_STEPS);
  const [stepIndex, setStepIndex] = useState(0);
  const [rect, setRect] = useState<SpotlightRect | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [autoSlot, setAutoSlot] = useState<HTMLElement | null>(null);

  const ui = UI_LABELS[language];

  const currentStep = activeSteps[stepIndex] ?? activeSteps[0];
  const isCircle = currentStep?.shape === 'circle';
  const stepCopy = useMemo(() => currentStep?.copy[language], [currentStep, language]);

  // Resolve inline zero-overlap portal slot on all breakpoints
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const syncSlot = () => {
      setAutoSlot(document.getElementById('ap-auto-tour-slot'));
    };
    syncSlot();
    const retryTimer = window.setTimeout(syncSlot, 180);
    const retryTimer2 = window.setTimeout(syncSlot, 450);
    return () => {
      window.clearTimeout(retryTimer);
      window.clearTimeout(retryTimer2);
    };
  }, [open, mode]);

  const measureTarget = useCallback(() => {
    if (!open || !currentStep) {
      setRect(null);
      return;
    }
    const el = findVisibleTarget(currentStep.selectors);
    if (!el) {
      setRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    // In non-blocking auto mode, only show spotlight ring when target is cleanly inside the viewport below the header
    if (isAuto && (r.top < 68 || r.bottom > window.innerHeight - 16)) {
      setRect(null);
      return;
    }
    const pad = currentStep.shape === 'circle' ? 5 : 6;
    setRect({
      top: Math.max(4, r.top - pad),
      left: Math.max(4, r.left - pad),
      width: Math.min(window.innerWidth - 8, r.width + pad * 2),
      height: Math.min(window.innerHeight - 8, r.height + pad * 2),
    });
  }, [currentStep, isAuto, open]);

  // Capture visible steps (and focus only in explicit modal mode)
  useEffect(() => {
    if (!open) return;
    const available = TOUR_STEPS.filter((s) => findVisibleTarget(s.selectors) !== null);
    setActiveSteps(available.length > 0 ? available : TOUR_STEPS);
    setStepIndex(0);
    setIsSpeaking(false);

    if (isAuto) {
      return () => {
        stopSpeaking();
      };
    }

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const t = window.setTimeout(() => closeBtnRef.current?.focus(), 0);
    return () => {
      window.clearTimeout(t);
      stopSpeaking();
      previousFocusRef.current?.focus();
    };
  }, [isAuto, open]);

  // Scroll target into view (skip step 0 scroll in auto mode to avoid layout jump on arrival)
  // Attach CSS highlight directly to target in auto mode so it never drifts during resize/scroll
  useLayoutEffect(() => {
    if (!open || !currentStep) return;
    const shouldScroll = !isAuto || stepIndex > 0;
    const el = findVisibleTarget(currentStep.selectors);

    if (isAuto) {
      if (el) {
        el.setAttribute('data-ap-tour-highlight', 'true');
        if (shouldScroll) {
          el.scrollIntoView({
            behavior: effectiveReducedMotion ? 'auto' : 'smooth',
            block: 'center',
          });
        }
      }
      setRect(null);
      return () => {
        el?.removeAttribute('data-ap-tour-highlight');
      };
    }

    if (stepIndex === 0) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    } else if (el && shouldScroll) {
      el.scrollIntoView({
        behavior: effectiveReducedMotion ? 'auto' : 'smooth',
        block: 'center',
      });
    }
    const measureTimer = window.setTimeout(measureTarget, effectiveReducedMotion ? 20 : 280);
    measureTarget();

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => measureTarget());
      if (el) resizeObserver.observe(el);
      resizeObserver.observe(document.body);
    }

    window.addEventListener('resize', measureTarget);
    window.addEventListener('scroll', measureTarget, true);
    return () => {
      window.clearTimeout(measureTimer);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', measureTarget);
      window.removeEventListener('scroll', measureTarget, true);
    };
  }, [currentStep, effectiveReducedMotion, isAuto, measureTarget, open, stepIndex]);

  const handleClose = useCallback(() => {
    stopSpeaking();
    setIsSpeaking(false);
    onClose();
  }, [onClose]);

  const handleGo = useCallback(
    (nextIdx: number) => {
      stopSpeaking();
      setIsSpeaking(false);
      const clamped = Math.max(0, Math.min(activeSteps.length - 1, nextIdx));
      setStepIndex(clamped);
      const nextStep = activeSteps[clamped];
      if (nextStep) {
        announce(`${ui.stepOf(clamped + 1, activeSteps.length)}: ${nextStep.copy[language].title}`);
      }
    },
    [activeSteps, announce, language, ui],
  );

  const handleListen = useCallback(() => {
    if (!stepCopy) return;
    if (isSpeaking) {
      stopSpeaking();
      setIsSpeaking(false);
      return;
    }
    setIsSpeaking(true);
    void speakWithFallback({
      text: stepCopy.spoken,
      language,
      speechRate,
      onStateChange: (s) => {
        setIsSpeaking(s === 'speaking');
      },
    }).finally(() => {
      setIsSpeaking(false);
    });
  }, [isSpeaking, language, speechRate, stepCopy]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      } else if (e.key === 'ArrowRight' && stepIndex < activeSteps.length - 1) {
        e.preventDefault();
        handleGo(stepIndex + 1);
      } else if (e.key === 'ArrowLeft' && stepIndex > 0) {
        e.preventDefault();
        handleGo(stepIndex - 1);
      }
    },
    [activeSteps.length, handleClose, handleGo, stepIndex],
  );

  if (!open || !currentStep || !stepCopy || typeof document === 'undefined') return null;

  const cardContent = (
    <>
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-1">
          <p
            data-testid="tour-step-counter"
            className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[var(--ap-primary)]"
          >
            <Compass className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{ui.stepOf(stepIndex + 1, activeSteps.length)}</span>
          </p>
          <h2 id={titleId} className="text-lg font-extrabold leading-snug text-[var(--ap-text)]">
            {stepCopy.title}
          </h2>
        </div>

        <button
          ref={closeBtnRef}
          type="button"
          onClick={handleClose}
          aria-label={ui.skip}
          data-testid="tour-close-btn"
          className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)]"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <p id={descId} className="mt-2 text-sm leading-relaxed text-[var(--ap-text-muted)]">
        {stepCopy.body}
      </p>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          data-testid="tour-listen-btn"
          onClick={handleListen}
          aria-pressed={isSpeaking}
          className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-primary-border)] bg-[var(--ap-primary-soft)] px-4 text-sm font-bold text-[var(--ap-primary)] hover:bg-[var(--ap-primary)] hover:text-[var(--ap-primary-fg)]"
        >
          {isSpeaking ? (
            <>
              <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              <span>{ui.stop}</span>
            </>
          ) : (
            <>
              <Volume2 className="h-4 w-4" aria-hidden="true" />
              <span>{ui.listen}</span>
            </>
          )}
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="tour-prev-btn"
            onClick={() => handleGo(stepIndex - 1)}
            disabled={stepIndex === 0}
            className="inline-flex min-h-[48px] min-w-[48px] items-center justify-center gap-1 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-3.5 text-sm font-bold text-[var(--ap-text)] disabled:opacity-40"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{ui.back}</span>
          </button>

          {stepIndex < activeSteps.length - 1 ? (
            <button
              type="button"
              data-testid="tour-next-btn"
              onClick={() => handleGo(stepIndex + 1)}
              className="inline-flex min-h-[48px] min-w-[48px] items-center justify-center gap-1 rounded-full bg-[var(--ap-primary)] px-4 text-sm font-bold text-[var(--ap-primary-fg)] hover:bg-[var(--ap-primary-hover)]"
            >
              <span>{ui.next}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              data-testid="tour-finish-btn"
              onClick={handleClose}
              className="inline-flex min-h-[48px] min-w-[48px] items-center justify-center gap-1 rounded-full bg-[var(--ap-primary)] px-4 text-sm font-bold text-[var(--ap-primary-fg)] hover:bg-[var(--ap-primary-hover)]"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>{ui.finish}</span>
            </button>
          )}
        </div>
      </div>
    </>
  );

  // Non-blocking first-visit mode: sleek inline horizontal dock on all viewports (zero overlap)
  // The highlight ring is locked directly to the target element via [data-ap-tour-highlight="true"].
  if (isAuto) {
    // Wait for the inline Ask slot to mount rather than flashing a floating overlay over controls
    if (!autoSlot) return null;

    const autoCard = (
      <aside
        role="region"
        aria-labelledby={titleId}
        aria-describedby={descId}
        data-testid="interactive-tour-auto-card"
        onKeyDown={handleKeyDown}
        className="ap-glass ap-animate-fade-up relative mx-auto flex w-full flex-col gap-3 rounded-[var(--ap-radius)] border-2 border-[var(--ap-primary)]/80 px-4 py-3.5 pr-16 text-left text-[var(--ap-text)] shadow-[var(--ap-shadow-md)] sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5 sm:pr-5"
      >
        <div className="min-w-0 flex-1 space-y-0.5">
          <p
            data-testid="tour-step-counter"
            className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[var(--ap-primary)]"
          >
            <Compass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{ui.stepOf(stepIndex + 1, activeSteps.length)}</span>
          </p>
          <h2 id={titleId} className="text-base font-extrabold leading-snug text-[var(--ap-text)]">
            {stepCopy.title}
          </h2>
          <p id={descId} className="text-xs leading-relaxed text-[var(--ap-text-muted)] sm:text-sm">
            {stepCopy.body}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-nowrap">
          <button
            type="button"
            data-testid="tour-listen-btn"
            onClick={handleListen}
            aria-pressed={isSpeaking}
            className="inline-flex min-h-[48px] min-w-[48px] items-center justify-center gap-1.5 rounded-full border border-[var(--ap-primary-border)] bg-[var(--ap-primary-soft)] px-3.5 text-sm font-bold text-[var(--ap-primary)] hover:bg-[var(--ap-primary)] hover:text-[var(--ap-primary-fg)]"
          >
            {isSpeaking ? (
              <>
                <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span>{ui.stop}</span>
              </>
            ) : (
              <>
                <Volume2 className="h-4 w-4" aria-hidden="true" />
                <span>{ui.listen}</span>
              </>
            )}
          </button>

          <button
            type="button"
            data-testid="tour-prev-btn"
            onClick={() => handleGo(stepIndex - 1)}
            disabled={stepIndex === 0}
            aria-label={ui.back}
            className="inline-flex min-h-[48px] min-w-[48px] items-center justify-center gap-1 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-3 text-sm font-bold text-[var(--ap-text)] disabled:opacity-40"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span className="sm:sr-only">{ui.back}</span>
          </button>

          {stepIndex < activeSteps.length - 1 ? (
            <button
              type="button"
              data-testid="tour-next-btn"
              onClick={() => handleGo(stepIndex + 1)}
              className="inline-flex min-h-[48px] min-w-[48px] items-center justify-center gap-1 rounded-full bg-[var(--ap-primary)] px-4 text-sm font-bold text-[var(--ap-primary-fg)] hover:bg-[var(--ap-primary-hover)]"
            >
              <span>{ui.next}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              data-testid="tour-finish-btn"
              onClick={handleClose}
              className="inline-flex min-h-[48px] min-w-[48px] items-center justify-center gap-1 rounded-full bg-[var(--ap-primary)] px-4 text-sm font-bold text-[var(--ap-primary-fg)] hover:bg-[var(--ap-primary-hover)]"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>{ui.finish}</span>
            </button>
          )}

          <button
            ref={closeBtnRef}
            type="button"
            onClick={handleClose}
            aria-label={ui.skip}
            data-testid="tour-close-btn"
            className={
              autoSlot
                ? 'absolute right-3 top-3 inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)] sm:static'
                : 'absolute right-3 top-3 inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)]'
            }
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </aside>
    );

    return createPortal(autoCard, autoSlot);
  }

  // Explicit modal tour mode: dimmed spotlight backdrop + focus capture/restore
  const viewportH = window.innerHeight;
  const placeAtBottom = rect ? rect.top + rect.height / 2 < viewportH / 2 : true;

  return createPortal(
    <div
      className="fixed inset-0 z-50"
      aria-hidden={false}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      {/* Dimmed backdrop when no spotlight rect exists */}
      {!rect && <div className="pointer-events-none fixed inset-0 bg-slate-950/60" aria-hidden="true" />}

      {/* Spotlight ring around target element */}
      {rect && (
        <div
          aria-hidden="true"
          data-testid="tour-spotlight"
          style={{
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
            boxShadow: '0 0 0 9999px rgba(9, 14, 19, 0.62)',
          }}
          className={`pointer-events-none fixed border-[3px] border-[var(--ap-primary)] ring-4 ring-white/80 ${
            isCircle ? 'rounded-full' : 'rounded-2xl'
          }`}
        />
      )}

      {/* Viewport-clamped accessible tour popover */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        data-testid="interactive-tour-dialog"
        onKeyDown={handleKeyDown}
        className={`ap-animate-scale-in fixed left-1/2 z-[55] w-[min(94vw,26rem)] -translate-x-1/2 rounded-[var(--ap-radius)] border-2 border-[var(--ap-primary)] bg-[var(--ap-surface)] p-4 text-[var(--ap-text)] shadow-2xl sm:p-5 ${
          placeAtBottom ? 'bottom-4 sm:bottom-6' : 'top-4 sm:top-6'
        }`}
      >
        {cardContent}
      </div>
    </div>,
    document.body,
  );
}
