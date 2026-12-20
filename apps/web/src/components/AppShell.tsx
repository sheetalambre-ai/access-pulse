import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Accessibility,
  Compass,
  FlaskConical,
  HandHelping,
  Headphones,
  LogIn,
  LogOut,
  Map as MapIcon,
  Menu,
  Mic,
  Moon,
  Radio,
  Sparkles,
  Sun,
  UserCircle2,
  Video,
  WifiOff,
  X,
} from 'lucide-react';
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

interface NavEntry {
  to: string;
  label: string;
  Icon: typeof Mic;
  active: boolean;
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
  const [moreOpen, setMoreOpen] = useState(false);
  const moreBtnRef = useRef<HTMLButtonElement | null>(null);
  const moreCloseRef = useRef<HTMLButtonElement | null>(null);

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

  useEffect(() => {
    setMoreOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!moreOpen) return;
    const timer = window.setTimeout(() => moreCloseRef.current?.focus(), 0);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMoreOpen(false);
        window.requestAnimationFrame(() => moreBtnRef.current?.focus());
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [moreOpen]);

  const presetShort = PROFILE_PRESETS[profile.preset].shortLabel;

  const isHomeActive = pathname === '/' || pathname.startsWith('/places');
  const isDiscoverActive = pathname.startsWith('/discover');
  const isMapActive = pathname.startsWith('/map');
  const isAuditsActive =
    pathname.startsWith('/capture') ||
    pathname.startsWith('/review') ||
    pathname.startsWith('/evidence') ||
    pathname.startsWith('/report');
  const isPulseActive = pathname.startsWith('/pulse');
  const isAssistanceActive = pathname.startsWith('/assistance');
  const isDemosActive = pathname.startsWith('/demos');
  const isProfileActive = pathname.startsWith('/onboarding');

  const sidebarGroups: Array<{ heading: string; items: NavEntry[] }> = [
    {
      heading: 'Explore',
      items: [
        { to: '/', label: t('navHome'), Icon: Mic, active: isHomeActive },
        { to: '/discover', label: t('navDiscover'), Icon: Compass, active: isDiscoverActive },
        { to: '/map', label: t('navMap'), Icon: MapIcon, active: isMapActive },
      ],
    },
    {
      heading: 'Evidence & Community',
      items: [
        { to: '/capture', label: t('navAudits'), Icon: Video, active: isAuditsActive },
        { to: '/pulse', label: t('navPulse'), Icon: Radio, active: isPulseActive },
        {
          to: '/assistance',
          label: t('navAssistance'),
          Icon: HandHelping,
          active: isAssistanceActive,
        },
        {
          to: '/demos',
          label: 'Demo Library',
          Icon: FlaskConical,
          active: isDemosActive,
        },
      ],
    },
    {
      heading: 'Personal',
      items: [
        {
          to: '/onboarding',
          label: t('navProfileFull'),
          Icon: UserCircle2,
          active: isProfileActive,
        },
      ],
    },
  ];

  const mobileNavItems: NavEntry[] = [
    { to: '/', label: t('navAsk'), Icon: Mic, active: isHomeActive },
    { to: '/discover', label: t('navDiscover'), Icon: Compass, active: isDiscoverActive },
    { to: '/capture', label: 'Audits', Icon: Video, active: isAuditsActive },
    { to: '/onboarding', label: t('navProfile'), Icon: UserCircle2, active: isProfileActive },
  ];

  const moreActive = isMapActive || isPulseActive || isAssistanceActive || isDemosActive;

  const currentSectionLabel = isMapActive
    ? t('navMap')
    : isDiscoverActive
      ? t('navDiscover')
      : isPulseActive
        ? t('navPulse')
        : isAssistanceActive
          ? t('navAssistance')
          : isDemosActive
            ? 'Synthetic Demo Library'
            : isAuditsActive
            ? t('navAudits')
            : isProfileActive
              ? t('navProfileFull')
              : pathname.startsWith('/places')
                ? 'Place Details'
                : t('navHome');

