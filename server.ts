import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import os from 'node:os';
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
  }) {
    const delays = [2000, 4500];
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        return await generateFastContent(params);
      } catch (err: any) {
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
    language: string;
    topicOrNotes: string;
    coverageDepth?: string;
    existingFronts?: string[];
    onProgress?: (ev: FlashcardProgressEvent) => void;
  }): Promise<{
    cards: FlashcardItem[];
    meta: { sectionsCount: number; conceptsCount: number; depth: FlashcardCoverageDepth };
  }> {
    const { files = [], language = 'en', topicOrNotes = '', existingFronts = [], onProgress } = params;
    const lang = language === 'it' ? 'ITALIANO' : 'ENGLISH';
    const rawDepth = params.coverageDepth;
    const depth: FlashcardCoverageDepth =
      rawDepth === 'standard' || rawDepth === 'complete' || rawDepth === 'exhaustive'
        ? rawDepth
        : 'exhaustive';

    const fileParts = Array.isArray(files)
      ? files.map((f: any) => getFilePart(f.base64, f.mimeType))
      : [];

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
${topicFocus}${existingBlock}
RULES:
1. Cover every core concept, key definition, primary formula, and main distinction clearly without arbitrary low caps.
2. Atomic Active Recall: test ONE specific concept per card. Keep each "front" self-contained so it makes full sense when shuffled in spaced repetition.
3. Use LaTeX ($...$ / $$...$$) for mathematical or scientific formulas when applicable, and concise structured explanations in "back".`;

      const response = await generateContentWithBackoff({
        contents: [{ role: 'user', parts: [...fileParts, { text: standardPrompt }] }],
        preferHighReasoning: true,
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
        config: {
          maxOutputTokens: 32768,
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
    let runningCardTotal = 0;
    let nextBatchIndex = 0;

    const runWorker = async () => {
      while (true) {
        const idx = nextBatchIndex++;
        if (idx >= batches.length) break;

        const batch = batches[idx];
        const checklist = batch.concepts.map((c, cIdx) => `${cIdx + 1}. ${c}`).join('\n');
        const locationNote = batch.pageOrLocationHint ? ` (${batch.pageOrLocationHint})` : '';

        const sectionPrompt = `You are a world-class university tutor generating EXHAUSTIVE active-recall flashcards for ONE SPECIFIC SECTION of the attached study material.
Language: ${lang}.
${topicFocus}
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
      },
    };
  }

  // 2a. Flashcards generation (JSON endpoint - backward compatible)
  app.post('/api/gemini/flashcards', async (req: Request, res: Response) => {
    try {
      const {
        files = [],
        language = 'en',
        topicOrNotes = '',
        coverageDepth,
        existingFronts = [],
      } = req.body || {};

      const { cards } = await runFlashcardsPipeline({
        files,
        language,
        topicOrNotes,
        coverageDepth,
        existingFronts,
      });

      res.json(cards);
    } catch (err: any) {
      const mapped = mapApiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 2b. Flashcards generation with live SSE progress (prevents proxy timeouts on large PDFs)
  app.post('/api/gemini/flashcards/stream', async (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const keepalive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        // Ignore write after close
      }
    }, 15000);

    try {
      const {
        files = [],
        language = 'en',
        topicOrNotes = '',
        coverageDepth,
        existingFronts = [],
      } = req.body || {};

      const { cards, meta } = await runFlashcardsPipeline({
        files,
        language,
        topicOrNotes,
        coverageDepth,
        existingFronts,
        onProgress: (progress) => {
          try {
            res.write(`data: ${JSON.stringify({ type: 'progress', ...progress })}\n\n`);
          } catch {
            // Ignore write after close
          }
        },
      });

      clearInterval(keepalive);
      res.write(`data: ${JSON.stringify({ type: 'done', cards, meta })}\n\n`);
      res.end();
    } catch (err: any) {
      clearInterval(keepalive);
      const mapped = mapApiError(err);
      res.write(`data: ${JSON.stringify({ type: 'error', error: mapped.message })}\n\n`);
      res.end();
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

    const calendarRef = buildUpcomingCalendarReference(today);

    let systemInstruction = `Role: Senior Academic Tutor & Operational Study Planner for MindFlow. Language: ${responseLang}. Be clear, direct, structured, and fast to read. Use Markdown & Mermaid for diagrams.
Context: ${JSON.stringify(compactContext)}

REFERENCE CALENDAR (Use these EXACT YYYY-MM-DD dates when scheduling):
${calendarRef}

CRITICAL MERMAID RULES:
1. ALWAYS use valid Mermaid syntax.
2. For subgraphs, use ONLY: \`subgraph ID [Label]\` (e.g., \`subgraph Q [Queue]\`). NEVER use parentheses for subgraph labels.
3. ALWAYS wrap node labels in double quotes (e.g., \`A["Label text"]\`).
4. Avoid spaces in node IDs.

CRITICAL TOPIC TESTING & QUIZ RULE:
When asked to test, quiz, or examine the user on a topic or subject:
- DO NOT constrain the test to an arbitrary fixed number (like 20 questions).
- Dynamically formulate all the questions necessary to evaluate every single core concept, definition, theorem, mechanism, and edge case of that topic.

OPERATIONAL QUICK ACTIONS (mindflow-actions):
Whenever the user asks you to add tasks, schedule activities, create a study/revision plan, add an exam/test, or create a project (e.g., "aggiungi 3 attività...", "crea un piano di ripasso per l'esame di Storia", "pianifica la settimana"):
1. First write a clear, helpful response explaining your suggested plan.
2. At the very end of your response, include ONE fenced JSON block tagged \`mindflow-actions\` so the user can approve and add everything to MindFlow with one click:
\`\`\`mindflow-actions
{
  "summary": "Short title of the action plan",
  "tasks": [
    { "title": "Actionable task", "date": "YYYY-MM-DD", "priority": "high" }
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
- ONLY include this block when the user explicitly asks to create, schedule, plan, or add tasks/exams/projects (do NOT emit it for normal explanations or Q&A).
- Omit empty arrays or leave them as []. Use exact YYYY-MM-DD dates from the Reference Calendar above. Priority must be "low", "medium", or "high". Output strictly valid JSON inside the block.`;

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

      // Tier 1 (FASTEST, ~3-5s): Server-side YouTube transcript + fast Gemini model
      const subData = await fetchYoutubeTranscriptServer(videoId, language);
      if (subData && subData.transcript.length > 40) {
        const transcriptPrompt = `${prompt}\n\n${subData.title ? `Video Title: ${subData.title}\n` : ''}[TRANSCRIPT START]\n${subData.transcript.slice(0, 45000)}\n[TRANSCRIPT END]`;
        const response = await withTimeout(
          generateFastContent({
            contents: [{ role: 'user', parts: [{ text: transcriptPrompt }] }],
          }),
          25000,
          'YouTube transcript analysis'
        );
        if (response?.text?.trim()) {
          const payload = { text: response.text.trim(), videoId, title: subData.title, method: 'transcript' };
          setCached(cacheKey, payload, 600000);
          return res.json(payload);
        }
      }

      // Tier 2 (Fallback for videos without captions): Gemini generateContent with fileData.fileUri + 35s timeout
      try {
        const response = await withTimeout(
          generateFastContent({
            contents: [
              {
                role: 'user',
                parts: [
                  { fileData: { fileUri: canonicalUrl, mimeType: 'video/*' } },
                  { text: prompt },
                ],
              },
            ],
          }),
          35000,
          'Gemini video analysis'
        );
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

  // 7. Health check, Multi-device Sync (Local Server + optional Supabase) & explicit JSON 404
  const SYNC_DATA_DIR = path.join(__dirname, 'data');
  const SYNC_FILE_PATH = path.join(SYNC_DATA_DIR, 'mindflow-sync.json');

  const serverSupabaseUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/$/, '');
  const serverSupabaseKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || '').trim();
  const useServerSupabase = Boolean(serverSupabaseUrl && serverSupabaseKey);

  const readLocalSyncStore = (): Record<string, any> => {
    try {
      if (fs.existsSync(SYNC_FILE_PATH)) {
        return JSON.parse(fs.readFileSync(SYNC_FILE_PATH, 'utf8')) || {};
      }
    } catch {
      // ignore corrupted file
    }
    return {};
  };

  const writeLocalSyncStore = (store: Record<string, any>) => {
    try {
      if (!fs.existsSync(SYNC_DATA_DIR)) {
        fs.mkdirSync(SYNC_DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(SYNC_FILE_PATH, JSON.stringify(store, null, 2), 'utf8');
    } catch (e) {
      console.error('[Sync] Failed writing local sync store:', e);
    }
  };

  const buildServerSupabaseHeaders = (extra?: Record<string, string>): Record<string, string> => {
    const headers: Record<string, string> = { apikey: serverSupabaseKey, ...(extra || {}) };
    if (serverSupabaseKey.startsWith('eyJ')) {
      headers.Authorization = `Bearer ${serverSupabaseKey}`;
    }
    return headers;
  };

  const getSyncedRecord = async (email: string): Promise<{ passwordHash: string; bundle: any } | null> => {
    const key = email.trim().toLowerCase();
    if (useServerSupabase) {
      try {
        const resp = await fetch(
          `${serverSupabaseUrl}/rest/v1/mindflow_sync?email=eq.${encodeURIComponent(key)}&select=email,password_hash,payload,updated_at`,
          {
            headers: buildServerSupabaseHeaders(),
          }
        );
        if (resp.ok) {
          const rows: any = await resp.json();
          if (Array.isArray(rows) && rows.length > 0) {
            return { passwordHash: rows[0].password_hash, bundle: rows[0].payload };
          }
          return null;
        }
      } catch (e) {
        console.warn('[Sync] Supabase read failed, falling back to local file:', e);
      }
    }
    const store = readLocalSyncStore();
    return store[key] || null;
  };

  const setSyncedRecord = async (email: string, passwordHash: string, bundle: any): Promise<void> => {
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
            password_hash: passwordHash,
            payload: bundle,
            updated_at: bundle.updatedAt || Date.now(),
          }),
        });
        if (resp.ok) return;
      } catch (e) {
        console.warn('[Sync] Supabase write failed, falling back to local file:', e);
      }
    }
    const store = readLocalSyncStore();
    store[key] = { passwordHash, bundle };
    writeLocalSyncStore(store);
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

  app.get('/api/sync/status', (_req: Request, res: Response) => {
    const store = readLocalSyncStore();
    res.json({
      ok: true,
      backend: useServerSupabase ? 'supabase' : 'local-server',
      lanUrls: getLanUrls(),
      syncedAccounts: Object.keys(store).length,
    });
  });

  app.post('/api/sync/auth', async (req: Request, res: Response) => {
    try {
      const { email, passwordHash, rawPassword, sinceUpdatedAt } = req.body || {};
      if (!email || !passwordHash) {
        return res.status(400).json({ error: 'Email and passwordHash required.' });
      }
      const existing = await getSyncedRecord(email);
      if (!existing) {
        return res.json({ found: false, authorized: false });
      }
      const matches =
        existing.passwordHash === passwordHash ||
        (rawPassword && existing.bundle?.user?.password === rawPassword);
      if (!matches) {
        return res.status(401).json({ found: true, authorized: false, error: 'Incorrect password.' });
      }
      const remoteUpdatedAt = Number(existing.bundle?.updatedAt || 0);
      if (typeof sinceUpdatedAt === 'number' && sinceUpdatedAt > 0 && remoteUpdatedAt <= sinceUpdatedAt) {
        return res.json({ found: true, authorized: true, unchanged: true, updatedAt: remoteUpdatedAt });
      }
      return res.json({ found: true, authorized: true, unchanged: false, updatedAt: remoteUpdatedAt, bundle: existing.bundle });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Sync auth failed.' });
    }
  });

  app.post('/api/sync/push', async (req: Request, res: Response) => {
    try {
      const { email, passwordHash, bundle } = req.body || {};
      if (!email || !passwordHash || !bundle) {
        return res.status(400).json({ error: 'Invalid sync payload.' });
      }
      const existing = await getSyncedRecord(email);
      if (existing && existing.passwordHash && existing.passwordHash !== passwordHash) {
        const rawPass = bundle?.user?.password;
        const legacyMatch = rawPass && existing.bundle?.user?.password === rawPass;
        if (!legacyMatch) {
          return res.status(401).json({ error: 'Unauthorized sync update.' });
        }
      }
      await setSyncedRecord(email, passwordHash, bundle);
      res.json({ ok: true, backend: useServerSupabase ? 'supabase' : 'local-server', updatedAt: bundle.updatedAt || Date.now() });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Sync push failed.' });
    }
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      mode: isProd ? 'production' : 'development',
      syncBackend: useServerSupabase ? 'supabase' : 'local-server',
      lanUrls: getLanUrls(),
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
    const lanUrls = getLanUrls();
    if (lanUrls.length > 0) {
      console.log(`MindFlow LAN (iPhone/Mobile): ${lanUrls.join('  |  ')}`);
    }
  });
}

startServer();
