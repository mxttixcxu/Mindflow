
export interface Task {
  id: string;
  title: string;
  completed: boolean;
  date?: string; // YYYY-MM-DD
  completedDate?: string; // YYYY-MM-DD when marked completed
  projectId?: string;
  priority?: 'low' | 'medium' | 'high';
  order?: number; // For drag and drop positioning
}

export interface Test {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  subject?: string;
  grade?: number; // Actual grade achieved
  cumLaude?: boolean; // 30 e Lode support
  maxScore?: number; // Default 30, can be 15, 24, 100 etc.
  cfu?: number; // University Credits (or weight), default 6
  readiness?: number; // 1-10 self-assessment of preparedness
  type?: 'real' | 'simulation'; // New field to distinguish exam types
  durationMinutes?: number; // Actual elapsed duration for simulated exams
  completedAt?: number; // Exact completion timestamp for DNA chronotype & burnout analysis
}

export interface Project {
  id: string;
  title: string;
  deadline: string;
  tasks: Task[];
  completed?: boolean; // Track if the project is archived/done
  description?: string; // Detailed notes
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
  learningOutcome?: string; // Stored output from Feynman/Active Recall methods
  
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
  data: string; // Base64 string
  fileName?: string;
}

export interface ChatSession {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
}

export interface ChatMessage {
  role: 'user' | 'model';
  text: string;
  timestamp: number;
  attachments?: Attachment[];
  sessionId?: string; // New field to link to a session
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
  // New computed metrics for Radar Chart (0-100)
  metrics: {
    attention: number;
    memory: number;
    energy: number;
    consistency: number;
    efficiency: number;
  }
}

export type Stats = {
  focusScore: number;
  disciplineScore: number;
  efficiencyScore: number;
  dedicationScore: number;
  totalStudyMinutes: number; // Added field
  averageGrade: number; // New metric (Weighted Average / 30 scaled)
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
  isVisible: boolean;
  mode: 'focus' | 'shortBreak' | 'longBreak';
  endTime?: number; // Timestamp for drift-proof calculation
}

export type AccentColor = 'violet' | 'emerald' | 'blue' | 'amber' | 'rose';

export interface Flashcard {
  id: string;
  front: string;
  back: string;
  easeFactor: number;
  interval: number;
  repetitions: number;
  nextReviewDate: string; // YYYY-MM-DD
  lastReviewedAt?: number;
  reviewDates?: string[]; // YYYY-MM-DD history of reviews for consistency heatmap
}

export interface FlashcardDeck {
  id: string;
  title: string;
  subject?: string;
  testId?: string;
  cards: Flashcard[];
  createdAt: number;
  updatedAt: number;
}

export interface AppSettings {
  theme: 'dark' | 'light';
  accentColor?: AccentColor;
  language: 'en' | 'it';
  notifications: boolean;
  // Timer Settings
  focusDuration: number; // minutes
  shortBreakDuration: number; // minutes
  longBreakDuration: number; // minutes
  // Graduation target credits
  targetCfu?: number;
}

export interface PageDrafts {
  brainstormInput: string;
  chatInput: string;
  cardStudyCards: { front: string; back: string }[];
}

export type SoundType =
  | 'people' | 'rainWindow' | 'city' | 'night' | 'forest' 
  | 'crickets' | 'birds' | 'brown' | 'softRain' | 'underwater' 
  | 'shower' | 'fire' | 'space' | 'waves' | 'electric';

// Quiz Types
export interface QuizQuestion {
  id: number;
  type: 'multiple_choice' | 'open_ended';
  question: string;
  options?: string[]; // Only for MC
}

export interface QuizEvaluation {
  score: number; // 0-30
  overallFeedback: string;
  corrections: {
    questionId: number;
    isCorrect: boolean;
    feedback: string;
    correctAnswer?: string;
  }[];
}
