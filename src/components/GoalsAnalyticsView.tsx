import React, { useMemo, useState } from 'react';
import { BarChart3, Check, Flame, Plus, Sparkles, Target, Trash2 } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  createGoal,
  deleteGoal,
  incrementAiUsage,
  todayDateStr,
  updateGoal,
} from '../lib/firestoreData.ts';
import type {
  CalendarEventItem,
  GoalKind,
  GoalOrHabitItem,
  StudyPlanItem,
  TaskItem,
  UserProfile,
} from '../shared/types.ts';

interface GoalsAnalyticsViewProps {
  profile: UserProfile;
  goals: GoalOrHabitItem[];
  tasks: TaskItem[];
  events: CalendarEventItem[];
  studyPlans: StudyPlanItem[];
  onGoalsChange: (next: GoalOrHabitItem[]) => void;
  onProfileQuotaUpdated: (nextCount: number) => void;
}

export const GoalsAnalyticsView: React.FC<GoalsAnalyticsViewProps> = ({
  profile,
  goals,
  tasks,
  events,
  studyPlans,
  onGoalsChange,
  onProfileQuotaUpdated,
}) => {
  const [tab, setTab] = useState<'goals' | 'analytics'>('goals');
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<GoalKind>('habit');
  const [category, setCategory] = useState('Wellness');
  const [targetCount, setTargetCount] = useState(1);
  const [aiMotivation, setAiMotivation] = useState<string | null>(null);
  const [loadingAi, setLoadingAi] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const today = todayDateStr();

  const handleCreateGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!title.trim()) {
      setError('Goal or habit title is required.');
      return;
    }
    try {
      const created = await createGoal(profile.uid, {
        title: title.trim(),
        kind,
        category: category.trim() || 'Personal',
        targetCount,
        currentCount: 0,
        streak: 0,
        lastCheckedDate: '',
      });
      onGoalsChange([created, ...goals]);
      setTitle('');
      setTargetCount(kind === 'habit' ? 1 : 5);
      setShowForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create goal.');
    }
  };

  const handleCheckIn = async (goal: GoalOrHabitItem) => {
    setError(null);
    try {
      const nextCount = goal.currentCount + 1;
      const isNewDay = goal.lastCheckedDate !== today;
      const nextStreak = isNewDay ? goal.streak + 1 : goal.streak;
      await updateGoal(profile.uid, goal.id, {
        currentCount: nextCount,
        streak: nextStreak,
        lastCheckedDate: today,
      });
      onGoalsChange(
        goals.map((g) =>
          g.id === goal.id
            ? { ...g, currentCount: nextCount, streak: nextStreak, lastCheckedDate: today }
            : g,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update progress.');
    }
  };

  const handleGetAiMotivation = async () => {
    setLoadingAi(true);
    setError(null);
    try {
      const quota = await incrementAiUsage(profile.uid, profile);
      if (!quota.allowed) {
        setError('Daily AI quota reached for your plan.');
        setLoadingAi(false);
        return;
      }
      onProfileQuotaUpdated(quota.nextCount);

      const res = await authFetch('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: 'Give me concise, practical coaching and motivational steps to stay consistent on my active habits and goals.',
          localIsoNow: new Date().toISOString(),
          context: {
            displayName: profile.displayName,
            goals: goals.map((g) => ({
              title: g.title,
              kind: g.kind,
              currentCount: g.currentCount,
              targetCount: g.targetCount,
              streak: g.streak,
            })),
          },
        }),
      });
      const json = (await res.json()) as { reply?: string; error?: string };
      if (!res.ok) throw new Error(json.error || 'Could not fetch coaching.');
      setAiMotivation(json.reply ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI coaching failed.');
    } finally {
      setLoadingAi(false);
    }
  };

  // Analytics metrics
  const analytics = useMemo(() => {
    const completedTasks = tasks.filter((t) => t.completed).length;
    const totalTasks = tasks.length;
    const taskRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

    const habits = goals.filter((g) => g.kind === 'habit');
    const checkedToday = habits.filter((h) => h.lastCheckedDate === today).length;
    const habitConsistency = habits.length > 0 ? Math.round((checkedToday / habits.length) * 100) : 0;

    const goalRatios = goals.map((g) => Math.min(1, g.currentCount / Math.max(1, g.targetCount)));
    const goalAchievement =
      goalRatios.length > 0
        ? Math.round((goalRatios.reduce((a, b) => a + b, 0) / goalRatios.length) * 100)
        : 0;

    const totalStudyMins = studyPlans.reduce((acc, s) => acc + s.loggedMinutes, 0);
    const completedEvents = events.filter((e) => e.completed).length;

    // Category distribution
    const catMap = new Map<string, number>();
    tasks.forEach((t) => catMap.set(t.category, (catMap.get(t.category) ?? 0) + 1));
    const categories = Array.from(catMap.entries()).map(([name, count]) => ({
      name,
      count,
      pct: totalTasks > 0 ? Math.round((count / totalTasks) * 100) : 0,
    }));

    // 7-day weekly bar distribution from tasks + events due/scheduled dates
    const days: Array<{ label: string; count: number }> = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const iso = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString(undefined, { weekday: 'short' });
      const count =
        tasks.filter((t) => t.dueDate === iso && t.completed).length +
        events.filter((e) => e.startIso.startsWith(iso)).length;
      days.push({ label, count });
    }

    const maxBar = Math.max(1, ...days.map((d) => d.count));

    return {
      completedTasks,
      totalTasks,
      taskRate,
      habitConsistency,
      goalAchievement,
      totalStudyMins,
      completedEvents,
      categories,
      days,
      maxBar,
    };
  }, [tasks, goals, studyPlans, events, today]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-[#0D1326] border border-slate-200 dark:border-slate-800 w-fit">
          <button
            type="button"
            onClick={() => setTab('goals')}
            className={`px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[36px] ${
              tab === 'goals'
                ? 'bg-white dark:bg-blue-600 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Goals & Habits
          </button>
          <button
            type="button"
            onClick={() => setTab('analytics')}
            className={`px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[36px] ${
              tab === 'analytics'
                ? 'bg-white dark:bg-blue-600 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Productivity Analytics
          </button>
        </div>

        {tab === 'goals' && (
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleGetAiMotivation()}
              disabled={loadingAi}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1326] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 min-h-[40px]"
            >
              <Sparkles className="h-3.5 w-3.5 text-violet-500" />
              <span>{loadingAi ? 'Thinking...' : 'AI Coaching'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowForm(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 min-h-[40px]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Goal / Habit</span>
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/20 bg-rose-500/10 px-4 py-3 text-xs text-rose-600 dark:text-rose-400">
          {error}
        </div>
      )}

      {tab === 'goals' && (
        <div className="space-y-6">
          {aiMotivation && (
            <div className="rounded-2xl border border-violet-500/20 bg-violet-600/5 p-5 text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
              <p className="font-display text-xs font-semibold text-violet-600 dark:text-violet-400 mb-2">
                AI Habit & Goal Coach
              </p>
              {aiMotivation}
            </div>
          )}

          {showForm && (
            <form
              onSubmit={(e) => void handleCreateGoal(e)}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-6 space-y-4"
            >
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Add Habit or Goal
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Title</label>
                  <input
                    type="text"
                    required
                    maxLength={160}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Read 30 minutes daily"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Cadence</label>
                  <select
                    value={kind}
                    onChange={(e) => setKind(e.target.value as GoalKind)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="habit">Daily Habit</option>
                    <option value="weekly_goal">Weekly Goal</option>
                    <option value="monthly_goal">Monthly Goal</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Target Count</label>
                  <input
                    type="number"
                    min={1}
                    max={10000}
                    value={targetCount}
                    onChange={(e) => setTargetCount(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Category</label>
                  <input
                    type="text"
                    maxLength={40}
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-blue-600 px-5 py-2 text-xs font-medium text-white hover:bg-blue-500"
                >
                  Save Goal
                </button>
              </div>
            </form>
          )}

          {goals.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-10 text-center space-y-2">
              <Target className="h-6 w-6 text-slate-400 mx-auto" />
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Create daily habits, weekly targets, or monthly goals to build streaks.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {goals.map((g) => {
                const pct = Math.min(100, Math.round((g.currentCount / Math.max(1, g.targetCount)) * 100));
                const checkedToday = g.lastCheckedDate === today;
                return (
                  <div
                    key={g.id}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {g.category} · {g.kind.replace('_', ' ')}
                        </p>
                        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white mt-1">
                          {g.title}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteGoal(profile.uid, g.id);
                          onGoalsChange(goals.filter((item) => item.id !== g.id));
                        }}
                        className="p-1.5 text-slate-400 hover:text-rose-500"
                        aria-label={`Delete ${g.title}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {g.currentCount} / {g.targetCount} ({pct}%)
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums text-amber-600 dark:text-amber-400">
                          <Flame className="h-3.5 w-3.5" />
                          {g.streak}d streak
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-blue-500 to-violet-600 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleCheckIn(g)}
                      className={`w-full inline-flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-medium transition-colors min-h-[40px] ${
                        checkedToday
                          ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : 'bg-blue-600 text-white hover:bg-blue-500'
                      }`}
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>{checkedToday ? 'Checked in today (+1)' : 'Log Progress'}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'analytics' && (
        <div className="space-y-6">
          {/* Top KPI Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Task Completion</p>
              <p className="font-display text-2xl font-semibold tabular-nums text-slate-900 dark:text-white mt-1">
                {analytics.taskRate}%
              </p>
              <p className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-1">
                {analytics.completedTasks} of {analytics.totalTasks} tasks
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Habit Consistency</p>
              <p className="font-display text-2xl font-semibold tabular-nums text-slate-900 dark:text-white mt-1">
                {analytics.habitConsistency}%
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Checked today</p>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Goal Achievement</p>
              <p className="font-display text-2xl font-semibold tabular-nums text-slate-900 dark:text-white mt-1">
                {analytics.goalAchievement}%
              </p>
              <p className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-1">
                {goals.length} active goals
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Deep Study Logged</p>
              <p className="font-display text-2xl font-semibold tabular-nums text-slate-900 dark:text-white mt-1">
                {analytics.totalStudyMins}m
              </p>
              <p className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-1">
                {analytics.completedEvents} events finished
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Weekly Performance Chart */}
            <div className="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-6">
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    7-Day Activity Distribution
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Completed tasks and scheduled blocks across the past week
                  </p>
                </div>
                <BarChart3 className="h-5 w-5 text-blue-500" />
              </div>

              <div className="grid grid-cols-7 gap-3 items-end h-44 pt-4">
                {analytics.days.map((d, idx) => {
                  const heightPct = Math.max(8, Math.round((d.count / analytics.maxBar) * 100));
                  return (
                    <div key={idx} className="flex flex-col items-center justify-end h-full gap-2">
                      <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                        {d.count}
                      </span>
                      <div className="w-full max-w-[36px] flex-1 flex items-end">
                        <div
                          className="w-full rounded-t-lg bg-gradient-to-t from-blue-600 to-violet-500 transition-all"
                          style={{ height: `${heightPct}%` }}
                        />
                      </div>
                      <span className="text-xs text-slate-600 dark:text-slate-400">{d.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Category Breakdown */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-6">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Time & Task Distribution
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 mb-5">
                Allocation across life categories
              </p>

              {analytics.categories.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Add categorized tasks to see distribution analytics.
                </p>
              ) : (
                <ul className="space-y-3.5">
                  {analytics.categories.map((cat) => (
                    <li key={cat.name} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-800 dark:text-slate-200">{cat.name}</span>
                        <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {cat.count} ({cat.pct}%)
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-blue-600"
                          style={{ width: `${cat.pct}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
