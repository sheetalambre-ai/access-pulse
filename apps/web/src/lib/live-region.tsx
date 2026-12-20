import { createContext, useContext, useState, useCallback, useEffect, useRef, type ReactNode } from 'react';
import { Bell, X } from 'lucide-react';
import { useAccessibility } from './accessibility-context';

interface AnnouncerContextValue {
  announce: (message: string, politeness?: 'polite' | 'assertive', forceVisual?: boolean) => void;
}

const AnnouncerContext = createContext<AnnouncerContextValue>({
  announce: () => undefined,
});

export function AnnouncerProvider({ children }: { children: ReactNode }) {
  const { prefs } = useAccessibility();
  const [politeMsg, setPoliteMsg] = useState('');
  const [assertiveMsg, setAssertiveMsg] = useState('');
  const [visualAlert, setVisualAlert] = useState<{ text: string; urgent: boolean } | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const announce = useCallback(
    (message: string, politeness: 'polite' | 'assertive' = 'polite', forceVisual = false) => {
      const clean = message.trim();
      if (!clean) return;
      if (politeness === 'assertive') {
        setAssertiveMsg('');
        window.setTimeout(() => setAssertiveMsg(clean), 20);
      } else {
        setPoliteMsg('');
        window.setTimeout(() => setPoliteMsg(clean), 20);
      }
      if (prefs.visualAudioAlerts || forceVisual) {
        setVisualAlert({ text: clean, urgent: politeness === 'assertive' });
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => setVisualAlert(null), 6000);
      }
    },
    [prefs.visualAudioAlerts],
  );

  return (
    <AnnouncerContext.Provider value={{ announce }}>
      {children}
      {visualAlert && (
        <div
          data-testid="visual-audio-alert"
          className={`no-print fixed bottom-20 left-1/2 z-[60] flex w-[min(92vw,32rem)] -translate-x-1/2 items-center gap-3 rounded-2xl border-2 px-4 py-3 shadow-lg md:bottom-6 ${
            visualAlert.urgent
              ? 'border-[var(--ap-not-usable-border)] bg-[var(--ap-not-usable-bg)] text-[var(--ap-not-usable-text)]'
              : 'border-[var(--ap-primary)] bg-[var(--ap-surface)] text-[var(--ap-text)]'
          }`}
        >
          <Bell className="h-5 w-5 shrink-0" aria-hidden="true" />
          <p className="min-w-0 flex-1 text-sm font-bold leading-snug">{visualAlert.text}</p>
          <button
            type="button"
            aria-label="Dismiss visual notification"
            onClick={() => setVisualAlert(null)}
            className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-current/30 transition-colors hover:bg-black/5"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {politeMsg}
      </div>
      <div className="sr-only" role="alert" aria-live="assertive" aria-atomic="true">
        {assertiveMsg}
      </div>
    </AnnouncerContext.Provider>
  );
}

export function useAnnouncer(): AnnouncerContextValue {
  return useContext(AnnouncerContext);
}
