import React from 'react';
import { Moon, Sun, ShieldCheck, Sparkles, Shield, LogOut } from 'lucide-react';
import { useI18n } from '../i18n';
import type { Theme } from '../types';

interface HeaderProps {
  theme: Theme;
  onToggleTheme: () => void;
  onBrandClick?: () => void;
  isAdmin?: boolean;
  onAdminLogout?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  theme,
  onToggleTheme,
  onBrandClick,
  isAdmin = false,
  onAdminLogout,
}) => {
  const { lang, setLang, t } = useI18n();

  return (
    <header className="h-14 shrink-0 border-b border-slate-200/90 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-3 sm:px-5 flex items-center justify-between gap-3 z-30">
      {/* Brand */}
      <button
        type="button"
        onClick={onBrandClick}
        className="flex items-center gap-2.5 min-w-0 text-left group focus:outline-none"
      >
        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-600 to-blue-500 flex items-center justify-center shadow-sm shrink-0 group-hover:scale-105 transition-transform">
          <Sparkles className="w-4 h-4 text-white" />
        </div>
        <div className="leading-tight truncate">
          <div className="flex items-center gap-2">
            <span className="font-bold text-sm sm:text-base tracking-tight text-slate-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
              {t.app.name}
            </span>
            <span
              title={t.app.localOnlyTooltip}
              className="hidden sm:inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70"
            >
              <ShieldCheck className="w-3 h-3" />
              {t.app.localOnlyBadge}
            </span>
          </div>
          <p className="hidden md:block text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {t.app.tagline}
          </p>
        </div>
      </button>

      {/* Admin Badge, Language & Theme Controls */}
      <div className="flex items-center gap-2 shrink-0">
        {isAdmin && onAdminLogout && (
          <button
            type="button"
            onClick={onAdminLogout}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/60 dark:hover:bg-amber-900/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 text-xs font-semibold transition-colors"
          >
            <Shield className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">{t.admin.badgeExit}</span>
            <LogOut className="w-3 h-3 shrink-0 opacity-80" />
          </button>
        )}

        {/* Prominent TR | 中文 Switcher */}
        <div
          role="group"
          aria-label={t.nav.languageLabel}
          className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
        >
          <button
            type="button"
            onClick={() => setLang('tr')}
            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all ${
              lang === 'tr'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            TR
          </button>
          <button
            type="button"
            onClick={() => setLang('zh')}
            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all ${
              lang === 'zh'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            中文
          </button>
        </div>

        {/* Theme Switcher */}
        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'dark' ? t.nav.switchThemeLight : t.nav.switchThemeDark}
          className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-colors"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
        </button>
      </div>
    </header>
  );
};
