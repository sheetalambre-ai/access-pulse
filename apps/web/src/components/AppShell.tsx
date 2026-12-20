import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Mic, Video, UserCircle2, Sparkles, Sun, Moon, LogIn, LogOut, WifiOff, Headphones, Accessibility, Compass } from 'lucide-react';
import { PROFILE_PRESETS } from '@accesspulse/shared';
import { useI18n } from '../lib/i18n';
import { useProfile } from '../lib/profile-context';
import { useTheme } from '../lib/theme-context';
import { useAuth } from '../lib/auth-context';
import { useAccessibility } from '../lib/accessibility-context';
import { TutorialProvider, useTutorial } from '../lib/tutorial-context';
import { AccessibilityPreferencesModal } from './AccessibilityPreferencesModal';

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <TutorialProvider>
      <AppShellInner>{children}</AppShellInner>
    </TutorialProvider>
  );
}

function AppShellInner({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { t, language } = useI18n();
  const { profile } = useProfile();
  const { theme, toggleTheme } = useTheme();
  const { user, openAuthModal, logout } = useAuth();
  const { openGuide } = useTutorial();
  const { openPrefsModal, prefs } = useAccessibility();
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine === false : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const presetShort = PROFILE_PRESETS[profile.preset].shortLabel;

  const navItems = [
    {
      to: '/',
      label: t('navAsk'),
      Icon: Mic,
      active:
        pathname === '/' ||
        pathname.startsWith('/places') ||
        pathname.startsWith('/evidence') ||
        pathname.startsWith('/report'),
    },
    {
      to: '/discover',
      label: t('navDiscover'),
      Icon: Compass,
      active: pathname.startsWith('/discover'),
    },
    {
      to: '/capture',
      label: t('navCapture'),
      Icon: Video,
      active: pathname.startsWith('/capture') || pathname.startsWith('/review'),
    },
    {
      to: '/onboarding',
      label: t('navProfile'),
      Icon: UserCircle2,
      active: pathname.startsWith('/onboarding'),
    },
  ];

  return (
    <div className="ap-ambient-bg flex min-h-dvh flex-col bg-[var(--ap-bg)] text-[var(--ap-text)]">
      <a href="#main-content" className="skip-link">
        {t('skipToContent')}
      </a>

      <header className="no-print ap-glass sticky top-0 z-30 border-b border-[var(--ap-border)]">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-1.5 px-2.5 py-2.5 sm:gap-3 sm:px-6 lg:px-8">
          {/* Brand */}
          <Link
            to="/"
            className="inline-flex min-h-[48px] shrink-0 items-center gap-1.5 rounded-xl pr-1 text-[var(--ap-text)] transition-opacity hover:opacity-90 sm:gap-2.5 sm:pr-2"
          >
            <span
              className="ap-luminous-orb ap-luminous-orb-sm flex h-8 w-8 shrink-0 items-center justify-center rounded-full sm:h-9 sm:w-9"
              aria-hidden="true"
            >
              <Sparkles className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
            </span>
            <span className="flex flex-col leading-none">
              <span className="text-sm font-extrabold tracking-tight sm:text-base">
                {t('appName')}
              </span>
              <span className="ap-secondary-detail mt-0.5 hidden whitespace-nowrap text-[11px] font-medium text-[var(--ap-text-muted)] lg:block">
                Accessibility intelligence. Backed by evidence.
              </span>
            </span>
          </Link>

          {/* Desktop Centered Navigation */}
          <nav
            aria-label="Desktop navigation"
            data-testid="tour-primary-nav"
            className="hidden items-center gap-1 rounded-full border border-[var(--ap-border)] bg-[var(--ap-surface-muted)]/70 p-1 md:flex"
          >
            {navItems.map(({ to, label, Icon, active }) => (
              <Link
                key={to}
                to={to}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex min-h-[48px] items-center gap-2 rounded-full px-5 text-sm font-semibold transition-all ${
                  active
                    ? 'bg-[var(--ap-surface)] text-[var(--ap-primary)] shadow-xs'
                    : 'text-[var(--ap-text-muted)] hover:text-[var(--ap-text)]'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span>{label}</span>
              </Link>
            ))}
          </nav>

          {/* Right Controls: Accessibility + Audio Guide + Contributor Auth (lg+) + Profile/Language Pill + Theme Toggle */}
          <div className="flex items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={openPrefsModal}
              data-testid="open-a11y-prefs-btn"
              aria-label="Accessibility and display preferences"
              title="Accessibility and display preferences"
              className={`inline-flex h-12 w-12 shrink-0 items-center justify-center gap-1.5 rounded-full border text-xs font-bold shadow-2xs transition-colors sm:w-auto sm:px-3.5 ${
                prefs.lowVisionMode || prefs.highContrast
                  ? 'border-[var(--ap-primary)] bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                  : 'border-[var(--ap-border-strong)]/70 bg-[var(--ap-surface)] text-[var(--ap-text)] hover:border-[var(--ap-primary)] hover:bg-[var(--ap-primary-soft)]'
              }`}
            >
              <Accessibility className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">{t('navAccessibility')}</span>
            </button>

            <button
              type="button"
              onClick={() => openGuide(0)}
              data-testid="open-audio-guide-btn"
              title="Open 1-minute Audio Guide"
              className="inline-flex h-12 w-12 shrink-0 items-center justify-center gap-1.5 rounded-full border border-[var(--ap-primary-border)] bg-[var(--ap-primary-soft)] text-xs font-bold text-[var(--ap-primary)] shadow-2xs transition-colors hover:border-[var(--ap-primary)] hover:bg-[var(--ap-primary)] hover:text-[var(--ap-primary-fg)] sm:w-auto sm:px-3.5"
            >
              <Headphones className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">{t('navGuide')}</span>
            </button>

            {user ? (
              <button
                type="button"
                onClick={logout}
                title={`Signed in as ${user.displayName} (${user.email}) — click to sign out`}
                className="hidden min-h-[48px] items-center gap-2 rounded-full border border-[var(--ap-border)] bg-[var(--ap-surface)] px-3.5 text-xs font-semibold text-[var(--ap-text)] shadow-2xs transition-colors hover:border-[var(--ap-primary)] lg:inline-flex"
              >
                <span className="max-w-[110px] truncate">{user.displayName}</span>
                <LogOut className="h-3.5 w-3.5 text-[var(--ap-text-muted)]" aria-hidden="true" />
                <span className="sr-only"> (Sign out)</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={openAuthModal}
                className="hidden min-h-[48px] items-center gap-1.5 rounded-full border border-[var(--ap-border)] bg-[var(--ap-surface)] px-3.5 text-xs font-semibold text-[var(--ap-text)] shadow-2xs transition-colors hover:border-[var(--ap-primary)] lg:inline-flex"
              >
                <LogIn className="h-3.5 w-3.5 text-[var(--ap-primary)]" aria-hidden="true" />
                <span>Sign in</span>
              </button>
            )}

            <Link
              to="/onboarding"
              title="Change mobility profile or language"
              className="inline-flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center gap-1 rounded-full border border-[var(--ap-border-strong)]/60 bg-[var(--ap-surface)] px-2 text-xs font-semibold text-[var(--ap-text)] shadow-2xs transition-colors hover:border-[var(--ap-primary)] sm:gap-2 sm:px-3.5 sm:text-sm"
            >
              <span className="sr-only">Active profile: </span>
              <span className="sr-only lg:not-sr-only lg:max-w-[140px] lg:truncate">
                {presetShort}
              </span>
              <span className="rounded-full bg-[var(--ap-primary-soft)] px-1.5 py-0.5 text-[11px] font-bold uppercase text-[var(--ap-primary)] sm:px-2">
                <span className="sr-only">Language: </span>
                {language}
              </span>
            </Link>

            <button
              type="button"
              onClick={toggleTheme}
              title={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
              className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[var(--ap-border)] bg-[var(--ap-surface)] text-[var(--ap-text-muted)] shadow-2xs transition-colors hover:border-[var(--ap-primary)] hover:text-[var(--ap-text)]"
            >
              {theme === 'light' ? (
                <Moon className="h-4.5 w-4.5" aria-hidden="true" />
              ) : (
                <Sun className="h-4.5 w-4.5" aria-hidden="true" />
              )}
              <span className="sr-only">
                {theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {isOffline && (
        <div
          role="status"
          aria-live="polite"
          data-testid="offline-status-banner"
          className="no-print border-b border-[var(--ap-help-border)]/50 bg-[var(--ap-help-bg)] px-4 py-2.5 text-center text-xs font-semibold text-[var(--ap-help-text)] sm:text-sm"
        >
          <span className="inline-flex items-center justify-center gap-2">
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>You are offline — showing saved accessibility data and schematic maps.</span>
          </span>
        </div>
      )}

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-7xl flex-1 px-4 pb-28 pt-6 focus:outline-none sm:px-6 md:pb-16 md:pt-8 lg:px-8"
      >
        {children}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Primary navigation"
        className="no-print ap-glass fixed bottom-0 left-0 right-0 z-30 border-t border-[var(--ap-border)] pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-4 px-1 py-1">
          {navItems.map(({ to, label, Icon, active }) => (
            <Link
              key={to}
              to={to}
              aria-current={active ? 'page' : undefined}
              className={`flex min-h-[58px] flex-col items-center justify-center gap-1 rounded-2xl px-2 py-1.5 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-[var(--ap-primary-soft)] text-[var(--ap-primary)] font-bold'
                  : 'text-[var(--ap-text-muted)] hover:bg-[var(--ap-surface-muted)]'
              }`}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span>{label}</span>
            </Link>
          ))}
        </div>
      </nav>
      <AccessibilityPreferencesModal />
    </div>
  );
}
