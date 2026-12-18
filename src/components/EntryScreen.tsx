import React, { useState } from 'react';
import { ArrowRight, Check, Plus, Users, X } from 'lucide-react';
import type { Gender, UserPreferences, WantGender } from '../types';
import { GenderGlyph, StereoLogo } from './BrandMark';
import { PWAInstallButton } from './PWAInstallButton';
import { ThemeControls } from './ThemeControls';
import type { ColorTheme, ThemeMode } from '../lib/identity';
import { useVisualViewport } from '../hooks/useVisualViewport';
import { unlockAudio } from '../lib/sound';

const PRESET_INTERESTS = [
  'cricket',
  'music',
  'movies',
  'gaming',
  'study',
  'travel',
  'tech',
  'anime',
  'coding',
  'coffee',
];

interface EntryScreenProps {
  initialPrefs: Partial<UserPreferences>;
  onlineCount: number;
  themeMode: ThemeMode;
  colorTheme: ColorTheme;
  onToggleThemeMode: () => void;
  onSelectColorTheme: (theme: ColorTheme) => void;
  onOpenRules: () => void;
  onOpenAdmin: () => void;
  onStartChat: (prefs: UserPreferences) => void;
  errorMessage: string | null;
}

export const EntryScreen: React.FC<EntryScreenProps> = ({
  initialPrefs,
  onlineCount,
  themeMode,
  colorTheme,
  onToggleThemeMode,
  onSelectColorTheme,
  onOpenRules,
  onOpenAdmin,
  onStartChat,
  errorMessage,
}) => {
  const [gender, setGender] = useState<Gender | null>(initialPrefs.gender ?? null);
  const [wantGender, setWantGender] = useState<WantGender>(initialPrefs.wantGender ?? 'anyone');
  const [interests, setInterests] = useState<string[]>(initialPrefs.interests ?? []);
  const [customTag, setCustomTag] = useState('');
  const [agreed18, setAgreed18] = useState<boolean>(initialPrefs.agreed18 ?? false);
  const [localError, setLocalError] = useState<string | null>(null);
  const viewport = useVisualViewport();

  const toggleInterest = (tag: string) => {
    setLocalError(null);
    const clean = tag.trim().toLowerCase();
    if (interests.includes(clean)) {
      setInterests(interests.filter((t) => t !== clean));
      return;
    }
    if (interests.length >= 5) {
      setLocalError('Max 5 interests');
      return;
    }
    setInterests([...interests, clean]);
  };

  const handleAddCustomTag = () => {
    setLocalError(null);
    const clean = customTag
      .toLowerCase()
      .replace(/[^a-z0-9\u0980-\u09FF\s-]/g, '')
      .trim()
      .slice(0, 24);
    if (clean.length < 2) return;
    if (interests.includes(clean)) {
      setCustomTag('');
      return;
    }
    if (interests.length >= 5) {
      setLocalError('Max 5 interests');
      return;
    }
    setInterests([...interests, clean]);
    setCustomTag('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    unlockAudio();
    if (!gender) {
      setLocalError('Select Male or Female');
      return;
    }
    if (!agreed18) {
      setLocalError('Confirm 18+ and agree');
      return;
    }
    setLocalError(null);
    onStartChat({ gender, wantGender, interests, agreed18 });
  };

  const activeError = localError || errorMessage;
  const formattedOnline = onlineCount.toLocaleString();

  return (
    <div
      style={
        viewport.height !== null
          ? { height: `${viewport.height}px`, top: `${viewport.offsetTop}px` }
          : { height: '100dvh', top: '0px' }
      }
      className="fixed inset-x-0 flex flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]"
    >
      {/* Fixed Solid Header */}
      <header className="shrink-0 z-40 w-full border-b border-[var(--border-color)] bg-[var(--bg-surface)] pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 sm:px-6 h-16">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex items-center gap-2.5 shrink-0">
              <StereoLogo size="sm" />
              <span className="font-display text-xl font-bold tracking-tight whitespace-nowrap">
                Strandom
              </span>
            </div>

            <div
              aria-label={`${formattedOnline} users online`}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] font-mono-tabular whitespace-nowrap"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
              <span>{formattedOnline} online</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <PWAInstallButton />
            <ThemeControls
              mode={themeMode}
              colorTheme={colorTheme}
              onToggleMode={onToggleThemeMode}
              onSelectColorTheme={onSelectColorTheme}
            />
          </div>
        </div>
      </header>

      {/* Scrollable Content Below Header */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain flex flex-col">
        <main className="flex-1 flex items-center justify-center px-4 py-4 sm:py-8">
        <form
          onSubmit={handleSubmit}
          className="w-full max-w-md rounded-3xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-5 sm:p-7 shadow-lg shadow-black/5 dark:shadow-black/25 space-y-6"
        >
          {/* 1. I am */}
          <div className="space-y-2.5">
            <span className="block text-xs font-semibold tracking-wide text-[var(--text-muted)]">
              I am
            </span>
            <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="I am">
              {(['male', 'female'] as const).map((option) => {
                const active = gender === option;
                return (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => {
                      setGender(option);
                      setLocalError(null);
                    }}
                    className={`min-h-[48px] rounded-full px-4 py-2.5 text-sm font-semibold transition-all cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap border ${
                      active
                        ? 'border-transparent bg-[var(--accent)] text-[var(--accent-on)] shadow-md shadow-black/10'
                        : 'border-[var(--border-color)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <GenderGlyph gender={option} className="w-4 h-4" />
                    <span className="capitalize">{option}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Looking for */}
          <div className="space-y-2.5">
            <span className="block text-xs font-semibold tracking-wide text-[var(--text-muted)]">
              Looking for
            </span>
            <div
              className="grid grid-cols-3 gap-2"
              role="radiogroup"
              aria-label="Looking for"
            >
              {(['male', 'female', 'anyone'] as const).map((option) => {
                const active = wantGender === option;
                return (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => {
                      setWantGender(option);
                      setLocalError(null);
                    }}
                    className={`min-h-[46px] rounded-full px-3 py-2 text-xs sm:text-sm font-semibold transition-all cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap border ${
                      active
                        ? 'border-transparent bg-[var(--accent)] text-[var(--accent-on)] shadow-md shadow-black/10'
                        : 'border-[var(--border-color)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {option === 'anyone' ? (
                      <Users className="w-3.5 h-3.5" />
                    ) : (
                      <GenderGlyph gender={option} className="w-3.5 h-3.5" />
                    )}
                    <span className="capitalize">{option}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Interests */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold tracking-wide text-[var(--text-muted)]">
                Interests
              </span>
              <span className="text-xs font-mono-tabular text-[var(--text-muted)]">
                {interests.length}/5
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {interests
                .filter((t) => !PRESET_INTERESTS.includes(t))
                .map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleInterest(tag)}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-on)] px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer"
                  >
                    <span>{tag}</span>
                    <X className="w-3.5 h-3.5" />
                  </button>
                ))}

              {PRESET_INTERESTS.map((tag) => {
                const active = interests.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleInterest(tag)}
                    className={`min-h-[38px] rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer border ${
                      active
                        ? 'border-transparent bg-[var(--accent)] text-[var(--accent-on)]'
                        : 'border-[var(--border-color)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>

            <div className="flex gap-2 pt-1">
              <input
                type="text"
                value={customTag}
                maxLength={24}
                onChange={(e) => setCustomTag(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCustomTag();
                  }
                }}
                placeholder="Custom tag..."
                aria-label="Custom interest tag"
                className="flex-1 min-h-[44px] rounded-full border border-[var(--border-color)] bg-[var(--bg-elevated)] px-4 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
              <button
                type="button"
                onClick={handleAddCustomTag}
                aria-label="Add interest"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full border border-[var(--border-color)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* 4. 18+ Checkbox */}
          <label className="flex items-center gap-3 min-h-[44px] cursor-pointer select-none">
            <button
              type="button"
              role="checkbox"
              aria-checked={agreed18}
              onClick={() => {
                setAgreed18(!agreed18);
                setLocalError(null);
              }}
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                agreed18
                  ? 'border-transparent bg-[var(--accent)] text-[var(--accent-on)]'
                  : 'border-[var(--border-color)] bg-[var(--bg-elevated)]'
              }`}
            >
              {agreed18 && <Check className="w-4 h-4 stroke-[2.5]" />}
            </button>
            <span className="text-sm font-medium text-[var(--text-secondary)]">
              18+ and I agree
            </span>
          </label>

          {activeError && (
            <div
              role="alert"
              className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs font-semibold text-rose-600 dark:text-rose-300 text-center"
            >
              {activeError}
            </div>
          )}

          {/* 5. Start Button */}
          <button
            type="submit"
            className="w-full min-h-[52px] rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-on)] px-6 py-3.5 text-base font-semibold shadow-md shadow-black/15 active:scale-[0.98] transition-all flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>Start</span>
            <ArrowRight className="w-5 h-5" />
          </button>
        </form>
      </main>

      {/* Quiet Bottom Links */}
      <footer className="shrink-0 py-4 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto max-w-md flex items-center justify-center gap-6 text-xs text-[var(--text-muted)]">
          <button
            type="button"
            onClick={onOpenRules}
            className="min-h-[44px] px-2 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            Rules & Terms
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={onOpenAdmin}
            className="min-h-[44px] px-2 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            Admin
          </button>
        </div>
      </footer>
      </div>
    </div>
  );
};
