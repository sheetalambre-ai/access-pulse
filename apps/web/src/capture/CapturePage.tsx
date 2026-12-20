import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Keyboard,
  Loader2,
  LogIn,
  Mic,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Video,
  Search,
} from 'lucide-react';
import type { ArrivalMode, Place } from '@accesspulse/shared';
import { createAudit, getAudit, searchPlaces } from '../lib/api';
import { useAuth } from '../lib/auth-context';
import { useAnnouncer } from '../lib/live-region';
import { BigButton } from '../components/BigButton';
import { StatusCard } from '../components/StatusCard';
import {
  ARRIVAL_MODE_OPTIONS,
  GUIDED_CAPTURE_STEPS,
  MAX_RECORDING_SECONDS,
  TARGET_VIDEO_BITS_PER_SECOND,
  createCustomPlaceId,
  createMediaRecorderWithBitrate,
  describeCameraError,
  extensionForMimeType,
  formatFileSize,
  formatMmSs,
  pickSupportedAudioMimeType,
  pickSupportedVideoMimeType,
  probeVideoDurationSeconds,
} from './mediaUtils';

interface CapturedClip {
  blob: Blob;
  name: string;
  url: string;
  source: 'camera' | 'upload';
  durationSeconds: number | null;
}

interface VoiceClip {
  blob: Blob;
  name: string;
  url: string;
  durationSeconds: number;
}

type SubmissionState =
  | { phase: 'idle' }
  | { phase: 'uploading' }
  | { phase: 'analyzing'; auditId: string; stage: string }
  | { phase: 'failed'; auditId?: string; message: string };

const POLL_INTERVAL_MS = 2000;

