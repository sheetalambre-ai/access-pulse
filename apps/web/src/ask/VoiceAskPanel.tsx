import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Mic,
  MicOff,
  Square,
  RotateCcw,
  Radio,
  WifiOff,
  Loader2,
  ArrowUp,
  Volume2,
  Pause,
  Play,
  History,
  AlertCircle,
  MapPin,
  PlayCircle,
  Sparkles,
  Camera,
} from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { useProfile } from '../lib/profile-context';
import { useAccessibility } from '../lib/accessibility-context';
import { useAnnouncer } from '../lib/live-region';
import { CaptionedBanner } from '../components/CaptionedBanner';
import { AskCompanionCard } from '../components/AskCompanionCard';
import { useVoiceSession, speakWithFallback } from '../live';
import { ASK_STRINGS } from './strings';

type SnapshotMimeType = 'image/jpeg' | 'image/png' | 'image/webp';

const MAX_CAMERA_WIDTH = 1024;
const CAMERA_JPEG_QUALITY = 0.82;

function normalizeSnapshotMimeType(raw: string): SnapshotMimeType {
  if (raw === 'image/png') return 'image/png';
  if (raw === 'image/webp') return 'image/webp';
  return 'image/jpeg';
}

function stripDataUrlPrefix(dataUrl: string): string {
  const commaIdx = dataUrl.indexOf(',');
  return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(stripDataUrlPrefix(reader.result));
      } else {
        reject(new Error('Could not read photo data.'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('Could not read photo data.'));
    reader.readAsDataURL(file);
  });
}

async function prepareCameraSnapshot(
  file: File,
): Promise<{ base64: string; mimeType: SnapshotMimeType }> {
  const fallbackMime = normalizeSnapshotMimeType(file.type);
  try {
    let sourceWidth = 0;
    let sourceHeight = 0;
    let drawSource: CanvasImageSource | null = null;
    let cleanup: (() => void) | undefined;

    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(file);
      sourceWidth = bitmap.width;
      sourceHeight = bitmap.height;
      drawSource = bitmap;
      cleanup = () => bitmap.close();
    } else if (typeof Image !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const objectUrl = URL.createObjectURL(file);
      let img: HTMLImageElement;
      try {
        img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Image decode failed'));
          el.src = objectUrl;
        });
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        throw err;
      }
      sourceWidth = img.naturalWidth || img.width;
      sourceHeight = img.naturalHeight || img.height;
      drawSource = img;
      cleanup = () => URL.revokeObjectURL(objectUrl);
    }

    try {
      if (drawSource && sourceWidth > 0 && sourceHeight > 0 && typeof document !== 'undefined') {
        const scale = sourceWidth > MAX_CAMERA_WIDTH ? MAX_CAMERA_WIDTH / sourceWidth : 1;
        const targetWidth = Math.max(1, Math.round(sourceWidth * scale));
        const targetHeight = Math.max(1, Math.round(sourceHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetWidth;
        canvas.height = targetHeight;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(drawSource, 0, 0, targetWidth, targetHeight);
          const dataUrl = canvas.toDataURL('image/jpeg', CAMERA_JPEG_QUALITY);
          if (dataUrl.startsWith('data:image/jpeg;base64,')) {
            return { base64: stripDataUrlPrefix(dataUrl), mimeType: 'image/jpeg' };
          }
        }
      }
    } finally {
      cleanup?.();
    }
  } catch {
    // Fall back cleanly to raw FileReader base64 for synthetic/small test images.
  }

  return {
    base64: await readFileAsBase64(file),
    mimeType: fallbackMime,
  };
}

interface VoiceAskPanelProps {
  placeId?: string;
  compact?: boolean;
  onCitedPlace?: () => void;
}

