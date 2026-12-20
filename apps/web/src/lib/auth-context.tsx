import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { LogIn, ShieldCheck, UserPlus, X } from 'lucide-react';
import {
  getCurrentUser,
  loginAccount,
  readStoredAuthSession,
  registerAccount,
  writeStoredAuthSession,
  type AuthUser,
} from './api';
import { useAnnouncer } from './live-region';
import { BigButton } from '../components/BigButton';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  authModalOpen: boolean;
  openAuthModal: () => void;
  closeAuthModal: () => void;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, displayName: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: false,
  authModalOpen: false,
  openAuthModal: () => undefined,
  closeAuthModal: () => undefined,
  login: async () => undefined,
  register: async () => undefined,
  logout: () => undefined,
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const { announce } = useAnnouncer();
  const [user, setUser] = useState<AuthUser | null>(() => readStoredAuthSession()?.user ?? null);
  const [loading, setLoading] = useState<boolean>(() => Boolean(readStoredAuthSession()?.token));
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const stored = readStoredAuthSession();
    if (!stored) {
      setLoading(false);
      return;
    }
    let active = true;
    getCurrentUser()
      .then((res) => {
        if (active) setUser(res.user);
      })
      .catch(() => {
        if (active) {
          writeStoredAuthSession(null);
          setUser(null);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!authModalOpen) return;
    closeBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setAuthModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authModalOpen]);

  const openAuthModal = useCallback(() => {
    setError(null);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setError(null);
    setAuthModalOpen(false);
  }, []);

  const login = useCallback(
    async (nextEmail: string, nextPassword: string) => {
      const session = await loginAccount({ email: nextEmail, password: nextPassword });
      writeStoredAuthSession(session);
      setUser(session.user);
      announce(`Signed in as ${session.user.displayName}.`);
    },
    [announce],
  );

  const register = useCallback(
    async (nextEmail: string, nextPassword: string, nextName: string) => {
      const session = await registerAccount({
        email: nextEmail,
        password: nextPassword,
        displayName: nextName,
      });
      writeStoredAuthSession(session);
      setUser(session.user);
      announce(`Account created. Signed in as ${session.user.displayName}.`);
    },
    [announce],
  );

  const logout = useCallback(() => {
    writeStoredAuthSession(null);
    setUser(null);
    announce('Signed out.');
  }, [announce]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'register') {
        await register(email, password, displayName);
      } else {
        await login(email, password);
      }
      setPassword('');
      setAuthModalOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      setError(msg);
      announce(msg, 'assertive');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        authModalOpen,
        openAuthModal,
        closeAuthModal,
        login,
        register,
        logout,
      }}
    >
      {children}

      {authModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="auth-modal-heading"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeAuthModal();
          }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-3 backdrop-blur-sm sm:items-center"
        >
          <div className="w-full max-w-md rounded-3xl border border-[var(--ap-border)] bg-[var(--ap-bg)] p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--ap-primary)]">
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  <span>Verified Contributor Access</span>
                </p>
                <h2 id="auth-modal-heading" className="text-xl font-extrabold text-[var(--ap-text)]">
                  {mode === 'login' ? 'Sign in to AccessPulse' : 'Create contributor account'}
                </h2>
              </div>
              <button
                ref={closeBtnRef}
                type="button"
                aria-label="Close sign-in dialog"
                onClick={closeAuthModal}
                className="flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center rounded-full border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] text-[var(--ap-text)]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 rounded-full border border-[var(--ap-border)] bg-[var(--ap-surface-muted)] p-1">
              <button
                type="button"
                aria-pressed={mode === 'login'}
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-full text-xs font-bold transition-colors ${
                  mode === 'login'
                    ? 'bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                    : 'text-[var(--ap-text-secondary)] hover:text-[var(--ap-text)]'
                }`}
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sign in</span>
              </button>
              <button
                type="button"
                aria-pressed={mode === 'register'}
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className={`inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-full text-xs font-bold transition-colors ${
                  mode === 'register'
                    ? 'bg-[var(--ap-primary)] text-[var(--ap-primary-fg)]'
                    : 'text-[var(--ap-text-secondary)] hover:text-[var(--ap-text)]'
                }`}
              >
                <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Create account</span>
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              {mode === 'register' && (
                <div>
                  <label
                    htmlFor="auth-display-name"
                    className="mb-1 block text-xs font-semibold text-[var(--ap-text-secondary)]"
                  >
                    Your name
                  </label>
                  <input
                    id="auth-display-name"
                    type="text"
                    required
                    minLength={2}
                    autoComplete="name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g., Asha Kulkarni"
                    className="min-h-[48px] w-full rounded-2xl border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-sm text-[var(--ap-text)]"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-email"
                  className="mb-1 block text-xs font-semibold text-[var(--ap-text-secondary)]"
                >
                  Email address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="min-h-[48px] w-full rounded-2xl border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-sm text-[var(--ap-text)]"
                />
              </div>

              <div>
                <label
                  htmlFor="auth-password"
                  className="mb-1 block text-xs font-semibold text-[var(--ap-text-secondary)]"
                >
                  Password {mode === 'register' ? '(at least 8 characters)' : ''}
                </label>
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={mode === 'register' ? 8 : 1}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="min-h-[48px] w-full rounded-2xl border border-[var(--ap-border-strong)] bg-[var(--ap-surface)] px-4 text-sm text-[var(--ap-text)]"
                />
              </div>

              {error && (
                <p
                  role="alert"
                  className="rounded-2xl border border-[var(--ap-not-usable-border)]/45 bg-[var(--ap-not-usable-bg)] p-3 text-xs font-bold text-[var(--ap-not-usable-text)]"
                >
                  {error}
                </p>
              )}

              <BigButton type="submit" fullWidth disabled={submitting}>
                {submitting
                  ? 'Please wait…'
                  : mode === 'login'
                    ? 'Sign in'
                    : 'Create contributor account'}
              </BigButton>
            </form>
          </div>
        </div>
      )}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
