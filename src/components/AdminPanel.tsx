import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { StereoLogo } from './BrandMark';

interface LiveStats {
  onlineUsers: number;
  waitingUsers: number;
  activeChats: number;
  openReports: number;
  activeBans: number;
}

interface ReportEvidence {
  id: string;
  senderRole: 'reporter' | 'reported';
  text: string;
  timestamp: number;
  replyToText?: string;
}

interface ReportRecord {
  id: string;
  reason: string;
  createdAt: number;
  reporterIp: string;
  reporterDeviceId: string;
  reportedIp: string;
  reportedDeviceId: string;
  reportedCountry: string;
  reportedGender: string;
  status: 'open' | 'resolved' | 'dismissed';
  messages: ReportEvidence[];
}

interface BanRecord {
  id: string;
  ip?: string;
  deviceId?: string;
  reason: string;
  createdAt: number;
  expiresAt: number | null;
  strikeLevel: number;
  createdBy: 'system' | 'admin';
}

interface AdminPanelProps {
  onBackHome: () => void;
}

export const AdminPanel: React.FC<AdminPanelProps> = ({ onBackHome }) => {
  const [token, setToken] = useState<string | null>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [passwordInput, setPasswordInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  const [activeTab, setActiveTab] = useState<'reports' | 'bans' | 'wordlist'>('reports');
  const [stats, setStats] = useState<LiveStats | null>(null);
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [bans, setBans] = useState<BanRecord[]>([]);
  const [badWords, setBadWords] = useState<string[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [expandedReportId, setExpandedReportId] = useState<string | null>(null);
  const [reportFilter, setReportFilter] = useState<'all' | 'open' | 'resolved' | 'dismissed'>('all');

  // Manual ban form
  const [banIp, setBanIp] = useState('');
  const [banDeviceId, setBanDeviceId] = useState('');
  const [banDuration, setBanDuration] = useState<string>('60');
  const [banReason, setBanReason] = useState('');

  // Word list form
  const [newWordsInput, setNewWordsInput] = useState('');
  const [wordSearch, setWordSearch] = useState('');

  useEffect(() => {
    fetch('/api/admin/status')
      .then((res) => res.json())
      .then((data: { configured: boolean }) => setConfigured(data.configured))
      .catch(() => setConfigured(true));
  }, []);

  const fetchDashboard = useCallback(async (authToken: string) => {
    setLoadingData(true);
    try {
      const res = await fetch('/api/admin/dashboard', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.status === 401) {
        setToken(null);
        setAuthError('Session expired. Please sign in again.');
        return;
      }
      if (!res.ok) {
        throw new Error('Failed to load moderation data.');
      }
      const data = (await res.json()) as {
        stats: LiveStats;
        reports: ReportRecord[];
        bans: BanRecord[];
        badWords: string[];
      };
      setStats(data.stats);
      setReports(data.reports);
      setBans(data.bans);
      setBadWords(data.badWords);
      setActionError(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to fetch dashboard data.');
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (!token) return;
    fetchDashboard(token);
    const interval = setInterval(() => {
      fetchDashboard(token);
    }, 5000);
    return () => clearInterval(interval);
  }, [token, fetchDashboard]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    const endpoint = configured ? '/api/admin/login' : '/api/admin/claim';

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: passwordInput }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Authentication failed.');
        return;
      }
      setToken(data.token);
      setConfigured(true);
      setPasswordInput('');
    } catch {
      setAuthError('Network error while authenticating.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleCreateBan = async (params: {
    ip?: string;
    deviceId?: string;
    durationMinutes: number | null;
    reason: string;
  }) => {
    if (!token) return;
    try {
      const res = await fetch('/api/admin/bans', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(params),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setActionError(data.error || 'Failed to apply ban.');
        return;
      }
      await fetchDashboard(token);
    } catch {
      setActionError('Failed to apply ban.');
    }
  };

  const handleUnban = async (id: string) => {
    if (!token) return;
    try {
      const res = await fetch(`/api/admin/bans/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        await fetchDashboard(token);
      }
    } catch {
      setActionError('Failed to remove ban.');
    }
  };

  const handleUpdateReportStatus = async (
    id: string,
    status: 'open' | 'resolved' | 'dismissed'
  ) => {
    if (!token) return;
    try {
      const res = await fetch(`/api/admin/reports/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status }),
      });
      if (res.ok) {
        await fetchDashboard(token);
      }
    } catch {
      setActionError('Failed to update report status.');
    }
  };

  const handleAddWords = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !newWordsInput.trim()) return;
    const words = newWordsInput
      .split(',')
      .map((w) => w.trim())
      .filter(Boolean);
    if (words.length === 0) return;

    try {
      const res = await fetch('/api/admin/wordlist', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ words }),
      });
      const data = (await res.json()) as { badWords?: string[]; error?: string };
      if (!res.ok) {
        setActionError(data.error || 'Could not add words.');
        return;
      }
      if (data.badWords) setBadWords(data.badWords);
      setNewWordsInput('');
    } catch {
      setActionError('Failed to update word list.');
    }
  };

  const handleRemoveWord = async (word: string) => {
    if (!token) return;
    try {
      const res = await fetch('/api/admin/wordlist', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ word }),
      });
      const data = (await res.json()) as { badWords?: string[] };
      if (res.ok && data.badWords) {
        setBadWords(data.badWords);
      }
    } catch {
      setActionError('Failed to remove word.');
    }
  };

  // ---- Auth Gate ----
  if (!token) {
    return (
      <div className="min-h-[100dvh] flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)] p-4">
        <div className="mx-auto max-w-md w-full pt-4">
          <button
            type="button"
            onClick={onBackHome}
            className="min-h-[44px] inline-flex items-center gap-2 text-sm font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
        </div>

        <div className="flex-1 flex items-center justify-center">
          <form
            onSubmit={handleAuthSubmit}
            className="w-full max-w-md rounded-3xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-6 sm:p-8 space-y-5 shadow-lg shadow-black/5"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-text)]">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h1 className="font-display text-xl font-bold">
                  {configured === false ? 'Setup Admin' : 'Admin'}
                </h1>
                <p className="text-xs text-[var(--text-muted)]">
                  {configured === false ? 'Create initial password' : 'Sign in to moderate'}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="admin-password-input"
                className="block text-xs font-semibold text-[var(--text-secondary)]"
              >
                Password
              </label>
              <input
                id="admin-password-input"
                type="password"
                required
                minLength={configured === false ? 6 : 1}
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="Password..."
                className="w-full min-h-[46px] rounded-2xl border border-[var(--border-color)] bg-[var(--bg-elevated)] px-4 py-2.5 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>

            {authError && (
              <div
                role="alert"
                className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-rose-600 dark:text-rose-300"
              >
                {authError}
              </div>
            )}

            <button
              type="submit"
              disabled={authLoading || configured === null}
              className="w-full min-h-[48px] rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-on)] px-4 py-3 text-sm font-semibold disabled:opacity-50 transition-colors cursor-pointer"
            >
              {authLoading ? 'Verifying...' : configured === false ? 'Claim & Open' : 'Sign In'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const filteredReports = reports.filter((r) =>
    reportFilter === 'all' ? true : r.status === reportFilter
  );

  const filteredWords = badWords.filter((w) =>
    wordSearch.trim() ? w.toLowerCase().includes(wordSearch.trim().toLowerCase()) : true
  );

  return (
    <div className="h-[100dvh] flex flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Top Bar */}
      <header className="shrink-0 border-b border-[var(--border-color)] bg-[var(--bg-surface)] z-30 pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 h-16">
          <div className="flex items-center gap-3 min-w-0">
            <StereoLogo size="sm" />
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="font-display font-bold text-base">Strandom</span>
              <span className="text-[var(--text-muted)]">/</span>
              <span className="font-medium text-[var(--text-secondary)]">Admin</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => fetchDashboard(token)}
              aria-label="Refresh stats"
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-full border border-[var(--border-color)] px-3.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loadingData ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <button
              type="button"
              onClick={onBackHome}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-full border border-[var(--border-color)] px-3.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">App</span>
            </button>
            <button
              type="button"
              onClick={() => setToken(null)}
              aria-label="Sign out"
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-full border border-[var(--border-color)] px-3.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/10 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
      <main className="mx-auto max-w-6xl px-4 sm:px-6 py-6 sm:py-8 space-y-6 pb-[max(2rem,env(safe-area-inset-bottom))]">
        {/* Live Stats Grid */}
        <section className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {[
            { label: 'Online', value: stats?.onlineUsers ?? 0 },
            { label: 'Waiting', value: stats?.waitingUsers ?? 0 },
            { label: 'Chats', value: stats?.activeChats ?? 0 },
            { label: 'Open Reports', value: stats?.openReports ?? 0 },
            { label: 'Bans', value: stats?.activeBans ?? 0 },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-4"
            >
              <p className="text-xs font-medium text-[var(--text-muted)]">{stat.label}</p>
              <p className="mt-1.5 font-mono-tabular text-2xl font-bold">{stat.value}</p>
            </div>
          ))}
        </section>

        {actionError && (
          <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-600 dark:text-rose-300">
            {actionError}
          </div>
        )}

        {/* Section Tabs */}
        <div className="flex items-center gap-1 p-1 rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] w-full sm:w-fit">
          {(
            [
              { id: 'reports', label: `Reports (${reports.length})` },
              { id: 'bans', label: `Bans (${bans.length})` },
              { id: 'wordlist', label: `Words (${badWords.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 sm:flex-initial min-h-[44px] px-4 py-2 text-xs sm:text-sm font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-[var(--accent)] text-[var(--accent-on)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* TAB 1: REPORTS */}
        {activeTab === 'reports' && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1.5">
                {(['all', 'open', 'resolved', 'dismissed'] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setReportFilter(status)}
                    className={`min-h-[38px] rounded-lg px-3 text-xs font-semibold capitalize transition-colors cursor-pointer ${
                      reportFilter === status
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {status}
                  </button>
                ))}
              </div>
            </div>

            {filteredReports.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13161F] p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                No moderation reports matching this filter.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredReports.map((rep) => {
                  const isExpanded = expandedReportId === rep.id;
                  return (
                    <div
                      key={rep.id}
                      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13161F] overflow-hidden"
                    >
                      <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <span
                              className={`font-semibold uppercase ${
                                rep.status === 'open'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : rep.status === 'resolved'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-slate-500'
                              }`}
                            >
                              {rep.status}
                            </span>
                            <span>·</span>
                            <span className="capitalize font-semibold text-slate-800 dark:text-slate-200">
                              Reason: {rep.reason}
                            </span>
                            <span>·</span>
                            <span className="font-mono-tabular">
                              {new Date(rep.createdAt).toLocaleString()}
                            </span>
                          </div>

                          <div className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 font-mono-tabular break-all">
                            Reported IP: <span className="font-semibold">{rep.reportedIp}</span> · Session:{' '}
                            <span className="font-semibold">{rep.reportedDeviceId}</span> · {rep.reportedCountry} ({rep.reportedGender})
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedReportId(isExpanded ? null : rep.id)
                            }
                            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 px-3 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <span>Evidence ({rep.messages.length})</span>
                            {isExpanded ? (
                              <ChevronUp className="w-4 h-4" />
                            ) : (
                              <ChevronDown className="w-4 h-4" />
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              handleCreateBan({
                                ip: rep.reportedIp,
                                deviceId: rep.reportedDeviceId,
                                durationMinutes: 1440,
                                reason: `Report (${rep.reason})`,
                              }).then(() => handleUpdateReportStatus(rep.id, 'resolved'))
                            }
                            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-500 cursor-pointer"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            <span>Ban 24h</span>
                          </button>

                          {rep.status === 'open' && (
                            <button
                              type="button"
                              onClick={() => handleUpdateReportStatus(rep.id, 'dismissed')}
                              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 px-3 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Dismiss</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1118] p-4 space-y-2">
                          {rep.messages.length === 0 ? (
                            <p className="text-xs text-slate-500">No messages were exchanged before this report.</p>
                          ) : (
                            rep.messages.map((m) => (
                              <div
                                key={m.id}
                                className="flex items-start justify-between gap-4 text-xs py-1.5 border-b border-slate-200/60 dark:border-slate-800/60 last:border-0"
                              >
                                <div className="min-w-0">
                                  <span
                                    className={`font-semibold mr-2 ${
                                      m.senderRole === 'reported'
                                        ? 'text-rose-600 dark:text-rose-400'
                                        : 'text-indigo-600 dark:text-indigo-400'
                                    }`}
                                  >
                                    {m.senderRole === 'reported' ? 'Reported:' : 'Reporter:'}
                                  </span>
                                  <span className="text-slate-800 dark:text-slate-200 break-words">
                                    {m.text}
                                  </span>
                                </div>
                                <span className="font-mono-tabular text-[11px] text-slate-400 shrink-0">
                                  {new Date(m.timestamp).toLocaleTimeString()}
                                </span>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 2: BANS */}
        {activeTab === 'bans' && (
          <section className="space-y-6">
            {/* Manual Ban Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleCreateBan({
                  ip: banIp.trim() || undefined,
                  deviceId: banDeviceId.trim() || undefined,
                  durationMinutes: banDuration === 'permanent' ? null : Number(banDuration),
                  reason: banReason.trim() || 'Banned by moderator',
                });
                setBanIp('');
                setBanDeviceId('');
                setBanReason('');
              }}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13161F] p-5 space-y-4"
            >
              <h2 className="font-display text-base font-bold">Add Manual Ban</h2>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <input
                  type="text"
                  value={banIp}
                  onChange={(e) => setBanIp(e.target.value)}
                  placeholder="IP address (optional)"
                  className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1118] px-3.5 text-sm font-mono-tabular"
                />
                <input
                  type="text"
                  value={banDeviceId}
                  onChange={(e) => setBanDeviceId(e.target.value)}
                  placeholder="Session / Device ID (optional)"
                  className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1118] px-3.5 text-sm font-mono-tabular"
                />
                <select
                  value={banDuration}
                  onChange={(e) => setBanDuration(e.target.value)}
                  className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1118] px-3.5 text-sm"
                >
                  <option value="30">30 minutes</option>
                  <option value="60">1 hour</option>
                  <option value="1440">24 hours</option>
                  <option value="10080">7 days</option>
                  <option value="permanent">Permanent</option>
                </select>
                <input
                  type="text"
                  value={banReason}
                  onChange={(e) => setBanReason(e.target.value)}
                  placeholder="Reason"
                  className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1118] px-3.5 text-sm"
                />
              </div>
              <button
                type="submit"
                className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-rose-500 cursor-pointer"
              >
                <Ban className="w-4 h-4" />
                <span>Apply Ban</span>
              </button>
            </form>

            {/* Active Bans List */}
            {bans.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13161F] p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                No active bans right now.
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13161F] divide-y divide-slate-200 dark:divide-slate-800">
                {bans.map((b) => (
                  <div
                    key={b.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono-tabular">
                        {b.ip && <span className="font-semibold">IP: {b.ip}</span>}
                        {b.deviceId && (
                          <span className="text-slate-600 dark:text-slate-300">
                            Session: {b.deviceId}
                          </span>
                        )}
                        <span className="text-slate-400">·</span>
                        <span className={b.expiresAt === null ? 'text-rose-500 font-semibold' : ''}>
                          {b.expiresAt === null
                            ? 'Permanent'
                            : `Expires ${new Date(b.expiresAt).toLocaleString()}`}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        {b.reason} · Issued by {b.createdBy}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleUnban(b.id)}
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 px-3.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Unban</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 3: WORD LIST */}
        {activeTab === 'wordlist' && (
          <section className="space-y-4">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13161F] p-5 space-y-4">
              <div className="flex flex-col sm:flex-row gap-3">
                <form onSubmit={handleAddWords} className="flex-1 flex gap-2">
                  <input
                    type="text"
                    value={newWordsInput}
                    onChange={(e) => setNewWordsInput(e.target.value)}
                    placeholder="Add abusive words (English, Bangla, Banglish — comma separated)"
                    className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1118] px-3.5 text-sm"
                  />
                  <button
                    type="submit"
                    className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-500 shrink-0 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Add</span>
                  </button>
                </form>

                <div className="relative sm:w-64">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={wordSearch}
                    onChange={(e) => setWordSearch(e.target.value)}
                    placeholder="Filter word list..."
                    className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1118] pl-9 pr-3.5 text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-2">
                {filteredWords.map((word) => (
                  <button
                    key={word}
                    type="button"
                    onClick={() => handleRemoveWord(word)}
                    title="Click to remove word"
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1118] px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:border-rose-500/50 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
                  >
                    <span>{word}</span>
                    <X className="w-3.5 h-3.5 opacity-60" />
                  </button>
                ))}
              </div>
            </div>
          </section>
        )}
      </main>
      </div>
    </div>
  );
};
