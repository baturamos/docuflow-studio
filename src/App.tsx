import React, { useCallback, useEffect, useState } from 'react';
import { Lock, X, Loader2 } from 'lucide-react';
import { I18nProvider, useI18n } from './i18n';
import type { Theme, ToastItem } from './types';
import { Header } from './components/Header';
import { ToastContainer } from './components/ToastContainer';
import { PdfEditorMode } from './components/editor/PdfEditorMode';
import {
  clearStoredAdminPassword,
  getStoredAdminPassword,
  setStoredAdminPassword,
  verifyAdminPassword,
} from './utils/templateStore';

const THEME_STORAGE_KEY = 'docuflow_theme';

function getInitialTheme(): Theme {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

const StudioApp: React.FC = () => {
  const { t } = useI18n();

  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [homeSignal, setHomeSignal] = useState<number>(0);

  // Admin session state (password verified strictly against /api/admin-check)
  const [adminPassword, setAdminPassword] = useState<string | null>(null);
  const [showAdminModal, setShowAdminModal] = useState<boolean>(false);
  const [passwordInput, setPasswordInput] = useState<string>('');
  const [adminError, setAdminError] = useState<string | null>(null);
  const [isVerifyingAdmin, setIsVerifyingAdmin] = useState<boolean>(false);

  const isAdmin = Boolean(adminPassword);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  // Restore existing sessionStorage admin session silently if still valid on server
  useEffect(() => {
    const stored = getStoredAdminPassword();
    if (!stored) return;

    let cancelled = false;
    void verifyAdminPassword(stored).then((result) => {
      if (cancelled) return;
      if (result.ok) {
        setAdminPassword(stored);
      } else {
        clearStoredAdminPassword();
        setAdminPassword(null);
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  // Hidden keyboard shortcut: Ctrl + Shift + A opens Admin login modal (Esc closes it)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        if (!isAdmin) {
          setPasswordInput('');
          setAdminError(null);
          setShowAdminModal(true);
        }
        return;
      }

      if (e.key === 'Escape' && showAdminModal && !isVerifyingAdmin) {
        setShowAdminModal(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isAdmin, isVerifyingAdmin, showAdminModal]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const addToast = useCallback((type: 'success' | 'info' | 'error', message: string) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, type, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3600);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const handleGoHome = useCallback(() => {
    setHomeSignal((n) => n + 1);
  }, []);

  const handleAdminLogout = useCallback(() => {
    clearStoredAdminPassword();
    setAdminPassword(null);
    addToast('info', t.admin.logoutToast);
  }, [addToast, t.admin.logoutToast]);

  const handleAdminUnauthorized = useCallback(() => {
    clearStoredAdminPassword();
    setAdminPassword(null);
    addToast('error', t.admin.sessionExpiredToast);
  }, [addToast, t.admin.sessionExpiredToast]);

  const handleAdminLoginSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      const candidate = passwordInput.trim();
      if (!candidate || isVerifyingAdmin) return;

      setIsVerifyingAdmin(true);
      setAdminError(null);
      try {
        const result = await verifyAdminPassword(candidate);
        if (result.ok) {
          setStoredAdminPassword(candidate);
          setAdminPassword(candidate);
          setShowAdminModal(false);
          setPasswordInput('');
          addToast('success', t.admin.loginSuccessToast);
        } else if (result.error === 'SERVER_ERROR') {
          setAdminError(t.admin.serverError);
        } else if (result.error === 'API_UNAVAILABLE') {
          setAdminError(t.admin.apiUnavailable);
        } else {
          setAdminError(t.admin.invalidPassword);
        }
      } finally {
        setIsVerifyingAdmin(false);
      }
    },
    [
      addToast,
      isVerifyingAdmin,
      passwordInput,
      t.admin.apiUnavailable,
      t.admin.invalidPassword,
      t.admin.loginSuccessToast,
      t.admin.serverError,
    ]
  );

  return (
    <div className="h-full flex flex-col bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden relative">
      <Header
        theme={theme}
        onToggleTheme={toggleTheme}
        onBrandClick={handleGoHome}
        isAdmin={isAdmin}
        onAdminLogout={handleAdminLogout}
      />

      <PdfEditorMode
        onToast={addToast}
        homeSignal={homeSignal}
        isAdmin={isAdmin}
        adminPassword={adminPassword}
        onAdminUnauthorized={handleAdminUnauthorized}
      />

      {/* Discreet corner lock button for hidden Admin entry */}
      {!isAdmin && (
        <button
          type="button"
          onClick={() => {
            setPasswordInput('');
            setAdminError(null);
            setShowAdminModal(true);
          }}
          title={t.admin.lockTooltip}
          aria-label={t.admin.lockTooltip}
          className="fixed bottom-3 right-3 z-30 w-7 h-7 rounded-lg flex items-center justify-center text-slate-400/45 hover:text-slate-600 dark:text-slate-500/35 dark:hover:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800/70 transition-all"
        >
          <Lock className="w-3.5 h-3.5" />
        </button>
      )}

      {/* Minimal Admin Password Modal */}
      {showAdminModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            if (!isVerifyingAdmin) setShowAdminModal(false);
          }}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center">
                  <Lock className="w-4 h-4" />
                </div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  {t.admin.modalTitle}
                </h2>
              </div>
              <button
                type="button"
                disabled={isVerifyingAdmin}
                onClick={() => setShowAdminModal(false)}
                className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleAdminLoginSubmit(e)} className="p-5 space-y-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t.admin.modalSubtitle}
              </p>

              <div>
                <label
                  htmlFor="admin-password-input"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5"
                >
                  {t.admin.passwordLabel}
                </label>
                <input
                  id="admin-password-input"
                  type="password"
                  autoFocus
                  autoComplete="current-password"
                  required
                  value={passwordInput}
                  onChange={(e) => {
                    setPasswordInput(e.target.value);
                    if (adminError) setAdminError(null);
                  }}
                  placeholder={t.admin.passwordPlaceholder}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500"
                />
                {adminError && (
                  <p className="mt-1.5 text-xs font-medium text-rose-600 dark:text-rose-400">
                    {adminError}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={isVerifyingAdmin}
                  onClick={() => setShowAdminModal(false)}
                  className="h-9 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-40"
                >
                  {t.admin.cancelButton}
                </button>
                <button
                  type="submit"
                  disabled={isVerifyingAdmin || passwordInput.trim().length === 0}
                  className="h-9 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold shadow-sm inline-flex items-center gap-1.5 transition-colors"
                >
                  {isVerifyingAdmin ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{t.admin.verifying}</span>
                    </>
                  ) : (
                    <span>{t.admin.loginButton}</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <I18nProvider>
      <StudioApp />
    </I18nProvider>
  );
};

export default App;
