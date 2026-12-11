import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Download,
  LogOut,
  MessageSquare,
  Moon,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Trash2,
} from 'lucide-react';
import { auth, authFetch, logOut } from '../lib/firebase.ts';
import {
  adminFetchAllFeedback,
  adminFetchAllUsers,
  adminFetchTelemetry,
  adminToggleFeatureFlag,
  adminUpdateFeedbackStatus,
  adminUpdateUserPlan,
  deleteAllUserAccountData,
  exportAllUserData,
  getDailyAiLimitForTier,
  submitFeedback,
  todayDateStr,
  updateUserPreferences,
} from '../lib/firestoreData.ts';
import type {
  FeedbackTicket,
  PlanDefinition,
  PlanTier,
  SystemFeatureFlag,
  TelemetryRecord,
  ThemeMode,
  UserProfile,
} from '../shared/types.ts';
import { PWAInstallButton } from './PWAControls.tsx';

interface ProfileViewProps {
  profile: UserProfile;
  theme: ThemeMode;
  onToggleTheme: (next: ThemeMode) => Promise<void>;
  onProfileUpdated: (next: UserProfile) => void;
  onShowLegal: (doc: 'privacy' | 'terms') => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  profile,
  theme,
  onToggleTheme,
  onProfileUpdated,
  onShowLegal,
}) => {
  const isAdmin =
    profile.role === 'admin' || profile.email === 'needlegamer4@gmail.com';

  const [section, setSection] = useState<'account' | 'billing' | 'privacy' | 'admin'>('account');
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [weatherCity, setWeatherCity] = useState(profile.weatherCity ?? 'San Francisco');
  const [focusTarget, setFocusTarget] = useState(profile.dailyFocusTargetMinutes ?? 120);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Billing state
  const [plans, setPlans] = useState<PlanDefinition[]>([]);
  const [verifyProvider, setVerifyProvider] = useState<'google_play' | 'apple_iap' | 'stripe'>('stripe');
  const [verifyTier, setVerifyTier] = useState<'monthly' | 'yearly'>('monthly');
  const [receiptToken, setReceiptToken] = useState('');
  const [verifyingReceipt, setVerifyingReceipt] = useState(false);

  // Feedback & deletion state
  const [fbCategory, setFbCategory] = useState<FeedbackTicket['category']>('feature');
  const [fbMessage, setFbMessage] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState('');

  // Admin state
  const [adminUsers, setAdminUsers] = useState<UserProfile[]>([]);
  const [adminFeedback, setAdminFeedback] = useState<FeedbackTicket[]>([]);
  const [adminTelemetry, setAdminTelemetry] = useState<TelemetryRecord[]>([]);
  const [adminFlags, setAdminFlags] = useState<SystemFeatureFlag[]>([]);
  const [adminDiagnostics, setAdminDiagnostics] = useState<{
    geminiConfigured: boolean;
    stripeConfigured: boolean;
    googlePlayConfigured: boolean;
    appleIapConfigured: boolean;
    uptimeSeconds: number;
  } | null>(null);
  const [adminLoading, setAdminLoading] = useState(false);

  useEffect(() => {
    fetch('/api/subscriptions/plans')
      .then((r) => r.json())
      .then((d: { plans?: PlanDefinition[] }) => {
        if (d.plans) setPlans(d.plans);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (section !== 'admin' || !isAdmin) return;
    let active = true;
    const loadAdmin = async () => {
      setAdminLoading(true);
      try {
        const [users, fb, tel, diagRes] = await Promise.all([
          adminFetchAllUsers(),
          adminFetchAllFeedback(),
          adminFetchTelemetry(),
          authFetch('/api/admin/diagnostics').then((r) => r.json()),
        ]);
        if (!active) return;
        setAdminUsers(users);
        setAdminFeedback(fb);
        setAdminTelemetry(tel);
        setAdminDiagnostics(diagRes);
        setAdminFlags([
          { id: 'voice_assistant', key: 'voice_assistant', label: 'Voice Input & Gemini TTS', enabled: true },
          { id: 'study_planner', key: 'study_planner', label: 'AI Study Planner & Quiz Engine', enabled: true },
          { id: 'weather_widget', key: 'weather_widget', label: 'Live Weather Integration', enabled: true },
        ]);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Could not load admin telemetry.');
      } finally {
        if (active) setAdminLoading(false);
      }
    };
    void loadAdmin();
    return () => {
      active = false;
    };
  }, [section, isAdmin]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await updateUserPreferences(profile.uid, {
        displayName,
        weatherCity,
        dailyFocusTargetMinutes: focusTarget,
      });
      onProfileUpdated({
        ...profile,
        displayName: displayName.trim(),
        weatherCity: weatherCity.trim(),
        dailyFocusTargetMinutes: focusTarget,
      });
      setNotice('Profile preferences saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!receiptToken.trim()) {
      setError('Enter a valid checkout session ID or store purchase token.');
      return;
    }
    setVerifyingReceipt(true);
    try {
      const res = await authFetch('/api/subscriptions/verify-receipt', {
        method: 'POST',
        body: JSON.stringify({
          provider: verifyProvider,
          planTier: verifyTier,
          receiptOrToken: receiptToken.trim(),
        }),
      });
      const json = (await res.json()) as { verified?: boolean; message?: string; error?: string };
      if (!res.ok || !json.verified) {
        throw new Error(json.error || json.message || 'Receipt verification failed.');
      }
      setNotice(json.message || 'Subscription verified.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setVerifyingReceipt(false);
    }
  };

  const handleExportData = async () => {
    setError(null);
    try {
      const data = await exportAllUserData(profile.uid);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `lifeos-ai-export-${todayDateStr()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice('Your workspace data archive has been downloaded.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Data export failed.');
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirm !== 'DELETE') {
      setError('Type DELETE in uppercase to confirm permanent account removal.');
      return;
    }
    setError(null);
    try {
      await deleteAllUserAccountData(profile.uid);
      if (auth.currentUser) {
        await auth.currentUser.delete();
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} (If recently signed out, sign in again before deleting your account.)`
          : 'Account deletion failed.',
      );
    }
  };

  const today = todayDateStr();
  const usedToday = profile.aiRequestsResetDate === today ? profile.aiRequestsToday : 0;
  const dailyLimit = getDailyAiLimitForTier(profile.planTier);

  return (
    <div className="space-y-6">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-[#0D1326] border border-slate-200 dark:border-slate-800">
          {(['account', 'billing', 'privacy', ...(isAdmin ? ['admin'] : [])] as const).map((tabKey) => (
            <button
              key={tabKey}
              type="button"
              onClick={() => {
                setSection(tabKey as typeof section);
                setError(null);
                setNotice(null);
              }}
              className={`px-4 py-2 text-xs font-medium rounded-lg capitalize transition-colors whitespace-nowrap min-h-[36px] ${
                section === tabKey
                  ? 'bg-white dark:bg-blue-600 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {tabKey === 'billing'
                ? 'Subscription'
                : tabKey === 'privacy'
                  ? 'Privacy & Feedback'
                  : tabKey === 'admin'
                    ? 'Admin Console'
                    : 'Account'}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2.5">
          <PWAInstallButton />
          <button
            type="button"
            onClick={() => void logOut()}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1326] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[40px]"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/20 bg-rose-500/10 px-4 py-3 text-xs text-rose-600 dark:text-rose-400">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {/* ===================================================================== */}
      {/* ACCOUNT SETTINGS                                                      */}
      {/* ===================================================================== */}
      {section === 'account' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-6 space-y-5">
            <div className="flex items-center gap-4">
              <img
                src={profile.photoUrl || '/src/assets/images/avatar_executive_profile_1796959733779.jpg'}
                alt={profile.displayName}
                referrerPolicy="no-referrer"
                className="h-16 w-16 rounded-2xl object-cover border border-slate-200 dark:border-slate-700"
              />
              <div className="min-w-0">
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white truncate">
                  {profile.displayName}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{profile.email}</p>
                <p className="text-xs text-blue-600 dark:text-blue-400 mt-1 capitalize">
                  {profile.planTier} Plan · {profile.role}
                </p>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-white">Appearance</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Current: {theme === 'dark' ? 'Deep Navy Dark' : 'Clean Light'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void onToggleTheme(theme === 'dark' ? 'light' : 'dark')}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 min-h-[40px]"
              >
                {theme === 'dark' ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-blue-600" />}
                <span>{theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
              </button>
            </div>
          </div>

          <form
            onSubmit={(e) => void handleSaveProfile(e)}
            className="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-6 space-y-4"
          >
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Workspace Preferences
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Display Name</label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Weather City</label>
                <input
                  type="text"
                  maxLength={100}
                  value={weatherCity}
                  onChange={(e) => setWeatherCity(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                  Daily Focus Goal (minutes)
                </label>
                <input
                  type="number"
                  min={15}
                  max={720}
                  value={focusTarget}
                  onChange={(e) => setFocusTarget(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-medium text-white hover:bg-blue-500"
              >
                {saving ? 'Saving...' : 'Save Preferences'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUBSCRIPTION & BILLING                                                */}
      {/* ===================================================================== */}
      {section === 'billing' && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Current Usage Quota
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Active Plan: <span className="capitalize font-medium text-slate-900 dark:text-white">{profile.planTier}</span> ·{' '}
                <span className="font-mono tabular-nums">{usedToday} / {dailyLimit}</span> AI requests used today
              </p>
            </div>
            <div className="w-full sm:w-56 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-blue-600"
                style={{ width: `${Math.min(100, Math.round((usedToday / dailyLimit) * 100))}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {plans.map((p) => {
              const isCurrent = profile.planTier === p.tier;
              return (
                <div
                  key={p.tier}
                  className={`rounded-2xl border p-6 flex flex-col justify-between gap-6 ${
                    isCurrent
                      ? 'border-blue-600 bg-blue-600/5 dark:bg-blue-600/10'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326]'
                  }`}
                >
                  <div className="space-y-3">
                    <div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{p.audience}</p>
                      <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white mt-0.5">
                        {p.name}
                      </h3>
                    </div>
                    <p className="font-display text-3xl font-semibold tabular-nums text-slate-900 dark:text-white">
                      ${p.tier === 'yearly' ? p.priceYearlyUsd : p.priceMonthlyUsd}
                      <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                        {p.tier === 'free' ? ' / forever' : p.tier === 'yearly' ? ' / year' : ' / month'}
                      </span>
                    </p>
                    <ul className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
                      {p.features.map((f, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <CheckCircle2 className="h-3.5 w-3.5 text-blue-500 shrink-0 mt-0.5" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {isCurrent
                      ? 'Active plan on your account'
                      : 'Upgrade via verified store receipt below'}
                  </div>
                </div>
              );
            })}
          </div>

          <form
            onSubmit={(e) => void handleVerifyReceipt(e)}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-6 space-y-4"
          >
            <div className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-blue-500" />
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Verify Purchase / Restore Subscription
              </h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              LIFEOS AI verifies subscriptions exclusively through real Google Play Billing, Apple App Store IAP, or Stripe Checkout server credentials. Purchases are never simulated.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Billing Provider</label>
                <select
                  value={verifyProvider}
                  onChange={(e) => setVerifyProvider(e.target.value as typeof verifyProvider)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                >
                  <option value="stripe">Web (Stripe Checkout)</option>
                  <option value="google_play">Android (Google Play Billing)</option>
                  <option value="apple_iap">iOS (Apple App Store IAP)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Target Plan</label>
                <select
                  value={verifyTier}
                  onChange={(e) => setVerifyTier(e.target.value as typeof verifyTier)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                >
                  <option value="monthly">Pro Monthly ($14.99/mo)</option>
                  <option value="yearly">Pro Yearly ($119.88/yr)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                  Purchase Token / Session ID
                </label>
                <input
                  type="text"
                  required
                  value={receiptToken}
                  onChange={(e) => setReceiptToken(e.target.value)}
                  placeholder="cs_live_... or purchaseToken"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={verifyingReceipt}
                className="rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50"
              >
                {verifyingReceipt ? 'Verifying with Provider...' : 'Verify & Restore Purchase'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===================================================================== */}
      {/* PRIVACY, DATA EXPORT, FEEDBACK & DELETION                             */}
      {/* ===================================================================== */}
      {section === 'privacy' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-6">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-6 space-y-4">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-emerald-500" />
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Data Ownership & Export
                </h3>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Your tasks, schedules, study plans, habits, and AI conversations are strictly scoped to your verified user identity. Download a complete JSON archive at any time.
              </p>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => void handleExportData()}
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-medium text-white hover:bg-blue-500"
                >
                  <Download className="h-4 w-4" />
                  <span>Export My Data (JSON)</span>
                </button>
                <button
                  type="button"
                  onClick={() => onShowLegal('privacy')}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  Privacy Policy
                </button>
                <button
                  type="button"
                  onClick={() => onShowLegal('terms')}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  Terms of Service
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-rose-500/30 bg-rose-500/5 p-6 space-y-4">
              <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
                <ShieldAlert className="h-5 w-5" />
                <h3 className="font-display text-base font-semibold">Delete Account & All Data</h3>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Permanently removes your profile, tasks, events, study plans, goals, and AI chat history. This action cannot be undone.
              </p>
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  value={deleteConfirm}
                  onChange={(e) => setDeleteConfirm(e.target.value)}
                  placeholder='Type "DELETE" to confirm'
                  className="flex-1 rounded-xl border border-rose-500/30 bg-white dark:bg-[#060914] px-3.5 py-2 text-xs text-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => void handleDeleteAccount()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-medium text-white hover:bg-rose-500"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete Permanently</span>
                </button>
              </div>
            </div>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setError(null);
              setNotice(null);
              if (fbMessage.trim().length < 3) {
                setError('Please enter at least 3 characters of feedback.');
                return;
              }
              try {
                await submitFeedback(profile.uid, profile.email, fbCategory, fbMessage);
                setFbMessage('');
                setNotice('Feedback submitted to the LIFEOS AI team.');
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Failed to submit feedback.');
              }
            }}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-6 space-y-4 h-fit"
          >
            <div className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-blue-500" />
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Send Feedback or Report Issue
              </h3>
            </div>
            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Category</label>
              <select
                value={fbCategory}
                onChange={(e) => setFbCategory(e.target.value as FeedbackTicket['category'])}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
              >
                <option value="feature">Feature Request</option>
                <option value="bug">Bug Report</option>
                <option value="billing">Subscription / Billing</option>
                <option value="general">General Feedback</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Message</label>
              <textarea
                rows={4}
                required
                maxLength={2000}
                value={fbMessage}
                onChange={(e) => setFbMessage(e.target.value)}
                placeholder="Share what would make LIFEOS AI even better..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-3.5 py-2 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-medium text-white hover:bg-blue-500"
              >
                Submit Feedback
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===================================================================== */}
      {/* RBAC-PROTECTED ADMIN DASHBOARD                                        */}
      {/* ===================================================================== */}
      {section === 'admin' && isAdmin && (
        <div className="space-y-6">
          {adminLoading ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">Loading admin console...</p>
          ) : (
            <>
              {/* Admin KPI Row */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Total Users</p>
                  <p className="font-display text-2xl font-semibold tabular-nums text-slate-900 dark:text-white mt-1">
                    {adminUsers.length}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Paid Subscribers</p>
                  <p className="font-display text-2xl font-semibold tabular-nums text-slate-900 dark:text-white mt-1">
                    {adminUsers.filter((u) => u.planTier !== 'free').length}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">AI Requests Logged</p>
                  <p className="font-display text-2xl font-semibold tabular-nums text-slate-900 dark:text-white mt-1">
                    {adminTelemetry.filter((t) => t.eventType === 'ai_request').length}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Logged Errors</p>
                  <p className="font-display text-2xl font-semibold tabular-nums text-rose-500 mt-1">
                    {adminTelemetry.filter((t) => t.status === 'error').length}
                  </p>
                </div>
              </div>

              {/* User & Subscription Management */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    User & Subscription Management
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="px-5 py-3 font-medium">Member</th>
                        <th className="px-5 py-3 font-medium">Role</th>
                        <th className="px-5 py-3 font-medium">Plan</th>
                        <th className="px-5 py-3 font-medium text-right">AI Today</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {adminUsers.map((u) => (
                        <tr key={u.uid}>
                          <td className="px-5 py-3">
                            <p className="font-medium text-slate-900 dark:text-white">{u.displayName}</p>
                            <p className="text-slate-500 dark:text-slate-400">{u.email}</p>
                          </td>
                          <td className="px-5 py-3 capitalize text-slate-700 dark:text-slate-300">{u.role}</td>
                          <td className="px-5 py-3">
                            <select
                              value={u.planTier}
                              onChange={async (e) => {
                                const nextTier = e.target.value as PlanTier;
                                const nextStatus = nextTier === 'free' ? 'none' : 'active';
                                await adminUpdateUserPlan(u.uid, nextTier, nextStatus);
                                setAdminUsers((prev) =>
                                  prev.map((item) =>
                                    item.uid === u.uid
                                      ? { ...item, planTier: nextTier, subscriptionStatus: nextStatus }
                                      : item,
                                  ),
                                );
                              }}
                              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-2.5 py-1 text-xs"
                            >
                              <option value="free">Free</option>
                              <option value="monthly">Monthly</option>
                              <option value="yearly">Yearly</option>
                            </select>
                          </td>
                          <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {u.aiRequestsToday}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Feature Flags + Backend Capabilities */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-6 space-y-4">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Feature Management
                  </h3>
                  <ul className="space-y-3">
                    {adminFlags.map((flag) => (
                      <li key={flag.id} className="flex items-center justify-between gap-4">
                        <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                          {flag.label}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            const next = !flag.enabled;
                            await adminToggleFeatureFlag({ ...flag, enabled: next });
                            setAdminFlags((prev) =>
                              prev.map((f) => (f.id === flag.id ? { ...f, enabled: next } : f)),
                            );
                          }}
                          className={`rounded-lg px-3 py-1 text-xs font-medium ${
                            flag.enabled
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {flag.enabled ? 'Enabled' : 'Disabled'}
                        </button>
                      </li>
                    ))}
                  </ul>
                  {adminDiagnostics && (
                    <div className="pt-4 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 space-y-1 font-mono">
                      <p>Gemini API Configured: {String(adminDiagnostics.geminiConfigured)}</p>
                      <p>Stripe Configured: {String(adminDiagnostics.stripeConfigured)}</p>
                      <p>Google Play Billing Configured: {String(adminDiagnostics.googlePlayConfigured)}</p>
                      <p>Apple IAP Configured: {String(adminDiagnostics.appleIapConfigured)}</p>
                    </div>
                  )}
                </div>

                {/* Feedback Management */}
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-6 space-y-4">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Feedback Queue
                  </h3>
                  {adminFeedback.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">No feedback tickets submitted yet.</p>
                  ) : (
                    <ul className="space-y-3 max-h-72 overflow-y-auto">
                      {adminFeedback.map((fb) => (
                        <li
                          key={fb.id}
                          className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-slate-900 dark:text-white">
                              {fb.userEmail} · {fb.category}
                            </span>
                            <select
                              value={fb.status}
                              onChange={async (e) => {
                                const next = e.target.value as FeedbackTicket['status'];
                                await adminUpdateFeedbackStatus(fb.id, next);
                                setAdminFeedback((prev) =>
                                  prev.map((item) => (item.id === fb.id ? { ...item, status: next } : item)),
                                );
                              }}
                              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-2 py-1"
                            >
                              <option value="open">Open</option>
                              <option value="reviewed">Reviewed</option>
                              <option value="resolved">Resolved</option>
                            </select>
                          </div>
                          <p className="text-slate-600 dark:text-slate-300">{fb.message}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
