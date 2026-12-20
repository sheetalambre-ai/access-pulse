import { useCallback, useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Accessibility,
  Bell,
  Captions,
  Ear,
  Eye,
  Focus,
  LayoutGrid,
  Maximize2,
  Mic,
  RotateCcw,
  Sparkles,
  Sun,
  Moon,
  Volume2,
  X,
  ZapOff,
} from 'lucide-react';
import type { LanguageCode, ReducedMotionPref, TextScaleLevel } from '@accesspulse/shared';
import { useAccessibility } from '../lib/accessibility-context';
import { useTheme } from '../lib/theme-context';
import { useI18n } from '../lib/i18n';
import { useAnnouncer } from '../lib/live-region';

const TEXT_SCALE_OPTIONS: ReadonlyArray<{
  value: TextScaleLevel;
  label: string;
  previewClass: string;
}> = [
  { value: 'default', label: '100%', previewClass: 'text-sm' },
  { value: 'large', label: '112%', previewClass: 'text-base' },
  { value: 'xlarge', label: '125%', previewClass: 'text-lg' },
  { value: 'xxlarge', label: '138%', previewClass: 'text-xl' },
];

const SPEECH_RATE_OPTIONS = [0.85, 1.0, 1.25] as const;

const MOTION_OPTIONS: ReadonlyArray<{ value: ReducedMotionPref; label: string }> = [
  { value: 'system', label: 'Match device' },
  { value: 'reduce', label: 'Always reduce' },
  { value: 'allow', label: 'Allow motion' },
];

const TITLES: Record<LanguageCode, { title: string; subtitle: string; close: string; reset: string }> = {
  en: {
    title: 'Accessibility & Display Preferences',
    subtitle: 'All preferences combine independently and save automatically. Core accessibility is always on.',
    close: 'Close accessibility preferences',
    reset: 'Reset all to defaults',
  },
  hi: {
    title: 'सुगम्यता और डिस्प्ले प्राथमिकताएं',
    subtitle: 'सभी सेटिंग्स स्वतंत्र रूप से मिलाई जा सकती हैं और अपने-आप सहेजी जाती हैं।',
    close: 'सुगम्यता प्राथमिकताएं बंद करें',
    reset: 'सभी डिफ़ॉल्ट पर रीसेट करें',
  },
  mr: {
    title: 'सुलभता आणि डिस्प्ले प्राधान्ये',
    subtitle: 'सर्व सेटिंग्ज स्वतंत्रपणे एकत्र वापरता येतात आणि आपोआप जतन होतात.',
    close: 'सुलभता प्राधान्ये बंद करा',
    reset: 'सर्व मूळ स्थितीवर आणा',
  },
};

function PreferenceSwitchRow({
  id,
  testId,
  icon: Icon,
  label,
  description,
  checked,
  onToggle,
}: {
  id: string;
  testId?: string;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  description: string;
  checked: boolean;
  onToggle: (next: boolean) => void;
}) {
  const descId = `${id}-desc`;
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-describedby={descId}
      data-testid={testId}
      onClick={() => onToggle(!checked)}
      className={`flex min-h-[56px] w-full items-center justify-between gap-4 rounded-2xl border p-3.5 text-left transition-colors ${
        checked
          ? 'border-[var(--ap-primary)] bg-[var(--ap-primary-soft)]/80 text-[var(--ap-text)]'
          : 'border-[var(--ap-border)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)]'
      }`}
    >
      <div className="flex min-w-0 items-start gap-3">
        <span
          className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
            checked
              ? 'bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
              : 'bg-[var(--ap-surface-muted)] text-[var(--ap-primary)]'
          }`}
          aria-hidden="true"
        >
          <Icon className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <span className="block text-sm font-bold text-[var(--ap-text)] sm:text-base">
            {label}
          </span>
          <span id={descId} className="block text-xs leading-relaxed text-[var(--ap-text-muted)] sm:text-sm">
            {description}
          </span>
        </div>
      </div>

      <span
        aria-hidden="true"
        className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors ${
          checked
            ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)]'
            : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface-muted)]'
        }`}
      >
        <span
          className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </span>
    </button>
  );
}

/**
 * First-class WCAG 2.2 AA Accessibility & Display Preferences modal.
 * Every preference is independent, reversible, keyboard-accessible, and immediately reflected.
 */
