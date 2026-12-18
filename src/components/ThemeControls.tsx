import React, { useEffect, useRef, useState } from 'react';
import { Check, Moon, Palette, Sun } from 'lucide-react';
import { COLOR_THEMES, type ColorTheme, type ThemeMode } from '../lib/identity';

interface ThemeControlsProps {
  mode: ThemeMode;
  colorTheme: ColorTheme;
  onToggleMode: () => void;
  onSelectColorTheme: (theme: ColorTheme) => void;
}

export const ThemeControls: React.FC<ThemeControlsProps> = ({
  mode,
  colorTheme,
  onToggleMode,
  onSelectColorTheme,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative flex items-center gap-1.5 shrink-0">
      <button
        type="button"
        onClick={onToggleMode}
        aria-label={mode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
      >
        {mode === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
      </button>

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Choose color theme"
        aria-expanded={open}
        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
      >
        <Palette className="w-4 h-4" />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Color themes"
          className="absolute right-0 top-full mt-2 w-44 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-1.5 shadow-xl z-50"
        >
          {COLOR_THEMES.map((item) => {
            const active = colorTheme === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => {
                  onSelectColorTheme(item.id);
                  setOpen(false);
                }}
                className={`w-full min-h-[40px] flex items-center justify-between gap-2 rounded-xl px-3 text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <span
                    className="w-3.5 h-3.5 rounded-full ring-1 ring-black/15 dark:ring-white/20 shrink-0"
                    style={{ backgroundColor: item.swatch }}
                  />
                  <span>{item.label}</span>
                </span>
                {active && <Check className="w-3.5 h-3.5" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
