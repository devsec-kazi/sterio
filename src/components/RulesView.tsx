import React from 'react';
import { ArrowLeft, Ban, Link2Off, Lock, ShieldAlert } from 'lucide-react';
import { StereoLogo } from './BrandMark';

interface RulesViewProps {
  onBack: () => void;
}

export const RulesView: React.FC<RulesViewProps> = ({ onBack }) => {
  const items = [
    { icon: ShieldAlert, title: '18+ Only', text: 'Adults only.' },
    { icon: Link2Off, title: 'No Links or Contacts', text: 'URLs, handles, phones, and emails are blocked.' },
    { icon: Ban, title: 'No Abuse', text: '3 blocked messages = temporary or permanent ban.' },
    { icon: Lock, title: 'Anonymous', text: 'Chats stay in memory unless reported.' },
  ];

  return (
    <div className="h-[100dvh] flex flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="shrink-0 border-b border-[var(--border-color)] bg-[var(--bg-surface)] z-30 pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-4 px-4 h-16">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-full px-3 text-sm font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>

          <div className="flex items-center gap-2">
            <StereoLogo size="sm" />
            <span className="font-display text-lg font-bold">Rules</span>
          </div>
        </div>
      </header>

      <main className="flex-1 min-h-0 overflow-y-auto overscroll-contain w-full">
        <div className="mx-auto max-w-2xl px-4 py-8 pb-[max(2rem,env(safe-area-inset-bottom))] space-y-3">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.title}
              className="flex items-center gap-4 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-4"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)]">
                <Icon className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-semibold">{item.title}</h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">{item.text}</p>
              </div>
            </div>
          );
        })}
        </div>
      </main>
    </div>
  );
};
