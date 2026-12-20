import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AudioTutorialGuide } from '../components/AudioTutorialGuide';
import { InteractiveProductTour } from '../components/InteractiveProductTour';

export const TOUR_SEEN_STORAGE_KEY = 'accesspulse_tour_seen_v1';

export type TourMode = 'closed' | 'auto' | 'modal';

interface TutorialContextValue {
  isOpen: boolean;
  isTourOpen: boolean;
  tourMode: TourMode;
  openGuide: (step?: number) => void;
  closeGuide: () => void;
  startTour: () => void;
  closeTour: () => void;
  dismissAutoTour: () => void;
}

const TutorialContext = createContext<TutorialContextValue>({
  isOpen: false,
  isTourOpen: false,
  tourMode: 'closed',
  openGuide: () => undefined,
  closeGuide: () => undefined,
  startTour: () => undefined,
  closeTour: () => undefined,
  dismissAutoTour: () => undefined,
});

function hasSeenTour(): boolean {
  try {
    return localStorage.getItem(TOUR_SEEN_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function markTourSeen(): void {
  try {
    localStorage.setItem(TOUR_SEEN_STORAGE_KEY, 'true');
  } catch {
    // ignore storage errors
  }
}

export function TutorialProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [tourMode, setTourMode] = useState<TourMode>('closed');
  const [initialStep, setInitialStep] = useState(0);
  const { pathname } = useLocation();
  const navigate = useNavigate();

  // Auto-surface the non-blocking interactive tour on first visit to Ask (/)
  // Wait until HomeAskPage (lazy-loaded) has mounted its #ap-auto-tour-slot so all 6 steps are present.
  useEffect(() => {
    if (pathname !== '/') {
      setTourMode((prev) => (prev === 'auto' ? 'closed' : prev));
      return;
    }
    if (isOpen || hasSeenTour()) return;

    let cancelled = false;
    let pollTimer: number | undefined;
    let attempts = 0;

    const tryOpen = () => {
      if (cancelled || hasSeenTour()) return;
      const slot = document.getElementById('ap-auto-tour-slot');
      if (slot) {
        setTourMode((prev) => (prev === 'closed' ? 'auto' : prev));
        return;
      }
      if (attempts < 25) {
        attempts += 1;
        pollTimer = window.setTimeout(tryOpen, 120);
      }
    };

    pollTimer = window.setTimeout(tryOpen, 350);

    return () => {
      cancelled = true;
      if (pollTimer !== undefined) window.clearTimeout(pollTimer);
    };
  }, [isOpen, pathname]);

  const openGuide = useCallback((step = 0) => {
    setTourMode('closed');
    setInitialStep(Math.max(0, Math.min(4, step)));
    setIsOpen(true);
  }, []);

  const closeGuide = useCallback(() => {
    setIsOpen(false);
  }, []);

  const startTour = useCallback(() => {
    setIsOpen(false);
    if (pathname !== '/') {
      navigate('/');
      window.setTimeout(() => setTourMode('modal'), 220);
    } else {
      setTourMode('modal');
    }
  }, [navigate, pathname]);

  const closeTour = useCallback(() => {
    markTourSeen();
    setTourMode('closed');
  }, []);

  const dismissAutoTour = useCallback(() => {
    markTourSeen();
    setTourMode((prev) => (prev === 'auto' ? 'closed' : prev));
  }, []);

  const isTourOpen = tourMode !== 'closed';

  const value = useMemo(
    () => ({
      isOpen,
      isTourOpen,
      tourMode,
      openGuide,
      closeGuide,
      startTour,
      closeTour,
      dismissAutoTour,
    }),
    [closeGuide, closeTour, dismissAutoTour, isOpen, isTourOpen, openGuide, startTour, tourMode],
  );

  return (
    <TutorialContext.Provider value={value}>
      {children}
      <AudioTutorialGuide open={isOpen} onClose={closeGuide} initialStep={initialStep} />
      <InteractiveProductTour
        open={isTourOpen}
        mode={tourMode === 'auto' ? 'auto' : 'modal'}
        onClose={tourMode === 'auto' ? dismissAutoTour : closeTour}
      />
    </TutorialContext.Provider>
  );
}

export function useTutorial(): TutorialContextValue {
  return useContext(TutorialContext);
}