export function VoiceAskPanel({
  placeId,
  compact = false,
  onCitedPlace,
}: VoiceAskPanelProps) {
  const { language } = useI18n();
  const { profile } = useProfile();
  const { prefs, speechRate, setSpeechRate } = useAccessibility();
  const { announce } = useAnnouncer();
  const copy = ASK_STRINGS[language];

  const [typedQuery, setTypedQuery] = useState('');
  const [cameraBusy, setCameraBusy] = useState(false);
  const [showCaptionOverride, setShowCaptionOverride] = useState(false);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [transcriptLog, setTranscriptLog] = useState<Array<{ id: string; question: string; answer: string }>>([]);
  const lastLoggedAnswerRef = useRef('');
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const session = useVoiceSession({
    language,
    profile,
    ...(placeId ? { placeId } : {}),
  });

  useEffect(() => {
    const answer = session.lastAnswer.trim();
    if (!answer || answer === lastLoggedAnswerRef.current) return;
    lastLoggedAnswerRef.current = answer;
    const question = session.transcript.trim() || 'Voice / camera query';
    setTranscriptLog((prev) => [{ id: `${Date.now()}`, question, answer }, ...prev].slice(0, 12));
  }, [session.lastAnswer, session.transcript]);

  useEffect(() => {
    setShowCaptionOverride(false);
  }, [session.caption]);

  const handleMicPress = async () => {
    await session.toggleTalk();
    if (session.state === 'listening') {
      announce(copy.statusIdle);
    } else if (session.state === 'speaking') {
      announce(copy.stopBtn);
    } else {
      announce(copy.statusListening);
    }
  };

  const handleTextSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const clean = typedQuery.trim();
    if (!clean) return;
    setTypedQuery('');
    await session.sendTextQuery(clean);
  };

  const handleChipClick = async (query: string) => {
    setTypedQuery(query);
    await session.sendTextQuery(query);
  };

  const handleCameraFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setCameraBusy(true);
    announce('Checking photo…');
    try {
      const { base64, mimeType } = await prepareCameraSnapshot(file);
      await session.sendCameraSnapshot(base64, mimeType);
      announce('Photo analysis complete.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not analyze entrance photo.';
      announce(msg, 'assertive');
    } finally {
      setCameraBusy(false);
    }
  };

  const statusLabel =
    session.state === 'connecting'
      ? copy.statusConnecting
      : session.state === 'listening'
        ? copy.statusListening
        : session.state === 'speaking'
          ? copy.statusSpeaking
          : session.state === 'fallback'
            ? copy.statusFallback
            : session.state === 'error'
              ? copy.statusError
              : copy.statusIdle;

  const micLabel =
    session.state === 'connecting'
      ? copy.micConnecting
      : session.state === 'listening'
        ? copy.micListening
        : session.state === 'speaking'
          ? copy.micSpeaking
          : copy.micIdle;

  const chips = placeId ? copy.placeSampleQueries : copy.sampleQueries;
  const StatusIcon =
    session.state === 'connecting'
      ? Loader2
      : session.state === 'error'
        ? AlertCircle
        : session.state === 'speaking'
          ? Volume2
          : session.mode === 'fallback'
            ? WifiOff
            : Radio;

  const isThinking = session.state === 'connecting' || cameraBusy;
  const isBusy = session.state === 'listening' || session.state === 'speaking';
  const showActionRow = isBusy || Boolean(session.lastAnswer);

  const orbSizeClass = compact ? 'h-20 w-20' : 'h-24 w-24 sm:h-[104px] sm:w-[104px]';
  const haloSizeClass = compact ? 'h-32 w-32' : 'h-40 w-40 sm:h-44 sm:w-44';

  const haloStateClass =
    session.state === 'listening' || isThinking
      ? 'ap-orb-halo-listening'
      : session.state === 'speaking'
        ? 'ap-orb-halo-speaking'
        : 'ap-orb-halo';

  const orbSurfaceClass =
    session.state === 'listening'
      ? 'ap-luminous-orb ap-luminous-orb-listening'
      : session.state === 'speaking'
        ? 'ap-luminous-orb ap-luminous-orb-speaking'
        : 'ap-luminous-orb hover:brightness-110';

  const inputId = placeId ? `ask-input-${placeId}` : 'ask-input-home';

  return (
    <div className="space-y-4">
      {/* Conversational Voice Companion Stage */}
      <div className="flex flex-col items-center text-center">
        {/* Status & Hands-free Bar */}
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <div
            role="status"
            aria-live="polite"
            className="inline-flex min-h-[36px] items-center gap-2 rounded-full border border-[var(--ap-border)] bg-[var(--ap-surface)]/90 px-3.5 py-1 text-xs font-semibold text-[var(--ap-text-secondary)] shadow-[var(--ap-shadow-xs)]"
          >
            <StatusIcon
              className={`h-3.5 w-3.5 shrink-0 text-[var(--ap-primary)] ${
                session.state === 'connecting' ? 'motion-safe:animate-spin' : ''
              }`}
              aria-hidden="true"
            />
            <span>{session.mode === 'fallback' ? copy.modeFallback : copy.modeLive}</span>
            <span aria-hidden="true" className="text-[var(--ap-border-strong)]">
              ·
            </span>
            <span className="font-bold text-[var(--ap-text)]">{statusLabel}</span>
          </div>

          {!compact && (
            <button
              type="button"
              role="switch"
              aria-checked={session.handsFree}
              onClick={() => session.setHandsFree(!session.handsFree)}
              className={`inline-flex min-h-[48px] items-center gap-2.5 rounded-full border px-4 py-1.5 text-xs font-semibold transition-colors ${
                session.handsFree
                  ? 'border-[var(--ap-primary)]/40 bg-[var(--ap-primary-soft)] text-[var(--ap-primary)]'
                  : 'border-[var(--ap-border)] bg-[var(--ap-surface)]/90 text-[var(--ap-text-secondary)] hover:border-[var(--ap-border-strong)]'
              }`}
            >
              <span>{copy.handsFreeToggle}</span>
              <span
                aria-hidden="true"
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  session.handsFree ? 'bg-[var(--ap-primary)]' : 'bg-[var(--ap-border-strong)]'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                    session.handsFree ? 'translate-x-4' : 'translate-x-1'
                  }`}
                />
              </span>
            </button>
          )}

          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            data-testid="camera-assist-input"
            className="sr-only"
            aria-label="Take or upload an entrance photo for AI camera assist"
            onChange={(e) => void handleCameraFile(e)}
          />
          <button
            type="button"
            data-testid="camera-assist-btn"
            aria-busy={cameraBusy}
            disabled={cameraBusy}
            onClick={() => cameraInputRef.current?.click()}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[var(--ap-border)] bg-[var(--ap-surface)]/90 px-4 py-1.5 text-xs font-semibold text-[var(--ap-text)] shadow-[var(--ap-shadow-xs)] transition-colors hover:border-[var(--ap-primary)] hover:bg-[var(--ap-primary-soft)] disabled:opacity-60"
          >
            {cameraBusy ? (
              <Loader2
                className="h-4 w-4 shrink-0 text-[var(--ap-primary)] motion-safe:animate-spin"
                aria-hidden="true"
              />
            ) : (
              <Camera className="h-4 w-4 shrink-0 text-[var(--ap-primary)]" aria-hidden="true" />
            )}
            <span>{cameraBusy ? 'Checking photo…' : 'Camera Assist'}</span>
          </button>
        </div>

        {/* Luminous Voice Orb */}
        <div data-testid="tour-voice-orb" className="relative my-2 flex items-center justify-center">
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute rounded-full ${haloSizeClass} ${haloStateClass}`}
          />
          <button
            type="button"
            aria-pressed={session.state === 'listening'}
            aria-busy={isThinking}
            onClick={() => void handleMicPress()}
            className={`relative z-10 flex ${orbSizeClass} flex-col items-center justify-center gap-1.5 rounded-full transition-all duration-200 active:scale-95 motion-reduce:transition-none focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-[var(--ap-focus)] ${orbSurfaceClass}`}
          >
            <span className="sr-only">{micLabel}</span>
            {isThinking ? (
              <Loader2 className="h-8 w-8 motion-safe:animate-spin" aria-hidden="true" />
            ) : session.state === 'listening' ? (
              <>
                <Square className="h-7 w-7 fill-current" aria-hidden="true" />
                <span className="flex h-3 items-end gap-0.5" aria-hidden="true">
                  <span className="ap-eq-bar-1 h-3 w-1 rounded-full bg-white/90" />
                  <span className="ap-eq-bar-2 h-3 w-1 rounded-full bg-white/90" />
                  <span className="ap-eq-bar-3 h-3 w-1 rounded-full bg-white/90" />
                  <span className="ap-eq-bar-4 h-3 w-1 rounded-full bg-white/90" />
                </span>
              </>
            ) : session.state === 'speaking' ? (
              <>
                <MicOff className="h-7 w-7" aria-hidden="true" />
                <span className="flex h-3 items-end gap-0.5" aria-hidden="true">
                  <span className="ap-eq-bar-2 h-3 w-1 rounded-full bg-white/90" />
                  <span className="ap-eq-bar-1 h-3 w-1 rounded-full bg-white/90" />
                  <span className="ap-eq-bar-4 h-3 w-1 rounded-full bg-white/90" />
                  <span className="ap-eq-bar-3 h-3 w-1 rounded-full bg-white/90" />
                </span>
              </>
            ) : (
              <Mic className={compact ? 'h-8 w-8' : 'h-9 w-9'} aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="space-y-0.5">
          <p className="text-sm font-bold text-[var(--ap-text)] sm:text-base" aria-hidden="true">
            {micLabel}
          </p>
          <p className="ap-secondary-detail text-xs text-[var(--ap-text-muted)]">
            {session.mode === 'fallback' ? copy.fallbackHint : copy.bargeInHint}
          </p>
        </div>

        {/* Dedicated Voice-First Quick Controls (speed + Pause/Resume + Replay + Stop + Transcript) */}
        {(prefs.voiceFirstMode || showActionRow) && (
          <div
            data-testid={prefs.voiceFirstMode ? 'voice-first-bar' : undefined}
            className="mt-3 flex flex-wrap items-center justify-center gap-2"
          >
            <button
              type="button"
              data-testid="voice-pause-btn"
              onClick={session.togglePauseSpeech}
              disabled={session.state !== 'speaking'}
              className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-sm font-semibold text-[var(--ap-text)] shadow-[var(--ap-shadow-xs)] transition-colors hover:bg-[var(--ap-surface-muted)] disabled:opacity-45"
            >
              {session.paused ? (
                <>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Resume</span>
                </>
              ) : (
                <>
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Pause</span>
                </>
              )}
            </button>

            <button
              type="button"
              data-testid="voice-stop-btn"
              onClick={session.stopSpeech}
              disabled={!isBusy}
              className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-sm font-semibold text-[var(--ap-text)] shadow-[var(--ap-shadow-xs)] transition-colors hover:bg-[var(--ap-surface-muted)] disabled:opacity-45"
            >
              <Square className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{copy.stopBtn}</span>
            </button>

            <button
              type="button"
              data-testid="voice-replay-btn"
              onClick={() => void session.repeatLast()}
              disabled={!session.lastAnswer}
              className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-sm font-semibold text-[var(--ap-text)] shadow-[var(--ap-shadow-xs)] transition-colors hover:bg-[var(--ap-surface-muted)] disabled:opacity-45"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{copy.repeatBtn}</span>
            </button>

            {prefs.voiceFirstMode && (
              <div
                role="group"
                aria-label="Voice playback speed"
                className="inline-flex items-center gap-1 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] p-1"
              >
                {([0.85, 1.0, 1.25] as const).map((rate) => {
                  const active = Math.abs(speechRate - rate) < 0.05;
                  return (
                    <button
                      key={rate}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setSpeechRate(rate);
                        announce(`Speech speed set to ${rate}x`);
                      }}
                      className={`min-h-[48px] rounded-full px-3 text-xs font-bold transition-colors ${
                        active
                          ? 'bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                          : 'text-[var(--ap-text)] hover:bg-[var(--ap-surface-muted)]'
                      }`}
                    >
                      {rate}×
                    </button>
                  );
                })}
              </div>
            )}

            {(transcriptLog.length > 0 || prefs.showTranscriptHistory) && (
              <button
                type="button"
                data-testid="voice-transcript-toggle"
                aria-expanded={prefs.showTranscriptHistory || transcriptOpen}
                onClick={() => setTranscriptOpen((v) => !v)}
                className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-sm font-semibold text-[var(--ap-text)] hover:border-[var(--ap-primary)]"
              >
                <History className="h-4 w-4 text-[var(--ap-primary)]" aria-hidden="true" />
                <span>Transcript ({transcriptLog.length})</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Sculpted Conversational Omnibar */}
      <form
        data-testid="tour-ask-omnibar"
        onSubmit={(e) => void handleTextSubmit(e)}
        className="ap-omnibar flex items-center gap-2 rounded-full p-1.5 pl-4 sm:pl-5"
      >
        <Sparkles
          className="hidden h-4 w-4 shrink-0 text-[var(--ap-primary)] sm:block"
          aria-hidden="true"
        />
        <label htmlFor={inputId} className="sr-only">
          {copy.typeLabel}
        </label>
        <input
          id={inputId}
          type="text"
          value={typedQuery}
          onChange={(e) => setTypedQuery(e.target.value)}
          placeholder={copy.typePlaceholder}
          className="min-h-[48px] min-w-0 flex-1 bg-transparent pr-1.5 text-sm text-[var(--ap-text)] placeholder:text-[var(--ap-text-muted)] focus:outline-none sm:text-base"
        />
        <button
          type="submit"
          disabled={!typedQuery.trim() || session.state === 'connecting'}
          className="inline-flex min-h-[48px] min-w-[56px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--ap-primary)] px-4 text-sm font-bold text-[var(--ap-primary-fg)] transition-colors hover:bg-[var(--ap-primary-hover)] disabled:bg-[var(--ap-surface-muted)] disabled:text-[var(--ap-text-muted)] disabled:opacity-100"
        >
          <span>{copy.askSubmitBtn}</span>
          <ArrowUp className="h-4 w-4" aria-hidden="true" />
        </button>
      </form>

      {/* Live Conversational Thread */}
      {(isThinking ||
        session.transcript ||
        session.caption ||
        session.companion ||
        session.state === 'error' ||
        session.citations.placeId ||
        session.citations.entranceId) && (
        <div className="space-y-3 text-left">
          {session.transcript && (
            <div className="ml-auto max-w-[92%] rounded-3xl rounded-br-lg border border-[var(--ap-border)] bg-[var(--ap-surface-muted)] px-4 py-3 sm:max-w-[80%]">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--ap-text-muted)]">
                {copy.transcriptLabel}
              </p>
              <p className="mt-0.5 text-sm font-semibold text-[var(--ap-text)] sm:text-base">
                {session.transcript}
              </p>
            </div>
          )}

          {isThinking && !session.caption ? (
            <div
              role="status"
              aria-live="polite"
              data-testid="voice-thinking-indicator"
              className="ap-card space-y-3 border-[var(--ap-primary)]/30 p-4 sm:p-5"
            >
              <div className="flex items-center gap-2.5 text-sm font-semibold text-[var(--ap-text)]">
                <Sparkles
                  className="h-4 w-4 shrink-0 text-[var(--ap-primary)] motion-safe:animate-pulse"
                  aria-hidden="true"
                />
                <span>
                  {cameraBusy
                    ? 'Analyzing entrance photo…'
                    : 'Checking verified entrance routes…'}
                </span>
                <span className="ml-auto flex items-center gap-1" aria-hidden="true">
                  <span className="h-2 w-2 rounded-full bg-[var(--ap-primary)] motion-safe:animate-bounce [animation-delay:-0.2s]" />
                  <span className="h-2 w-2 rounded-full bg-[var(--ap-primary)] motion-safe:animate-bounce [animation-delay:-0.1s]" />
                  <span className="h-2 w-2 rounded-full bg-[var(--ap-primary)] motion-safe:animate-bounce" />
                </span>
              </div>
              <div className="space-y-2" aria-hidden="true">
                <div className="h-3 w-11/12 rounded-full bg-[var(--ap-surface-muted)] motion-safe:animate-pulse" />
                <div className="h-3 w-2/3 rounded-full bg-[var(--ap-surface-muted)] motion-safe:animate-pulse" />
              </div>
            </div>
          ) : prefs.captionsEnabled || showCaptionOverride || session.state === 'error' ? (
            <CaptionedBanner
              text={session.caption || (session.state === 'error' ? session.error ?? '' : '')}
            />
          ) : session.caption ? (
            <button
              type="button"
              onClick={() => setShowCaptionOverride(true)}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-sm font-semibold text-[var(--ap-text)]"
            >
              <span>Show caption</span>
            </button>
          ) : null}

          {session.companion && !isThinking && (
            <AskCompanionCard
              companion={session.companion}
              language={language}
              onNavigate={onCitedPlace}
            />
          )}

          {!session.companion && (session.citations.placeId || session.citations.entranceId) && (
            <div className="flex flex-wrap gap-2 pt-0.5">
              {session.citations.placeId && !placeId && (
                <Link
                  to={`/places/${session.citations.placeId}`}
                  onClick={onCitedPlace}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[var(--ap-primary)]/35 bg-[var(--ap-primary-soft)] px-4 text-sm font-bold text-[var(--ap-primary)] transition-colors hover:bg-[var(--ap-primary)] hover:text-[var(--ap-primary-fg)]"
                >
                  <MapPin className="h-4 w-4" aria-hidden="true" />
                  <span>{copy.openPlaceBtn}</span>
                </Link>
              )}
              {session.citations.entranceId && (
                <Link
                  to={
                    session.citations.findingId
                      ? `/evidence/${session.citations.entranceId}?finding=${encodeURIComponent(session.citations.findingId)}`
                      : `/evidence/${session.citations.entranceId}`
                  }
                  onClick={onCitedPlace}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-sm font-semibold text-[var(--ap-text)] shadow-[var(--ap-shadow-xs)] transition-colors hover:border-[var(--ap-primary)]"
                >
                  <PlayCircle className="h-4 w-4 text-[var(--ap-primary)]" aria-hidden="true" />
                  <span>{copy.openEvidenceBtn}</span>
                </Link>
              )}
            </div>
          )}
        </div>
      )}

      {/* Conversation Transcript History */}
      {(prefs.showTranscriptHistory || transcriptOpen) && (
        <section
          aria-label="Conversation transcript"
          data-testid="voice-transcript-panel"
          className="ap-card space-y-2.5 p-4 text-left"
        >
          <p className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[var(--ap-primary)]">
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Conversation transcript</span>
          </p>
          {transcriptLog.length === 0 ? (
            <p className="text-sm text-[var(--ap-text-muted)]">
              Asked questions and spoken answers will appear here with per-item Replay controls.
            </p>
          ) : (
            <ol className="space-y-2.5">
              {transcriptLog.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-col gap-2 rounded-2xl border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/40 p-3 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="text-xs font-bold text-[var(--ap-text-muted)]">{item.question}</p>
                    <p className="text-sm font-medium text-[var(--ap-text)]">{item.answer}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void speakWithFallback({ text: item.answer, language, speechRate })
                    }
                    className="inline-flex min-h-[48px] shrink-0 items-center gap-1.5 rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-3.5 text-xs font-bold text-[var(--ap-text)] hover:border-[var(--ap-primary)]"
                  >
                    <Volume2 className="h-3.5 w-3.5 text-[var(--ap-primary)]" aria-hidden="true" />
                    <span>Replay</span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}

      {/* Suggested Conversational Prompts */}
      <div className="ap-secondary-detail space-y-2.5 text-left sm:text-center">
        <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--ap-text-muted)]">
          <Sparkles className="h-3.5 w-3.5 text-[var(--ap-primary)]" aria-hidden="true" />
          <span>{copy.sampleChipsHeading}</span>
        </p>
        <div className="flex flex-wrap gap-2 sm:justify-center">
          {chips.map((sample) => (
            <button
              key={sample}
              type="button"
              disabled={isThinking}
              onClick={() => void handleChipClick(sample)}
              className="min-h-[48px] rounded-full border border-[var(--ap-border)] bg-[var(--ap-surface)]/90 px-4 py-2 text-left text-sm font-medium text-[var(--ap-text-secondary)] shadow-[var(--ap-shadow-xs)] transition-all hover:border-[var(--ap-primary)] hover:bg-[var(--ap-primary-soft)]/60 hover:text-[var(--ap-text)] disabled:opacity-50"
            >
              {sample}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
