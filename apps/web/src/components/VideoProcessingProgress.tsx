import { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, Sparkles } from 'lucide-react';

interface PipelineStep {
  id: string;
  label: string;
  detail: string;
  targetPct: number;
}

const PIPELINE_STEPS: readonly PipelineStep[] = [
  {
    id: 'upload',
    label: 'Upload route video',
    detail: 'Sending clip securely for processing',
    targetPct: 18,
  },
  {
    id: 'scan',
    label: 'Gemini 2 FPS barrier scan',
    detail: 'Detecting steps, kerbs, ramps, handrails & doors',
    targetPct: 44,
  },
  {
    id: 'frames',
    label: 'Extract timestamped frames',
    detail: 'Capturing clear evidence thumbnails',
    targetPct: 68,
  },
  {
    id: 'privacy',
    label: 'Privacy blur & safety check',
    detail: 'Blurring faces and license plates',
    targetPct: 84,
  },
  {
    id: 'save',
    label: 'Prepare review cards',
    detail: 'Linking findings to Guidelines 2021',
    targetPct: 94,
  },
] as const;

const ROTATING_TIPS: readonly string[] = [
  'Scanning steps, kerbs, and ramp slope…',
  'Checking handrails, drains, and doorway clearance…',
  'Extracting crisp evidence frames for each timestamp…',
  'Applying privacy blur to faces and license plates…',
  'Almost ready — structuring contributor review cards…',
];

function resolveStepIndex(phase: 'uploading' | 'analyzing', rawStage?: string): number {
  if (phase === 'uploading') return 0;
  const s = (rawStage ?? '').toLowerCase();
  if (!s || s.includes('upload') || s.includes('prepar')) return 0;
  if (s.includes('sav') || s.includes('complete') || s.includes('done')) return 4;
  if (s.includes('redact') || s.includes('privacy') || s.includes('blur')) return 3;
  if (s.includes('extract') || s.includes('frame') || s.includes('transcrib')) return 2;
  if (s.includes('validat') || s.includes('analyz') || s.includes('gemini') || s.includes('retry')) {
    return 1;
  }
  return 1;
}

function friendlyStageHeading(phase: 'uploading' | 'analyzing', stepIndex: number, rawStage?: string): string {
  if (phase === 'uploading') return 'Uploading video and contributor note…';
  const s = (rawStage ?? '').trim();
  if (s && s.length > 20) return s;
  switch (stepIndex) {
    case 0:
      return 'Video uploaded. Preparing AI analysis…';
    case 1:
      return 'Gemini is scanning your route video…';
    case 2:
      return 'Extracting timestamped evidence frames…';
    case 3:
      return 'Applying privacy blur & safety checks…';
    case 4:
      return 'Saving findings & preparing review cards…';
    default:
      return 'Analyzing route video…';
  }
}

