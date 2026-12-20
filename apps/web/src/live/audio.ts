/**
 * Audio helpers for Gemini Live (16 kHz PCM Int16LE input, 24 kHz PCM Int16LE output)
 * plus Blob / base64 audio playback for /api/speak and /api/ask-fallback.
 */

export const LIVE_INPUT_SAMPLE_RATE = 16000;
export const LIVE_OUTPUT_SAMPLE_RATE = 24000;

export function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function float32ToPcm16Bytes(input: Float32Array): Uint8Array {
  const buffer = new ArrayBuffer(input.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < input.length; i++) {
    const sample = Math.max(-1, Math.min(1, input[i] ?? 0));
    view.setInt16(i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
  }
  return new Uint8Array(buffer);
}

function downsampleBuffer(
  buffer: Float32Array,
  inputSampleRate: number,
  targetSampleRate: number,
): Float32Array {
  if (targetSampleRate >= inputSampleRate) return buffer;
  const ratio = inputSampleRate / targetSampleRate;
  const newLength = Math.max(1, Math.round(buffer.length / ratio));
  const result = new Float32Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.min(buffer.length, Math.round((offsetResult + 1) * ratio));
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer; i++) {
      accum += buffer[i] ?? 0;
      count++;
    }
    result[offsetResult] = count > 0 ? accum / count : 0;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

export function isPcmAudioSupported(): boolean {
  return (
    getAudioContextCtor() !== null &&
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function'
  );
}

export class PcmMicRecorder {
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private muteGain: GainNode | null = null;
  private active = false;

  async start(onChunk: (base64Pcm16: string) => void): Promise<void> {
    if (this.active) return;
    const AudioCtx = getAudioContextCtor();
    if (!AudioCtx || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone PCM streaming is not supported in this browser.');
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    this.stream = stream;

    const context = new AudioCtx({ sampleRate: LIVE_INPUT_SAMPLE_RATE });
    this.context = context;
    if (context.state === 'suspended') {
      await context.resume();
    }

    const source = context.createMediaStreamSource(stream);
    this.source = source;

    // ScriptProcessorNode works reliably across mobile WebViews and Safari/Chrome
    // without requiring a separate bundled AudioWorklet static file.
    const processor = context.createScriptProcessor(4096, 1, 1);
    this.processor = processor;

    const muteGain = context.createGain();
    muteGain.gain.value = 0;
    this.muteGain = muteGain;

    processor.onaudioprocess = (event: AudioProcessingEvent) => {
      if (!this.active) return;
      const channelData = event.inputBuffer.getChannelData(0);
      const resampled = downsampleBuffer(
        channelData,
        context.sampleRate,
        LIVE_INPUT_SAMPLE_RATE,
      );
      const pcmBytes = float32ToPcm16Bytes(resampled);
      onChunk(uint8ToBase64(pcmBytes));
    };

    source.connect(processor);
    processor.connect(muteGain);
    muteGain.connect(context.destination);
    this.active = true;
  }

  stop(): void {
    this.active = false;
    try {
      this.processor?.disconnect();
    } catch {
      // ignore
    }
    try {
      this.source?.disconnect();
    } catch {
      // ignore
    }
    try {
      this.muteGain?.disconnect();
    } catch {
      // ignore
    }
    if (this.processor) {
      this.processor.onaudioprocess = null;
    }
    this.stream?.getTracks().forEach((track) => track.stop());
    const ctx = this.context;
    this.processor = null;
    this.source = null;
    this.muteGain = null;
    this.stream = null;
    this.context = null;
    if (ctx && ctx.state !== 'closed') {
      void ctx.close().catch(() => undefined);
    }
  }
}

export class PcmPlaybackQueue {
  private context: AudioContext | null = null;
  private nextStartTime = 0;
  private sources = new Set<AudioBufferSourceNode>();
  private onIdle?: () => void;

  constructor(onIdle?: () => void) {
    this.onIdle = onIdle;
  }

  private ensureContext(): AudioContext | null {
    if (this.context && this.context.state !== 'closed') return this.context;
    const AudioCtx = getAudioContextCtor();
    if (!AudioCtx) return null;
    this.context = new AudioCtx({ sampleRate: LIVE_OUTPUT_SAMPLE_RATE });
    this.nextStartTime = this.context.currentTime;
    return this.context;
  }

  async resume(): Promise<void> {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      await ctx.resume().catch(() => undefined);
    }
  }

  enqueueBase64Pcm(base64: string, sampleRate = LIVE_OUTPUT_SAMPLE_RATE): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }

    const bytes = base64ToUint8(base64);
    const frameCount = Math.floor(bytes.byteLength / 2);
    if (frameCount <= 0) return;

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const audioBuffer = ctx.createBuffer(1, frameCount, sampleRate);
    const channelData = audioBuffer.getChannelData(0);
    for (let i = 0; i < frameCount; i++) {
      channelData[i] = view.getInt16(i * 2, true) / 0x8000;
    }

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);

    const startAt = Math.max(ctx.currentTime + 0.02, this.nextStartTime);
    this.nextStartTime = startAt + audioBuffer.duration;
    this.sources.add(source);

    source.onended = () => {
      this.sources.delete(source);
      if (this.sources.size === 0) {
        this.onIdle?.();
      }
    };

    source.start(startAt);
  }

  get isPlaying(): boolean {
    return this.sources.size > 0;
  }

  stop(): void {
    for (const source of this.sources) {
      try {
        source.onended = null;
        source.stop();
        source.disconnect();
      } catch {
        // Already stopped
      }
    }
    this.sources.clear();
    if (this.context) {
      this.nextStartTime = this.context.currentTime;
    }
  }

  dispose(): void {
    this.stop();
    const ctx = this.context;
    this.context = null;
    if (ctx && ctx.state !== 'closed') {
      void ctx.close().catch(() => undefined);
    }
  }
}

