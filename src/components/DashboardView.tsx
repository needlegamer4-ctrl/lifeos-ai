import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  Circle,
  CloudSun,
  Compass,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Target,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { todayDateStr } from '../lib/firestoreData.ts';
import type {
  CalendarEventItem,
  GoalOrHabitItem,
  TaskItem,
  UserProfile,
  WeatherSnapshot,
} from '../shared/types.ts';

interface DashboardViewProps {
  profile: UserProfile;
  tasks: TaskItem[];
  events: CalendarEventItem[];
  goals: GoalOrHabitItem[];
  onToggleTask: (task: TaskItem) => Promise<void>;
  onQuickAskAI: (prompt: string) => void;
  onNavigate: (tab: 'home' | 'assistant' | 'planner' | 'goals' | 'profile', subTab?: 'tasks' | 'calendar' | 'study') => void;
  onQuickCreateTask: () => void;
  onQuickCreateEvent: () => void;
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  profile,
  tasks,
  events,
  goals,
  onToggleTask,
  onQuickAskAI,
  onNavigate,
  onQuickCreateTask,
  onQuickCreateEvent,
}) => {
  const [quickPrompt, setQuickPrompt] = useState('');
  const [weather, setWeather] = useState<WeatherSnapshot | null>(null);
  const [weatherError, setWeatherError] = useState(false);
  const [briefing, setBriefing] = useState<{
    focusDirective: string;
    suggestions: string[];
    motivationalNote: string;
  } | null>(null);
  const [briefingLoading, setBriefingLoading] = useState(false);
  const [briefingError, setBriefingError] = useState<string | null>(null);

  const todayStr = todayDateStr();

  useEffect(() => {
    let active = true;
    const loadWeather = async () => {
      try {
        const city = encodeURIComponent(profile.weatherCity || 'San Francisco');
        const res = await fetch(`/api/weather?city=${city}`);
        if (!res.ok) throw new Error('Weather unavailable');
        const data = (await res.json()) as WeatherSnapshot;
        if (active) setWeather(data);
      } catch {
        if (active) setWeatherError(true);
      }
    };
    void loadWeather();
    return () => {
      active = false;
    };
  }, [profile.weatherCity]);

  const stats = useMemo(() => {
    const completedTasks = tasks.filter((t) => t.completed).length;
    const pendingTasks = tasks.filter((t) => !t.completed);
    const todayEvents = events.filter((e) => e.startIso.startsWith(todayStr));
    const completedEvents = todayEvents.filter((e) => e.completed).length;
    const habits = goals.filter((g) => g.kind === 'habit');
    const habitsDoneToday = habits.filter((h) => h.lastCheckedDate === todayStr).length;

    const totalPoints = tasks.length + todayEvents.length + habits.length;
    const earnedPoints = completedTasks + completedEvents + habitsDoneToday;
    const productivityScore = totalPoints > 0 ? Math.round((earnedPoints / totalPoints) * 100) : 0;

    return {
      completedTasks,
      pendingTasks,
      todayEvents,
      habitsDoneToday,
      habitsTotal: habits.length,
      productivityScore,
    };
  }, [tasks, events, goals, todayStr]);

  const upcomingReminders = useMemo(() => {
    const nowIso = new Date().toISOString().slice(0, 16);
    return events
      .filter((e) => !e.completed && e.startIso >= nowIso.slice(0, 10))
      .slice(0, 4);
  }, [events]);

  const handleGenerateBriefing = async () => {
    setBriefingLoading(true);
    setBriefingError(null);
    try {
      const res = await authFetch('/api/ai/daily-briefing', {
        method: 'POST',
        body: JSON.stringify({
          displayName: profile.displayName,
          todayIso: new Date().toISOString(),
          pendingTasksCount: stats.pendingTasks.length,
          completedTasksCount: stats.completedTasks,
          upcomingEvents: upcomingReminders.map((e) => `${e.title} (${e.startIso.replace('T', ' ')})`),
          topGoals: goals.slice(0, 5).map((g) => `${g.title}: ${g.currentCount}/${g.targetCount} (${g.streak}d streak)`),
        }),
      });
      const json = (await res.json()) as {
        focusDirective?: string;
        suggestions?: string[];
        motivationalNote?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || 'Could not generate daily briefing.');
      setBriefing({
        focusDirective: json.focusDirective ?? '',
        suggestions: json.suggestions ?? [],
        motivationalNote: json.motivationalNote ?? '',
      });
    } catch (err) {
      setBriefingError(err instanceof Error ? err.message : 'Unable to generate daily briefing.');
    } finally {
      setBriefingLoading(false);
    }
  };

  const handleQuickPromptSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickPrompt.trim()) return;
    onQuickAskAI(quickPrompt.trim());
    setQuickPrompt('');
  };

  const radius = 36;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (stats.productivityScore / 100) * circumference;

  return (
    <div className="space-y-6">
      {/* Hero Briefing & Quick AI Bar */}
      <section className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0D1326] p-6 sm:p-8">
        <div className="absolute inset-0 pointer-events-none opacity-0 dark:opacity-20">
          <img
            src="/src/assets/images/dashboard_ambient_hero_1796959733735.jpg"
            alt=""
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
        </div>
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
              {weather && !weatherError ? (
                <>
                  {' '}· {weather.city} · <span className="tabular-nums">{weather.temperatureC}°C</span> {weather.condition}
                </>
              ) : null}
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-white">
              {getGreeting()}, {profile.displayName.split(' ')[0]}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              You have <span className="font-medium tabular-nums text-slate-900 dark:text-white">{stats.pendingTasks.length}</span> pending tasks and{' '}
              <span className="font-medium tabular-nums text-slate-900 dark:text-white">{stats.todayEvents.length}</span> scheduled blocks today.
            </p>
          </div>

          {/* Productivity Score Ring */}
          <div className="flex items-center gap-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#060914]/70 px-5 py-3.5 backdrop-blur-md shrink-0">
            <div className="relative h-20 w-20 flex items-center justify-center">
              <svg className="h-20 w-20 -rotate-90" viewBox="0 0 88 88" aria-hidden="true">
                <circle
                  cx="44"
                  cy="44"
                  r={radius}
                  stroke="currentColor"
                  strokeWidth="6"
                  fill="none"
                  className="text-slate-200 dark:text-slate-800"
                />
                <circle
                  cx="44"
                  cy="44"
                  r={radius}
                  stroke="url(#scoreGrad)"
                  strokeWidth="6"
                  strokeLinecap="round"
                  fill="none"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  className="transition-all duration-500"
                />
                <defs>
                  <linearGradient id="scoreGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#38BDF8" />
                    <stop offset="100%" stopColor="#6D28D9" />
                  </linearGradient>
                </defs>
              </svg>
              <span className="absolute font-display text-lg font-semibold tabular-nums text-slate-900 dark:text-white">
                {stats.productivityScore}%
              </span>
            </div>
            <div className="space-y-1">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Daily Productivity</p>
              <p className="text-sm font-medium text-slate-900 dark:text-white tabular-nums">
                {stats.completedTasks} tasks · {stats.habitsDoneToday}/{stats.habitsTotal} habits
              </p>
              <button
                type="button"
                onClick={() => onNavigate('goals')}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
              >
                <span>View analytics</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>
          </div>
        </div>

        {/* AI Quick Access Bar */}
        <form onSubmit={handleQuickPromptSubmit} className="relative z-10 mt-6 flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Sparkles className="h-4 w-4 text-blue-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={quickPrompt}
              onChange={(e) => setQuickPrompt(e.target.value)}
              placeholder='Ask LIFEOS AI: "Plan my day" or "Remind me to study tomorrow at 7pm"'
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#060914]/90 pl-10 pr-4 py-3 text-sm text-slate-900 dark:text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-medium text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
          >
            <Send className="h-4 w-4" />
            <span>Ask AI</span>
          </button>
        </form>

        {/* Quick Actions */}
        <div className="relative z-10 mt-4 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onQuickCreateTask}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900/80 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
          >
            <Plus className="h-3.5 w-3.5 text-blue-500" />
            <span>New Task</span>
          </button>
          <button
            type="button"
            onClick={onQuickCreateEvent}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900/80 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
          >
            <Calendar className="h-3.5 w-3.5 text-violet-500" />
            <span>Schedule Reminder</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('planner', 'study')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900/80 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
          >
            <Compass className="h-3.5 w-3.5 text-sky-500" />
            <span>Study Planner</span>
          </button>
          <button
            type="button"
            onClick={() => void handleGenerateBriefing()}
            disabled={briefingLoading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900/80 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-blue-500 ${briefingLoading ? 'animate-spin' : ''}`} />
            <span>{briefingLoading ? 'Generating...' : 'Daily AI Briefing'}</span>
          </button>
        </div>
      </section>

      {/* AI Briefing Panel */}
      {(briefing || briefingError) && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-6">
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Daily AI Coaching & Suggestions
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">Personalized from live state</span>
          </div>
          {briefingError ? (
            <p className="mt-3 text-sm text-rose-600 dark:text-rose-400">{briefingError}</p>
          ) : briefing ? (
            <div className="mt-4 space-y-3">
              <p className="text-sm font-medium text-blue-600 dark:text-blue-400">
                {briefing.focusDirective}
              </p>
              <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
                {briefing.suggestions.map((s, idx) => (
                  <li key={idx} className="flex items-start gap-2.5">
                    <span className="font-mono text-xs text-slate-400 mt-0.5 tabular-nums">0{idx + 1}.</span>
                    <span>{s}</span>
                  </li>
                ))}
              </ul>
              <p className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                {briefing.motivationalNote}
              </p>
            </div>
          ) : null}
        </section>
      )}

      {/* Main Bento Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Pending Tasks */}
        <section className="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-6">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Pending Tasks
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {stats.pendingTasks.length} remaining · Sorted by priority
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('planner', 'tasks')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
            >
              Manage all
            </button>
          </div>

          {stats.pendingTasks.length === 0 ? (
            <div className="py-10 text-center space-y-3">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No pending tasks right now. Add one or ask LIFEOS AI to plan your day.
              </p>
              <button
                type="button"
                onClick={onQuickCreateTask}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create First Task</span>
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {stats.pendingTasks.slice(0, 6).map((task) => (
                <li key={task.id} className="flex items-center justify-between gap-4 py-3.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => void onToggleTask(task)}
                      className="text-slate-400 hover:text-blue-500 transition-colors p-1 min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0"
                      aria-label={`Mark ${task.title} complete`}
                    >
                      {task.completed ? (
                        <CheckCircle2 className="h-5 w-5 text-emerald-500" />
                      ) : (
                        <Circle className="h-5 w-5" />
                      )}
                    </button>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {task.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {task.category} · Priority: {task.priority}
                        {task.dueDate ? ` · Due ${task.dueDate}` : ''}
                      </p>
                    </div>
                  </div>
                  {task.aiPriorityScore !== undefined && (
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                      Score {task.aiPriorityScore}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Right Column: Schedule & Goals + Weather */}
        <div className="space-y-6">
          {/* Today's Schedule & Upcoming Reminders */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-6">
            <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Schedule & Reminders
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('planner', 'calendar')}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
              >
                Calendar
              </button>
            </div>
            {upcomingReminders.length === 0 ? (
              <p className="py-6 text-xs text-slate-500 dark:text-slate-400">
                No upcoming schedule blocks or reminders.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {upcomingReminders.map((ev) => (
                  <li key={ev.id} className="py-3 space-y-1">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {ev.title}
                    </p>
                    <p className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {ev.startIso.replace('T', ' ')} · {ev.eventType}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Personal Goals Snapshot */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-6">
            <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Goals & Habits
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('goals')}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
              >
                Open Goals
              </button>
            </div>
            {goals.length === 0 ? (
              <div className="py-6 text-center">
                <Target className="h-5 w-5 text-slate-400 mx-auto mb-2" />
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Track daily habits and weekly milestones in Goals.
                </p>
              </div>
            ) : (
              <ul className="space-y-3.5 pt-4">
                {goals.slice(0, 4).map((g) => {
                  const pct = Math.min(100, Math.round((g.currentCount / g.targetCount) * 100));
                  return (
                    <li key={g.id} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                          {g.title}
                        </span>
                        <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                          {g.streak}d streak · {pct}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-blue-500 to-violet-600 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Weather Integration Card */}
          {weather && (
            <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-5 flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <p className="text-xs text-slate-500 dark:text-slate-400">{weather.city} Forecast</p>
                <p className="text-sm font-medium text-slate-900 dark:text-white">
                  {weather.condition}
                </p>
                <p className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  H {weather.highC}° · L {weather.lowC}° · Wind {weather.windKmh} km/h
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <CloudSun className="h-6 w-6 text-sky-500" />
                <span className="font-display text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                  {weather.temperatureC}°
                </span>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
