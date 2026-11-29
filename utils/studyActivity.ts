import { FlashcardDeck, Session, Task, Test } from '../types';
import { normalizeDate } from './dateUtils';

export interface DailyStudyActivity {
  date: string;
  focusMins: number;
  focusSessions: number;
  flashcardsReviewed: number;
  simulatedExams: number;
  examMins: number;
  tasksCompleted: number;
  /** Weighted intensity score used for heatmap level (0..4) */
  score: number;
  /** Real active study minutes (Focus timer + Simulated exams + est. Flashcard active recall ~0.75 min/card) — never inflated by tasks */
  realStudyMins: number;
  level: 0 | 1 | 2 | 3 | 4;
}

function timestampToLocalDate(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function createEmptyDay(date: string): DailyStudyActivity {
  return {
    date,
    focusMins: 0,
    focusSessions: 0,
    flashcardsReviewed: 0,
    simulatedExams: 0,
    examMins: 0,
    tasksCompleted: 0,
    score: 0,
    realStudyMins: 0,
    level: 0,
  };
}

/**
 * Aggregates daily study consistency from:
 * 1. Completed Focus / Timer sessions (100% weight)
 * 2. Flashcard SM-2 reviews (active recall, no timer required)
 * 3. Simulated AI Exams (active recall testing, no timer required)
 * 4. Optional Completed Tasks (balanced compromise: lights up consistency up to max Level 2
 *    without inflating real study hours or allowing tasks alone to mimic a 3-hour study block)
 */
export function aggregateDailyStudyActivity(params: {
  sessions: Session[];
  decks: FlashcardDeck[];
  tests: Test[];
  tasks: Task[];
  includeTasks?: boolean;
}): Map<string, DailyStudyActivity> {
  const { sessions, decks, tests, tasks, includeTasks = true } = params;
  const map = new Map<string, DailyStudyActivity>();

  const getOrCreate = (rawDate?: string): DailyStudyActivity | null => {
    if (!rawDate || rawDate === 'null') return null;
    const date = normalizeDate(rawDate);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    let entry = map.get(date);
    if (!entry) {
      entry = createEmptyDay(date);
      map.set(date, entry);
    }
    return entry;
  };

  // 1. Focus / Timer Sessions
  for (const s of sessions) {
    if (!s.completed) continue;
    const entry = getOrCreate(s.date);
    if (!entry) continue;
    const mins = Math.max(1, Number(s.durationMinutes) || 0);
    entry.focusMins += mins;
    entry.focusSessions += 1;
  }

  // 2. Flashcards Reviewed (uses persistent reviewDates log, with backward-compatible fallback to lastReviewedAt)
  for (const deck of decks) {
    if (!Array.isArray(deck.cards)) continue;
    for (const card of deck.cards) {
      if (Array.isArray(card.reviewDates) && card.reviewDates.length > 0) {
        for (const revDate of card.reviewDates) {
          const entry = getOrCreate(revDate);
          if (entry) entry.flashcardsReviewed += 1;
        }
      } else if (typeof card.lastReviewedAt === 'number' && card.lastReviewedAt > 0) {
        const entry = getOrCreate(timestampToLocalDate(card.lastReviewedAt));
        if (entry) entry.flashcardsReviewed += 1;
      }
    }
  }

  // 3. Simulated Exams
  for (const exam of tests) {
    if (exam.type !== 'simulation') continue;
    const entry = getOrCreate(exam.date);
    if (!entry) continue;
    entry.simulatedExams += 1;
    entry.examMins += Math.max(5, Number(exam.durationMinutes) || 20);
  }

  // 4. Completed Tasks (always counted in metadata so tooltips stay accurate; score weighted if includeTasks)
  for (const task of tasks) {
    if (!task.completed) continue;
    const entry = getOrCreate(task.completedDate || task.date);
    if (!entry) continue;
    entry.tasksCompleted += 1;
  }

  // Compute final intensity score & heatmap level (0..4)
  for (const entry of map.values()) {
    // Active study score: 1 focus min = 1 pt, 1 flashcard = 2 pts, simulated exam = actual/estimated mins
    const activeScore =
      entry.focusMins +
      entry.flashcardsReviewed * 2 +
      entry.examMins;

    // Honest active study time: Focus timer + Simulated exams + ~45 sec (0.75 min) per reviewed flashcard. Tasks NEVER add fake study hours.
    entry.realStudyMins =
      entry.focusMins +
      entry.examMins +
      Math.round(entry.flashcardsReviewed * 0.75);

    if (includeTasks && entry.tasksCompleted > 0) {
      if (activeScore === 0) {
        // Balanced compromise: tasks alone keep consistency alive (Level 1 for 1-2 tasks, capped at Level 2 for 3+ tasks)
        entry.score = Math.min(55, entry.tasksCompleted * 18);
      } else {
        // Modest synergy bonus when pairing real active study with completed study tasks
        entry.score = activeScore + Math.min(30, entry.tasksCompleted * 10);
      }
    } else {
      entry.score = activeScore;
    }

    if (entry.score >= 180) entry.level = 4;
    else if (entry.score >= 90) entry.level = 3;
    else if (entry.score >= 45) entry.level = 2;
    else if (entry.score > 0) entry.level = 1;
    else entry.level = 0;
  }

  return map;
}
