import React from 'react';
import { Globe } from 'lucide-react';
import { hasFlag } from 'country-flag-icons';
import * as Flags from 'country-flag-icons/react/3x2';
import type { Gender } from '../types';

export const StereoLogo: React.FC<{ size?: 'xs' | 'sm' | 'md' }> = ({ size = 'md' }) => {
  const dim =
    size === 'xs' ? 'w-6 h-6' : size === 'sm' ? 'w-8 h-8' : 'w-9 h-9';
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      className={`${dim} shrink-0`}
    >
      <rect width="40" height="40" rx="12" fill="var(--accent)" />
      <path
        d="M12.5 14C9.7 17.2 9.7 22.8 12.5 26"
        stroke="var(--accent-on)"
        strokeOpacity="0.65"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M16.2 16.8C14.6 18.7 14.6 21.3 16.2 23.2"
        stroke="var(--accent-on)"
        strokeOpacity="0.9"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <circle cx="20" cy="20" r="2.4" fill="var(--accent-on)" />
      <path
        d="M23.8 16.8C25.4 18.7 25.4 21.3 23.8 23.2"
        stroke="var(--accent-on)"
        strokeOpacity="0.9"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <path
        d="M27.5 14C30.3 17.2 30.3 22.8 27.5 26"
        stroke="var(--accent-on)"
        strokeOpacity="0.65"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
};

export const FlagBox: React.FC<{
  countryCode: string;
  countryName: string;
}> = ({ countryCode, countryName }) => {
  const code = countryCode.trim().toUpperCase();
  const FlagMap = Flags as Record<string, React.ComponentType<React.SVGProps<SVGSVGElement>>>;

  if (code !== 'XX' && hasFlag(code) && FlagMap[code]) {
    const FlagSvg = FlagMap[code];
    return (
      <span className="w-[28px] h-[20px] rounded-[4px] border border-[var(--border-color)] bg-[var(--bg-elevated)] inline-flex items-center justify-center overflow-hidden p-[1px] shrink-0">
        <FlagSvg
          aria-label={countryName}
          preserveAspectRatio="xMidYMid meet"
          className="block w-full h-full object-contain"
        />
      </span>
    );
  }

  return (
    <span
      title={countryName}
      aria-label={countryName}
      className="w-[28px] h-[20px] rounded-[4px] border border-[var(--border-color)] bg-[var(--bg-elevated)] text-[var(--text-muted)] inline-flex items-center justify-center overflow-hidden shrink-0"
    >
      <Globe className="w-3.5 h-3.5" />
    </span>
  );
};

export const GenderGlyph: React.FC<{ gender: Gender; className?: string }> = ({
  gender,
  className = 'w-3.5 h-3.5',
}) => {
  if (gender === 'male') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden="true"
      >
        <circle cx="10" cy="14" r="5" />
        <path d="M19 5l-5.4 5.4" />
        <path d="M15 5h4v4" />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="12" cy="9" r="5" />
      <path d="M12 14v7" />
      <path d="M9 18h6" />
    </svg>
  );
};

export const GenderBadge: React.FC<{ gender: Gender }> = ({ gender }) => {
  const isMale = gender === 'male';
  return (
    <span
      title={isMale ? 'Male' : 'Female'}
      aria-label={isMale ? 'Male' : 'Female'}
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] sm:text-[11px] font-semibold border shrink-0 ${
        isMale
          ? 'border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-300'
          : 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300'
      }`}
    >
      <GenderGlyph gender={gender} className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
      <span className="capitalize">{gender}</span>
    </span>
  );
};
