import { Type } from '@google/genai';
import { z } from 'zod';
import {
  assertGeminiConfigured,
  getAiClient,
  getTtsAiClient,
  TEXT_MODEL,
  TRANSCRIBE_MODEL,
  TTS_MODEL,
} from '../lib/gemini.ts';

export const PrioritizeTasksSchema = z.object({
  tasks: z
    .array(
      z.object({
        id: z.string().max(128),
        title: z.string().max(200),
        priority: z.string().max(20),
        dueDate: z.string().max(40).optional(),
        category: z.string().max(40),
        completed: z.boolean(),
      }),
    )
    .min(1)
    .max(50),
  todayIso: z.string().max(40),
});

export const StudyPlanGenerateSchema = z.object({
  subject: z.string().min(1).max(120),
  topics: z.string().min(1).max(1000),
  examDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dailyMinutesTarget: z.number().int().min(10).max(600),
  todayIso: z.string().max(40),
});

export const DailyBriefingSchema = z.object({
  displayName: z.string().max(100),
  todayIso: z.string().max(40),
  pendingTasksCount: z.number().int().min(0),
  completedTasksCount: z.number().int().min(0),
  upcomingEvents: z.array(z.string().max(200)).max(10),
  topGoals: z.array(z.string().max(200)).max(10),
});

export const TtsSchema = z.object({
  text: z.string().min(1).max(1200),
  voiceName: z.enum(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']).optional(),
});

export const TranscribeSchema = z.object({
  audioBase64: z.string().min(20).max(3_500_000),
  mimeType: z.enum(['audio/webm', 'audio/mp3', 'audio/wav', 'audio/mpeg', 'audio/ogg']),
});

export async function prioritizeTasksWithAI(input: z.infer<typeof PrioritizeTasksSchema>) {
  assertGeminiConfigured();

  const pending = input.tasks.filter((t) => !t.completed);
  if (pending.length === 0) return [];

  const response = await getAiClient().models.generateContent({
    model: TEXT_MODEL,
    contents: `Today is ${input.todayIso}. Score and prioritize these pending tasks from 1 (lowest) to 100 (highest urgency/impact) and suggest an updated priority level:\n${JSON.stringify(pending)}`,
    config: {
      systemInstruction:
        'You are a productivity prioritization engine. Score tasks objectively based on deadline proximity, current priority, and impact.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            aiPriorityScore: { type: Type.INTEGER },
            suggestedPriority: { type: Type.STRING },
            reason: { type: Type.STRING },
          },
          required: ['id', 'aiPriorityScore', 'suggestedPriority', 'reason'],
        },
      },
    },
  });

  const raw = (response.text ?? '[]').trim();
  return JSON.parse(raw) as Array<{
    id: string;
    aiPriorityScore: number;
    suggestedPriority: string;
    reason: string;
  }>;
}

export async function generateStudyAssetsWithAI(input: z.infer<typeof StudyPlanGenerateSchema>) {
  assertGeminiConfigured();

  const response = await getAiClient().models.generateContent({
    model: TEXT_MODEL,
    contents: `Create a study plan starting ${input.todayIso} for exam date ${input.examDate}.
Subject: ${input.subject}
Topics: ${input.topics}
Daily study budget: ${input.dailyMinutesTarget} minutes.`,
    config: {
      systemInstruction:
        'You are an expert academic study strategist. Produce a spaced-repetition revision schedule, a crisp high-yield study summary, and a 4-question multiple-choice quiz.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          revisionSchedule: {
            type: Type.STRING,
            description: 'Concise day-by-day / spaced repetition schedule markdown or bullet text.',
          },
          summary: {
            type: Type.STRING,
            description: 'Concise high-yield revision notes covering the requested topics.',
          },
          quiz: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                question: { type: Type.STRING },
                options: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                correctIndex: { type: Type.INTEGER },
                explanation: { type: Type.STRING },
              },
              required: ['question', 'options', 'correctIndex', 'explanation'],
            },
          },
        },
        required: ['revisionSchedule', 'summary', 'quiz'],
      },
    },
  });

  const raw = (response.text ?? '{}').trim();
  return JSON.parse(raw) as {
    revisionSchedule: string;
    summary: string;
    quiz: Array<{
      question: string;
      options: string[];
      correctIndex: number;
      explanation: string;
    }>;
  };
}

export async function generateDailyBriefingWithAI(input: z.infer<typeof DailyBriefingSchema>) {
  assertGeminiConfigured();

  const response = await getAiClient().models.generateContent({
    model: TEXT_MODEL,
    contents: `Generate a concise daily productivity briefing for ${input.displayName} on ${input.todayIso}.
Pending tasks: ${input.pendingTasksCount}, Completed: ${input.completedTasksCount}.
Upcoming schedule: ${input.upcomingEvents.join('; ') || 'No scheduled blocks yet'}.
Active goals/habits: ${input.topGoals.join('; ') || 'No active goals yet'}.`,
    config: {
      systemInstruction:
        'Provide grounded, practical daily coaching suggestions and one motivational insight tailored to the user telemetry.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          focusDirective: { type: Type.STRING },
          suggestions: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          motivationalNote: { type: Type.STRING },
        },
        required: ['focusDirective', 'suggestions', 'motivationalNote'],
      },
    },
  });

  const raw = (response.text ?? '{}').trim();
  return JSON.parse(raw) as {
    focusDirective: string;
    suggestions: string[];
    motivationalNote: string;
  };
}

export async function synthesizeSpeechWav(input: z.infer<typeof TtsSchema>): Promise<string> {
  assertGeminiConfigured();

  const response = await getTtsAiClient().models.generateContent({
    model: TTS_MODEL,
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: input.text,
            speechMetadata: {
              style: 'Warm, clear, calm personal executive assistant',
            },
          },
        ],
      },
    ],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: input.voiceName ?? 'Kore' },
        },
      },
    },
  });

  const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!base64Audio) {
    throw new Error('Speech synthesis returned empty audio payload.');
  }
  return base64Audio;
}

export async function transcribeAudioClip(input: z.infer<typeof TranscribeSchema>): Promise<string> {
  assertGeminiConfigured();

  const response = await getAiClient().models.generateContent({
    model: TRANSCRIBE_MODEL,
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: input.mimeType,
            data: input.audioBase64,
          },
        },
        { text: 'Transcribe this voice command accurately into plain text.' },
      ],
    },
  });

  return (response.text ?? '').trim();
}
