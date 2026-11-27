import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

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

// Primary balanced-fast model and ultra-fast zero-thinking fallback
const PRIMARY_MODEL = 'gemini-4-hydrogen';
const LITE_MODEL = 'gemini-3.1-flash-lite';

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Please check Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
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
      if (firstBracket !== -1 && lastBracket > firstBracket) {
        return JSON.parse(cleaned.substring(firstBracket, lastBracket + 1));
      }
      const firstBrace = cleaned.indexOf('{');
      const lastBrace = cleaned.lastIndexOf('}');
      if (firstBrace !== -1 && lastBrace > firstBrace) {
        return JSON.parse(cleaned.substring(firstBrace, lastBrace + 1));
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

function buildUpcomingCalendarReference(referenceDateStr?: string): string {
  let baseDate: Date;
  if (referenceDateStr && /^\d{4}-\d{2}-\d{2}$/.test(referenceDateStr)) {
    const [y, m, day] = referenceDateStr.split('-').map(Number);
    baseDate = new Date(y, m - 1, day);
  } else {
    baseDate = new Date();
  }

  const lines: string[] = [];
  for (let i = 0; i <= 14; i++) {
    const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + i);
    const iso = formatLocalDate(d);
    const en = d.toLocaleDateString('en-US', { weekday: 'long' });
    const it = d.toLocaleDateString('it-IT', { weekday: 'long' });
    const label = i === 0 ? ' (Today / Oggi)' : i === 1 ? ' (Tomorrow / Domani)' : i === 2 ? ' (Day after tomorrow / Dopodomani)' : '';
    lines.push(`- ${iso}: ${it} / ${en}${label}`);
  }
  return lines.join('\n');
}