  return (
    <div className="ap-ambient-bg flex min-h-dvh bg-[var(--ap-bg)] text-[var(--ap-text)]">
      <a href="#main-content" className="skip-link">
        {t('skipToContent')}
      </a>

      {/* Desktop Sticky Sidebar (>= 1024px) */}
      <aside className="no-print hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-[256px] lg:shrink-0 lg:flex-col lg:border-r lg:border-[var(--ap-border)] lg:bg-[var(--ap-surface)]/95 lg:backdrop-blur-md">
        {/* Sidebar Brand */}
        <div className="border-b border-[var(--ap-border)] px-5 py-4">
          <Link
            to="/"
            className="inline-flex min-h-[48px] items-center gap-2.5 rounded-xl text-[var(--ap-text)] transition-opacity hover:opacity-90"
          >
            <span
              className="ap-luminous-orb ap-luminous-orb-sm flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
              aria-hidden="true"
            >
              <Sparkles className="h-4.5 w-4.5" />
            </span>
            <span className="flex flex-col leading-none">
              <span className="text-base font-extrabold tracking-tight">{t('appName')}</span>
              <span className="ap-secondary-detail mt-1 text-[11px] font-medium text-[var(--ap-text-muted)]">
                Backed by evidence.
              </span>
            </span>
          </Link>
        </div>

        {/* Grouped Navigation */}
        <nav
          aria-label="Desktop navigation"
          data-testid="tour-primary-nav"
          className="flex-1 space-y-5 overflow-y-auto px-3 py-4"
        >
          {sidebarGroups.map((group) => (
            <div key={group.heading} className="space-y-1">
              <p className="px-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-[var(--ap-text-muted)]">
                {group.heading}
              </p>
              <ul className="space-y-0.5">
                {group.items.map(({ to, label, Icon, active }) => (
                  <li key={to}>
                    <Link
                      to={to}
                      aria-current={active ? 'page' : undefined}
                      className={`ap-nav-link flex min-h-[48px] items-center gap-3 rounded-xl px-3.5 text-sm font-semibold ${
                        active
                          ? 'bg-[var(--ap-primary-soft)] text-[var(--ap-primary)]'
                          : 'text-[var(--ap-text-secondary)] hover:bg-[var(--ap-surface-muted)]/75 hover:text-[var(--ap-text)]'
                      }`}
                    >
                      {active && <span className="ap-nav-indicator" aria-hidden="true" />}
                      <Icon className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{label}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        {/* Sidebar Footer: Active Profile & Account */}
        <div className="space-y-2 border-t border-[var(--ap-border)] p-3">
          <Link
            to="/onboarding"
            className="ap-btn-interactive flex min-h-[48px] items-center justify-between gap-2 rounded-xl border border-[var(--ap-border)] bg-[var(--ap-bg-subtle)] px-3 py-2 text-xs font-semibold text-[var(--ap-text)] hover:border-[var(--ap-primary)]"
          >
            <span className="min-w-0 truncate">{presetShort}</span>
            <span className="rounded-full bg-[var(--ap-primary-soft)] px-2 py-0.5 text-[11px] font-bold uppercase text-[var(--ap-primary)]">
              {language}
            </span>
          </Link>

          {user ? (
            <button
              type="button"
              onClick={logout}
              title={`Signed in as ${user.displayName} (${user.email}) — click to sign out`}
              className="ap-btn-interactive flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl border border-[var(--ap-border)] bg-[var(--ap-surface)] px-3 text-xs font-semibold text-[var(--ap-text)] hover:border-[var(--ap-primary)]"
            >
              <span className="truncate">{user.displayName}</span>
              <LogOut className="h-4 w-4 shrink-0 text-[var(--ap-text-muted)]" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={openAuthModal}
              className="ap-btn-interactive flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-[var(--ap-border-strong)]/60 bg-[var(--ap-surface)] px-3 text-xs font-bold text-[var(--ap-primary)] hover:border-[var(--ap-primary)] hover:bg-[var(--ap-primary-soft)]"
            >
              <LogIn className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Sign in</span>
            </button>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact Sticky Top Bar */}
        <header className="no-print ap-glass sticky top-0 z-30 border-b border-[var(--ap-border)]">
          <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-3 sm:px-6 lg:px-8">
            {/* Mobile Brand (< lg) */}
            <Link
              to="/"
              className="inline-flex min-h-[48px] shrink-0 items-center gap-2 rounded-xl pr-1 text-[var(--ap-text)] transition-opacity hover:opacity-90 lg:hidden"
            >
              <span
                className="ap-luminous-orb ap-luminous-orb-sm flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                aria-hidden="true"
              >
                <Sparkles className="h-4 w-4" />
              </span>
              <span className="text-sm font-extrabold tracking-tight sm:text-base">
                {t('appName')}
              </span>
            </Link>

            {/* Desktop Current Section Indicator (>= lg) */}
            <div className="hidden min-w-0 items-center gap-2 lg:flex">
              <span className="truncate text-sm font-bold text-[var(--ap-text-secondary)]">
                {currentSectionLabel}
              </span>
            </div>

            {/* Right Controls (strictly >= 48x48px and compact on 390px) */}
            <div className="flex items-center gap-1 sm:gap-2">
              <button
                type="button"
                onClick={openPrefsModal}
                data-testid="open-a11y-prefs-btn"
                aria-label="Accessibility and display preferences"
                title="Accessibility and display preferences"
                className={`ap-btn-interactive inline-flex h-12 w-12 shrink-0 items-center justify-center gap-1.5 rounded-full border text-xs font-bold shadow-2xs sm:w-auto sm:px-3.5 ${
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
                className="ap-btn-interactive inline-flex h-12 w-12 shrink-0 items-center justify-center gap-1.5 rounded-full border border-[var(--ap-primary-border)] bg-[var(--ap-primary-soft)] text-xs font-bold text-[var(--ap-primary)] shadow-2xs hover:border-[var(--ap-primary)] hover:bg-[var(--ap-primary)] hover:text-[var(--ap-primary-fg)] sm:w-auto sm:px-3.5"
              >
                <Headphones className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="sr-only sm:not-sr-only">{t('navGuide')}</span>
              </button>

              <Link
                to="/onboarding"
                title="Change mobility profile or language"
                className="ap-btn-interactive inline-flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-[var(--ap-border-strong)]/60 bg-[var(--ap-surface)] px-2 text-xs font-semibold text-[var(--ap-text)] shadow-2xs hover:border-[var(--ap-primary)] sm:px-3.5 sm:text-sm lg:hidden"
              >
                <span className="sr-only">Active profile: {presetShort}. Language: </span>
                <span className="rounded-full bg-[var(--ap-primary-soft)] px-1.5 py-0.5 text-[11px] font-bold uppercase text-[var(--ap-primary)] sm:px-2">
                  {language}
                </span>
              </Link>

              <button
                type="button"
                onClick={toggleTheme}
                title={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
                className="ap-btn-interactive inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[var(--ap-border)] bg-[var(--ap-surface)] text-[var(--ap-text-muted)] shadow-2xs hover:border-[var(--ap-primary)] hover:text-[var(--ap-text)]"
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
          className="mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-5 focus:outline-none sm:px-6 lg:px-8 lg:pb-14 lg:pt-7"
        >
          <div key={pathname} className="ap-page-enter">
            {children}
          </div>
        </main>
      </div>

      {/* Mobile Bottom Navigation (< 1024px) */}
      <nav
        aria-label="Primary navigation"
        className="no-print ap-glass fixed bottom-0 left-0 right-0 z-30 border-t border-[var(--ap-border)] pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <div className="mx-auto grid max-w-lg grid-cols-5 px-1 py-1">
          {mobileNavItems.map(({ to, label, Icon, active }) => (
            <Link
              key={to}
              to={to}
              aria-current={active ? 'page' : undefined}
              className={`flex min-h-[58px] flex-col items-center justify-center gap-1 rounded-2xl px-1 py-1.5 text-[11px] font-semibold transition-colors ${
                active
                  ? 'bg-[var(--ap-primary-soft)] font-bold text-[var(--ap-primary)]'
                  : 'text-[var(--ap-text-muted)] hover:bg-[var(--ap-surface-muted)]'
              }`}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span className="truncate">{label}</span>
            </Link>
          ))}

          <button
            ref={moreBtnRef}
            type="button"
            aria-expanded={moreOpen}
            aria-controls="mobile-more-drawer"
            data-testid="mobile-more-nav-btn"
            onClick={() => setMoreOpen(true)}
            className={`flex min-h-[58px] flex-col items-center justify-center gap-1 rounded-2xl px-1 py-1.5 text-[11px] font-semibold transition-colors ${
              moreActive
                ? 'bg-[var(--ap-primary-soft)] font-bold text-[var(--ap-primary)]'
                : 'text-[var(--ap-text-muted)] hover:bg-[var(--ap-surface-muted)]'
            }`}
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
            <span>{t('navMore')}</span>
          </button>
        </div>
      </nav>

      {/* Mobile "More" Slide-Up Drawer */}
      {moreOpen && (
        <div
          id="mobile-more-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="More navigation options"
          className="fixed inset-0 z-50 flex items-end bg-slate-950/50 backdrop-blur-xs lg:hidden"
          onClick={() => {
            setMoreOpen(false);
            window.requestAnimationFrame(() => moreBtnRef.current?.focus());
          }}
        >
          <div
            className="ap-animate-fade-up w-full rounded-t-3xl border-t border-[var(--ap-border)] bg-[var(--ap-surface)] p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-[var(--ap-shadow-md)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-extrabold text-[var(--ap-text)]">More sections</h2>
              <button
                ref={moreCloseRef}
                type="button"
                aria-label="Close menu"
                onClick={() => {
                  setMoreOpen(false);
                  window.requestAnimationFrame(() => moreBtnRef.current?.focus());
                }}
                className="inline-flex h-12 w-12 items-center justify-center rounded-full border border-[var(--ap-border)] bg-[var(--ap-surface-muted)] text-[var(--ap-text)]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-2">
              <Link
                to="/map"
                className={`flex min-h-[52px] items-center gap-3 rounded-2xl border px-4 text-sm font-bold ${
                  isMapActive
                    ? 'border-[var(--ap-primary)] bg-[var(--ap-primary-soft)] text-[var(--ap-primary)]'
                    : 'border-[var(--ap-border)] bg-[var(--ap-bg-subtle)] text-[var(--ap-text)]'
                }`}
              >
                <MapIcon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>{t('navMap')} — Nearby entrances</span>
              </Link>

              <Link
                to="/pulse"
                className={`flex min-h-[52px] items-center gap-3 rounded-2xl border px-4 text-sm font-bold ${
                  isPulseActive
                    ? 'border-[var(--ap-primary)] bg-[var(--ap-primary-soft)] text-[var(--ap-primary)]'
                    : 'border-[var(--ap-border)] bg-[var(--ap-bg-subtle)] text-[var(--ap-text)]'
                }`}
              >
                <Radio className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>{t('navPulse')} — Live 6-hour reports</span>
              </Link>

              <Link
                to="/assistance"
                className={`flex min-h-[52px] items-center gap-3 rounded-2xl border px-4 text-sm font-bold ${
                  isAssistanceActive
                    ? 'border-[var(--ap-primary)] bg-[var(--ap-primary-soft)] text-[var(--ap-primary)]'
                    : 'border-[var(--ap-border)] bg-[var(--ap-bg-subtle)] text-[var(--ap-text)]'
                }`}
              >
                <HandHelping className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>{t('navAssistance')} — Verification requests</span>
              </Link>

              <Link
                to="/demos"
                className={`flex min-h-[52px] items-center gap-3 rounded-2xl border px-4 text-sm font-bold ${
                  isDemosActive
                    ? 'border-[var(--ap-primary)] bg-[var(--ap-primary-soft)] text-[var(--ap-primary)]'
                    : 'border-[var(--ap-border)] bg-[var(--ap-bg-subtle)] text-[var(--ap-text)]'
                }`}
              >
                <FlaskConical className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>Demo Library — Simulated entrances</span>
              </Link>

              <div className="pt-2">
                {user ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      logout();
                    }}
                    className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-sm font-bold text-[var(--ap-text)]"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    <span>Sign out ({user.displayName})</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      openAuthModal();
                    }}
                    className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-[var(--ap-primary)] px-4 text-sm font-bold text-[var(--ap-primary-fg)]"
                  >
                    <LogIn className="h-4 w-4" aria-hidden="true" />
                    <span>Sign in to record or verify</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <AccessibilityPreferencesModal />
    </div>
  );
}
