/**
 * Subtle, synthesized Web Audio API cues for AccessPulse.
 * Zero external audio assets; lazy singleton AudioContext; completely safe
 * in SSR, headless browsers, or when autoplay / audio output is unavailable.
 */

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;

  try {
    if (!sharedCtx) {
      sharedCtx = new Ctor();
    }
    if (sharedCtx.state === 'suspended') {
      void sharedCtx.resume().catch(() => undefined);
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

function playTone(
  ctx: AudioContext,
  opts: {
    freq: number;
    endFreq?: number;
    startOffset: number;
    duration: number;
    peakGain: number;
    type?: OscillatorType;
  },
): void {
  const now = ctx.currentTime + opts.startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = opts.type ?? 'sine';
  osc.frequency.setValueAtTime(opts.freq, now);
  if (opts.endFreq && opts.endFreq !== opts.freq) {
    osc.frequency.exponentialRampToValueAtTime(opts.endFreq, now + opts.duration);
  }

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(opts.peakGain, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + opts.duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + opts.duration + 0.02);
}

/**
 * Low, subtle crystalline two-tone coin-flip shimmer played when an answer arrives.
 * Peak gain <= 0.065, ~210 ms total.
 */
export function playAnswerCoinFlipCue(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    // Low warm body (587 Hz -> 880 Hz)
    playTone(ctx, {
      freq: 587.33,
      endFreq: 880,
      startOffset: 0,
      duration: 0.14,
      peakGain: 0.045,
      type: 'triangle',
    });
    // Crystalline coin glint (880 Hz -> 1174.66 Hz harmonic tail)
    playTone(ctx, {
      freq: 880,
      startOffset: 0.055,
      duration: 0.14,
      peakGain: 0.04,
      type: 'sine',
    });
    playTone(ctx, {
      freq: 1174.66,
      startOffset: 0.085,
      duration: 0.125,
      peakGain: 0.028,
      type: 'sine',
    });
  } catch {
    // Ignore audio synthesis errors
  }
}

/**
 * Crisp ascending two-note cue when voice listening or video/audio recording begins.
 * Peak gain <= 0.075, ~140 ms total.
 */
export function playRecordStartCue(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    playTone(ctx, {
      freq: 440,
      startOffset: 0,
      duration: 0.075,
      peakGain: 0.065,
      type: 'sine',
    });
    playTone(ctx, {
      freq: 659.25,
      startOffset: 0.06,
      duration: 0.085,
      peakGain: 0.07,
      type: 'sine',
    });
  } catch {
    // Ignore audio synthesis errors
  }
}

/**
 * Soft descending confirmation cue when stopping voice listening or recording.
 * Peak gain <= 0.06, ~120 ms total.
 */
export function playRecordStopCue(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    playTone(ctx, {
      freq: 587.33,
      startOffset: 0,
      duration: 0.065,
      peakGain: 0.055,
      type: 'sine',
    });
    playTone(ctx, {
      freq: 440,
      startOffset: 0.05,
      duration: 0.075,
      peakGain: 0.05,
      type: 'sine',
    });
  } catch {
    // Ignore audio synthesis errors
  }
}

/**
 * Gentle 3-note triad chime for confirmed Pulse report, Assistance Request, or Audit publish.
 * Peak gain <= 0.055, ~180 ms total.
 */
export function playSuccessCue(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    playTone(ctx, {
      freq: 523.25,
      startOffset: 0,
      duration: 0.09,
      peakGain: 0.045,
      type: 'sine',
    });
    playTone(ctx, {
      freq: 659.25,
      startOffset: 0.05,
      duration: 0.1,
      peakGain: 0.048,
      type: 'sine',
    });
    playTone(ctx, {
      freq: 783.99,
      startOffset: 0.1,
      duration: 0.11,
      peakGain: 0.052,
      type: 'sine',
    });
  } catch {
    // Ignore audio synthesis errors
  }
}
