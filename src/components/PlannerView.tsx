import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BookOpen,
  Calendar as CalendarIcon,
  CheckCircle2,
  Circle,
  Clock,
  Edit3,
  Pause,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  createEvent,
  createStudyPlan,
  createTask,
  deleteEvent,
  deleteStudyPlan,
  deleteTask,
  incrementAiUsage,
  todayDateStr,
  updateEvent,
  updateStudyPlan,
  updateTask,
} from '../lib/firestoreData.ts';
import type {
  CalendarEventItem,
  CalendarEventType,
  QuizQuestion,
  RecurrencePattern,
  StudyPlanItem,
  TaskItem,
  TaskPriority,
  UserProfile,
} from '../shared/types.ts';

interface PlannerViewProps {
  profile: UserProfile;
  subTab: 'tasks' | 'calendar' | 'study';
  onChangeSubTab: (tab: 'tasks' | 'calendar' | 'study') => void;
  tasks: TaskItem[];
  events: CalendarEventItem[];
  studyPlans: StudyPlanItem[];
  onTasksChange: (next: TaskItem[]) => void;
  onEventsChange: (next: CalendarEventItem[]) => void;
  onStudyPlansChange: (next: StudyPlanItem[]) => void;
  onProfileQuotaUpdated: (nextCount: number) => void;
  openTaskModalSignal: number;
  openEventModalSignal: number;
}

