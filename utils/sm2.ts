import { Flashcard } from '../types';
import { addDaysToLocalDate, getLocalToday } from './dateUtils';

export type SM2Rating = 'again' | 'hard' | 'good' | 'easy';

export function createFlashcard(id: string, front: string, back: string, todayStr = getLocalToday()): Flashcard {
  return {
    id,
    front: front.trim(),
    back: back.trim(),
    easeFactor: 2.5,
    interval: 0,
    repetitions: 0,
    nextReviewDate: todayStr,
  };
}

export function isCardDue(card: Flashcard, todayStr = getLocalToday()): boolean {
  if (!card.nextReviewDate) return true;
  return card.nextReviewDate <= todayStr;
}

export function calculateSM2(
  card: Flashcard,
  rating: SM2Rating,
  todayStr = getLocalToday()
): Flashcard {
  const prevEF = Number.isFinite(card.easeFactor) ? card.easeFactor : 2.5;
  const prevInterval = Number.isFinite(card.interval) ? card.interval : 0;
  const prevReps = Number.isFinite(card.repetitions) ? card.repetitions : 0;

  let easeFactor = prevEF;
  let interval = prevInterval;
  let repetitions = prevReps;

  if (rating === 'again') {
    repetitions = 0;
    interval = 0;
    easeFactor = Math.max(1.3, Number((prevEF - 0.2).toFixed(2)));
  } else if (rating === 'hard') {
    repetitions = prevReps === 0 ? 1 : prevReps + 1;
    interval = prevReps === 0 ? 1 : Math.max(1, Math.round(prevInterval * 1.2));
    easeFactor = Math.max(1.3, Number((prevEF - 0.15).toFixed(2)));
  } else if (rating === 'good') {
    repetitions = prevReps + 1;
    if (prevReps === 0) interval = 1;
    else if (prevReps === 1) interval = 6;
    else interval = Math.max(1, Math.round(prevInterval * prevEF));
  } else {
    // easy
    repetitions = prevReps + 1;
    if (prevReps === 0) interval = 4;
    else if (prevReps === 1) interval = 8;
    else interval = Math.max(2, Math.round(prevInterval * prevEF * 1.3));
    easeFactor = Math.min(3.2, Number((prevEF + 0.15).toFixed(2)));
  }

  const nextReviewDate = interval > 0 ? addDaysToLocalDate(todayStr, interval) : todayStr;

  return {
    ...card,
    easeFactor,
    interval,
    repetitions,
    nextReviewDate,
    lastReviewedAt: Date.now(),
  };
}

export function formatIntervalLabel(days: number, language: 'it' | 'en'): string {
  if (days <= 0) return language === 'it' ? '<10m' : '<10m';
  if (days === 1) return language === 'it' ? '1g' : '1d';
  if (days < 30) return language === 'it' ? `${days}g` : `${days}d`;
  const months = Math.round(days / 30);
  if (months < 12) return language === 'it' ? `${months} mesi` : `${months}mo`;
  const years = (days / 365).toFixed(1).replace(/\.0$/, '');
  return language === 'it' ? `${years}a` : `${years}y`;
}

export function previewSM2Intervals(card: Flashcard, language: 'it' | 'en'): Record<SM2Rating, string> {
  const ratings: SM2Rating[] = ['again', 'hard', 'good', 'easy'];
  const out = {} as Record<SM2Rating, string>;
  for (const r of ratings) {
    const next = calculateSM2(card, r);
    out[r] = formatIntervalLabel(next.interval, language);
  }
  return out;
}

// --- RFC 4180 + Anki CSV Import / Export ---

function escapeCSVField(value: string): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportCardsToCSV(cards: { front: string; back: string }[]): string {
  const header = 'Front,Back';
  const rows = cards.map(c => `${escapeCSVField(c.front)},${escapeCSVField(c.back)}`);
  return [header, ...rows].join('\n');
}

function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/)[0] || '';
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  if (tabCount > commaCount && tabCount >= semiCount) return '\t';
  if (semiCount > commaCount) return ';';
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

  // Skip optional header row (Front,Back / Domanda,Risposta / Question,Answer)
  const startIdx =
    rows.length > 0 &&
    rows[0].length >= 2 &&
    /^(front|fronte|question|domanda|term)$/i.test(rows[0][0]) &&
    /^(back|retro|answer|risposta|definition)$/i.test(rows[0][1])
      ? 1
      : 0;

  const result: { front: string; back: string }[] = [];
  for (let i = startIdx; i < rows.length; i++) {
    const cols = rows[i];
    if (cols.length >= 2 && cols[0] && cols[1]) {
      result.push({ front: cols[0], back: cols[1] });
    }
  }
  return result;
}
