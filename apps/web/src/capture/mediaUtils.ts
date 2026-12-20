import type { ArrivalMode } from '@accesspulse/shared';

export const MAX_RECORDING_SECONDS = 90;
export const TARGET_VIDEO_BITS_PER_SECOND = 1_500_000;

export const ARRIVAL_MODE_OPTIONS: ReadonlyArray<{
  value: ArrivalMode;
  label: string;
}> = [
  { value: 'auto', label: 'Auto' },
  { value: 'cab', label: 'Cab' },
  { value: 'bus', label: 'Bus' },
  { value: 'metro', label: 'Metro' },
  { value: 'foot', label: 'Foot' },
];

export const GUIDED_CAPTURE_STEPS: ReadonlyArray<{
  step: number;
  shortLabel: string;
  detail: string;
}> = [
  {
    step: 1,
    shortLabel: 'Start at drop-off',
    detail: 'Begin where the auto, cab, bus, or metro drops you off.',
  },
  {
    step: 2,
    shortLabel: 'Walk normal pace',
    detail: 'Keep the phone steady facing forward toward the entrance.',
  },
  {
    step: 3,
    shortLabel: 'Pause on steps/ramps',
    detail: 'Hold briefly on kerbs, steps, drains, slopes, and narrow gaps.',
  },
  {
    step: 4,
    shortLabel: 'Show the door',
    detail: 'Capture the entrance door, handles, and any alternate ramp sign.',
  },
];

export function formatMmSs(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function pickSupportedVideoMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4',
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

export function pickSupportedAudioMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

export function extensionForMimeType(mimeType: string, fallback: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('mp4')) return 'mp4';
  if (lower.includes('webm')) return 'webm';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('quicktime') || lower.includes('mov')) return 'mov';
  return fallback;
}

export function createCustomPlaceId(name: string): string {
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  const suffix = Date.now().toString(36).slice(-5);
  return `custom_${slug || 'place'}_${suffix}`;
}

export function probeVideoDurationSeconds(file: Blob): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    const cleanup = () => {
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
    };
    const timer = window.setTimeout(() => {
      cleanup();
      resolve(null);
    }, 3000);

    video.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null;
      cleanup();
      resolve(duration);
    };
    video.onerror = () => {
      window.clearTimeout(timer);
      cleanup();
      resolve(null);
    };
    video.src = url;
  });
}

export function createMediaRecorderWithBitrate(
  stream: MediaStream,
  preferredMimeType: string | undefined,
  videoBitsPerSecond: number,
): MediaRecorder {
  const attempts: MediaRecorderOptions[] = [];
  if (preferredMimeType) {
    attempts.push({ mimeType: preferredMimeType, videoBitsPerSecond });
    attempts.push({ mimeType: preferredMimeType });
  }
  attempts.push({ videoBitsPerSecond });
  attempts.push({});

  for (const options of attempts) {
    try {
      return new MediaRecorder(stream, options);
    } catch {
      // Try next less-restrictive configuration
    }
  }
  return new MediaRecorder(stream);
}

export function describeCameraError(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
      return 'Camera permission was denied. You can allow access in browser settings or upload a video file below.';
    }
    if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
      return 'No camera was found on this device. Use the video upload option below instead.';
    }
    if (error.name === 'NotReadableError' || error.name === 'TrackStartError') {
      return 'The camera is already in use by another app. Close it or upload a recorded video below.';
    }
    if (error.name === 'OverconstrainedError') {
      return 'Could not start camera at 720p. Use the video upload option below instead.';
    }
  }
  return 'Camera preview is unavailable in this browser. Upload a video file below to submit an audit.';
}
