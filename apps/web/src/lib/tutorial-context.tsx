import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AudioTutorialGuide } from '../components/AudioTutorialGuide';
import { InteractiveProductTour } from '../components/InteractiveProductTour';

interface TutorialContextValue {
  isOpen: boolean;
  isTourOpen: boolean;
  openGuide: (step?: number) => void;
  closeGuide: () => void;
  startTour: () => void;
  closeTour: () => void;
}

const TutorialContext = createContext<TutorialContextValue>({
  isOpen: false,
  isTourOpen: false,
  openGuide: () => undefined,
  closeGuide: () => undefined,
  startTour: () => undefined,
  closeTour: () => undefined,
});

export function TutorialProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [isTourOpen, setIsTourOpen] = useState(false);
  const [initialStep, setInitialStep] = useState(0);
  const { pathname } = useLocation();
  const navigate = useNavigate();

  const openGuide = useCallback((step = 0) => {
    setIsTourOpen(false);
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
      window.setTimeout(() => setIsTourOpen(true), 220);
    } else {
      setIsTourOpen(true);
    }
  }, [navigate, pathname]);

  const closeTour = useCallback(() => {
    setIsTourOpen(false);
  }, []);

  const value = useMemo(
    () => ({ isOpen, isTourOpen, openGuide, closeGuide, startTour, closeTour }),
    [isOpen, isTourOpen, openGuide, closeGuide, startTour, closeTour],
  );

  return (
    <TutorialContext.Provider value={value}>
      {children}
      <AudioTutorialGuide open={isOpen} onClose={closeGuide} initialStep={initialStep} />
      <InteractiveProductTour open={isTourOpen} onClose={closeTour} />
    </TutorialContext.Provider>
  );
}

export function useTutorial(): TutorialContextValue {
  return useContext(TutorialContext);
}
