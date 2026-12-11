import { type Content, type FunctionDeclaration, Type } from '@google/genai';
import { z } from 'zod';
import type { AssistantAction } from '../../shared/types.ts';
import { assertGeminiConfigured, getAiClient, TEXT_MODEL } from '../lib/gemini.ts';

export const AssistantChatSchema = z.object({
  message: z.string().min(1).max(4000),
  localIsoNow: z.string().max(40).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(4000),
      }),
    )
    .max(20)
    .optional(),
  context: z
    .object({
      displayName: z.string().max(100).optional(),
      tasks: z
        .array(
          z.object({
            title: z.string().max(200),
            priority: z.string().max(20),
            dueDate: z.string().max(40).optional(),
            completed: z.boolean(),
            category: z.string().max(40),
          }),
        )
        .max(40)
        .optional(),
      events: z
        .array(
          z.object({
            title: z.string().max(200),
            startIso: z.string().max(40),
            eventType: z.string().max(20),
          }),
        )
        .max(30)
        .optional(),
      goals: z
        .array(
          z.object({
            title: z.string().max(160),
            kind: z.string().max(20),
            currentCount: z.number(),
            targetCount: z.number(),
            streak: z.number(),
          }),
        )
        .max(20)
        .optional(),
      studyPlans: z
        .array(
          z.object({
            subject: z.string().max(120),
            examDate: z.string().max(10),
            dailyMinutesTarget: z.number(),
          }),
        )
        .max(15)
        .optional(),
    })
    .optional(),
});

const createTaskTool: FunctionDeclaration = {
  name: 'createTask',
  description: 'Create a new smart task for the user when they ask to add a task or to-do item.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      title: { type: Type.STRING, description: 'Clear task title (max 150 chars).' },
      description: { type: Type.STRING, description: 'Optional concise notes or steps.' },
      priority: {
        type: Type.STRING,
        description: 'One of: low, medium, high, urgent.',
      },
      category: { type: Type.STRING, description: 'Category such as Work, Study, Health, Personal.' },
      dueDate: { type: Type.STRING, description: 'Due date in YYYY-MM-DD format if mentioned.' },
      recurrence: {
        type: Type.STRING,
        description: 'One of: none, daily, weekly, monthly.',
      },
    },
    required: ['title', 'priority', 'category'],
  },
};

const createReminderOrEventTool: FunctionDeclaration = {
  name: 'createReminderOrEvent',
  description: 'Schedule a calendar event, study block, deadline alert, or reminder.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      title: { type: Type.STRING, description: 'Title of the event or reminder.' },
      notes: { type: Type.STRING, description: 'Optional context or agenda.' },
      startIso: {
        type: Type.STRING,
        description: 'Start date-time in ISO 8601 format (YYYY-MM-DDTHH:mm).',
      },
      endIso: {
        type: Type.STRING,
        description: 'End date-time in ISO 8601 format (YYYY-MM-DDTHH:mm).',
      },
      eventType: { type: Type.STRING, description: 'One of: event, reminder, deadline.' },
      recurrence: { type: Type.STRING, description: 'One of: none, daily, weekly, monthly.' },
      reminderMinutesBefore: {
        type: Type.INTEGER,
        description: 'Minutes before event to alert (default 15).',
      },
    },
    required: ['title', 'startIso', 'endIso', 'eventType'],
  },
};

const createGoalOrHabitTool: FunctionDeclaration = {
  name: 'createGoalOrHabit',
  description: 'Create a daily habit, weekly goal, or monthly goal to help the user achieve objectives.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      title: { type: Type.STRING, description: 'Goal or habit title.' },
      kind: { type: Type.STRING, description: 'One of: habit, weekly_goal, monthly_goal.' },
      category: { type: Type.STRING, description: 'Category such as Study, Fitness, Career, Finance.' },
      targetCount: { type: Type.INTEGER, description: 'Numeric target count (e.g., 1 for daily habit, 5 for weekly).' },
    },
    required: ['title', 'kind', 'category', 'targetCount'],
  },
};

