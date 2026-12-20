interface LoadingSkeletonProps {
  variant: 'place-list' | 'place-detail' | 'evidence' | 'report' | 'discover' | 'pulse' | 'assistance';
  label?: string;
}

export function LoadingSkeleton({ variant, label = 'Loading…' }: LoadingSkeletonProps) {
  const pulse = 'motion-safe:animate-pulse rounded-3xl bg-[var(--ap-surface-muted)]';

  return (
    <div role="status" aria-live="polite" className="space-y-5 py-2">
      <span className="sr-only">{label}</span>

      {variant === 'place-list' && (
        <div
          className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3"
          aria-hidden="true"
        >
          {[0, 1, 2].map((i) => (
            <div key={i} className={`${pulse} h-44 w-full border border-[var(--ap-border)]`} />
          ))}
        </div>
      )}

      {variant === 'place-detail' && (
        <div className="space-y-5" aria-hidden="true">
          <div className="space-y-2.5">
            <div className={`${pulse} h-6 w-28 rounded-full`} />
            <div className={`${pulse} h-10 w-3/5`} />
            <div className={`${pulse} h-5 w-2/5`} />
          </div>
          <div className="flex flex-wrap gap-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={`${pulse} h-12 w-36 rounded-full`} />
            ))}
          </div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-7">
              <div className={`${pulse} h-36 w-full border border-[var(--ap-border)]`} />
              <div className={`${pulse} h-52 w-full border border-[var(--ap-border)]`} />
            </div>
            <div className="lg:col-span-5">
              <div className={`${pulse} h-72 w-full border border-[var(--ap-border)]`} />
            </div>
          </div>
        </div>
      )}

      {variant === 'evidence' && (
        <div className="space-y-5" aria-hidden="true">
          <div className={`${pulse} h-9 w-2/5`} />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-7">
              <div className={`${pulse} aspect-video w-full border border-[var(--ap-border)]`} />
              <div className={`${pulse} h-20 w-full`} />
            </div>
            <div className="space-y-4 lg:col-span-5">
              <div className={`${pulse} h-28 w-full border border-[var(--ap-border)]`} />
              <div className={`${pulse} h-40 w-full`} />
            </div>
          </div>
        </div>
      )}

      {variant === 'report' && (
        <div className="mx-auto max-w-5xl space-y-5" aria-hidden="true">
          <div className={`${pulse} h-44 w-full border border-[var(--ap-border)]`} />
          <div className="grid grid-cols-3 gap-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className={`${pulse} h-24 w-full`} />
            ))}
          </div>
          <div className={`${pulse} h-44 w-full`} />
        </div>
      )}

      {variant === 'discover' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12" aria-hidden="true">
          <div className="space-y-4 lg:col-span-7">
            {[0, 1, 2].map((i) => (
              <div key={i} className={`${pulse} h-48 w-full border border-[var(--ap-border)]`} />
            ))}
          </div>
          <div className="hidden lg:col-span-5 lg:block">
            <div className={`${pulse} h-96 w-full border border-[var(--ap-border)]`} />
          </div>
        </div>
      )}

      {variant === 'pulse' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={`${pulse} h-36 w-full border border-[var(--ap-border)]`} />
          ))}
        </div>
      )}

      {variant === 'assistance' && (
        <div className="space-y-3" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className={`${pulse} h-28 w-full border border-[var(--ap-border)]`} />
          ))}
        </div>
      )}
    </div>
  );
}
