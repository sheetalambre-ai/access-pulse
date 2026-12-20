import { Sparkles, Volume2 } from 'lucide-react';

export function CaptionedBanner({ text }: { text: string }) {
  if (!text.trim()) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-start gap-3.5 rounded-3xl border border-[var(--ap-primary-border)] bg-[var(--ap-primary-soft)]/75 p-4 sm:p-5 shadow-xs"
    >
      <span
        style={{ background: 'var(--ap-accent-gradient)' }}
        className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white shadow-2xs"
        aria-hidden="true"
      >
        <Sparkles className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1 text-left">
        <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--ap-primary)]">
          <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>AccessPulse Companion</span>
        </p>
        <p className="mt-1 text-base font-medium leading-relaxed text-[var(--ap-text)]">{text}</p>
      </div>
    </div>
  );
}
