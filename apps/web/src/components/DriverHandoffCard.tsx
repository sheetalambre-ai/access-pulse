import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import {
  BadgeCheck,
  CarFront,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  MapPin,
  Maximize2,
  Navigation,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import type { Entrance, GeoPoint, InformationSourceType, LanguageCode, Place } from '@accesspulse/shared';
import { useAnnouncer } from '../lib/live-region';
import { useAccessibility } from '../lib/accessibility-context';
import { speakWithFallback, stopSpeaking } from '../live';

export interface DriverHandoffCardProps {
  place: Place;
  entrance: Entrance;
  language: LanguageCode;
  dropOffPointFallback?: GeoPoint;
  dropOffSourceType?: InformationSourceType;
  className?: string;
}

const DRIVER_LANG_OPTIONS: ReadonlyArray<{ code: LanguageCode; label: string; langAttr: string }> = [
  { code: 'en', label: 'English', langAttr: 'en' },
  { code: 'hi', label: 'हिन्दी', langAttr: 'hi' },
  { code: 'mr', label: 'मराठी', langAttr: 'mr' },
];

function buildFallbackDriverNote(
  place: Place,
  entrance: Entrance,
  lang: LanguageCode,
): string {
  const landmark = entrance.dropOffLandmark?.trim() || place.formattedAddress;
  switch (lang) {
    case 'hi':
      return `कृपया मुझे ${place.name}, ${entrance.label} पर छोड़ दें। पहचान: ${landmark}।`;
    case 'mr':
      return `कृपया मला ${place.name}, ${entrance.label} येथे सोडा. खूण: ${landmark}.`;
    case 'en':
    default:
      return `Please drop me at ${place.name}, ${entrance.label}. Landmark: ${landmark}.`;
  }
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through to textarea fallback
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function DriverHandoffCard({
  place,
  entrance,
  language,
  dropOffPointFallback,
  dropOffSourceType,
  className = '',
}: DriverHandoffCardProps): ReactElement {
  const { announce } = useAnnouncer();
  const { speechRate } = useAccessibility();
  const headingId = useId();
  const modalHeadingId = useId();

  const [driverLang, setDriverLang] = useState<LanguageCode>(language);
  const [audioState, setAudioState] = useState<'idle' | 'loading' | 'playing'>('idle');
  const [copied, setCopied] = useState(false);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);

  const openBtnRef = useRef<HTMLButtonElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  // Sync default language when user changes app language
  useEffect(() => {
    setDriverLang(language);
  }, [language]);

  // Stop audio and clear timers on unmount
  useEffect(() => {
    return () => {
      stopSpeaking();
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const landmarkText = useMemo(
    () => entrance.dropOffLandmark?.trim() || place.formattedAddress,
    [entrance.dropOffLandmark, place.formattedAddress],
  );

  const driverPhrase = useMemo(() => {
    const custom = entrance.driverNote?.[driverLang]?.trim();
    if (custom) return custom;
    return buildFallbackDriverNote(place, entrance, driverLang);
  }, [entrance, place, driverLang]);

  const directionsUrl = useMemo(() => {
    const target =
      entrance.dropOffPoint ?? entrance.location ?? dropOffPointFallback ?? place.location;
    return `https://www.google.com/maps/dir/?api=1&destination=${target.lat},${target.lng}`;
  }, [dropOffPointFallback, entrance.dropOffPoint, entrance.location, place.location]);

  const pinProvenanceLabel = entrance.dropOffPoint
    ? 'Verified drop-off'
    : dropOffSourceType === 'google_places' && dropOffPointFallback
      ? 'Google Places pin · Unverified'
      : 'Building pin · Unverified';

  const activeLangAttr = useMemo(
    () => DRIVER_LANG_OPTIONS.find((opt) => opt.code === driverLang)?.langAttr ?? 'en',
    [driverLang],
  );

  const handleLanguageChange = (nextLang: LanguageCode, label: string) => {
    if (audioState !== 'idle') {
      stopSpeaking();
      setAudioState('idle');
    }
    setDriverLang(nextLang);
    announce(`Driver language set to ${label}.`);
  };

  const handlePlayAudio = useCallback(async () => {
    if (audioState === 'playing' || audioState === 'loading') {
      stopSpeaking();
      setAudioState('idle');
      announce('Audio stopped.');
      return;
    }

    setAudioState('loading');
    announce('Playing driver drop-off instructions.');
    try {
      const result = await speakWithFallback({
        text: driverPhrase,
        language: driverLang,
        speechRate,
        onStateChange: (state) => {
          if (state === 'speaking') {
            setAudioState('playing');
          } else {
            setAudioState('idle');
          }
        },
      });
      if (result.source === 'caption-only') {
        announce('Audio playback is unavailable on this device. Text instructions are shown on screen.');
      }
      if (result.source !== 'cancelled') {
        setAudioState('idle');
      }
    } catch {
      setAudioState('idle');
    }
  }, [audioState, driverPhrase, driverLang, announce, speechRate]);

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(driverPhrase);
    if (ok) {
      setCopied(true);
      announce('Driver instruction copied to clipboard.');
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 2500);
    } else {
      announce('Could not copy automatically. Please select and copy the text.');
    }
  };

  const closeFullscreen = useCallback(() => {
    setFullscreenOpen(false);
    window.setTimeout(() => {
      openBtnRef.current?.focus();
    }, 0);
  }, []);

  // Manage focus, body scroll lock, Escape key, and focus trap inside full-screen dialog
  useEffect(() => {
    if (!fullscreenOpen) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.setTimeout(() => {
      closeBtnRef.current?.focus();
    }, 0);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeFullscreen();
        return;
      }

      if (event.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusable.length === 0) return;
        const first = focusable[0]!;
        const last = focusable[focusable.length - 1]!;
        const active = document.activeElement as HTMLElement | null;

        if (event.shiftKey) {
          if (active === first || !dialogRef.current.contains(active)) {
            event.preventDefault();
            last.focus();
          }
        } else if (active === last || !dialogRef.current.contains(active)) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [fullscreenOpen, closeFullscreen]);

  const audioButtonLabel =
    audioState === 'loading'
      ? 'Loading…'
      : audioState === 'playing'
        ? 'Stop Audio'
        : 'Play Audio';

  return (
    <>
      <section
        data-testid="driver-handoff-card"
        aria-labelledby={headingId}
        className={`ap-card overflow-hidden rounded-3xl ${className}`.trim()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--ap-border)] bg-[var(--ap-surface)] px-4 py-4 sm:px-5">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <span
              className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--ap-primary-soft)] text-[var(--ap-primary)]"
              aria-hidden="true"
            >
              <CarFront className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id={headingId}
                  className="text-base font-extrabold leading-tight tracking-tight text-[var(--ap-text)]"
                >
                  Driver Handoff
                </h2>
                {entrance.entranceVerified === true ? (
                  <span
                    data-testid="driver-pin-provenance"
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--ap-usable-border)]/50 bg-[var(--ap-usable-bg)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--ap-usable-text)]"
                  >
                    <BadgeCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Verified</span>
                  </span>
                ) : (
                  <span
                    data-testid="driver-pin-provenance"
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--ap-help-border)]/60 bg-[var(--ap-help-bg)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--ap-help-text)]"
                  >
                    <span>{pinProvenanceLabel}</span>
                  </span>
                )}
              </div>
              <p className="mt-1 break-words text-sm font-semibold text-[var(--ap-text)]">
                {entrance.label}
              </p>
              <p className="mt-0.5 flex items-start gap-1.5 break-words text-xs text-[var(--ap-text-muted)]">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ap-primary)]" aria-hidden="true" />
                <span>{landmarkText}</span>
              </p>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="space-y-4 bg-[var(--ap-surface)] px-4 py-4 sm:px-5">
          {/* Language switcher */}
          <div
            role="group"
            aria-label="Driver language"
            className="grid grid-cols-3 gap-2 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)] p-1.5"
          >
            {DRIVER_LANG_OPTIONS.map((option) => {
              const active = driverLang === option.code;
              return (
                <button
                  key={option.code}
                  type="button"
                  lang={option.langAttr}
                  aria-pressed={active}
                  onClick={() => handleLanguageChange(option.code, option.label)}
                  className={`flex min-h-[48px] items-center justify-center rounded-xl px-2 text-sm font-bold transition-all ${
                    active
                      ? 'bg-[var(--ap-primary)] text-[var(--ap-primary-fg)] shadow-[var(--ap-shadow-xs)]'
                      : 'text-[var(--ap-text)] hover:bg-[var(--ap-surface)]'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          {/* Large outdoor-readable instruction */}
          <div className="rounded-2xl border-2 border-[var(--ap-border-strong)] bg-[var(--ap-bg-subtle)] p-4 sm:p-5">
            <p
              lang={activeLangAttr}
              className="break-words text-lg font-extrabold leading-relaxed text-[var(--ap-text)] sm:text-xl"
            >
              {driverPhrase}
            </p>
          </div>

          {/* Actions grid (2x2 on narrow mobile, responsive wrap on larger) */}
          <div className="grid grid-cols-2 gap-2.5 sm:flex sm:flex-wrap">
            <button
              type="button"
              data-testid="driver-play-audio"
              aria-busy={audioState === 'loading'}
              onClick={() => void handlePlayAudio()}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full bg-[var(--ap-primary)] px-4 text-sm font-bold text-[var(--ap-primary-fg)] transition-colors hover:bg-[var(--ap-primary-hover)]"
            >
              {audioState === 'loading' ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
              ) : audioState === 'playing' ? (
                <Square className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span className="whitespace-nowrap">{audioButtonLabel}</span>
            </button>

            <button
              type="button"
              data-testid="driver-copy-note"
              onClick={() => void handleCopy()}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-sm font-bold text-[var(--ap-text)] transition-colors hover:border-[var(--ap-primary)] hover:text-[var(--ap-primary)]"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4 shrink-0 text-[var(--ap-primary)]" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Copy</span>
                </>
              )}
            </button>

            <a
              data-testid="driver-maps-link"
              href={directionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-sm font-bold text-[var(--ap-text)] transition-colors hover:border-[var(--ap-primary)] hover:text-[var(--ap-primary)]"
            >
              <Navigation className="h-4 w-4 shrink-0 text-[var(--ap-primary)]" aria-hidden="true" />
              <span>Directions</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
            </a>

            <button
              ref={openBtnRef}
              type="button"
              data-testid="driver-fullscreen-open"
              onClick={() => {
                setFullscreenOpen(true);
                announce('Opened high-contrast full-screen view for driver.');
              }}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full border-2 border-[var(--ap-text)] bg-[var(--ap-surface)] px-4 text-sm font-bold text-[var(--ap-text)] transition-colors hover:bg-[var(--ap-surface-muted)]"
            >
              <Maximize2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="whitespace-nowrap">Show to Driver</span>
            </button>
          </div>
        </div>
      </section>

      {/* Ultra-High-Contrast Full-Screen Outdoor Modal */}
      {fullscreenOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={modalHeadingId}
            data-testid="driver-fullscreen-dialog"
            className="fixed inset-0 z-[100] flex flex-col justify-between overflow-y-auto bg-white p-5 text-black sm:p-8"
          >
            {/* Top Bar */}
            <div className="flex items-start justify-between gap-4 border-b-4 border-black pb-4">
              <div className="min-w-0 flex-1">
                <h2
                  id={modalHeadingId}
                  className="text-base font-extrabold uppercase tracking-wider text-black sm:text-lg"
                >
                  Driver Handoff · {entrance.label}
                </h2>
                <p className="mt-1 break-words text-sm font-bold text-neutral-800 sm:text-base">
                  {place.name}
                </p>
              </div>
              <button
                ref={closeBtnRef}
                type="button"
                data-testid="driver-fullscreen-close"
                aria-label="Close driver full-screen card"
                onClick={closeFullscreen}
                className="inline-flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center gap-1.5 rounded-full border-2 border-black bg-white px-4 text-sm font-extrabold text-black hover:bg-neutral-100 focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-[#0284c7]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
                <span>Close</span>
              </button>
            </div>

            {/* Center Giant Phrase & Landmark */}
            <div className="my-auto flex flex-col gap-6 py-8">
              <p
                lang={activeLangAttr}
                className="break-words text-3xl font-extrabold leading-snug tracking-tight text-black sm:text-4xl lg:text-5xl"
              >
                {driverPhrase}
              </p>

              <div className="rounded-2xl border-4 border-black bg-neutral-100 p-4 sm:p-5">
                <p className="text-xs font-extrabold uppercase tracking-widest text-neutral-800">
                  Drop-off Landmark
                </p>
                <p className="mt-1.5 break-words text-xl font-extrabold text-black sm:text-2xl">
                  {landmarkText}
                </p>
              </div>
            </div>

            {/* Bottom Controls */}
            <div className="flex flex-col gap-3 border-t-4 border-black pt-4 sm:flex-row sm:items-center sm:justify-between">
              <div
                role="group"
                aria-label="Driver language"
                className="grid grid-cols-3 gap-2 sm:w-auto"
              >
                {DRIVER_LANG_OPTIONS.map((option) => {
                  const active = driverLang === option.code;
                  return (
                    <button
                      key={option.code}
                      type="button"
                      lang={option.langAttr}
                      aria-pressed={active}
                      onClick={() => handleLanguageChange(option.code, option.label)}
                      className={`inline-flex min-h-[48px] items-center justify-center rounded-xl border-2 border-black px-4 text-sm font-extrabold transition-colors focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-[#0284c7] ${
                        active ? 'bg-black text-white' : 'bg-white text-black hover:bg-neutral-100'
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                aria-busy={audioState === 'loading'}
                onClick={() => void handlePlayAudio()}
                className="inline-flex min-h-[56px] items-center justify-center gap-2.5 rounded-full border-2 border-black bg-black px-8 text-lg font-extrabold text-white hover:bg-neutral-800 focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-[#0284c7]"
              >
                {audioState === 'loading' ? (
                  <Loader2 className="h-5 w-5 shrink-0 animate-spin" aria-hidden="true" />
                ) : audioState === 'playing' ? (
                  <Square className="h-5 w-5 shrink-0" aria-hidden="true" />
                ) : (
                  <Volume2 className="h-5 w-5 shrink-0" aria-hidden="true" />
                )}
                <span>{audioButtonLabel}</span>
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
