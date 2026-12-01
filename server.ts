import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { registerNextGenAIRoutes, buildMediaParts } from './serverRoutesAI.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load local env files if present (Node 22 built-in process.loadEnvFile)
for (const envFile of ['.env.local', '.env']) {
  const envPath = path.join(__dirname, envFile);
  if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
    try {
      process.loadEnvFile(envPath);
    } catch {
      // Ignore parse warnings on optional env files
    }
  }
}

function readCliArg(name: string): string | undefined {
  const eqPrefix = `${name}=`;
  const eqMatch = process.argv.find((arg) => arg.startsWith(eqPrefix));
  if (eqMatch) return eqMatch.slice(eqPrefix.length);
  const idx = process.argv.indexOf(name);
  if (idx !== -1 && idx + 1 < process.argv.length) return process.argv[idx + 1];
  return undefined;
}

const cliPortRaw = readCliArg('--port');
const cliPort = cliPortRaw !== undefined ? Number(cliPortRaw) : NaN;
const PORT = !Number.isNaN(cliPort) && cliPort > 0 ? cliPort : (Number(process.env.PORT) || 3000);
const HOST = readCliArg('--host') || process.env.HOST || '0.0.0.0';
const runningViaTsx =
  process.execArgv.some((arg) => arg.includes('tsx')) ||
  process.argv.some((arg) => arg.includes('tsx'));
const isProd =
  process.env.NODE_ENV === 'production' ||
  (!runningViaTsx && fs.existsSync(path.join(__dirname, 'dist')));

// Primary balanced-fast model and high-throughput 1M-context lite model
const PRIMARY_MODEL = 'gemini-4-hydrogen';
const LITE_MODEL = 'gemini-3.5-flash-lite';

function getClient(apiVersion?: 'v1' | 'v1beta'): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Please check Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      ...(apiVersion ? { apiVersion } : {}),
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// Short-lived in-memory cache for identical deterministic requests (brainstorm/flashcards/quiz)
const responseCache = new Map<string, { data: unknown; expiresAt: number }>();

function getCached<T>(key: string): T | null {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    responseCache.delete(key);
    return null;
  }
  return entry.data as T;
}

function setCached(key: string, data: unknown, ttlMs = 180000) {
  if (responseCache.size > 100) {
    const firstKey = responseCache.keys().next().value;
    if (firstKey) responseCache.delete(firstKey);
  }
  responseCache.set(key, { data, expiresAt: Date.now() + ttlMs });
}

function isTextBasedFile(mime: string): boolean {
  return (
    mime.startsWith('text/') ||
    mime.includes('json') ||
    mime.includes('javascript') ||
    mime.includes('xml')
  );
}

function base64ToString(base64: string): string {
  try {
    return Buffer.from(base64, 'base64').toString('utf8');
  } catch {
    return '';
  }
}

function getFilePart(fileBase64: string, mimeType: string) {
  if (isTextBasedFile(mimeType)) {
    return { text: `[DOC]:\n${base64ToString(fileBase64)}` };
  }
  return { inlineData: { mimeType, data: fileBase64 } };
}

function parseJSON(text: string): any {
  const cleaned = text
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    try {
      const firstBracket = cleaned.indexOf('[');
      const lastBracket = cleaned.lastIndexOf(']');
      const firstBrace = cleaned.indexOf('{');
      const lastBrace = cleaned.lastIndexOf('}');

      // Try whichever outer container starts first (prevents slicing inner [...] from outer { "tasks": [...] })
      const tryObjectFirst =
        firstBrace !== -1 && lastBrace > firstBrace && (firstBracket === -1 || firstBrace < firstBracket);

      if (tryObjectFirst) {
        try {
          return JSON.parse(cleaned.substring(firstBrace, lastBrace + 1));
        } catch {
          if (firstBracket !== -1 && lastBracket > firstBracket) {
            return JSON.parse(cleaned.substring(firstBracket, lastBracket + 1));
          }
        }
      } else {
        if (firstBracket !== -1 && lastBracket > firstBracket) {
          try {
            return JSON.parse(cleaned.substring(firstBracket, lastBracket + 1));
          } catch {
            // fall through to object
          }
        }
        if (firstBrace !== -1 && lastBrace > firstBrace) {
          return JSON.parse(cleaned.substring(firstBrace, lastBrace + 1));
        }
      }
    } catch {
      // ignore
    }
    return null;
  }
}

function formatLocalDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function buildUpcomingCalendarReference(referenceDateStr?: string, horizonDays = 60): string {
  let baseDate: Date;
  if (referenceDateStr && /^\d{4}-\d{2}-\d{2}$/.test(referenceDateStr)) {
    const [y, m, day] = referenceDateStr.split('-').map(Number);
    baseDate = new Date(y, m - 1, day);
  } else {
    baseDate = new Date();
  }

  const lines: string[] = [];
  const compactTail: string[] = [];
  for (let i = 0; i <= horizonDays; i++) {
    const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + i);
    const iso = formatLocalDate(d);
    if (i <= 14) {
      const en = d.toLocaleDateString('en-US', { weekday: 'long' });
      const it = d.toLocaleDateString('it-IT', { weekday: 'long' });
      const label = i === 0 ? ' (Today / Oggi)' : i === 1 ? ' (Tomorrow / Domani)' : i === 2 ? ' (Day after tomorrow / Dopodomani)' : '';
      lines.push(`- ${iso}: ${it} / ${en}${label}`);
    } else {
      const itShort = d.toLocaleDateString('it-IT', { weekday: 'short' });
      const enShort = d.toLocaleDateString('en-US', { weekday: 'short' });
      compactTail.push(`${iso}(${itShort}/${enShort})`);
    }
  }
  if (compactTail.length > 0) {
    lines.push('Upcoming days (days 15-60):');
    for (let i = 0; i < compactTail.length; i += 7) {
      lines.push('  ' + compactTail.slice(i, i + 7).join(' | '));
    }
  }
  return lines.join('\n');
}

function combineAbortSignals(timeoutMs: number, externalSignal?: AbortSignal): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timer = setTimeout(() => {
    controller.abort(new Error(`AI request timed out after ${Math.round(timeoutMs / 1000)}s`));
  }, timeoutMs);
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

async function generateFastContent(
  params: {
    contents: any;
    config?: Record<string, any>;
    preferHighReasoning?: boolean;
    timeoutMs?: number;
    abortSignal?: AbortSignal;
  }
) {
  const ai = getClient();
  const models = params.preferHighReasoning
    ? [PRIMARY_MODEL, LITE_MODEL]
    : [LITE_MODEL, PRIMARY_MODEL];
  const perAttemptTimeoutMs = params.timeoutMs ?? 95_000;

  let lastError: any;

  for (let i = 0; i < models.length; i++) {
    if (params.abortSignal?.aborted) {
      throw new Error('Request cancelled by client.');
    }
    const model = models[i];
    const config = { ...(params.config || {}) };

    // Default to LOW thinking level on gemini-4-hydrogen for fast response latency unless caller explicitly requested a thinkingConfig
    if (model === PRIMARY_MODEL) {
      if (!config.thinkingConfig) {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      }
    } else {
      delete config.thinkingConfig;
    }

    const { signal, cleanup } = combineAbortSignals(perAttemptTimeoutMs, params.abortSignal);
    config.abortSignal = signal;

    try {
      return await ai.models.generateContent({
        model,
        contents: params.contents,
        config,
      });
    } catch (err: any) {
      lastError = err;
      if (params.abortSignal?.aborted) {
        throw err;
      }
      const msg = String(err?.message || '').toLowerCase();
      const status = err?.status;
      // Do not retry on invalid API key or client bad request unless model issue
      if (status === 400 && !msg.includes('thinking') && !msg.includes('model')) {
        throw err;
      }
      if (i < models.length - 1) {
        console.warn(`[AI Fallback] ${model} failed (${err?.message || status}), falling back to ${models[i + 1]}`);
        continue;
      }
    } finally {
      cleanup();
    }
  }

  throw lastError;
}

function mapApiError(err: any): { status: number; message: string } {
  const msg = String(err?.message || 'AI request failed.');
  const status = typeof err?.status === 'number' ? err.status : 500;
  if (status === 429 || msg.includes('429') || msg.toLowerCase().includes('quota')) {
    return { status: 429, message: 'Quota exceeded for the AI model. Please try again in a few moments.' };
  }
  if (status === 403 || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
    return { status, message: 'Invalid or missing Gemini API key. Check Settings > Secrets.' };
  }
  return { status: status >= 400 && status < 600 ? status : 500, message: msg };
}

// --- SECURITY, AUTH (scrypt + HMAC HttpOnly Cookie), RATE LIMITING & CONCURRENCY ---

const SESSION_COOKIE_NAME = 'mindflow_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const SESSION_SECRET =
  (process.env.MINDFLOW_SESSION_SECRET || '').trim() ||
  crypto
    .createHash('sha256')
    .update(
      `mindflow-session-v1:${process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.GEMINI_API_KEY || 'local-dev-secret'}`
    )
    .digest('hex');

function hashPasswordScrypt(clientPasswordHash: string): string {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(clientPasswordHash, salt, 32);
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`;
}

function verifyPasswordHash(storedHash: string, providedClientHash: string): boolean {
  if (!storedHash || !providedClientHash) return false;
  try {
    if (storedHash.startsWith('scrypt$')) {
      const parts = storedHash.split('$');
      if (parts.length !== 3) return false;
      const salt = Buffer.from(parts[1], 'hex');
      const expected = Buffer.from(parts[2], 'hex');
      const actual = crypto.scryptSync(providedClientHash, salt, expected.length);
      return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
    }
    // Legacy 64-char SHA-256 hex compatibility (constant-time compare)
    const a = Buffer.from(storedHash, 'utf8');
    const b = Buffer.from(providedClientHash, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function createSessionToken(email: string): string {
  const payload = Buffer.from(
    JSON.stringify({ email: email.trim().toLowerCase(), exp: Date.now() + SESSION_TTL_MS }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k) result[k] = decodeURIComponent(v);
  }
  return result;
}

function getSessionEmail(req: Request): string | null {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE_NAME];
    if (!token) return null;
    const dot = token.indexOf('.');
    if (dot === -1) return null;
    const payload = token.slice(0, dot);
    const sig = token.slice(dot + 1);
    const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed?.email || typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) return null;
    return String(parsed.email).trim().toLowerCase();
  } catch {
    return null;
  }
}

function setSessionCookie(req: Request, res: Response, email: string) {
  const token = createSessionToken(email);
  const isHttps =
    req.secure ||
    String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    ...(isHttps ? ['Secure'] : []),
  ];
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(req: Request, res: Response) {
  const isHttps =
    req.secure ||
    String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    'Max-Age=0',
    ...(isHttps ? ['Secure'] : []),
  ];
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function isLoopbackRequest(req: Request): boolean {
  const ip = String(req.ip || req.socket?.remoteAddress || '');
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

function createRateLimiter(options: { windowMs: number; max: number; label: string }) {
  const buckets = new Map<string, number[]>();
  const cleanupTimer = setInterval(() => {
    const cutoff = Date.now() - options.windowMs;
    for (const [k, list] of buckets.entries()) {
      const kept = list.filter((ts) => ts > cutoff);
      if (kept.length === 0) buckets.delete(k);
      else buckets.set(k, kept);
    }
  }, Math.max(options.windowMs, 60_000));
  cleanupTimer.unref?.();

  return (req: Request, res: Response, next: NextFunction) => {
    const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    const ip = forwarded || req.ip || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const list = (buckets.get(ip) || []).filter((ts) => ts > cutoff);
    if (list.length >= options.max) {
      res.setHeader('Retry-After', String(Math.ceil(options.windowMs / 1000)));
      return res.status(429).json({
        error: `Too many ${options.label} requests. Please wait a moment and try again.`,
      });
    }
    list.push(now);
    buckets.set(ip, list);
    next();
  };
}

// Heavy AI concurrency semaphore (protects Render 512 MB RAM from parallel OOM bursts)
const MAX_CONCURRENT_HEAVY_AI = 4;
const MAX_HEAVY_AI_QUEUE = 12;
let activeHeavyAI = 0;
const heavyAIWaiters: Array<() => void> = [];

async function withHeavyAISlot<T>(fn: () => Promise<T>): Promise<T> {
  if (activeHeavyAI >= MAX_CONCURRENT_HEAVY_AI) {
    if (heavyAIWaiters.length >= MAX_HEAVY_AI_QUEUE) {
      const err: any = new Error('Server is busy processing AI requests. Please retry in a few seconds.');
      err.status = 503;
      throw err;
    }
    await new Promise<void>((resolve) => heavyAIWaiters.push(resolve));
  }
  activeHeavyAI++;
  try {
    return await fn();
  } finally {
    activeHeavyAI = Math.max(0, activeHeavyAI - 1);
    const next = heavyAIWaiters.shift();
    if (next) next();
  }
}

function cleanupStaleTempFiles() {
  try {
    const tmpDir = os.tmpdir();
    const prefixes = ['vault_', 'media_raw_', 'dictation_'];
    const cutoff = Date.now() - 30 * 60 * 1000;
    for (const name of fs.readdirSync(tmpDir)) {
      if (!prefixes.some((p) => name.startsWith(p))) continue;
      const fullPath = path.join(tmpDir, name);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.isFile() && stat.mtimeMs < cutoff) {
          fs.unlinkSync(fullPath);
        }
      } catch {
        // ignore individual file errors
      }
    }
  } catch {
    // ignore tmp cleanup errors
  }
}

async function startServer() {
  cleanupStaleTempFiles();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '50mb' }));

  // Baseline security headers
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Async gzip compression for JSON responses (runs off the main event loop via libuv thread pool)
  app.use((req: Request, res: Response, next: NextFunction) => {
    const accept = String(req.headers['accept-encoding'] || '');
    if (!accept.includes('gzip') || req.path.endsWith('/stream') || req.path.startsWith('/api/vault/blobs/')) {
      return next();
    }
    const origJson = res.json.bind(res);
    res.json = ((body: any) => {
      try {
        const raw = Buffer.from(JSON.stringify(body), 'utf8');
        if (raw.length >= 2048 && raw.length <= 16 * 1024 * 1024) {
          zlib.gzip(raw, { level: zlib.constants.Z_BEST_SPEED }, (err, gz) => {
            if (res.headersSent) return;
            if (err) {
              origJson(body);
              return;
            }
            res.setHeader('Content-Encoding', 'gzip');
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Vary', 'Accept-Encoding');
            res.end(gz);
          });
          return res;
        }
      } catch {
        // Fallback to standard res.json
      }
      return origJson(body);
    }) as any;
    next();
  });

  const authRateLimiter = createRateLimiter({ windowMs: 60_000, max: 30, label: 'auth/sync' });
  const aiRateLimiter = createRateLimiter({ windowMs: 60_000, max: 45, label: 'AI' });
  const uploadRateLimiter = createRateLimiter({ windowMs: 60_000, max: 20, label: 'upload' });

  const requireAuthenticatedSession = (req: Request, res: Response, next: NextFunction) => {
    const email = getSessionEmail(req);
    if (!email) {
      return res.status(401).json({
        error: 'Autenticazione richiesta per accedere ai servizi AI e Cloud Vault.',
        code: 'AUTH_REQUIRED',
      });
    }
    (req as any).mindflowUserEmail = email;
    next();
  };

  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    const start = Date.now();
    res.on('finish', () => {
      console.log(`[API] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - start}ms)`);
    });
    next();
  });

  // Protect all AI & Cloud Vault endpoints with real HttpOnly HMAC session cookie + rate limits
  app.use('/api/gemini', requireAuthenticatedSession, aiRateLimiter);
  app.use('/api/gemini/files', uploadRateLimiter);
  app.use('/api/vault', requireAuthenticatedSession, uploadRateLimiter);

  // --- GEMINI API ROUTES ---

  // 1. Brainstorm 2.0 (context-aware with existing projects/exams + PDF/image support + distributed subtasks)
  app.post('/api/gemini/brainstorm', async (req: Request, res: Response) => {
    try {
      const {
        input = '',
        localDate,
        existingProjects = [],
        existingTests = [],
        files = [],
        fileUris = [],
      } = req.body || {};
      const hasMedia = (Array.isArray(files) && files.length > 0) || (Array.isArray(fileUris) && fileUris.length > 0);
      if ((!input || typeof input !== 'string' || !input.trim()) && !hasMedia) {
        return res.status(400).json({ error: 'Input text or attachment is required.' });
      }

      const todayStr = typeof localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(localDate)
        ? localDate
        : formatLocalDate(new Date());

      const calendarRef = buildUpcomingCalendarReference(todayStr);
      const projCtx = Array.isArray(existingProjects)
        ? existingProjects.slice(0, 20).map((p: any) => ({ id: p.id, title: p.title, deadline: p.deadline }))
        : [];
      const testCtx = Array.isArray(existingTests)
        ? existingTests.slice(0, 20).map((t: any) => ({ id: t.id, title: t.title, subject: t.subject, date: t.date }))
        : [];

      const userScope = String((req as any).mindflowUserEmail || 'anon');
      const ctxHash = !hasMedia
        ? crypto
            .createHash('sha1')
            .update(JSON.stringify({ projCtx, testCtx }))
            .digest('hex')
            .slice(0, 16)
        : '';
      const cacheKey = !hasMedia
        ? `brainstorm:${userScope}:${todayStr}:${ctxHash}:${String(input).trim()}`
        : '';
      const cached = cacheKey ? getCached(cacheKey) : null;
      if (cached) {
        return res.json(cached);
      }

      const prompt = `Role: Precise Academic Scheduler for MindFlow Second Brain.
