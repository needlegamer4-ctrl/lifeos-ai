import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  CalendarCheck,
  Home,
  MessageSquareText,
  Moon,
  Sun,
  Target,
  User as UserIcon,
} from 'lucide-react';
import { AssistantView } from './components/AssistantView.tsx';
import { AuthScreen } from './components/AuthScreen.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { GoalsAnalyticsView } from './components/GoalsAnalyticsView.tsx';
import { LegalModal } from './components/LegalModal.tsx';
import { PlannerView } from './components/PlannerView.tsx';
import { ProfileView } from './components/ProfileView.tsx';
import { OfflineIndicator, PWAInstallButton } from './components/PWAControls.tsx';
import { auth, testConnection } from './lib/firebase.ts';
import {
  createEvent,
  createGoal,
  createStudyPlan,
  createTask,
  ensureUserProfile,
  fetchEvents,
  fetchGoals,
  fetchStudyPlans,
  fetchTasks,
  todayDateStr,
  updateTask,
  updateUserPreferences,
} from './lib/firestoreData.ts';
import type {
  AssistantAction,
  CalendarEventItem,
  GoalKind,
  GoalOrHabitItem,
  RecurrencePattern,
  StudyPlanItem,
  TaskItem,
  TaskPriority,
  ThemeMode,
  UserProfile,
} from './shared/types.ts';

type MainTab = 'home' | 'assistant' | 'planner' | 'goals' | 'profile';

const NAV_ITEMS: Array<{ id: MainTab; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'assistant', label: 'AI Assistant', icon: MessageSquareText },
  { id: 'planner', label: 'Planner', icon: CalendarCheck },
  { id: 'goals', label: 'Goals', icon: Target },
  { id: 'profile', label: 'Profile', icon: UserIcon },
];

