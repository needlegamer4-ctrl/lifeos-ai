import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  MessageSquarePlus,
  Mic,
  MicOff,
  Send,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  addChatMessage,
  createConversation,
  deleteConversationThread,
  fetchConversationMessages,
  fetchConversations,
  incrementAiUsage,
  recordTelemetry,
} from '../lib/firestoreData.ts';
import type {
  AssistantAction,
  CalendarEventItem,
  ChatMessageItem,
  ConversationThread,
  GoalOrHabitItem,
  StudyPlanItem,
  TaskItem,
  UserProfile,
} from '../shared/types.ts';

interface AssistantViewProps {
  profile: UserProfile;
  tasks: TaskItem[];
  events: CalendarEventItem[];
  goals: GoalOrHabitItem[];
  studyPlans: StudyPlanItem[];
  initialPrompt: string | null;
  onConsumeInitialPrompt: () => void;
  onExecuteActions: (actions: AssistantAction[]) => Promise<string[]>;
  onProfileQuotaUpdated: (nextCount: number) => void;
}

const EXAMPLE_COMMANDS = [
  'Remind me to study tomorrow at 7pm',
  'Plan my day based on my tasks',
  'Create a weekly study timetable for Calculus',
  'What tasks do I have today?',
  'Help me achieve my goals this week',
];

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export const AssistantView: React.FC<AssistantViewProps> = ({
  profile,
  tasks,
  events,
  goals,
  studyPlans,
  initialPrompt,
  onConsumeInitialPrompt,
  onExecuteActions,
  onProfileQuotaUpdated,
}) => {
  const [threads, setThreads] = useState<ConversationThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [input, setInput] = useState('');
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [voiceOutputEnabled, setVoiceOutputEnabled] = useState(false);
  const [listening, setListening] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoadingThreads(true);
      try {
        const list = await fetchConversations(profile.uid);
        if (!active) return;
        setThreads(list);
        if (list.length > 0) {
          setActiveThreadId(list[0].id);
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load conversations.');
      } finally {
        if (active) setLoadingThreads(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [profile.uid]);

  useEffect(() => {
    if (!activeThreadId) {
      setMessages([]);
      return;
    }
    let active = true;
    const loadMsgs = async () => {
      try {
        const list = await fetchConversationMessages(profile.uid, activeThreadId);
        if (active) setMessages(list);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load chat history.');
      }
    };
    void loadMsgs();
    return () => {
      active = false;
    };
  }, [profile.uid, activeThreadId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  useEffect(() => {
    if (initialPrompt) {
      onConsumeInitialPrompt();
      void sendMessage(initialPrompt);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPrompt]);

  const speakText = async (msgId: string, text: string) => {
    try {
      setSpeakingId(msgId);
      const res = await authFetch('/api/ai/tts', {
        method: 'POST',
        body: JSON.stringify({ text: text.slice(0, 1100), voiceName: 'Kore' }),
      });
      const json = (await res.json()) as { audioBase64?: string; error?: string };
      if (!res.ok || !json.audioBase64) {
        throw new Error(json.error || 'Voice synthesis failed.');
      }
      if (audioRef.current) {
        audioRef.current.pause();
      }
      const audio = new Audio(`data:audio/wav;base64,${json.audioBase64}`);
      audioRef.current = audio;
      audio.onended = () => setSpeakingId(null);
      audio.onerror = () => setSpeakingId(null);
      await audio.play();
    } catch (err) {
      setSpeakingId(null);
      setError(err instanceof Error ? err.message : 'Unable to play voice output.');
    }
  };

  const toggleVoiceInput = () => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      setError('Live speech recognition is unavailable in this browser. Type your request below.');
      return;
    }

    const rec = new SpeechRec();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript ?? '';
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => {
      setListening(false);
    };
    rec.onend = () => {
      setListening(false);
    };

    recognitionRef.current = rec;
    setError(null);
    setListening(true);
    rec.start();
  };

  const sendMessage = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || sending) return;

    setError(null);
    setSending(true);
    const startMs = performance.now();

    try {
      const quota = await incrementAiUsage(profile.uid, profile);
      if (!quota.allowed) {
        setError('Daily AI request quota reached for your plan. Upgrade in Profile to unlock higher limits.');
        setSending(false);
        return;
      }
      onProfileQuotaUpdated(quota.nextCount);

      let threadId = activeThreadId;
      if (!threadId) {
        const created = await createConversation(profile.uid, text.slice(0, 60));
        setThreads((prev) => [created, ...prev]);
        setActiveThreadId(created.id);
        threadId = created.id;
      }

      const userMsg = await addChatMessage(profile.uid, threadId, 'user', text);
      setMessages((prev) => [...prev, userMsg]);
      setInput('');

      const res = await authFetch('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: text,
          localIsoNow: new Date().toISOString(),
          history: messages.slice(-10).map((m) => ({ role: m.role, content: m.content })),
          context: {
            displayName: profile.displayName,
            tasks: tasks.slice(0, 25).map((t) => ({
              title: t.title,
              priority: t.priority,
              dueDate: t.dueDate,
              completed: t.completed,
              category: t.category,
            })),
            events: events.slice(0, 20).map((e) => ({
              title: e.title,
              startIso: e.startIso,
              eventType: e.eventType,
            })),
            goals: goals.slice(0, 15).map((g) => ({
              title: g.title,
              kind: g.kind,
              currentCount: g.currentCount,
              targetCount: g.targetCount,
              streak: g.streak,
            })),
            studyPlans: studyPlans.slice(0, 10).map((s) => ({
              subject: s.subject,
              examDate: s.examDate,
              dailyMinutesTarget: s.dailyMinutesTarget,
            })),
          },
        }),
      });

      const data = (await res.json()) as {
        reply?: string;
        actions?: AssistantAction[];
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || 'AI Assistant could not respond.');
      }

      const actionSummaries =
        data.actions && data.actions.length > 0 ? await onExecuteActions(data.actions) : [];

      const actionSummaryText = actionSummaries.length > 0 ? actionSummaries.join(' · ') : undefined;
      const replyText = data.reply || 'Done.';
      const assistantMsg = await addChatMessage(
        profile.uid,
        threadId,
        'assistant',
        replyText,
        actionSummaryText,
      );
      setMessages((prev) => [...prev, assistantMsg]);

      void recordTelemetry(profile.uid, {
        eventType: 'ai_request',
        route: '/api/ai/chat',
        model: 'gemini-4-hydrogen',
        latencyMs: Math.round(performance.now() - startMs),
        status: 'ok',
      });

      if (voiceOutputEnabled) {
        void speakText(assistantMsg.id, replyText);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Assistant request failed.';
      setError(msg);
      void recordTelemetry(profile.uid, {
        eventType: 'error',
        route: '/api/ai/chat',
        latencyMs: Math.round(performance.now() - startMs),
        status: 'error',
        message: msg,
      });
    } finally {
      setSending(false);
    }
  };

  const handleNewChat = async () => {
    setActiveThreadId(null);
    setMessages([]);
    setError(null);
  };

  const handleDeleteThread = async (threadId: string) => {
    try {
      await deleteConversationThread(profile.uid, threadId);
      const remaining = threads.filter((t) => t.id !== threadId);
      setThreads(remaining);
      if (activeThreadId === threadId) {
        setActiveThreadId(remaining[0]?.id ?? null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete conversation.');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 min-h-[calc(100vh-11rem)]">
      {/* Conversation History Sidebar */}
      <aside className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Conversations
          </h2>
          <button
            type="button"
            onClick={() => void handleNewChat()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            <span>New Chat</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-1.5 max-h-[260px] lg:max-h-[540px]">
          {loadingThreads ? (
            <p className="text-xs text-slate-500 p-2">Loading history...</p>
          ) : threads.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 p-2">
              Your conversations are saved privately here.
            </p>
          ) : (
            threads.map((t) => (
              <div
                key={t.id}
                className={`group flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs transition-colors ${
                  activeThreadId === t.id
                    ? 'bg-blue-600/10 text-blue-600 dark:text-blue-400 font-medium'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveThreadId(t.id)}
                  className="flex-1 text-left truncate py-1"
                >
                  {t.title}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteThread(t.id)}
                  aria-label={`Delete conversation ${t.title}`}
                  className="p-1.5 text-slate-400 hover:text-rose-500 transition-colors shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Main Chat Pane */}
      <section className="lg:col-span-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1326] flex flex-col overflow-hidden">
        {/* Chat Header */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h1 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              LIFEOS AI Assistant
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Context-aware planning, reminders, tasks & study timetables
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (audioRef.current) audioRef.current.pause();
              setVoiceOutputEnabled((v) => !v);
            }}
            className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 min-h-[40px] ${
              voiceOutputEnabled
                ? 'border-blue-600 bg-blue-600/10 text-blue-600 dark:text-blue-400'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {voiceOutputEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            <span>{voiceOutputEnabled ? 'Auto-Speak On' : 'Auto-Speak Off'}</span>
          </button>
        </div>

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5 max-h-[540px]">
          {messages.length === 0 ? (
            <div className="py-8 max-w-xl mx-auto space-y-6">
              <div className="space-y-2 text-center">
                <h3 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
                  How can I organize your day?
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Ask naturally. I can inspect your live tasks, create reminders, build study schedules, and coach your goals.
                </p>
              </div>
              <div className="grid sm:grid-cols-2 gap-2.5">
                {EXAMPLE_COMMANDS.map((cmd) => (
                  <button
                    key={cmd}
                    type="button"
                    onClick={() => void sendMessage(cmd)}
                    className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060914]/60 px-4 py-3 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500/60 transition-colors"
                  >
                    {cmd}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                    m.role === 'user'
                      ? 'bg-blue-600 text-white'
                      : 'border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060914]/80 text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {m.content}
                </div>
                {m.actionSummary && (
                  <div className="mt-1.5 flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{m.actionSummary}</span>
                  </div>
                )}
                {m.role === 'assistant' && (
                  <button
                    type="button"
                    onClick={() => void speakText(m.id, m.content)}
                    className="mt-1.5 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-blue-500 transition-colors"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                    <span>{speakingId === m.id ? 'Playing audio...' : 'Listen'}</span>
                  </button>
                )}
              </div>
            ))
          )}
          {sending && (
            <div className="text-xs text-slate-500 dark:text-slate-400">
              LIFEOS AI is thinking and checking your schedule...
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Error banner */}
        {error && (
          <div className="mx-6 mb-3 rounded-xl border border-rose-500/20 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-600 dark:text-rose-400">
            {error}
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage(input);
          }}
          className="p-4 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2.5"
        >
          <button
            type="button"
            onClick={toggleVoiceInput}
            aria-label={listening ? 'Stop voice input' : 'Start voice input'}
            className={`inline-flex items-center justify-center rounded-xl border p-3 transition-colors min-h-[44px] min-w-[44px] shrink-0 ${
              listening
                ? 'border-rose-500 bg-rose-500/10 text-rose-500'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>

          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={listening ? 'Listening...' : 'Type a command or question...'}
            className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060914] px-4 py-3 text-sm text-slate-900 dark:text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />

          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 transition-colors min-h-[44px] shrink-0"
          >
            <Send className="h-4 w-4" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>
      </section>
    </div>
  );
};
