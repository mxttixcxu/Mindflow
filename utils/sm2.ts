import { Flashcard, ConfidenceLevel } from '../types';
import { addDaysToLocalDate, getLocalToday, parseLocalDate } from './dateUtils';

export type SM2Rating = 'again' | 'hard' | 'good' | 'easy';

// --- FSRS-5 DEFAULT WEIGHTS (Official open-spaced-repetition FSRS-5 parameters) ---
const W = [
  0.40255, 1.18385, 3.173, 15.69105,
  7.1949, 0.5345, 1.4604, 0.0046,
  1.54575, 0.1192, 1.01925, 1.9395,
  0.11, 0.29605, 2.2698, 0.2315,
  2.9898, 0.51655, 0.6621,
];

const RATING_NUM: Record<SM2Rating, 1 | 2 | 3 | 4> = {
  again: 1,
  hard: 2,
  good: 3,
  easy: 4,
};

const FACTOR = 19 / 81;
const DECAY = -0.5;

export interface FSRSOptions {
  targetRetention?: number; // 0.80..0.97, default 0.90
  examDate?: string; // YYYY-MM-DD — caps max interval for Exam Countdown mode
  applyFuzz?: boolean; // ±5% fuzz to prevent review avalanches (default true on real review, false on preview)
  confidence?: ConfidenceLevel;
}

