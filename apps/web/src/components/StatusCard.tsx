import type { ReactNode } from 'react';

interface StatusCardProps {
  title: string;
  description: string;
  icon?: ReactNode;
  action?: ReactNode;
}

export function StatusCard({ title, description, icon, action }: StatusCardProps) {
  return (
    <section className="rounded-2xl border-2 border-[var(--ap-border)] bg-[var(--ap-surface)] p-5 text-center">
      {icon && <div className="mx-auto mb-3 flex justify-center text-[var(--ap-text-muted)]" aria-hidden="true">{icon}</div>}
      <h2 className="text-lg font-bold text-[var(--ap-text)]">{title}</h2>
      <p className="mt-1.5 text-base leading-relaxed text-[var(--ap-text-muted)]">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </section>
  );
}