const createStudyPlanTool: FunctionDeclaration = {
  name: 'createStudyPlan',
  description: 'Create a structured study plan or timetable for a subject and exam.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      subject: { type: Type.STRING, description: 'Subject name.' },
      topics: { type: Type.STRING, description: 'Comma-separated key topics to cover.' },
      examDate: { type: Type.STRING, description: 'Target exam date in YYYY-MM-DD.' },
      dailyMinutesTarget: { type: Type.INTEGER, description: 'Daily study target in minutes (15-360).' },
      revisionSchedule: { type: Type.STRING, description: 'Weekly timetable and spaced repetition plan.' },
    },
    required: ['subject', 'topics', 'examDate', 'dailyMinutesTarget', 'revisionSchedule'],
  },
};

export async function runAssistantChat(input: z.infer<typeof AssistantChatSchema>): Promise<{
  reply: string;
  actions: AssistantAction[];
}> {
  assertGeminiConfigured();

  const nowIso = input.localIsoNow || new Date().toISOString();
  const contextSummary = JSON.stringify(input.context ?? {}, null, 2);

  const systemInstruction = `You are LIFEOS AI, an executive personal life assistant ("Your Life. Your AI. Your Control.").
Current user local time: ${nowIso}.
User workspace context:
${contextSummary}

Capabilities & Rules:
1. Be concise, practical, encouraging, and directly helpful.
2. When the user asks to create a task, reminder, calendar block, habit/goal, or study plan/timetable, ALWAYS invoke the appropriate function tool(s) with accurate dates derived from ${nowIso}.
3. When the user asks "What tasks do I have today?" or "Plan my day", reference their actual tasks, events, and goals from the workspace context above.
4. Format dates cleanly and never invent completed tasks or fake external integrations.`;

  const contents: Content[] = [];
  for (const h of input.history ?? []) {
    contents.push({
      role: h.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: h.content }],
    });
  }
  contents.push({
    role: 'user',
    parts: [{ text: input.message }],
  });

  const tools = [
    {
      functionDeclarations: [
        createTaskTool,
        createReminderOrEventTool,
        createGoalOrHabitTool,
        createStudyPlanTool,
      ],
    },
  ];

  const ai = getAiClient();
  const firstResponse = await ai.models.generateContent({
    model: TEXT_MODEL,
    contents,
    config: {
      systemInstruction,
      tools,
    },
  });

  const functionCalls = firstResponse.functionCalls ?? [];
  const actions: AssistantAction[] = [];

  if (functionCalls.length > 0) {
    for (const fc of functionCalls) {
      const args = (fc.args ?? {}) as Record<string, unknown>;
      if (fc.name === 'createTask') {
        actions.push({ type: 'create_task', payload: args });
      } else if (fc.name === 'createReminderOrEvent') {
        actions.push({ type: 'create_event', payload: args });
      } else if (fc.name === 'createGoalOrHabit') {
        actions.push({ type: 'create_goal', payload: args });
      } else if (fc.name === 'createStudyPlan') {
        actions.push({ type: 'create_study_plan', payload: args });
      }
    }

    const modelContent = firstResponse.candidates?.[0]?.content;
    if (modelContent) {
      const followUpContents: Content[] = [
        ...contents,
        modelContent,
        {
          role: 'user',
          parts: functionCalls.map((fc) => ({
            functionResponse: {
              id: fc.id,
              name: fc.name,
              response: { status: 'queued_for_user_workspace', args: fc.args ?? {} },
            },
          })),
        },
      ];

      const secondResponse = await ai.models.generateContent({
        model: TEXT_MODEL,
        contents: followUpContents,
        config: { systemInstruction, tools },
      });

      const finalText = (secondResponse.text ?? '').trim();
      return {
        reply:
          finalText ||
          `Done — I have added ${actions.length} item${actions.length > 1 ? 's' : ''} to your workspace.`,
        actions,
      };
    }
  }

  return {
    reply: (firstResponse.text ?? 'I processed your request, please let me know how else I can help.').trim(),
    actions,
  };
}
