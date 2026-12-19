import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Mic, Video, UserCircle2, Activity } from 'lucide-react';
import { PROFILE_PRESETS } from '@accesspulse/shared';
import { useI18n } from '../lib/i18n';
import { useProfile } from '../lib/profile-context';

export function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { t, language } = useI18n();
  const { profile } = useProfile();

  const presetShort = PROFILE_PRESETS[profile.preset].shortLabel;

  const navItems = [
    { to: '/', label: t('navAsk'), Icon: Mic, active: pathname === '/' || pathname.startsWith('/places') || pathname.startsWith('/evidence') },
    { to: '/capture', label: t('navCapture'), Icon: Video, active: pathname.startsWith('/capture') || pathname.startsWith('/review') },
    { to: '/onboarding', label: t('navProfile'), Icon: UserCircle2, active: pathname.startsWith('/onboarding') },
  ];

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--ap-bg)] text-[var(--ap-text)]">
      <a href="#main-content" className="skip-link">
        {t('skipToContent')}
      </a>

      <header className="no-print sticky top-0 z-30 border-b border-[var(--ap-border)] bg-[var(--ap-surface)]">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-2 px-4 py-3">
          <Link to="/" className="inline-flex min-h-[48px] items-center gap-2 font-extrabold text-lg text-[var(--ap-text)]">
            <Activity className="h-6 w-6 text-[var(--ap-primary)]" aria-hidden="true" />
            <span>{t('appName')}</span>
          </Link>

          <Link
            to="/onboarding"
            aria-label={`Active profile: ${PROFILE_PRESETS[profile.preset].label}. Language: ${language.toUpperCase()}. Tap to change.`}
            className="inline-flex min-h-[48px] items-center gap-1.5 rounded-full border-2 border-[var(--ap-border-strong)] bg-[var(--ap-surface-muted)] px-3.5 text-sm font-bold text-[var(--ap-text)]"
          >
            <span>{presetShort}</span>
            <span className="rounded bg-[var(--ap-primary)] px-1.5 py-0.5 text-xs uppercase text-[var(--ap-primary-fg)]">
              {language}
            </span>
          </Link>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-lg flex-1 px-4 pb-28 pt-4">
        {children}
      </main>

      <nav
        aria-label="Primary navigation"
        className="no-print fixed bottom-0 left-0 right-0 z-30 border-t-2 border-[var(--ap-border)] bg-[var(--ap-surface)]"
      >
        <div className="mx-auto grid max-w-lg grid-cols-3">
          {navItems.map(({ to, label, Icon, active }) => (
            <Link
              key={to}
              to={to}
              aria-current={active ? 'page' : undefined}
              className={`flex min-h-[64px] flex-col items-center justify-center gap-1 px-2 py-2 text-xs font-bold transition-colors ${
                active
                  ? 'border-t-4 border-[var(--ap-primary)] text-[var(--ap-primary)]'
                  : 'border-t-4 border-transparent text-[var(--ap-text-muted)]'
              }`}
            >
              <Icon className="h-6 w-6" aria-hidden="true" />
              <span>{label}</span>
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}
