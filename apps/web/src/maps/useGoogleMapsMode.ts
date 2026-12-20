import { useCallback, useEffect, useState } from 'react';
import {
  getGoogleMaps,
  loadGoogleMaps,
} from './googleMapsLoader';

export type MapMode = 'google' | 'schematic';
export type GoogleMapsStatus = 'idle' | 'loading' | 'ready' | 'unavailable';

export interface UseGoogleMapsModeResult {
  effectiveMode: MapMode;
  status: GoogleMapsStatus;
  fallbackNotice: string | null;
  isLoading: boolean;
  toggleMode: () => { nextMode: MapMode; announcement: string };
  reportMapError: (reason: string) => void;
}

function getInitialState(preferSchematic = false): {
  preferredMode: MapMode;
  status: GoogleMapsStatus;
  fallbackNotice: string | null;
} {
  if (preferSchematic) {
    return {
      preferredMode: 'schematic',
      status: getGoogleMaps() ? 'ready' : 'idle',
      fallbackNotice: 'Accessible schematic map selected for screen-reader support.',
    };
  }
  if (getGoogleMaps()) {
    return { preferredMode: 'google', status: 'ready', fallbackNotice: null };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      preferredMode: 'schematic',
      status: 'unavailable',
      fallbackNotice: 'Showing accessible schematic map while offline.',
    };
  }
  return { preferredMode: 'google', status: 'loading', fallbackNotice: null };
}

export function useGoogleMapsMode(options?: { preferSchematic?: boolean }): UseGoogleMapsModeResult {
  const preferSchematic = Boolean(options?.preferSchematic);
  const [state, setState] = useState(() => getInitialState(preferSchematic));
  const { preferredMode, status, fallbackNotice } = state;

  useEffect(() => {
    if (!preferSchematic) return;
    setState((prev) =>
      prev.preferredMode === 'schematic'
        ? prev
        : {
            ...prev,
            preferredMode: 'schematic',
            fallbackNotice: 'Accessible schematic map selected for screen-reader support.',
          },
    );
  }, [preferSchematic]);

  useEffect(() => {
    if (preferredMode !== 'google' || status === 'ready' || status === 'unavailable') {
      return;
    }

    let cancelled = false;
    void loadGoogleMaps().then((result) => {
      if (cancelled) return;
      if (result.status === 'ready') {
        setState((prev) => ({
          ...prev,
          status: 'ready',
          fallbackNotice: null,
        }));
      } else {
        setState({
          preferredMode: 'schematic',
          status: 'unavailable',
          fallbackNotice: `Showing accessible schematic map. ${result.reason}`,
        });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [preferredMode, status]);

  // Listen for browser going online/offline
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOffline = () => {
      setState((prev) =>
        prev.preferredMode === 'google'
          ? {
              preferredMode: 'schematic',
              status: 'unavailable',
              fallbackNotice: 'Showing accessible schematic map while offline.',
            }
          : prev,
      );
    };
    window.addEventListener('offline', handleOffline);
    return () => window.removeEventListener('offline', handleOffline);
  }, []);

  const reportMapError = useCallback((reason: string) => {
    setState({
      preferredMode: 'schematic',
      status: 'unavailable',
      fallbackNotice: `Showing accessible schematic map. ${reason}`,
    });
  }, []);

  const toggleMode = useCallback((): { nextMode: MapMode; announcement: string } => {
    if (preferredMode === 'google') {
      setState((prev) => ({ ...prev, preferredMode: 'schematic' }));
      return {
        nextMode: 'schematic',
        announcement: 'Switched to Accessible Schematic map.',
      };
    }

    if (getGoogleMaps()) {
      setState({ preferredMode: 'google', status: 'ready', fallbackNotice: null });
      return {
        nextMode: 'google',
        announcement: 'Switched to Interactive Map.',
      };
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setState({
        preferredMode: 'schematic',
        status: 'unavailable',
        fallbackNotice: 'Showing accessible schematic map while offline.',
      });
      return {
        nextMode: 'schematic',
        announcement: 'You appear to be offline. Staying on Accessible Schematic map.',
      };
    }

    setState({ preferredMode: 'google', status: 'loading', fallbackNotice: null });
    return {
      nextMode: 'google',
      announcement: 'Loading Interactive Map.',
    };
  }, [preferredMode]);

  const effectiveMode: MapMode =
    preferredMode === 'google' && status === 'ready' ? 'google' : 'schematic';
  const isLoading = preferredMode === 'google' && status === 'loading';

  return {
    effectiveMode,
    status,
    fallbackNotice,
    isLoading,
    toggleMode,
    reportMapError,
  };
}
