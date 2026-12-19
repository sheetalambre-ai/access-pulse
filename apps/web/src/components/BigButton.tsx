import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';

interface BigButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  icon?: ReactNode;
  children: ReactNode;
  fullWidth?: boolean;
}

const VARIANT_CLASSES: Record<Variant, string> = {
  primary:
    'bg-[var(--ap-primary)] text-[var(--ap-primary-fg)] hover:bg-[var(--ap-primary-hover)] border-transparent font-bold',
  secondary:
    'bg-[var(--ap-surface)] text-[var(--ap-text)] border-[var(--ap-border-strong)] hover:bg-[var(--ap-surface-muted)] font-semibold',
  danger:
    'bg-[var(--ap-not-usable-border)] text-white hover:opacity-90 border-transparent font-bold',
  ghost:
    'bg-transparent text-[var(--ap-text)] border-transparent hover:bg-[var(--ap-surface-muted)] font-semibold',
};

export function BigButton({
  variant = 'primary',
  icon,
  children,
  fullWidth = false,
  className = '',
  type = 'button',
  ...props
}: BigButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex min-h-[56px] min-w-[48px] items-center justify-center gap-2.5 rounded-2xl border-2 px-5 py-3 text-base leading-tight transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${VARIANT_CLASSES[variant]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...props}
    >
      {icon && <span aria-hidden="true">{icon}</span>}
      <span>{children}</span>
    </button>
  );
}
