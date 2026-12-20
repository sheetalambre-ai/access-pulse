import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Mic,
  MicOff,
  Square,
  RotateCcw,
  Loader2,
  ArrowUp,
  Volume2,
  Pause,
  Play,
  History,
  MapPin,
  PlayCircle,
  Sparkles,
} from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { useProfile } from '../lib/profile-context';
import { useAccessibility } from '../lib/accessibility-context';
import { useAnnouncer } from '../lib/live-region';
import { playAnswerCoinFlipCue, playRecordStartCue, playRecordStopCue } from '../lib/sound-cues';
import { CaptionedBanner } from '../components/CaptionedBanner';
import { AskCompanionCard } from '../components/AskCompanionCard';
import { useVoiceSession, speakWithFallback } from '../live';
import { ASK_STRINGS } from './strings';

export type SnapshotMimeType = 'image/jpeg' | 'image/png' | 'image/webp';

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

export async function prepareCameraSnapshot(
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
  const [showCaptionOverride, setShowCaptionOverride] = useState(false);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [transcriptLog, setTranscriptLog] = useState<
    Array<{ id: string; turnId: number; question: string; answer: string }>
  >([]);
  const lastLoggedAnswerRef = useRef('');
  const lastCuedTurnRef = useRef(0);

  const session = useVoiceSession({
    language,
    profile,
    ...(placeId ? { placeId } : {}),
  });

  useEffect(() => {
    const answer = session.lastAnswer.trim();
    if (!answer) return;
    const question = session.transcript.trim() || 'Voice / camera query';
    const key = `${session.turnId}::${answer}`;
    if (key === lastLoggedAnswerRef.current) return;
    lastLoggedAnswerRef.current = key;

    setTranscriptLog((prev) => {
      const head = prev[0];
      const isSameStreamingTurn =
        Boolean(head) &&
        ((session.turnId > 0 && head!.turnId === session.turnId) ||
          (head!.question === question &&
            (answer.startsWith(head!.answer) || head!.answer.startsWith(answer))));
      if (isSameStreamingTurn && head) {
        const updated = { ...head, question, answer, turnId: session.turnId };
        return [updated, ...prev.slice(1)];
      }
      return [
        { id: `${Date.now()}-${session.turnId}`, turnId: session.turnId, question, answer },
        ...prev,
      ].slice(0, 12);
    });
  }, [session.lastAnswer, session.transcript, session.turnId]);

  useEffect(() => {
    const answer = session.lastAnswer.trim();
    if (!answer || session.turnId <= lastCuedTurnRef.current) return;
    lastCuedTurnRef.current = session.turnId;
    playAnswerCoinFlipCue();
  }, [session.lastAnswer, session.turnId]);

  useEffect(() => {
    setShowCaptionOverride(false);
  }, [session.caption]);

  const handleMicPress = async () => {
    if (session.state === 'listening') {
      playRecordStopCue();
    } else if (session.state !== 'speaking') {
      playRecordStartCue();
    }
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

  const isThinking = session.state === 'connecting';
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
        {/* Accessible live status announcement (visual status bar removed for a cleaner hero) */}
        <span role="status" aria-live="polite" className="sr-only">
          {statusLabel}
        </span>

        {/* Luminous Voice Orb */}
        <div data-testid="tour-voice-orb" className="relative my-7 flex items-center justify-center sm:my-9">
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute rounded-full ${haloSizeClass} ${haloStateClass}`}
          />
          <div
            aria-hidden="true"
            className="ap-orb-ripple pointer-events-none absolute inset-0 rounded-full"
          />
          <button
            type="button"
            aria-pressed={session.state === 'listening'}
            aria-busy={isThinking}
            onClick={() => void handleMicPress()}
            className={`relative z-10 flex ${orbSizeClass} flex-col items-center justify-center gap-1.5 rounded-full transition-all duration-200 hover:scale-[1.04] active:scale-95 motion-reduce:transition-none focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-[var(--ap-focus)] ${orbSurfaceClass}`}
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

        <div className="mt-2 space-y-0.5">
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

      {/* Suggested Conversational Prompts (light, airy pills placed between Orb & Input) */}
      <div className="ap-secondary-detail space-y-2.5 text-left sm:text-center">
        <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-[var(--ap-text-muted)]">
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
              className="min-h-[48px] rounded-full border border-[var(--ap-border)]/75 bg-[var(--ap-surface)]/55 px-4 py-2 text-left text-xs font-normal text-[var(--ap-text-secondary)] transition-colors hover:border-[var(--ap-primary)]/60 hover:bg-[var(--ap-surface)] hover:text-[var(--ap-text)] disabled:opacity-50 sm:text-[13px]"
            >
              {sample}
            </button>
          ))}
        </div>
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
                <span>Checking verified entrance routes…</span>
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
    </div>
  );
}
