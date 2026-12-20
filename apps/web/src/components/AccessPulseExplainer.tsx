import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Compass,
  Headphones,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import type { LanguageCode } from '@accesspulse/shared';
import { useI18n } from '../lib/i18n';
import { useTutorial } from '../lib/tutorial-context';
import { SculptedMetricRing } from './PulseVisuals';

const COLLAPSE_STORAGE_KEY = 'accesspulse_explainer_collapsed';

interface ExplainerCopy {
  eyebrow: string;
  heading: string;
  subheading: string;
  hideLabel: string;
  showLabel: string;
  accessLabel: string;
  accessTitle: string;
  accessBody: string;
  accessChip: string;
  pulseLabel: string;
  pulseTitle: string;
  pulseBody: string;
  pulseChip: string;
  stepsHeading: string;
  quickSteps: [string, string, string];
  audioCta: string;
  profileCta: string;
}

const COPY: Record<LanguageCode, ExplainerCopy> = {
  en: {
    eyebrow: 'New here? Quick overview',
    heading: 'What is Access + Pulse?',
    subheading: 'Two simple signals that turn the last 100 metres into a confident arrival.',
    hideLabel: 'Hide guide',
    showLabel: 'What is Access + Pulse?',
    accessLabel: 'Access',
    accessTitle: 'Verified entrance proof',
    accessBody:
      'Permanent, video-verified details from drop-off to the actual door — steps, ramps, door widths, and kerbs matched to your mobility profile.',
    accessChip: 'Backed by timestamped video',
    pulseLabel: 'Pulse',
    pulseTitle: 'Live 6-hour heartbeat',
    pulseBody:
      'Real-time community check-ins telling you what is happening right now — clear ramp, parked scooter blocking entry, or lift out of order.',
    pulseChip: 'Live status from visitors',
    stepsHeading: 'How to use in 3 steps',
    quickSteps: [
      'Pick your mobility profile',
      'Ask by voice or tap a place',
      'Check video proof & driver card',
    ],
    audioCta: 'Listen to 1-min Audio Guide',
    profileCta: 'Set my profile',
  },
  hi: {
    eyebrow: 'पहली बार आए हैं? सरल परिचय',
    heading: 'Access और Pulse क्या हैं?',
    subheading: 'दो सरल संकेत जो आख़िरी 100 मीटर को आसान और सुरक्षित बनाते हैं।',
    hideLabel: 'परिचय छुपाएं',
    showLabel: 'Access और Pulse क्या हैं?',
    accessLabel: 'एक्सेस',
    accessTitle: 'वीडियो-प्रमाणित प्रवेश जानकारी',
    accessBody:
      'ड्रॉप-ऑफ़ से असली दरवाज़े तक पक्की जानकारी — सीढ़ियां, रैंप, दरवाज़े की चौड़ाई और कर्ब आपकी मोबिलिटी प्रोफ़ाइल के अनुसार।',
    accessChip: 'वीडियो सबूत के साथ',
    pulseLabel: 'पल्स',
    pulseTitle: 'लाइव 6-घंटे की स्थिति',
    pulseBody:
      'समुदाय के ताज़ा अपडेट जो बताते हैं कि अभी क्या स्थिति है — रैंप खुला है, स्कूटर ने रास्ता रोका है या लिफ्ट खराब है।',
    pulseChip: 'लोगों से ताज़ा स्थिति',
    stepsHeading: '3 आसान चरणों में उपयोग करें',
    quickSteps: [
      'अपनी मोबिलिटी प्रोफ़ाइल चुनें',
      'बोलकर पूछें या जगह चुनें',
      'वीडियो सबूत व ड्राइवर कार्ड देखें',
    ],
    audioCta: '1 मिनट का ऑडियो गाइड सुनें',
    profileCta: 'प्रोफ़ाइल सेट करें',
  },
  mr: {
    eyebrow: 'पहिल्यांदा आला आहात? सोपी माहिती',
    heading: 'Access आणि Pulse म्हणजे काय?',
    subheading: 'दोन सोपे संकेत जे शेवटचे 100 मीटर सुरक्षित आणि सोपे करतात.',
    hideLabel: 'माहिती लपवा',
    showLabel: 'Access आणि Pulse म्हणजे काय?',
    accessLabel: 'अ‍ॅक्सेस',
    accessTitle: 'व्हिडिओ-पडताळलेली प्रवेश माहिती',
    accessBody:
      'ड्रॉप-ऑफपासून मुख्य दारापर्यंत पक्की माहिती — पायऱ्या, रॅम्प, दाराची रुंदी आणि कर्ब तुमच्या मोबिलिटी प्रोफाइलनुसार.',
    accessChip: 'व्हिडिओ पुराव्यासह',
    pulseLabel: 'पल्स',
    pulseTitle: 'थेट 6-तासांची स्थिती',
    pulseBody:
      'लोकांकडून मिळणारे ताजे अपडेट्स — रॅम्प आत्ता मोकळा आहे का, गाड्यांनी अडवला आहे का किंवा लिफ्ट बंद आहे का ते लगेच कळते.',
    pulseChip: 'प्रवाशांचे थेट अपडेट्स',
    stepsHeading: '3 सोप्या टप्प्यांत वापरा',
    quickSteps: [
      'तुमची मोबिलिटी प्रोफाइल निवडा',
      'बोलून विचारा किंवा ठिकाण निवडा',
      'व्हिडिओ पुरावा व ड्रायव्हर कार्ड पहा',
    ],
    audioCta: '1 मिनिटाचा ऑडिओ मार्गदर्शक ऐका',
    profileCta: 'प्रोफाइल निवडा',
  },
};

function readInitialCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

/**
 * First-time friendly visual explainer showing what "Access" and "Pulse" mean
 * plus a 1-tap launch button for the multilingual 5-step Audio Tutorial Guide.
 * Collapsible and persisted in localStorage so returning users keep "/" compact.
 */
export function AccessPulseExplainer() {
  const { language } = useI18n();
  const { openGuide, startTour } = useTutorial();
  const copy = COPY[language];

  const [collapsed, setCollapsed] = useState<boolean>(readInitialCollapsed);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(COLLAPSE_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  if (collapsed) {
    return (
      <section
        aria-label={copy.heading}
        data-testid="access-pulse-explainer"
        className="ap-animate-fade-up mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 rounded-full border border-[var(--ap-primary-border)] bg-[var(--ap-primary-soft)]/70 px-4 py-2"
      >
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-expanded={false}
          data-testid="explainer-toggle-btn"
          className="inline-flex min-h-[48px] items-center gap-2 rounded-full px-2 text-sm font-bold text-[var(--ap-primary)] transition-opacity hover:opacity-85"
        >
          <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{copy.showLabel}</span>
          <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={startTour}
            data-testid="collapsed-interactive-tour-btn"
            className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[var(--ap-primary-border)] bg-[var(--ap-surface)] px-4 text-sm font-bold text-[var(--ap-primary)] transition-colors hover:border-[var(--ap-primary)] hover:bg-[var(--ap-primary-soft)]"
          >
            <Compass className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {language === 'hi'
                ? 'टूर'
                : language === 'mr'
                  ? 'टूर'
                  : 'Tour'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => openGuide(0)}
            data-testid="home-audio-guide-btn"
            className="inline-flex min-h-[48px] items-center gap-2 rounded-full bg-[var(--ap-primary)] px-4 text-sm font-bold text-[var(--ap-primary-fg)] shadow-xs transition-colors hover:bg-[var(--ap-primary-hover)]"
          >
            <Headphones className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{copy.audioCta}</span>
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-labelledby="access-pulse-explainer-heading"
      data-testid="access-pulse-explainer"
      className="ap-animate-fade-up ap-stagger-2 ap-card mx-auto max-w-5xl overflow-hidden border-[var(--ap-primary-border)]/80 p-5 sm:p-6"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <p className="ap-secondary-detail inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[var(--ap-primary)]">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{copy.eyebrow}</span>
          </p>
          <h2
            id="access-pulse-explainer-heading"
            className="text-xl font-extrabold tracking-tight text-[var(--ap-text)] sm:text-2xl"
          >
            {copy.heading}
          </h2>
          <p className="ap-secondary-detail text-sm text-[var(--ap-text-muted)] sm:text-base">
            {copy.subheading}
          </p>
        </div>

        <button
          type="button"
          onClick={toggleCollapsed}
          aria-expanded={true}
          data-testid="explainer-toggle-btn"
          className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-1.5 self-start rounded-full border border-[var(--ap-border-strong)]/60 bg-[var(--ap-surface)] px-4 text-xs font-bold text-[var(--ap-text)] transition-colors hover:border-[var(--ap-primary)]"
        >
          <span>{copy.hideLabel}</span>
          <ChevronUp className="h-4 w-4 shrink-0" aria-hidden="true" />
        </button>
      </div>

      {/* Two-column visual definition cards */}
      <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
        <article className="ap-animate-fade-up ap-stagger-2 flex flex-col gap-3 rounded-[var(--ap-radius)] border border-[var(--ap-primary-border)] bg-[var(--ap-primary-soft)]/70 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span
                className="ap-animate-float flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--ap-primary)] text-[var(--ap-primary-fg)] shadow-sm"
                aria-hidden="true"
              >
                <ShieldCheck className="h-6 w-6" />
              </span>
              <div>
                <p className="text-[11px] font-extrabold uppercase tracking-widest text-[var(--ap-primary)]">
                  {copy.accessLabel}
                </p>
                <h3 className="text-base font-extrabold text-[var(--ap-text)] sm:text-lg">
                  {copy.accessTitle}
                </h3>
              </div>
            </div>
            <SculptedMetricRing
              value={100}
              max={100}
              displayValue="100m"
              label="Range"
              tone="teal"
              size="sm"
              className="ap-secondary-detail shrink-0"
            />
          </div>
          <p className="text-sm leading-relaxed text-[var(--ap-text)]">
            {copy.accessBody}
          </p>
          <span className="mt-auto inline-flex w-fit items-center gap-1.5 rounded-full border border-[var(--ap-primary-border)] bg-[var(--ap-surface)] px-3 py-1 text-xs font-semibold text-[var(--ap-primary)]">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{copy.accessChip}</span>
          </span>
        </article>

        <article className="ap-animate-fade-up ap-stagger-3 flex flex-col gap-3 rounded-[var(--ap-radius)] border border-[var(--ap-usable-border)]/50 bg-[var(--ap-usable-bg)]/80 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span
                className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--ap-surface)] text-[var(--ap-usable-text)] shadow-sm"
                aria-hidden="true"
              >
                <span className="ap-pulse-halo absolute inset-0 rounded-2xl bg-[var(--ap-usable-border)]/45" />
                <Activity className="relative h-6 w-6" />
              </span>
              <div>
                <p className="text-[11px] font-extrabold uppercase tracking-widest text-[var(--ap-usable-text)]">
                  {copy.pulseLabel}
                </p>
                <h3 className="text-base font-extrabold text-[var(--ap-text)] sm:text-lg">
                  {copy.pulseTitle}
                </h3>
              </div>
            </div>
            <SculptedMetricRing
              value={6}
              max={6}
              displayValue="6h"
              label="Live TTL"
              tone="usable"
              size="sm"
              className="ap-secondary-detail shrink-0"
            />
          </div>
          <p className="text-sm leading-relaxed text-[var(--ap-text)]">
            {copy.pulseBody}
          </p>
          <span className="mt-auto inline-flex w-fit items-center gap-1.5 rounded-full border border-[var(--ap-usable-border)]/60 bg-[var(--ap-surface)] px-3 py-1 text-xs font-semibold text-[var(--ap-usable-text)]">
            <span className="relative flex h-2 w-2" aria-hidden="true">
              <span className="ap-pulse-halo absolute inline-flex h-full w-full rounded-full bg-[var(--ap-usable-border)]" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--ap-usable-border)]" />
            </span>
            <span>{copy.pulseChip}</span>
          </span>
        </article>
      </div>

      {/* Compact 3-step visual quick-start strip */}
      <div className="ap-secondary-detail mt-5 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/50 p-3.5 sm:p-4">
        <p className="mb-2.5 text-xs font-bold uppercase tracking-wider text-[var(--ap-text-muted)]">
          {copy.stepsHeading}
        </p>
        <ol className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {copy.quickSteps.map((stepText, idx) => (
            <li key={stepText} className="flex items-center gap-2.5 text-sm font-semibold text-[var(--ap-text)]">
              <span
                aria-hidden="true"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--ap-primary)] text-xs font-extrabold text-[var(--ap-primary-fg)]"
              >
                {idx + 1}
              </span>
              <span>{stepText}</span>
            </li>
          ))}
        </ol>
      </div>

      {/* Action Row */}
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => openGuide(0)}
          data-testid="home-audio-guide-btn"
          className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[var(--ap-primary)] px-5 text-sm font-bold text-[var(--ap-primary-fg)] shadow-sm transition-colors hover:bg-[var(--ap-primary-hover)]"
        >
          <Headphones className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{copy.audioCta}</span>
        </button>

        <button
          type="button"
          onClick={startTour}
          data-testid="start-interactive-tour-btn"
          className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full border border-[var(--ap-primary)] bg-[var(--ap-primary-soft)] px-5 text-sm font-bold text-[var(--ap-primary)] transition-colors hover:bg-[var(--ap-primary)] hover:text-[var(--ap-primary-fg)]"
        >
          <Compass className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {language === 'hi'
              ? 'इंटरैक्टिव टूर शुरू करें'
              : language === 'mr'
                ? 'इंटरअ‍ॅक्टिव्ह टूर सुरू करा'
                : 'Start Interactive Tour'}
          </span>
        </button>

        <Link
          to="/onboarding"
          className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-5 text-sm font-bold text-[var(--ap-text)] transition-colors hover:border-[var(--ap-primary)] hover:bg-[var(--ap-primary-soft)]"
        >
          <UserCheck className="h-4 w-4 shrink-0 text-[var(--ap-primary)]" aria-hidden="true" />
          <span>{copy.profileCta}</span>
          <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