async function generateFastContent(
  params: {
    contents: any;
    config?: Record<string, any>;
    preferHighReasoning?: boolean;
  }
) {
  const ai = getClient();
  const models = params.preferHighReasoning
    ? [PRIMARY_MODEL, LITE_MODEL]
    : [LITE_MODEL, PRIMARY_MODEL];

  let lastError: any;

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    const config = { ...(params.config || {}) };

    // Apply LOW thinking level on gemini-4-hydrogen for fast response latency
    if (model === PRIMARY_MODEL) {
      config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
    } else {
      delete config.thinkingConfig;
    }

    try {
      return await ai.models.generateContent({
        model,
        contents: params.contents,
        config,
      });
    } catch (err: any) {
      lastError = err;
      const msg = String(err?.message || '').toLowerCase();
      const status = err?.status;
      // Do not retry on invalid API key or client bad request unless model issue
      if (status === 400 && !msg.includes('thinking') && !msg.includes('model')) {
        throw err;
      }
      if (i < models.length - 1) {
        continue;
      }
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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));

  app.use('/api', (req: Request, res: Response, next) => {
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    const start = Date.now();
    res.on('finish', () => {
      console.log(`[API] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - start}ms)`);
    });
    next();
  });

  // --- GEMINI API ROUTES ---

  // 1. Brainstorm quick task/test/project extraction (uses ultra-fast LITE model)
  app.post('/api/gemini/brainstorm', async (req: Request, res: Response) => {
    try {
      const { input, localDate } = req.body || {};
      if (!input || typeof input !== 'string') {
        return res.status(400).json({ error: 'Input text is required.' });
      }

      const todayStr = typeof localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(localDate)
        ? localDate
        : formatLocalDate(new Date());

      const calendarRef = buildUpcomingCalendarReference(todayStr);
      const cacheKey = `brainstorm:${todayStr}:${input.trim()}`;
      const cached = getCached(cacheKey);
      if (cached) {
        return res.json(cached);
      }

      const prompt = `Role: Precise Academic Scheduler.
Task: Extract tasks, tests/exams, and projects from the user input.

REFERENCE CALENDAR (Use these EXACT YYYY-MM-DD dates):
Today: ${todayStr}
Upcoming days:
${calendarRef}

RULES:
1. Date block logic: If a header/line mentions a day or date (e.g. "Domani:", "Martedì:", "Venerdì", "25 novembre", "prossima settimana", "fra 2 giorni"), apply that exact YYYY-MM-DD date from the Reference Calendar to EVERY following item until a new date is specified. If no date is mentioned, default to ${todayStr}.
2. Always format dates strictly as YYYY-MM-DD. Never output past years or dates from previous years unless explicitly requested.
3. Split comma-separated or "e"/"and"-joined distinct activities on a line into separate task objects (unless it is a single course name like "Algoritmi e Strutture Dati").
4. Priority: "alta"/"high"/"urgente" -> "high", "bassa"/"low" -> "low", otherwise "medium".
5. Classify exams/tests into "tests", projects into "projects", and all other actionable study items into "tasks".

USER INPUT:
${input}`;

      const response = await generateFastContent({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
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
                      items: { type: Type.STRING },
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

      setCached(cacheKey, normalized);
      res.json(normalized);
    } catch (err: any) {
      const mapped = mapApiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 2. Flashcards generation (adaptive full coverage)
  app.post('/api/gemini/flashcards', async (req: Request, res: Response) => {
    try {
      const { files = [], language = 'en', topicOrNotes = '' } = req.body || {};
      const lang = language === 'it' ? 'ITALIANO' : 'ENGLISH';
      const topicFocus = topicOrNotes?.trim()
        ? `\n--- SPECIFIC TOPIC / STUDY NOTES PROVIDED ---\n${topicOrNotes.trim()}\n`
        : '';

      const basePrompt = `You are a world-class academic tutor and master educator.
Conduct an exhaustive, deep conceptual analysis of all the provided study material, notes, and topics.
Generate comprehensive, high-yield active recall flashcards.
Language: ${lang}.
${topicFocus}
CRITICAL RULES ON QUANTITY & COMPLETE CONCEPTUAL COVERAGE:
1. STRICTLY NO FIXED OR ARBITRARY LIMIT (NEVER CAP AT 20 OR ANY FIXED COUNT):
   - You MUST NOT limit yourself to a fixed number like 10, 15, or 20 cards.
   - Generate ALL the flashcards strictly necessary to exhaustively cover EVERY distinct concept, definition, theorem, mechanism, formula, distinction, and nuance present in this topic/material.
   - The quantity must naturally reflect the actual breadth and depth of the subject matter.
2. ZERO REDUNDANCY, HIGH INTELLECTUAL DENSITY:
   - Every card must test a distinct, high-yield concept.
3. CARDS STRUCTURE:
   - "front": Clear, thought-provoking prompt, conceptual question, or practical scenario requiring active recall.
   - "back": Rigorous, accurate, clear explanation with concise bullet points or step-by-step logic where helpful.`;

      const fileParts = Array.isArray(files)
        ? files.map((f: any) => getFilePart(f.base64, f.mimeType))
        : [];

      const response = await generateFastContent({
        contents: [{ role: 'user', parts: [...fileParts, { text: basePrompt }] }],
        config: {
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

      const result = parseJSON(response.text || '[]');
      res.json(Array.isArray(result) ? result : []);
    } catch (err: any) {
      const mapped = mapApiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 3. Simulated Exam Quiz generation (adaptive full coverage)
  app.post('/api/gemini/quiz', async (req: Request, res: Response) => {
    try {
      const { files = [], language = 'en', topicOrNotes = '' } = req.body || {};
      const lang = language === 'it' ? 'ITALIANO' : 'ENGLISH';
      const topicFocus = topicOrNotes?.trim()
        ? `\n--- SPECIFIC TOPIC / STUDY NOTES PROVIDED ---\n${topicOrNotes.trim()}\n`
        : '';

      const basePrompt = `You are a university professor designing an authoritative, rigorous academic exam.
Exhaustively analyze all the provided study material, notes, and topics.
Language: ${lang}.
${topicFocus}
CRITICAL RULES ON QUESTION COUNT & FULL CONCEPTUAL COVERAGE:
1. STRICTLY NO FIXED QUESTION COUNT (NEVER FORCE 20 OR ANY FIXED ARBITRARY NUMBER):
   - Do NOT constrain the exam to an arbitrary number like 10, 15, or 20 questions.
   - Generate ALL the questions strictly necessary to test the student across EVERY primary concept, principle, formula, theorem, practical application, nuance, and edge case of this topic.
   - Scale the number of questions dynamically to match the breadth and complexity of the topic.
2. QUESTION MIX & ACADEMIC RIGOR:
   - Include a balanced mix of "multiple_choice" (4 distinct options: A, B, C, D with one unambiguously correct answer) and "open_ended" questions (testing analytical explanation, proofs, or problem solving).
   - Assign sequential integer "id" values starting at 1.`;

      const fileParts = Array.isArray(files)
        ? files.map((f: any) => getFilePart(f.base64, f.mimeType))
        : [];

      const response = await generateFastContent({
        contents: [{ role: 'user', parts: [...fileParts, { text: basePrompt }] }],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.INTEGER },
                type: { type: Type.STRING },
                question: { type: Type.STRING },
                options: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: ['id', 'type', 'question'],
            },
          },
        },
      });

      const result = parseJSON(response.text || '[]');
      res.json(Array.isArray(result) ? result : []);
    } catch (err: any) {
      const mapped = mapApiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 4. Quiz Evaluation
  app.post('/api/gemini/evaluate-quiz', async (req: Request, res: Response) => {
    try {
      const { files = [], questions = [], answers = {}, language = 'en' } = req.body || {};
      const lang = language === 'it' ? 'ITALIANO' : 'ENGLISH';

      const prompt = `Grade this university exam objectively on a scale of 0 to 30.
Feedback Language: ${lang}.
Provide constructive, encouraging, yet rigorous academic feedback for every question.

Questions: ${JSON.stringify(questions)}
Student Answers: ${JSON.stringify(answers)}`;

      const fileParts = Array.isArray(files)
        ? files.map((f: any) => getFilePart(f.base64, f.mimeType))
        : [];

      const response = await generateFastContent({
        contents: [{ role: 'user', parts: [...fileParts, { text: prompt }] }],
        config: {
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
                    feedback: { type: Type.STRING },
                    correctAnswer: { type: Type.STRING },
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

  // Helper to build Chat payload
  function buildChatRequest(body: any) {
    const {
      history = [],
      message = '',
      contextData,
      currentAttachments = [],
      language = 'en',
      localDate,
    } = body || {};

    const today = typeof localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(localDate)
      ? localDate
      : formatLocalDate(new Date());

    // Keep context concise for lower token latency
    const compactContext = contextData
      ? {
          currentDate: today,
          tasks: Array.isArray(contextData.tasks)
            ? contextData.tasks.filter((t: any) => !t.completed).slice(0, 25).map((t: any) => ({
                title: t.title,
                date: t.date,
                priority: t.priority,
              }))
            : [],
          tests: Array.isArray(contextData.tests)
            ? contextData.tests.slice(0, 15).map((t: any) => ({
                title: t.title,
                date: t.date,
                subject: t.subject,
                grade: t.grade,
              }))
            : [],
          projects: Array.isArray(contextData.projects)
            ? contextData.projects.filter((p: any) => !p.completed).slice(0, 10).map((p: any) => ({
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
          if (!att?.data) return;
          if (isTextBasedFile(att.mimeType)) {
            parts.push({ text: `[FILE]:\n${base64ToString(att.data).substring(0, 20000)}` });
          } else {
            parts.push({ inlineData: { mimeType: att.mimeType, data: att.data } });
          }
        });
      }
      return parts;
    };

    const optimizedHistory = (Array.isArray(history) ? history : [])
      .slice(-6)
      .map((h: any) => ({ role: h.role, parts: constructParts(h.text, undefined) }))
      .filter((h: any) => h.parts.length > 0);

    const userParts = constructParts(message, currentAttachments);
    const contents = [...optimizedHistory, { role: 'user', parts: userParts.length > 0 ? userParts : [{ text: '...' }] }];
    const responseLang = language === 'it' ? 'Italian' : 'English';

    const hasAttachments =
      (Array.isArray(currentAttachments) && currentAttachments.length > 0) ||
      (Array.isArray(history) && history.some((h: any) => h.attachments && h.attachments.length > 0));

    let systemInstruction = `Role: Senior Academic Tutor. Language: ${responseLang}. Be clear, direct, structured, and fast to read. Use Markdown & Mermaid for diagrams.
Context: ${JSON.stringify(compactContext)}

CRITICAL MERMAID RULES:
1. ALWAYS use valid Mermaid syntax.
2. For subgraphs, use ONLY: \`subgraph ID [Label]\` (e.g., \`subgraph Q [Queue]\`). NEVER use parentheses for subgraph labels.
3. ALWAYS wrap node labels in double quotes (e.g., \`A["Label text"]\`).
4. Avoid spaces in node IDs.

CRITICAL TOPIC TESTING & QUIZ RULE:
When asked to test, quiz, or examine the user on a topic or subject:
- DO NOT constrain the test to an arbitrary fixed number (like 20 questions).
- Dynamically formulate all the questions necessary to evaluate every single core concept, definition, theorem, mechanism, and edge case of that topic.`;

    if (hasAttachments) {
      systemInstruction += `\n\nTASK: The user has provided document(s). Answer their questions based PRIMARILY on these documents. Cite sections if applicable. If the answer is not in the documents, state that clearly.`;
    }

    return { contents, systemInstruction };
  }

  // 5. Streaming Chat endpoint (SSE for instant first-token latency)
  app.post('/api/gemini/chat/stream', async (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let streamedAny = false;

    try {
      const { contents, systemInstruction } = buildChatRequest(req.body);
      const models = [LITE_MODEL, PRIMARY_MODEL];
      const ai = getClient();

      for (let i = 0; i < models.length; i++) {
        const model = models[i];
        const config: Record<string, any> = { systemInstruction };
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
            const textChunk = chunk.text || '';
            if (textChunk) {
              streamedAny = true;
              res.write(`data: ${JSON.stringify({ text: textChunk })}\n\n`);
            }
          }

          res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
          res.end();
          return;
        } catch (err: any) {
          if (streamedAny || i === models.length - 1) {
            throw err;
          }
        }
      }
    } catch (err: any) {
      const mapped = mapApiError(err);
      res.write(`data: ${JSON.stringify({ error: mapped.message })}\n\n`);
      res.end();
    }
  });

  // 6. Non-streaming Chat endpoint (fallback)
  app.post('/api/gemini/chat', async (req: Request, res: Response) => {
    try {
      const { contents, systemInstruction } = buildChatRequest(req.body);
      const response = await generateFastContent({
        contents,
        config: { systemInstruction },
      });
      res.json({ text: response.text || '' });
    } catch (err: any) {
      const mapped = mapApiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 7. Health check & explicit JSON 404 for unknown /api routes
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, mode: isProd ? 'production' : 'development' });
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
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      const indexFile = path.join(distPath, 'index.html');
      if (!fs.existsSync(indexFile)) {
        return res.status(503).send('App build not found. Run npm run build first.');
      }
      res.sendFile(indexFile);
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`MindFlow server running on http://${HOST}:${PORT} (${isProd ? 'production' : 'development'})`);
  });
}

startServer();