function formatElapsed(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export interface VideoProcessingProgressProps {
  phase: 'uploading' | 'analyzing';
  stage?: string;
  auditId?: string;
}

export function VideoProcessingProgress({
  phase,
  stage,
  auditId,
}: VideoProcessingProgressProps) {
  const activeStepIndex = useMemo(() => resolveStepIndex(phase, stage), [phase, stage]);
  const step = PIPELINE_STEPS[activeStepIndex] ?? PIPELINE_STEPS[0]!;
  const maxPctForStep =
    activeStepIndex < PIPELINE_STEPS.length - 1
      ? PIPELINE_STEPS[activeStepIndex + 1]!.targetPct - 3
      : 96;

  const [displayPct, setDisplayPct] = useState<number>(step.targetPct);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [tipIndex, setTipIndex] = useState<number>(0);

  // Jump cleanly upward when a new backend stage starts
  useEffect(() => {
    setDisplayPct((prev) => Math.max(prev, step.targetPct));
  }, [step.targetPct]);

  // Smooth gentle progress creep while waiting for the next stage
  useEffect(() => {
    const id = window.setInterval(() => {
      setDisplayPct((prev) => (prev < maxPctForStep ? prev + 1 : prev));
    }, 1200);
    return () => window.clearInterval(id);
  }, [maxPctForStep]);

  // Live elapsed timer
  useEffect(() => {
    const id = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Rotating calm status tip
  useEffect(() => {
    const id = window.setInterval(() => {
      setTipIndex((prev) => (prev + 1) % ROTATING_TIPS.length);
    }, 4500);
    return () => window.clearInterval(id);
  }, []);

  const heading = friendlyStageHeading(phase, activeStepIndex, stage);
  const activeTip = ROTATING_TIPS[tipIndex] ?? ROTATING_TIPS[0]!;

  return (
    <div className="mx-auto max-w-2xl space-y-6 py-6 sm:py-8">
      <div className="space-y-2 text-center">
        <p className="inline-flex items-center gap-1.5 rounded-full border border-[var(--ap-primary)]/20 bg-[var(--ap-primary-soft)] px-3 py-1 text-xs font-bold text-[var(--ap-primary)]">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Gemini Video Analysis · Live Progress</span>
        </p>
        <h1 className="text-2xl font-extrabold tracking-tight text-[var(--ap-text)] sm:text-3xl">
          Analyzing Route Video
        </h1>
      </div>

      <section
        role="status"
        aria-live="polite"
        className="ap-card relative space-y-6 overflow-hidden p-6 shadow-[var(--ap-shadow-md)] sm:p-8"
      >
        {/* Pulsing luminous orb */}
        <div className="relative mx-auto flex h-24 w-24 items-center justify-center">
          <div aria-hidden="true" className="ap-orb-halo absolute inset-0 rounded-full" />
          <span className="ap-luminous-orb relative z-10 flex h-16 w-16 items-center justify-center rounded-full shadow-md">
            <Loader2 className="h-8 w-8 animate-spin text-white" aria-hidden="true" />
          </span>
        </div>

        {/* Headline + rotating detail */}
        <div className="space-y-1.5 text-center">
          <h2 className="text-lg font-extrabold text-[var(--ap-text)] sm:text-xl">{heading}</h2>
          <p className="mx-auto max-w-md text-sm leading-relaxed text-[var(--ap-text-secondary)]">
            {activeTip}
          </p>
        </div>

        {/* Continuous looping progress bar + live percentage */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-bold tabular-nums">
            <span className="text-[var(--ap-primary)]">
              Step {activeStepIndex + 1} of {PIPELINE_STEPS.length} · {step.label}
            </span>
            <span className="text-[var(--ap-text-muted)]">
              {displayPct}% · {formatElapsed(elapsedSec)} elapsed
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Video analysis progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={displayPct}
            className="relative h-3.5 w-full overflow-hidden rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface-muted)]"
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#6258b5] via-[#7c6fd6] to-[#34d399] transition-[width] duration-700 ease-out"
              style={{ width: `${Math.min(100, Math.max(8, displayPct))}%` }}
            />
            <span
              aria-hidden="true"
              className="ap-progress-beam pointer-events-none absolute inset-y-0 left-0 w-2/5 rounded-full"
            />
          </div>
        </div>

        {/* Compact 5-step pipeline checklist */}
        <ol className="space-y-2.5 border-t border-[var(--ap-border)] pt-5" aria-label="Processing steps">
          {PIPELINE_STEPS.map((item, idx) => {
            const done = idx < activeStepIndex;
            const current = idx === activeStepIndex;
            return (
              <li
                key={item.id}
                className={`flex items-start gap-3 rounded-2xl border px-3.5 py-2.5 transition-colors ${
                  done
                    ? 'border-[var(--ap-usable-border)]/45 bg-[var(--ap-usable-bg)]/55'
                    : current
                      ? 'border-[var(--ap-primary)]/40 bg-[var(--ap-primary-soft)]'
                      : 'border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/35 opacity-70'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${
                    done
                      ? 'bg-[var(--ap-usable-text)] text-white'
                      : current
                        ? 'bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                        : 'border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text-muted)]'
                  }`}
                >
                  {done ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : current ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    idx + 1
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-[var(--ap-text)]">{item.label}</p>
                  <p className="text-xs text-[var(--ap-text-secondary)]">{item.detail}</p>
                </div>
              </li>
            );
          })}
        </ol>

        {auditId && (
          <div className="flex justify-center pt-1">
            <p className="inline-block rounded-full bg-[var(--ap-surface-muted)] px-3 py-1 font-mono text-xs font-semibold text-[var(--ap-text-muted)]">
              Audit ID: {auditId}
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
