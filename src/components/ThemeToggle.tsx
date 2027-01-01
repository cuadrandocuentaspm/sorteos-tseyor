'use client';

import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

export type AppTheme = 'dark' | 'light';

export const THEME_STORAGE_KEY = 'tseyor_theme';

function readInitialTheme(): AppTheme {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.dataset.theme;
    if (attr === 'light' || attr === 'dark') return attr;
  }
  return 'dark';
}

export default function ThemeToggle() {
  const [theme, setTheme] = useState<AppTheme>('dark');

  useEffect(() => {
    setTheme(readInitialTheme());
  }, []);

  const toggle = () => {
    const next: AppTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
    window.dispatchEvent(new CustomEvent('tseyor-theme-change', { detail: next }));
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
      title={theme === 'dark' ? 'Modo claro' : 'Modo oscuro'}
      className="theme-toggle-btn inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-slate-900/70 text-sky-200 transition hover:border-sky-400/45 hover:text-white"
    >
      {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
    </button>
  );
}