export function AccessibilityPreferencesModal() {
  const {
    prefs,
    speechRate,
    effectiveReducedMotion,
    updatePrefs,
    setLowVisionMode,
    setSpeechRate,
    resetPrefs,
    isModalOpen,
    closePrefsModal,
  } = useAccessibility();
  const { theme, toggleTheme } = useTheme();
  const { language } = useI18n();
  const { announce } = useAnnouncer();

  const titleId = useId();
  const descId = useId();
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const copy = TITLES[language];

  useEffect(() => {
    if (!isModalOpen) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = window.setTimeout(() => closeBtnRef.current?.focus(), 0);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      previousFocusRef.current?.focus();
    };
  }, [isModalOpen]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closePrefsModal();
      }
    },
    [closePrefsModal],
  );

  if (!isModalOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) closePrefsModal();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        data-testid="a11y-prefs-dialog"
        onKeyDown={handleKeyDown}
        className="ap-animate-scale-in relative flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-[var(--ap-radius-lg)] border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/40 px-4 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]"
              aria-hidden="true"
            >
              <Accessibility className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 id={titleId} className="text-lg font-extrabold tracking-tight text-[var(--ap-text)] sm:text-xl">
                {copy.title}
              </h2>
              <p id={descId} className="text-xs leading-snug text-[var(--ap-text-muted)] sm:text-sm">
                {copy.subtitle}
              </p>
            </div>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={closePrefsModal}
            aria-label={copy.close}
            data-testid="a11y-close-btn"
            className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] transition-colors hover:border-[var(--ap-primary)] hover:bg-[var(--ap-primary-soft)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 space-y-6 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          {/* Quick 1-Tap Low Vision Bundle */}
          <section aria-labelledby="a11y-sec-low-vision" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 id="a11y-sec-low-vision" className="text-sm font-extrabold uppercase tracking-wider text-[var(--ap-primary)]">
                1. Low Vision Mode &amp; Display
              </h3>
              <button
                type="button"
                onClick={toggleTheme}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-3.5 text-xs font-bold text-[var(--ap-text)] hover:border-[var(--ap-primary)]"
              >
                {theme === 'light' ? (
                  <>
                    <Moon className="h-4 w-4" aria-hidden="true" />
                    <span>Dark theme</span>
                  </>
                ) : (
                  <>
                    <Sun className="h-4 w-4" aria-hidden="true" />
                    <span>Light theme</span>
                  </>
                )}
              </button>
            </div>

            <PreferenceSwitchRow
              id="a11y-low-vision"
              testId="a11y-low-vision-switch"
              icon={Eye}
              label="Quick Low Vision Mode"
              description="One tap enables larger text, high contrast, strong borders & focus rings, larger controls, and simplified layout."
              checked={prefs.lowVisionMode}
              onToggle={(next) => {
                setLowVisionMode(next);
                announce(next ? 'Low Vision Mode enabled' : 'Low Vision Mode turned off');
              }}
            />

            {/* Text Scale */}
            <div className="space-y-2 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/35 p-3.5">
              <p className="text-sm font-bold text-[var(--ap-text)]">Text size</p>
              <div role="group" aria-label="Text size scaling" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {TEXT_SCALE_OPTIONS.map((opt) => {
                  const selected = prefs.textScale === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={selected}
                      data-testid={`a11y-text-scale-${opt.value}`}
                      onClick={() => {
                        updatePrefs({ textScale: opt.value });
                        announce(`Text size set to ${opt.label}`);
                      }}
                      className={`inline-flex min-h-[48px] flex-col items-center justify-center rounded-xl border px-2 font-bold transition-colors ${
                        selected
                          ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                          : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)]'
                      }`}
                    >
                      <span className={opt.previewClass}>Aa</span>
                      <span className="text-[11px]">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2.5">
              <PreferenceSwitchRow
                id="a11y-high-contrast"
                testId="a11y-high-contrast-switch"
                icon={Sparkles}
                label="High-contrast theme"
                description="Maximises contrast (7:1+ target) across light or dark surfaces, borders, and verdicts."
                checked={prefs.highContrast}
                onToggle={(next) => {
                  updatePrefs({ highContrast: next });
                  announce(next ? 'High-contrast theme enabled' : 'Standard contrast theme enabled');
                }}
              />
              <PreferenceSwitchRow
                id="a11y-strong-focus"
                testId="a11y-strong-focus-switch"
                icon={Focus}
                label="Stronger borders & focus indicators"
                description="Thickens outlines, card borders, and keyboard focus rings for unmistakable navigation."
                checked={prefs.strongFocus}
                onToggle={(next) => {
                  updatePrefs({ strongFocus: next });
                  announce(next ? 'Strong focus rings enabled' : 'Standard focus rings enabled');
                }}
              />
              <PreferenceSwitchRow
                id="a11y-larger-controls"
                testId="a11y-larger-controls-switch"
                icon={Maximize2}
                label="Larger icons & interactive controls"
                description="Expands button heights and scales icons up for easier tapping and visibility."
                checked={prefs.largerControls}
                onToggle={(next) => {
                  updatePrefs({ largerControls: next });
                  announce(next ? 'Larger controls enabled' : 'Standard control size enabled');
                }}
              />
            </div>
          </section>

          {/* 2. Voice-First Mode */}
          <section aria-labelledby="a11y-sec-voice" className="space-y-2.5">
            <h3 id="a11y-sec-voice" className="text-sm font-extrabold uppercase tracking-wider text-[var(--ap-primary)]">
              2. Voice-First Mode
            </h3>
            <PreferenceSwitchRow
              id="a11y-voice-first"
              testId="a11y-voice-first-switch"
              icon={Mic}
              label="Voice-First Mode"
              description="Prioritises spoken guidance with Pause, Replay, Stop, and speed controls while keeping text input available."
              checked={prefs.voiceFirstMode}
              onToggle={(next) => {
                updatePrefs({ voiceFirstMode: next });
                announce(next ? 'Voice-First Mode enabled' : 'Voice-First Mode turned off');
              }}
            />
          </section>

          {/* 3. Screen Reader Support */}
          <section aria-labelledby="a11y-sec-sr" className="space-y-2.5">
            <h3 id="a11y-sec-sr" className="text-sm font-extrabold uppercase tracking-wider text-[var(--ap-primary)]">
              3. Screen Reader Support
            </h3>
            <PreferenceSwitchRow
              id="a11y-screen-reader"
              testId="a11y-screen-reader-switch"
              icon={Ear}
              label="Enhanced screen-reader alternatives"
              description="Defaults maps to accessible schematic mode with a structured entrance list and richer announcements."
              checked={prefs.screenReaderSupport}
              onToggle={(next) => {
                updatePrefs({ screenReaderSupport: next });
                announce(
                  next
                    ? 'Enhanced screen-reader map alternatives enabled'
                    : 'Enhanced screen-reader map alternatives turned off',
                );
              }}
            />
          </section>

          {/* 4. Reduced Motion */}
          <section aria-labelledby="a11y-sec-motion" className="space-y-2.5">
            <h3 id="a11y-sec-motion" className="text-sm font-extrabold uppercase tracking-wider text-[var(--ap-primary)]">
              4. Reduced Motion
            </h3>
            <div className="space-y-2 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/35 p-3.5">
              <div className="flex items-center gap-2">
                <ZapOff className="h-4 w-4 text-[var(--ap-primary)]" aria-hidden="true" />
                <p className="text-sm font-bold text-[var(--ap-text)]">
                  Animation preference{' '}
                  <span className="font-normal text-[var(--ap-text-muted)]">
                    (Currently: {effectiveReducedMotion ? 'Reduced' : 'Normal'})
                  </span>
                </p>
              </div>
              <div role="group" aria-label="Reduced motion preference" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {MOTION_OPTIONS.map((opt) => {
                  const selected = prefs.reducedMotion === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={selected}
                      data-testid={`a11y-motion-${opt.value}`}
                      onClick={() => {
                        updatePrefs({ reducedMotion: opt.value });
                        announce(`Motion preference set to ${opt.label}`);
                      }}
                      className={`min-h-[48px] rounded-xl border px-3 text-sm font-bold transition-colors ${
                        selected
                          ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                          : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* 5. Simplified Interface */}
          <section aria-labelledby="a11y-sec-simplified" className="space-y-2.5">
            <h3 id="a11y-sec-simplified" className="text-sm font-extrabold uppercase tracking-wider text-[var(--ap-primary)]">
              5. Simplified Interface
            </h3>
            <PreferenceSwitchRow
              id="a11y-simplified"
              testId="a11y-simplified-switch"
              icon={LayoutGrid}
              label="Simplified interface"
              description="Reduces secondary details and decorative distractions so the primary action on each screen stands out."
              checked={prefs.simplifiedInterface}
              onToggle={(next) => {
                updatePrefs({ simplifiedInterface: next });
                announce(next ? 'Simplified interface enabled' : 'Standard interface enabled');
              }}
            />
          </section>

          {/* 6. Captions & Audio Preferences */}
          <section aria-labelledby="a11y-sec-audio" className="space-y-2.5">
            <h3 id="a11y-sec-audio" className="text-sm font-extrabold uppercase tracking-wider text-[var(--ap-primary)]">
              6. Captions &amp; Audio Preferences
            </h3>

            <div className="space-y-2 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/35 p-3.5">
              <div className="flex items-center gap-2">
                <Volume2 className="h-4 w-4 text-[var(--ap-primary)]" aria-hidden="true" />
                <p className="text-sm font-bold text-[var(--ap-text)]">Speech speed</p>
              </div>
              <div role="group" aria-label="Speech speed" className="grid grid-cols-3 gap-2">
                {SPEECH_RATE_OPTIONS.map((rate) => {
                  const selected = Math.abs(speechRate - rate) < 0.05;
                  return (
                    <button
                      key={rate}
                      type="button"
                      aria-pressed={selected}
                      data-testid={`a11y-speed-${rate}`}
                      onClick={() => {
                        setSpeechRate(rate);
                        announce(`Speech speed set to ${rate}x`);
                      }}
                      className={`min-h-[48px] rounded-xl border px-3 text-sm font-bold transition-colors ${
                        selected
                          ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                          : 'border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)]'
                      }`}
                    >
                      {rate}×
                    </button>
                  );
                })}
              </div>
            </div>

            <PreferenceSwitchRow
              id="a11y-captions"
              testId="a11y-captions-switch"
              icon={Captions}
              label="Captions for spoken content"
              description="Always display readable text captions alongside spoken answers and guidance."
              checked={prefs.captionsEnabled}
              onToggle={(next) => {
                updatePrefs({ captionsEnabled: next });
                announce(next ? 'Captions enabled' : 'Captions hidden by default');
              }}
            />

            <PreferenceSwitchRow
              id="a11y-transcript"
              testId="a11y-transcript-switch"
              icon={Volume2}
              label="Show conversation transcript"
              description="Keeps a scrollable history of asked questions and answers with per-item Replay controls."
              checked={prefs.showTranscriptHistory}
              onToggle={(next) => {
                updatePrefs({ showTranscriptHistory: next });
                announce(next ? 'Transcript history shown' : 'Transcript history collapsed');
              }}
            />

            <PreferenceSwitchRow
              id="a11y-visual-alerts"
              testId="a11y-visual-alerts-switch"
              icon={Bell}
              label="Visual audio notifications"
              description="Shows a dismissible on-screen alert banner whenever AccessPulse announces status updates."
              checked={prefs.visualAudioAlerts}
              onToggle={(next) => {
                updatePrefs({ visualAudioAlerts: next });
                announce(
                  next
                    ? 'Visual audio alerts enabled'
                    : 'Visual audio alerts turned off',
                  'polite',
                  next,
                );
              }}
            />
          </section>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--ap-border)] bg-[var(--ap-surface)] px-4 py-3 sm:px-6">
          <button
            type="button"
            data-testid="a11y-reset-btn"
            onClick={() => {
              resetPrefs();
              announce('All accessibility preferences reset to defaults');
            }}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-sm font-bold text-[var(--ap-text)] transition-colors hover:border-[var(--ap-primary)]"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>{copy.reset}</span>
          </button>

          <button
            type="button"
            onClick={closePrefsModal}
            className="inline-flex min-h-[48px] items-center justify-center rounded-full bg-[var(--ap-primary)] px-6 text-sm font-bold text-[var(--ap-primary-fg)] transition-colors hover:bg-[var(--ap-primary-hover)]"
          >
            Done
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
