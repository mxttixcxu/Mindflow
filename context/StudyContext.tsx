import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode, useMemo, useRef } from 'react';
import { dbService } from '../services/DatabaseService';
import { syncService, countBundleItems, mergeUserBundles, applyUserSyncDelta } from '../services/SyncService';
import { useAuth } from './AuthContext';
import { translations } from '../utils/translations';
import { normalizeDate, addDaysToLocalDate } from '../utils/dateUtils';
import { SOUND_FILES, isSynthSound, playTimerChime } from '../utils/soundConfig';
import { soundEngine } from '../utils/audioEngine';
import { sendAppNotification } from '../utils/notifications';
import { calculateFSRS, isCardDue, getCardRetrievability, computeTrueRetention, SM2Rating } from '../utils/sm2';
import { computeWeightedGPA } from '../utils/gpa';
import { aggregateDailyStudyActivity } from '../utils/studyActivity';
import { idbSaveVaultBlob } from '../utils/indexedDb';
import {
  Task, Test, Project, Session, StudyDNA, Stats, AppSettings, PageDrafts,
  TimerState, ChatSession, ChatMessage, SoundType, Badge, FlashcardDeck, Flashcard,
  AccentColor, VaultDocument, QuizAttempt, CalibrationEntry, ConfidenceLevel, CustomSoundMix
} from '../types';

// Exported Utilities
export const generateId = () => Date.now().toString(36) + Math.random().toString(36).substring(2, 9);
export const getLocalDate = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const BADGE_ICONS: Record<string, string> = {
  newbie: '🌱',
  task_master: '✅',
  task_warrior: '⚔️',
  deep_diver: '🤿',
  focus_monk: '🧘',
  high_performer: '🚀',
  top_grade: '💯',
  streak_keeper: '🔥',
  planner_elite: '📅',
  project_manager: '📁',
  polymath: '🧠',
  visual_learner: '👁️',
  perfectionist: '💎',
  night_owl: '🦉',
  early_bird: '🐦',
  weekend_warrior: '🛡️',
  marathon_runner: '🏃',
  chrononaut: '⏳',
  iron_will: '⛓️',
  library_legend: '📚',
  data_hoarder: '💾',
  social_butterfly: '🦋',
  scholar_supreme: '👑',
  consistency_king: '🏰',
  scholar_apprentice: '📜',
  scholar_master: '🎓',
  task_titan: '🗿',
  project_ceo: '💼',
  exam_slayer: '🗡️',
  session_centurion: '🏛️',
  chatterbox: '💬',
  week_streak: '📅',
  month_streak: '🗓️',
  sunrise_chaser: '🌅',
  burnout_proof: '🛡️',
  efficiency_expert: '⚡',
  quick_fix: '🩹',
  deep_work_pro: '🌊',
  retro_king: '👑',
  future_planner: '🔮',
  early_adopter: '👶',
  clean_slate: '🧼',
  sound_engineer: '🎧',
  task_hoarder: '📦',
  minimalist: '🍃',
  weekend_warrior_plus: '🎖️',
  pomodoro_master: '🍅',
  feynman_grandmaster: '👨‍🏫',
  active_recall_god: '⚡',
  blurting_beast: '🗣️',
  grade_hunter: '🏹',
  project_finisher: '🏁',
  diversified: '🌈',
  night_shift: '🌙',
  lunch_break: '🍔',
  note_taker: '📝',
  diagram_artist: '🎨',
  flashcard_fanatic: '🃏',
  resilient: '🌵',
  centenarian: '💯',
  konami_code: '🎮',
  midnight_oil: '🕯️',
  click_spammer: '🖱️',
  binary_mind: '01',
  the_architect: '📐',
  ghost_protocol: '👻',
  architect: '🏗️',
  scholar_grandmaster: '🧙',
  completionist: '✅',
  echo_chamber: '📢',
  time_traveler: '⏳',
  doppelganger: '👯',
  risk_taker: '🎲',
  zen_master: '☯️'
};

const VALID_SOUNDS = new Set<string>([
  ...Object.keys(SOUND_FILES),
  'whiteNoise', 'pinkNoise', 'binauralAlpha', 'binauralBeta'
]);

const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  accentColor: 'violet',
  language: 'it',
  notifications: false,
  timerChimeEnabled: true,
  dailyFlashcardReminder: false,
  fontScale: 'normal',
  fontFamily: 'default',
  focusDuration: 25,
  shortBreakDuration: 5,
  longBreakDuration: 15,
  autoStartBreak: false,
  autoStartFocus: false,
  autoPlaySoundInFocus: false,
  targetCfu: 180,
  gradingScale: '30',
  targetRetention: 0.90,
  savedSimExams: [],
  thesisBonus: 4,
  customSoundMixes: [],
};

interface StudyContextType {
  // Data
  tasks: Task[];
  tests: Test[];
  projects: Project[];
  sessions: Session[];
  decks: FlashcardDeck[];
  vaultDocuments: VaultDocument[];
  quizAttempts: QuizAttempt[];
  calibrationLog: CalibrationEntry[];
  stats: Stats;

  // Task Actions
  addTasks: (tasks: Task[]) => void;
  addTask: (task: Task) => void;
  updateTaskTitle: (id: string, title: string) => void;
  updateTaskPriority: (id: string, priority: 'low' | 'medium' | 'high') => void;
  updateTaskDate: (id: string, date: string) => void;
  toggleTaskComplete: (id: string) => void;
  deleteTask: (id: string) => void;
  clearCompletedTasks: () => void;
  batchUpdateTasks: (updates: { id: string; changes: Partial<Task> }[]) => void;
  reorderTasks: (tasks: Task[]) => void;

  // Test & Project Actions
  addTests: (tests: Test[]) => void;
  addTest: (test: Test) => void;
  updateTest: (id: string, updates: Partial<Test>) => void;
  deleteTest: (id: string) => void;

  addProjects: (projects: Project[]) => void;
  addProject: (project: Project) => void;
  updateProject: (id: string, updates: Partial<Project>) => void;
  deleteProject: (id: string) => void;

  // Session Actions
  addSession: (session: Session) => void;
  updateSession: (id: string, updates: Partial<Session>) => void;
  deleteSession: (id: string) => void;

  // Flashcard Decks (FSRS-5)
  addDeck: (deck: FlashcardDeck) => void;
  updateDeck: (id: string, updates: Partial<FlashcardDeck>) => void;
  deleteDeck: (id: string) => void;
  addCardsToDeck: (deckId: string, cards: Flashcard[]) => void;
  updateCardInDeck: (deckId: string, cardId: string, updates: Partial<Flashcard>) => void;
  deleteCardFromDeck: (deckId: string, cardId: string) => void;
  reviewCardInDeck: (deckId: string, cardId: string, rating: SM2Rating, confidence?: ConfidenceLevel) => Flashcard | null;

  // Knowledge Vault
  addVaultDocument: (doc: VaultDocument, base64Data?: string) => Promise<void>;
  updateVaultDocument: (id: string, updates: Partial<VaultDocument>) => void;
  deleteVaultDocument: (id: string) => void;

  // Quiz History & Calibration
  addQuizAttempt: (attempt: QuizAttempt) => void;
  deleteQuizAttempt: (id: string) => void;
  recordCalibrationEntry: (entry: Omit<CalibrationEntry, 'id' | 'ts' | 'date'>) => void;

  // Focus Session
  isFocusSessionActive: boolean;
  toggleFocusSession: () => void;
  setFocusSessionActive: (active: boolean) => void;
  exitFocusSession: () => void;

  // Chat
  chatSessions: ChatSession[];
  currentChatSessionId: string | null;
  currentChatHistory: ChatMessage[];
  createNewChatSession: (title: string) => Promise<string>;
  selectChatSession: (id: string) => void;
  deleteChatSession: (id: string) => void;
  renameChatSession: (id: string, title: string) => void;
  updateChatSessionMeta: (id: string, updates: Partial<Pick<ChatSession, 'title' | 'lastInteractionId' | 'linkedVaultIds'>>) => void;
  addChatMessage: (message: ChatMessage) => void;
  clearChat: () => void;

  // Settings, Backup & Drafts
  settings: AppSettings;
  updateSettings: (newSettings: Partial<AppSettings>) => void;
  isSettingsOpen: boolean;
  setIsSettingsOpen: (v: boolean) => void;
  importDatabase: (sql: string) => boolean;
  exportJSON: () => string;
  importJSON: (json: string) => boolean;
  compressDatabase: () => { ok: boolean; removedItems: number };
  getStorageUsage: () => number;
  getFullStorageQuota: () => Promise<{ usedMB: number; quotaMB: number }>;
  drafts: PageDrafts;
  updateDraft: (key: keyof PageDrafts, value: any) => void;

  // Sounds (Web Audio Engine)
  isSoundMenuOpen: boolean;
  setIsSoundMenuOpen: (v: boolean) => void;
  currentSound: SoundType;
  setCurrentSound: (s: SoundType) => void;
  isSoundPlaying: boolean;
  setIsSoundPlaying: (v: boolean) => void;
  activeSounds: Partial<Record<SoundType, number>>;
  isMixMode: boolean;
  setIsMixMode: (v: boolean) => void;
  soundVolume: number;
  setSoundVolume: (v: number) => void;
  soundLoading: SoundType | null;
  soundError: string | null;
  soundTimerDuration: number | null;
  setSoundTimerDuration: (mins: number | null) => void;
  playSound: (sound: SoundType) => void;
  toggleSound: () => void;
  keepOnlySound: (sound: SoundType) => void;
  setLayerVolume: (sound: SoundType, vol: number) => void;
  applySoundPreset: (presetSounds: Partial<Record<SoundType, number>>) => void;
  saveCustomSoundMix: (name: string) => void;
  deleteCustomSoundMix: (id: string) => void;
  stopAudio: () => void;

  // Multi-device & Cloud Sync
  syncStatus: 'idle' | 'syncing' | 'synced' | 'error';
  syncBackend: 'supabase' | 'local-server' | 'offline';
  syncLanUrls: string[];
  syncServerOutdated: boolean;
  syncError: string | null;
  lastSyncedAt: number | null;
  syncNow: () => Promise<boolean>;

  // Gamification
  getAllBadges: () => Badge[];
  triggerEasterEgg: (id: string) => void;
  markBrainstormUsed: () => void;

  // Utils
  t: (key: string) => string;
}

interface TimerContextType {
  timer: TimerState;
  soundTimeLeft: number;
  setTimerVisibility: (v: boolean) => void;
  toggleTimer: () => void;
  pauseTimer: () => void;
  resetTimer: () => void;
  addMinutesToTimer: (minutes: number) => void;
  setTimerMode: (mode: 'focus' | 'shortBreak' | 'longBreak') => void;
  setActiveFocusTarget: (taskId?: string | null, testId?: string | null) => void;
}

const StudyContext = createContext<StudyContextType | undefined>(undefined);
const TimerContext = createContext<TimerContextType | undefined>(undefined);

