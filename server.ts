import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import {
  type AuthenticatedRequest,
  rateLimitAI,
  requireAdmin,
  requireAuth,
} from './src/server/middleware/auth.ts';
import { AssistantChatSchema, runAssistantChat } from './src/server/services/assistantService.ts';
import {
  DailyBriefingSchema,
  generateDailyBriefingWithAI,
  generateStudyAssetsWithAI,
  PrioritizeTasksSchema,
  prioritizeTasksWithAI,
  StudyPlanGenerateSchema,
  synthesizeSpeechWav,
  TranscribeSchema,
  transcribeAudioClip,
  TtsSchema,
} from './src/server/services/plannerService.ts';
import {
  PLAN_CATALOG,
  verifyPurchaseReceipt,
  VerifyReceiptSchema,
} from './src/server/services/subscriptionService.ts';
import { getWeatherSnapshot } from './src/server/services/weatherService.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  // Baseline security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Never expose server source files, environment files, or internal specs over HTTP
  app.use((req, res, next) => {
    const reqPath = req.path.toLowerCase();
    if (
      reqPath === '/server.ts' ||
      reqPath.startsWith('/src/server') ||
      reqPath.startsWith('/.env') ||
      reqPath.startsWith('/firestore.rules') ||
      reqPath === '/firebase-blueprint.json' ||
      reqPath === '/security_spec.md' ||
      reqPath.startsWith('/docs')
    ) {
      res.status(404).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '5mb' }));

  // Request telemetry log
  app.use('/api', (req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      const duration = Date.now() - start;
      console.log(`[API] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${duration}ms)`);
    });
    next();
  });

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'LIFEOS AI',
      timestamp: new Date().toISOString(),
    });
  });

  // Live weather endpoint (Open-Meteo)
  app.get('/api/weather', async (req, res, next) => {
    try {
      const city = typeof req.query.city === 'string' ? req.query.city.slice(0, 80) : undefined;
      const lat = req.query.lat ? Number(req.query.lat) : undefined;
      const lon = req.query.lon ? Number(req.query.lon) : undefined;

      if (lat !== undefined && (Number.isNaN(lat) || lat < -90 || lat > 90)) {
        res.status(400).json({ error: 'Invalid latitude parameter.' });
        return;
      }
      if (lon !== undefined && (Number.isNaN(lon) || lon < -180 || lon > 180)) {
        res.status(400).json({ error: 'Invalid longitude parameter.' });
        return;
      }

      const weather = await getWeatherSnapshot({ city, lat, lon });
      res.json(weather);
    } catch (error) {
      next(error);
    }
  });

  // Subscription plans catalog
  app.get('/api/subscriptions/plans', (_req, res) => {
    res.json({ plans: PLAN_CATALOG });
  });

  // Secure subscription receipt verification (never simulates fake payment)
  app.post('/api/subscriptions/verify-receipt', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = VerifyReceiptSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid receipt verification payload.', issues: parsed.error.issues });
        return;
      }
      const result = await verifyPurchaseReceipt(parsed.data);
      if (!result.verified) {
        const status = result.code === 'BILLING_PROVIDER_NOT_CONFIGURED' ? 503 : 400;
        res.status(status).json({ error: result.message, code: result.code });
        return;
      }
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  // Authenticated AI Assistant chat with function calling
  app.post('/api/ai/chat', requireAuth, rateLimitAI(25), async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = AssistantChatSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid chat message payload.', issues: parsed.error.issues });
        return;
      }
      const result = await runAssistantChat(parsed.data);
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  // AI Task Prioritization
  app.post('/api/ai/prioritize-tasks', requireAuth, rateLimitAI(15), async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = PrioritizeTasksSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid tasks payload.', issues: parsed.error.issues });
        return;
      }
      const rankings = await prioritizeTasksWithAI(parsed.data);
      res.json({ rankings });
    } catch (error) {
      next(error);
    }
  });

  // AI Study Plan, Summary & Quiz Generator
  app.post('/api/ai/study-plan', requireAuth, rateLimitAI(15), async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = StudyPlanGenerateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid study plan payload.', issues: parsed.error.issues });
        return;
      }
      const generated = await generateStudyAssetsWithAI(parsed.data);
      res.json(generated);
    } catch (error) {
      next(error);
    }
  });

  // AI Daily Productivity Briefing
  app.post('/api/ai/daily-briefing', requireAuth, rateLimitAI(15), async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = DailyBriefingSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid briefing request.', issues: parsed.error.issues });
        return;
      }
      const briefing = await generateDailyBriefingWithAI(parsed.data);
      res.json(briefing);
    } catch (error) {
      next(error);
    }
  });

  // Gemini Text-to-Speech (WAV output)
  app.post('/api/ai/tts', requireAuth, rateLimitAI(20), async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = TtsSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid TTS input.', issues: parsed.error.issues });
        return;
      }
      const audioBase64 = await synthesizeSpeechWav(parsed.data);
      res.json({ audioBase64, mimeType: 'audio/wav' });
    } catch (error) {
      next(error);
    }
  });

  // Gemini Audio Transcription
  app.post('/api/ai/transcribe', requireAuth, rateLimitAI(15), async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = TranscribeSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid audio upload.', issues: parsed.error.issues });
        return;
      }
      const transcript = await transcribeAudioClip(parsed.data);
      res.json({ transcript });
    } catch (error) {
      next(error);
    }
  });

  // Admin verification & server health summary (RBAC protected)
  app.get('/api/admin/diagnostics', requireAuth, requireAdmin, (_req: AuthenticatedRequest, res) => {
    res.json({
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
      stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
      googlePlayConfigured: Boolean(process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON),
      appleIapConfigured: Boolean(process.env.APPLE_APP_STORE_SHARED_SECRET),
      uptimeSeconds: Math.round(process.uptime()),
      nodeVersion: process.version,
    });
  });

  // Structured API error handler (never leak raw internal error details or env keys)
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[API Error]', err);
    if (err instanceof z.ZodError) {
      res.status(400).json({ error: 'Validation failed.', issues: err.issues });
      return;
    }
    const rawMessage = err instanceof Error ? err.message : '';
    if (rawMessage === 'AI_NOT_CONFIGURED' || rawMessage.includes('GEMINI_API_KEY')) {
      res.status(503).json({ error: 'AI service is not configured on this server.' });
      return;
    }
    res.status(500).json({ error: 'Unexpected server error. Please try again.' });
  });

  return app;
}

async function startServer() {
  const app = createApp();
  const httpServer = http.createServer(app);
  const isProd = process.env.NODE_ENV === 'production';
  const hmrDisabled = process.env.DISABLE_HMR === 'true';

  if (!isProd) {
    const vite = await createViteServer({
      server: hmrDisabled
        ? { middlewareMode: true, hmr: false, ws: false }
        : { middlewareMode: true, hmr: { server: httpServer }, ws: { server: httpServer } },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT ?? 3000);
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`LIFEOS AI server listening on http://0.0.0.0:${port}`);
  });
}

// Start HTTP server unless imported by test suite
if (!process.env.VITEST) {
  startServer().catch((err) => {
    console.error('Failed to start LIFEOS AI server:', err);
    process.exit(1);
  });
}
