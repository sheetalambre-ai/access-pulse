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
    'bg-[var(--ap-primary)] text-[var(--ap-primary-fg)] hover:bg-[var(--ap-primary-hover)] border-transparent font-semibold shadow-sm',
  secondary:
    'bg-[var(--ap-surface)] text-[var(--ap-text)] border-[var(--ap-border-strong)]/60 hover:border-[var(--ap-primary)] hover:bg-[var(--ap-surface-muted)]/60 font-semibold shadow-2xs',
  danger:
    'bg-[#DC2626] text-white hover:bg-[#B91C1C] border-transparent font-semibold shadow-sm',
  ghost:
    'bg-transparent text-[var(--ap-text)] border-transparent hover:bg-[var(--ap-surface-muted)] font-medium',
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
      className={`inline-flex min-h-[52px] min-w-[48px] items-center justify-center gap-2.5 rounded-full border px-6 py-3 text-sm sm:text-base leading-tight transition-all active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 ${VARIANT_CLASSES[variant]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...props}
    >
      {icon && <span aria-hidden="true">{icon}</span>}
      <span>{children}</span>
    </button>
  );
}