Task: Extract tasks, tests/exams, and projects from the user input and any attached syllabus/whiteboard/PDF image.

REFERENCE CALENDAR (Use these EXACT YYYY-MM-DD dates):
Today: ${todayStr}
Upcoming days:
${calendarRef}

EXISTING ACTIVE PROJECTS (link matching tasks with exact "projectId" instead of creating duplicate projects!):
${JSON.stringify(projCtx)}

EXISTING UPCOMING EXAMS (link matching study tasks with exact "testId" instead of creating duplicate exams!):
${JSON.stringify(testCtx)}

RULES:
1. Date block logic: Apply mentioned dates ("Domani:", "Venerdì", "25 novembre", etc.) strictly as YYYY-MM-DD using the Reference Calendar. Default to ${todayStr}.
2. Split distinct comma- or "e"/"and"-joined activities into separate tasks.
3. Priority: "alta"/"high"/"urgente" -> "high", "bassa"/"low" -> "low", otherwise "medium".
4. Context Linking: If a task belongs to one of the EXISTING PROJECTS, set its "projectId" to that exact id. If a study task prepares for one of the EXISTING EXAMS, set its "testId" to that exact id.
5. Project Subtasks Distribution: For NEW projects with subtasks, give each subtask a realistic intermediate YYYY-MM-DD date distributed between ${todayStr} and the project's deadline (NEVER dump all subtasks on deadline day!).
6. Classify exams/tests into "tests" (with optional cfu integer, default 6), new projects into "projects", and actionable study items into "tasks".

USER INPUT:
${String(input || '').trim() || '(Analyze the attached image/document and extract all exams, deadlines, projects, and actionable study tasks.)'}`;

      const mediaParts = buildMediaParts(files, fileUris, getFilePart);

      const response = await generateFastContent({
        contents: [{ role: 'user', parts: [...mediaParts, { text: prompt }] }],
        preferHighReasoning: hasMedia,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              tasks: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    date: { type: Type.STRING },
                    priority: { type: Type.STRING },
                    projectId: { type: Type.STRING },
                    testId: { type: Type.STRING },
                  },
                  required: ['title', 'date', 'priority'],
                },
              },
              tests: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    subject: { type: Type.STRING },
                    date: { type: Type.STRING },
                    cfu: { type: Type.INTEGER },
                  },
                  required: ['title', 'date'],
                },
              },
              projects: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    deadline: { type: Type.STRING },
                    subtasks: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          title: { type: Type.STRING },
                          date: { type: Type.STRING },
                        },
                        required: ['title'],
                      },
                    },
                  },
                  required: ['title', 'deadline'],
                },
              },
            },
            required: ['tasks', 'tests', 'projects'],
          },
        },
      });

      const parsed = parseJSON(response.text || '{}') || { tasks: [], tests: [], projects: [] };
      const normalized = {
        tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
        tests: Array.isArray(parsed.tests) ? parsed.tests : [],
        projects: Array.isArray(parsed.projects) ? parsed.projects : [],
      };

      if (cacheKey) setCached(cacheKey, normalized);
      res.json(normalized);
    } catch (err: any) {
      const mapped = mapApiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // --- FLASHCARDS ENGINE HELPERS (2-STAGE EXHAUSTIVE PIPELINE) ---

  type FlashcardItem = { front: string; back: string };
  type FlashcardCoverageDepth = 'standard' | 'complete' | 'exhaustive';
  type FlashcardSectionPlan = {
    title: string;
    pageOrLocationHint?: string;
    concepts: string[];
  };
  type FlashcardProgressEvent = {
    phase: 'analyzing' | 'mapped' | 'generating';
    completedBatches: number;
    totalBatches: number;
    totalConcepts: number;
    currentSection?: string;
    cardsCount: number;
    sections?: string[];
  };

  function parseFlashcardArray(rawText: string): FlashcardItem[] {
    const sanitize = (arr: any[]): FlashcardItem[] =>
      arr
        .filter((item) => item && typeof item.front === 'string' && typeof item.back === 'string')
        .map((item) => ({ front: item.front.trim(), back: item.back.trim() }))
        .filter((item) => item.front.length > 0 && item.back.length > 0);

    const parsed = parseJSON(rawText);
    if (Array.isArray(parsed)) {
      return sanitize(parsed);
    }

    // Resilient recovery if a massive JSON array was truncated mid-object
    const recovered: FlashcardItem[] = [];
    let inString = false;
    let escaped = false;
    let depth = 0;
    let objStart = -1;

    for (let i = 0; i < rawText.length; i++) {
      const ch = rawText[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
        continue;
      }
      if (ch === '{') {
        if (depth === 0) objStart = i;
        depth++;
      } else if (ch === '}') {
        depth--;
        if (depth === 0 && objStart !== -1) {
          const slice = rawText.slice(objStart, i + 1);
          objStart = -1;
          try {
            const obj = JSON.parse(slice);
            if (obj && typeof obj.front === 'string' && typeof obj.back === 'string') {
              const front = obj.front.trim();
              const back = obj.back.trim();
              if (front && back) recovered.push({ front, back });
            }
          } catch {
            // Skip malformed fragment
          }
        }
      }
    }
    return recovered;
  }

  function normalizeFrontKey(text: string): string {
    return text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function deduplicateFlashcards(cards: FlashcardItem[], existingFronts: string[] = []): FlashcardItem[] {
    const seen = new Set<string>(existingFronts.map(normalizeFrontKey).filter(Boolean));
    const unique: FlashcardItem[] = [];
    for (const card of cards) {
      const key = normalizeFrontKey(card.front);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      unique.push(card);
    }
    return unique;
  }

  async function generateContentWithBackoff(params: {
    contents: any;
    config?: Record<string, any>;
    preferHighReasoning?: boolean;
    timeoutMs?: number;
    abortSignal?: AbortSignal;
  }) {
    const delays = [2000, 4500];
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      if (params.abortSignal?.aborted) {
        throw new Error('Request cancelled by client.');
      }
      try {
        return await generateFastContent(params);
      } catch (err: any) {
        if (params.abortSignal?.aborted) {
          throw err;
        }
        const status = err?.status;
        const msg = String(err?.message || '').toLowerCase();
        const isTransient = status === 429 || status === 503 || msg.includes('429') || msg.includes('quota') || msg.includes('overloaded');
        if (!isTransient || attempt === delays.length) {
          throw err;
        }
        await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
      }
    }
    throw new Error('AI request failed after retries.');
  }

  function groupSectionsIntoBatches(
    rawSections: FlashcardSectionPlan[],
    depth: FlashcardCoverageDepth
  ): FlashcardSectionPlan[] {
    const maxConceptsPerBatch = depth === 'exhaustive' ? 16 : 20;
    const mergeThreshold = depth === 'exhaustive' ? 12 : 16;
    const maxBatches = depth === 'exhaustive' ? 12 : 6;

    // 1. Clean sections and split overly dense sections so no batch skips subtopics
    const splitSections: FlashcardSectionPlan[] = [];
    for (const sec of rawSections) {
      const title = String(sec?.title || '').trim();
      const hint = typeof sec?.pageOrLocationHint === 'string' ? sec.pageOrLocationHint.trim() : '';
      const concepts = Array.isArray(sec?.concepts)
        ? sec.concepts.map((c) => String(c || '').trim()).filter(Boolean)
        : [];
      if (!title && concepts.length === 0) continue;

      if (concepts.length <= maxConceptsPerBatch) {
        splitSections.push({ title: title || 'Section', pageOrLocationHint: hint || undefined, concepts });
      } else {
        const totalParts = Math.ceil(concepts.length / maxConceptsPerBatch);
        for (let part = 0; part < totalParts; part++) {
          const slice = concepts.slice(part * maxConceptsPerBatch, (part + 1) * maxConceptsPerBatch);
          splitSections.push({
            title: `${title || 'Section'} (${part + 1}/${totalParts})`,
            pageOrLocationHint: hint || undefined,
            concepts: slice,
          });
        }
      }
    }

    if (splitSections.length === 0) return [];

    // 2. Merge very small adjacent sections so API calls stay balanced
    const merged: FlashcardSectionPlan[] = [];
    for (const sec of splitSections) {
      const prev = merged[merged.length - 1];
      if (
        prev &&
        prev.concepts.length + sec.concepts.length <= mergeThreshold &&
        prev.concepts.length < mergeThreshold
      ) {
        prev.title = `${prev.title} & ${sec.title}`;
        if (sec.pageOrLocationHint) {
          prev.pageOrLocationHint = prev.pageOrLocationHint
            ? `${prev.pageOrLocationHint}; ${sec.pageOrLocationHint}`
            : sec.pageOrLocationHint;
        }
        prev.concepts.push(...sec.concepts);
      } else {
        merged.push({
          title: sec.title,
          pageOrLocationHint: sec.pageOrLocationHint,
          concepts: [...sec.concepts],
        });
      }
    }

    // 3. If still above maxBatches, compact adjacent batches evenly without dropping ANY concept
    while (merged.length > maxBatches) {
      let minIdx = 0;
      let minSum = Infinity;
      for (let i = 0; i < merged.length - 1; i++) {
        const sum = merged[i].concepts.length + merged[i + 1].concepts.length;
        if (sum < minSum) {
          minSum = sum;
          minIdx = i;
        }
      }
      const a = merged[minIdx];
      const b = merged[minIdx + 1];
      merged.splice(minIdx, 2, {
        title: `${a.title} + ${b.title}`,
        pageOrLocationHint: [a.pageOrLocationHint, b.pageOrLocationHint].filter(Boolean).join('; ') || undefined,
        concepts: [...a.concepts, ...b.concepts],
      });
    }

    return merged;
  }

  async function runFlashcardsPipeline(params: {
    files: any[];
    fileUris?: { uri: string; mimeType: string }[];
    language: string;
    topicOrNotes: string;
    coverageDepth?: string;
    cardStyle?: 'standard' | 'cloze';
    existingFronts?: string[];
    isAborted?: () => boolean;
    abortSignal?: AbortSignal;
    onProgress?: (ev: FlashcardProgressEvent) => void;
  }): Promise<{
    cards: FlashcardItem[];
    meta: { sectionsCount: number; conceptsCount: number; depth: FlashcardCoverageDepth; failedBatches?: number };
  }> {
    const {
      files = [],
      fileUris = [],
      language = 'en',
      topicOrNotes = '',
      cardStyle = 'standard',
      existingFronts = [],
      isAborted,
      abortSignal,
      onProgress,
    } = params;
    const lang = language === 'it' ? 'ITALIANO' : 'ENGLISH';
    const rawDepth = params.coverageDepth;
    const depth: FlashcardCoverageDepth =
      rawDepth === 'standard' || rawDepth === 'complete' || rawDepth === 'exhaustive'
        ? rawDepth
        : 'exhaustive';

    const fileParts = buildMediaParts(files, fileUris, getFilePart);

    const clozeDirective =
      cardStyle === 'cloze'
        ? `\nCLOZE DELETION FORMAT REQUIRED:
- Format EVERY "front" as a concise, high-yield statement containing 1 or 2 cloze deletions using exact syntax {{c1::missing term or formula}} (e.g., "Secondo il Teorema di Rolle, se f è continua in [a,b] e derivabile in (a,b) con f(a)=f(b), esiste almeno un punto c tale che {{c1::f'(c) = 0}}.").
- In "back", provide the full revealed answer plus a crisp conceptual explanation or formula breakdown.\n`
        : '';

    const topicFocus = topicOrNotes?.trim()
      ? `\n--- SPECIFIC TOPIC / STUDY NOTES PROVIDED ---\n${topicOrNotes.trim()}\n`
      : '';

    const cleanExistingFronts = Array.isArray(existingFronts)
      ? existingFronts.map((f) => String(f || '').trim()).filter(Boolean)
      : [];

    const existingBlock =
      cleanExistingFronts.length > 0
        ? `\n--- EXISTING FLASHCARDS ALREADY IN THIS DECK (DO NOT REPEAT THESE) ---\n${cleanExistingFronts
            .slice(0, 260)
            .map((q, idx) => `${idx + 1}. ${q}`)
            .join('\n')}\n`
        : '';

    // FAST SINGLE-PASS MODE ('standard')
    if (depth === 'standard') {
      onProgress?.({
        phase: 'generating',
        completedBatches: 0,
        totalBatches: 1,
        totalConcepts: 0,
        currentSection: language === 'it' ? 'Concetti chiave principali' : 'Key high-yield concepts',
        cardsCount: 0,
      });

      const standardPrompt = `You are a world-class academic tutor and master educator.
Analyze all the provided study material, notes, and topics and generate high-yield active recall flashcards covering all primary concepts.
Language: ${lang}.
${topicFocus}${existingBlock}${clozeDirective}
RULES:
1. Cover every core concept, key definition, primary formula, and main distinction clearly without arbitrary low caps.
2. Atomic Active Recall: test ONE specific concept per card. Keep each "front" self-contained so it makes full sense when shuffled in spaced repetition.
3. Use LaTeX ($...$ / $$...$$) for mathematical or scientific formulas when applicable, and concise structured explanations in "back".`;

      const response = await generateContentWithBackoff({
        contents: [{ role: 'user', parts: [...fileParts, { text: standardPrompt }] }],
        preferHighReasoning: true,
        timeoutMs: 95_000,
        abortSignal,
        config: {
          maxOutputTokens: 32768,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                front: { type: Type.STRING },
                back: { type: Type.STRING },
              },
              required: ['front', 'back'],
            },
          },
        },
      });

      const cards = deduplicateFlashcards(parseFlashcardArray(response.text || '[]'), cleanExistingFronts);
      onProgress?.({
        phase: 'generating',
        completedBatches: 1,
        totalBatches: 1,
        totalConcepts: cards.length,
        cardsCount: cards.length,
      });
      return { cards, meta: { sectionsCount: 1, conceptsCount: cards.length, depth } };
    }

    // 2-STAGE EXHAUSTIVE / COMPLETE PIPELINE
    onProgress?.({
      phase: 'analyzing',
      completedBatches: 0,
      totalBatches: 0,
      totalConcepts: 0,
      cardsCount: 0,
    });

    const granularityDirective =
      depth === 'exhaustive'
        ? `MAXIMUM EXHAUSTIVENESS MODE (100% DOCUMENT COVERAGE):
- Scan EVERY SINGLE PAGE, slide, paragraph, table, diagram/figure, formula, theorem, proof step, classification list, exception, edge case, numerical constant, named example, and footnote from the very beginning to the very end.
- Decompose the entire document into fine-grained sequential study sections (roughly every major subheading or every 2–5 pages of dense content).
- Inside each section's "concepts" array, enumerate EVERY SINGLE atomic testable fact/concept/formula/definition/comparison/mechanism/exception that a strict university professor could ask in an oral or written exam. Do NOT summarize or collapse multiple sub-concepts into one vague bullet!
- For a rich multi-page PDF, it is normal and expected to list 50–150+ granular atomic concepts across 4–12 sections.`
        : `COMPLETE COVERAGE MODE:
