import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { UserPreferences } from '../types';
import { StereoLogo } from './BrandMark';

interface WaitingScreenProps {
  preferences: UserPreferences;
  relaxedAfterMs: number;
  onCancel: () => void;
}

export const WaitingScreen: React.FC<WaitingScreenProps> = ({
  preferences,
  relaxedAfterMs,
  onCancel,
}) => {
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    const start = Date.now();
    const timer = setInterval(() => {
      setElapsedMs(Date.now() - start);
    }, 500);
    return () => clearInterval(timer);
  }, []);

  const isRelaxed = elapsedMs >= relaxedAfterMs;
  const hasInterests = preferences.interests.length > 0;

  return (
    <div className="h-[100dvh] flex flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)] px-4 py-6 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center text-center">
        <div className="mb-8 flex items-center gap-2.5">
          <StereoLogo size="sm" />
          <span className="font-display text-xl font-bold tracking-tight">Strandom</span>
        </div>

        <div aria-hidden="true" className="mb-8 flex h-16 items-center justify-center gap-2">
          {[0, 150, 300, 450, 300, 150, 0].map((delay, idx) => (
            <span
              key={idx}
              style={{ animationDelay: `${delay}ms`, backgroundColor: 'var(--accent)' }}
              className="w-2 h-12 rounded-full animate-wave-bar"
            />
          ))}
        </div>

        <h1 className="font-display text-2xl font-bold tracking-tight">
          Looking for a stranger...
        </h1>

        <p className="mt-2 text-xs font-medium text-[var(--text-muted)]">
          {hasInterests && !isRelaxed
            ? 'Matching interests'
            : hasInterests && isRelaxed
              ? 'Matching anyone compatible'
              : 'Connecting'}
        </p>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5 text-xs text-[var(--text-secondary)]">
          <span className="capitalize">{preferences.gender}</span>
          <span aria-hidden="true">·</span>
          <span className="capitalize">{preferences.wantGender}</span>
          {hasInterests && (
            <>
              <span aria-hidden="true">·</span>
              <span>{preferences.interests.join(', ')}</span>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={onCancel}
          className="mt-10 min-h-[48px] inline-flex items-center justify-center gap-2 rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] px-7 py-3 text-sm font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
          <span>Cancel</span>
        </button>
      </div>
    </div>
  );
};