export function createFlashcard(
  id: string,
  front: string,
  back: string,
  todayStr = getLocalToday(),
  extra?: Partial<Flashcard>
): Flashcard {
  const isCloze = extra?.cardType === 'cloze' || /\{\{c\d+::/.test(front);
  return {
    id,
    front: front.trim(),
    back: back.trim(),
    easeFactor: 2.5,
    interval: 0,
    repetitions: 0,
    nextReviewDate: todayStr,
    stability: 0,
    difficulty: 5.0,
    lapses: 0,
    fsrsState: 'new',
    cardType: extra?.cardType || (isCloze ? 'cloze' : 'basic'),
    ...extra,
  };
}

export function isCardDue(card: Flashcard, todayStr = getLocalToday()): boolean {
  if (!card.nextReviewDate) return true;
  return card.nextReviewDate <= todayStr;
}

export function isCardLeech(card: Flashcard): boolean {
  return (card.lapses || 0) >= 4 || ((card.easeFactor || 2.5) <= 1.45 && (card.repetitions || 0) === 0);
}

/**
 * Predicts current Retrievability R(t, S) in [0..1] using FSRS-5 power-law forgetting curve.
 * Uses real wall-clock `Date.now()` when `todayStr === getLocalToday()` so fractional elapsed days are exact!
 */
export function getCardRetrievability(card: Flashcard, todayStr = getLocalToday()): number {
  const S = card.stability || Math.max(0.5, card.interval || 0);
  if (!S || S <= 0) return 0;
  if (!card.lastReviewedAt) return 0.9;
  const nowMs = todayStr === getLocalToday() ? Date.now() : parseLocalDate(todayStr).getTime();
  const elapsedDays = Math.max(0, (nowMs - card.lastReviewedAt) / (1000 * 60 * 60 * 24));
  return Math.pow(1 + FACTOR * (elapsedDays / S), DECAY);
}

function stabilityShortTerm(s: number, g: 1 | 2 | 3 | 4): number {
  // Official FSRS-5 same-day short-term stability update using W[17] and W[18]
  return Math.max(0.1, Number((s * Math.exp(W[17] * (g - 3 + W[18]))).toFixed(3)));
}

function clampDifficulty(d: number): number {
  return Math.max(1, Math.min(10, Number(d.toFixed(3))));
}

function initStability(g: 1 | 2 | 3 | 4): number {
  return Math.max(0.1, W[g - 1]);
}

function initDifficulty(g: 1 | 2 | 3 | 4): number {
  return clampDifficulty(W[4] - Math.exp(W[5] * (g - 1)) + 1);
}

function nextDifficulty(d: number, g: 1 | 2 | 3 | 4): number {
  const d0Easy = initDifficulty(4);
  const deltaD = -W[6] * (g - 3);
  const nextD = d + deltaD * ((10 - d) / 9);
  return clampDifficulty(W[7] * d0Easy + (1 - W[7]) * nextD);
}

function stabilityAfterRecall(d: number, s: number, r: number, g: 2 | 3 | 4): number {
  const hardPenalty = g === 2 ? W[15] : 1;
  const easyBonus = g === 4 ? W[16] : 1;
  const mult =
    Math.exp(W[8]) *
    (11 - d) *
    Math.pow(Math.max(0.1, s), -W[9]) *
    (Math.exp((1 - r) * W[10]) - 1) *
    hardPenalty *
    easyBonus;
  return Math.max(0.1, Number((s * (1 + mult)).toFixed(3)));
}

function stabilityAfterForget(d: number, s: number, r: number): number {
  const nextS =
    W[11] *
    Math.pow(d, -W[12]) *
    (Math.pow(Math.max(0.1, s) + 1, W[13]) - 1) *
    Math.exp((1 - r) * W[14]);
  return Math.max(0.1, Math.min(s, Number(nextS.toFixed(3))));
}

function nextIntervalFromStability(s: number, targetRetention: number): number {
  const ret = Math.max(0.75, Math.min(0.97, targetRetention || 0.9));
  const raw = (s / FACTOR) * (Math.pow(ret, 1 / DECAY) - 1);
  return Math.max(1, Math.round(raw));
}

function applyFuzzDays(interval: number): number {
  if (interval < 4) return interval;
  const spread = Math.max(1, Math.round(interval * 0.05));
  const delta = Math.floor(Math.random() * (spread * 2 + 1)) - spread;
  return Math.max(1, interval + delta);
}

function capIntervalForExam(interval: number, todayStr: string, examDate?: string): number {
  if (!examDate || !/^\d{4}-\d{2}-\d{2}$/.test(examDate)) return interval;
  const todayMs = parseLocalDate(todayStr).getTime();
  const examMs = parseLocalDate(examDate).getTime();
  const daysLeft = Math.floor((examMs - todayMs) / (1000 * 60 * 60 * 24));
  // Ignore past exam dates — never clamp intervals to 1 day after the exam is already over!
  if (daysLeft < 0) return interval;
  if (daysLeft <= 1) return Math.min(interval, 1);
  // Guarantee at least one final review pass ~1-2 days before exam
  const maxAllowed = Math.max(1, Math.floor(daysLeft * 0.72));
  return Math.min(interval, maxAllowed);
}

/**
 * Full FSRS-5 Spaced Repetition Scheduler (drop-in upgrade over SM-2).
 * Seamlessly migrates existing SM-2 cards (deriving initial S & D from interval & easeFactor).
 */
export function calculateFSRS(
  card: Flashcard,
  rating: SM2Rating,
  todayStr = getLocalToday(),
  options: FSRSOptions = {}
): Flashcard {
  const g = RATING_NUM[rating];
  const targetRetention = options.targetRetention ?? 0.9;
  const isNew =
    card.fsrsState === 'new' ||
    ((!card.stability || card.stability <= 0) && (card.repetitions || 0) === 0);

  let S = card.stability && card.stability > 0 ? card.stability : Math.max(0.5, card.interval || 0);
  let D =
    typeof card.difficulty === 'number' && card.difficulty >= 1
      ? card.difficulty
      : clampDifficulty(10 - ((card.easeFactor || 2.5) - 1.3) * 4.5);
  let lapses = card.lapses || 0;
  let repetitions = card.repetitions || 0;
  let fsrsState: NonNullable<Flashcard['fsrsState']> = card.fsrsState || (isNew ? 'new' : 'review');
  let interval = 0;

  if (isNew) {
    S = initStability(g);
    D = initDifficulty(g);
    if (rating === 'again') {
      lapses += 1;
      repetitions = 0;
      interval = 0; // <10m re-queue in session
      fsrsState = 'learning';
    } else if (rating === 'hard') {
      // Distinct from Good: Hard on new card = 1d, Good = 3d, Easy = 5-15d (eliminates SM-2 Hard==Good collision!)
      repetitions = 1;
      interval = 1;
      fsrsState = 'learning';
    } else if (rating === 'good') {
      repetitions = 1;
      interval = Math.max(2, nextIntervalFromStability(S, targetRetention));
      fsrsState = 'review';
    } else {
      repetitions = 2;
      interval = Math.max(4, nextIntervalFromStability(S, targetRetention));
      fsrsState = 'review';
    }
  } else {
    const nowMs = todayStr === getLocalToday() ? Date.now() : parseLocalDate(todayStr).getTime();
    const elapsedDays = card.lastReviewedAt
      ? Math.max(0, (nowMs - card.lastReviewedAt) / (1000 * 60 * 60 * 24))
      : Math.max(1, card.interval || 1);
    const isSameDay = elapsedDays < 1;
    const r = getCardRetrievability(card, todayStr);
    D = nextDifficulty(D, g);

    if (rating === 'again') {
      S = isSameDay ? stabilityShortTerm(S, 1) : stabilityAfterForget(D, S, r);
      lapses += 1;
      repetitions = 0;
      interval = 0;
      fsrsState = 'relearning';
    } else {
      S = isSameDay ? stabilityShortTerm(S, g) : stabilityAfterRecall(D, S, r, g as 2 | 3 | 4);
      repetitions += 1;
      let rawInterval = nextIntervalFromStability(S, targetRetention);
      const prevInterval = card.interval || 0;
      if (prevInterval === 0) {
        // Relearning / same-day graduation: Good graduates to 1d (not jumping straight to 2d!), Easy to >=2d
        if (rating === 'hard') rawInterval = 1;
        else if (rating === 'good') rawInterval = Math.max(1, Math.min(rawInterval, 2));
        else if (rating === 'easy') rawInterval = Math.max(2, rawInterval);
      } else {
        // Enforce clean ordering Hard < Good < Easy for multi-day review intervals
        if (rating === 'hard') {
          rawInterval = Math.max(1, Math.min(rawInterval, Math.max(1, Math.round(prevInterval * 1.25))));
        } else if (rating === 'good') {
          rawInterval = Math.max(prevInterval + 1, rawInterval);
        } else if (rating === 'easy') {
          rawInterval = Math.max(prevInterval + 2, rawInterval);
        }
      }
      interval = rawInterval;
      fsrsState = 'review';
    }
  }

  if (interval > 0) {
    if (options.applyFuzz !== false) {
      interval = applyFuzzDays(interval);
    }
    interval = capIntervalForExam(interval, todayStr, options.examDate);
  }

  const nextReviewDate = interval > 0 ? addDaysToLocalDate(todayStr, interval) : todayStr;
  // Keep legacy easeFactor synchronized for backward compatibility
  const syncedEase = Number(Math.max(1.3, Math.min(3.2, 3.2 - ((D - 1) / 9) * 1.9)).toFixed(2));

  return {
    ...card,
    stability: Number(S.toFixed(3)),
    difficulty: D,
    lapses,
    fsrsState,
    easeFactor: syncedEase,
    interval,
    repetitions,
    nextReviewDate,
    lastReviewedAt: Date.now(),
  };
}

// Backward-compatible alias
export const calculateSM2 = calculateFSRS;

export function formatIntervalLabel(days: number, language: 'it' | 'en'): string {
  if (days <= 0) return '<10m';
  if (days === 1) return language === 'it' ? '1g' : '1d';
  if (days < 30) return language === 'it' ? `${days}g` : `${days}d`;
  const months = Math.round(days / 30);
  if (months < 12) return language === 'it' ? `${months} mesi` : `${months}mo`;
  const years = (days / 365).toFixed(1).replace(/\.0$/, '');
  return language === 'it' ? `${years}a` : `${years}y`;
}

export function previewSM2Intervals(
  card: Flashcard,
  language: 'it' | 'en',
  options: Omit<FSRSOptions, 'applyFuzz'> = {}
): Record<SM2Rating, string> {
  const ratings: SM2Rating[] = ['again', 'hard', 'good', 'easy'];
  const out = {} as Record<SM2Rating, string>;
  for (const r of ratings) {
    const next = calculateFSRS(card, r, getLocalToday(), { ...options, applyFuzz: false });
    out[r] = formatIntervalLabel(next.interval, language);
  }
  return out;
}

export const previewFSRSIntervals = previewSM2Intervals;

export function computeExamCountdownBudget(
  cards: Flashcard[],
  examDate?: string,
  todayStr = getLocalToday()
): { daysUntilExam: number; dailyBudget: number; unmasteredCount: number } | null {
  if (!examDate || !/^\d{4}-\d{2}-\d{2}$/.test(examDate)) return null;
  const days = Math.ceil(
    (parseLocalDate(examDate).getTime() - parseLocalDate(todayStr).getTime()) / (1000 * 60 * 60 * 24)
  );
  if (days < 0) return null;
  const unmasteredCount = cards.filter((c) => (c.repetitions || 0) < 2 || isCardDue(c, todayStr)).length;
  const safeDays = Math.max(1, days - 1);
  const dailyBudget = Math.max(1, Math.ceil(unmasteredCount / safeDays));
  return { daysUntilExam: days, dailyBudget, unmasteredCount };
}

/**
 * Computes TRUE retention rate (% of logged reviews rated Hard/Good/Easy vs Again).
 */
export function computeTrueRetention(cards: Flashcard[]): { pct: number; totalLogged: number; isTrueLog: boolean } {
  let total = 0;
  let passed = 0;
  for (const c of cards) {
    if (Array.isArray(c.reviewLog) && c.reviewLog.length > 0) {
      for (const entry of c.reviewLog) {
        total++;
        if (entry.rating !== 'again') passed++;
      }
    }
  }
  if (total >= 3) {
    return { pct: Math.round((passed / total) * 100), totalLogged: total, isTrueLog: true };
  }
  // Graceful fallback heuristic for legacy cards reviewed prior to FSRS-5 reviewLog
  const reviewed = cards.filter((c) => c.lastReviewedAt || (c.reviewDates?.length || 0) > 0);
  if (reviewed.length === 0) return { pct: 0, totalLogged: 0, isTrueLog: false };
  const avgEase = reviewed.reduce((acc, c) => acc + (Number(c.easeFactor) || 2.5), 0) / reviewed.length;
  const masteredRatio = reviewed.filter((c) => (c.repetitions || 0) >= 2).length / reviewed.length;
  const easeNorm = Math.max(0, Math.min(1, (avgEase - 1.3) / 1.4));
  return {
    pct: Math.round(Math.min(100, easeNorm * 65 + masteredRatio * 35)),
    totalLogged: reviewed.length,
    isTrueLog: false,
  };
}

// --- Balanced-brace Cloze Deletion Parser ({{c1::hidden answer[::hint]}}) ---
// Supports STEM syntax inside answers: C++ `std::vector<int>`, Python `x: int`, LaTeX `\frac{a}{b}`, `{ return 0; }`.
interface ClozeMatch {
  start: number;
  end: number;
  answer: string;
  hint?: string;
}

function scanClozeTokens(text: string): ClozeMatch[] {
  const input = text || '';
  const matches: ClozeMatch[] = [];
  const openerRe = /\{\{c\d+::/gi;
  let m: RegExpExecArray | null;

  while ((m = openerRe.exec(input)) !== null) {
    const start = m.index;
    const contentStart = start + m[0].length;
    let depth = 0;
    let closeIdx = -1;

    for (let i = contentStart; i < input.length - 1; i++) {
      if (input[i] === '{') {
        depth++;
      } else if (input[i] === '}') {
        if (depth === 0 && input[i + 1] === '}') {
          closeIdx = i;
          break;
        }
        if (depth > 0) depth--;
      }
    }

    if (closeIdx === -1) continue;
    const inner = input.slice(contentStart, closeIdx);
    // Split optional hint ONLY on top-level `::` (outside nested `{...}` and after C++ `std::` only if unambiguous — last top-level `::` when preceded by space or when answer has no C++ identifier after it)
    let splitIdx = -1;
    let innerDepth = 0;
    for (let i = 0; i < inner.length - 1; i++) {
      if (inner[i] === '{') innerDepth++;
      else if (inner[i] === '}' && innerDepth > 0) innerDepth--;
      else if (innerDepth === 0 && inner[i] === ':' && inner[i + 1] === ':') {
        // Distinguish C++ scope resolution `std::vector` (word::word without spaces) from Anki `answer::hint`
        const before = inner[i - 1] || '';
        const after = inner[i + 2] || '';
        const looksLikeScopeOp = /[A-Za-z0-9_>]/.test(before) && /[A-Za-z_~]/.test(after) && !/\s/.test(inner.slice(Math.max(0, i - 12), i));
        if (!looksLikeScopeOp) {
          splitIdx = i;
          break;
        }
      }
    }

    const answer = (splitIdx >= 0 ? inner.slice(0, splitIdx) : inner).trim();
    const hint = splitIdx >= 0 ? inner.slice(splitIdx + 2).trim() : undefined;
    if (answer) {
      matches.push({ start, end: closeIdx + 2, answer, hint: hint || undefined });
    }
    openerRe.lastIndex = closeIdx + 2;
  }

  return matches;
}

export function hasClozeSyntax(text: string): boolean {
  return scanClozeTokens(text).length > 0;
}

export function extractClozeAnswers(text: string): string[] {
  return scanClozeTokens(text).map((m) => m.answer);
}

export function renderClozeFront(text: string): string {
  const input = text || '';
  const tokens = scanClozeTokens(input);
  if (tokens.length === 0) return input;
  let out = '';
  let cursor = 0;
  for (const tok of tokens) {
    out += input.slice(cursor, tok.start);
    out += tok.hint ? `**[... ${tok.hint} ...]**` : '**[ ______ ]**';
    cursor = tok.end;
  }
  out += input.slice(cursor);
  return out;
}

export function renderClozeRevealed(text: string): string {
  const input = text || '';
  const tokens = scanClozeTokens(input);
  if (tokens.length === 0) return input;
  let out = '';
  let cursor = 0;
  for (const tok of tokens) {
    out += input.slice(cursor, tok.start);
    out += `**${tok.answer}**`;
    cursor = tok.end;
  }
  out += input.slice(cursor);
  return out;
}

// --- RFC 4180 + Anki CSV Import / Export (with UTF-8 BOM & quote-aware delimiter detection) ---

function escapeCSVField(value: string): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportCardsToCSV(cards: { front: string; back: string }[]): string {
  const header = 'Front,Back';
  const rows = cards.map((c) => `${escapeCSVField(c.front)},${escapeCSVField(c.back)}`);
  // Prepend UTF-8 BOM (\uFEFF) so Excel & Anki preserve Italian accents (è, à, ò, ù) cleanly!
  return '\uFEFF' + [header, ...rows].join('\r\n');
}

function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/)[0] || '';
  let inQuotes = false;
  let tabs = 0, semis = 0, commas = 0;
  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes) {
      if (ch === '\t') tabs++;
      else if (ch === ';') semis++;
      else if (ch === ',') commas++;
    }
  }
  if (tabs > commas && tabs >= semis) return '\t';
  if (semis > commas) return ';';
  return ',';
}

export function parseCSVToCards(csvText: string): { front: string; back: string }[] {
  const cleaned = csvText.replace(/^\uFEFF/, '').trim();
  if (!cleaned) return [];

  const delimiter = detectDelimiter(cleaned);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(field.trim());
        field = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(field.trim());
        rows.push(row);
        row = [];
        field = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(field.trim());
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }

  const cards: { front: string; back: string }[] = [];
  rows.forEach((cols, idx) => {
    if (cols.length < 2) return;
    const front = cols[0].trim();
    const back = cols[1].trim();
    if (!front || !back) return;
    if (
      idx === 0 &&
      ['front', 'fronte', 'question', 'domanda', 'term', 'termine'].includes(front.toLowerCase()) &&
      ['back', 'retro', 'answer', 'risposta', 'definition', 'definizione'].includes(back.toLowerCase())
    ) {
      return;
    }
    cards.push({ front, back });
  });

  return cards;
}