- Scan the entire document from beginning to end without skipping middle or final pages.
- Decompose the material into clear sequential thematic sections.
- Inside each section's "concepts" array, list every important concept, definition, formula, theorem, mechanism, comparison, and notable exception needed for solid exam preparation.`;

    const gapDirective =
      cleanExistingFronts.length > 0
        ? `\nGAP-FILLING MODE ACTIVE:
The user already has flashcards covering the questions listed under EXISTING FLASHCARDS below.
Extract ONLY the concepts, subtopics, formulas, edge cases, examples, tables, and subtle nuances from the document that are NOT ALREADY covered by those existing flashcards. Skip anything already adequately tested.`
        : '';

    const outlinePrompt = `You are a meticulous university curriculum architect performing Stage 1 (Exhaustive Syllabus Mapping) of flashcard generation.
Output Language for section titles and concept labels: ${lang}.
${topicFocus}${gapDirective}${existingBlock}
${granularityDirective}

Return strictly valid JSON matching the schema with an ordered list of sections covering the ENTIRE material from start to finish.`;

    let plannedSections: FlashcardSectionPlan[] = [];
    try {
      const outlineRes = await generateContentWithBackoff({
        contents: [{ role: 'user', parts: [...fileParts, { text: outlinePrompt }] }],
        preferHighReasoning: true,
        timeoutMs: 75_000,
        abortSignal,
        config: {
          maxOutputTokens: 12288,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              sections: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    pageOrLocationHint: { type: Type.STRING },
                    concepts: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                  },
                  required: ['title', 'concepts'],
                },
              },
            },
            required: ['sections'],
          },
        },
      });

      const outlineParsed = parseJSON(outlineRes.text || '{}');
      if (outlineParsed && Array.isArray(outlineParsed.sections)) {
        plannedSections = outlineParsed.sections;
      }
    } catch (outlineErr) {
      console.warn('[Flashcards Stage 1 Warning] Outline extraction failed, using fallback single full-doc pass:', outlineErr);
    }

    const batches = groupSectionsIntoBatches(plannedSections, depth);

    // Fallback if document was tiny or outline returned empty
    if (batches.length === 0) {
      if (cleanExistingFronts.length > 0) {
        // Might mean everything is already covered, still do 1 targeted gap check pass
        batches.push({
          title: language === 'it' ? 'Approfondimento dettagli mancanti' : 'Remaining uncovered details',
          concepts: [
            language === 'it'
              ? 'Ogni concetto, formula, eccezione, esempio o definizione non ancora coperta dalle carte esistenti'
              : 'Every concept, formula, exception, example, or definition not yet covered by existing cards',
          ],
        });
      } else {
        batches.push({
          title: topicOrNotes?.trim() || (language === 'it' ? 'Intero documento' : 'Full document'),
          concepts: [
            language === 'it'
              ? 'Copertura completa ed esaustiva di tutte le definizioni, teoremi, formule, meccanismi, classificazioni ed eccezioni del materiale'
              : 'Complete exhaustive coverage of every definition, theorem, formula, mechanism, classification, and exception in the material',
          ],
        });
      }
    }

    const totalConcepts = batches.reduce((acc, b) => acc + b.concepts.length, 0);
    onProgress?.({
      phase: 'mapped',
      completedBatches: 0,
      totalBatches: batches.length,
      totalConcepts,
      sections: batches.map((b) => b.title),
      cardsCount: 0,
    });

    // STAGE 2: Focused per-section generation with controlled concurrency (= 2)
    // Keeping [...fileParts] first leverages Gemini 4 Hydrogen implicit context caching!
    const batchResults: FlashcardItem[][] = new Array(batches.length).fill(null).map(() => []);
    let completedBatches = 0;
    let failedBatches = 0;
    let runningCardTotal = 0;
    let nextBatchIndex = 0;

    const runWorker = async () => {
      while (true) {
        if (isAborted?.()) break;
        const idx = nextBatchIndex++;
        if (idx >= batches.length) break;

        const batch = batches[idx];
        const checklist = batch.concepts.map((c, cIdx) => `${cIdx + 1}. ${c}`).join('\n');
        const locationNote = batch.pageOrLocationHint ? ` (${batch.pageOrLocationHint})` : '';

        const sectionPrompt = `You are a world-class university tutor generating EXHAUSTIVE active-recall flashcards for ONE SPECIFIC SECTION of the attached study material.
Language: ${lang}.
${topicFocus}${clozeDirective}
TARGET SECTION (${idx + 1} of ${batches.length}): "${batch.title}"${locationNote}

MANDATORY CONCEPT CHECKLIST FOR THIS SECTION (${batch.concepts.length} items):
${checklist}
${existingBlock}
STRICT EXHAUSTIVENESS & QUALITY RULES:
1. 100% CHECKLIST COVERAGE (ZERO OMISSIONS):
   - You MUST generate AT LEAST ONE dedicated flashcard for EVERY SINGLE numbered item in the checklist above.
   - If a checklist item contains multiple facets (e.g., a theorem's statement + its hypotheses + its proof/consequence, OR a formula + meaning of variables + applicability conditions, OR a multi-category taxonomy/comparison), split it into MULTIPLE separate atomic flashcards so nothing is crammed or lost.
   - If while reading this section of the attached material you notice ANY additional definition, formula, edge case, constant, table value, exception, or exam-worthy detail not listed above, generate cards for those too!
   - DO NOT summarize, abbreviate, or stop early at 10–15 cards. Produce as many cards as truly needed for complete mastery of this section.
2. ONE ATOMIC CONCEPT PER CARD:
   - Never merge 3–4 unrelated definitions into a single wall-of-text flashcard.
   - Every "front" must be a sharp, unambiguous, self-contained question (include the topic/theorem/model name so it makes complete sense when shuffled in spaced repetition).
3. CLEAR, RIGOROUS "back":
   - Accurate, complete explanation grounded in the provided material.
   - Use LaTeX ($...$ or $$...$$) for mathematical/scientific formulas and concise bullet points or bold keywords when helpful.
4. STAY SCOPED TO THIS SECTION:
   - Focus strictly on "${batch.title}" so you do not duplicate sections handled by other batches.`;

        try {
          const response = await generateContentWithBackoff({
            contents: [{ role: 'user', parts: [...fileParts, { text: sectionPrompt }] }],
            preferHighReasoning: true,
            timeoutMs: 110_000,
            abortSignal,
            config: {
              maxOutputTokens: 65536,
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    front: { type: Type.STRING },
                    back: { type: Type.STRING },
                  },
                  required: ['front', 'back'],
                },
              },
            },
          });

          const parsedCards = parseFlashcardArray(response.text || '[]');
          batchResults[idx] = parsedCards;
          runningCardTotal += parsedCards.length;
        } catch (batchErr) {
          failedBatches++;
          console.error(`[Flashcards Stage 2 Error] Batch ${idx + 1}/${batches.length} ("${batch.title}") failed:`, batchErr);
          // If only 1 batch total, propagate the error to the user; otherwise continue collecting remaining sections
          if (batches.length === 1) {
            throw batchErr;
          }
        } finally {
          completedBatches++;
          onProgress?.({
            phase: 'generating',
            completedBatches,
            totalBatches: batches.length,
            totalConcepts,
            currentSection: batch.title,
            cardsCount: runningCardTotal,
          });
        }
      }
    };

    const concurrency = Math.min(2, batches.length);
    await Promise.all(Array.from({ length: concurrency }, () => runWorker()));

    const allInOrder = batchResults.flat();
    const dedupedCards = deduplicateFlashcards(allInOrder, cleanExistingFronts);

    return {
      cards: dedupedCards,
      meta: {
        sectionsCount: batches.length,
        conceptsCount: totalConcepts,
        depth,
        failedBatches,
      },
    };
  }

  // 2a. Flashcards generation (JSON endpoint - backward compatible)
  app.post('/api/gemini/flashcards', async (req: Request, res: Response) => {
    try {
      const {
        files = [],
        fileUris = [],
        language = 'en',
        topicOrNotes = '',
        coverageDepth,
        cardStyle,
        existingFronts = [],
      } = req.body || {};

      const hasInput =
        (Array.isArray(files) && files.length > 0) ||
        (Array.isArray(fileUris) && fileUris.length > 0) ||
        (typeof topicOrNotes === 'string' && topicOrNotes.trim().length > 0);
      if (!hasInput) {
        return res.status(400).json({ error: 'Provide at least one document or topic/notes.' });
      }

      const { cards } = await withHeavyAISlot(() =>
        runFlashcardsPipeline({
          files,
          fileUris,
          language,
          topicOrNotes,
          coverageDepth,
          cardStyle,
          existingFronts,
        })
      );

      res.json(cards);
    } catch (err: any) {
      const mapped = mapApiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 2b. Flashcards generation with live SSE progress (prevents proxy timeouts & cancels on disconnect)
  app.post('/api/gemini/flashcards/stream', async (req: Request, res: Response) => {
    const {
      files = [],
      fileUris = [],
      language = 'en',
      topicOrNotes = '',
      coverageDepth,
      cardStyle,
      existingFronts = [],
    } = req.body || {};

    const hasInput =
      (Array.isArray(files) && files.length > 0) ||
      (Array.isArray(fileUris) && fileUris.length > 0) ||
      (typeof topicOrNotes === 'string' && topicOrNotes.trim().length > 0);
    if (!hasInput) {
      return res.status(400).json({ error: 'Provide at least one document or topic/notes.' });
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let clientClosed = false;
    const abortController = new AbortController();
    // IMPORTANT: On POST requests with a body, Node emits req 'close' as soon as express.json()
    // finishes reading the request stream — NOT when the client disconnects! Always check res 'close'
    // before res.writableEnded to detect a genuine client disconnect.
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
        abortController.abort();
      }
    });

    const keepalive = setInterval(() => {
      if (clientClosed || res.writableEnded) return;
      try {
        res.write(': keepalive\n\n');
      } catch {
        clientClosed = true;
        abortController.abort();
      }
    }, 15000);

    try {
      const { cards, meta } = await withHeavyAISlot(() =>
        runFlashcardsPipeline({
          files,
          fileUris,
          language,
          topicOrNotes,
          coverageDepth,
          cardStyle,
          existingFronts,
          isAborted: () => clientClosed || abortController.signal.aborted,
          abortSignal: abortController.signal,
          onProgress: (progress) => {
            if (clientClosed || res.writableEnded) return;
            try {
              res.write(`data: ${JSON.stringify({ type: 'progress', ...progress })}\n\n`);
            } catch {
              clientClosed = true;
              abortController.abort();
            }
          },
        })
      );

      if (!clientClosed && !res.writableEnded) {
        res.write(`data: ${JSON.stringify({ type: 'done', cards, meta })}\n\n`);
        res.end();
      }
    } catch (err: any) {
      if (!clientClosed && !res.writableEnded) {
        const mapped = mapApiError(err);
        res.write(`data: ${JSON.stringify({ type: 'error', error: mapped.message })}\n\n`);
        res.end();
      }
    } finally {
      clearInterval(keepalive);
      if (!res.writableEnded) {
        try { res.end(); } catch {}
      }
    }
  });

  // 3. Simulated Exam Quiz generation (Standard Coverage OR Similar/Clone Exam with Brand-New Exercises + Weak-Spot Flywheel)
  app.post('/api/gemini/quiz', async (req: Request, res: Response) => {
    try {
      const {
        files = [],
        fileUris = [],
        language = 'en',
        topicOrNotes = '',
        weakTopics = [],
        examMode = 'standard', // 'standard' | 'clone_exam'
        difficulty = 'same', // 'easier' | 'same' | 'harder'
      } = req.body || {};
      const hasInput =
        (Array.isArray(files) && files.length > 0) ||
        (Array.isArray(fileUris) && fileUris.length > 0) ||
        (typeof topicOrNotes === 'string' && topicOrNotes.trim().length > 0);
      if (!hasInput) {
        return res.status(400).json({ error: 'Provide study material or a topic to generate a quiz.' });
      }
      const lang = language === 'it' ? 'ITALIANO' : 'ENGLISH';
      const topicFocus = topicOrNotes?.trim()
        ? `\n--- SPECIFIC TOPIC / EXTRA INSTRUCTIONS PROVIDED BY STUDENT ---\n${topicOrNotes.trim()}\n`
        : '';
      const weakFocus =
        Array.isArray(weakTopics) && weakTopics.length > 0
          ? `\n--- STUDENT'S PREVIOUS WEAK SPOTS (ENSURE DEDICATED TARGETED QUESTIONS ON THESE) ---\n${weakTopics
              .slice(0, 15)
              .map((w: any, i: number) => `${i + 1}. ${w}`)
              .join('\n')}\n`
          : '';

      const difficultyDirective: Record<string, string> = {
        easier: 'Slightly gentler than the reference (~15% easier): keep the exact same format and topics, but make edge cases slightly cleaner and add brief helpful constraints.',
        same: 'EXACTLY the same academic rigor, depth, subtlety, and difficulty level as the uploaded reference exam(s)/exercises.',
        harder: 'Challenging "Appello Tosto" (~15-20% harder than the reference): same format and syllabus, with trickier edge cases, tighter constraints, or deeper multi-step reasoning.',
      };

      const basePrompt =
        examMode === 'clone_exam'
          ? `You are a senior university professor writing a BRAND-NEW OFFICIAL EXAM SESSION ("Nuovo Appello d'Esame Inedito") modeled on the attached reference past exam(s), exercise sheets, and/or source code files.
Language: ${lang}.
${topicFocus}${weakFocus}

MISSION — CREATE AN ORIGINAL, PARALLEL EXAM (SAME FORMAT & DIFFICULTY, COMPLETELY NEW EXERCISES):
1. ANALYZE THE REFERENCE BLUEPRINT FIRST:
   - Inspect ALL uploaded past exams, exercise sheets, and/or source code files (e.g., C/POSIX/Operating Systems monitors & semaphores, Bash scripts, Python/Java/C++ algorithms, SQL, Math proofs, Physics problems, Theory questions).
   - Mirror the professor's EXACT exam layout: similar number of exercises/sections, same mix of question types (if the reference exam is mostly/all open-ended coding or analytical problems with NO multiple-choice, DO NOT invent trivial multiple-choice questions — mirror the real exam format! If the reference mixes MCQs + open problems, mirror that mix!), same notation, same programming language/API conventions, and same point distribution summing cleanly to ~30 points (e.g., 12 + 10 + 8 = 30, or matching the uploaded exam's point rubric).
2. STRICT ANTI-COPY / 100% ORIGINALITY RULE (CRITICAL!):
   - NEVER copy, paraphrase, or ask reading-comprehension questions ABOUT the specific exercise/code in the uploaded file! (For example, NEVER ask "In the uploaded file's threshlock function, what happens when...").
   - Instead, INVENT 100% BRAND-NEW, NEVER-SEEN-BEFORE exercises, problem scenarios, synchronization mechanisms, function/API names, code snippets, datasets, formulas, or proofs that test the EXACT SAME core syllabus skills and concepts!
   - If multiple past exams/files are uploaded, synthesize a cohesive new exam that blends their common patterns and topic coverage naturally.
3. DIFFICULTY CALIBRATION:
   - ${difficultyDirective[difficulty] || difficultyDirective.same}
4. COMPUTER SCIENCE, OPERATING SYSTEMS & CODING EXERCISES (WHEN APPLICABLE):
   - Write complete, self-contained, unambiguous specifications (clearly stating data types, function signatures, synchronization/concurrency constraints, deadlock/starvation requirements, complexity bounds, or expected I/O behavior) using proper Markdown fenced code blocks (\`\`\`c, \`\`\`python, \`\`\`bash, \`\`\`sql, etc.) and LaTeX math where needed.
   - Set "isCoding": true on every coding / implementation / debugging / code-tracing exercise.
   - Whenever an exercise asks the student to implement, complete, or fix code, populate "starterCode" with a clean, helpful code skeleton (signatures, structs, brief TODO comments — NEVER the solution!).
5. STRUCTURED OUTPUT FIELDS:
   - "id": sequential integer starting at 1.
   - "section": crisp exercise header (e.g., "Esercizio 1 — Monitor / Sincronizzazione", "Esercizio 2 — Syscall POSIX & Pipe", "Domanda 3 — Scheduling CPU").
   - "points": integer point value for this question/exercise (all points should sum coherently to 30 or 31).
   - "type": "open_ended" (for coding, proofs, derivations, analytical problems) or "multiple_choice" (ONLY when the reference exam actually uses MCQs or for short conceptual warm-ups if appropriate; must have 4 distinct options).
   - "question": full rich Markdown prompt (complete problem statement, formulas in LaTeX, any given code snippets in fenced blocks).
   - "isCoding": boolean (true if the student should write/analyze code).
   - "starterCode": optional string with clean starter skeleton for coding answers (omit for pure theory/MCQ).`
          : `You are a university professor designing an authoritative, rigorous academic exam.
Exhaustively analyze all the provided study material, notes, and topics.
Language: ${lang}.
${topicFocus}${weakFocus}
CRITICAL RULES ON QUESTION COUNT & FULL CONCEPTUAL COVERAGE:
1. STRICTLY NO FIXED QUESTION COUNT (NEVER FORCE 20 OR ANY FIXED ARBITRARY NUMBER):
   - Do NOT constrain the exam to an arbitrary number like 10, 15, or 20 questions.
   - Generate ALL the questions strictly necessary to test the student across EVERY primary concept, principle, formula, theorem, practical application, nuance, and edge case of this topic.
   - Scale the number of questions dynamically to match the breadth and complexity of the topic.
2. QUESTION MIX & ACADEMIC RIGOR:
   - Include a balanced mix of "multiple_choice" (4 distinct options: A, B, C, D with one unambiguously correct answer) and "open_ended" questions (testing analytical explanation, proofs, coding, or problem solving).
   - Assign sequential integer "id" values starting at 1.
   - Set "isCoding": true (and optionally "starterCode") if an open-ended question requires writing code.`;

      const fileParts = buildMediaParts(files, fileUris, getFilePart);

      const response = await withHeavyAISlot(() =>
        generateFastContent({
          contents: [{ role: 'user', parts: [...fileParts, { text: basePrompt }] }],
          preferHighReasoning: true,
          config: {
            maxOutputTokens: 32768,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.INTEGER },
                  type: { type: Type.STRING },
                  section: { type: Type.STRING },
                  points: { type: Type.NUMBER },
                  question: { type: Type.STRING },
                  options: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  isCoding: { type: Type.BOOLEAN },
                  starterCode: { type: Type.STRING },
                },
                required: ['id', 'type', 'question'],
              },
            },
          },
        })
      );

      const result = parseJSON(response.text || '[]');
      res.json(Array.isArray(result) ? result : []);
    } catch (err: any) {
      const mapped = mapApiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 4. Quiz Evaluation (upgraded to Gemini 4 Hydrogen + code/exercise partial-credit grading + Weak-Spot Flywheel)
  app.post('/api/gemini/evaluate-quiz', async (req: Request, res: Response) => {
    try {
      const {
        files = [],
        fileUris = [],
        questions = [],
        answers = {},
        language = 'en',
        examMode = 'standard',
      } = req.body || {};
      if (!Array.isArray(questions) || questions.length === 0) {
        return res.status(400).json({ error: 'Questions array is required for quiz evaluation.' });
      }
      const lang = language === 'it' ? 'ITALIANO' : 'ENGLISH';

      const cloneGradingNote =
        examMode === 'clone_exam'
          ? `\nIMPORTANT — CLONE / SIMILAR EXAM GRADING:
- The student was given BRAND-NEW original exercises in "Questions" below (the attached files are only reference past exams/course style). Grade strictly against the requirements of each generated question in "Questions"!
- For coding, Systems / Operating Systems, algorithms, or math/proof exercises: rigorously verify logic, concurrency safety (race conditions, deadlocks, starvation, lost wakeups, mutex/semaphore/monitor invariants), edge cases, syntax/API correctness, and complexity.
- Award fair partial credit proportional to each question's "points" field (return "pointsEarned" and "maxPoints" for every question, and compute the total "score" out of 30 — or 31 for exceptional 30 e Lode).
- In "correctAnswer", provide a COMPLETE, clean, working reference solution (with properly fenced Markdown code blocks like \`\`\`c ... \`\`\` for code exercises, or step-by-step derivation for math/theory)!`
          : `\n- If questions specify "points", also report "pointsEarned" and "maxPoints" accurately.
- For coding or analytical questions, verify correctness thoroughly and include a clean reference solution in "correctAnswer".`;

      const prompt = `Grade this university exam objectively on a scale of 0 to 30 (use 31 only for truly exceptional 30 e Lode mastery).
Feedback Language: ${lang}.
Provide constructive, encouraging, yet rigorous academic feedback for EVERY question ID in the list, including a short "topic" label (2-5 words) naming the concept tested.${cloneGradingNote}

Questions: ${JSON.stringify(questions)}
Student Answers: ${JSON.stringify(answers)}`;

      const fileParts = buildMediaParts(files, fileUris, getFilePart);

      const response = await generateFastContent({
        contents: [{ role: 'user', parts: [...fileParts, { text: prompt }] }],
        preferHighReasoning: true,
        config: {
          maxOutputTokens: 24576,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              score: { type: Type.NUMBER },
              overallFeedback: { type: Type.STRING },
              corrections: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    questionId: { type: Type.INTEGER },
                    isCorrect: { type: Type.BOOLEAN },
                    pointsEarned: { type: Type.NUMBER },
                    maxPoints: { type: Type.NUMBER },
                    feedback: { type: Type.STRING },
                    correctAnswer: { type: Type.STRING },
                    topic: { type: Type.STRING },
                  },
                  required: ['questionId', 'isCorrect', 'feedback'],
                },
              },
            },
            required: ['score', 'overallFeedback', 'corrections'],
          },
        },
      });

      const result = parseJSON(response.text || '{}') || {};
      res.json({
        score: typeof result.score === 'number' ? result.score : 0,
        overallFeedback: result.overallFeedback || 'Evaluation could not be fully generated.',
        corrections: Array.isArray(result.corrections) ? result.corrections : [],
      });
    } catch (err: any) {
      const mapped = mapApiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // Helper to build Chat payload (preserves Turn 2+ PDFs, Vault fileUris, Study DNA & Flashcards summary!)
  function buildChatRequest(body: any) {
    const {
      history = [],
      message = '',
      contextData,
      currentAttachments = [],
      vaultFiles = [], // [{ uri, mimeType, fileName }] or [{ base64, mimeType, fileName }]
      previousInteractionId,
      language = 'en',
      localDate,
    } = body || {};

    const today = typeof localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(localDate)
      ? localDate
      : formatLocalDate(new Date());

    const openTasksRaw = Array.isArray(contextData?.tasks)
      ? contextData.tasks
          .filter((t: any) => t && !t.completed)
          .sort((a: any, b: any) => String(a.date || '9999-99-99').localeCompare(String(b.date || '9999-99-99')))
      : [];

    const realTestsRaw = Array.isArray(contextData?.tests)
      ? contextData.tests
          .filter((t: any) => t && t.type !== 'simulation')
          .sort((a: any, b: any) => String(a.date || '9999-99-99').localeCompare(String(b.date || '9999-99-99')))
      : [];

    const plannedSessionsRaw = Array.isArray(contextData?.sessions)
      ? contextData.sessions
          .filter((s: any) => s && !s.completed && s.date)
          .sort((a: any, b: any) => String(a.date || '9999-99-99').localeCompare(String(b.date || '9999-99-99')))
      : [];

    const recentMissedTopics = Array.isArray(contextData?.quizAttempts)
      ? Array.from(
          new Set(
            contextData.quizAttempts
              .slice(0, 8)
              .flatMap((a: any) => (Array.isArray(a?.missedTopics) ? a.missedTopics : []))
              .map((m: any) => String(m || '').trim())
              .filter(Boolean)
          )
        ).slice(0, 14)
      : [];

    // Compute per-day load summary so the AI sees busy vs free days at a glance
    const dailyLoadMap: Record<string, { tasks: number; exams: number; plannedMinutes: number }> = {};
    const touchDay = (dateStr?: string) => {
      if (!dateStr || typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
      if (!dailyLoadMap[dateStr]) dailyLoadMap[dateStr] = { tasks: 0, exams: 0, plannedMinutes: 0 };
      return dailyLoadMap[dateStr];
    };
    openTasksRaw.forEach((t: any) => {
      const slot = touchDay(t.date);
      if (slot) slot.tasks += 1;
    });
    realTestsRaw.forEach((t: any) => {
      const slot = touchDay(t.date);
      if (slot) slot.exams += 1;
    });
    plannedSessionsRaw.forEach((s: any) => {
      const slot = touchDay(s.date);
      if (slot) slot.plannedMinutes += Number(s.durationMinutes) || 25;
    });
    const dailyLoad = Object.entries(dailyLoadMap)
      .filter(([d]) => d >= today)
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(0, 35)
      .reduce<Record<string, { tasks: number; exams: number; plannedMinutes: number }>>((acc, [k, v]) => {
        acc[k] = v;
        return acc;
      }, {});

    const compactContext = contextData
      ? {
          currentDate: today,
          studyDNA: contextData.dna
            ? {
                chronotype: contextData.dna.chronotype,
                learningStyle: contextData.dna.learningStyle,
                burnoutRisk: contextData.dna.burnoutRisk,
                burnoutScore: contextData.dna.burnoutScore,
                energy: contextData.dna.metrics?.energy,
                memoryHealth: contextData.dna.memoryHealth,
              }
            : undefined,
          flashcards: contextData.decksSummary || undefined,
          recentMissedTopics: recentMissedTopics.length > 0 ? recentMissedTopics : undefined,
          dailyLoad: Object.keys(dailyLoad).length > 0 ? dailyLoad : undefined,
          tasks: openTasksRaw.slice(0, 45).map((t: any) => ({
            id: t.id,
            title: t.title,
            date: t.date,
            overdue: Boolean(t.date && t.date < today),
            priority: t.priority || 'medium',
            ...(t.testId ? { testId: t.testId } : {}),
          })),
          plannedSessions: plannedSessionsRaw.slice(0, 25).map((s: any) => ({
            id: s.id,
            title: s.title,
            date: s.date,
            durationMinutes: s.durationMinutes,
            ...(s.testId ? { testId: s.testId } : {}),
          })),
          tests: realTestsRaw.slice(0, 15).map((t: any) => {
            const syllabus = Array.isArray(t.syllabus) ? t.syllabus : [];
            const syllabusRed = syllabus.filter((tp: any) => tp.confidence === 'red').map((tp: any) => tp.title).slice(0, 12);
            const syllabusAmber = syllabus.filter((tp: any) => tp.confidence === 'amber').map((tp: any) => tp.title).slice(0, 12);
            return {
              id: t.id,
              title: t.title,
              date: t.date,
              subject: t.subject,
              cfu: t.cfu,
              readiness: t.readiness,
              grade: t.grade,
              ...(syllabusRed.length > 0 ? { syllabusRed } : {}),
              ...(syllabusAmber.length > 0 ? { syllabusAmber } : {}),
            };
          }),
          projects: Array.isArray(contextData.projects)
            ? contextData.projects.filter((p: any) => !p.completed).slice(0, 10).map((p: any) => ({
                id: p.id,
                title: p.title,
                deadline: p.deadline,
              }))
            : [],
        }
      : { currentDate: today };

    const constructParts = (text?: string, attachments?: any[]) => {
      const parts: any[] = [];
      if (text) parts.push({ text });
      if (Array.isArray(attachments)) {
        attachments.forEach((att: any) => {
          if (!att) return;
          if (att.geminiFileUri || att.uri) {
            parts.push({ fileData: { fileUri: att.geminiFileUri || att.uri, mimeType: att.mimeType || 'application/pdf' } });
            return;
          }
          if (!att.data && !att.base64) return;
          const b64 = att.data || att.base64;
          if (isTextBasedFile(att.mimeType || 'text/plain')) {
            parts.push({ text: `[FILE ${att.fileName || ''}]:\n${base64ToString(b64).substring(0, 30000)}` });
          } else {
            parts.push({ inlineData: { mimeType: att.mimeType, data: b64 } });
          }
        });
      }
      return parts;
    };

    // Preserve active documents from earlier turns so Turn 2+ Chat with PDF NEVER forgets the PDF!
    const historyArr = Array.isArray(history) ? history : [];
    const recentHistory = historyArr.slice(-8);
    const optimizedHistory = recentHistory
      .map((h: any) => {
        // Keep fileUri or inline data for the most recent 2 attachment-bearing turns
        const usableAtts = Array.isArray(h.attachments)
          ? h.attachments.filter((a: any) => a && (a.geminiFileUri || a.uri || (a.data && a.data.length > 0)))
          : [];
        return { role: h.role, parts: constructParts(h.text, usableAtts.length > 0 ? usableAtts : undefined) };
      })
      .filter((h: any) => h.parts.length > 0);

    const vaultParts = constructParts(undefined, Array.isArray(vaultFiles) ? vaultFiles : []);
    const userParts = [...vaultParts, ...constructParts(message, currentAttachments)];
    const contents = [...optimizedHistory, { role: 'user', parts: userParts.length > 0 ? userParts : [{ text: '...' }] }];
    const responseLang = language === 'it' ? 'Italian' : 'English';

    const hasAttachments =
      vaultParts.length > 0 ||
      (Array.isArray(currentAttachments) && currentAttachments.length > 0) ||
      optimizedHistory.some((h: any) => h.parts.some((p: any) => p.inlineData || p.fileData || (p.text && p.text.startsWith('[FILE'))));

    const calendarRef = buildUpcomingCalendarReference(today, 60);

    let systemInstruction = `Role: Senior Academic Tutor & Operational Study Planner for MindFlow. Language: ${responseLang}. Be clear, direct, structured, and fast to read. Use Markdown & Mermaid for diagrams.
Context: ${JSON.stringify(compactContext)}

ADAPTIVE COACHING & CALENDAR INTELLIGENCE RULES:
- Use the student's Study DNA (chronotype, burnoutRisk, energy, memoryHealth), flashcards summary, exam Syllabus weak topics (\`syllabusRed\` = urgent weak spots, \`syllabusAmber\` = partial mastery), and \`recentMissedTopics\` from past exam simulations when advising or building study schedules!
- Inspect \`dailyLoad\` before scheduling: avoid overloading days that already have many tasks, exams, or heavy planned minutes; distribute study evenly across lighter/free days!
- If burnoutRisk is High/Critical, recommend shorter active-recall blocks and recovery breaks instead of cramming.
- When answering from attached PDFs/documents, cite exact sections or page numbers like [p. 14] whenever possible.

REFERENCE CALENDAR (Use these EXACT YYYY-MM-DD dates when scheduling — 60-day horizon):
${calendarRef}

CRITICAL MERMAID RULES:
1. ALWAYS use valid Mermaid 10.9 syntax.
2. For subgraphs, use ONLY: \`subgraph ID ["Label"]\` (e.g., \`subgraph LAN_Segment ["Rete Locale Ethernet"]\`). NEVER use spaces in IDs or parentheses for subgraph labels.
3. ALWAYS wrap node labels AND edge labels in double quotes (e.g., \`A["Host A (192.168.1.10)<br/>MAC: AA:AA"] -->|"1. ARP Request (Broadcast)"| B["Host B"]\`).
4. NEVER put raw double quotes inside a quoted label (use single quotes \`'\` inside \`"..."\`).
5. Avoid spaces in node IDs and NEVER name a node \`end\` (use \`EndNode\` instead).

CRITICAL TOPIC TESTING & QUIZ RULE:
When asked to test, quiz, or examine the user on a topic or subject:
- DO NOT constrain the test to an arbitrary fixed number (like 20 questions).
- Dynamically formulate all the questions necessary to evaluate every single core concept, definition, theorem, mechanism, and edge case of that topic.

OPERATIONAL QUICK ACTIONS (mindflow-actions):
Whenever the user asks you to add tasks, schedule activities, create a study/revision calendar, reschedule/move/rebalance existing tasks or sessions, recover overdue tasks, add an exam/test, create a project, or schedule focus sessions:
1. First write a clear, helpful response explaining your suggested day-by-day plan or rescheduling rationale.
2. At the very end of your response, include ONE fenced JSON block tagged \`mindflow-actions\` so the user can review, edit, and approve everything in MindFlow with one click:
\`\`\`mindflow-actions
{
  "summary": "Short title of the action plan",
  "tasks": [
    { "title": "Actionable task", "date": "YYYY-MM-DD", "priority": "high", "testId": "optional exact exam id from context.tests" }
  ],
  "sessions": [
    { "title": "Focused revision block", "date": "YYYY-MM-DD", "durationMinutes": 45, "method": "Active Recall", "testId": "optional exact exam id from context.tests" }
  ],
  "rescheduleTasks": [
    { "taskId": "exact id from context.tasks", "newDate": "YYYY-MM-DD", "newTitle": "optional", "newPriority": "optional low|medium|high", "reason": "short reason" }
  ],
  "rescheduleSessions": [
    { "sessionId": "exact id from context.plannedSessions", "newDate": "YYYY-MM-DD", "newDurationMinutes": 45, "reason": "short reason" }
  ],
  "deleteTasks": [
    { "taskId": "exact id from context.tasks", "reason": "short reason" }
  ],
  "tests": [
    { "title": "Exam title", "subject": "Subject", "date": "YYYY-MM-DD", "cfu": 6 }
  ],
  "projects": [
    { "title": "Project title", "deadline": "YYYY-MM-DD", "subtasks": ["Step 1", "Step 2"] }
  ]
}
\`\`\`
Rules for \`mindflow-actions\`:
- ONLY include this block when the user explicitly asks to create, schedule, plan, reschedule, move, rebalance, recover, or delete tasks/exams/projects/sessions.
- When scheduling tasks or focus sessions for an existing exam in \`context.tests\`, ALWAYS include that exam's exact \`id\` in \`testId\` so MindFlow links them automatically.
- For \`rescheduleTasks\`, \`rescheduleSessions\`, and \`deleteTasks\`, ALWAYS copy the EXACT \`id\` from \`context.tasks\` or \`context.plannedSessions\`. NEVER invent fake IDs. Only include \`deleteTasks\` if the user explicitly asks to remove/cancel existing tasks.
- When building a multi-day study calendar, prefer creating concrete \`tasks\` (and optional \`sessions\` for timed deep-focus blocks) spread cleanly across exact \`YYYY-MM-DD\` dates from the Reference Calendar above, respecting \`dailyLoad\`.
- Omit empty arrays or leave them as []. Priority must be "low", "medium", or "high". Output strictly valid JSON inside the block.`;

    if (hasAttachments) {
      systemInstruction += `\n\nTASK: The user has provided document(s). Answer their questions based PRIMARILY on these documents. Cite sections/page numbers if applicable. If the answer is not in the documents, state that clearly.`;
    }

    // Build Interactions API input array for stateful turns
    const interactionInput: any[] = [];
    if (message) interactionInput.push({ type: 'text', text: message });
    const allNewAtts = [...(Array.isArray(vaultFiles) ? vaultFiles : []), ...(Array.isArray(currentAttachments) ? currentAttachments : [])];
    for (const att of allNewAtts) {
      if (!att) continue;
      const uri = att.geminiFileUri || att.uri;
      const mime = att.mimeType || 'application/pdf';
      const resolveMediaType = (m: string) =>
        m.startsWith('image/') ? 'image' : m.startsWith('audio/') ? 'audio' : m.startsWith('video/') ? 'video' : 'document';
      if (uri) {
        interactionInput.push({ type: resolveMediaType(mime), uri, mime_type: mime });
      } else if (att.data || att.base64) {
        const b64 = att.data || att.base64;
        if (isTextBasedFile(mime)) {
          interactionInput.push({ type: 'text', text: `[FILE ${att.fileName || ''}]:\n${base64ToString(b64).substring(0, 30000)}` });
        } else {
          interactionInput.push({ type: resolveMediaType(mime), data: b64, mime_type: mime });
        }
      }
    }

    const validPrevId =
      typeof previousInteractionId === 'string' && previousInteractionId.trim()
        ? previousInteractionId.trim()
        : undefined;

    return {
      contents,
      systemInstruction,
      hasAttachments,
      hasPriorHistory: optimizedHistory.length > 0,
      previousInteractionId: validPrevId,
      interactionInput,
    };
  }

  // 5. Streaming Chat endpoint (Stateful Interactions API with graceful generateContentStream fallback)
  app.post('/api/gemini/chat/stream', async (req: Request, res: Response) => {
    const reqBody = req.body || {};
    const hasPromptOrFiles =
      (typeof reqBody.message === 'string' && reqBody.message.trim().length > 0) ||
      (Array.isArray(reqBody.currentAttachments) && reqBody.currentAttachments.length > 0) ||
      (Array.isArray(reqBody.vaultFiles) && reqBody.vaultFiles.length > 0);
    if (!hasPromptOrFiles) {
      return res.status(400).json({ error: 'Message or attachment is required.' });
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let streamedAny = false;
    let clientClosed = false;
    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
        abortController.abort();
      }
    });

    const keepalive = setInterval(() => {
      if (clientClosed || res.writableEnded) return;
      try {
        res.write(': keepalive\n\n');
      } catch {
        clientClosed = true;
        abortController.abort();
      }
    }, 15000);

    try {
      const { contents, systemInstruction, hasAttachments, hasPriorHistory, previousInteractionId, interactionInput } =
        buildChatRequest(reqBody);
      const ai = getClient();
      const preferredModel = hasAttachments ? PRIMARY_MODEL : LITE_MODEL;

      // Tier 1: Modern Stateful Gemini Interactions API.
      // CRITICAL: Only use Tier 1 when starting a fresh chat (no prior history) OR continuing an active `previousInteractionId`!
      // If a reloaded chat has `history` without a `previousInteractionId`, fall directly to Tier 2 so conversation context is NEVER dropped.
      const canUseInteractions =
        interactionInput.length > 0 &&
        typeof (ai as any).interactions?.create === 'function' &&
        (Boolean(previousInteractionId) || !hasPriorHistory);

      if (canUseInteractions) {
        const { signal: interSignal, cleanup: cleanupInter } = combineAbortSignals(95_000, abortController.signal);
        try {
          const interactionStream: any = await (ai as any).interactions.create(
            {
              model: preferredModel,
              input: interactionInput,
              system_instruction: systemInstruction,
              ...(previousInteractionId ? { previous_interaction_id: previousInteractionId } : {}),
              stream: true,
            },
            { signal: interSignal }
          );

          let newInteractionId: string | undefined;
          for await (const event of interactionStream) {
            if (clientClosed || interSignal.aborted) break;
            if (event?.event_type === 'interaction.created' && event?.interaction?.id) {
              newInteractionId = event.interaction.id;
            } else if (event?.event_type === 'interaction.completed' && event?.interaction?.id) {
              newInteractionId = event.interaction.id;
            } else if (event?.event_type === 'step.delta' && event?.delta?.type === 'text' && event?.delta?.text) {
              streamedAny = true;
              res.write(`data: ${JSON.stringify({ text: event.delta.text })}\n\n`);
            }
          }

          if (streamedAny && !clientClosed && !res.writableEnded) {
            res.write(`data: ${JSON.stringify({ done: true, interactionId: newInteractionId })}\n\n`);
            res.end();
            return;
          }
        } catch (interErr: any) {
          if (streamedAny || clientClosed) throw interErr;
          console.warn('[Chat Stream] Interactions API fallback to generateContentStream:', interErr?.message || interErr);
        } finally {
          cleanupInter();
        }
      }

      // Tier 2: generateContentStream fallback (with preserved PDF attachments across turns!)
      const models = hasAttachments ? [PRIMARY_MODEL, LITE_MODEL] : [LITE_MODEL, PRIMARY_MODEL];
      for (let i = 0; i < models.length; i++) {
        if (clientClosed) return;
        const model = models[i];
        const config: Record<string, any> = {
          systemInstruction,
          abortSignal: abortController.signal,
        };
        if (model === PRIMARY_MODEL) {
          config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
        }

        try {
          const stream = await ai.models.generateContentStream({
            model,
            contents,
            config,
          });

          for await (const chunk of stream) {
            if (clientClosed) break;
            const textChunk = chunk.text || '';
            if (textChunk) {
              streamedAny = true;
              res.write(`data: ${JSON.stringify({ text: textChunk })}\n\n`);
            }
          }

          if (!clientClosed && !res.writableEnded) {
            res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
            res.end();
          }
          return;
        } catch (err: any) {
          if (streamedAny || clientClosed || i === models.length - 1) {
            throw err;
          }
        }
      }
    } catch (err: any) {
      if (!clientClosed && !res.writableEnded) {
        const mapped = mapApiError(err);
        res.write(`data: ${JSON.stringify({ error: mapped.message })}\n\n`);
        res.end();
      }
    } finally {
      clearInterval(keepalive);
      if (!res.writableEnded) {
        try { res.end(); } catch {}
      }
    }
  });

  // 6. Non-streaming Chat endpoint (fallback)
  app.post('/api/gemini/chat', async (req: Request, res: Response) => {
    try {
      const { contents, systemInstruction, hasAttachments } = buildChatRequest(req.body);
      const response = await generateFastContent({
        contents,
        preferHighReasoning: hasAttachments,
        config: { systemInstruction },
      });
      res.json({ text: response.text || '' });
    } catch (err: any) {
      const mapped = mapApiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 6b. YouTube Video Analysis endpoint (Native Gemini Video URL -> fileData -> Server-side transcript fallback)
  function extractYoutubeId(rawUrl: string): string | null {
    if (!rawUrl || typeof rawUrl !== 'string') return null;
    const trimmed = rawUrl.trim();
    if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
    const patterns = [
      /(?:youtube\.com\/watch\?[^#]*v=)([a-zA-Z0-9_-]{11})/,
      /(?:youtu\.be\/)([a-zA-Z0-9_-]{11})/,
      /(?:youtube\.com\/shorts\/)([a-zA-Z0-9_-]{11})/,
      /(?:youtube\.com\/live\/)([a-zA-Z0-9_-]{11})/,
      /(?:youtube\.com\/embed\/)([a-zA-Z0-9_-]{11})/,
      /(?:youtube\.com\/v\/)([a-zA-Z0-9_-]{11})/,
    ];
    for (const p of patterns) {
      const m = trimmed.match(p);
      if (m && m[1]) return m[1];
    }
    return null;
  }

  async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function fetchYoutubeTranscriptServer(videoId: string, preferredLang = 'it'): Promise<{ title?: string; transcript: string } | null> {
    const parseCaptionTracksFromXml = async (tracks: any[], title?: string) => {
      if (!Array.isArray(tracks) || tracks.length === 0) return null;

      const pickTrack =
        tracks.find((t: any) => t.languageCode === preferredLang && t.kind !== 'asr') ||
        tracks.find((t: any) => t.languageCode === preferredLang) ||
        tracks.find((t: any) => t.languageCode === 'en' && t.kind !== 'asr') ||
        tracks.find((t: any) => t.languageCode === 'en') ||
        tracks[0];

      if (!pickTrack?.baseUrl) return null;

      // SSRF guard: strictly allow HTTPS caption URLs on youtube.com or googlevideo.com
      try {
        const capUrl = new URL(String(pickTrack.baseUrl));
        const host = capUrl.hostname.toLowerCase();
        const allowedHost =
          host === 'youtube.com' ||
          host.endsWith('.youtube.com') ||
          host === 'googlevideo.com' ||
          host.endsWith('.googlevideo.com');
        if (capUrl.protocol !== 'https:' || !allowedHost) {
          return null;
        }
      } catch {
        return null;
      }

      const subRes = await fetch(pickTrack.baseUrl, { signal: AbortSignal.timeout(6000) });
      if (!subRes.ok) return null;
      const xml = await subRes.text();

      const lines: string[] = [];
      const textTagRegex = /<text\b[^>]*start="([^"]+)"[^>]*>([\s\S]*?)<\/text>/g;
      let match: RegExpExecArray | null;
      while ((match = textTagRegex.exec(xml)) !== null) {
        const startSec = Math.floor(parseFloat(match[1]) || 0);
        const mm = String(Math.floor(startSec / 60)).padStart(2, '0');
        const ss = String(startSec % 60).padStart(2, '0');
        const decoded = match[2]
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .replace(/&#x27;/g, "'")
          .replace(/<[^>]+>/g, '')
          .replace(/\s+/g, ' ')
          .trim();
        if (decoded) {
          lines.push(`[${mm}:${ss}] ${decoded}`);
        }
      }

      if (lines.length === 0) return null;
      return { title, transcript: lines.join('\n') };
    };

    // Method A: YouTube Innertube Android player API (fast JSON, bypasses GDPR HTML wall)
    try {
      const playerRes = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'com.google.android.youtube/19.29.37 (Linux; U; Android 14) gzip',
        },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'ANDROID',
              clientVersion: '19.29.37',
              hl: preferredLang,
            },
          },
          videoId,
        }),
        signal: AbortSignal.timeout(6000),
      });
      if (playerRes.ok) {
        const data: any = await playerRes.json();
        const tracks = data?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
        const title = data?.videoDetails?.title;
        const parsed = await parseCaptionTracksFromXml(tracks, title);
        if (parsed) return parsed;
      }
    } catch {
      // fall through to HTML method
    }

    // Method B: Watch page HTML fallback
    try {
      const watchRes = await fetch(`https://www.youtube.com/watch?v=${videoId}&hl=${preferredLang}`, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': preferredLang === 'it' ? 'it-IT,it;q=0.9,en;q=0.8' : 'en-US,en;q=0.9',
          'Cookie': 'CONSENT=YES+cb.20210328-17-p0.en+FX+667',
        },
        signal: AbortSignal.timeout(6000),
      });
      if (!watchRes.ok) return null;
      const html = await watchRes.text();

      const titleMatch = html.match(/<title>(.*?)<\/title>/i);
      const rawTitle = titleMatch ? titleMatch[1].replace(/\s*-\s*YouTube\s*$/i, '').trim() : undefined;

      const tracksMatch = html.match(/"captionTracks":(\[[\s\S]*?\])/);
      if (!tracksMatch) return null;

      let tracks: any[] = [];
      try {
        tracks = JSON.parse(tracksMatch[1]);
      } catch {
        return null;
      }
      return await parseCaptionTracksFromXml(tracks, rawTitle);
    } catch {
      return null;
    }
  }

  app.post('/api/gemini/youtube', async (req: Request, res: Response) => {
    try {
      const { url, language = 'it' } = req.body || {};
      const videoId = extractYoutubeId(url);
      if (!videoId) {
        return res.status(400).json({ error: language === 'it' ? 'URL YouTube non valido.' : 'Invalid YouTube URL.' });
      }

      const cacheKey = `youtube:${language}:${videoId}`;
      const cached = getCached(cacheKey);
      if (cached) {
        return res.json(cached);
      }

      const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
      const isIt = language === 'it';
      const prompt = isIt
        ? `Sei un tutor accademico esperto. Analizza in modo chiaro, strutturato e approfondito questo video YouTube (${canonicalUrl}).
Rispondi in Italiano usando Markdown pulito con queste sezioni:
1. **Sintesi Rapida** (panoramica chiara dell'argomento centrale)
2. **Capitoli & Concetti Chiave** (punti salienti ordinati con eventuali timestamp quando disponibili)
3. **Punti da Ricordare per lo Studio** (definizioni, formule o takeaway essenziali)
4. **3 Domande di Verifica (Active Recall)** per testare la comprensione del video.`
        : `You are an expert academic tutor. Analyze this YouTube video (${canonicalUrl}) clearly and thoroughly.
Respond in English using clean Markdown with these sections:
1. **Quick Summary** (concise overview of the core topic)
2. **Chapters & Key Concepts** (ordered main points with timestamps where available)
3. **Key Study Takeaways** (definitions, formulas, or essential concepts)
4. **3 Active Recall Questions** to test comprehension of the video.`;

      // Tier 1 (FASTEST, ~3-5s): Server-side YouTube transcript + fast Gemini model (with real AbortSignal timeout!)
      try {
        const subData = await fetchYoutubeTranscriptServer(videoId, language);
        if (subData && subData.transcript.length > 40) {
          const transcriptPrompt = `${prompt}\n\n${subData.title ? `Video Title: ${subData.title}\n` : ''}[TRANSCRIPT START]\n${subData.transcript.slice(0, 45000)}\n[TRANSCRIPT END]`;
          const response = await generateFastContent({
            contents: [{ role: 'user', parts: [{ text: transcriptPrompt }] }],
            timeoutMs: 25_000,
          });
          if (response?.text?.trim()) {
            const payload = { text: response.text.trim(), videoId, title: subData.title, method: 'transcript' };
            setCached(cacheKey, payload, 600000);
            return res.json(payload);
          }
        }
      } catch (tier1Err: any) {
        console.warn('[YouTube] Tier 1 transcript analysis failed, falling through to Tier 2:', tier1Err?.message || tier1Err);
      }

      // Tier 2 (Fallback for videos without captions): Gemini generateContent with fileData.fileUri + 35s AbortSignal timeout
      try {
        const response = await generateFastContent({
          contents: [
            {
              role: 'user',
              parts: [
                { fileData: { fileUri: canonicalUrl, mimeType: 'video/*' } },
                { text: prompt },
              ],
            },
          ],
          timeoutMs: 35_000,
        });
        if (response?.text?.trim()) {
          const payload = { text: response.text.trim(), videoId, method: 'filedata-video' };
          setCached(cacheKey, payload, 600000);
          return res.json(payload);
        }
      } catch (err: any) {
        console.warn('[YouTube] generateContent fileData failed:', err?.message || err);
      }

      return res.status(422).json({
        error: isIt
          ? 'Impossibile analizzare questo video YouTube entro il tempo limite (potrebbe essere troppo lungo, privato, non in elenco o senza sottotitoli).'
          : 'Unable to analyze this YouTube video within the time limit (it may be too long, private, unlisted, or have no captions).',
      });
    } catch (err: any) {
      const mapped = mapApiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 7. Health check, Real Auth, Incremental Multi-device Sync (Local Server + Supabase) & Cloud Vault Blob Storage
  const SYNC_DATA_DIR = path.join(__dirname, 'data');
  const SYNC_FILE_PATH = path.join(SYNC_DATA_DIR, 'mindflow-sync.json');
  const VAULT_BLOBS_DIR = path.join(SYNC_DATA_DIR, 'vault-blobs');

  const serverSupabaseUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/$/, '');
  const serverSupabaseKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || '').trim();
  const useServerSupabase = Boolean(serverSupabaseUrl && serverSupabaseKey);
  const VAULT_BUCKET_NAME = 'mindflow-vault';

  // Per-account async mutex to prevent concurrent push/delta read-modify-write races
  const syncLocks = new Map<string, Promise<unknown>>();
  async function withSyncLock<T>(email: string, fn: () => Promise<T>): Promise<T> {
    const key = email.trim().toLowerCase();
    const prev = syncLocks.get(key) || Promise.resolve();
    const run = prev.then(fn, fn);
    const tail = run.then(() => undefined, () => undefined);
    syncLocks.set(key, tail);
    try {
      return await run;
    } finally {
      if (syncLocks.get(key) === tail) {
        syncLocks.delete(key);
      }
    }
  }

  const readLocalSyncStore = (): Record<string, any> => {
    try {
      if (fs.existsSync(SYNC_FILE_PATH)) {
        return JSON.parse(fs.readFileSync(SYNC_FILE_PATH, 'utf8')) || {};
      }
    } catch (e) {
      console.error('[Sync] Failed reading local sync store:', e);
    }
    return {};
  };

  // Atomic temp-file + rename write (never leaves a half-written JSON file on crash/OOM)
  const writeLocalSyncStore = (store: Record<string, any>) => {
    if (!fs.existsSync(SYNC_DATA_DIR)) {
      fs.mkdirSync(SYNC_DATA_DIR, { recursive: true });
    }
    const tmpPath = `${SYNC_FILE_PATH}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
    try {
      fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
      fs.renameSync(tmpPath, SYNC_FILE_PATH);
    } catch (e) {
      try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
      throw e;
    }
  };

  const buildServerSupabaseHeaders = (extra?: Record<string, string>): Record<string, string> => {
    const headers: Record<string, string> = { apikey: serverSupabaseKey, ...(extra || {}) };
    if (serverSupabaseKey.startsWith('eyJ')) {
      headers.Authorization = `Bearer ${serverSupabaseKey}`;
    }
    return headers;
  };

  const sanitizeBundleForStorage = (bundle: any, serverTs: number) => {
    const safeUser = bundle?.user ? { ...bundle.user, password: '' } : bundle?.user;
    return {
      ...bundle,
      user: safeUser,
      updatedAt: serverTs,
    };
  };

  // Lightweight metadata read (select=email,password_hash,updated_at ONLY -> ~150 bytes instead of full JSONB egress!)
  const getSyncedMeta = async (email: string): Promise<{ passwordHash: string; updatedAt: number } | null> => {
    const key = email.trim().toLowerCase();
    if (useServerSupabase) {
      const resp = await fetch(
        `${serverSupabaseUrl}/rest/v1/mindflow_sync?email=eq.${encodeURIComponent(key)}&select=email,password_hash,updated_at`,
        {
          headers: buildServerSupabaseHeaders(),
          signal: AbortSignal.timeout(12_000),
        }
      );
      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        const err: any = new Error(`Cloud sync temporarily unavailable (Supabase HTTP ${resp.status})`);
        err.status = 503;
        console.error('[Sync] Supabase meta read error:', resp.status, errText.slice(0, 160));
        throw err;
      }
      const rows: any = await resp.json();
      if (Array.isArray(rows) && rows.length > 0) {
        return {
          passwordHash: rows[0].password_hash,
          updatedAt: Number(rows[0].updated_at || 0),
        };
      }
      return null;
    }
    const store = readLocalSyncStore();
    const rec = store[key];
    if (!rec) return null;
    return {
      passwordHash: rec.passwordHash,
      updatedAt: Number(rec.bundle?.updatedAt || 0),
    };
  };

  // Full record read — NEVER silently falls back to local file when Supabase is enabled and fails!
  const getSyncedRecord = async (email: string): Promise<{ passwordHash: string; bundle: any } | null> => {
    const key = email.trim().toLowerCase();
    if (useServerSupabase) {
      const resp = await fetch(
        `${serverSupabaseUrl}/rest/v1/mindflow_sync?email=eq.${encodeURIComponent(key)}&select=email,password_hash,payload,updated_at`,
        {
          headers: buildServerSupabaseHeaders(),
          signal: AbortSignal.timeout(20_000),
        }
      );
      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        const err: any = new Error(`Cloud sync temporarily unavailable (Supabase HTTP ${resp.status})`);
        err.status = 503;
        console.error('[Sync] Supabase read error:', resp.status, errText.slice(0, 160));
        throw err;
      }
      const rows: any = await resp.json();
      if (Array.isArray(rows) && rows.length > 0) {
        return { passwordHash: rows[0].password_hash, bundle: rows[0].payload };
      }
      return null;
    }
    const store = readLocalSyncStore();
    return store[key] || null;
  };

  const setSyncedRecord = async (email: string, storedPasswordHash: string, bundle: any): Promise<{ ok: boolean; error?: string }> => {
    const key = email.trim().toLowerCase();
    if (useServerSupabase) {
      try {
        const resp = await fetch(`${serverSupabaseUrl}/rest/v1/mindflow_sync?on_conflict=email`, {
          method: 'POST',
          headers: buildServerSupabaseHeaders({
            'Content-Type': 'application/json',
            Prefer: 'resolution=merge-duplicates',
          }),
          body: JSON.stringify({
            email: key,
            password_hash: storedPasswordHash,
            payload: bundle,
            updated_at: bundle.updatedAt || Date.now(),
          }),
          signal: AbortSignal.timeout(20_000),
        });
        if (resp.ok) return { ok: true };
        const errText = await resp.text().catch(() => '');
        console.error(`[Sync] Supabase write failed (HTTP ${resp.status}):`, errText.slice(0, 200));
        return { ok: false, error: `Supabase HTTP ${resp.status}: ${errText.slice(0, 120)}` };
      } catch (e: any) {
        console.error('[Sync] Supabase network error:', e?.message || e);
        return { ok: false, error: e?.message || 'Supabase network error' };
      }
    }
    try {
      const store = readLocalSyncStore();
      store[key] = { passwordHash: storedPasswordHash, bundle };
      writeLocalSyncStore(store);
      return { ok: true };
    } catch (e: any) {
      console.error('[Sync] Local store write failed:', e?.message || e);
      return { ok: false, error: e?.message || 'Local sync write failed' };
    }
  };

  // Server-side incremental delta extraction & merge (mirrors SyncService.ts)
  const extractServerBundleDelta = (bundle: any, sinceUpdatedAt: number) => {
    const isNewer = (item: any) => {
      const ts = Number(item?.updatedAt ?? item?.timestamp ?? item?.ts ?? item?.createdAt ?? 0);
      return ts === 0 || ts > sinceUpdatedAt;
    };
    const pick = (arr?: any[]) => {
      const filtered = (arr || []).filter(isNewer);
      return filtered.length > 0 ? filtered : undefined;
    };
    const tombstones = (bundle.tombstones || []).filter((t: any) => Number(t?.deletedAt || 0) > sinceUpdatedAt);
    return {
      sinceUpdatedAt,
      updatedAt: Number(bundle.updatedAt || Date.now()),
      user: bundle.user,
      settings: bundle.settings,
      ...(pick(bundle.tasks) ? { tasks: pick(bundle.tasks) } : {}),
      ...(pick(bundle.tests) ? { tests: pick(bundle.tests) } : {}),
      ...(pick(bundle.projects) ? { projects: pick(bundle.projects) } : {}),
      ...(pick(bundle.sessions) ? { sessions: pick(bundle.sessions) } : {}),
      ...(pick(bundle.flashcard_decks) ? { flashcard_decks: pick(bundle.flashcard_decks) } : {}),
      ...(pick(bundle.chat_sessions) ? { chat_sessions: pick(bundle.chat_sessions) } : {}),
      ...(pick(bundle.chat_history) ? { chat_history: pick(bundle.chat_history) } : {}),
      ...(pick(bundle.vault_documents) ? { vault_documents: pick(bundle.vault_documents) } : {}),
      ...(pick(bundle.quiz_attempts) ? { quiz_attempts: pick(bundle.quiz_attempts) } : {}),
      ...(pick(bundle.calibration_log) ? { calibration_log: pick(bundle.calibration_log) } : {}),
      ...(tombstones.length > 0 ? { tombstones } : {}),
    };
  };

  const applyDeltaToServerBundle = (base: any, delta: any, serverTs: number) => {
    const tombMap = new Map<string, any>();
    for (const t of [...(base.tombstones || []), ...(delta.tombstones || [])]) {
      if (!t?.entity || !t?.id) continue;
      const key = `${t.entity}:${t.id}`;
      const prev = tombMap.get(key);
      if (!prev || Number(t.deletedAt || 0) > Number(prev.deletedAt || 0)) tombMap.set(key, t);
    }
    const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
    const tombstones = Array.from(tombMap.values()).filter((t) => Number(t.deletedAt || 0) >= cutoff);
    const deadAt = (entity: string, id: string) => Number(tombMap.get(`${entity}:${id}`)?.deletedAt || 0);

    const mergeList = (existing: any[] = [], incoming: any[] | undefined, entity: string, tsKey: string) => {
      const map = new Map<string, any>();
      for (const item of existing) {
        if (!item?.id) continue;
        const ts = Number(item[tsKey] ?? item.updatedAt ?? item.createdAt ?? 0);
        if (deadAt(entity, item.id) > ts) continue;
        map.set(item.id, item);
      }
      for (const item of incoming || []) {
        if (!item?.id) continue;
        const ts = Number(item[tsKey] ?? item.updatedAt ?? item.createdAt ?? 0);
        if (deadAt(entity, item.id) > ts) continue;
        const prev = map.get(item.id);
        const prevTs = Number(prev?.[tsKey] ?? prev?.updatedAt ?? prev?.createdAt ?? 0);
        if (!prev || ts >= prevTs) map.set(item.id, item);
      }
      return Array.from(map.values());
    };

    const mergeDecks = (existing: any[] = [], incoming: any[] | undefined) => {
      const merged = mergeList(existing, incoming, 'deck', 'updatedAt');
      return merged.map((d) => ({
        ...d,
        cards: (d.cards || []).filter((c: any) => {
          const cardDel = Math.max(deadAt('card', `${d.id}:${c.id}`), deadAt('card', c.id));
          const cardTs = Math.max(Number(c.updatedAt || 0), Number(c.lastReviewedAt || 0));
          return !(cardDel > 0 && cardDel >= cardTs);
        }),
      }));
    };

    const chatSessions = mergeList(base.chat_sessions, delta.chat_sessions, 'chat_session', 'updatedAt');
    const clearedMap = new Map<string, number>();
    for (const s of chatSessions) {
      if (s?.id && Number(s.clearedAt || 0) > 0) clearedMap.set(s.id, Number(s.clearedAt));
    }
    const aliveChatIds = new Set(chatSessions.map((s) => s.id));
    const msgMap = new Map<string, any>();
    for (const m of [...(base.chat_history || []), ...(delta.chat_history || [])]) {
      const sid = m?.session_id;
      if (sid && !aliveChatIds.has(sid)) continue;
      const clearedAt = sid ? clearedMap.get(sid) || 0 : 0;
      if (clearedAt > 0 && Number(m?.timestamp || 0) <= clearedAt) continue;
      const key = m?.id || `${sid || ''}:${m?.timestamp || 0}:${m?.role || ''}`;
      msgMap.set(key, m);
    }
    const chatHistory = Array.from(msgMap.values()).sort((a, b) => Number(a.timestamp || 0) - Number(b.timestamp || 0));

    const quizAttempts = mergeList(base.quiz_attempts, delta.quiz_attempts, 'quiz_attempt', 'createdAt')
      .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
      .slice(0, 100);

    const calMap = new Map<string, any>();
    for (const c of [...(base.calibration_log || []), ...(delta.calibration_log || [])]) {
      if (c?.id) calMap.set(c.id, c);
    }
    const calibrationLog = Array.from(calMap.values())
      .sort((a, b) => Number(a.ts || 0) - Number(b.ts || 0))
      .slice(-500);

    return sanitizeBundleForStorage(
      {
        ...base,
        user: delta.user ? { ...base.user, ...delta.user, password: '' } : base.user,
        settings: delta.settings ? { ...(base.settings || {}), ...delta.settings } : base.settings,
        tasks: mergeList(base.tasks, delta.tasks, 'task', 'updatedAt'),
        tests: mergeList(base.tests, delta.tests, 'test', 'updatedAt'),
        projects: mergeList(base.projects, delta.projects, 'project', 'updatedAt'),
        sessions: mergeList(base.sessions, delta.sessions, 'session', 'updatedAt'),
        flashcard_decks: mergeDecks(base.flashcard_decks, delta.flashcard_decks),
        chat_sessions: chatSessions,
        chat_history: chatHistory,
        vault_documents: mergeList(base.vault_documents, delta.vault_documents, 'vault_doc', 'updatedAt'),
        quiz_attempts: quizAttempts,
        calibration_log: calibrationLog,
        tombstones,
      },
      serverTs
    );
  };

  const getLanUrls = (): string[] => {
    const urls: string[] = [];
    const nets = os.networkInterfaces();
    for (const ifaceList of Object.values(nets)) {
      for (const net of ifaceList || []) {
        if (net.family === 'IPv4' && !net.internal) {
          urls.push(`http://${net.address}:${PORT}`);
        }
      }
    }
    return Array.from(new Set(urls));
  };

  app.post('/api/auth/logout', authRateLimiter, (req: Request, res: Response) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/sync/status', async (req: Request, res: Response) => {
    const showPrivateMeta = Boolean(getSessionEmail(req)) || isLoopbackRequest(req);
    let syncedAccounts = 0;
    if (showPrivateMeta) {
      if (useServerSupabase) {
        try {
          const resp = await fetch(`${serverSupabaseUrl}/rest/v1/mindflow_sync?select=email`, {
            headers: buildServerSupabaseHeaders(),
            signal: AbortSignal.timeout(8000),
          });
          if (resp.ok) {
            const rows: any = await resp.json();
            syncedAccounts = Array.isArray(rows) ? rows.length : 0;
          }
        } catch {
          // fallback 0
        }
      } else {
        const store = readLocalSyncStore();
        syncedAccounts = Object.keys(store).length;
      }
    }
    res.json({
      ok: true,
      backend: useServerSupabase ? 'supabase' : 'local-server',
      lanUrls: showPrivateMeta ? getLanUrls() : [],
      syncedAccounts: showPrivateMeta ? syncedAccounts : undefined,
    });
  });

  app.post('/api/sync/auth', authRateLimiter, async (req: Request, res: Response) => {
    try {
      const { email, passwordHash, sinceUpdatedAt, wantDelta } = req.body || {};
      if (!email || typeof email !== 'string' || !passwordHash || typeof passwordHash !== 'string') {
        return res.status(400).json({ error: 'Email and passwordHash required.' });
      }
      const cleanEmail = email.trim().toLowerCase();

      // Step 1: Lightweight metadata check (saves ~99% Supabase egress on unchanged polls!)
      const meta = await getSyncedMeta(cleanEmail);
      if (!meta) {
        return res.json({ found: false, authorized: false });
      }
      if (!verifyPasswordHash(meta.passwordHash, passwordHash)) {
        return res.status(401).json({ found: true, authorized: false, error: 'Incorrect password.' });
      }

      // Establish real HttpOnly HMAC session cookie
      setSessionCookie(req, res, cleanEmail);

      if (typeof sinceUpdatedAt === 'number' && sinceUpdatedAt > 0 && meta.updatedAt <= sinceUpdatedAt) {
        return res.json({ found: true, authorized: true, unchanged: true, updatedAt: meta.updatedAt });
      }

      // Step 2: Fetch full bundle only when changes actually exist
      const existing = await getSyncedRecord(cleanEmail);
      if (!existing) {
        return res.json({ found: false, authorized: false });
      }
      const remoteUpdatedAt = Number(existing.bundle?.updatedAt || meta.updatedAt || 0);

      // Transparently upgrade legacy SHA-256 server hash to salted scrypt on login
      if (!existing.passwordHash.startsWith('scrypt$')) {
        const upgradedHash = hashPasswordScrypt(passwordHash);
        const sanitized = sanitizeBundleForStorage(existing.bundle, remoteUpdatedAt);
        void setSyncedRecord(cleanEmail, upgradedHash, sanitized);
      }

      if (typeof sinceUpdatedAt === 'number' && sinceUpdatedAt > 0 && remoteUpdatedAt <= sinceUpdatedAt) {
        return res.json({ found: true, authorized: true, unchanged: true, updatedAt: remoteUpdatedAt });
      }

      if (wantDelta && typeof sinceUpdatedAt === 'number' && sinceUpdatedAt > 0) {
        const delta = extractServerBundleDelta(existing.bundle, sinceUpdatedAt);
        return res.json({ found: true, authorized: true, unchanged: false, updatedAt: remoteUpdatedAt, delta });
      }

      return res.json({
        found: true,
        authorized: true,
        unchanged: false,
        updatedAt: remoteUpdatedAt,
        bundle: sanitizeBundleForStorage(existing.bundle, remoteUpdatedAt),
      });
    } catch (err: any) {
      const status = typeof err?.status === 'number' ? err.status : 500;
      res.status(status).json({ error: err?.message || 'Sync auth failed.' });
    }
  });

  app.post('/api/sync/push', authRateLimiter, async (req: Request, res: Response) => {
    try {
      const { email, passwordHash, bundle, baseServerUpdatedAt } = req.body || {};
      if (!email || typeof email !== 'string' || !passwordHash || typeof passwordHash !== 'string' || !bundle) {
        return res.status(400).json({ error: 'Invalid sync payload.' });
      }
      const cleanEmail = email.trim().toLowerCase();

      const result = await withSyncLock(cleanEmail, async () => {
        const existing = await getSyncedRecord(cleanEmail);
        if (existing && existing.passwordHash) {
          if (!verifyPasswordHash(existing.passwordHash, passwordHash)) {
            return { status: 401, body: { error: 'Unauthorized sync update.' } };
          }
        }

        // Strict optimistic concurrency guard (zero 1s overwrite window)
        const remoteUpdatedAt = Number(existing?.bundle?.updatedAt || 0);
        if (
          existing &&
          typeof baseServerUpdatedAt === 'number' &&
          baseServerUpdatedAt > 0 &&
          remoteUpdatedAt > baseServerUpdatedAt
        ) {
          return {
            status: 409,
            body: {
              conflict: true,
              backend: useServerSupabase ? 'supabase' : 'local-server',
              updatedAt: remoteUpdatedAt,
              bundle: sanitizeBundleForStorage(existing.bundle, remoteUpdatedAt),
            },
          };
        }

        // Server-side monotonic timestamp + salted scrypt password storage + stripped plaintext password
        const serverTs = Math.max(Date.now(), remoteUpdatedAt + 1, Number(bundle.updatedAt || 0));
        const stampedBundle = sanitizeBundleForStorage(bundle, serverTs);
        const storedHash =
          existing?.passwordHash?.startsWith('scrypt$') ? existing.passwordHash : hashPasswordScrypt(passwordHash);
        const writeResult = await setSyncedRecord(cleanEmail, storedHash, stampedBundle);
        if (!writeResult.ok) {
          return {
            status: 502,
            body: {
              ok: false,
              backend: useServerSupabase ? 'supabase' : 'local-server',
              error: writeResult.error || 'Cloud sync write failed.',
            },
          };
        }
        return {
          status: 200,
          setCookie: true,
          body: { ok: true, backend: useServerSupabase ? 'supabase' : 'local-server', updatedAt: serverTs },
        };
      });

      if ((result as any).setCookie) {
        setSessionCookie(req, res, cleanEmail);
      }
      res.status(result.status).json(result.body);
    } catch (err: any) {
      const status = typeof err?.status === 'number' ? err.status : 500;
      res.status(status).json({ error: err?.message || 'Sync push failed.' });
    }
  });

  app.post('/api/sync/delta', authRateLimiter, async (req: Request, res: Response) => {
    try {
      const { email, passwordHash, delta, baseServerUpdatedAt } = req.body || {};
      if (!email || typeof email !== 'string' || !passwordHash || typeof passwordHash !== 'string' || !delta) {
        return res.status(400).json({ error: 'Invalid sync delta payload.' });
      }
      const cleanEmail = email.trim().toLowerCase();

      const result = await withSyncLock(cleanEmail, async () => {
        const existing = await getSyncedRecord(cleanEmail);
        if (!existing) {
          return { status: 404, body: { error: 'Account not initialized on sync server; send full push.' } };
        }
        if (!verifyPasswordHash(existing.passwordHash, passwordHash)) {
          return { status: 401, body: { error: 'Unauthorized sync delta.' } };
        }

        const remoteUpdatedAt = Number(existing.bundle?.updatedAt || 0);
        if (
          typeof baseServerUpdatedAt === 'number' &&
          baseServerUpdatedAt > 0 &&
          remoteUpdatedAt > baseServerUpdatedAt
        ) {
          return {
            status: 409,
            body: {
              conflict: true,
              backend: useServerSupabase ? 'supabase' : 'local-server',
              updatedAt: remoteUpdatedAt,
              bundle: sanitizeBundleForStorage(existing.bundle, remoteUpdatedAt),
            },
          };
        }

        const serverTs = Math.max(Date.now(), remoteUpdatedAt + 1, Number(delta.updatedAt || 0));
        const mergedBundle = applyDeltaToServerBundle(existing.bundle, delta, serverTs);
        const storedHash =
          existing.passwordHash.startsWith('scrypt$') ? existing.passwordHash : hashPasswordScrypt(passwordHash);
        const writeResult = await setSyncedRecord(cleanEmail, storedHash, mergedBundle);
        if (!writeResult.ok) {
          return {
            status: 502,
            body: {
              ok: false,
              backend: useServerSupabase ? 'supabase' : 'local-server',
              error: writeResult.error || 'Cloud sync delta write failed.',
            },
          };
        }
        return {
          status: 200,
          setCookie: true,
          body: { ok: true, backend: useServerSupabase ? 'supabase' : 'local-server', updatedAt: serverTs },
        };
      });

      if ((result as any).setCookie) {
        setSessionCookie(req, res, cleanEmail);
      }
      res.status(result.status).json(result.body);
    } catch (err: any) {
      const status = typeof err?.status === 'number' ? err.status : 500;
      res.status(status).json({ error: err?.message || 'Sync delta failed.' });
    }
  });

  // --- CLOUD KNOWLEDGE VAULT BLOB STORAGE (/api/vault/blobs/:docId) ---
  const MAX_VAULT_BLOB_BYTES = 45 * 1024 * 1024; // 45 MB
  const sanitizeDocId = (raw: string): string | null => {
    const clean = String(raw || '').trim();
    return /^[a-zA-Z0-9_-]{3,80}$/.test(clean) ? clean : null;
  };
  const vaultUserPrefix = (email: string) =>
    crypto.createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 32);

  const readRequestBinary = (req: Request, maxBytes: number): Promise<Buffer> =>
    new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      let total = 0;
      let settled = false;
      const done = (err?: Error, buf?: Buffer) => {
        if (settled) return;
        settled = true;
        if (err) reject(err);
        else resolve(buf!);
      };
      req.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total > maxBytes) {
          const err: any = new Error(`File exceeds maximum allowed size (${Math.round(maxBytes / 1024 / 1024)} MB).`);
          err.status = 413;
          req.destroy();
          done(err);
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => done(undefined, Buffer.concat(chunks)));
      req.on('error', (err) => done(err));
    });

  app.put('/api/vault/blobs/:docId', async (req: Request, res: Response) => {
    try {
      const docId = sanitizeDocId(String(req.params.docId || ''));
      if (!docId) return res.status(400).json({ error: 'Invalid document ID.' });

      const userEmail = String((req as any).mindflowUserEmail || '');
      const prefix = vaultUserPrefix(userEmail);
      const storageKey = `${prefix}/${docId}`;
      const mimeType = String(req.headers['content-type'] || 'application/octet-stream').split(';')[0].trim();

      const bodyBuf = await readRequestBinary(req, MAX_VAULT_BLOB_BYTES);
      if (bodyBuf.length === 0) {
        return res.status(400).json({ error: 'Empty file payload.' });
      }

      if (useServerSupabase) {
        const upRes = await fetch(
          `${serverSupabaseUrl}/storage/v1/object/${VAULT_BUCKET_NAME}/${storageKey}`,
          {
            method: 'POST',
            headers: buildServerSupabaseHeaders({
              'Content-Type': mimeType,
              'x-upsert': 'true',
            }),
            body: new Uint8Array(bodyBuf),
            signal: AbortSignal.timeout(45_000),
          }
        );
        if (upRes.ok) {
          return res.json({ ok: true, cloudBlobPath: storageKey, sizeBytes: bodyBuf.length, backend: 'supabase-storage' });
        }
        const errText = await upRes.text().catch(() => '');
        console.warn(`[Vault Cloud] Supabase Storage upload failed (${upRes.status}): ${errText.slice(0, 140)} — falling back to server disk`);
      }

      const userDir = path.join(VAULT_BLOBS_DIR, prefix);
      if (!fs.existsSync(userDir)) fs.mkdirSync(userDir, { recursive: true });
      const filePath = path.join(userDir, docId);
      const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmpPath, bodyBuf);
      fs.renameSync(tmpPath, filePath);
      fs.writeFileSync(`${filePath}.meta.json`, JSON.stringify({ mimeType, sizeBytes: bodyBuf.length, updatedAt: Date.now() }), 'utf8');

      res.json({ ok: true, cloudBlobPath: storageKey, sizeBytes: bodyBuf.length, backend: 'local-server' });
    } catch (err: any) {
      const status = typeof err?.status === 'number' ? err.status : 500;
      res.status(status).json({ error: err?.message || 'Vault blob upload failed.' });
    }
  });

  app.get('/api/vault/blobs/:docId', async (req: Request, res: Response) => {
    try {
      const docId = sanitizeDocId(String(req.params.docId || ''));
      if (!docId) return res.status(400).json({ error: 'Invalid document ID.' });

      const userEmail = String((req as any).mindflowUserEmail || '');
      const prefix = vaultUserPrefix(userEmail);
      const storageKey = `${prefix}/${docId}`;

      if (useServerSupabase) {
        try {
          const dlRes = await fetch(
            `${serverSupabaseUrl}/storage/v1/object/${VAULT_BUCKET_NAME}/${storageKey}`,
            {
              headers: buildServerSupabaseHeaders(),
              signal: AbortSignal.timeout(30_000),
            }
          );
          if (dlRes.ok) {
            const contentType = dlRes.headers.get('content-type') || 'application/octet-stream';
            const arrBuf = await dlRes.arrayBuffer();
            res.setHeader('Content-Type', contentType);
            res.setHeader('Cache-Control', 'private, max-age=300');
            return res.send(Buffer.from(arrBuf));
          }
        } catch (e: any) {
          console.warn('[Vault Cloud] Supabase Storage download failed:', e?.message || e);
        }
      }

      const filePath = path.join(VAULT_BLOBS_DIR, prefix, docId);
      if (!fs.existsSync(filePath)) {
        return res.status(404).json({ error: 'Vault file not found in cloud storage.' });
      }
      let mimeType = 'application/octet-stream';
      try {
        const meta = JSON.parse(fs.readFileSync(`${filePath}.meta.json`, 'utf8'));
        if (meta?.mimeType) mimeType = meta.mimeType;
      } catch {}
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Cache-Control', 'private, max-age=300');
      fs.createReadStream(filePath).pipe(res);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Vault blob download failed.' });
    }
  });

  app.delete('/api/vault/blobs/:docId', async (req: Request, res: Response) => {
    try {
      const docId = sanitizeDocId(String(req.params.docId || ''));
      if (!docId) return res.status(400).json({ error: 'Invalid document ID.' });

      const userEmail = String((req as any).mindflowUserEmail || '');
      const prefix = vaultUserPrefix(userEmail);
      const storageKey = `${prefix}/${docId}`;

      if (useServerSupabase) {
        try {
          await fetch(`${serverSupabaseUrl}/storage/v1/object/${VAULT_BUCKET_NAME}/${storageKey}`, {
            method: 'DELETE',
            headers: buildServerSupabaseHeaders(),
            signal: AbortSignal.timeout(15_000),
          });
        } catch {}
      }

      const filePath = path.join(VAULT_BLOBS_DIR, prefix, docId);
      try { if (fs.existsSync(filePath)) fs.unlinkSync(filePath); } catch {}
      try { if (fs.existsSync(`${filePath}.meta.json`)) fs.unlinkSync(`${filePath}.meta.json`); } catch {}

      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Vault blob delete failed.' });
    }
  });

  // Register Next-Gen Gemini AI Routes (Files API, TTS 3.8, Podcast, Transcribe 3.5, Oral Exam, Semantic Grade, Occlusion, Syllabus Plan, Deep Research)
  registerNextGenAIRoutes(app, {
    getClient,
    generateFastContent,
    getFilePart,
    parseJSON,
    mapApiError,
    buildUpcomingCalendarReference,
    formatLocalDate,
    primaryModel: PRIMARY_MODEL,
    liteModel: LITE_MODEL,
  });

  app.get('/api/health', (req: Request, res: Response) => {
    const showPrivateMeta = Boolean(getSessionEmail(req)) || isLoopbackRequest(req);
    res.json({
      ok: true,
      mode: isProd ? 'production' : 'development',
      syncBackend: useServerSupabase ? 'supabase' : 'local-server',
      lanUrls: showPrivateMeta ? getLanUrls() : [],
    });
  });

  app.all('/api/{*splat}', (req: Request, res: Response) => {
    res.status(404).json({ error: `API route not found: ${req.method} ${req.originalUrl}` });
  });

  // --- VITE / STATIC FRONTEND SERVING ---
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(
      express.static(distPath, {
        setHeaders(res, filePath) {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (filePath.includes(`${path.sep}Sounds${path.sep}`) || filePath.includes(`${path.sep}icons${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=604800');
          } else if (filePath.endsWith('index.html') || filePath.endsWith('sw.js')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('/{*splat}', (_req: Request, res: Response) => {
      const indexFile = path.join(distPath, 'index.html');
      if (!fs.existsSync(indexFile)) {
        return res.status(503).send('App build not found. Run npm run build first.');
      }
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexFile);
    });
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(`MindFlow server running on http://${HOST}:${PORT} (${isProd ? 'production' : 'development'})`);
    const lanUrls = getLanUrls();
    if (lanUrls.length > 0) {
      console.log(`MindFlow LAN (iPhone/Mobile): ${lanUrls.join('  |  ')}`);
    }
  });

  // Render-friendly timeouts (long enough for SSE flashcards/chat, above ALB/proxy keepalive)
  server.requestTimeout = 10 * 60 * 1000;
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  const gracefulShutdown = (sig: string) => {
    console.log(`[Server] Received ${sig}, shutting down gracefully...`);
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 8000).unref();
  };
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

startServer();