export const PlannerView: React.FC<PlannerViewProps> = ({
  profile,
  subTab,
  onChangeSubTab,
  tasks,
  events,
  studyPlans,
  onTasksChange,
  onEventsChange,
  onStudyPlansChange,
  onProfileQuotaUpdated,
  openTaskModalSignal,
  openEventModalSignal,
}) => {
  // Task state
  const [taskSearch, setTaskSearch] = useState('');
  const [taskScope, setTaskScope] = useState<'all' | 'today' | 'week'>('all');
  const [showTaskForm, setShowTaskForm] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDesc, setTaskDesc] = useState('');
  const [taskPriority, setTaskPriority] = useState<TaskPriority>('medium');
  const [taskCategory, setTaskCategory] = useState('Work');
  const [taskDue, setTaskDue] = useState(todayDateStr());
  const [taskRecurrence, setTaskRecurrence] = useState<RecurrencePattern>('none');
  const [prioritizing, setPrioritizing] = useState(false);

  // Calendar state
  const [calMode, setCalMode] = useState<'day' | 'week' | 'month'>('week');
  const [selectedDate, setSelectedDate] = useState(todayDateStr());
  const [showEventForm, setShowEventForm] = useState(false);
  const [eventTitle, setEventTitle] = useState('');
  const [eventNotes, setEventNotes] = useState('');
  const [eventStart, setEventStart] = useState(`${todayDateStr()}T09:00`);
  const [eventEnd, setEventEnd] = useState(`${todayDateStr()}T10:00`);
  const [eventType, setEventType] = useState<CalendarEventType>('event');
  const [eventRecurrence, setEventRecurrence] = useState<RecurrencePattern>('none');
  const [reminderMins, setReminderMins] = useState(15);
  const [notifStatus, setNotifStatus] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
  );
  const [aiScheduleTip, setAiScheduleTip] = useState<string | null>(null);
  const [suggestingSchedule, setSuggestingSchedule] = useState(false);

  // Study state
  const [showStudyForm, setShowStudyForm] = useState(false);
  const [subject, setSubject] = useState('');
  const [topics, setTopics] = useState('');
  const [examDate, setExamDate] = useState('');
  const [dailyMins, setDailyMins] = useState(60);
  const [generatingStudy, setGeneratingStudy] = useState(false);
  const [activePlanId, setActivePlanId] = useState<string | null>(studyPlans[0]?.id ?? null);
  const [timerPlanId, setTimerPlanId] = useState<string | null>(null);
  const [timerSeconds, setTimerSeconds] = useState(0);
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (openTaskModalSignal > 0) {
      onChangeSubTab('tasks');
      setEditingTask(null);
      setTaskTitle('');
      setTaskDesc('');
      setTaskPriority('medium');
      setTaskDue(todayDateStr());
      setShowTaskForm(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openTaskModalSignal]);

  useEffect(() => {
    if (openEventModalSignal > 0) {
      onChangeSubTab('calendar');
      setShowEventForm(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openEventModalSignal]);

  useEffect(() => {
    if (!activePlanId && studyPlans.length > 0) {
      setActivePlanId(studyPlans[0].id);
    }
  }, [studyPlans, activePlanId]);

  useEffect(() => {
    if (!timerPlanId) return;
    const id = window.setInterval(() => {
      setTimerSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerPlanId]);

  // Task filtering
  const filteredTasks = useMemo(() => {
    const today = todayDateStr();
    const weekEndDate = new Date();
    weekEndDate.setDate(weekEndDate.getDate() + 7);
    const weekEnd = weekEndDate.toISOString().slice(0, 10);

    return tasks
      .filter((t) => {
        if (taskSearch.trim()) {
          const q = taskSearch.toLowerCase();
          if (!t.title.toLowerCase().includes(q) && !t.category.toLowerCase().includes(q)) {
            return false;
          }
        }
        if (taskScope === 'today') return t.dueDate === today;
        if (taskScope === 'week') return !t.dueDate || (t.dueDate >= today && t.dueDate <= weekEnd);
        return true;
      })
      .sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        return (b.aiPriorityScore ?? 0) - (a.aiPriorityScore ?? 0);
      });
  }, [tasks, taskSearch, taskScope]);

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!taskTitle.trim()) {
      setError('Task title is required.');
      return;
    }
    try {
      if (editingTask) {
        await updateTask(profile.uid, editingTask.id, {
          title: taskTitle,
          description: taskDesc,
          priority: taskPriority,
          category: taskCategory,
          dueDate: taskDue,
          recurrence: taskRecurrence,
        });
        onTasksChange(
          tasks.map((t) =>
            t.id === editingTask.id
              ? {
                  ...t,
                  title: taskTitle.trim(),
                  description: taskDesc.trim(),
                  priority: taskPriority,
                  category: taskCategory,
                  dueDate: taskDue,
                  recurrence: taskRecurrence,
                }
              : t,
          ),
        );
      } else {
        const created = await createTask(profile.uid, {
          title: taskTitle,
          description: taskDesc,
          priority: taskPriority,
          category: taskCategory,
          dueDate: taskDue,
          recurrence: taskRecurrence,
          completed: false,
          aiPriorityScore: taskPriority === 'urgent' ? 95 : taskPriority === 'high' ? 80 : 55,
        });
        onTasksChange([created, ...tasks]);
      }
      setShowTaskForm(false);
      setEditingTask(null);
      setTaskTitle('');
      setTaskDesc('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save task.');
    }
  };

  const handleToggleTask = async (task: TaskItem) => {
    try {
      const nextCompleted = !task.completed;
      await updateTask(profile.uid, task.id, { completed: nextCompleted });
      onTasksChange(tasks.map((t) => (t.id === task.id ? { ...t, completed: nextCompleted } : t)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update task.');
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    try {
      await deleteTask(profile.uid, taskId);
      onTasksChange(tasks.filter((t) => t.id !== taskId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete task.');
    }
  };

  const handleAiPrioritize = async () => {
    const pending = tasks.filter((t) => !t.completed);
    if (pending.length === 0) return;
    setError(null);
    setPrioritizing(true);
    try {
      const quota = await incrementAiUsage(profile.uid, profile);
      if (!quota.allowed) {
        setError('Daily AI quota reached for your plan.');
        setPrioritizing(false);
        return;
      }
      onProfileQuotaUpdated(quota.nextCount);

      const res = await authFetch('/api/ai/prioritize-tasks', {
        method: 'POST',
        body: JSON.stringify({
          todayIso: todayDateStr(),
          tasks: pending.map((t) => ({
            id: t.id,
            title: t.title,
            priority: t.priority,
            dueDate: t.dueDate,
            category: t.category,
            completed: t.completed,
          })),
        }),
      });
      const data = (await res.json()) as {
        rankings?: Array<{ id: string; aiPriorityScore: number; suggestedPriority: string }>;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Prioritization failed.');

      const rankMap = new Map((data.rankings ?? []).map((r) => [r.id, r]));
      const validPriorities: TaskPriority[] = ['low', 'medium', 'high', 'urgent'];

      const updatedTasks = [...tasks];
      for (let i = 0; i < updatedTasks.length; i++) {
        const r = rankMap.get(updatedTasks[i].id);
        if (r) {
          const nextP = validPriorities.includes(r.suggestedPriority as TaskPriority)
            ? (r.suggestedPriority as TaskPriority)
            : updatedTasks[i].priority;
          await updateTask(profile.uid, updatedTasks[i].id, {
            aiPriorityScore: r.aiPriorityScore,
            priority: nextP,
          });
          updatedTasks[i] = {
            ...updatedTasks[i],
            aiPriorityScore: r.aiPriorityScore,
            priority: nextP,
          };
        }
      }
      onTasksChange(updatedTasks);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI prioritization failed.');
    } finally {
      setPrioritizing(false);
    }
  };

  // Calendar actions
  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!eventTitle.trim()) {
      setError('Event title is required.');
      return;
    }
    if (eventEnd < eventStart) {
      setError('End time must be after start time.');
      return;
    }
    try {
      const created = await createEvent(profile.uid, {
        title: eventTitle,
        notes: eventNotes,
        startIso: eventStart,
        endIso: eventEnd,
        eventType,
        recurrence: eventRecurrence,
        reminderMinutesBefore: reminderMins,
        completed: false,
      });
      onEventsChange([...events, created].sort((a, b) => a.startIso.localeCompare(b.startIso)));
      setShowEventForm(false);
      setEventTitle('');
      setEventNotes('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create event.');
    }
  };

  const handleRequestNotifications = async () => {
    if (typeof Notification === 'undefined') {
      setNotifStatus('unsupported');
      return;
    }
    const perm = await Notification.requestPermission();
    setNotifStatus(perm);
    if (perm === 'granted') {
      new Notification('LIFEOS AI Reminders Active', {
        body: 'You will receive alerts ahead of upcoming deadlines and study blocks.',
      });
    }
  };

  const handleSuggestSchedule = async () => {
    setSuggestingSchedule(true);
    setError(null);
    try {
      const quota = await incrementAiUsage(profile.uid, profile);
      if (!quota.allowed) {
        setError('Daily AI quota reached.');
        setSuggestingSchedule(false);
        return;
      }
      onProfileQuotaUpdated(quota.nextCount);
      const res = await authFetch('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: `Suggest an optimal time-blocked schedule for ${selectedDate} based on my pending tasks and existing events.`,
          localIsoNow: new Date().toISOString(),
          context: {
            displayName: profile.displayName,
            tasks: tasks.filter((t) => !t.completed).slice(0, 15).map((t) => ({
              title: t.title,
              priority: t.priority,
              dueDate: t.dueDate,
              completed: t.completed,
              category: t.category,
            })),
            events: events.slice(0, 15).map((e) => ({
              title: e.title,
              startIso: e.startIso,
              eventType: e.eventType,
            })),
          },
        }),
      });
      const json = (await res.json()) as { reply?: string; error?: string };
      if (!res.ok) throw new Error(json.error || 'Could not generate schedule suggestion.');
      setAiScheduleTip(json.reply ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate scheduling suggestion.');
    } finally {
      setSuggestingSchedule(false);
    }
  };

  const filteredEvents = useMemo(() => {
    if (calMode === 'day') {
      return events.filter((e) => e.startIso.startsWith(selectedDate));
    }
    if (calMode === 'week') {
      const base = new Date(`${selectedDate}T00:00:00`);
      const end = new Date(base);
      end.setDate(end.getDate() + 7);
      const endStr = end.toISOString().slice(0, 10);
      return events.filter((e) => e.startIso.slice(0, 10) >= selectedDate && e.startIso.slice(0, 10) <= endStr);
    }
    const monthPrefix = selectedDate.slice(0, 7);
    return events.filter((e) => e.startIso.startsWith(monthPrefix));
  }, [events, calMode, selectedDate]);

  // Study Planner actions
  const handleCreateStudyPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!subject.trim() || !topics.trim() || !examDate) {
      setError('Subject, topics, and exam date are required.');
      return;
    }
    setGeneratingStudy(true);
    try {
      const quota = await incrementAiUsage(profile.uid, profile);
      if (!quota.allowed) {
        setError('Daily AI quota reached.');
        setGeneratingStudy(false);
        return;
      }
      onProfileQuotaUpdated(quota.nextCount);

      const res = await authFetch('/api/ai/study-plan', {
        method: 'POST',
        body: JSON.stringify({
          subject: subject.trim(),
          topics: topics.trim(),
          examDate,
          dailyMinutesTarget: dailyMins,
          todayIso: todayDateStr(),
        }),
      });
      const generated = (await res.json()) as {
        revisionSchedule?: string;
        summary?: string;
        quiz?: QuizQuestion[];
        error?: string;
      };
      if (!res.ok) throw new Error(generated.error || 'Study plan generation failed.');

      const created = await createStudyPlan(profile.uid, {
        subject: subject.trim(),
        topics: topics.trim(),
        examDate,
        dailyMinutesTarget: dailyMins,
        loggedMinutes: 0,
        revisionSchedule: generated.revisionSchedule ?? '',
        summary: generated.summary ?? '',
        quizJson: JSON.stringify(generated.quiz ?? []),
      });

      onStudyPlansChange([created, ...studyPlans]);
      setActivePlanId(created.id);
      setShowStudyForm(false);
      setSubject('');
      setTopics('');
      setQuizAnswers({});
      setQuizSubmitted(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create study plan.');
    } finally {
      setGeneratingStudy(false);
    }
  };

  const handleStopAndLogTimer = async (plan: StudyPlanItem) => {
    const mins = Math.max(1, Math.round(timerSeconds / 60));
    setTimerPlanId(null);
    setTimerSeconds(0);
    const nextLogged = plan.loggedMinutes + mins;
    await updateStudyPlan(profile.uid, plan.id, { loggedMinutes: nextLogged });
    onStudyPlansChange(
      studyPlans.map((p) => (p.id === plan.id ? { ...p, loggedMinutes: nextLogged } : p)),
    );
  };

  const activeStudyPlan = studyPlans.find((p) => p.id === activePlanId) ?? studyPlans[0] ?? null;
  const activeQuiz: QuizQuestion[] = useMemo(() => {
    if (!activeStudyPlan?.quizJson) return [];
    try {
      return JSON.parse(activeStudyPlan.quizJson) as QuizQuestion[];
    } catch {
      return [];
    }
  }, [activeStudyPlan]);

  return (
    <div className="space-y-6">
      {/* Sub-navigation segmented tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-[#0D1326] border border-slate-200 dark:border-slate-800 w-fit">
          {(['tasks', 'calendar', 'study'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => onChangeSubTab(t)}
              className={`px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[36px] ${
                subTab === t
                  ? 'bg-white dark:bg-blue-600 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t === 'tasks' ? 'Smart Tasks' : t === 'calendar' ? 'Calendar & Reminders' : 'AI Study Planner'}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/20 bg-rose-500/10 px-4 py-3 text-xs text-rose-600 dark:text-rose-400">
          {error}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 1: SMART TASK MANAGER                                             */}
      {/* ===================================================================== */}
      {subTab === 'tasks' && (
        <div className="space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={taskSearch}
                  onChange={(e) => setTaskSearch(e.target.value)}
                  placeholder="Search tasks..."
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] pl-9 pr-4 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600 min-h-[40px]"
                />
              </div>
              <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-1">
                {(['all', 'today', 'week'] as const).map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => setTaskScope(sc)}
                    className={`px-3 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                      taskScope === sc
                        ? 'bg-slate-900 dark:bg-slate-700 text-white'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {sc === 'all' ? 'All' : sc === 'today' ? 'Daily' : 'Weekly'}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleAiPrioritize()}
                disabled={prioritizing}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1326] px-4 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
              >
                <Sparkles className="h-3.5 w-3.5 text-violet-500" />
                <span>{prioritizing ? 'Prioritizing...' : 'AI Prioritize'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingTask(null);
                  setTaskTitle('');
                  setTaskDesc('');
                  setShowTaskForm(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Task</span>
              </button>
            </div>
          </div>

          {showTaskForm && (
            <form
              onSubmit={(e) => void handleSaveTask(e)}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-6 space-y-4"
            >
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                {editingTask ? 'Edit Task' : 'Create Smart Task'}
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Title</label>
                  <input
                    type="text"
                    required
                    maxLength={200}
                    value={taskTitle}
                    onChange={(e) => setTaskTitle(e.target.value)}
                    placeholder="Finish quarterly architecture review"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Priority</label>
                  <select
                    value={taskPriority}
                    onChange={(e) => setTaskPriority(e.target.value as TaskPriority)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Category</label>
                  <input
                    type="text"
                    maxLength={40}
                    value={taskCategory}
                    onChange={(e) => setTaskCategory(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Due Date</label>
                  <input
                    type="date"
                    value={taskDue}
                    onChange={(e) => setTaskDue(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Recurrence</label>
                  <select
                    value={taskRecurrence}
                    onChange={(e) => setTaskRecurrence(e.target.value as RecurrencePattern)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="none">One-time</option>
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                  </select>
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Notes</label>
                  <textarea
                    rows={2}
                    maxLength={1000}
                    value={taskDesc}
                    onChange={(e) => setTaskDesc(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-3.5 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowTaskForm(false)}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-blue-600 px-5 py-2 text-xs font-medium text-white hover:bg-blue-500"
                >
                  {editingTask ? 'Update Task' : 'Save Task'}
                </button>
              </div>
            </form>
          )}

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] overflow-hidden">
            {filteredTasks.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  No tasks match this view. Add a new task or switch filters.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredTasks.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-slate-50/70 dark:hover:bg-slate-900/40 transition-colors">
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => void handleToggleTask(t)}
                        className="text-slate-400 hover:text-blue-500 p-1 min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0"
                        aria-label={`Toggle ${t.title}`}
                      >
                        {t.completed ? (
                          <CheckCircle2 className="h-5 w-5 text-emerald-500" />
                        ) : (
                          <Circle className="h-5 w-5" />
                        )}
                      </button>
                      <div className="min-w-0">
                        <p
                          className={`text-sm font-medium truncate ${
                            t.completed
                              ? 'line-through text-slate-400 dark:text-slate-500'
                              : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {t.title}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {t.category} · Priority: {t.priority}
                          {t.dueDate ? ` · Due ${t.dueDate}` : ''}
                          {t.recurrence !== 'none' ? ` · Repeats ${t.recurrence}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {t.aiPriorityScore !== undefined && (
                        <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums hidden sm:inline">
                          AI {t.aiPriorityScore}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTask(t);
                          setTaskTitle(t.title);
                          setTaskDesc(t.description ?? '');
                          setTaskPriority(t.priority);
                          setTaskCategory(t.category);
                          setTaskDue(t.dueDate ?? todayDateStr());
                          setTaskRecurrence(t.recurrence);
                          setShowTaskForm(true);
                        }}
                        className="p-2 text-slate-400 hover:text-blue-500 min-h-[40px] min-w-[40px] flex items-center justify-center"
                        aria-label={`Edit ${t.title}`}
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteTask(t.id)}
                        className="p-2 text-slate-400 hover:text-rose-500 min-h-[40px] min-w-[40px] flex items-center justify-center"
                        aria-label={`Delete ${t.title}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: SMART CALENDAR & REMINDERS                                     */}
      {/* ===================================================================== */}
      {subTab === 'calendar' && (
        <div className="space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-1">
                {(['day', 'week', 'month'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setCalMode(m)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg capitalize ${
                      calMode === m
                        ? 'bg-slate-900 dark:bg-slate-700 text-white'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] px-3 py-2 text-xs text-slate-900 dark:text-white min-h-[40px]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleRequestNotifications()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1326] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 min-h-[40px]"
              >
                <Bell className="h-3.5 w-3.5 text-blue-500" />
                <span>{notifStatus === 'granted' ? 'Alerts Enabled' : 'Enable Alerts'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleSuggestSchedule()}
                disabled={suggestingSchedule}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1326] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 min-h-[40px]"
              >
                <Sparkles className="h-3.5 w-3.5 text-violet-500" />
                <span>{suggestingSchedule ? 'Optimizing...' : 'AI Schedule Tip'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowEventForm(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 min-h-[40px]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Event</span>
              </button>
            </div>
          </div>

          {aiScheduleTip && (
            <div className="rounded-2xl border border-blue-500/20 bg-blue-600/5 p-5 text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
              <p className="font-display text-xs font-semibold text-blue-600 dark:text-blue-400 mb-2">
                AI Scheduling Recommendation
              </p>
              {aiScheduleTip}
            </div>
          )}

          {showEventForm && (
            <form
              onSubmit={(e) => void handleSaveEvent(e)}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-6 space-y-4"
            >
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Schedule Event, Reminder or Deadline
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Title</label>
                  <input
                    type="text"
                    required
                    maxLength={200}
                    value={eventTitle}
                    onChange={(e) => setEventTitle(e.target.value)}
                    placeholder="Deep focus block: System Design"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Start</label>
                  <input
                    type="datetime-local"
                    required
                    value={eventStart}
                    onChange={(e) => setEventStart(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">End</label>
                  <input
                    type="datetime-local"
                    required
                    value={eventEnd}
                    onChange={(e) => setEventEnd(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Type</label>
                  <select
                    value={eventType}
                    onChange={(e) => setEventType(e.target.value as CalendarEventType)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="event">Calendar Event</option>
                    <option value="reminder">Reminder</option>
                    <option value="deadline">Deadline Alert</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                    Alert Lead Time (minutes)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={10080}
                    value={reminderMins}
                    onChange={(e) => setReminderMins(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowEventForm(false)}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-blue-600 px-5 py-2 text-xs font-medium text-white hover:bg-blue-500"
                >
                  Save Event
                </button>
              </div>
            </form>
          )}

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] overflow-hidden">
            {filteredEvents.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <CalendarIcon className="h-6 w-6 text-slate-400 mx-auto" />
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  No scheduled events or reminders in this {calMode} window.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredEvents.map((ev) => (
                  <li key={ev.id} className="flex items-center justify-between gap-4 px-5 py-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={async () => {
                          const next = !ev.completed;
                          await updateEvent(profile.uid, ev.id, { completed: next });
                          onEventsChange(events.map((item) => (item.id === ev.id ? { ...item, completed: next } : item)));
                        }}
                        className="text-slate-400 hover:text-blue-500 min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0"
                        aria-label={`Mark ${ev.title} done`}
                      >
                        {ev.completed ? (
                          <CheckCircle2 className="h-5 w-5 text-emerald-500" />
                        ) : (
                          <Circle className="h-5 w-5" />
                        )}
                      </button>
                      <div className="min-w-0">
                        <p className={`text-sm font-medium truncate ${ev.completed ? 'line-through text-slate-400' : 'text-slate-900 dark:text-white'}`}>
                          {ev.title}
                        </p>
                        <p className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
                          {ev.startIso.replace('T', ' ')} → {ev.endIso.slice(11, 16)} · {ev.eventType} · Alert {ev.reminderMinutesBefore}m prior
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteEvent(profile.uid, ev.id);
                        onEventsChange(events.filter((item) => item.id !== ev.id));
                      }}
                      className="p-2 text-slate-400 hover:text-rose-500 min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0"
                      aria-label={`Delete ${ev.title}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: AI STUDY PLANNER                                               */}
      {/* ===================================================================== */}
      {subTab === 'study' && (
        <div className="space-y-6">
          <div className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] grid md:grid-cols-3 items-stretch">
            <div className="md:col-span-2 p-6 sm:p-8 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                  AI Study Planner & Exam Prep
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 max-w-xl">
                  Generate spaced-repetition revision schedules, high-yield summaries, track deep-work minutes, and test yourself with AI quizzes.
                </p>
              </div>
              <div>
                <button
                  type="button"
                  onClick={() => setShowStudyForm(true)}
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-medium text-white hover:bg-blue-500 transition-colors"
                >
                  <Plus className="h-4 w-4" />
                  <span>Create AI Study Plan</span>
                </button>
              </div>
            </div>
            <div className="hidden md:block relative min-h-[180px]">
              <img
                src="/src/assets/images/focus_study_workspace_1796959733999.jpg"
                alt="Study workspace desk"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </div>
          </div>

          {showStudyForm && (
            <form
              onSubmit={(e) => void handleCreateStudyPlan(e)}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-6 space-y-4"
            >
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Generate Personalized Study Plan
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Subject</label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Linear Algebra"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Exam Date</label>
                  <input
                    type="date"
                    required
                    value={examDate}
                    onChange={(e) => setExamDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Daily Target (min)</label>
                  <input
                    type="number"
                    min={15}
                    max={600}
                    value={dailyMins}
                    onChange={(e) => setDailyMins(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div className="md:col-span-3">
                  <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Topics & Chapters</label>
                  <textarea
                    rows={2}
                    required
                    maxLength={1000}
                    value={topics}
                    onChange={(e) => setTopics(e.target.value)}
                    placeholder="Eigenvalues, Singular Value Decomposition, Vector Spaces, Orthogonality"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-3.5 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowStudyForm(false)}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={generatingStudy}
                  className="rounded-xl bg-blue-600 px-5 py-2 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  {generatingStudy ? 'Generating AI Plan & Quiz...' : 'Generate Plan'}
                </button>
              </div>
            </form>
          )}

          {studyPlans.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-10 text-center space-y-2">
              <BookOpen className="h-6 w-6 text-slate-400 mx-auto" />
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Create a study plan to unlock exam countdowns, revision schedules, and AI quizzes.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Plan Selector List */}
              <div className="space-y-3">
                {studyPlans.map((plan) => {
                  const daysLeft = Math.max(
                    0,
                    Math.ceil((new Date(plan.examDate).getTime() - Date.now()) / 86_400_000),
                  );
                  return (
                    <div
                      key={plan.id}
                      onClick={() => {
                        setActivePlanId(plan.id);
                        setQuizAnswers({});
                        setQuizSubmitted(false);
                      }}
                      className={`cursor-pointer rounded-2xl border p-4 transition-colors ${
                        activeStudyPlan?.id === plan.id
                          ? 'border-blue-600 bg-blue-600/5 dark:bg-blue-600/10'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                            {plan.subject}
                          </h4>
                          <p className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-1">
                            {daysLeft} days left · {plan.loggedMinutes}m studied
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={async (e) => {
                            e.stopPropagation();
                            await deleteStudyPlan(profile.uid, plan.id);
                            onStudyPlansChange(studyPlans.filter((item) => item.id !== plan.id));
                          }}
                          className="p-1.5 text-slate-400 hover:text-rose-500"
                          aria-label={`Delete ${plan.subject}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Active Plan Details + Timer + Quiz */}
              {activeStudyPlan && (
                <div className="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-6 space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
                    <div>
                      <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                        {activeStudyPlan.subject}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Exam {activeStudyPlan.examDate} · Target {activeStudyPlan.dailyMinutesTarget} min/day · Logged{' '}
                        <span className="font-mono tabular-nums">{activeStudyPlan.loggedMinutes}</span> min
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5">
                      {timerPlanId === activeStudyPlan.id ? (
                        <button
                          type="button"
                          onClick={() => void handleStopAndLogTimer(activeStudyPlan)}
                          className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-medium text-white hover:bg-rose-500"
                        >
                          <Pause className="h-3.5 w-3.5" />
                          <span className="font-mono tabular-nums">
                            Stop & Log ({Math.floor(timerSeconds / 60)}:{String(timerSeconds % 60).padStart(2, '0')})
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setTimerPlanId(activeStudyPlan.id);
                            setTimerSeconds(0);
                          }}
                          className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500"
                        >
                          <Play className="h-3.5 w-3.5" />
                          <span>Start Study Timer</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          const next = activeStudyPlan.loggedMinutes + 30;
                          await updateStudyPlan(profile.uid, activeStudyPlan.id, { loggedMinutes: next });
                          onStudyPlansChange(
                            studyPlans.map((p) => (p.id === activeStudyPlan.id ? { ...p, loggedMinutes: next } : p)),
                          );
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
                      >
                        <Clock className="h-3.5 w-3.5" />
                        <span>+30m</span>
                      </button>
                    </div>
                  </div>

                  {activeStudyPlan.revisionSchedule && (
                    <div className="space-y-1.5">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Revision Schedule
                      </h4>
                      <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                        {activeStudyPlan.revisionSchedule}
                      </p>
                    </div>
                  )}

                  {activeStudyPlan.summary && (
                    <div className="space-y-1.5 pt-4 border-t border-slate-100 dark:border-slate-800">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        AI Study Summary
                      </h4>
                      <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                        {activeStudyPlan.summary}
                      </p>
                    </div>
                  )}

                  {activeQuiz.length > 0 && (
                    <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        AI Practice Quiz
                      </h4>
                      {activeQuiz.map((q, qIdx) => (
                        <div key={qIdx} className="space-y-2 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
                          <p className="text-sm font-medium text-slate-900 dark:text-white">
                            {qIdx + 1}. {q.question}
                          </p>
                          <div className="grid sm:grid-cols-2 gap-2">
                            {q.options.map((opt, optIdx) => {
                              const picked = quizAnswers[qIdx] === optIdx;
                              const isCorrect = q.correctIndex === optIdx;
                              let btnClass =
                                'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300';
                              if (quizSubmitted) {
                                if (isCorrect) btnClass = 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
                                else if (picked) btnClass = 'border-rose-500 bg-rose-500/10 text-rose-700 dark:text-rose-300';
                              } else if (picked) {
                                btnClass = 'border-blue-600 bg-blue-600/10 text-blue-600 dark:text-blue-400';
                              }
                              return (
                                <button
                                  key={optIdx}
                                  type="button"
                                  disabled={quizSubmitted}
                                  onClick={() => setQuizAnswers((prev) => ({ ...prev, [qIdx]: optIdx }))}
                                  className={`text-left rounded-lg border px-3 py-2 text-xs transition-colors ${btnClass}`}
                                >
                                  {opt}
                                </button>
                              );
                            })}
                          </div>
                          {quizSubmitted && (
                            <p className="text-xs text-slate-500 dark:text-slate-400 pt-1">
                              {q.explanation}
                            </p>
                          )}
                        </div>
                      ))}
                      <div className="flex items-center justify-between">
                        {quizSubmitted ? (
                          <p className="text-sm font-medium text-slate-900 dark:text-white tabular-nums">
                            Score:{' '}
                            {activeQuiz.filter((q, idx) => quizAnswers[idx] === q.correctIndex).length} /{' '}
                            {activeQuiz.length}
                          </p>
                        ) : (
                          <span />
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (quizSubmitted) {
                              setQuizAnswers({});
                              setQuizSubmitted(false);
                            } else {
                              setQuizSubmitted(true);
                            }
                          }}
                          className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500"
                        >
                          {quizSubmitted ? 'Retry Quiz' : 'Check Answers'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
