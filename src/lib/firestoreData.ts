import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase.ts';
import type {
  CalendarEventItem,
  ChatMessageItem,
  ConversationThread,
  FeedbackTicket,
  GoalOrHabitItem,
  PlanTier,
  StudyPlanItem,
  SystemFeatureFlag,
  TaskItem,
  TelemetryRecord,
  UserProfile,
} from '../shared/types.ts';

export function todayDateStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDailyAiLimitForTier(tier: PlanTier): number {
  if (tier === 'yearly') return 1500;
  if (tier === 'monthly') return 500;
  return 15;
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }

    const isSuperAdmin = user.email === 'needlegamer4@gmail.com' && user.emailVerified;
    const payload = {
      uid: user.uid,
      email: (user.email ?? 'user@example.com').slice(0, 254),
      displayName: (user.displayName || user.email?.split('@')[0] || 'LIFEOS Member').slice(0, 100),
      photoUrl: (user.photoURL ?? '').slice(0, 500),
      role: isSuperAdmin ? 'admin' : 'user',
      planTier: 'free',
      subscriptionStatus: 'none',
      theme: 'dark',
      weatherCity: 'San Francisco',
      dailyFocusTargetMinutes: 120,
      aiRequestsToday: 0,
      aiRequestsResetDate: todayDateStr(),
      notificationsEnabled: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, payload);
    const created = await getDoc(ref);
    return created.data() as UserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserPreferences(
  uid: string,
  updates: Partial<
    Pick<
      UserProfile,
      'displayName' | 'photoUrl' | 'theme' | 'weatherCity' | 'dailyFocusTargetMinutes' | 'notificationsEnabled'
    >
  >,
) {
  const path = `users/${uid}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.displayName !== undefined) clean.displayName = updates.displayName.trim().slice(0, 100) || 'Member';
    if (updates.photoUrl !== undefined) clean.photoUrl = updates.photoUrl.slice(0, 500);
    if (updates.theme !== undefined) clean.theme = updates.theme;
    if (updates.weatherCity !== undefined) clean.weatherCity = updates.weatherCity.trim().slice(0, 100);
    if (updates.dailyFocusTargetMinutes !== undefined) {
      clean.dailyFocusTargetMinutes = Math.min(720, Math.max(10, Math.round(updates.dailyFocusTargetMinutes)));
    }
    if (updates.notificationsEnabled !== undefined) clean.notificationsEnabled = updates.notificationsEnabled;
    await updateDoc(doc(db, 'users', uid), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function incrementAiUsage(uid: string, profile: UserProfile): Promise<{ allowed: boolean; nextCount: number }> {
  const today = todayDateStr();
  const currentCount = profile.aiRequestsResetDate === today ? profile.aiRequestsToday : 0;
  const limitVal = getDailyAiLimitForTier(profile.planTier);
  if (currentCount >= limitVal) {
    return { allowed: false, nextCount: currentCount };
  }
  const nextCount = currentCount + 1;
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      aiRequestsToday: nextCount,
      aiRequestsResetDate: today,
      updatedAt: serverTimestamp(),
    });
    return { allowed: true, nextCount };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ============================================================================
// Tasks
// ============================================================================
export async function fetchTasks(uid: string): Promise<TaskItem[]> {
  const path = `users/${uid}/tasks`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TaskItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createTask(
  uid: string,
  input: Omit<TaskItem, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
): Promise<TaskItem> {
  const path = `users/${uid}/tasks`;
  try {
    const payload = {
      ownerId: uid,
      title: input.title.trim().slice(0, 200),
      description: (input.description ?? '').trim().slice(0, 1000),
      priority: input.priority,
      category: input.category.trim().slice(0, 40) || 'Personal',
      dueDate: (input.dueDate ?? '').slice(0, 32),
      recurrence: input.recurrence,
      completed: Boolean(input.completed),
      aiPriorityScore: input.aiPriorityScore ?? 50,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const docRef = await addDoc(collection(db, path), payload);
    return { id: docRef.id, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTask(
  uid: string,
  taskId: string,
  updates: Partial<Omit<TaskItem, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>,
) {
  const path = `users/${uid}/tasks/${taskId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.title !== undefined) clean.title = updates.title.trim().slice(0, 200);
    if (updates.description !== undefined) clean.description = updates.description.trim().slice(0, 1000);
    if (updates.priority !== undefined) clean.priority = updates.priority;
    if (updates.category !== undefined) clean.category = updates.category.trim().slice(0, 40);
    if (updates.dueDate !== undefined) clean.dueDate = updates.dueDate.slice(0, 32);
    if (updates.recurrence !== undefined) clean.recurrence = updates.recurrence;
    if (updates.completed !== undefined) clean.completed = updates.completed;
    if (updates.aiPriorityScore !== undefined) {
      clean.aiPriorityScore = Math.min(100, Math.max(0, Math.round(updates.aiPriorityScore)));
    }
    await updateDoc(doc(db, `users/${uid}/tasks`, taskId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTask(uid: string, taskId: string) {
  const path = `users/${uid}/tasks/${taskId}`;
  try {
    await deleteDoc(doc(db, `users/${uid}/tasks`, taskId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================================
// Calendar Events & Reminders
// ============================================================================
export async function fetchEvents(uid: string): Promise<CalendarEventItem[]> {
  const path = `users/${uid}/events`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('startIso', 'asc'),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CalendarEventItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createEvent(
  uid: string,
  input: Omit<CalendarEventItem, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
): Promise<CalendarEventItem> {
  const path = `users/${uid}/events`;
  try {
    const payload = {
      ownerId: uid,
      title: input.title.trim().slice(0, 200),
      notes: (input.notes ?? '').trim().slice(0, 1000),
      startIso: input.startIso.slice(0, 40),
      endIso: input.endIso.slice(0, 40),
      eventType: input.eventType,
      recurrence: input.recurrence,
      reminderMinutesBefore: Math.min(10080, Math.max(0, Math.round(input.reminderMinutesBefore))),
      completed: Boolean(input.completed),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const docRef = await addDoc(collection(db, path), payload);
    return { id: docRef.id, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateEvent(
  uid: string,
  eventId: string,
  updates: Partial<Omit<CalendarEventItem, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>,
) {
  const path = `users/${uid}/events/${eventId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.title !== undefined) clean.title = updates.title.trim().slice(0, 200);
    if (updates.notes !== undefined) clean.notes = updates.notes.trim().slice(0, 1000);
    if (updates.startIso !== undefined) clean.startIso = updates.startIso.slice(0, 40);
    if (updates.endIso !== undefined) clean.endIso = updates.endIso.slice(0, 40);
    if (updates.eventType !== undefined) clean.eventType = updates.eventType;
    if (updates.recurrence !== undefined) clean.recurrence = updates.recurrence;
    if (updates.reminderMinutesBefore !== undefined) {
      clean.reminderMinutesBefore = Math.min(10080, Math.max(0, Math.round(updates.reminderMinutesBefore)));
    }
    if (updates.completed !== undefined) clean.completed = updates.completed;
    await updateDoc(doc(db, `users/${uid}/events`, eventId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteEvent(uid: string, eventId: string) {
  const path = `users/${uid}/events/${eventId}`;
  try {
    await deleteDoc(doc(db, `users/${uid}/events`, eventId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================================
// Study Plans
// ============================================================================
export async function fetchStudyPlans(uid: string): Promise<StudyPlanItem[]> {
  const path = `users/${uid}/studyPlans`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('examDate', 'asc'),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StudyPlanItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createStudyPlan(
  uid: string,
  input: Omit<StudyPlanItem, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
): Promise<StudyPlanItem> {
  const path = `users/${uid}/studyPlans`;
  try {
    const payload = {
      ownerId: uid,
      subject: input.subject.trim().slice(0, 120),
      topics: input.topics.trim().slice(0, 1000),
      examDate: input.examDate.slice(0, 10),
      dailyMinutesTarget: Math.min(600, Math.max(10, Math.round(input.dailyMinutesTarget))),
      loggedMinutes: Math.max(0, Math.round(input.loggedMinutes)),
      revisionSchedule: (input.revisionSchedule ?? '').slice(0, 4000),
      summary: (input.summary ?? '').slice(0, 4000),
      quizJson: (input.quizJson ?? '[]').slice(0, 8000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const docRef = await addDoc(collection(db, path), payload);
    return { id: docRef.id, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateStudyPlan(
  uid: string,
  planId: string,
  updates: Partial<Omit<StudyPlanItem, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>,
) {
  const path = `users/${uid}/studyPlans/${planId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.loggedMinutes !== undefined) {
      clean.loggedMinutes = Math.min(100000, Math.max(0, Math.round(updates.loggedMinutes)));
    }
    if (updates.revisionSchedule !== undefined) clean.revisionSchedule = updates.revisionSchedule.slice(0, 4000);
    if (updates.summary !== undefined) clean.summary = updates.summary.slice(0, 4000);
    if (updates.quizJson !== undefined) clean.quizJson = updates.quizJson.slice(0, 8000);
    await updateDoc(doc(db, `users/${uid}/studyPlans`, planId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteStudyPlan(uid: string, planId: string) {
  const path = `users/${uid}/studyPlans/${planId}`;
  try {
    await deleteDoc(doc(db, `users/${uid}/studyPlans`, planId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================================
// Goals & Habits
// ============================================================================
export async function fetchGoals(uid: string): Promise<GoalOrHabitItem[]> {
  const path = `users/${uid}/goals`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<GoalOrHabitItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createGoal(
  uid: string,
  input: Omit<GoalOrHabitItem, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
): Promise<GoalOrHabitItem> {
  const path = `users/${uid}/goals`;
  try {
    const payload = {
      ownerId: uid,
      title: input.title.trim().slice(0, 160),
      kind: input.kind,
      category: input.category.trim().slice(0, 40) || 'Wellness',
      targetCount: Math.min(10000, Math.max(1, Math.round(input.targetCount))),
      currentCount: Math.max(0, Math.round(input.currentCount)),
      streak: Math.max(0, Math.round(input.streak)),
      lastCheckedDate: (input.lastCheckedDate ?? '').slice(0, 10),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const docRef = await addDoc(collection(db, path), payload);
    return { id: docRef.id, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateGoal(
  uid: string,
  goalId: string,
  updates: Partial<Omit<GoalOrHabitItem, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>,
) {
  const path = `users/${uid}/goals/${goalId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.title !== undefined) clean.title = updates.title.trim().slice(0, 160);
    if (updates.currentCount !== undefined) clean.currentCount = Math.min(100000, Math.max(0, Math.round(updates.currentCount)));
    if (updates.streak !== undefined) clean.streak = Math.min(10000, Math.max(0, Math.round(updates.streak)));
    if (updates.lastCheckedDate !== undefined) clean.lastCheckedDate = updates.lastCheckedDate.slice(0, 10);
    await updateDoc(doc(db, `users/${uid}/goals`, goalId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteGoal(uid: string, goalId: string) {
  const path = `users/${uid}/goals/${goalId}`;
  try {
    await deleteDoc(doc(db, `users/${uid}/goals`, goalId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================================
// AI Conversations & Messages
// ============================================================================
export async function fetchConversations(uid: string): Promise<ConversationThread[]> {
  const path = `users/${uid}/conversations`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ConversationThread, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createConversation(uid: string, title: string): Promise<ConversationThread> {
  const path = `users/${uid}/conversations`;
  try {
    const payload = {
      ownerId: uid,
      title: title.trim().slice(0, 160) || 'New Conversation',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const docRef = await addDoc(collection(db, path), payload);
    return { id: docRef.id, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteConversationThread(uid: string, convId: string) {
  const msgPath = `users/${uid}/conversations/${convId}/messages`;
  try {
    const msgSnap = await getDocs(
      query(collection(db, msgPath), where('ownerId', '==', uid), limit(200)),
    );
    const batch = writeBatch(db);
    msgSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, `users/${uid}/conversations`, convId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}/conversations/${convId}`);
  }
}

export async function fetchConversationMessages(uid: string, convId: string): Promise<ChatMessageItem[]> {
  const path = `users/${uid}/conversations/${convId}/messages`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'asc'),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessageItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addChatMessage(
  uid: string,
  convId: string,
  role: 'user' | 'assistant',
  content: string,
  actionSummary?: string,
): Promise<ChatMessageItem> {
  const path = `users/${uid}/conversations/${convId}/messages`;
  try {
    const payload: Record<string, unknown> = {
      ownerId: uid,
      role,
      content: content.slice(0, 12000),
      createdAt: serverTimestamp(),
    };
    if (actionSummary) {
      payload.actionSummary = actionSummary.slice(0, 500);
    }
    const docRef = await addDoc(collection(db, path), payload);
    await updateDoc(doc(db, `users/${uid}/conversations`, convId), {
      updatedAt: serverTimestamp(),
    });
    return {
      id: docRef.id,
      ownerId: uid,
      role,
      content,
      actionSummary,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// ============================================================================
// Feedback, Feature Flags, Telemetry & Admin Queries
// ============================================================================
export async function submitFeedback(
  uid: string,
  email: string,
  category: FeedbackTicket['category'],
  message: string,
) {
  const path = 'feedback';
  try {
    await addDoc(collection(db, path), {
      userId: uid,
      userEmail: email.slice(0, 254),
      category,
      message: message.trim().slice(0, 2000),
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function recordTelemetry(
  uid: string,
  payload: Omit<TelemetryRecord, 'id' | 'userId' | 'createdAt'>,
) {
  try {
    await addDoc(collection(db, 'telemetry'), {
      userId: uid,
      eventType: payload.eventType,
      route: payload.route.slice(0, 120),
      model: (payload.model ?? '').slice(0, 80),
      latencyMs: Math.min(120000, Math.max(0, Math.round(payload.latencyMs ?? 0))),
      status: payload.status,
      message: (payload.message ?? '').slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking telemetry log
  }
}

export async function fetchSystemFeatures(): Promise<SystemFeatureFlag[]> {
  try {
    const snap = await getDocs(query(collection(db, 'systemConfig'), limit(30)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SystemFeatureFlag, 'id'>) }));
  } catch {
    return [];
  }
}

export async function adminFetchAllUsers(): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    return snap.docs.map((d) => d.data() as UserProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminFetchAllFeedback(): Promise<FeedbackTicket[]> {
  const path = 'feedback';
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(100)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FeedbackTicket, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminUpdateFeedbackStatus(feedbackId: string, status: FeedbackTicket['status']) {
  const path = `feedback/${feedbackId}`;
  try {
    await updateDoc(doc(db, 'feedback', feedbackId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminFetchTelemetry(): Promise<TelemetryRecord[]> {
  const path = 'telemetry';
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(100)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TelemetryRecord, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminToggleFeatureFlag(flag: {
  id: string;
  key: string;
  label: string;
  enabled: boolean;
  description?: string;
}) {
  const path = `systemConfig/${flag.id}`;
  try {
    await setDoc(doc(db, 'systemConfig', flag.id), {
      key: flag.key,
      label: flag.label,
      enabled: flag.enabled,
      description: flag.description ?? '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function adminUpdateUserPlan(
  targetUid: string,
  planTier: PlanTier,
  subscriptionStatus: UserProfile['subscriptionStatus'],
) {
  const path = `users/${targetUid}`;
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      planTier,
      subscriptionStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function exportAllUserData(uid: string) {
  const [profileSnap, tasks, events, studyPlans, goals, conversations] = await Promise.all([
    getDoc(doc(db, 'users', uid)),
    fetchTasks(uid),
    fetchEvents(uid),
    fetchStudyPlans(uid),
    fetchGoals(uid),
    fetchConversations(uid),
  ]);
  return {
    exportedAt: new Date().toISOString(),
    profile: profileSnap.exists() ? profileSnap.data() : null,
    tasks,
    events,
    studyPlans,
    goals,
    conversations,
  };
}

export async function deleteAllUserAccountData(uid: string) {
  const subcollections = ['tasks', 'events', 'studyPlans', 'goals'];
  for (const sub of subcollections) {
    const snap = await getDocs(
      query(collection(db, `users/${uid}/${sub}`), where('ownerId', '==', uid), limit(200)),
    );
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }

  const convs = await fetchConversations(uid);
  for (const conv of convs) {
    await deleteConversationThread(uid, conv.id);
  }

  await deleteDoc(doc(db, 'users', uid));
}
