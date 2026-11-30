
export interface Task {
  id: string;
  title: string;
  completed: boolean;
  date?: string; // YYYY-MM-DD
  completedDate?: string; // YYYY-MM-DD when marked completed
  projectId?: string;
  testId?: string; // Link study tasks directly to an Exam
  priority?: 'low' | 'medium' | 'high';
  order?: number; // For drag and drop positioning
  updatedAt?: number;
}

export interface SyllabusTopic {
  id: string;
  title: string;
  confidence: 'red' | 'amber' | 'green';
  lastReviewed?: string; // YYYY-MM-DD
  notes?: string;
}

export interface Test {
  id: string;
  title: string;
  date?: string; // YYYY-MM-DD (optional — omitted from calendar when unset)
  subject?: string;
  grade?: number; // Actual grade achieved
  cumLaude?: boolean; // 30 e Lode support
  maxScore?: number; // Default 30, can be 15, 24, 100 etc.
  cfu?: number; // University Credits (or weight), default 6
  readiness?: number; // 1-10 self-assessment of preparedness
  type?: 'real' | 'simulation'; // Distinguish real vs simulated exam
  durationMinutes?: number; // Actual elapsed duration for simulated exams
  completedAt?: number; // Exact completion timestamp for DNA chronotype & burnout analysis
  syllabus?: SyllabusTopic[]; // Retrospective Revision Timetable checklist
  updatedAt?: number;
}

export interface Project {
  id: string;
  title: string;
  deadline?: string; // YYYY-MM-DD (optional — omitted from calendar when unset)
  tasks: Task[];
  completed?: boolean; // Track if the project is archived/done
  description?: string; // Detailed notes
  updatedAt?: number;
}

export interface Session {
  id: string;
  testId?: string; // Linked to a test (Retrospective Revision)
  taskId?: string; // Linked to a specific task
  title: string;
  date: string; // Scheduled date
  completed: boolean;
  durationMinutes: number;
  timestamp?: number; // Exact time of completion for DNA analysis
  distractions?: string[]; // Parking Lot items captured during session
  primingQuestions?: string; // Saved priming questions / topic scope
  learningOutcome?: string; // Stored output from Feynman/Active Recall/Blurting methods
  updatedAt?: number;

  // Justin Sung's Visual Process Mapping Data
  preSession?: {
    when: string;
    method: string;
    why: string;
  };
  postSession?: {
    certainty: 'Definite' | 'Maybe' | 'Not sure' | 'Definitely not';
    efficiencyRating: number; // 1-10
  };
}

export interface Attachment {
  mimeType: string;
  data: string; // Base64 string (may be empty if stored in Vault)
  fileName?: string;
  vaultDocId?: string; // Reference to Knowledge Vault document
  geminiFileUri?: string; // Gemini Files API URI
}

export interface ChatSession {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  clearedAt?: number; // Tombstone timestamp so cleared chats don't resurrect on sync merge
  lastInteractionId?: string; // Stateful Gemini Interactions API thread ID
  linkedVaultIds?: string[]; // Knowledge Vault PDFs pinned to this chat
}

export interface ChatMessage {
  role: 'user' | 'model';
  text: string;
  timestamp: number;
  attachments?: Attachment[];
  sessionId?: string;
}

export interface StudyDNA {
  chronotype: 'Morning Lark' | 'Night Owl' | 'Afternoon Power' | 'Flexible' | 'Undetermined';
  averageSessionDuration: number;
  learningStyle: 'Active Recall' | 'Exam Strategist' | 'Deep Focus' | 'Multimodal' | 'Mixed';
  burnoutRisk: 'Low' | 'Moderate' | 'High' | 'Critical';
  burnoutScore?: number; // 0-100 smooth cognitive load percentage
  todayLoadMinutes?: number; // effective cognitive load units today
  fatigueDays?: number; // consecutive heavy days contributing to burnout
  memoryHealth: number; // 0-100%
  // Computed metrics for Radar Chart (0-100)
  metrics: {
    attention: number;
    memory: number;
    energy: number;
    consistency: number;
    efficiency: number;
  };
}

export type Stats = {
  focusScore: number;
  disciplineScore: number;
  efficiencyScore: number;
  dedicationScore: number;
  totalStudyMinutes: number;
  averageGrade: number; // Weighted Average / 30 scaled
  streak: number;
  dna: StudyDNA;
};

// Gamification & Auth Types
export interface Badge {
  id: string;
  name: string;
  description: string;
  icon: string; // Lucide icon name or emoji
  unlockedAt?: string;
  secret?: boolean; // For easter eggs
}

export interface User {
  id: string;
  name: string;
  email: string;
  avatar?: string;
  xp: number;
  level: number;
  badges: Badge[];
}

// Global App State Types
export interface TimerState {
  isActive: boolean;
  timeLeft: number; // seconds
  plannedDurationSeconds?: number; // tracks original + "+5m" extensions for accurate progress & logging
  elapsedSeconds?: number; // true focused seconds tracked
  cycleCount?: number; // Pomodoro cycle counter (1..4)
  activeTaskId?: string | null;
  activeTestId?: string | null;
  isVisible: boolean;
  mode: 'focus' | 'shortBreak' | 'longBreak';
  endTime?: number; // Timestamp for drift-proof calculation
}

export type AccentColor = 'violet' | 'emerald' | 'blue' | 'amber' | 'rose';
export type AppTheme = 'dark' | 'light' | 'system' | 'oled' | 'sepia';
export type FontScale = 'compact' | 'normal' | 'large';
export type FontFamilyPref = 'default' | 'hyperlegible';
export type GradingScale = '30' | '100' | '4';
export type ConfidenceLevel = 'low' | 'medium' | 'high';

