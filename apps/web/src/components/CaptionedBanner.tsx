import { Volume2 } from 'lucide-react';

export function CaptionedBanner({ text }: { text: string }) {
  if (!text.trim()) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-start gap-3 rounded-2xl border-2 border-[var(--ap-primary)] bg-[var(--ap-surface)] p-4"
    >
      <Volume2 className="mt-0.5 h-5 w-5 shrink-0 text-[var(--ap-primary)]" aria-hidden="true" />
      <p className="text-base font-medium leading-snug text-[var(--ap-text)]">{text}</p>
    </div>
  );
}
