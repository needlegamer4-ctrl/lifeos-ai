import { GoogleGenAI } from '@google/genai';

function ensureApiKey(): string {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') {
    throw new Error('AI_NOT_CONFIGURED');
  }
  return key;
}

let cachedKey: string | null = null;
let cachedAi: GoogleGenAI | null = null;
let cachedTtsAi: GoogleGenAI | null = null;

export function getAiClient(): GoogleGenAI {
  const key = ensureApiKey();
  if (!cachedAi || cachedKey !== key) {
    cachedKey = key;
    cachedAi = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedTtsAi = null;
  }
  return cachedAi;
}

export function getTtsAiClient(): GoogleGenAI {
  const key = ensureApiKey();
  if (!cachedTtsAi || cachedKey !== key) {
    cachedKey = key;
    cachedTtsAi = new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedAi = null;
  }
  return cachedTtsAi;
}

export function assertGeminiConfigured(): void {
  ensureApiKey();
}

export const TEXT_MODEL = 'gemini-4-hydrogen';
export const TTS_MODEL = 'gemini-3.8-flash-lite-tts';
export const TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';