let activeAudioEl: HTMLAudioElement | null = null;
let activeAudioUrl: string | null = null;

export function stopHtmlAudio(): void {
  if (activeAudioEl) {
    try {
      activeAudioEl.pause();
      activeAudioEl.src = '';
    } catch {
      // ignore
    }
    activeAudioEl = null;
  }
  if (activeAudioUrl) {
    URL.revokeObjectURL(activeAudioUrl);
    activeAudioUrl = null;
  }
}

export function pauseHtmlAudio(): boolean {
  if (!activeAudioEl || activeAudioEl.paused) return false;
  try {
    activeAudioEl.pause();
    return true;
  } catch {
    return false;
  }
}

export function resumeHtmlAudio(): boolean {
  if (!activeAudioEl || !activeAudioEl.paused) return false;
  try {
    void activeAudioEl.play().catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}

export function isHtmlAudioPaused(): boolean {
  return Boolean(activeAudioEl && activeAudioEl.paused);
}

export async function playAudioBlob(blob: Blob, playbackRate = 1.0): Promise<void> {
  stopHtmlAudio();
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  audio.playbackRate = Math.min(1.5, Math.max(0.75, playbackRate));
  activeAudioEl = audio;
  activeAudioUrl = url;

  await new Promise<void>((resolve, reject) => {
    audio.onended = () => {
      stopHtmlAudio();
      resolve();
    };
    audio.onerror = () => {
      stopHtmlAudio();
      reject(new Error('Audio playback failed'));
    };
    void audio.play().catch((err) => {
      stopHtmlAudio();
      reject(err instanceof Error ? err : new Error('Audio playback blocked'));
    });
  });
}

export async function playBase64Audio(
  base64: string,
  mimeType = 'audio/wav',
  playbackRate = 1.0,
): Promise<void> {
  const bytes = base64ToUint8(base64);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: mimeType });
  await playAudioBlob(blob, playbackRate);
}

/**
 * Fallback MediaRecorder helper for Push-to-Talk -> POST /api/ask-fallback.
 */
export class BlobMicRecorder {
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: BlobPart[] = [];

  static isSupported(): boolean {
    return (
      typeof MediaRecorder !== 'undefined' &&
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getUserMedia === 'function'
    );
  }

  get isRecording(): boolean {
    return this.recorder?.state === 'recording';
  }

  async start(): Promise<void> {
    if (this.isRecording) return;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
      },
    });
    this.stream = stream;
    this.chunks = [];

    const preferredMime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((type) =>
      MediaRecorder.isTypeSupported(type),
    );
    const recorder = preferredMime
      ? new MediaRecorder(stream, { mimeType: preferredMime })
      : new MediaRecorder(stream);

    recorder.ondataavailable = (event: BlobEvent) => {
      if (event.data.size > 0) this.chunks.push(event.data);
    };

    this.recorder = recorder;
    recorder.start(250);
  }

  async stop(): Promise<Blob | null> {
    const recorder = this.recorder;
    const stream = this.stream;
    this.recorder = null;
    this.stream = null;

    if (!recorder || recorder.state === 'inactive') {
      stream?.getTracks().forEach((track) => track.stop());
      return null;
    }

    const blob = await new Promise<Blob>((resolve) => {
      recorder.onstop = () => {
        const mimeType = recorder.mimeType || 'audio/webm';
        resolve(new Blob(this.chunks, { type: mimeType }));
      };
      recorder.stop();
    });

    stream?.getTracks().forEach((track) => track.stop());
    this.chunks = [];
    return blob.size > 0 ? blob : null;
  }

  cancel(): void {
    const recorder = this.recorder;
    const stream = this.stream;
    this.recorder = null;
    this.stream = null;
    this.chunks = [];
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.onstop = null;
        recorder.stop();
      } catch {
        // ignore
      }
    }
    stream?.getTracks().forEach((track) => track.stop());
  }
}
