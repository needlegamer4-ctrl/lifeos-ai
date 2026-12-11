export type ThemeMode = 'dark' | 'light';
export type PlanTier = 'free' | 'monthly' | 'yearly';
export type SubscriptionStatus = 'active' | 'canceled' | 'past_due' | 'none';
export type UserRole = 'user' | 'admin';

export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type RecurrencePattern = 'none' | 'daily' | 'weekly' | 'monthly';
export type CalendarEventType = 'event' | 'reminder' | 'deadline';
export type GoalKind = 'habit' | 'weekly_goal' | 'monthly_goal';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoUrl?: string;
  role: UserRole;
  planTier: PlanTier;
  subscriptionStatus: SubscriptionStatus;
  theme: ThemeMode;
  weatherCity?: string;
  dailyFocusTargetMinutes?: number;
  aiRequestsToday: number;
  aiRequestsResetDate: string;
  notificationsEnabled?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TaskItem {
  id: string;
  ownerId: string;
  title: string;
  description?: string;
  priority: TaskPriority;
  category: string;
  dueDate?: string;
  recurrence: RecurrencePattern;
  completed: boolean;
  aiPriorityScore?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CalendarEventItem {
  id: string;
  ownerId: string;
  title: string;
  notes?: string;
  startIso: string;
  endIso: string;
  eventType: CalendarEventType;
  recurrence: RecurrencePattern;
  reminderMinutesBefore: number;
  completed: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface QuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface StudyPlanItem {
  id: string;
  ownerId: string;
  subject: string;
  topics: string;
  examDate: string;
  dailyMinutesTarget: number;
  loggedMinutes: number;
  revisionSchedule?: string;
  summary?: string;
  quizJson?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GoalOrHabitItem {
  id: string;
  ownerId: string;
  title: string;
  kind: GoalKind;
  category: string;
  targetCount: number;
  currentCount: number;
  streak: number;
  lastCheckedDate?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ConversationThread {
  id: string;
  ownerId: string;
  title: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatMessageItem {
  id: string;
  ownerId: string;
  role: 'user' | 'assistant';
  content: string;
  actionSummary?: string;
  createdAt?: unknown;
}

export interface FeedbackTicket {
  id: string;
  userId: string;
  userEmail: string;
  category: 'feature' | 'bug' | 'billing' | 'general';
  message: string;
  status: 'open' | 'reviewed' | 'resolved';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SystemFeatureFlag {
  id: string;
  key: string;
  label: string;
  enabled: boolean;
  description?: string;
  updatedAt?: unknown;
}

export interface TelemetryRecord {
  id: string;
  userId: string;
  eventType: 'ai_request' | 'error';
  route: string;
  model?: string;
  latencyMs?: number;
  status: 'ok' | 'error';
  message?: string;
  createdAt?: unknown;
}

export interface AssistantAction {
  type: 'create_task' | 'create_event' | 'create_goal' | 'create_study_plan';
  payload: Record<string, unknown>;
}

export interface PlanDefinition {
  tier: PlanTier;
  name: string;
  audience: string;
  priceMonthlyUsd: number;
  priceYearlyUsd: number;
  dailyAiLimit: number;
  features: string[];
}

export interface WeatherSnapshot {
  city: string;
  temperatureC: number;
  condition: string;
  highC: number;
  lowC: number;
  windKmh: number;
}