export function CapturePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { announce } = useAnnouncer();
  const { user, openAuthModal } = useAuth();

  // Place & entrance fields
  const initialPlaceId = searchParams.get('placeId') ?? '';
  const initialPlaceName = searchParams.get('placeName') ?? '';
  const initialAddress = searchParams.get('address') ?? '';
  const [placeQuery, setPlaceQuery] = useState(initialPlaceName);
  const [places, setPlaces] = useState<Place[]>([]);
  const [placesLoading, setPlacesLoading] = useState(false);
  const [selectedPlace, setSelectedPlace] = useState<{
    placeId: string;
    name: string;
    formattedAddress?: string;
  } | null>(
    initialPlaceId && initialPlaceName
      ? {
          placeId: initialPlaceId,
          name: initialPlaceName,
          ...(initialAddress ? { formattedAddress: initialAddress } : {}),
        }
      : null,
  );
  const [useCustomPlace, setUseCustomPlace] = useState(false);
  const [customPlaceName, setCustomPlaceName] = useState('');
  const [customAddress, setCustomAddress] = useState('');
  const [entranceLabel, setEntranceLabel] = useState('');
  const [dropOffLandmark, setDropOffLandmark] = useState('');
  const [arrivalMode, setArrivalMode] = useState<ArrivalMode>('auto');

  // Camera & recording
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(MAX_RECORDING_SECONDS);
  const [checklistExpanded, setChecklistExpanded] = useState(true);
  const [capturedClip, setCapturedClip] = useState<CapturedClip | null>(null);
  const [uploadWarning, setUploadWarning] = useState<string | null>(null);

  // Optional note: voice OR text
  const [noteMode, setNoteMode] = useState<'voice' | 'text'>('voice');
  const [voiceNoteText, setVoiceNoteText] = useState('');
  const [voiceRecording, setVoiceRecording] = useState(false);
  const [voiceSeconds, setVoiceSeconds] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceClip, setVoiceClip] = useState<VoiceClip | null>(null);

  // Privacy & validation
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submission, setSubmission] = useState<SubmissionState>({ phase: 'idle' });

  // Refs for cleanup
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const videoRecorderRef = useRef<MediaRecorder | null>(null);
  const videoChunksRef = useRef<BlobPart[]>([]);
  const countdownTimerRef = useRef<number | null>(null);
  const recordingStartRef = useRef<number>(0);

  const audioStreamRef = useRef<MediaStream | null>(null);
  const audioRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<BlobPart[]>([]);
  const audioTimerRef = useRef<number | null>(null);
  const audioStartRef = useRef<number>(0);

  const pollTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);
  const lastStageRef = useRef('');

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  const clearCountdownTimer = useCallback(() => {
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
  }, []);

  const stopAudioStream = useCallback(() => {
    if (audioStreamRef.current) {
      for (const track of audioStreamRef.current.getTracks()) {
        track.stop();
      }
      audioStreamRef.current = null;
    }
    if (audioTimerRef.current !== null) {
      window.clearInterval(audioTimerRef.current);
      audioTimerRef.current = null;
    }
  }, []);

  const clearPollTimer = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  // Revoke object URLs safely
  const capturedUrlRef = useRef<string | null>(null);
  const voiceUrlRef = useRef<string | null>(null);
  useEffect(() => {
    capturedUrlRef.current = capturedClip?.url ?? null;
  }, [capturedClip]);
  useEffect(() => {
    voiceUrlRef.current = voiceClip?.url ?? null;
  }, [voiceClip]);

  // Global unmount cleanup
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearCountdownTimer();
      clearPollTimer();
      if (videoRecorderRef.current && videoRecorderRef.current.state !== 'inactive') {
        try {
          videoRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (audioRecorderRef.current && audioRecorderRef.current.state !== 'inactive') {
        try {
          audioRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      stopCameraStream();
      stopAudioStream();
      if (capturedUrlRef.current) URL.revokeObjectURL(capturedUrlRef.current);
      if (voiceUrlRef.current) URL.revokeObjectURL(voiceUrlRef.current);
    };
  }, [clearCountdownTimer, clearPollTimer, stopAudioStream, stopCameraStream]);

  // Attach MediaStream once <video> mounts
  useEffect(() => {
    if (cameraActive && liveVideoRef.current && streamRef.current) {
      liveVideoRef.current.srcObject = streamRef.current;
      void liveVideoRef.current.play().catch(() => undefined);
    }
  }, [cameraActive]);

  // Debounced place search
  useEffect(() => {
    if (useCustomPlace) return;
    let active = true;
    const handle = window.setTimeout(() => {
      setPlacesLoading(true);
      searchPlaces(placeQuery)
        .then((res) => {
          if (active) setPlaces(res.places);
        })
        .catch(() => {
          if (active) setPlaces([]);
        })
        .finally(() => {
          if (active) setPlacesLoading(false);
        });
    }, 200);
    return () => {
      active = false;
      window.clearTimeout(handle);
    };
  }, [placeQuery, useCustomPlace]);

  const replaceCapturedClip = useCallback((next: CapturedClip | null) => {
    setCapturedClip((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url);
      return next;
    });
  }, []);

  const replaceVoiceClip = useCallback((next: VoiceClip | null) => {
    setVoiceClip((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url);
      return next;
    });
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    setUploadWarning(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      const msg =
        'Camera preview is not available in this browser or context. Use the video upload option below instead.';
      setCameraError(msg);
      announce(msg, 'assertive');
      return;
    }

    setCameraStarting(true);
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: true,
        });
      } catch (audioAttemptError) {
        if (
          audioAttemptError instanceof DOMException &&
          (audioAttemptError.name === 'NotFoundError' ||
            audioAttemptError.name === 'NotAllowedError' ||
            audioAttemptError.name === 'OverconstrainedError')
        ) {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          });
        } else {
          throw audioAttemptError;
        }
      }

      if (!mountedRef.current) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }

      streamRef.current = stream;
      setCameraActive(true);
      announce('Camera preview ready. Follow the 4-step checklist and tap Start recording.');
    } catch (err) {
      const message = describeCameraError(err);
      setCameraError(message);
      announce(message, 'assertive');
    } finally {
      if (mountedRef.current) setCameraStarting(false);
    }
  }, [announce]);

  const stopVideoRecording = useCallback(() => {
    clearCountdownTimer();
    if (videoRecorderRef.current && videoRecorderRef.current.state !== 'inactive') {
      try {
        videoRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    setIsRecording(false);
  }, [clearCountdownTimer]);

  const startVideoRecording = useCallback(() => {
    const stream = streamRef.current;
    if (!stream) return;
    if (typeof MediaRecorder === 'undefined') {
      const msg = 'Video recording is not supported in this browser. Upload a video file instead.';
      setCameraError(msg);
      announce(msg, 'assertive');
      return;
    }

    setFormError(null);
    setUploadWarning(null);
    videoChunksRef.current = [];
    const mimeType = pickSupportedVideoMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = createMediaRecorderWithBitrate(stream, mimeType, TARGET_VIDEO_BITS_PER_SECOND);
    } catch (err) {
      const msg = describeCameraError(err);
      setCameraError(msg);
      announce(msg, 'assertive');
      return;
    }

    recorder.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0) {
        videoChunksRef.current.push(event.data);
      }
    };

    recorder.onstop = () => {
      clearCountdownTimer();
      const elapsedSeconds = Math.min(
        MAX_RECORDING_SECONDS,
        Math.max(1, Math.round((Date.now() - recordingStartRef.current) / 1000)),
      );
      const actualMime = recorder.mimeType || mimeType || 'video/webm';
      const blob = new Blob(videoChunksRef.current, { type: actualMime });
      videoChunksRef.current = [];
      videoRecorderRef.current = null;

      if (!mountedRef.current) return;

      if (blob.size === 0) {
        setCameraError('Recording was empty. Please try again or upload a video file.');
        setIsRecording(false);
        return;
      }

      const ext = extensionForMimeType(actualMime, 'webm');
      const url = URL.createObjectURL(blob);
      replaceCapturedClip({
        blob,
        name: `route-${Date.now()}.${ext}`,
        url,
        source: 'camera',
        durationSeconds: elapsedSeconds,
      });
      setIsRecording(false);
      stopCameraStream();
      announce(`Recording saved (${formatMmSs(elapsedSeconds)}). Preview ready before upload.`);
    };

    videoRecorderRef.current = recorder;
    recordingStartRef.current = Date.now();
    setRemainingSeconds(MAX_RECORDING_SECONDS);
    setIsRecording(true);
    recorder.start(1000);
    announce(`Recording started. Maximum ${MAX_RECORDING_SECONDS} seconds.`);

    let announced30 = false;
    let announced10 = false;
    countdownTimerRef.current = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - recordingStartRef.current) / 1000);
      const left = Math.max(0, MAX_RECORDING_SECONDS - elapsed);
      setRemainingSeconds(left);
      if (left <= 30 && !announced30 && left > 10) {
        announced30 = true;
        announce('30 seconds remaining. Start heading toward the entrance door.');
      }
      if (left <= 10 && !announced10 && left > 0) {
        announced10 = true;
        announce('10 seconds remaining. Show the entrance door and any ramp sign.');
      }
      if (left === 0) {
        announce('90 second limit reached. Stopping recording.');
        stopVideoRecording();
      }
    }, 250);
  }, [announce, clearCountdownTimer, replaceCapturedClip, stopCameraStream, stopVideoRecording]);

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setFormError(null);
    setUploadWarning(null);
    stopCameraStream();

    const url = URL.createObjectURL(file);
    const duration = await probeVideoDurationSeconds(file);
    if (!mountedRef.current) {
      URL.revokeObjectURL(url);
      return;
    }

    if (duration !== null && duration > MAX_RECORDING_SECONDS + 1) {
      setUploadWarning(
        `This clip is ${formatMmSs(duration)} long. AccessPulse audits work best at 90 seconds or less — longer videos may be rejected by the server.`,
      );
    }

    replaceCapturedClip({
      blob: file,
      name: file.name || `route-${Date.now()}.mp4`,
      url,
      source: 'upload',
      durationSeconds: duration,
    });
    announce(
      `Video selected: ${file.name}${duration ? `, duration ${formatMmSs(duration)}` : ''}.`,
    );
    event.target.value = '';
  };

  const stopVoiceRecording = useCallback(() => {
    if (audioRecorderRef.current && audioRecorderRef.current.state !== 'inactive') {
      try {
        audioRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    setVoiceRecording(false);
  }, []);

  const startVoiceRecording = useCallback(async () => {
    setVoiceError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      const msg = 'Voice note recording is unavailable here. Switch to "Type a note" instead.';
      setVoiceError(msg);
      announce(msg, 'assertive');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }

      audioStreamRef.current = stream;
      audioChunksRef.current = [];
      const mimeType = pickSupportedAudioMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        const elapsed = Math.max(1, Math.round((Date.now() - audioStartRef.current) / 1000));
        const actualMime = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: actualMime });
        audioChunksRef.current = [];
        audioRecorderRef.current = null;
        stopAudioStream();

        if (!mountedRef.current) return;
        if (blob.size === 0) {
          setVoiceError('Voice note was empty. Try again or type a note.');
          setVoiceRecording(false);
          return;
        }
        const ext = extensionForMimeType(actualMime, 'webm');
        const url = URL.createObjectURL(blob);
        replaceVoiceClip({
          blob,
          name: `voice-note-${Date.now()}.${ext}`,
          url,
          durationSeconds: elapsed,
        });
        setVoiceRecording(false);
        announce(`Voice note saved (${formatMmSs(elapsed)}).`);
      };

      audioRecorderRef.current = recorder;
      audioStartRef.current = Date.now();
      setVoiceSeconds(0);
      setVoiceRecording(true);
      recorder.start();
      announce('Recording optional voice note.');

      audioTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - audioStartRef.current) / 1000);
        setVoiceSeconds(elapsed);
        if (elapsed >= 60) {
          stopVoiceRecording();
        }
      }, 250);
    } catch {
      const msg = 'Could not access microphone for a voice note. You can type a note instead.';
      setVoiceError(msg);
      announce(msg, 'assertive');
    }
  }, [announce, replaceVoiceClip, stopAudioStream, stopVoiceRecording]);

  const pollAuditStatus = useCallback(
    (auditId: string) => {
      clearPollTimer();
      const runPoll = async () => {
        try {
          const res = await getAudit(auditId);
          if (!mountedRef.current) return;

          if (res.audit.status === 'draft') {
            announce('Analysis complete. Opening review cards.');
            navigate(`/review/${auditId}`);
            return;
          }
          if (res.audit.status === 'confirmed') {
            announce('Audit is already confirmed. Opening review summary.');
            navigate(`/review/${auditId}`);
            return;
          }
          if (res.audit.status === 'failed') {
            const message =
              res.audit.errorMessage ||
              'Video analysis failed. Please retry or upload a clearer clip.';
            setSubmission({ phase: 'failed', auditId, message });
            announce(message, 'assertive');
            return;
          }

          const stage = res.progressStage || res.audit.progressStage || 'Analyzing route video…';
          setSubmission({ phase: 'analyzing', auditId, stage });
          if (stage !== lastStageRef.current) {
            lastStageRef.current = stage;
            announce(stage);
          }

          pollTimerRef.current = window.setTimeout(() => {
            void runPoll();
          }, POLL_INTERVAL_MS);
        } catch (err) {
          if (!mountedRef.current) return;
          const message =
            err instanceof Error ? err.message : 'Unable to check analysis progress right now.';
          setSubmission({ phase: 'failed', auditId, message });
          announce(message, 'assertive');
        }
      };

      void runPoll();
    },
    [announce, clearPollTimer, navigate],
  );

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    if (!user) {
      const msg = 'Please sign in as a contributor before uploading an entrance audit.';
      setFormError(msg);
      announce(msg, 'assertive');
      openAuthModal();
      return;
    }

    const placeName = useCustomPlace ? customPlaceName.trim() : selectedPlace?.name.trim() ?? '';
    const placeId = useCustomPlace
      ? createCustomPlaceId(placeName)
      : selectedPlace?.placeId ?? '';
    const formattedAddress = useCustomPlace
      ? customAddress.trim()
      : selectedPlace?.formattedAddress?.trim() ?? '';

    if (!placeName || !placeId) {
      const msg = useCustomPlace
        ? 'Enter a custom place name before submitting.'
        : 'Pick a place from the search list, or choose "Custom place".';
      setFormError(msg);
      announce(msg, 'assertive');
      return;
    }

    if (!entranceLabel.trim()) {
      const msg = 'Enter an entrance label (for example, "Main Gate" or "East OPD Ramp").';
      setFormError(msg);
      announce(msg, 'assertive');
      return;
    }

    if (!capturedClip) {
      const msg = 'Record a route video or upload a video file before submitting.';
      setFormError(msg);
      announce(msg, 'assertive');
      return;
    }

    if (!privacyAccepted) {
      const msg = 'Please review and confirm the privacy disclosure before uploading.';
      setFormError(msg);
      announce(msg, 'assertive');
      return;
    }

    const formData = new FormData();
    formData.append('video', capturedClip.blob, capturedClip.name);
    formData.append('placeId', placeId);
    formData.append('placeName', placeName);
    if (formattedAddress) formData.append('formattedAddress', formattedAddress);
    formData.append('entranceLabel', entranceLabel.trim());
    if (dropOffLandmark.trim()) {
      formData.append('dropOffLandmark', dropOffLandmark.trim());
    }
    formData.append('arrivalMode', arrivalMode);

    if (noteMode === 'voice' && voiceClip) {
      formData.append('voiceNote', voiceClip.blob, voiceClip.name);
    } else if (noteMode === 'text' && voiceNoteText.trim()) {
      formData.append('voiceNoteText', voiceNoteText.trim());
    }

    setSubmission({ phase: 'uploading' });
    lastStageRef.current = '';
    announce('Uploading route video for accessibility analysis.');

    try {
      const res = await createAudit(formData);
      if (!mountedRef.current) return;
      const initialStage = 'Video uploaded. Preparing AI analysis…';
      setSubmission({ phase: 'analyzing', auditId: res.auditId, stage: initialStage });
      lastStageRef.current = initialStage;
      announce(initialStage);
      pollAuditStatus(res.auditId);
    } catch (err) {
      if (!mountedRef.current) return;
      const message =
        err instanceof Error
          ? err.message
          : 'Upload failed. Please check your connection and retry.';
      setSubmission({ phase: 'failed', message });
      announce(message, 'assertive');
    }
  };

  const elapsedPct = Math.round(
    ((MAX_RECORDING_SECONDS - remainingSeconds) / MAX_RECORDING_SECONDS) * 100,
  );

  // Luminous AI Analysis Progress View
  if (submission.phase === 'uploading' || submission.phase === 'analyzing') {
    const stageText =
      submission.phase === 'uploading'
        ? 'Uploading video and contributor note…'
        : submission.stage;
    return (
      <div className="mx-auto max-w-2xl space-y-6 py-8">
        <h1 className="text-center text-3xl font-extrabold tracking-tight text-[var(--ap-text)]">
          Analyzing Route Video
        </h1>
        <section
          role="status"
          aria-live="polite"
          className="ap-card relative overflow-hidden p-8 text-center shadow-[var(--ap-shadow-md)] space-y-5"
        >
          <div className="relative mx-auto flex h-24 w-24 items-center justify-center">
            <div aria-hidden="true" className="ap-orb-halo absolute inset-0 rounded-full" />
            <span className="relative z-10 flex h-16 w-16 items-center justify-center rounded-full bg-[var(--ap-primary)] text-[var(--ap-primary-fg)] shadow-md">
              <Loader2 className="h-8 w-8 animate-spin" aria-hidden="true" />
            </span>
          </div>

          <div className="space-y-2">
            <h2 className="text-xl font-bold text-[var(--ap-text)]">{stageText}</h2>
            <p className="mx-auto max-w-md text-sm leading-relaxed text-[var(--ap-text-secondary)] sm:text-base">
              Gemini is scanning steps, ramps, kerbs, surface condition, drains, lighting, and entrance doors at 2 FPS and extracting timestamped evidence frames.
            </p>
          </div>

          {submission.phase === 'analyzing' && (
            <p className="inline-block rounded-full bg-[var(--ap-surface-muted)] px-3 py-1 font-mono text-xs font-semibold text-[var(--ap-text-muted)]">
              Audit ID: {submission.auditId}
            </p>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-8">
      <header className="space-y-2">
        <p className="inline-flex items-center gap-1.5 rounded-full border border-[var(--ap-primary)]/20 bg-[var(--ap-primary-soft)] px-3 py-1 text-xs font-bold text-[var(--ap-primary)]">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Gemini Video Analysis · 2 FPS Ground Truth</span>
        </p>
        <h1 className="text-2xl font-extrabold tracking-tight text-[var(--ap-text)] sm:text-3xl lg:text-4xl">
          Guided Route Capture
        </h1>
        <p className="max-w-2xl text-sm text-[var(--ap-text-secondary)] sm:text-base">
          Film a 60–90 second walk from the drop-off point to the entrance door so travellers get timestamped, profile-specific proof.
        </p>
      </header>

      {submission.phase === 'failed' && (
        <div role="alert">
          <StatusCard
            tone="error"
            title="Analysis could not finish"
            description={submission.message}
            action={
              <div className="flex flex-wrap justify-center gap-2.5">
                {submission.auditId && (
                  <BigButton
                    variant="secondary"
                    icon={<RefreshCw className="h-4 w-4" />}
                    onClick={() => {
                      setSubmission({
                        phase: 'analyzing',
                        auditId: submission.auditId!,
                        stage: 'Retrying status check…',
                      });
                      pollAuditStatus(submission.auditId!);
                    }}
                  >
                    Retry check
                  </BigButton>
                )}
                <BigButton variant="primary" onClick={() => setSubmission({ phase: 'idle' })}>
                  Back to studio
                </BigButton>
              </div>
            }
          />
        </div>
      )}

      <form
        onSubmit={(e) => void handleSubmit(e)}
        noValidate
        className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-8"
      >
        {/* Left Column: Prominent Camera Viewfinder, Visual 4-Step Guide & Voice Note */}
        <div className="space-y-5 lg:col-span-7">
          {/* Prominent Viewfinder & Video Stage */}
          <section
            aria-labelledby="video-section-heading"
            className="overflow-hidden rounded-3xl border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] shadow-[var(--ap-shadow-md)]"
          >
            {/* Dark Studio Status Strip */}
            <div className="flex items-center justify-between gap-2 bg-slate-900 px-4 py-3 text-xs font-semibold text-slate-200">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`h-2.5 w-2.5 rounded-full ${
                    isRecording
                      ? 'animate-pulse bg-red-500'
                      : capturedClip || cameraActive
                        ? 'bg-emerald-400'
                        : 'bg-teal-400'
                  }`}
                />
                <h2 id="video-section-heading" className="text-xs font-bold uppercase tracking-wider text-white">
                  Route Viewfinder
                </h2>
              </div>
              <span className="rounded-full bg-white/10 px-2.5 py-0.5 font-mono text-xs font-bold tabular-nums text-white">
                {isRecording
                  ? `REC · ${formatMmSs(remainingSeconds)}`
                  : capturedClip?.durationSeconds != null
                    ? formatMmSs(capturedClip.durationSeconds)
                    : `720p · Max ${formatMmSs(MAX_RECORDING_SECONDS)}`}
              </span>
            </div>

            {cameraError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 border-b border-[var(--ap-help-border)]/40 bg-[var(--ap-help-bg)] px-4 py-3 text-sm font-medium text-[var(--ap-help-text)]"
              >
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <span>{cameraError}</span>
              </div>
            )}

            {capturedClip ? (
              <div className="bg-slate-950">
                <video
                  src={capturedClip.url}
                  controls
                  playsInline
                  className="aspect-video w-full bg-black object-contain"
                  aria-label="Preview of your recorded or selected route video"
                />
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-slate-900 px-4 py-3 text-sm text-slate-200">
                  <span className="truncate font-medium">
                    {capturedClip.source === 'camera' ? 'Recorded route clip' : capturedClip.name}
                    {capturedClip.durationSeconds !== null
                      ? ` · ${formatMmSs(capturedClip.durationSeconds)}`
                      : ''}
                    {` · ${formatFileSize(capturedClip.blob.size)}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      replaceCapturedClip(null);
                      setUploadWarning(null);
                      announce('Video removed. Record again or choose another file.');
                    }}
                    className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-white/25 bg-slate-800 px-4 text-xs font-bold text-white transition-colors hover:bg-slate-700"
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    <span>Retake / Remove</span>
                  </button>
                </div>
                {uploadWarning && (
                  <p
                    role="alert"
                    className="border-t border-[var(--ap-help-border)]/40 bg-[var(--ap-help-bg)] px-4 py-3 text-sm font-medium text-[var(--ap-help-text)]"
                  >
                    {uploadWarning}
                  </p>
                )}
              </div>
            ) : cameraActive ? (
              <div className="bg-slate-950 p-3 sm:p-4 space-y-3">
                <div className="relative overflow-hidden rounded-2xl bg-black">
                  <video
                    ref={liveVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className="aspect-video w-full object-cover"
                    aria-label="Live camera preview"
                  />

                  {/* Non-blocking HUD cue overlay (uses <ul> so main <ol> stays unique) */}
                  <div className="absolute left-3 right-3 top-3">
                    <button
                      type="button"
                      aria-expanded={checklistExpanded}
                      onClick={() => setChecklistExpanded((prev) => !prev)}
                      className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full bg-slate-950/80 px-4 text-xs font-bold text-white backdrop-blur-md"
                    >
                      <span>Shot guide</span>
                      {checklistExpanded ? (
                        <ChevronUp className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                    {checklistExpanded && (
                      <ul className="mt-2 grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-950/80 p-3 text-xs font-medium text-white backdrop-blur-md">
                        {GUIDED_CAPTURE_STEPS.map((s) => (
                          <li key={s.step}>
                            {s.step}. {s.shortLabel}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                {isRecording && (
                  <div
                    role="progressbar"
                    aria-label="Recording time elapsed"
                    aria-valuemin={0}
                    aria-valuemax={MAX_RECORDING_SECONDS}
                    aria-valuenow={MAX_RECORDING_SECONDS - remainingSeconds}
                    className="h-2 w-full overflow-hidden rounded-full bg-slate-800"
                  >
                    <div
                      className="h-full bg-red-500 transition-all"
                      style={{ width: `${elapsedPct}%` }}
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {!isRecording ? (
                    <BigButton
                      variant="danger"
                      icon={<Video className="h-5 w-5" />}
                      onClick={startVideoRecording}
                      fullWidth
                    >
                      Start recording
                    </BigButton>
                  ) : (
                    <BigButton
                      variant="danger"
                      icon={<Square className="h-5 w-5" />}
                      onClick={stopVideoRecording}
                      fullWidth
                    >
                      Stop &amp; save ({formatMmSs(remainingSeconds)})
                    </BigButton>
                  )}
                  <button
                    type="button"
                    disabled={isRecording}
                    onClick={stopCameraStream}
                    className="inline-flex min-h-[52px] w-full items-center justify-center rounded-full border border-white/25 bg-slate-900 px-5 text-sm font-bold text-white transition-colors hover:bg-slate-800 disabled:opacity-45"
                  >
                    Close camera
                  </button>
                </div>
              </div>
            ) : (
              /* Idle Viewfinder Stage */
              <div
                className="relative flex aspect-video min-h-[250px] flex-col items-center justify-center gap-4 px-6 py-8 text-center text-white"
                style={{
                  background:
                    'radial-gradient(circle at 50% 35%, rgba(20, 184, 166, 0.24), rgba(15, 23, 42, 0.98) 72%)',
                }}
              >
                {/* Subtle camera frame corners */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-5 top-5 h-6 w-6 rounded-tl-lg border-l-2 border-t-2 border-teal-400/50"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute right-5 top-5 h-6 w-6 rounded-tr-lg border-r-2 border-t-2 border-teal-400/50"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute bottom-5 left-5 h-6 w-6 rounded-bl-lg border-b-2 border-l-2 border-teal-400/50"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute bottom-5 right-5 h-6 w-6 rounded-br-lg border-b-2 border-r-2 border-teal-400/50"
                />

                <span
                  aria-hidden="true"
                  className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/10 text-teal-300 ring-1 ring-white/15"
                >
                  <Camera className="h-7 w-7" />
                </span>
                <div className="max-w-sm space-y-1">
                  <p className="text-lg font-bold text-white">Film from drop-off to entrance</p>
                  <p className="text-xs leading-relaxed text-slate-300 sm:text-sm">
                    Hold your phone steady at chest height and walk naturally toward the gate.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={cameraStarting}
                  onClick={() => void startCamera()}
                  className="inline-flex min-h-[52px] items-center justify-center gap-2.5 rounded-full bg-white px-6 py-3 text-sm font-extrabold text-slate-950 shadow-lg transition-transform hover:bg-slate-100 active:scale-[0.98] disabled:opacity-50 sm:text-base"
                >
                  <Camera className="h-5 w-5 text-teal-700" aria-hidden="true" />
                  <span>{cameraStarting ? 'Opening camera…' : 'Open camera (720p)'}</span>
                </button>
              </div>
            )}

            {/* Integrated Video File Upload Bar */}
            <div className="flex flex-col gap-2.5 border-t border-[var(--ap-border)] bg-[var(--ap-surface)] p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-0.5">
                <label
                  htmlFor="video-upload-input"
                  className="flex items-center gap-1.5 text-sm font-bold text-[var(--ap-text)]"
                >
                  <Upload className="h-4 w-4 text-[var(--ap-primary)]" aria-hidden="true" />
                  <span>Or upload a recorded video clip</span>
                </label>
                <p className="text-xs text-[var(--ap-text-muted)]">
                  MP4 or WebM up to 90 seconds (~1.5 Mbps recommended).
                </p>
              </div>
              <input
                ref={fileInputRef}
                id="video-upload-input"
                type="file"
                accept="video/*"
                onChange={(e) => void handleFileChange(e)}
                className="block min-h-[48px] w-full cursor-pointer rounded-full border border-dashed border-[var(--ap-border-strong)] bg-[var(--ap-surface-muted)]/60 px-3 py-2 text-xs text-[var(--ap-text)] file:mr-3 file:min-h-[34px] file:cursor-pointer file:rounded-full file:border-0 file:bg-[var(--ap-primary)] file:px-3.5 file:py-1.5 file:text-xs file:font-bold file:text-[var(--ap-primary-fg)] sm:w-auto"
              />
            </div>
          </section>

          {/* Visually Engaging 4-Step Capture Checklist */}
          <section aria-labelledby="checklist-heading" className="ap-card space-y-4 p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 id="checklist-heading" className="text-base font-bold text-[var(--ap-text)] sm:text-lg">
                4-Step Route Checklist
              </h2>
              <span className="rounded-full bg-[var(--ap-primary-soft)] px-3 py-0.5 text-xs font-bold text-[var(--ap-primary)]">
                60–90s walk
              </span>
            </div>
            <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {GUIDED_CAPTURE_STEPS.map((item) => (
                <li
                  key={item.step}
                  className="flex items-start gap-3 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/50 p-3.5"
                >
                  <span
                    aria-hidden="true"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--ap-primary)] text-xs font-extrabold text-[var(--ap-primary-fg)]"
                  >
                    {item.step}
                  </span>
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-bold leading-snug text-[var(--ap-text)]">
                      {item.shortLabel}
                    </p>
                    <p className="text-xs leading-relaxed text-[var(--ap-text-secondary)]">
                      {item.detail}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          {/* Compact Contributor Voice / Text Note */}
          <section aria-labelledby="note-section-heading" className="ap-card space-y-3.5 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="note-section-heading" className="text-base font-bold text-[var(--ap-text)]">
                Contributor note <span className="font-normal text-[var(--ap-text-muted)]">(optional)</span>
              </h2>
              <div className="inline-flex rounded-full border border-[var(--ap-border)] bg-[var(--ap-surface-muted)] p-1">
                <button
                  type="button"
                  aria-pressed={noteMode === 'voice'}
                  onClick={() => setNoteMode('voice')}
                  className={`inline-flex min-h-[48px] items-center gap-1.5 rounded-full px-3.5 text-xs font-bold transition-colors ${
                    noteMode === 'voice'
                      ? 'bg-[var(--ap-primary)] text-[var(--ap-primary-fg)] shadow-xs'
                      : 'text-[var(--ap-text-secondary)] hover:text-[var(--ap-text)]'
                  }`}
                >
                  <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Voice note</span>
                </button>
                <button
                  type="button"
                  aria-pressed={noteMode === 'text'}
                  onClick={() => {
                    if (voiceRecording) stopVoiceRecording();
                    setNoteMode('text');
                  }}
                  className={`inline-flex min-h-[48px] items-center gap-1.5 rounded-full px-3.5 text-xs font-bold transition-colors ${
                    noteMode === 'text'
                      ? 'bg-[var(--ap-primary)] text-[var(--ap-primary-fg)] shadow-xs'
                      : 'text-[var(--ap-text-secondary)] hover:text-[var(--ap-text)]'
                  }`}
                >
                  <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Type note</span>
                </button>
              </div>
            </div>

            {noteMode === 'voice' ? (
              <div className="space-y-2.5">
                {voiceError && (
                  <p
                    role="alert"
                    className="rounded-2xl border border-[var(--ap-help-border)]/40 bg-[var(--ap-help-bg)] p-3 text-xs font-medium text-[var(--ap-help-text)]"
                  >
                    {voiceError}
                  </p>
                )}
                {voiceClip ? (
                  <div className="space-y-2">
                    <audio
                      src={voiceClip.url}
                      controls
                      className="w-full"
                      aria-label="Recorded voice note"
                    />
                    <div className="flex items-center justify-between text-xs text-[var(--ap-text-muted)]">
                      <span className="font-semibold tabular-nums">
                        Saved ({formatMmSs(voiceClip.durationSeconds)})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          replaceVoiceClip(null);
                          announce('Voice note deleted.');
                        }}
                        className="inline-flex min-h-[48px] items-center gap-1.5 px-3 font-bold text-[var(--ap-not-usable-text)]"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                        <span>Remove note</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <BigButton
                    variant={voiceRecording ? 'danger' : 'secondary'}
                    icon={voiceRecording ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4 text-[var(--ap-primary)]" />}
                    onClick={() => {
                      if (voiceRecording) stopVoiceRecording();
                      else void startVoiceRecording();
                    }}
                    fullWidth
                  >
                    {voiceRecording
                      ? `Stop voice note (${formatMmSs(voiceSeconds)})`
                      : 'Record voice note (up to 60s)'}
                  </BigButton>
                )}
              </div>
            ) : (
              <div>
                <label htmlFor="typed-note-input" className="mb-1.5 block text-xs font-semibold text-[var(--ap-text-secondary)]">
                  Gate hours, alternate ramp directions, or guard instructions
                </label>
                <textarea
                  id="typed-note-input"
                  rows={3}
                  value={voiceNoteText}
                  onChange={(e) => setVoiceNoteText(e.target.value)}
                  placeholder="e.g., Guard mentioned Gate 2 ramp stays open until 8 PM."
                  className="w-full rounded-2xl border border-[var(--ap-border-strong)] bg-[var(--ap-bg)] px-4 py-3 text-sm text-[var(--ap-text)] placeholder:text-[var(--ap-text-muted)] focus:border-[var(--ap-primary)]"
                />
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Destination Context, Privacy Disclosure & Submit */}
        <div className="space-y-5 lg:sticky lg:top-24 lg:col-span-5">
          <fieldset className="ap-card space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <legend className="text-base font-bold text-[var(--ap-text)] sm:text-lg">
                Destination &amp; Gate
              </legend>
              <div className="inline-flex rounded-full border border-[var(--ap-border)] bg-[var(--ap-surface-muted)] p-1">
                <button
                  type="button"
                  aria-pressed={!useCustomPlace}
                  onClick={() => setUseCustomPlace(false)}
                  className={`min-h-[48px] rounded-full px-3.5 text-xs font-bold transition-colors ${
                    !useCustomPlace
                      ? 'bg-[var(--ap-primary)] text-[var(--ap-primary-fg)] shadow-xs'
                      : 'text-[var(--ap-text-secondary)] hover:text-[var(--ap-text)]'
                  }`}
                >
                  Search place
                </button>
                <button
                  type="button"
                  aria-pressed={useCustomPlace}
                  onClick={() => {
                    setUseCustomPlace(true);
                    setSelectedPlace(null);
                  }}
                  className={`min-h-[48px] rounded-full px-3.5 text-xs font-bold transition-colors ${
                    useCustomPlace
                      ? 'bg-[var(--ap-primary)] text-[var(--ap-primary-fg)] shadow-xs'
                      : 'text-[var(--ap-text-secondary)] hover:text-[var(--ap-text)]'
                  }`}
                >
                  Custom place
                </button>
              </div>
            </div>

            {!useCustomPlace ? (
              <div className="space-y-3">
                <div className="relative">
                  <label htmlFor="place-search" className="sr-only">
                    Search place
                  </label>
                  <Search
                    className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ap-text-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    id="place-search"
                    type="search"
                    value={placeQuery}
                    onChange={(e) => setPlaceQuery(e.target.value)}
                    placeholder="Search hospitals, offices, metro…"
                    className="min-h-[48px] w-full rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-bg)] pl-11 pr-4 text-sm text-[var(--ap-text)] placeholder:text-[var(--ap-text-muted)] focus:border-[var(--ap-primary)]"
                  />
                </div>

                {selectedPlace && (
                  <div className="flex items-center justify-between gap-2 rounded-2xl border border-[var(--ap-usable-border)]/50 bg-[var(--ap-usable-bg)] px-3.5 py-2 text-[var(--ap-usable-text)]">
                    <div className="flex min-w-0 items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="truncate text-sm font-bold">{selectedPlace.name}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedPlace(null)}
                      className="min-h-[48px] min-w-[56px] shrink-0 px-2 text-xs font-bold underline"
                    >
                      Change
                    </button>
                  </div>
                )}

                {placesLoading ? (
                  <p role="status" className="px-1 text-xs text-[var(--ap-text-muted)]">
                    Searching places…
                  </p>
                ) : (
                  <ul
                    className="max-h-56 space-y-1.5 overflow-y-auto pr-0.5"
                    aria-label="Matching places"
                  >
                    {places.slice(0, 5).map((place) => {
                      const isSelected = selectedPlace?.placeId === place.placeId;
                      return (
                        <li key={place.placeId}>
                          <button
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => {
                              setSelectedPlace({
                                placeId: place.placeId,
                                name: place.name,
                                formattedAddress: place.formattedAddress,
                              });
                              announce(`Selected place: ${place.name}`);
                            }}
                            className={`flex min-h-[52px] w-full items-center justify-between gap-2 rounded-2xl border px-3.5 py-2 text-left transition-colors ${
                              isSelected
                                ? 'border-[var(--ap-primary)] bg-[var(--ap-primary-soft)]'
                                : 'border-[var(--ap-border)] bg-[var(--ap-bg)] hover:border-[var(--ap-border-strong)]'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-[var(--ap-text)]">
                                {place.name}
                              </p>
                              <p className="truncate text-xs text-[var(--ap-text-muted)]">
                                {place.formattedAddress}
                              </p>
                            </div>
                            {isSelected && (
                              <Check
                                className="h-4 w-4 shrink-0 text-[var(--ap-primary)]"
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        </li>
                      );
                    })}
                    {places.length === 0 && (
                      <li className="py-1 text-xs text-[var(--ap-text-muted)]">
                        No matching places found. Switch to &ldquo;Custom place&rdquo; above.
                      </li>
                    )}
                  </ul>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="custom-place-name"
                    className="mb-1 block text-xs font-semibold text-[var(--ap-text-secondary)]"
                  >
                    Place name (required)
                  </label>
                  <input
                    id="custom-place-name"
                    type="text"
                    value={customPlaceName}
                    onChange={(e) => setCustomPlaceName(e.target.value)}
                    placeholder="e.g., Deenanath Mangeshkar Hospital"
                    className="min-h-[48px] w-full rounded-2xl border border-[var(--ap-border-strong)] bg-[var(--ap-bg)] px-4 text-sm text-[var(--ap-text)]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="custom-place-address"
                    className="mb-1 block text-xs font-semibold text-[var(--ap-text-secondary)]"
                  >
                    Address or landmark (optional)
                  </label>
                  <input
                    id="custom-place-address"
                    type="text"
                    value={customAddress}
                    onChange={(e) => setCustomAddress(e.target.value)}
                    placeholder="e.g., Erandwane, Pune"
                    className="min-h-[48px] w-full rounded-2xl border border-[var(--ap-border-strong)] bg-[var(--ap-bg)] px-4 text-sm text-[var(--ap-text)]"
                  />
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="entrance-label"
                className="mb-1 block text-xs font-semibold text-[var(--ap-text-secondary)]"
              >
                Entrance / gate name (required)
              </label>
              <input
                id="entrance-label"
                type="text"
                value={entranceLabel}
                onChange={(e) => setEntranceLabel(e.target.value)}
                placeholder="e.g., Main Gate, Gate 2 OPD Ramp"
                className="min-h-[48px] w-full rounded-2xl border border-[var(--ap-border-strong)] bg-[var(--ap-bg)] px-4 text-sm text-[var(--ap-text)] focus:border-[var(--ap-primary)]"
              />
            </div>

            <div>
              <label
                htmlFor="capture-dropoff-landmark"
                className="mb-1 block text-xs font-semibold text-[var(--ap-text-secondary)]"
              >
                Drop-off landmark (optional)
              </label>
              <input
                id="capture-dropoff-landmark"
                type="text"
                value={dropOffLandmark}
                onChange={(e) => setDropOffLandmark(e.target.value)}
                maxLength={200}
                placeholder="e.g., Opposite pharmacy shed beside Gate 2"
                className="min-h-[48px] w-full rounded-2xl border border-[var(--ap-border-strong)] bg-[var(--ap-bg)] px-4 text-sm text-[var(--ap-text)] placeholder:text-[var(--ap-text-muted)] focus:border-[var(--ap-primary)]"
              />
            </div>

            <div className="space-y-1.5">
              <span
                id="arrival-mode-label"
                className="block text-xs font-semibold text-[var(--ap-text-secondary)]"
              >
                Arrival mode
              </span>
              <div
                role="radiogroup"
                aria-labelledby="arrival-mode-label"
                className="flex flex-wrap gap-2"
              >
                {ARRIVAL_MODE_OPTIONS.map((opt) => {
                  const selected = arrivalMode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setArrivalMode(opt.value)}
                      className={`min-h-[48px] min-w-[64px] rounded-full border px-3.5 text-xs font-bold transition-colors ${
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
          </fieldset>

          {/* Privacy Disclosure & Submit Card */}
          <section aria-labelledby="privacy-heading" className="ap-card space-y-4 p-5">
            <div className="space-y-2">
              <h2
                id="privacy-heading"
                className="flex items-center gap-2 text-sm font-bold text-[var(--ap-text)]"
              >
                <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--ap-primary)]" aria-hidden="true" />
                <span>Privacy &amp; AI processing notice</span>
              </h2>
              <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-[var(--ap-text-secondary)]">
                <li>Avoid close-ups of bystanders&rsquo; faces and vehicle number plates.</li>
                <li>
                  Clips are analyzed by Google Gemini to detect route barriers and extract still evidence frames.
                </li>
                <li>Only film public building approaches and entrances.</li>
              </ul>
            </div>

            <label className="flex min-h-[54px] cursor-pointer items-center justify-between gap-3 rounded-2xl border border-[var(--ap-border-strong)] bg-[var(--ap-bg)] px-4 py-2.5 transition-colors hover:border-[var(--ap-primary)]">
              <span className="text-xs font-semibold leading-snug text-[var(--ap-text)] sm:text-sm">
                I confirm this video shows a public entrance route.
              </span>
              <input
                type="checkbox"
                checked={privacyAccepted}
                onChange={(e) => setPrivacyAccepted(e.target.checked)}
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--ap-focus)] ${
                  privacyAccepted ? 'bg-[var(--ap-primary)]' : 'bg-[var(--ap-border-strong)]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    privacyAccepted ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </span>
            </label>

            {!user && (
              <div className="flex flex-col gap-2.5 rounded-2xl border border-[var(--ap-primary)]/30 bg-[var(--ap-primary-soft)]/60 p-3.5 text-xs text-[var(--ap-text)] sm:flex-row sm:items-center sm:justify-between">
                <p className="font-medium leading-relaxed">
                  Contributor sign-in is required to submit and verify entrance audits.
                </p>
                <button
                  type="button"
                  onClick={openAuthModal}
                  className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--ap-primary)] px-4 text-xs font-bold text-[var(--ap-primary-fg)] hover:bg-[var(--ap-primary-hover)]"
                >
                  <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sign in</span>
                </button>
              </div>
            )}

            {formError && (
              <p
                role="alert"
                className="rounded-2xl border border-[var(--ap-not-usable-border)]/45 bg-[var(--ap-not-usable-bg)] p-3 text-xs font-bold text-[var(--ap-not-usable-text)] sm:text-sm"
              >
                {formError}
              </p>
            )}

            <BigButton
              type="submit"
              variant="primary"
              disabled={!privacyAccepted || !user}
              fullWidth
            >
              Submit for AI review
            </BigButton>
          </section>
        </div>
      </form>
    </div>
  );
}
