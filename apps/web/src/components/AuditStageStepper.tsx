import { Check, MapPin, ShieldCheck, Sparkles, UserCheck, Video } from 'lucide-react';

export interface AuditStageStepperProps {
  activeStage: 1 | 2 | 3 | 4 | 5;
  compact?: boolean;
}

const STAGES: Array<{
  step: 1 | 2 | 3 | 4 | 5;
  label: string;
  Icon: typeof MapPin;
}> = [
  { step: 1, label: 'Place & Gate', Icon: MapPin },
  { step: 2, label: 'Record Route', Icon: Video },
  { step: 3, label: 'Gemini Scan', Icon: Sparkles },
  { step: 4, label: 'Human Review', Icon: UserCheck },
  { step: 5, label: 'Published Proof', Icon: ShieldCheck },
];

export function AuditStageStepper({ activeStage, compact = false }: AuditStageStepperProps) {
  return (
    <nav
      aria-label="Access audit progress"
      data-testid="audit-stage-stepper"
      className={`ap-card overflow-hidden ${compact ? 'px-3 py-2.5' : 'px-3.5 py-3 sm:px-5 sm:py-3.5'}`}
    >
      <ol className="flex flex-wrap items-center gap-2 sm:gap-2.5">
        {STAGES.map(({ step, label, Icon }) => {
          const isCompleted = step < activeStage;
          const isActive = step === activeStage;

          return (
            <li
              key={step}
              aria-current={isActive ? 'step' : undefined}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-xs font-bold transition-colors ${
                isCompleted
                  ? 'border-[var(--ap-usable-border)]/50 bg-[var(--ap-usable-bg)] text-[var(--ap-usable-text)]'
                  : isActive
                    ? 'border-[var(--ap-primary)]/40 bg-[var(--ap-primary-soft)] text-[var(--ap-primary)]'
                    : 'border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/55 text-[var(--ap-text-muted)]'
              }`}
            >
              <span
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-extrabold ${
                  isCompleted
                    ? 'bg-[var(--ap-usable-border)] text-white'
                    : isActive
                      ? 'bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                      : 'bg-[var(--ap-border)] text-[var(--ap-text-secondary)]'
                }`}
                aria-hidden="true"
              >
                {isCompleted ? <Check className="h-3 w-3" /> : <Icon className="h-3 w-3" />}
              </span>
              <span className="whitespace-nowrap">
                <span className="sr-only">
                  Stage {step} of 5{isCompleted ? ' (completed)' : isActive ? ' (current)' : ''}:{' '}
                </span>
                {step}. {label}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
