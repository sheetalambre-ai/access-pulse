import type { VerdictStatus } from '@accesspulse/shared';

export function triggerVerdictHaptic(status: VerdictStatus): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  const ua = (navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } }).userActivation;
  if (ua && !ua.hasBeenActive) return;
  try {
    switch (status) {
      case 'usable':
        navigator.vibrate([40]);
        break;
      case 'usable_with_help':
        navigator.vibrate([60, 60, 60]);
        break;
      case 'not_usable':
        navigator.vibrate([120, 80, 120]);
        break;
      case 'unknown':
        navigator.vibrate([30]);
        break;
    }
  } catch {
    // Ignore unsupported or blocked vibration calls
  }
}
