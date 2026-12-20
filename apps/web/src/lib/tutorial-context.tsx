import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { AudioTutorialGuide } from '../components/AudioTutorialGuide';

interface TutorialContextValue {
  isOpen: boolean;
  openGuide: (step?: number) => void;
  closeGuide: () => void;
}

const TutorialContext = createContext<TutorialContextValue>({
  isOpen: false,
  openGuide: () => undefined,
  closeGuide: () => undefined,
});

export function TutorialProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [initialStep, setInitialStep] = useState(0);

  const openGuide = useCallback((step = 0) => {
    setInitialStep(Math.max(0, Math.min(4, step)));
    setIsOpen(true);
  }, []);

  const closeGuide = useCallback(() => {
    setIsOpen(false);
  }, []);

  const value = useMemo(
    () => ({ isOpen, openGuide, closeGuide }),
    [isOpen, openGuide, closeGuide],
  );

  return (
    <TutorialContext.Provider value={value}>
      {children}
      <AudioTutorialGuide open={isOpen} onClose={closeGuide} initialStep={initialStep} />
    </TutorialContext.Provider>
  );
}

export function useTutorial(): TutorialContextValue {
  return useContext(TutorialContext);
}