export const StudyProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { user, updateUserStats, refreshUserFromDb, applySyncedUser } = useAuth();

  // --- DATA STATE ---
  const [tasks, setTasks] = useState<Task[]>([]);
  const [tests, setTests] = useState<Test[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [decks, setDecks] = useState<FlashcardDeck[]>([]);
  const [vaultDocuments, setVaultDocuments] = useState<VaultDocument[]>([]);
  const [quizAttempts, setQuizAttempts] = useState<QuizAttempt[]>([]);
  const [calibrationLog, setCalibrationLog] = useState<CalibrationEntry[]>([]);

  // --- SYNC STATE ---
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle');
  const [syncBackend, setSyncBackend] = useState<'supabase' | 'local-server' | 'offline'>('local-server');
  const [syncLanUrls, setSyncLanUrls] = useState<string[]>([]);
  const [syncServerOutdated, setSyncServerOutdated] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const syncDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isSyncingRef = useRef<boolean>(false);
  const userIdRef = useRef<string | null>(null);
  const userBadgesRef = useRef<Set<string>>(new Set());
  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS);
  const tasksRef = useRef<Task[]>([]);
  const testsRef = useRef<Test[]>([]);

  useEffect(() => {
    userBadgesRef.current = new Set((user?.badges || []).map(b => b.id));
  }, [user?.badges]);
  useEffect(() => { tasksRef.current = tasks; }, [tasks]);
  useEffect(() => { testsRef.current = tests; }, [tests]);

  const [isFocusSessionActive, setIsFocusSessionActive] = useState<boolean>(() => {
    try {
      return localStorage.getItem('mindflow_focus_session') === 'true';
    } catch {
      return false;
    }
  });

  const [chatSessions, setChatSessions] = useState<ChatSession[]>([]);
  const [currentChatSessionId, setCurrentChatSessionId] = useState<string | null>(null);
  const currentChatSessionIdRef = useRef<string | null>(null);
  const [currentChatHistory, setCurrentChatHistory] = useState<ChatMessage[]>([]);

  const [settings, setSettings] = useState<AppSettings>(() => {
    let savedAccent: AccentColor = 'violet';
    let savedLang: 'en' | 'it' = 'it';
    let savedTheme: AppSettings['theme'] = 'dark';
    let savedFontScale: AppSettings['fontScale'] = 'normal';
    let savedFontFamily: AppSettings['fontFamily'] = 'default';
    try {
      const a = localStorage.getItem('mindflow_accent') as AccentColor | null;
      if (a && ['violet', 'emerald', 'blue', 'amber', 'rose'].includes(a)) savedAccent = a;
      const l = localStorage.getItem('mindflow_lang');
      if (l === 'en' || l === 'it') savedLang = l;
      const th = localStorage.getItem('mindflow_theme') as AppSettings['theme'] | null;
      if (th && ['dark', 'light', 'system', 'oled', 'sepia'].includes(th)) savedTheme = th;
      const fs = localStorage.getItem('mindflow_font_scale') as AppSettings['fontScale'] | null;
      if (fs && ['compact', 'normal', 'large'].includes(fs)) savedFontScale = fs;
      const ff = localStorage.getItem('mindflow_font_family') as AppSettings['fontFamily'] | null;
      if (ff && ['default', 'hyperlegible'].includes(ff)) savedFontFamily = ff;
    } catch {}
    return {
      ...DEFAULT_SETTINGS,
      theme: savedTheme,
      accentColor: savedAccent,
      language: savedLang,
      fontScale: savedFontScale,
      fontFamily: savedFontFamily,
    };
  });
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const [drafts, setDrafts] = useState<PageDrafts>({ brainstormInput: '', chatInput: '', cardStudyCards: [] });

  const [timer, setTimer] = useState<TimerState>({
    isActive: false,
    timeLeft: 25 * 60,
    plannedDurationSeconds: 25 * 60,
    elapsedSeconds: 0,
    cycleCount: 1,
    activeTaskId: null,
    activeTestId: null,
    isVisible: false,
    mode: 'focus',
  });
  const timerRef = useRef<TimerState>(timer);
  useEffect(() => { timerRef.current = timer; }, [timer]);

  // --- CENTRALIZED WEB AUDIO ENGINE STATE ---
  const [isSoundMenuOpen, setIsSoundMenuOpen] = useState(false);
  const [currentSound, setCurrentSound] = useState<SoundType>(() => {
    try {
      const saved = localStorage.getItem('mindflow_current_sound') as SoundType | null;
      return saved && VALID_SOUNDS.has(saved) ? saved : 'rainWindow';
    } catch {
      return 'rainWindow';
    }
  });
  const [isSoundPlaying, setIsSoundPlaying] = useState(false);
  const [activeSounds, setActiveSounds] = useState<Partial<Record<SoundType, number>>>({});
  const [isMixMode, setIsMixMode] = useState(false);
  const [soundVolume, setSoundVolumeState] = useState<number>(() => {
    try {
      const saved = parseFloat(localStorage.getItem('mindflow_sound_volume') || '0.5');
      const val = Number.isFinite(saved) ? Math.max(0, Math.min(1, saved)) : 0.5;
      soundEngine.setMasterVolume(val);
      return val;
    } catch {
      return 0.5;
    }
  });
  const [soundLoading, setSoundLoading] = useState<SoundType | null>(null);
  const [soundError, setSoundError] = useState<string | null>(null);
  const [soundTimerDuration, setSoundTimerDurationState] = useState<number | null>(null);
  const [soundTimeLeft, setSoundTimeLeft] = useState<number>(0);

  const soundGenRef = useRef<number>(0);
  const soundVolumeRef = useRef<number>(soundVolume);
  const activeSoundsRef = useRef<Partial<Record<SoundType, number>>>(activeSounds);
  const currentSoundRef = useRef<SoundType>(currentSound);
  const isSoundPlayingRef = useRef<boolean>(isSoundPlaying);
  const isMixModeRef = useRef<boolean>(isMixMode);
  const soundSleepTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => { soundVolumeRef.current = soundVolume; }, [soundVolume]);
  useEffect(() => { activeSoundsRef.current = activeSounds; }, [activeSounds]);
  useEffect(() => { currentSoundRef.current = currentSound; }, [currentSound]);
  useEffect(() => { isSoundPlayingRef.current = isSoundPlaying; }, [isSoundPlaying]);
  useEffect(() => { isMixModeRef.current = isMixMode; }, [isMixMode]);

  const [now, setNow] = useState(Date.now());
  const [stats, setStats] = useState<Stats>({
    focusScore: 0, disciplineScore: 0, efficiencyScore: 0, dedicationScore: 0,
    totalStudyMinutes: 0, averageGrade: 0, streak: 0,
    dna: {
      chronotype: 'Undetermined', averageSessionDuration: 0, learningStyle: 'Mixed',
      burnoutRisk: 'Low', burnoutScore: 0, todayLoadMinutes: 0, fatigueDays: 0, memoryHealth: 100,
      metrics: { attention: 50, memory: 50, energy: 50, consistency: 50, efficiency: 50 }
    }
  });

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(interval);
  }, []);

  // --- WEB AUDIO ENGINE HELPERS (iOS-safe GainNodes + 0 KB synth) ---
  const awardSoundBadgeOnce = useCallback(() => {
    if (!userIdRef.current) return;
    if (!userBadgesRef.current.has('sound_engineer')) {
      updateUserStats(15, ['sound_engineer']);
    }
  }, [updateUserStats]);

  const stopAllAudioElements = useCallback(() => {
    soundGenRef.current += 1;
    soundEngine.stopAll();
  }, []);

  const stopAudio = useCallback(() => {
    stopAllAudioElements();
    setIsSoundPlaying(false);
    setSoundLoading(null);
    setSoundTimerDurationState(null);
    setSoundTimeLeft(0);
    setSoundError(null);
  }, [stopAllAudioElements]);

  const setSoundTimerDuration = useCallback((mins: number | null) => {
    setSoundTimerDurationState(mins);
    setSoundTimeLeft(mins ? mins * 60 : 0);
  }, []);

  const startSingleTrack = useCallback(async (sound: SoundType, layerVol: number, generation: number): Promise<boolean> => {
    if (!isSynthSound(sound)) {
      setSoundLoading(sound);
    }
    try {
      soundEngine.setMasterVolume(soundVolumeRef.current);
      const ok = await soundEngine.startTrack(sound, layerVol);
      if (soundGenRef.current !== generation) {
        soundEngine.stopTrack(sound);
        return false;
      }
      setSoundLoading(prev => (prev === sound ? null : prev));
      if (!ok) {
        setSoundError(sound);
        return false;
      }
      setSoundError(null);
      return true;
    } catch (err) {
      if (soundGenRef.current !== generation) return false;
      setSoundLoading(prev => (prev === sound ? null : prev));
      console.error('Audio playback error:', sound, err);
      setSoundError(sound);
      return false;
    }
  }, []);

  const setSoundVolume = useCallback((v: number) => {
    const clamped = Math.max(0, Math.min(1, v));
    setSoundVolumeState(clamped);
    soundVolumeRef.current = clamped;
    try { localStorage.setItem('mindflow_sound_volume', String(clamped)); } catch {}
    soundEngine.setMasterVolume(clamped);
  }, []);

  const setLayerVolume = useCallback((sound: SoundType, vol: number) => {
    const clamped = Math.max(0.05, Math.min(1, vol));
    setActiveSounds(prev => {
      if (prev[sound] === undefined) return prev;
      return { ...prev, [sound]: clamped };
    });
    soundEngine.setLayerVolume(sound, clamped);
  }, []);

  const playSound = useCallback((sound: SoundType) => {
    setSoundError(null);

    if (isMixModeRef.current) {
      const currentLayers = { ...activeSoundsRef.current };
      const isCurrentlyActive = currentLayers[sound] !== undefined && isSoundPlayingRef.current;

      if (isCurrentlyActive) {
        soundEngine.stopTrack(sound);
        delete currentLayers[sound];
        const remaining = Object.keys(currentLayers) as SoundType[];
        setActiveSounds(currentLayers);
        if (remaining.length === 0) {
          setIsSoundPlaying(false);
          setSoundLoading(null);
        } else if (currentSoundRef.current === sound) {
          setCurrentSound(remaining[0]);
        }
        return;
      }

      const existingKeys = Object.keys(currentLayers) as SoundType[];
      if (existingKeys.length >= 4 && currentLayers[sound] === undefined) {
        const oldest = existingKeys[0];
        soundEngine.stopTrack(oldest);
        delete currentLayers[oldest];
      }

      const layerVol = existingKeys.length === 0 ? 1 : 0.7;
      const nextLayers = { ...currentLayers, [sound]: layerVol };
      setCurrentSound(sound);
      try { localStorage.setItem('mindflow_current_sound', sound); } catch {}
      setActiveSounds(nextLayers);
      setIsSoundPlaying(true);

      const gen = soundGenRef.current;
      const toStart = isSoundPlayingRef.current
        ? [[sound, layerVol] as [SoundType, number]]
        : (Object.entries(nextLayers) as [SoundType, number][]);

      Promise.all(toStart.map(([s, lv]) => startSingleTrack(s, lv, gen))).then((results) => {
        if (soundGenRef.current !== gen) return;
        if (results.every(ok => !ok)) {
          setIsSoundPlaying(false);
        } else {
          awardSoundBadgeOnce();
        }
      });
      return;
    }

    // Single sound mode
    if (sound === currentSoundRef.current && isSoundPlayingRef.current) {
      stopAudio();
      return;
    }

    stopAllAudioElements();
    const gen = soundGenRef.current;

    setCurrentSound(sound);
    try { localStorage.setItem('mindflow_current_sound', sound); } catch {}
    setActiveSounds({ [sound]: 1 });
    setIsSoundPlaying(true);

    startSingleTrack(sound, 1, gen).then((ok) => {
      if (soundGenRef.current !== gen) return;
      if (!ok) {
        setIsSoundPlaying(false);
        setActiveSounds({});
      } else {
        awardSoundBadgeOnce();
      }
    });
  }, [startSingleTrack, stopAllAudioElements, stopAudio, awardSoundBadgeOnce]);

  const toggleSound = useCallback(() => {
    if (isSoundPlayingRef.current) {
      stopAllAudioElements();
      setIsSoundPlaying(false);
      setSoundLoading(null);
      return;
    }

    const layers = activeSoundsRef.current;
    const layerEntries = Object.entries(layers) as [SoundType, number][];

    if (layerEntries.length > 0 && isMixModeRef.current) {
      setSoundError(null);
      const gen = ++soundGenRef.current;
      setIsSoundPlaying(true);
      Promise.all(layerEntries.map(([s, lv]) => startSingleTrack(s, lv, gen))).then((results) => {
        if (soundGenRef.current !== gen) return;
        if (results.every(ok => !ok)) setIsSoundPlaying(false);
      });
    } else {
      playSound(currentSoundRef.current);
    }
  }, [playSound, startSingleTrack, stopAllAudioElements]);

  const applySoundPreset = useCallback((presetSounds: Partial<Record<SoundType, number>>) => {
    const entries = Object.entries(presetSounds) as [SoundType, number][];
    if (entries.length === 0) return;

    stopAllAudioElements();
    const gen = soundGenRef.current;

    setIsMixMode(true);
    isMixModeRef.current = true;
    setCurrentSound(entries[0][0]);
    try { localStorage.setItem('mindflow_current_sound', entries[0][0]); } catch {}
    setActiveSounds(presetSounds);
    setIsSoundPlaying(true);
    setSoundError(null);

    Promise.all(entries.map(([s, lv]) => startSingleTrack(s, lv, gen))).then((results) => {
      if (soundGenRef.current !== gen) return;
      if (results.every(ok => !ok)) {
        setIsSoundPlaying(false);
      } else {
        awardSoundBadgeOnce();
      }
    });
  }, [startSingleTrack, stopAllAudioElements, awardSoundBadgeOnce]);

  // Atomically disable Mix Mode while keeping a single chosen layer playing (no stale ref loop!)
  const keepOnlySound = useCallback((sound: SoundType) => {
    const existingKeys = Object.keys(activeSoundsRef.current) as SoundType[];
    existingKeys.forEach((k) => {
      if (k !== sound) soundEngine.stopTrack(k);
    });
    setIsMixMode(false);
    isMixModeRef.current = false;
    setCurrentSound(sound);
    try { localStorage.setItem('mindflow_current_sound', sound); } catch {}
    if (isSoundPlayingRef.current) {
      setActiveSounds({ [sound]: 1 });
      if (activeSoundsRef.current[sound] !== undefined) {
        soundEngine.setLayerVolume(sound, 1);
      } else {
        const gen = ++soundGenRef.current;
        startSingleTrack(sound, 1, gen).then((ok) => {
          if (soundGenRef.current !== gen) return;
          if (!ok) {
            setIsSoundPlaying(false);
            setActiveSounds({});
          }
        });
      }
    } else {
      setActiveSounds({ [sound]: 1 });
    }
  }, [startSingleTrack]);

  // Sound Sleep Timer: preserves remaining time on pause, never calls stopAudio inside setState updater
  useEffect(() => {
    if (soundSleepTimerRef.current) {
      clearInterval(soundSleepTimerRef.current);
      soundSleepTimerRef.current = null;
    }
    if (soundTimerDuration && isSoundPlaying) {
      soundSleepTimerRef.current = setInterval(() => {
        setSoundTimeLeft(prev => (prev > 0 ? prev - 1 : 0));
      }, 1000);
    }
    return () => {
      if (soundSleepTimerRef.current) {
        clearInterval(soundSleepTimerRef.current);
        soundSleepTimerRef.current = null;
      }
    };
  }, [soundTimerDuration, isSoundPlaying]);

  useEffect(() => {
    if (soundTimerDuration && isSoundPlaying && soundTimeLeft <= 0) {
      stopAudio();
    }
  }, [soundTimerDuration, isSoundPlaying, soundTimeLeft, stopAudio]);

  // Cleanup audio on provider unmount
  useEffect(() => {
    return () => {
      soundEngine.stopAll();
    };
  }, []);

  // --- LOAD DATA ON USER ID CHANGE ONLY (fixes XP/avatar change resetting paused timers!) ---
  const activeUserId = user?.id || null;
  useEffect(() => {
    userIdRef.current = activeUserId;
    if (activeUserId) {
      setTasks(dbService.getTasks(activeUserId));
      setTests(dbService.getTests(activeUserId));
      setProjects(dbService.getProjects(activeUserId));
      setSessions(dbService.getSessions(activeUserId));
      setDecks(dbService.getFlashcardDecks(activeUserId));
      setChatSessions(dbService.getChatSessions(activeUserId));
      setVaultDocuments(dbService.getVaultDocuments(activeUserId));
      setQuizAttempts(dbService.getQuizAttempts(activeUserId));
      setCalibrationLog(dbService.getCalibrationLog(activeUserId));

      const savedSettings = localStorage.getItem(`settings_${activeUserId}`);
      if (savedSettings) {
        try {
          const parsed = JSON.parse(savedSettings);
          const mergedSettings: AppSettings = { ...DEFAULT_SETTINGS, ...parsed };
          setSettings(mergedSettings);
          settingsRef.current = mergedSettings;
          setTimer(prev => prev.isActive ? prev : {
            ...prev,
            timeLeft: (mergedSettings.focusDuration || 25) * 60,
            plannedDurationSeconds: (mergedSettings.focusDuration || 25) * 60,
          });
        } catch {}
      }
    } else {
      setTasks([]);
      setTests([]);
      setProjects([]);
      setSessions([]);
      setDecks([]);
      setChatSessions([]);
      setVaultDocuments([]);
      setQuizAttempts([]);
      setCalibrationLog([]);
      stopAudio();
      setIsSoundMenuOpen(false);
    }
  }, [activeUserId, stopAudio]);

  // --- THEME, VISUAL COMFORT & DYNAMIC <meta name="theme-color"> ---
  useEffect(() => {
    const applyTheme = () => {
      const pref = settings.theme || 'dark';
      const prefersDark = typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
      const effective = pref === 'system' ? (prefersDark ? 'dark' : 'light') : pref;

      document.body.classList.remove('light-mode', 'oled-mode', 'sepia-mode');
      let themeColor = '#0b0b0b';
      let appleStatusBar = 'black-translucent';
      if (effective === 'light') {
        document.body.classList.add('light-mode');
        themeColor = '#f4f7fb';
        appleStatusBar = 'default';
      } else if (effective === 'oled') {
        document.body.classList.add('oled-mode');
        themeColor = '#000000';
      } else if (effective === 'sepia') {
        document.body.classList.add('sepia-mode');
        themeColor = '#f5efe0';
        appleStatusBar = 'default';
      }

      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', themeColor);
      const appleMeta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
      if (appleMeta) appleMeta.setAttribute('content', appleStatusBar);
      try { localStorage.setItem('mindflow_theme', pref); } catch {}
    };

    applyTheme();
    if (settings.theme === 'system' && typeof window !== 'undefined' && window.matchMedia) {
      const mql = window.matchMedia('(prefers-color-scheme: dark)');
      mql.addEventListener?.('change', applyTheme);
      return () => mql.removeEventListener?.('change', applyTheme);
    }
  }, [settings.theme]);

  useEffect(() => {
    const accent = settings.accentColor || 'violet';
    document.documentElement.setAttribute('data-accent', accent);
    try { localStorage.setItem('mindflow_accent', accent); } catch {}
  }, [settings.accentColor]);

  useEffect(() => {
    const scale = settings.fontScale || 'normal';
    const family = settings.fontFamily || 'default';
    document.documentElement.setAttribute('data-font-scale', scale);
    document.documentElement.setAttribute('data-font-family', family);
    try {
      localStorage.setItem('mindflow_font_scale', scale);
      localStorage.setItem('mindflow_font_family', family);
    } catch {}
  }, [settings.fontScale, settings.fontFamily]);

  useEffect(() => {
    const lang = settings.language || 'it';
    document.documentElement.lang = lang;
    try { localStorage.setItem('mindflow_lang', lang); } catch {}
  }, [settings.language]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  // --- MULTI-DEVICE & CLOUD SYNC ENGINE (Tombstones + Optimistic Conflict Resolution) ---
  const reloadLocalStateForUser = useCallback((userId: string) => {
    setTasks(dbService.getTasks(userId));
    setTests(dbService.getTests(userId));
    setProjects(dbService.getProjects(userId));
    setSessions(dbService.getSessions(userId));
    setDecks(dbService.getFlashcardDecks(userId));
    setChatSessions(dbService.getChatSessions(userId));
    setVaultDocuments(dbService.getVaultDocuments(userId));
    setQuizAttempts(dbService.getQuizAttempts(userId));
    setCalibrationLog(dbService.getCalibrationLog(userId));
    if (currentChatSessionIdRef.current) {
      setCurrentChatHistory(dbService.getChatHistory(userId, currentChatSessionIdRef.current));
    }
    const savedSettings = localStorage.getItem(`settings_${userId}`);
    if (savedSettings) {
      try {
        setSettings(prev => ({ ...prev, ...JSON.parse(savedSettings) }));
      } catch {}
    }
    refreshUserFromDb();
  }, [refreshUserFromDb]);

  const performSync = useCallback(async (mode: 'full' | 'poll' = 'full'): Promise<boolean> => {
    const uid = userIdRef.current;
    if (!uid) return false;
    if (isSyncingRef.current) return false;

    const userRec = dbService.getUserById(uid);
    if (!userRec) return false;

    isSyncingRef.current = true;
    if (mode === 'full') setSyncStatus('syncing');

    try {
      if (mode === 'full') {
        const info = await syncService.getServerSyncInfo();
        setSyncBackend(info.backend);
        setSyncLanUrls(info.lanUrls);
        setSyncServerOutdated(info.serverOutdated);
        if (info.serverOutdated && info.backend === 'offline') {
          setSyncStatus('error');
          setSyncError('Server sync non aggiornato');
          return false;
        }
      }

      const localTs = Number(localStorage.getItem(`mindflow_sync_ts_${uid}`) || '0');
      const localEditAt = Number(localStorage.getItem(`mindflow_local_edit_${uid}`) || '0');
      const hasLocalUnsyncedEdits = localEditAt > localTs;

      const sinceTs = mode === 'poll' && !hasLocalUnsyncedEdits && localTs > 0 ? localTs : undefined;
      const passwordHash = dbService.getUserPasswordHash(userRec);
      const remoteRes = await syncService.remoteAuth(userRec.email, passwordHash, sinceTs, {
        isHash: true,
        wantDelta: mode === 'poll' && localTs > 0 && !hasLocalUnsyncedEdits,
      });

      if (remoteRes.serverOutdated) {
        setSyncServerOutdated(true);
        setSyncBackend('offline');
        setSyncStatus('error');
        setSyncError('Endpoint sync non disponibile');
        return false;
      }
      setSyncServerOutdated(false);

      if (remoteRes.networkError) {
        setSyncStatus('error');
        setSyncError(remoteRes.error || 'Connessione al server non disponibile');
        return false;
      }

      if (remoteRes.found && !remoteRes.authorized) {
        setSyncStatus('error');
        setSyncError(remoteRes.error || 'Credenziali sync non valide');
        return false;
      }

      // Re-read localEditAt AFTER the async network call so concurrent edits during fetch are never clobbered
      const postFetchLocalEditAt = Number(localStorage.getItem(`mindflow_local_edit_${uid}`) || '0');
      const effectiveHasLocalEdits = postFetchLocalEditAt > localTs;

      if (remoteRes.found && remoteRes.authorized && remoteRes.unchanged && !effectiveHasLocalEdits) {
        setSyncStatus('synced');
        setSyncError(null);
        if (remoteRes.updatedAt) setLastSyncedAt(remoteRes.updatedAt);
        return true;
      }

      const localBundle = dbService.exportUserBundle(uid, settingsRef.current || undefined);
      if (!localBundle) {
        setSyncStatus('idle');
        return false;
      }

      const applyPulledBundle = (bundleToImport: typeof localBundle) => {
        const imported = dbService.importUserBundle(bundleToImport);
        const ts = bundleToImport.updatedAt || Date.now();
        localStorage.setItem(`mindflow_sync_ts_${imported.id}`, String(ts));
        // Only advance local_edit if nothing changed locally during the fetch
        const latestEdit = Number(localStorage.getItem(`mindflow_local_edit_${imported.id}`) || '0');
        if (latestEdit <= postFetchLocalEditAt) {
          localStorage.setItem(`mindflow_local_edit_${imported.id}`, String(ts));
        }
        if (imported.id !== uid) {
          userIdRef.current = imported.id;
          applySyncedUser(imported);
        }
        reloadLocalStateForUser(imported.id);
        setLastSyncedAt(ts);
        setSyncStatus('synced');
        setSyncError(null);
      };

      // Incremental delta fast-path on poll when server returned a compact delta
      if (remoteRes.found && remoteRes.authorized && remoteRes.delta) {
        const patched = applyUserSyncDelta(localBundle, remoteRes.delta);
        applyPulledBundle(patched);
        if (effectiveHasLocalEdits) {
          const freshLocal = dbService.exportUserBundle(userIdRef.current || uid, settingsRef.current || undefined);
          if (freshLocal) {
            const pushRes = await syncService.pushBundle(freshLocal, patched.updatedAt);
            if (pushRes.ok && pushRes.updatedAt) {
              localStorage.setItem(`mindflow_sync_ts_${freshLocal.user.id}`, String(pushRes.updatedAt));
              setLastSyncedAt(pushRes.updatedAt);
            }
          }
        }
        return true;
      }

      const pushLocal = async (
        bundleToPush: typeof localBundle,
        baseTs?: number,
        allowConflictRetry = true
      ): Promise<boolean> => {
        const editBeforePush = Number(localStorage.getItem(`mindflow_local_edit_${bundleToPush.user.id}`) || '0');
        const res = await syncService.pushBundle(bundleToPush, baseTs);
        setSyncBackend(res.target);
        if (res.serverOutdated) setSyncServerOutdated(true);

        if (res.conflict && res.remoteBundle && allowConflictRetry) {
          const merged = mergeUserBundles(bundleToPush, res.remoteBundle);
          applyPulledBundle(merged);
          return await pushLocal(merged, res.remoteBundle.updatedAt, false);
        }

        if (res.ok) {
          const ts = res.updatedAt || bundleToPush.updatedAt || Date.now();
          localStorage.setItem(`mindflow_sync_ts_${bundleToPush.user.id}`, String(ts));
          const latestEdit = Number(localStorage.getItem(`mindflow_local_edit_${bundleToPush.user.id}`) || '0');
          if (latestEdit <= editBeforePush) {
            localStorage.setItem(`mindflow_local_edit_${bundleToPush.user.id}`, String(ts));
          }
          setLastSyncedAt(ts);
          setSyncStatus('synced');
          setSyncError(null);
          return true;
        }
        setSyncStatus('error');
        setSyncError(res.error || 'Sincronizzazione fallita');
        return false;
      };

      if (!remoteRes.found) {
        return await pushLocal(localBundle);
      }

      if (!remoteRes.bundle) {
        setSyncStatus('synced');
        setSyncError(null);
        return true;
      }

      const remote = remoteRes.bundle;
      const localCount = countBundleItems(localBundle);
      const remoteCount = countBundleItems(remote);

      if (localTs === 0) {
        if (localCount === 0 && remoteCount > 0) {
          applyPulledBundle(remote);
          return true;
        }
        if (localCount > 0 && remoteCount === 0) {
          return await pushLocal(localBundle, remote.updatedAt);
        }
        if (localCount > 0 && remoteCount > 0) {
          const merged = mergeUserBundles(localBundle, remote);
          applyPulledBundle(merged);
          return await pushLocal(merged, remote.updatedAt);
        }
        if ((remote.updatedAt || 0) > (localBundle.updatedAt || 0)) {
          applyPulledBundle(remote);
          return true;
        }
        return await pushLocal(localBundle, remote.updatedAt);
      }

      const hasRemoteChanges = (remote.updatedAt || 0) > localTs;

      if (hasRemoteChanges && effectiveHasLocalEdits) {
        const merged = mergeUserBundles(localBundle, remote);
        applyPulledBundle(merged);
        return await pushLocal(merged, remote.updatedAt);
      }

      if (hasRemoteChanges) {
        applyPulledBundle(remote);
        return true;
      }

      if (effectiveHasLocalEdits || mode === 'full') {
        return await pushLocal(localBundle, localTs);
      }

      setSyncStatus('synced');
      setSyncError(null);
      return true;
    } catch (e: any) {
      setSyncStatus('error');
      setSyncError(e?.message || 'Errore di rete');
      return false;
    } finally {
      isSyncingRef.current = false;
    }
  }, [applySyncedUser, reloadLocalStateForUser]);

  const syncNow = useCallback(() => performSync('full'), [performSync]);

  const scheduleDebouncedPush = useCallback((targetUserId: string, isRetry = false) => {
    if (!isRetry) {
      const editTs = Date.now();
      try {
        localStorage.setItem(`mindflow_local_edit_${targetUserId}`, String(editTs));
      } catch {}
    }

    if (syncDebounceRef.current) clearTimeout(syncDebounceRef.current);
    syncDebounceRef.current = setTimeout(async () => {
      const uid = userIdRef.current;
      if (!uid) return;
      if (isSyncingRef.current) {
        scheduleDebouncedPush(uid, true);
        return;
      }
      isSyncingRef.current = true;
      try {
        const bundle = dbService.exportUserBundle(uid, settingsRef.current || undefined);
        if (!bundle) return;
        const baseTs = Number(localStorage.getItem(`mindflow_sync_ts_${uid}`) || '0');
        const editBeforePush = Number(localStorage.getItem(`mindflow_local_edit_${uid}`) || '0');
        setSyncStatus('syncing');
        const res = await syncService.pushBundle(bundle, baseTs > 0 ? baseTs : undefined);
        setSyncBackend(res.target);
        if (res.serverOutdated) setSyncServerOutdated(true);

        if (res.conflict && res.remoteBundle) {
          const merged = mergeUserBundles(bundle, res.remoteBundle);
          const imported = dbService.importUserBundle(merged);
          if (imported.id !== uid) {
            userIdRef.current = imported.id;
            applySyncedUser(imported);
          }
          reloadLocalStateForUser(imported.id);
          const retry = await syncService.pushBundle(merged, res.remoteBundle.updatedAt);
          if (retry.ok) {
            const ts = retry.updatedAt || merged.updatedAt;
            localStorage.setItem(`mindflow_sync_ts_${imported.id}`, String(ts));
            const latestEdit = Number(localStorage.getItem(`mindflow_local_edit_${imported.id}`) || '0');
            if (latestEdit <= editBeforePush) {
              localStorage.setItem(`mindflow_local_edit_${imported.id}`, String(ts));
            }
            setLastSyncedAt(ts);
            setSyncStatus('synced');
            setSyncError(null);
          } else {
            setSyncStatus('error');
            setSyncError(retry.error || 'Conflitto di sincronizzazione');
          }
          return;
        }

        if (res.ok) {
          const ts = res.updatedAt || bundle.updatedAt;
          localStorage.setItem(`mindflow_sync_ts_${uid}`, String(ts));
          const latestEdit = Number(localStorage.getItem(`mindflow_local_edit_${uid}`) || '0');
          if (latestEdit <= editBeforePush) {
            localStorage.setItem(`mindflow_local_edit_${uid}`, String(ts));
          }
          setLastSyncedAt(ts);
          setSyncStatus('synced');
          setSyncError(null);
        } else {
          setSyncStatus('error');
          setSyncError(res.error || 'Sincronizzazione fallita');
        }
      } finally {
        isSyncingRef.current = false;
      }
    }, 900);
  }, [applySyncedUser, reloadLocalStateForUser]);

  useEffect(() => {
    if (!activeUserId) return;
    userIdRef.current = activeUserId;

    performSync('full');

    const unsubscribe = dbService.onChange(() => {
      if (userIdRef.current) {
        scheduleDebouncedPush(userIdRef.current);
      }
    });

    const pollInterval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        performSync('poll');
      }
    }, 30000);

    const handleFocusPull = () => {
      if (document.visibilityState === 'visible') {
        performSync('poll');
      }
    };

    window.addEventListener('focus', handleFocusPull);
    window.addEventListener('online', handleFocusPull);
    document.addEventListener('visibilitychange', handleFocusPull);

    return () => {
      unsubscribe();
      clearInterval(pollInterval);
      if (syncDebounceRef.current) clearTimeout(syncDebounceRef.current);
      window.removeEventListener('focus', handleFocusPull);
      window.removeEventListener('online', handleFocusPull);
      document.removeEventListener('visibilitychange', handleFocusPull);
    };
  }, [activeUserId, performSync, scheduleDebouncedPush]);

  // --- DAILY FLASHCARD REMINDER ---
  useEffect(() => {
    if (!activeUserId || !settings.dailyFlashcardReminder || !settings.notifications) return;
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const today = getLocalDate();
    const key = `mindflow_fc_reminder_${activeUserId}`;
    if (localStorage.getItem(key) === today) return;

    const dueCount = decks.reduce((acc, d) => acc + d.cards.filter(c => isCardDue(c, today)).length, 0);
    if (dueCount > 0) {
      try {
        localStorage.setItem(key, today);
      } catch {}
      void sendAppNotification('MindFlow · Flashcards', {
        body: settings.language === 'it'
          ? `Hai ${dueCount} flashcard da ripassare oggi per mantenere la memoria al top!`
          : `You have ${dueCount} flashcards due today to keep your retention high!`,
        icon: '/icons/icon-192.png',
      });
    }
  }, [activeUserId, decks, settings.dailyFlashcardReminder, settings.notifications, settings.language]);

  // --- BROWSER TAB TITLE MINI-NOTIFICATION FOR GLOBAL TIMER ---
  useEffect(() => {
    if (!timer.isActive) {
      document.title = 'MindFlow';
      return;
    }
    const mins = Math.floor(timer.timeLeft / 60);
    const secs = timer.timeLeft % 60;
    const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    const prefix = timer.mode === 'focus' ? '⏱' : '☕';
    document.title = `${prefix} ${formatted} · MindFlow`;
    return () => {
      document.title = 'MindFlow';
    };
  }, [timer.isActive, timer.timeLeft, timer.mode]);

  // Sync Chat History
  useEffect(() => {
    if (activeUserId && currentChatSessionId) {
      setCurrentChatHistory(dbService.getChatHistory(activeUserId, currentChatSessionId));
      currentChatSessionIdRef.current = currentChatSessionId;
    } else {
      setCurrentChatHistory([]);
      currentChatSessionIdRef.current = null;
    }
  }, [currentChatSessionId, activeUserId]);

  // --- STATS CALCULATION & PASSIVE BADGES ---
  useEffect(() => {
    if (!user) return;

    const completedSessions = sessions.filter(s => s.completed);
    const totalSessions = completedSessions.length;
    const focusOnlyMinutes = completedSessions.reduce((acc, s) => acc + (Number(s.durationMinutes) || 0), 0);
    const lastSessionTs = completedSessions.length > 0 ? Math.max(...completedSessions.map(s => s.timestamp || 0)) : 0;

    const simulatedExams = tests.filter(t => t.type === 'simulation');
    const allCards = decks.flatMap(d => d.cards || []);
    const reviewedCards = allCards.filter(
      c => (Array.isArray(c.reviewDates) && c.reviewDates.length > 0) || Boolean(c.lastReviewedAt)
    );

    const activityMap = aggregateDailyStudyActivity({
      sessions,
      decks,
      tests,
      tasks,
      includeTasks: true
    });
    const today = getLocalDate();
    const yesterday = addDaysToLocalDate(today, -1);

    let totalFlashcardReviews = 0;
    let totalActiveStudyMinutes = 0;
    activityMap.forEach(entry => {
      totalFlashcardReviews += entry.flashcardsReviewed;
      totalActiveStudyMinutes += entry.realStudyMins;
    });
    const totalMinutes = Math.max(focusOnlyMinutes, totalActiveStudyMinutes);

    // Streak Calculation
    const uniqueDates = Array.from(activityMap.values())
      .filter(d => d.score > 0 && d.date <= today)
      .map(d => d.date)
      .sort();
    let streak = 0;

    const lastDate = uniqueDates[uniqueDates.length - 1];
    if (lastDate && (lastDate === today || lastDate === yesterday)) {
      streak = 1;
      for (let i = uniqueDates.length - 1; i > 0; i--) {
        const current = new Date(uniqueDates[i] as string);
        const prev = new Date(uniqueDates[i - 1] as string);
        const diffTime = Math.abs(current.getTime() - prev.getTime());
        const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));
        if (diffDays === 1) streak++;
        else break;
      }
    }

    // Dynamic Multi-Modal Burnout & Energy
    const todaySessions = completedSessions.filter(s => s.date === today);
    const sortedSessions = [...todaySessions].sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));

    let sessionLoad = 0;
    let lastEnd = 0;
    let lateNightStrain = 0;

    sortedSessions.forEach(s => {
      const duration = Number(s.durationMinutes) || 0;
      const finish = s.timestamp || 0;
      const start = finish - (duration * 60 * 1000);

      if (finish > 0) {
        const hr = new Date(finish).getHours();
        if (hr >= 23 || hr < 5) lateNightStrain = Math.max(lateNightStrain, 15);
      }

      if (lastEnd > 0 && start > lastEnd) {
        const gapMins = (start - lastEnd) / (1000 * 60);
        sessionLoad = Math.max(0, sessionLoad - gapMins * 1.15);
      }

      sessionLoad += Math.min(duration, 180);
      lastEnd = finish;
    });

    if (lastEnd > 0) {
      const gapSinceLast = Math.max(0, (now - lastEnd) / (1000 * 60));
      sessionLoad = Math.max(0, sessionLoad - gapSinceLast * 1.15);
    }

    const todayActivity = activityMap.get(today);
    let latestFlashcardTs = 0;
    let latestTodayFlashcardTs = 0;
    const startOfTodayTs = new Date(`${today}T00:00:00`).getTime();

    allCards.forEach(c => {
      if (c.lastReviewedAt && c.lastReviewedAt > latestFlashcardTs) latestFlashcardTs = c.lastReviewedAt;
      if (c.lastReviewedAt && c.lastReviewedAt >= startOfTodayTs && c.lastReviewedAt > latestTodayFlashcardTs) {
        latestTodayFlashcardTs = c.lastReviewedAt;
      }
    });

    if (latestTodayFlashcardTs > 0) {
      const hr = new Date(latestTodayFlashcardTs).getHours();
      if (hr >= 23 || hr < 5) lateNightStrain = Math.max(lateNightStrain, 12);
    }

    const todayFlashcards = todayActivity?.flashcardsReviewed || 0;
    const hoursSinceLastCardToday = latestTodayFlashcardTs > 0
      ? Math.max(0, (now - latestTodayFlashcardTs) / (1000 * 60 * 60))
      : 0;
    const flashcardLoad = todayFlashcards * 1.5 * Math.max(0.35, 1 - hoursSinceLastCardToday * 0.12);

    const todaySimExams = simulatedExams.filter(ex => ex.date === today);
    let latestExamTs = 0;
    todaySimExams.forEach(ex => {
      if (ex.completedAt && ex.completedAt > latestExamTs) latestExamTs = ex.completedAt;
    });
    if (latestExamTs > 0) {
      const hr = new Date(latestExamTs).getHours();
      if (hr >= 23 || hr < 5) lateNightStrain = Math.max(lateNightStrain, 15);
    }
    const hoursSinceLastExamToday = latestExamTs > 0
      ? Math.max(0, (now - latestExamTs) / (1000 * 60 * 60))
      : 0;
    const examLoad = (todayActivity?.examMins || 0) * 1.25 * Math.max(0.4, 1 - hoursSinceLastExamToday * 0.12);

    const taskFrictionLoad = Math.min(18, (todayActivity?.tasksCompleted || 0) * 3);
    const todayLoad = sessionLoad + flashcardLoad + examLoad + taskFrictionLoad;

    let heavyDaysLast7 = 0;
    let activeDaysLast7 = 0;
    for (let i = 0; i < 7; i++) {
      const dStr = addDaysToLocalDate(today, -i);
      const dAct = activityMap.get(dStr);
      if (dAct && dAct.score >= 60) activeDaysLast7++;
      if (dAct && (dAct.realStudyMins >= 150 || dAct.score >= 165)) heavyDaysLast7++;
    }
    const noRestWeekPenalty = activeDaysLast7 >= 7 && heavyDaysLast7 >= 2 ? 15 : 0;
    const multiDayFatigue = Math.min(55, (heavyDaysLast7 >= 3 ? (heavyDaysLast7 - 2) * 14 : 0) + noRestWeekPenalty);

    const effectiveLoad = Math.round(todayLoad + multiDayFatigue + lateNightStrain);
    const burnoutScore = Math.min(100, Math.round((effectiveLoad / 280) * 100));

    let burnoutRisk: StudyDNA['burnoutRisk'] = 'Low';
    if (burnoutScore >= 82) burnoutRisk = 'Critical';
    else if (burnoutScore >= 60) burnoutRisk = 'High';
    else if (burnoutScore >= 35) burnoutRisk = 'Moderate';

    let computedEnergy = Math.round(100 - (burnoutScore * 0.72) + Math.min(12, streak * 1.5));
    computedEnergy = Math.max(10, Math.min(100, computedEnergy));

    // Memory Health: backed by true average FSRS-5 Retrievability when reviewed cards exist!
    const latestAnyExamTs = simulatedExams.reduce((mx, ex) => Math.max(mx, ex.completedAt || 0), 0);
    const effectiveLastTs = Math.max(lastSessionTs, latestFlashcardTs, latestAnyExamTs);
    const hoursSinceLastActivity = effectiveLastTs > 0 ? Math.max(0, (now - effectiveLastTs) / (1000 * 60 * 60)) : 0;
    const hasActiveStudy = totalSessions > 0 || totalFlashcardReviews > 0 || simulatedExams.length > 0;
    let memoryHealth = 100;
    if (reviewedCards.length > 0) {
      const avgRet =
        reviewedCards.reduce((acc, c) => acc + getCardRetrievability(c, today), 0) / reviewedCards.length;
      const recencyHealth = Math.max(20, Math.min(100, 100 - hoursSinceLastActivity * 1.4));
      memoryHealth = Math.min(100, Math.max(15, Math.round(avgRet * 100 * 0.75 + recencyHealth * 0.25)));
    } else if (hasActiveStudy) {
      memoryHealth = Math.max(15, 100 - (hoursSinceLastActivity * 1.8));
      if (streak >= 5) memoryHealth += 15;
      memoryHealth = Math.min(100, memoryHealth);
    }

    // Task Discipline
    const relevantTasks = tasks.filter(t => {
      if (t.completed) return true;
      if (!t.date || t.date === 'null') return true;
      return t.date <= today;
    });
    const completedTasksCount = relevantTasks.filter(t => t.completed).length;
    const totalTasks = relevantTasks.length;

    const taskRatio = totalTasks > 0
      ? (completedTasksCount / totalTasks) * 100
      : (hasActiveStudy ? 80 : 0);
    const streakBonus = Math.min(20, streak * 5);
    const disciplineScore = Math.min(100, Math.round((taskRatio * 0.8) + streakBonus));

    // Real Exam Weighted Average (unified with Stats.tsx via utils/gpa.ts!)
    const gpaSummary = computeWeightedGPA(tests);
    const gradedTests = gpaSummary.gradedTests;
    const highGradesCount = gpaSummary.highGradesCount;
    const averageGrade = gpaSummary.average30;

    const gradedSims = simulatedExams.filter(s => s.grade !== undefined && s.grade !== null && !isNaN(Number(s.grade)));
    const avgSimScorePct = gradedSims.length > 0
      ? (gradedSims.reduce((acc, s) => acc + ((Number(s.grade) / (Number(s.maxScore) || 30)) * 100), 0) / gradedSims.length)
      : null;

    let flashcardRetentionPct: number | null = null;
    if (reviewedCards.length > 0) {
      flashcardRetentionPct = computeTrueRetention(allCards).pct;
    }

    let attentionMetric = 0;
    if (totalSessions > 0) {
      const avgDistractions = completedSessions.reduce((acc, s) => acc + (s.distractions?.length || 0), 0) / totalSessions;
      const distractionFreeScore = Math.max(30, 100 - avgDistractions * 14);
      const avgDur = focusOnlyMinutes / totalSessions;
      const staminaScore = Math.min(100, Math.round((avgDur / 45) * 100));
      attentionMetric = Math.round(distractionFreeScore * 0.6 + staminaScore * 0.4);
    } else if (hasActiveStudy) {
      const activeDaysCount = Math.max(1, Array.from(activityMap.values()).filter(d => d.flashcardsReviewed > 0 || d.simulatedExams > 0).length);
      const avgRecallPerDay = (totalFlashcardReviews * 2 + simulatedExams.length * 25) / activeDaysCount;
      attentionMetric = Math.round(Math.max(48, Math.min(92, 42 + avgRecallPerDay * 0.55)));
    }

    const memSignals: { val: number; w: number }[] = [];
    if (flashcardRetentionPct !== null) memSignals.push({ val: flashcardRetentionPct, w: 0.45 });
    if (avgSimScorePct !== null) memSignals.push({ val: Math.min(100, avgSimScorePct), w: 0.30 });
    if (gradedTests.length > 0) memSignals.push({ val: Math.min(100, (averageGrade / 30) * 100), w: 0.35 });
    if (hasActiveStudy) memSignals.push({ val: memoryHealth, w: 0.25 });

    const memoryMetric = memSignals.length > 0
      ? Math.round(memSignals.reduce((acc, s) => acc + s.val * s.w, 0) / memSignals.reduce((acc, s) => acc + s.w, 0))
      : 50;

    let activeDaysLast14 = 0;
    for (let i = 0; i < 14; i++) {
      const dStr = addDaysToLocalDate(today, -i);
      const dAct = activityMap.get(dStr);
      if (dAct && dAct.score > 0) activeDaysLast14++;
    }
    const consistencyMetric = Math.min(100, Math.round((activeDaysLast14 / 14) * 70 + Math.min(30, streak * 4)));

    const ratedSessions = completedSessions.filter(s => (s.postSession?.efficiencyRating || 0) > 0);
    const effSignals: { val: number; w: number }[] = [];
    if (ratedSessions.length > 0) {
      const avgRating = ratedSessions.reduce((acc, s) => acc + (s.postSession?.efficiencyRating || 0), 0) / ratedSessions.length;
      effSignals.push({ val: avgRating * 10, w: 0.5 });
    }
    if (avgSimScorePct !== null) effSignals.push({ val: Math.min(100, avgSimScorePct), w: 0.3 });
    if (flashcardRetentionPct !== null) effSignals.push({ val: flashcardRetentionPct, w: 0.25 });
    if (totalTasks > 0) effSignals.push({ val: taskRatio, w: effSignals.length === 0 ? 0.6 : 0.15 });

    const efficiencyScore = effSignals.length > 0
      ? Math.round(effSignals.reduce((acc, s) => acc + s.val * s.w, 0) / effSignals.reduce((acc, s) => acc + s.w, 0))
      : 0;

    // Chronotype weighting: bucket flashcard reviews by (date + hour) so one 50-card review session = 1 time slot instead of outweighing 50 focus sessions!
    const allStudyHours: number[] = [];
    completedSessions.forEach(s => { if (s.timestamp) allStudyHours.push(new Date(s.timestamp).getHours()); });
    simulatedExams.forEach(ex => { if (ex.completedAt) allStudyHours.push(new Date(ex.completedAt).getHours()); });
    const cardHourBuckets = new Set<string>();
    allCards.forEach(c => {
      if (Array.isArray(c.reviewLog) && c.reviewLog.length > 0) {
        c.reviewLog.forEach(entry => {
          const d = new Date(entry.ts);
          cardHourBuckets.add(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}-${d.getHours()}`);
        });
      } else if (c.lastReviewedAt) {
        const d = new Date(c.lastReviewedAt);
        cardHourBuckets.add(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}-${d.getHours()}`);
      }
    });
    cardHourBuckets.forEach(key => {
      const hr = Number(key.split('-').pop());
      if (Number.isFinite(hr)) allStudyHours.push(hr);
    });

    let chronotype: StudyDNA['chronotype'] = 'Undetermined';
    if (allStudyHours.length >= 2) {
      let morning = 0, afternoon = 0, night = 0;
      allStudyHours.forEach(h => {
        if (h >= 5 && h < 12) morning++;
        else if (h >= 12 && h < 19) afternoon++;
        else night++;
      });
      const totalTs = allStudyHours.length;
      if (morning / totalTs >= 0.45) chronotype = 'Morning Lark';
      else if (night / totalTs >= 0.45) chronotype = 'Night Owl';
      else if (afternoon / totalTs >= 0.45) chronotype = 'Afternoon Power';
      else chronotype = 'Flexible';
    } else if (hasActiveStudy) {
      chronotype = 'Flexible';
    }

    const focusWeight = totalSessions * 20;
    const flashWeight = totalFlashcardReviews * 2;
    const examWeight = simulatedExams.length * 25;
    const totalStyleWeight = focusWeight + flashWeight + examWeight;
    let learningStyle: StudyDNA['learningStyle'] = 'Mixed';
    if (totalStyleWeight > 0) {
      const fShare = focusWeight / totalStyleWeight;
      const cShare = flashWeight / totalStyleWeight;
      const eShare = examWeight / totalStyleWeight;
      const strongPillars = [fShare, cShare, eShare].filter(sh => sh >= 0.25).length;
      if (strongPillars >= 2) learningStyle = 'Multimodal';
      else if (cShare >= fShare && cShare >= eShare) learningStyle = 'Active Recall';
      else if (eShare >= fShare && eShare >= cShare) learningStyle = 'Exam Strategist';
      else learningStyle = 'Deep Focus';
    }

    const dna: StudyDNA = {
      chronotype,
      averageSessionDuration: totalSessions > 0 ? Math.round(focusOnlyMinutes / totalSessions) : 0,
      learningStyle,
      burnoutRisk,
      burnoutScore,
      todayLoadMinutes: Math.round(todayLoad),
      fatigueDays: heavyDaysLast7,
      memoryHealth: Math.round(memoryHealth),
      metrics: {
        attention: Math.min(100, attentionMetric),
        memory: Math.min(100, memoryMetric),
        energy: Math.round(computedEnergy),
        consistency: consistencyMetric,
        efficiency: Math.min(100, efficiencyScore)
      }
    };

    setStats({
      focusScore: dna.metrics.attention,
      disciplineScore,
      efficiencyScore: dna.metrics.efficiency,
      dedicationScore: Math.min(100, totalMinutes / 60),
      totalStudyMinutes: totalMinutes,
      averageGrade,
      streak,
      dna
    });

    const hasBadge = (id: string) => user.badges.some(b => b.id === id);
    const badgesToAward: string[] = [];

    if (streak >= 3 && !hasBadge('consistency_king')) badgesToAward.push('consistency_king');
    if (streak >= 7 && !hasBadge('week_streak')) badgesToAward.push('week_streak');
    if (streak >= 30 && !hasBadge('month_streak')) badgesToAward.push('month_streak');
    if (totalSessions >= 3 && !hasBadge('deep_diver')) badgesToAward.push('deep_diver');
    if (totalSessions >= 100 && !hasBadge('session_centurion')) badgesToAward.push('session_centurion');
    if (totalMinutes >= 300 && !hasBadge('focus_monk')) badgesToAward.push('focus_monk');
    if (totalMinutes >= 1440 && !hasBadge('library_legend')) badgesToAward.push('library_legend');
    if (totalMinutes >= 6000 && !hasBadge('centenarian')) badgesToAward.push('centenarian');

    const allCompletedTasks = tasks.filter(t => t.completed).length;
    if (allCompletedTasks >= 5 && !hasBadge('task_master')) badgesToAward.push('task_master');
    if (allCompletedTasks >= 20 && !hasBadge('task_warrior')) badgesToAward.push('task_warrior');
    if (allCompletedTasks >= 100 && !hasBadge('task_titan')) badgesToAward.push('task_titan');

    const activeTasksTotal = tasks.filter(t => !t.completed).length;
    if (activeTasksTotal >= 50 && !hasBadge('task_hoarder')) badgesToAward.push('task_hoarder');
    if (activeTasksTotal === 0 && tasks.length > 10 && !hasBadge('minimalist')) badgesToAward.push('minimalist');
    if (activeTasksTotal === 0 && tasks.length > 20 && !hasBadge('completionist')) badgesToAward.push('completionist');

    if (projects.length >= 1 && !hasBadge('project_manager')) badgesToAward.push('project_manager');
    if (projects.length >= 5 && !hasBadge('project_ceo')) badgesToAward.push('project_ceo');
    if (projects.length >= 10 && !hasBadge('architect')) badgesToAward.push('architect');

    const completedProjects = projects.filter(p => p.completed).length;
    if (completedProjects >= 3 && !hasBadge('project_finisher')) badgesToAward.push('project_finisher');

    if (tests.length >= 3 && !hasBadge('polymath')) badgesToAward.push('polymath');
    if (tests.length >= 10 && !hasBadge('exam_slayer')) badgesToAward.push('exam_slayer');
    if (highGradesCount >= 1 && !hasBadge('top_grade')) badgesToAward.push('top_grade');
    if (highGradesCount >= 5 && !hasBadge('grade_hunter')) badgesToAward.push('grade_hunter');
    if (totalFlashcardReviews >= 50 && !hasBadge('flashcard_fanatic')) badgesToAward.push('flashcard_fanatic');

    if (user.level >= 5 && !hasBadge('scholar_apprentice')) badgesToAward.push('scholar_apprentice');
    if (user.level >= 10 && !hasBadge('scholar_supreme')) badgesToAward.push('scholar_supreme');
    if (user.level >= 20 && !hasBadge('scholar_master')) badgesToAward.push('scholar_master');
    if (user.level >= 50 && !hasBadge('scholar_grandmaster')) badgesToAward.push('scholar_grandmaster');

    if (badgesToAward.length > 0) {
      updateUserStats(badgesToAward.length * 10, badgesToAward);
    }
  }, [tasks, sessions, tests, decks, user, projects, updateUserStats, now]);

  // --- TRANSLATION ---
  const t = useCallback((key: string) => {
    const keys = key.split('.');
    let val: any = translations[settings.language];
    for (const k of keys) val = val?.[k];
    if (val !== undefined && val !== null) return val;
    let fallback: any = translations['it'];
    for (const k of keys) fallback = fallback?.[k];
    if (fallback !== undefined && fallback !== null) return fallback;
    let enFallback: any = translations['en'];
    for (const k of keys) enFallback = enFallback?.[k];
    return enFallback || key;
  }, [settings.language]);

  // --- SETTINGS & BACKUP ACTIONS (ALL MEMOIZED) ---
  const updateSettings = useCallback((updates: Partial<AppSettings>) => {
    setSettings(prev => {
      const next = { ...prev, ...updates };
      settingsRef.current = next;
      const uid = userIdRef.current;
      if (uid) {
        try { localStorage.setItem(`settings_${uid}`, JSON.stringify(next)); } catch {}
        scheduleDebouncedPush(uid);
      }
      if (updates.focusDuration !== undefined || updates.shortBreakDuration !== undefined || updates.longBreakDuration !== undefined) {
        setTimer(curr => {
          if (curr.isActive) return curr;
          const dur = curr.mode === 'focus'
            ? next.focusDuration
            : curr.mode === 'shortBreak'
              ? next.shortBreakDuration
              : next.longBreakDuration;
          return { ...curr, timeLeft: dur * 60, plannedDurationSeconds: dur * 60, endTime: undefined };
        });
      }
      return next;
    });
  }, [scheduleDebouncedPush]);

  const saveCustomSoundMix = useCallback((name: string) => {
    const cleanName = name.trim();
    const layers = { ...activeSoundsRef.current };
    if (!cleanName || Object.keys(layers).length === 0) return;
    const newMix: CustomSoundMix = { id: generateId(), name: cleanName, sounds: layers };
    const existing = settingsRef.current.customSoundMixes || [];
    updateSettings({ customSoundMixes: [newMix, ...existing].slice(0, 12) });
  }, [updateSettings]);

  const deleteCustomSoundMix = useCallback((id: string) => {
    const existing = settingsRef.current.customSoundMixes || [];
    updateSettings({ customSoundMixes: existing.filter(m => m.id !== id) });
  }, [updateSettings]);

  const importDatabase = useCallback((sql: string) => dbService.importFromSQL(sql), []);
  const exportJSON = useCallback(() => dbService.exportToJSON(), []);
  const importJSON = useCallback((json: string) => dbService.importFromJSON(json), []);
  const compressDatabase = useCallback(() => dbService.compressDatabase(), []);
  const getStorageUsage = useCallback(() => dbService.getStorageUsage(), []);
  const getFullStorageQuota = useCallback(() => dbService.getFullStorageQuota(), []);

  // --- CRUD: TASKS ---
  const addTasks = useCallback((newTasks: Task[]) => {
    const uid = userIdRef.current;
    if (!uid) return;
    const sanitized = newTasks.map(tk => ({
      ...tk,
      date: tk.date && tk.date !== 'null' ? normalizeDate(tk.date) : getLocalDate(),
      updatedAt: Date.now(),
    }));
    const current = dbService.getTasks(uid);
    const next = [...current, ...sanitized];
    dbService.setTasks(uid, next);
    setTasks(next);
  }, []);
  const addTask = useCallback((task: Task) => addTasks([task]), [addTasks]);

  const batchUpdateTasks = useCallback((updates: { id: string; changes: Partial<Task> }[]) => {
    const uid = userIdRef.current;
    if (!uid) return;
    const current = dbService.getTasks(uid);
    const nowTs = Date.now();
    const newTasks = current.map(tk => {
      const update = updates.find(u => u.id === tk.id);
      if (!update) return tk;
      const nextChanges = { ...update.changes, updatedAt: nowTs };
      if (nextChanges.date && nextChanges.date !== 'null') {
        nextChanges.date = normalizeDate(nextChanges.date);
      }
      return { ...tk, ...nextChanges };
    });
    dbService.setTasks(uid, newTasks);
    setTasks(newTasks);
  }, []);

  const updateTaskTitle = useCallback((id: string, title: string) => batchUpdateTasks([{ id, changes: { title } }]), [batchUpdateTasks]);
  const updateTaskPriority = useCallback((id: string, priority: 'low' | 'medium' | 'high') => batchUpdateTasks([{ id, changes: { priority } }]), [batchUpdateTasks]);
  const updateTaskDate = useCallback((id: string, date: string) => batchUpdateTasks([{ id, changes: { date } }]), [batchUpdateTasks]);

  const toggleTaskComplete = useCallback((id: string) => {
    const uid = userIdRef.current;
    if (!uid) return;
    const current = dbService.getTasks(uid);
    const task = current.find(tk => tk.id === id);
    if (task) {
      const nextCompleted = !task.completed;
      batchUpdateTasks([{
        id,
        changes: {
          completed: nextCompleted,
          completedDate: nextCompleted ? getLocalDate() : undefined
        }
      }]);
    }
  }, [batchUpdateTasks]);

  const deleteTask = useCallback((id: string) => {
    const uid = userIdRef.current;
    if (!uid) return;
    const current = dbService.getTasks(uid);
    const newTasks = current.filter(tk => tk.id !== id);
    dbService.setTasks(uid, newTasks);
    setTasks(newTasks);
  }, []);

  const clearCompletedTasks = useCallback(() => {
    const uid = userIdRef.current;
    if (!uid) return;
    const current = dbService.getTasks(uid);
    const newTasks = current.filter(tk => !tk.completed);
    dbService.setTasks(uid, newTasks);
    setTasks(newTasks);
  }, []);

  const reorderTasks = useCallback((reorderedSubset: Task[]) => {
    const uid = userIdRef.current;
    if (!uid) return;
    const current = dbService.getTasks(uid);
    const orderMap = new Map(reorderedSubset.map((tk, idx) => [tk.id, idx]));
    const mergedTasks = current.map(tk =>
      orderMap.has(tk.id) ? { ...tk, order: orderMap.get(tk.id), updatedAt: Date.now() } : tk
    );
    dbService.setTasks(uid, mergedTasks);
    setTasks(mergedTasks);
  }, []);

  // --- CRUD: TESTS & PROJECTS ---
  const addTests = useCallback((newTests: Test[]) => {
    const uid = userIdRef.current;
    if (!uid) return;
    const current = dbService.getTests(uid);
    const next = [...current, ...newTests.map(item => ({ ...item, updatedAt: Date.now() }))];
    dbService.setTests(uid, next);
    setTests(next);
  }, []);
  const addTest = useCallback((test: Test) => addTests([test]), [addTests]);

  const updateTest = useCallback((id: string, updates: Partial<Test>) => {
    const uid = userIdRef.current;
    if (!uid) return;
    const current = dbService.getTests(uid);
    const newTests = current.map(item => item.id === id ? { ...item, ...updates, updatedAt: Date.now() } : item);
    dbService.setTests(uid, newTests);
    setTests(newTests);
  }, []);

  const deleteTest = useCallback((id: string) => {
    const uid = userIdRef.current;
    if (!uid) return;
    const current = dbService.getTests(uid);
    const newTests = current.filter(item => item.id !== id);
    dbService.setTests(uid, newTests);
    setTests(newTests);
  }, []);

  const addProjects = useCallback((newProjs: Project[]) => {
    const uid = userIdRef.current;
    if (!uid) return;
    const current = dbService.getProjects(uid);
    const next = [...current, ...newProjs.map(p => ({ ...p, updatedAt: Date.now() }))];
    dbService.setProjects(uid, next);
    setProjects(next);
  }, []);
  const addProject = useCallback((p: Project) => addProjects([p]), [addProjects]);

  const updateProject = useCallback((id: string, updates: Partial<Project>) => {
    const uid = userIdRef.current;
    if (!uid) return;
    const current = dbService.getProjects(uid);
    const newProjs = current.map(p => p.id === id ? { ...p, ...updates, updatedAt: Date.now() } : p);
    dbService.setProjects(uid, newProjs);
    setProjects(newProjs);
  }, []);

  const deleteProject = useCallback((id: string) => {
    const uid = userIdRef.current;
    if (!uid) return;
    const current = dbService.getProjects(uid);
    const newProjs = current.filter(p => p.id !== id);
    dbService.setProjects(uid, newProjs);
    setProjects(newProjs);

    const currentTasks = dbService.getTasks(uid);
    const cleanedTasks = currentTasks.filter(tk => tk.projectId !== id);
    if (cleanedTasks.length !== currentTasks.length) {
      dbService.setTasks(uid, cleanedTasks);
      setTasks(cleanedTasks);
    }
  }, []);

  // --- CRUD: SESSIONS ---
  const addSession = useCallback((session: Session) => {
    const uid = userIdRef.current;
    if (!uid) return;
    const current = dbService.getSessions(uid);
    const newSessions = [...current, { ...session, updatedAt: Date.now() }];
    dbService.setSessions(uid, newSessions);
    setSessions(newSessions);
  }, []);

  const updateSession = useCallback((id: string, updates: Partial<Session>) => {
    const uid = userIdRef.current;
    if (!uid) return;
    const current = dbService.getSessions(uid);
    const newSessions = current.map(s => s.id === id ? { ...s, ...updates, updatedAt: Date.now() } : s);
    dbService.setSessions(uid, newSessions);
    setSessions(newSessions);
  }, []);

  const deleteSession = useCallback((id: string) => {
    const uid = userIdRef.current;
    if (!uid) return;
    const current = dbService.getSessions(uid);
    const newSessions = current.filter(s => s.id !== id);
    dbService.setSessions(uid, newSessions);
    setSessions(newSessions);
  }, []);

  // --- CRUD: KNOWLEDGE VAULT ---
  const addVaultDocument = useCallback(async (doc: VaultDocument, base64Data?: string) => {
    const uid = userIdRef.current;
    if (!uid) return;
    if (base64Data) {
      await idbSaveVaultBlob({
        id: doc.id,
        base64: base64Data,
        mimeType: doc.mimeType,
        fileName: doc.fileName,
      });
    }
    const current = dbService.getVaultDocuments(uid);
    const next = [doc, ...current.filter(d => d.id !== doc.id)];
    dbService.setVaultDocuments(uid, next);
    setVaultDocuments(next);
  }, []);

  const updateVaultDocument = useCallback((id: string, updates: Partial<VaultDocument>) => {
    const uid = userIdRef.current;
    if (!uid) return;
    const current = dbService.getVaultDocuments(uid);
    const next = current.map(d => d.id === id ? { ...d, ...updates, updatedAt: Date.now() } : d);
    dbService.setVaultDocuments(uid, next);
    setVaultDocuments(next);
  }, []);

  const deleteVaultDocument = useCallback((id: string) => {
    const uid = userIdRef.current;
    if (!uid) return;
    const current = dbService.getVaultDocuments(uid);
    const next = current.filter(d => d.id !== id);
    dbService.setVaultDocuments(uid, next);
    setVaultDocuments(next);
    void syncService.deleteVaultBlobCloud(id);
  }, []);

  // --- CRUD: QUIZ ATTEMPTS & CALIBRATION ---
  const addQuizAttempt = useCallback((attempt: QuizAttempt) => {
    const uid = userIdRef.current;
    if (!uid) return;
    const current = dbService.getQuizAttempts(uid);
    const next = [attempt, ...current].slice(0, 100);
    dbService.setQuizAttempts(uid, next);
    setQuizAttempts(next);
  }, []);

  const deleteQuizAttempt = useCallback((id: string) => {
    const uid = userIdRef.current;
    if (!uid) return;
    const current = dbService.getQuizAttempts(uid);
    const next = current.filter(a => a.id !== id);
    dbService.setQuizAttempts(uid, next);
    setQuizAttempts(next);
  }, []);

  const recordCalibrationEntry = useCallback((entry: Omit<CalibrationEntry, 'id' | 'ts' | 'date'>) => {
    const uid = userIdRef.current;
    if (!uid) return;
    const full: CalibrationEntry = {
      id: generateId(),
      ts: Date.now(),
      date: getLocalDate(),
      ...entry,
    };
    const current = dbService.getCalibrationLog(uid);
    const next = [...current, full].slice(-500);
    dbService.setCalibrationLog(uid, next);
    setCalibrationLog(next);
  }, []);

  // --- CRUD: FLASHCARD DECKS (FSRS-5 + Exam Countdown + Calibration) ---
  const addDeck = useCallback((deck: FlashcardDeck) => {
    const uid = userIdRef.current;
    if (!uid) return;
    const current = dbService.getFlashcardDecks(uid);
    const next = [deck, ...current];
    dbService.setFlashcardDecks(uid, next);
    setDecks(next);
  }, []);

  const updateDeck = useCallback((id: string, updates: Partial<FlashcardDeck>) => {
    const uid = userIdRef.current;
    if (!uid) return;
    const current = dbService.getFlashcardDecks(uid);
    const next = current.map(d => d.id === id ? { ...d, ...updates, updatedAt: Date.now() } : d);
    dbService.setFlashcardDecks(uid, next);
    setDecks(next);
  }, []);

  const deleteDeck = useCallback((id: string) => {
    const uid = userIdRef.current;
    if (!uid) return;
    const current = dbService.getFlashcardDecks(uid);
    const next = current.filter(d => d.id !== id);
    dbService.setFlashcardDecks(uid, next);
    setDecks(next);
  }, []);

  const addCardsToDeck = useCallback((deckId: string, newCards: Flashcard[]) => {
    const uid = userIdRef.current;
    if (!uid || newCards.length === 0) return;
    const current = dbService.getFlashcardDecks(uid);
    const next = current.map(d =>
      d.id === deckId ? { ...d, cards: [...d.cards, ...newCards], updatedAt: Date.now() } : d
    );
    dbService.setFlashcardDecks(uid, next);
    setDecks(next);
  }, []);

  const updateCardInDeck = useCallback((deckId: string, cardId: string, updates: Partial<Flashcard>) => {
    const uid = userIdRef.current;
    if (!uid) return;
    const current = dbService.getFlashcardDecks(uid);
    const now = Date.now();
    const next = current.map(d =>
      d.id === deckId
        ? {
            ...d,
            cards: d.cards.map(c => c.id === cardId ? { ...c, ...updates, updatedAt: now } : c),
            updatedAt: now
          }
        : d
    );
    dbService.setFlashcardDecks(uid, next);
    setDecks(next);
  }, []);

  const deleteCardFromDeck = useCallback((deckId: string, cardId: string) => {
    const uid = userIdRef.current;
    if (!uid) return;
    const current = dbService.getFlashcardDecks(uid);
    const next = current.map(d =>
      d.id === deckId
        ? { ...d, cards: d.cards.filter(c => c.id !== cardId), updatedAt: Date.now() }
        : d
    );
    dbService.setFlashcardDecks(uid, next);
    setDecks(next);
  }, []);

  const reviewCardInDeck = useCallback((
    deckId: string,
    cardId: string,
    rating: SM2Rating,
    confidence?: ConfidenceLevel
  ): Flashcard | null => {
    const uid = userIdRef.current;
    if (!uid) return null;
    const today = getLocalDate();
    const current = dbService.getFlashcardDecks(uid);
    let updatedCard: Flashcard | null = null;

    const next = current.map(d => {
      if (d.id !== deckId) return d;
      const linkedExam = d.testId ? testsRef.current.find(ex => ex.id === d.testId && Boolean(ex.date) && ex.date! >= today) : undefined;
      return {
        ...d,
        updatedAt: Date.now(),
        cards: d.cards.map(c => {
          if (c.id !== cardId) return c;
          const baseDates: string[] = Array.isArray(c.reviewDates) ? [...c.reviewDates] : [];
          if (baseDates.length === 0 && typeof c.lastReviewedAt === 'number' && c.lastReviewedAt > 0) {
            const prev = new Date(c.lastReviewedAt);
            const prevStr = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}-${String(prev.getDate()).padStart(2, '0')}`;
            if (prevStr !== today) baseDates.push(prevStr);
          }
          baseDates.push(today);
          const trimmedDates = baseDates.length > 500 ? baseDates.slice(-500) : baseDates;
          const prevLog = Array.isArray(c.reviewLog) ? c.reviewLog : [];
          const nextLog = [
            ...prevLog,
            { date: today, rating, ...(confidence ? { confidence } : {}), ts: Date.now() },
          ].slice(-200);
          updatedCard = {
            ...calculateFSRS(c, rating, today, {
              targetRetention: settingsRef.current.targetRetention ?? 0.90,
              examDate: linkedExam?.date,
              applyFuzz: true,
              confidence,
            }),
            reviewDates: trimmedDates,
            reviewLog: nextLog,
          };
          return updatedCard;
        })
      };
    });

    dbService.setFlashcardDecks(uid, next);
    setDecks(next);

    if (confidence) {
      recordCalibrationEntry({
        source: 'flashcard',
        confidence,
        wasCorrect: rating === 'good' || rating === 'easy',
      });
    }

    return updatedCard;
  }, [recordCalibrationEntry]);

  // --- FOCUS SESSION ACTIONS ---
  const toggleFocusSession = useCallback(() => {
    setIsFocusSessionActive(prev => {
      const next = !prev;
      try { localStorage.setItem('mindflow_focus_session', String(next)); } catch {}
      return next;
    });
  }, []);

  const setFocusSessionActive = useCallback((active: boolean) => {
    setIsFocusSessionActive(active);
    try { localStorage.setItem('mindflow_focus_session', String(active)); } catch {}
  }, []);

  const exitFocusSession = useCallback(() => {
    setIsFocusSessionActive(false);
    try { localStorage.setItem('mindflow_focus_session', 'false'); } catch {}
  }, []);

  // --- CHAT ACTIONS (ALL MEMOIZED) ---
  const createNewChatSession = useCallback(async (title: string) => {
    const uid = userIdRef.current;
    if (!uid) return '';
    const session = dbService.createChatSession(uid, title);
    setChatSessions(prev => [session, ...prev]);
    setCurrentChatSessionId(session.id);
    currentChatSessionIdRef.current = session.id;
    return session.id;
  }, []);

  const selectChatSession = useCallback((id: string) => {
    setCurrentChatSessionId(id);
    currentChatSessionIdRef.current = id;
  }, []);

  const deleteChatSession = useCallback((id: string) => {
    const uid = userIdRef.current;
    if (!uid) return;
    dbService.deleteChatSession(uid, id);
    setChatSessions(prev => prev.filter(s => s.id !== id));
    if (currentChatSessionIdRef.current === id) {
      setCurrentChatSessionId(null);
      currentChatSessionIdRef.current = null;
    }
  }, []);

  const renameChatSession = useCallback((id: string, title: string) => {
    const uid = userIdRef.current;
    if (!uid) return;
    dbService.updateChatSession(uid, id, { title });
    setChatSessions(prev => prev.map(s => s.id === id ? { ...s, title } : s));
  }, []);

  const updateChatSessionMeta = useCallback((
    id: string,
    updates: Partial<Pick<ChatSession, 'title' | 'lastInteractionId' | 'linkedVaultIds'>>
  ) => {
    const uid = userIdRef.current;
    if (!uid) return;
    dbService.updateChatSession(uid, id, updates);
    setChatSessions(prev => prev.map(s => s.id === id ? { ...s, ...updates, updatedAt: Date.now() } : s));
  }, []);

  const addChatMessage = useCallback((msg: ChatMessage) => {
    const uid = userIdRef.current;
    if (!uid) return;
    dbService.addChatMessage(uid, msg);

    if (msg.sessionId === currentChatSessionIdRef.current) {
      setCurrentChatHistory(prev => [...prev, msg]);
    }

    if (msg.sessionId) {
      setChatSessions(prev => {
        const idx = prev.findIndex(s => s.id === msg.sessionId);
        if (idx === -1) return prev;
        const newSessions = [...prev];
        newSessions[idx] = { ...newSessions[idx], updatedAt: Date.now() };
        return newSessions.sort((a, b) => b.updatedAt - a.updatedAt);
      });
    }
  }, []);

  const clearChat = useCallback(() => {
    const uid = userIdRef.current;
    const sid = currentChatSessionIdRef.current;
    if (!uid || !sid) return;
    dbService.clearSessionMessages(uid, sid);
    setCurrentChatHistory([]);
    setChatSessions(prev => prev.map(s => s.id === sid ? { ...s, lastInteractionId: undefined } : s));
  }, []);

  const updateDraft = useCallback((key: keyof PageDrafts, value: any) => {
    setDrafts(prev => (prev[key] === value ? prev : { ...prev, [key]: value }));
  }, []);

  // --- UNIFIED DRIFT-PROOF GLOBAL TIMER ENGINE ---
  const sendGlobalNotification = useCallback((title: string, body: string) => {
    if (settingsRef.current.notifications) {
      void sendAppNotification(title, { body, icon: '/icons/icon-192.png' });
    }
  }, []);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (timer.isActive) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    if (timer.isActive) window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [timer.isActive]);

  useEffect(() => {
    if (!timer.isActive || !timer.endTime) return;

    const interval = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((timer.endTime! - Date.now()) / 1000));
      if (remaining <= 0) {
        clearInterval(interval);
        const curr = timerRef.current;
        const s = settingsRef.current;

        if (s.timerChimeEnabled !== false) {
          playTimerChime(curr.mode === 'focus' ? 'focus' : 'break');
        }
        sendGlobalNotification(
          t('nav.timer'),
          (curr.mode === 'focus' ? t('activeSession.focus') : t('activeSession.break')) + ' ' + t('common.completed')
        );

        if (curr.mode === 'focus') {
          const duration = Math.max(1, Math.round((curr.plannedDurationSeconds || s.focusDuration * 60) / 60));
          const linkedTask = curr.activeTaskId ? tasksRef.current.find(tk => tk.id === curr.activeTaskId) : undefined;
          const linkedTest = curr.activeTestId ? testsRef.current.find(ex => ex.id === curr.activeTestId) : undefined;
          const sessionTitle = linkedTask?.title || (linkedTest ? `${linkedTest.title} · Focus` : 'Focus Session');

          const newSession: Session = {
            id: generateId(),
            title: sessionTitle,
            taskId: curr.activeTaskId || undefined,
            testId: curr.activeTestId || linkedTask?.testId || undefined,
            date: getLocalDate(),
            durationMinutes: duration,
            completed: true,
            timestamp: Date.now(),
            preSession: { method: 'Timer', when: new Date().toLocaleTimeString(), why: sessionTitle },
            postSession: { certainty: 'Definite', efficiencyRating: 8 }
          };
          addSession(newSession);
          updateUserStats(Math.max(10, duration * 2));

          // Auto-mute SoundScapes on break if enabled
          if (s.autoPlaySoundInFocus && isSoundPlayingRef.current) {
            stopAllAudioElements();
            setIsSoundPlaying(false);
          }

          const currentCycle = curr.cycleCount || 1;
          const nextBreakMode: 'shortBreak' | 'longBreak' = currentCycle >= 4 ? 'longBreak' : 'shortBreak';
          const nextCycle = currentCycle >= 4 ? 1 : currentCycle + 1;
          const breakSecs = (nextBreakMode === 'longBreak' ? s.longBreakDuration : s.shortBreakDuration) * 60;

          setTimer(prev => ({
            ...prev,
            mode: nextBreakMode,
            cycleCount: nextCycle,
            isActive: Boolean(s.autoStartBreak),
            timeLeft: breakSecs,
            plannedDurationSeconds: breakSecs,
            endTime: s.autoStartBreak ? Date.now() + breakSecs * 1000 : undefined,
          }));
        } else {
          // Break finished -> switch back to Focus
          const focusSecs = s.focusDuration * 60;
          if (s.autoStartFocus && s.autoPlaySoundInFocus && !isSoundPlayingRef.current) {
            toggleSound();
          }
          setTimer(prev => ({
            ...prev,
            mode: 'focus',
            isActive: Boolean(s.autoStartFocus),
            timeLeft: focusSecs,
            plannedDurationSeconds: focusSecs,
            endTime: s.autoStartFocus ? Date.now() + focusSecs * 1000 : undefined,
          }));
        }
      } else {
        setTimer(prev => (prev.timeLeft === remaining ? prev : { ...prev, timeLeft: remaining }));
      }
    }, 250);

    return () => clearInterval(interval);
  }, [timer.isActive, timer.endTime, addSession, updateUserStats, t, sendGlobalNotification, stopAllAudioElements, toggleSound]);

  const toggleTimer = useCallback(() => {
    const s = settingsRef.current;
    const wasActive = timerRef.current.isActive;
    const mode = timerRef.current.mode;

    if (!wasActive && mode === 'focus' && s.autoPlaySoundInFocus && !isSoundPlayingRef.current) {
      toggleSound();
    } else if (wasActive && s.autoPlaySoundInFocus && isSoundPlayingRef.current) {
      stopAllAudioElements();
      setIsSoundPlaying(false);
    }

    setTimer(prev => {
      if (prev.isActive) {
        return { ...prev, isActive: false, endTime: undefined };
      }
      const dur = prev.mode === 'focus' ? s.focusDuration : prev.mode === 'shortBreak' ? s.shortBreakDuration : s.longBreakDuration;
      const secondsToRun = prev.timeLeft > 0 ? prev.timeLeft : dur * 60;
      const planned = prev.timeLeft > 0 && prev.plannedDurationSeconds ? Math.max(prev.plannedDurationSeconds, secondsToRun) : dur * 60;
      return {
        ...prev,
        isActive: true,
        timeLeft: secondsToRun,
        plannedDurationSeconds: planned,
        endTime: Date.now() + secondsToRun * 1000
      };
    });
  }, [toggleSound, stopAllAudioElements]);

  const pauseTimer = useCallback(() => {
    if (timerRef.current.isActive && settingsRef.current.autoPlaySoundInFocus && isSoundPlayingRef.current) {
      stopAllAudioElements();
      setIsSoundPlaying(false);
    }
    setTimer(prev => (prev.isActive ? { ...prev, isActive: false, endTime: undefined } : prev));
  }, [stopAllAudioElements]);

  const resetTimer = useCallback(() => {
    const s = settingsRef.current;
    if (s.autoPlaySoundInFocus && isSoundPlayingRef.current) {
      stopAllAudioElements();
      setIsSoundPlaying(false);
    }
    setTimer(prev => {
      const dur = prev.mode === 'focus' ? s.focusDuration : prev.mode === 'shortBreak' ? s.shortBreakDuration : s.longBreakDuration;
      return {
        ...prev,
        isActive: false,
        timeLeft: dur * 60,
        plannedDurationSeconds: dur * 60,
        endTime: undefined,
      };
    });
  }, [stopAllAudioElements]);

  const addMinutesToTimer = useCallback((minutes: number) => {
    const deltaSeconds = minutes * 60;
    setTimer(prev => {
      const nextTime = Math.max(60, prev.timeLeft + deltaSeconds);
      const nextPlanned = Math.max(nextTime, (prev.plannedDurationSeconds || prev.timeLeft) + Math.max(0, deltaSeconds));
      return {
        ...prev,
        timeLeft: nextTime,
        plannedDurationSeconds: nextPlanned,
        endTime: prev.isActive ? Date.now() + nextTime * 1000 : undefined
      };
    });
  }, []);

  const setTimerMode = useCallback((mode: 'focus' | 'shortBreak' | 'longBreak') => {
    const s = settingsRef.current;
    const dur = mode === 'focus' ? s.focusDuration : mode === 'shortBreak' ? s.shortBreakDuration : s.longBreakDuration;
    setTimer(prev => ({
      ...prev,
      mode,
      isActive: false,
      timeLeft: dur * 60,
      plannedDurationSeconds: dur * 60,
      endTime: undefined
    }));
  }, []);

  const setTimerVisibility = useCallback((isVisible: boolean) => setTimer(prev => ({ ...prev, isVisible })), []);

  const setActiveFocusTarget = useCallback((taskId?: string | null, testId?: string | null) => {
    setTimer(prev => ({
      ...prev,
      activeTaskId: taskId !== undefined ? taskId : prev.activeTaskId,
      activeTestId: testId !== undefined ? testId : prev.activeTestId,
    }));
  }, []);

  // --- GLOBAL KEYBOARD SHORTCUTS ---
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        if (isSettingsOpen) { setIsSettingsOpen(false); return; }
        if (isSoundMenuOpen) { setIsSoundMenuOpen(false); return; }
        if (timerRef.current.isVisible) {
          setTimer(prev => ({ ...prev, isVisible: false }));
          return;
        }
        if (isFocusSessionActive) { exitFocusSession(); }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey) {
        const k = e.key.toLowerCase();
        if (k === 'f') {
          e.preventDefault();
          toggleFocusSession();
        } else if (k === 't') {
          e.preventDefault();
          toggleTimer();
        } else if (k === 's') {
          e.preventDefault();
          toggleSound();
        } else if (k === 'n') {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent('mindflow-open-quick-task'));
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFocusSessionActive, isSettingsOpen, isSoundMenuOpen, exitFocusSession, toggleFocusSession, toggleTimer, toggleSound]);

  // --- GAMIFICATION (MEMOIZED) ---
  const getAllBadges = useCallback(() => {
    const all: Badge[] = [];
    const lang = translations[settings.language]?.achievements || translations['en'].achievements;
    const en = translations['en'].achievements;
    Object.keys(en).forEach(key => {
      const icon = BADGE_ICONS[key] || '🏆';
      const entry = (lang as any)[key] || (en as any)[key];
      all.push({ id: key, name: entry.name, description: entry.desc, icon });
    });
    return all;
  }, [settings.language]);

  const triggerEasterEgg = useCallback((id: string) => {
    if (userIdRef.current && !userBadgesRef.current.has(id)) updateUserStats(50, [id]);
  }, [updateUserStats]);

  const markBrainstormUsed = useCallback(() => {
    if (userIdRef.current && !userBadgesRef.current.has('planner_elite')) updateUserStats(20, ['planner_elite']);
  }, [updateUserStats]);

  const studyValue = useMemo(() => ({
    tasks, tests, projects, sessions, decks, vaultDocuments, quizAttempts, calibrationLog, stats,
    addTasks, addTask, updateTaskTitle, updateTaskPriority, updateTaskDate, toggleTaskComplete, deleteTask, clearCompletedTasks, batchUpdateTasks, reorderTasks,
    addTests, addTest, updateTest, deleteTest,
    addProjects, addProject, updateProject, deleteProject,
    addSession, updateSession, deleteSession,
    addDeck, updateDeck, deleteDeck, addCardsToDeck, updateCardInDeck, deleteCardFromDeck, reviewCardInDeck,
    addVaultDocument, updateVaultDocument, deleteVaultDocument,
    addQuizAttempt, deleteQuizAttempt, recordCalibrationEntry,
    isFocusSessionActive, toggleFocusSession, setFocusSessionActive, exitFocusSession,
    chatSessions, currentChatSessionId, currentChatHistory, createNewChatSession, selectChatSession, deleteChatSession, renameChatSession, updateChatSessionMeta, addChatMessage, clearChat,
    settings, updateSettings, isSettingsOpen, setIsSettingsOpen, importDatabase, exportJSON, importJSON, compressDatabase, getStorageUsage, getFullStorageQuota,
    drafts, updateDraft,
    isSoundMenuOpen, setIsSoundMenuOpen, currentSound, setCurrentSound, isSoundPlaying, setIsSoundPlaying,
    activeSounds, isMixMode, setIsMixMode, soundVolume, setSoundVolume, soundLoading, soundError,
    soundTimerDuration, setSoundTimerDuration,
    playSound, toggleSound, keepOnlySound, setLayerVolume, applySoundPreset, saveCustomSoundMix, deleteCustomSoundMix, stopAudio,
    syncStatus, syncBackend, syncLanUrls, syncServerOutdated, syncError, lastSyncedAt, syncNow,
    getAllBadges, triggerEasterEgg, markBrainstormUsed,
    t
  }), [
    tasks, tests, projects, sessions, decks, vaultDocuments, quizAttempts, calibrationLog, stats,
    isFocusSessionActive, chatSessions, currentChatSessionId, currentChatHistory, settings, isSettingsOpen, drafts,
    isSoundMenuOpen, currentSound, isSoundPlaying, activeSounds, isMixMode, soundVolume, soundLoading, soundError, soundTimerDuration,
    syncStatus, syncBackend, syncLanUrls, syncServerOutdated, syncError, lastSyncedAt, syncNow,
    addTasks, addTask, updateTaskTitle, updateTaskPriority, updateTaskDate, toggleTaskComplete, deleteTask, clearCompletedTasks, batchUpdateTasks, reorderTasks,
    addTests, addTest, updateTest, deleteTest,
    addProjects, addProject, updateProject, deleteProject,
    addSession, updateSession, deleteSession,
    addDeck, updateDeck, deleteDeck, addCardsToDeck, updateCardInDeck, deleteCardFromDeck, reviewCardInDeck,
    addVaultDocument, updateVaultDocument, deleteVaultDocument,
    addQuizAttempt, deleteQuizAttempt, recordCalibrationEntry,
    toggleFocusSession, setFocusSessionActive, exitFocusSession,
    createNewChatSession, selectChatSession, deleteChatSession, renameChatSession, updateChatSessionMeta, addChatMessage, clearChat,
    updateSettings, importDatabase, exportJSON, importJSON, compressDatabase, getStorageUsage, getFullStorageQuota, updateDraft,
    setSoundVolume, setSoundTimerDuration, playSound, toggleSound, keepOnlySound, setLayerVolume, applySoundPreset, saveCustomSoundMix, deleteCustomSoundMix, stopAudio,
    getAllBadges, triggerEasterEgg, markBrainstormUsed, t
  ]);

  const timerValue = useMemo(() => ({
    timer, soundTimeLeft, setTimerVisibility, toggleTimer, pauseTimer, resetTimer, addMinutesToTimer, setTimerMode, setActiveFocusTarget
  }), [timer, soundTimeLeft, setTimerVisibility, toggleTimer, pauseTimer, resetTimer, addMinutesToTimer, setTimerMode, setActiveFocusTarget]);

  return (
    <StudyContext.Provider value={studyValue}>
      <TimerContext.Provider value={timerValue}>
        {children}
      </TimerContext.Provider>
    </StudyContext.Provider>
  );
};

export const useStudy = () => {
  const context = useContext(StudyContext);
  if (context === undefined) {
    throw new Error('useStudy must be used within a StudyProvider');
  }
  return context;
};

export const useTimer = () => {
  const context = useContext(TimerContext);
  if (context === undefined) {
    throw new Error('useTimer must be used within a StudyProvider');
  }
  return context;
};