export interface OcclusionMask {
  id: string;
  x: number; // percentage 0..100
  y: number; // percentage 0..100
  w: number; // percentage 0..100
  h: number; // percentage 0..100
  label?: string;
}

export interface FlashcardReviewEntry {
  date: string; // YYYY-MM-DD
  rating: 'again' | 'hard' | 'good' | 'easy';
  confidence?: ConfidenceLevel;
  ts: number;
}

export interface Flashcard {
  id: string;
  front: string;
  back: string;
  // Legacy SM-2 + FSRS-5 fields (backward compatible)
  easeFactor: number;
  interval: number;
  repetitions: number;
  nextReviewDate: string; // YYYY-MM-DD
  lastReviewedAt?: number;
  reviewDates?: string[]; // YYYY-MM-DD history for heatmap
  // FSRS-5 Core State
  stability?: number; // S (days until 90% retrievability)
  difficulty?: number; // D (1..10)
  lapses?: number; // Failed review counter (for Leech detection)
  fsrsState?: 'new' | 'learning' | 'review' | 'relearning';
  // Rich Card Types
  cardType?: 'basic' | 'cloze' | 'occlusion';
  imageData?: string; // Data URL or Vault reference for Image Occlusion
  occlusionMasks?: OcclusionMask[];
  // Detailed review log for true retention & metacognitive calibration
  reviewLog?: FlashcardReviewEntry[];
  updatedAt?: number; // Content-edit timestamp for conflict-safe multi-device sync
}

export interface FlashcardDeck {
  id: string;
  title: string;
  subject?: string;
  testId?: string;
  vaultDocIds?: string[]; // Linked Knowledge Vault documents
  cards: Flashcard[];
  createdAt: number;
  updatedAt: number;
}

export interface VaultDocument {
  id: string;
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  subject?: string;
  testId?: string;
  createdAt: number;
  updatedAt: number;
  geminiFileUri?: string;
  geminiFileExpiresAt?: number;
  cloudBlobPath?: string; // Cloud object storage path (Supabase Storage / server Vault store) for cross-device persistence
  textPreview?: string;
}

export interface QuizAttempt {
  id: string;
  date: string; // YYYY-MM-DD
  timestamp: number;
  title: string;
  subject?: string;
  testId?: string;
  mode: 'written' | 'oral';
  score: number; // 0-30
  maxScore: number;
  durationMinutes: number;
  questionsCount: number;
  missedTopics: string[];
  overallFeedback: string;
  questions?: QuizQuestion[];
  evaluation?: QuizEvaluation;
}

export interface CalibrationEntry {
  id: string;
  ts: number;
  date: string;
  source: 'flashcard' | 'quiz';
  confidence: ConfidenceLevel;
  wasCorrect: boolean;
}

export interface SyncTombstone {
  entity: 'task' | 'test' | 'project' | 'session' | 'deck' | 'card' | 'chat_session' | 'vault_doc' | 'quiz_attempt';
  id: string;
  deletedAt: number;
}

export interface CustomSoundMix {
  id: string;
  name: string;
  sounds: Partial<Record<SoundType, number>>;
}

export interface SavedHypotheticalExam {
  id: string;
  label: string;
  grade: number;
  cumLaude: boolean;
  cfu: number;
}

export interface AppSettings {
  theme: AppTheme;
  accentColor?: AccentColor;
  language: 'en' | 'it';
  notifications: boolean;
  timerChimeEnabled?: boolean;
  dailyFlashcardReminder?: boolean;
  // Typography & Comfort
  fontScale?: FontScale;
  fontFamily?: FontFamilyPref;
  // Timer Settings
  focusDuration: number; // minutes
  shortBreakDuration: number; // minutes
  longBreakDuration: number; // minutes
  autoStartBreak?: boolean;
  autoStartFocus?: boolean;
  autoPlaySoundInFocus?: boolean;
  // Academic / Simulator Settings
  targetCfu?: number;
  gradingScale?: GradingScale;
  targetRetention?: number; // FSRS target retention (0.80..0.97, default 0.90)
  savedSimExams?: SavedHypotheticalExam[];
  thesisBonus?: number;
  // SoundScapes Pro
  customSoundMixes?: CustomSoundMix[];
}

export interface PageDrafts {
  brainstormInput: string;
  chatInput: string;
  cardStudyCards: { front: string; back: string }[];
}

export type SoundType =
  | 'people' | 'rainWindow' | 'city' | 'night' | 'forest'
  | 'crickets' | 'birds' | 'brown' | 'softRain' | 'underwater'
  | 'shower' | 'fire' | 'space' | 'waves' | 'electric'
  | 'whiteNoise' | 'pinkNoise' | 'binauralAlpha' | 'binauralBeta';

// Quiz Types
export type WrittenExamMode = 'standard' | 'clone_exam';
export type ExamDifficulty = 'easier' | 'same' | 'harder';

export interface QuizQuestion {
  id: number;
  type: 'multiple_choice' | 'open_ended';
  section?: string; // e.g., "Esercizio 1 — Sincronizzazione (Monitor)"
  points?: number; // Point weight (e.g., out of 30)
  question: string;
  options?: string[]; // Only for MC
  starterCode?: string; // Optional code skeleton / function signature for CS/coding exercises
  isCoding?: boolean; // Enables code editor styling & Tab indentation
}

export interface QuizEvaluation {
  score: number; // 0-30
  overallFeedback: string;
  corrections: {
    questionId: number;
    isCorrect: boolean;
    pointsEarned?: number;
    maxPoints?: number;
    feedback: string;
    correctAnswer?: string;
    topic?: string;
  }[];
}