function LifeOSApp() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<MainTab>('home');
  const [plannerSubTab, setPlannerSubTab] = useState<'tasks' | 'calendar' | 'study'>('tasks');
  const [theme, setTheme] = useState<ThemeMode>('dark');
  const [legalDoc, setLegalDoc] = useState<'privacy' | 'terms' | null>(null);

  // Domain state
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [studyPlans, setStudyPlans] = useState<StudyPlanItem[]>([]);
  const [goals, setGoals] = useState<GoalOrHabitItem[]>([]);

  // Cross-view triggers
  const [queuedAiPrompt, setQueuedAiPrompt] = useState<string | null>(null);
  const [openTaskSignal, setOpenTaskSignal] = useState(0);
  const [openEventSignal, setOpenEventSignal] = useState(0);

  // Sync Tailwind dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  // Startup connection check + auth listener
  useEffect(() => {
    void testConnection();
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthReady(true);

      if (!user || !user.emailVerified) {
        setProfile(null);
        setTasks([]);
        setEvents([]);
        setStudyPlans([]);
        setGoals([]);
        return;
      }

      setLoadingWorkspace(true);
      setWorkspaceError(null);
      try {
        const userProfile = await ensureUserProfile(user);
        setProfile(userProfile);
        setTheme(userProfile.theme || 'dark');

        const [t, ev, sp, gl] = await Promise.all([
          fetchTasks(user.uid),
          fetchEvents(user.uid),
          fetchStudyPlans(user.uid),
          fetchGoals(user.uid),
        ]);
        setTasks(t);
        setEvents(ev);
        setStudyPlans(sp);
        setGoals(gl);
      } catch (err) {
        setWorkspaceError(
          err instanceof Error ? err.message : 'Unable to load your workspace data.',
        );
      } finally {
        setLoadingWorkspace(false);
      }
    });

    return unsubscribe;
  }, []);

  const handleToggleTheme = async (next: ThemeMode) => {
    setTheme(next);
    if (profile) {
      setProfile({ ...profile, theme: next });
      await updateUserPreferences(profile.uid, { theme: next });
    }
  };

  const handleToggleTask = async (task: TaskItem) => {
    if (!profile) return;
    const next = !task.completed;
    await updateTask(profile.uid, task.id, { completed: next });
    setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, completed: next } : t)));
  };

  const handleExecuteAssistantActions = async (actions: AssistantAction[]): Promise<string[]> => {
    if (!profile) return [];
    const summaries: string[] = [];

    for (const act of actions) {
      const p = act.payload;
      if (act.type === 'create_task') {
        const validPriorities: TaskPriority[] = ['low', 'medium', 'high', 'urgent'];
        const priority = validPriorities.includes(p.priority as TaskPriority)
          ? (p.priority as TaskPriority)
          : 'medium';
        const validRec: RecurrencePattern[] = ['none', 'daily', 'weekly', 'monthly'];
        const recurrence = validRec.includes(p.recurrence as RecurrencePattern)
          ? (p.recurrence as RecurrencePattern)
          : 'none';
        const created = await createTask(profile.uid, {
          title: String(p.title ?? 'New Task'),
          description: p.description ? String(p.description) : '',
          priority,
          category: String(p.category ?? 'Personal'),
          dueDate: p.dueDate ? String(p.dueDate) : todayDateStr(),
          recurrence,
          completed: false,
          aiPriorityScore: priority === 'urgent' ? 95 : priority === 'high' ? 80 : 60,
        });
        setTasks((prev) => [created, ...prev]);
        summaries.push(`Task added: ${created.title}`);
      } else if (act.type === 'create_event') {
        const startIso = String(p.startIso ?? `${todayDateStr()}T09:00`);
        const endIso = String(p.endIso ?? `${todayDateStr()}T10:00`);
        const created = await createEvent(profile.uid, {
          title: String(p.title ?? 'Reminder'),
          notes: p.notes ? String(p.notes) : '',
          startIso,
          endIso,
          eventType:
            p.eventType === 'reminder' || p.eventType === 'deadline' ? p.eventType : 'event',
          recurrence:
            p.recurrence === 'daily' || p.recurrence === 'weekly' || p.recurrence === 'monthly'
              ? p.recurrence
              : 'none',
          reminderMinutesBefore: Number(p.reminderMinutesBefore ?? 15),
          completed: false,
        });
        setEvents((prev) => [...prev, created].sort((a, b) => a.startIso.localeCompare(b.startIso)));
        summaries.push(`Scheduled: ${created.title}`);
      } else if (act.type === 'create_goal') {
        const validKinds: GoalKind[] = ['habit', 'weekly_goal', 'monthly_goal'];
        const kind = validKinds.includes(p.kind as GoalKind) ? (p.kind as GoalKind) : 'habit';
        const created = await createGoal(profile.uid, {
          title: String(p.title ?? 'New Goal'),
          kind,
          category: String(p.category ?? 'Personal'),
          targetCount: Math.max(1, Number(p.targetCount ?? 1)),
          currentCount: 0,
          streak: 0,
          lastCheckedDate: '',
        });
        setGoals((prev) => [created, ...prev]);
        summaries.push(`Goal added: ${created.title}`);
      } else if (act.type === 'create_study_plan') {
        const created = await createStudyPlan(profile.uid, {
          subject: String(p.subject ?? 'Study Subject'),
          topics: String(p.topics ?? 'Core concepts'),
          examDate: String(p.examDate ?? todayDateStr()),
          dailyMinutesTarget: Math.max(15, Number(p.dailyMinutesTarget ?? 60)),
          loggedMinutes: 0,
          revisionSchedule: p.revisionSchedule ? String(p.revisionSchedule) : '',
          summary: '',
          quizJson: '[]',
        });
        setStudyPlans((prev) => [created, ...prev]);
        summaries.push(`Study plan created: ${created.subject}`);
      }
    }

    return summaries;
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#060914]">
        <div className="text-sm text-slate-500 dark:text-slate-400">Initializing LIFEOS AI...</div>
      </div>
    );
  }

  if (!firebaseUser || !firebaseUser.emailVerified) {
    return (
      <>
        <AuthScreen
          unverifiedUser={firebaseUser && !firebaseUser.emailVerified ? firebaseUser : null}
          onShowLegal={setLegalDoc}
        />
        <LegalModal doc={legalDoc} onClose={() => setLegalDoc(null)} />
        <OfflineIndicator />
      </>
    );
  }

  if (loadingWorkspace || !profile) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#060914] p-6">
        <div className="max-w-sm w-full text-center space-y-3">
          <div className="h-10 w-10 mx-auto rounded-xl border-2 border-blue-600 border-t-transparent animate-spin" />
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {workspaceError ? workspaceError : 'Loading your encrypted workspace...'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#060914] text-slate-900 dark:text-slate-100">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col justify-between border-r border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#080C1C] p-5 sticky top-0 h-screen">
        <div className="space-y-8">
          <div className="flex items-center gap-3 px-2">
            <img
              src="/src/assets/images/lifeos_app_icon_1796959732913.jpg"
              alt="LIFEOS AI logo"
              referrerPolicy="no-referrer"
              className="h-9 w-9 rounded-xl object-cover border border-slate-200 dark:border-white/10"
            />
            <span className="font-display text-lg font-semibold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
              LIFEOS AI
            </span>
          </div>

          <nav className="space-y-1.5" aria-label="Main navigation">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap min-h-[44px] ${
                    active
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800/80">
          <div className="px-2">
            <p className="text-xs font-medium text-slate-900 dark:text-white truncate">
              {profile.displayName}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {profile.planTier} · {profile.email}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleToggleTheme(theme === 'dark' ? 'light' : 'dark')}
              aria-label="Toggle theme"
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D1326] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[40px]"
            >
              {theme === 'dark' ? <Sun className="h-3.5 w-3.5 text-amber-400" /> : <Moon className="h-3.5 w-3.5 text-blue-600" />}
              <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
            <PWAInstallButton compact />
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 pb-20 lg:pb-8">
        {/* Compact Top Bar */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800/80 bg-white/90 dark:bg-[#060914]/90 backdrop-blur-md px-5 sm:px-8 h-14">
          <div className="flex items-center gap-3 min-w-0">
            <span className="font-display text-sm font-semibold text-slate-900 dark:text-white lg:hidden whitespace-nowrap">
              LIFEOS AI
            </span>
            <span className="hidden lg:inline font-display text-sm font-semibold text-slate-900 dark:text-white capitalize">
              {NAV_ITEMS.find((n) => n.id === activeTab)?.label}
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleToggleTheme(theme === 'dark' ? 'light' : 'dark')}
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[40px] min-w-[40px] flex items-center justify-center"
              aria-label="Toggle color theme"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-blue-600" />}
            </button>
            <div className="lg:hidden">
              <PWAInstallButton compact />
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('assistant')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 min-h-[36px]"
            >
              <MessageSquareText className="h-3.5 w-3.5" />
              <span>Ask AI</span>
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-8 py-6">
          {activeTab === 'home' && (
            <DashboardView
              profile={profile}
              tasks={tasks}
              events={events}
              goals={goals}
              onToggleTask={handleToggleTask}
              onQuickAskAI={(prompt) => {
                setQueuedAiPrompt(prompt);
                setActiveTab('assistant');
              }}
              onNavigate={(tab, sub) => {
                if (sub) setPlannerSubTab(sub);
                setActiveTab(tab);
              }}
              onQuickCreateTask={() => {
                setPlannerSubTab('tasks');
                setActiveTab('planner');
                setOpenTaskSignal((s) => s + 1);
              }}
              onQuickCreateEvent={() => {
                setPlannerSubTab('calendar');
                setActiveTab('planner');
                setOpenEventSignal((s) => s + 1);
              }}
            />
          )}

          {activeTab === 'assistant' && (
            <AssistantView
              profile={profile}
              tasks={tasks}
              events={events}
              goals={goals}
              studyPlans={studyPlans}
              initialPrompt={queuedAiPrompt}
              onConsumeInitialPrompt={() => setQueuedAiPrompt(null)}
              onExecuteActions={handleExecuteAssistantActions}
              onProfileQuotaUpdated={(nextCount) =>
                setProfile((p) => (p ? { ...p, aiRequestsToday: nextCount, aiRequestsResetDate: todayDateStr() } : p))
              }
            />
          )}

          {activeTab === 'planner' && (
            <PlannerView
              profile={profile}
              subTab={plannerSubTab}
              onChangeSubTab={setPlannerSubTab}
              tasks={tasks}
              events={events}
              studyPlans={studyPlans}
              onTasksChange={setTasks}
              onEventsChange={setEvents}
              onStudyPlansChange={setStudyPlans}
              onProfileQuotaUpdated={(nextCount) =>
                setProfile((p) => (p ? { ...p, aiRequestsToday: nextCount, aiRequestsResetDate: todayDateStr() } : p))
              }
              openTaskModalSignal={openTaskSignal}
              openEventModalSignal={openEventSignal}
            />
          )}

          {activeTab === 'goals' && (
            <GoalsAnalyticsView
              profile={profile}
              goals={goals}
              tasks={tasks}
              events={events}
              studyPlans={studyPlans}
              onGoalsChange={setGoals}
              onProfileQuotaUpdated={(nextCount) =>
                setProfile((p) => (p ? { ...p, aiRequestsToday: nextCount, aiRequestsResetDate: todayDateStr() } : p))
              }
            />
          )}

          {activeTab === 'profile' && (
            <ProfileView
              profile={profile}
              theme={theme}
              onToggleTheme={handleToggleTheme}
              onProfileUpdated={setProfile}
              onShowLegal={setLegalDoc}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (5 Tabs: Home, AI Assistant, Planner, Goals, Profile) */}
      <nav
        aria-label="Mobile bottom navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#080C1C]/95 backdrop-blur-md pb-safe"
      >
        <div className="grid grid-cols-5 h-16 items-center">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center gap-1 h-full min-h-[44px] transition-colors ${
                  active
                    ? 'text-blue-600 dark:text-blue-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className="text-[10px] font-medium tracking-tight truncate max-w-[68px]">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <OfflineIndicator />
      <LegalModal doc={legalDoc} onClose={() => setLegalDoc(null)} />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <LifeOSApp />
    </ErrorBoundary>
  );
}
