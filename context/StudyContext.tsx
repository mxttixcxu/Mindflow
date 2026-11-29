import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode, useMemo, useRef } from 'react';
import { dbService } from '../services/DatabaseService';
import { syncService, countBundleItems, mergeUserBundles } from '../services/SyncService';
import { useAuth } from './AuthContext';
import { translations } from '../utils/translations';
import { normalizeDate, addDaysToLocalDate } from '../utils/dateUtils';
import { SOUND_FILES, getAdjustedVolume, playTimerChime } from '../utils/soundConfig';
import { calculateSM2, SM2Rating } from '../utils/sm2';
import { aggregateDailyStudyActivity } from '../utils/studyActivity';
import { 
  Task, Test, Project, Session, StudyDNA, Stats, AppSettings, PageDrafts, 
  TimerState, ChatSession, ChatMessage, SoundType, Badge, FlashcardDeck, Flashcard, AccentColor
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

interface StudyContextType {
  // Data
  tasks: Task[];
  tests: Test[];
  projects: Project[];
  sessions: Session[];
  decks: FlashcardDeck[];
  stats: Stats;
  
  // Actions
  addTasks: (tasks: Task[]) => void;
  addTask: (task: Task) => void;
  updateTaskTitle: (id: string, title: string) => void;
  updateTaskPriority: (id: string, priority: 'low' | 'medium' | 'high') => void;
  updateTaskDate: (id: string, date: string) => void;
  toggleTaskComplete: (id: string) => void;
  deleteTask: (id: string) => void;
  clearCompletedTasks: () => void;
  batchUpdateTasks: (updates: { id: string, changes: Partial<Task> }[]) => void;
  reorderTasks: (tasks: Task[]) => void;

  addTests: (tests: Test[]) => void;
  addTest: (test: Test) => void;
  updateTest: (id: string, updates: Partial<Test>) => void;
  deleteTest: (id: string) => void;

  addProjects: (projects: Project[]) => void;
  addProject: (project: Project) => void;
  updateProject: (id: string, updates: Partial<Project>) => void;
  deleteProject: (id: string) => void;

  addSession: (session: Session) => void;
  updateSession: (id: string, updates: Partial<Session>) => void;

  // Flashcard Decks (SM-2)
  addDeck: (deck: FlashcardDeck) => void;
  updateDeck: (id: string, updates: Partial<FlashcardDeck>) => void;
  deleteDeck: (id: string) => void;
  addCardsToDeck: (deckId: string, cards: Flashcard[]) => void;
  updateCardInDeck: (deckId: string, cardId: string, updates: Partial<Flashcard>) => void;
  deleteCardFromDeck: (deckId: string, cardId: string) => void;
  reviewCardInDeck: (deckId: string, cardId: string, rating: SM2Rating) => Flashcard | null;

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
  addChatMessage: (message: ChatMessage) => void;
  clearChat: () => void;

  // Settings & Drafts
  settings: AppSettings;
  updateSettings: (newSettings: Partial<AppSettings>) => void;
  isSettingsOpen: boolean;
  setIsSettingsOpen: (v: boolean) => void;
  importDatabase: (sql: string) => boolean;
  compressDatabase: () => boolean;
  getStorageUsage: () => number;
  drafts: PageDrafts;
  updateDraft: (key: keyof PageDrafts, value: any) => void;

  // Sounds (Centralized Audio Engine)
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
  soundTimeLeft: number;
  setSoundTimerDuration: (mins: number | null) => void;
  playSound: (sound: SoundType) => void;
  toggleSound: () => void;
  setLayerVolume: (sound: SoundType, vol: number) => void;
  applySoundPreset: (presetSounds: Partial<Record<SoundType, number>>) => void;
  stopAudio: () => void;

  // Multi-device & Cloud Sync
  syncStatus: 'idle' | 'syncing' | 'synced' | 'error';
  syncBackend: 'supabase' | 'local-server' | 'offline';
  syncLanUrls: string[];
  syncServerOutdated: boolean;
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
  setTimerVisibility: (v: boolean) => void;
  toggleTimer: () => void;
  resetTimer: () => void;
  addMinutesToTimer: (minutes: number) => void;
  setTimerMode: (mode: 'focus' | 'shortBreak' | 'longBreak') => void;
}

const StudyContext = createContext<StudyContextType | undefined>(undefined);
const TimerContext = createContext<TimerContextType | undefined>(undefined);

export const StudyProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { user, updateUserStats, refreshUserFromDb, applySyncedUser } = useAuth();
  
  // --- STATE ---
  const [tasks, setTasks] = useState<Task[]>([]);
  const [tests, setTests] = useState<Test[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [decks, setDecks] = useState<FlashcardDeck[]>([]);

  // --- SYNC STATE ---
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle');
  const [syncBackend, setSyncBackend] = useState<'supabase' | 'local-server' | 'offline'>('local-server');
  const [syncLanUrls, setSyncLanUrls] = useState<string[]>([]);
  const [syncServerOutdated, setSyncServerOutdated] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const syncDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isSyncingRef = useRef<boolean>(false);
  const userIdRef = useRef<string | null>(null);
  const settingsRef = useRef<AppSettings | null>(null);
  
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
      try {
          const a = localStorage.getItem('mindflow_accent') as AccentColor | null;
          if (a && ['violet', 'emerald', 'blue', 'amber', 'rose'].includes(a)) savedAccent = a;
      } catch {}
      return {
          theme: 'dark', 
          accentColor: savedAccent,
          language: 'it', 
          notifications: true,
          focusDuration: 25, 
          shortBreakDuration: 5, 
          longBreakDuration: 15,
          targetCfu: 180
      };
  });
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  
  const [drafts, setDrafts] = useState<PageDrafts>({ brainstormInput: '', chatInput: '', cardStudyCards: [] });
  
  const [timer, setTimer] = useState<TimerState>({ isActive: false, timeLeft: 25 * 60, isVisible: false, mode: 'focus' });
  
  // --- CENTRALIZED SOUND ENGINE STATE ---
  const [isSoundMenuOpen, setIsSoundMenuOpen] = useState(false);
  const [currentSound, setCurrentSound] = useState<SoundType>(() => {
      try {
          const saved = localStorage.getItem('mindflow_current_sound') as SoundType | null;
          return saved && SOUND_FILES[saved] ? saved : 'rainWindow';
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
          return Number.isFinite(saved) ? Math.max(0, Math.min(1, saved)) : 0.5;
      } catch {
          return 0.5;
      }
  });
  const [soundLoading, setSoundLoading] = useState<SoundType | null>(null);
  const [soundError, setSoundError] = useState<string | null>(null);
  const [soundTimerDuration, setSoundTimerDuration] = useState<number | null>(null);
  const [soundTimeLeft, setSoundTimeLeft] = useState<number>(0);

  const audioElementsRef = useRef<Map<SoundType, HTMLAudioElement>>(new Map());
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

  // Time ticker for dynamic stats (Energy recovery, Memory decay)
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

  // Interval to update 'now' every minute to keep stats alive
  useEffect(() => {
      const interval = setInterval(() => setNow(Date.now()), 60000); 
      return () => clearInterval(interval);
  }, []);

  // --- AUDIO ENGINE HELPERS ---
  const getOrCreateAudio = useCallback((sound: SoundType): HTMLAudioElement => {
      let audio = audioElementsRef.current.get(sound);
      if (!audio) {
          audio = new Audio(SOUND_FILES[sound]);
          audio.loop = true;
          audio.preload = 'auto';
          audioElementsRef.current.set(sound, audio);
      }
      return audio;
  }, []);

  const stopAllAudioElements = useCallback(() => {
      soundGenRef.current += 1;
      audioElementsRef.current.forEach((audio) => {
          try {
              audio.pause();
          } catch {
              // ignore
          }
      });
  }, []);

  const stopAudio = useCallback(() => {
      stopAllAudioElements();
      setIsSoundPlaying(false);
      setSoundLoading(null);
      setSoundTimerDuration(null);
      setSoundTimeLeft(0);
      setSoundError(null);
  }, [stopAllAudioElements]);

  const startSingleAudioElement = useCallback(async (sound: SoundType, layerVol: number, generation: number): Promise<boolean> => {
      const audio = getOrCreateAudio(sound);
      audio.loop = true;
      audio.volume = getAdjustedVolume(soundVolumeRef.current, sound, layerVol);

      if (audio.readyState < 3) {
          setSoundLoading(sound);
      }

      try {
          await audio.play();
          if (soundGenRef.current !== generation) {
              audio.pause();
              return false;
          }
          setSoundLoading(prev => (prev === sound ? null : prev));
          setSoundError(null);
          return true;
      } catch (err: any) {
          if (soundGenRef.current !== generation) return false;
          setSoundLoading(prev => (prev === sound ? null : prev));
          if (err?.name !== 'AbortError') {
              console.error('Audio playback error:', sound, err);
              setSoundError(sound);
          }
          return false;
      }
  }, [getOrCreateAudio]);

  const setSoundVolume = useCallback((v: number) => {
      const clamped = Math.max(0, Math.min(1, v));
      setSoundVolumeState(clamped);
      soundVolumeRef.current = clamped;
      try { localStorage.setItem('mindflow_sound_volume', String(clamped)); } catch {}

      const layers = activeSoundsRef.current;
      (Object.keys(layers) as SoundType[]).forEach((sound) => {
          const audio = audioElementsRef.current.get(sound);
          const layerVol = layers[sound];
          if (audio && layerVol !== undefined) {
              audio.volume = getAdjustedVolume(clamped, sound, layerVol);
          }
      });
  }, []);

  const setLayerVolume = useCallback((sound: SoundType, vol: number) => {
      const clamped = Math.max(0.05, Math.min(1, vol));
      setActiveSounds(prev => {
          if (prev[sound] === undefined) return prev;
          return { ...prev, [sound]: clamped };
      });
      const audio = audioElementsRef.current.get(sound);
      if (audio) {
          audio.volume = getAdjustedVolume(soundVolumeRef.current, sound, clamped);
      }
  }, []);

  const playSound = useCallback((sound: SoundType) => {
      setSoundError(null);

      if (isMixModeRef.current) {
          const currentLayers = { ...activeSoundsRef.current };
          const isCurrentlyActive = currentLayers[sound] !== undefined && isSoundPlayingRef.current;

          if (isCurrentlyActive) {
              const audio = audioElementsRef.current.get(sound);
              if (audio) audio.pause();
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

          // Limit mix to 4 concurrent sounds for performance & clarity
          const existingKeys = Object.keys(currentLayers) as SoundType[];
          if (existingKeys.length >= 4 && currentLayers[sound] === undefined) {
              const oldest = existingKeys[0];
              const oldestAudio = audioElementsRef.current.get(oldest);
              if (oldestAudio) oldestAudio.pause();
              delete currentLayers[oldest];
          }

          const layerVol = existingKeys.length === 0 ? 1 : 0.7;
          const nextLayers = { ...currentLayers, [sound]: layerVol };
          setCurrentSound(sound);
          try { localStorage.setItem('mindflow_current_sound', sound); } catch {}
          setActiveSounds(nextLayers);
          setIsSoundPlaying(true);

          const gen = soundGenRef.current;
          // Ensure any previously paused layers in the mix are also playing
          const toStart = isSoundPlayingRef.current
              ? [[sound, layerVol] as [SoundType, number]]
              : (Object.entries(nextLayers) as [SoundType, number][]);

          Promise.all(toStart.map(([s, lv]) => startSingleAudioElement(s, lv, gen))).then((results) => {
              if (soundGenRef.current !== gen) return;
              if (results.every(ok => !ok)) {
                  setIsSoundPlaying(false);
              } else {
                  updateUserStats(5, ['sound_engineer']);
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

      startSingleAudioElement(sound, 1, gen).then((ok) => {
          if (soundGenRef.current !== gen) return;
          if (!ok) {
              setIsSoundPlaying(false);
              setActiveSounds({});
          } else {
              updateUserStats(5, ['sound_engineer']);
          }
      });
  }, [startSingleAudioElement, stopAllAudioElements, stopAudio, updateUserStats]);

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
          Promise.all(layerEntries.map(([s, lv]) => startSingleAudioElement(s, lv, gen))).then((results) => {
              if (soundGenRef.current !== gen) return;
              if (results.every(ok => !ok)) {
                  setIsSoundPlaying(false);
              }
          });
      } else {
          playSound(currentSoundRef.current);
      }
  }, [playSound, startSingleAudioElement, stopAllAudioElements]);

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

      Promise.all(entries.map(([s, lv]) => startSingleAudioElement(s, lv, gen))).then((results) => {
          if (soundGenRef.current !== gen) return;
          if (results.every(ok => !ok)) {
              setIsSoundPlaying(false);
          } else {
              updateUserStats(5, ['sound_engineer']);
          }
      });
  }, [startSingleAudioElement, stopAllAudioElements, updateUserStats]);

  // Sound Sleep Timer Effect
  useEffect(() => {
      if (soundSleepTimerRef.current) {
          clearInterval(soundSleepTimerRef.current);
          soundSleepTimerRef.current = null;
      }
      if (soundTimerDuration && isSoundPlaying) {
          setSoundTimeLeft(soundTimerDuration * 60);
          soundSleepTimerRef.current = setInterval(() => {
              setSoundTimeLeft(prev => {
                  if (prev <= 1) {
                      stopAudio();
                      return 0;
                  }
                  return prev - 1;
              });
          }, 1000);
      } else if (!soundTimerDuration) {
          setSoundTimeLeft(0);
      }
      return () => {
          if (soundSleepTimerRef.current) {
              clearInterval(soundSleepTimerRef.current);
              soundSleepTimerRef.current = null;
          }
      };
  }, [soundTimerDuration, isSoundPlaying, stopAudio]);

  // Cleanup audio on provider unmount
  useEffect(() => {
      return () => {
          audioElementsRef.current.forEach((audio) => {
              try {
                  audio.pause();
                  audio.src = '';
              } catch {}
          });
          audioElementsRef.current.clear();
      };
  }, []);

  // Load Data on Mount/User Change
  useEffect(() => {
    if (user) {
        setTasks(dbService.getTasks(user.id));
        setTests(dbService.getTests(user.id));
        setProjects(dbService.getProjects(user.id));
        setSessions(dbService.getSessions(user.id));
        setDecks(dbService.getFlashcardDecks(user.id));
        setChatSessions(dbService.getChatSessions(user.id));
        
        const savedSettings = localStorage.getItem(`settings_${user.id}`);
        if (savedSettings) {
            try {
                const parsed = JSON.parse(savedSettings);
                setSettings(prev => ({ ...prev, ...parsed }));
                setTimer(prev => prev.isActive ? prev : {
                    ...prev,
                    timeLeft: (parsed.focusDuration || 25) * 60
                });
            } catch {}
        }
    } else {
        setTasks([]); setTests([]); setProjects([]); setSessions([]); setDecks([]);
        stopAudio();
        setIsSoundMenuOpen(false);
    }
  }, [user, stopAudio]);

  // Apply Theme & Accent Color Side Effects
  useEffect(() => {
      if (settings.theme === 'light') {
          document.body.classList.add('light-mode');
      } else {
          document.body.classList.remove('light-mode');
      }
  }, [settings.theme]);

  useEffect(() => {
      const accent = settings.accentColor || 'violet';
      document.documentElement.setAttribute('data-accent', accent);
      try { localStorage.setItem('mindflow_accent', accent); } catch {}
  }, [settings.accentColor]);

  useEffect(() => {
      settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
      userIdRef.current = user?.id || null;
  }, [user?.id]);

  // --- MULTI-DEVICE & CLOUD SYNC ENGINE ---
  const reloadLocalStateForUser = useCallback((userId: string) => {
      setTasks(dbService.getTasks(userId));
      setTests(dbService.getTests(userId));
      setProjects(dbService.getProjects(userId));
      setSessions(dbService.getSessions(userId));
      setDecks(dbService.getFlashcardDecks(userId));
      setChatSessions(dbService.getChatSessions(userId));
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
      const activeUserId = userIdRef.current;
      if (!activeUserId) return false;
      if (isSyncingRef.current) return false;

      const userRec = dbService.getUserById(activeUserId);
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
                  return false;
              }
          }

          const localTs = Number(localStorage.getItem(`mindflow_sync_ts_${activeUserId}`) || '0');
          const localEditAt = Number(localStorage.getItem(`mindflow_local_edit_${activeUserId}`) || '0');
          const hasLocalUnsyncedEdits = localEditAt > localTs;

          // 1. Check remote state (lightweight check when polling & no local edits)
          const sinceTs = mode === 'poll' && !hasLocalUnsyncedEdits && localTs > 0 ? localTs : undefined;
          const remoteRes = await syncService.remoteAuth(userRec.email, userRec.password, sinceTs);

          if (remoteRes.serverOutdated) {
              setSyncServerOutdated(true);
              setSyncBackend('offline');
              setSyncStatus('error');
              return false;
          }
          setSyncServerOutdated(false);

          if (remoteRes.found && remoteRes.authorized && remoteRes.unchanged && !hasLocalUnsyncedEdits) {
              setSyncStatus('synced');
              if (remoteRes.updatedAt) setLastSyncedAt(remoteRes.updatedAt);
              return true;
          }

          const localBundle = dbService.exportUserBundle(activeUserId, settingsRef.current || undefined);
          if (!localBundle) {
              setSyncStatus('idle');
              return false;
          }

          const applyPulledBundle = (bundleToImport: typeof localBundle) => {
              const imported = dbService.importUserBundle(bundleToImport);
              const ts = bundleToImport.updatedAt || Date.now();
              localStorage.setItem(`mindflow_sync_ts_${imported.id}`, String(ts));
              localStorage.setItem(`mindflow_local_edit_${imported.id}`, String(ts));
              if (imported.id !== activeUserId) {
                  userIdRef.current = imported.id;
                  applySyncedUser(imported);
              }
              reloadLocalStateForUser(imported.id);
              setLastSyncedAt(ts);
              setSyncStatus('synced');
          };

          const pushLocal = async (bundleToPush: typeof localBundle): Promise<boolean> => {
              const res = await syncService.pushBundle(bundleToPush);
              setSyncBackend(res.target);
              if (res.serverOutdated) setSyncServerOutdated(true);
              if (res.ok) {
                  const ts = bundleToPush.updatedAt || Date.now();
                  localStorage.setItem(`mindflow_sync_ts_${bundleToPush.user.id}`, String(ts));
                  localStorage.setItem(`mindflow_local_edit_${bundleToPush.user.id}`, String(ts));
                  setLastSyncedAt(ts);
                  setSyncStatus('synced');
                  return true;
              }
              setSyncStatus('error');
              return false;
          };

          // Case A: Account doesn't exist on server yet -> push immediately!
          if (!remoteRes.found || !remoteRes.authorized || !remoteRes.bundle) {
              return await pushLocal(localBundle);
          }

          const remote = remoteRes.bundle;
          const localCount = countBundleItems(localBundle);
          const remoteCount = countBundleItems(remote);

          // Case B: First sync ever on this device (localTs === 0)
          if (localTs === 0) {
              if (localCount === 0 && remoteCount > 0) {
                  applyPulledBundle(remote);
                  return true;
              }
              if (localCount > 0 && remoteCount === 0) {
                  return await pushLocal(localBundle);
              }
              if (localCount > 0 && remoteCount > 0) {
                  const merged = mergeUserBundles(localBundle, remote);
                  applyPulledBundle(merged);
                  return await pushLocal(merged);
              }
              if ((remote.updatedAt || 0) > (localBundle.updatedAt || 0)) {
                  applyPulledBundle(remote);
                  return true;
              }
              return await pushLocal(localBundle);
          }

          // Case C: Ongoing sync (localTs > 0)
          const hasRemoteChanges = (remote.updatedAt || 0) > localTs;

          if (hasRemoteChanges && hasLocalUnsyncedEdits) {
              const merged = mergeUserBundles(localBundle, remote);
              applyPulledBundle(merged);
              return await pushLocal(merged);
          }

          if (hasRemoteChanges) {
              applyPulledBundle(remote);
              return true;
          }

          if (hasLocalUnsyncedEdits || mode === 'full') {
              return await pushLocal(localBundle);
          }

          setSyncStatus('synced');
          return true;
      } catch {
          setSyncStatus('error');
          return false;
      } finally {
          isSyncingRef.current = false;
      }
  }, [applySyncedUser, reloadLocalStateForUser]);

  const syncNow = useCallback(() => performSync('full'), [performSync]);

  const scheduleDebouncedPush = useCallback((targetUserId: string) => {
      const editTs = Date.now();
      try {
          localStorage.setItem(`mindflow_local_edit_${targetUserId}`, String(editTs));
      } catch {}

      if (syncDebounceRef.current) clearTimeout(syncDebounceRef.current);
      syncDebounceRef.current = setTimeout(async () => {
          const activeId = userIdRef.current;
          if (!activeId) return;
          if (isSyncingRef.current) {
              scheduleDebouncedPush(activeId);
              return;
          }
          isSyncingRef.current = true;
          try {
              const bundle = dbService.exportUserBundle(activeId, settingsRef.current || undefined);
              if (!bundle) return;
              setSyncStatus('syncing');
              const res = await syncService.pushBundle(bundle);
              setSyncBackend(res.target);
              if (res.serverOutdated) setSyncServerOutdated(true);
              if (res.ok) {
                  localStorage.setItem(`mindflow_sync_ts_${activeId}`, String(bundle.updatedAt));
                  localStorage.setItem(`mindflow_local_edit_${activeId}`, String(bundle.updatedAt));
                  setLastSyncedAt(bundle.updatedAt);
                  setSyncStatus('synced');
              } else {
                  setSyncStatus('error');
              }
          } finally {
              isSyncingRef.current = false;
          }
      }, 900);
  }, []);

  // Initial sync on login + debounced auto-push on local DB changes + live 6s poll + focus/online pull
  useEffect(() => {
      const activeId = user?.id;
      if (!activeId) return;
      userIdRef.current = activeId;

      // Immediately sync Mac/iPhone on boot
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
      }, 6000);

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
  }, [user?.id, performSync, scheduleDebouncedPush]);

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
      if (user && currentChatSessionId) {
          setCurrentChatHistory(dbService.getChatHistory(user.id, currentChatSessionId));
          currentChatSessionIdRef.current = currentChatSessionId;
      } else {
          setCurrentChatHistory([]);
          currentChatSessionIdRef.current = null;
      }
  }, [currentChatSessionId, user]);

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

      // Unified Daily Activity Map (Focus Sessions + Flashcards SM-2 + Simulated Exams + Balanced Tasks)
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
      // Fallback ensure focusOnlyMinutes is always included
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

      // --- DYNAMIC MULTI-MODAL BURNOUT & ENERGY SIMULATION ---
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
              const recovery = gapMins * 1.15;
              sessionLoad = Math.max(0, sessionLoad - recovery);
          }

          const effectiveDuration = Math.min(duration, 180);
          sessionLoad += effectiveDuration;
          lastEnd = finish;
      });

      if (lastEnd > 0) {
          const gapSinceLast = Math.max(0, (now - lastEnd) / (1000 * 60));
          const recovery = gapSinceLast * 1.15;
          sessionLoad = Math.max(0, sessionLoad - recovery);
      }

      // Today's Flashcards & Simulated Exams cognitive load (with natural time-decay recovery)
      const todayActivity = activityMap.get(today);
      let latestFlashcardTs = 0;
      let latestTodayFlashcardTs = 0;
      const startOfTodayTs = new Date(`${today}T00:00:00`).getTime();

      allCards.forEach(c => {
          if (c.lastReviewedAt && c.lastReviewedAt > latestFlashcardTs) {
              latestFlashcardTs = c.lastReviewedAt;
          }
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
      const flashcardDecay = Math.max(0.35, 1 - hoursSinceLastCardToday * 0.12);
      const flashcardLoad = todayFlashcards * 1.5 * flashcardDecay;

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
      const examDecay = Math.max(0.4, 1 - hoursSinceLastExamToday * 0.12);
      const examLoad = (todayActivity?.examMins || 0) * 1.25 * examDecay;

      const taskFrictionLoad = Math.min(18, (todayActivity?.tasksCompleted || 0) * 3);
      const todayLoad = sessionLoad + flashcardLoad + examLoad + taskFrictionLoad;

      // Multi-day cumulative fatigue over last 7 days
      let heavyDaysLast7 = 0;
      let activeDaysLast7 = 0;
      for (let i = 0; i < 7; i++) {
          const dStr = addDaysToLocalDate(today, -i);
          const dAct = activityMap.get(dStr);
          if (dAct && dAct.score >= 60) activeDaysLast7++;
          if (dAct && (dAct.realStudyMins >= 150 || dAct.score >= 165)) heavyDaysLast7++;
      }
      const noRestWeekPenalty = activeDaysLast7 >= 7 && heavyDaysLast7 >= 2 ? 15 : 0;
      const multiDayFatigue = Math.min(
          55,
          (heavyDaysLast7 >= 3 ? (heavyDaysLast7 - 2) * 14 : 0) + noRestWeekPenalty
      );

      const effectiveLoad = Math.round(todayLoad + multiDayFatigue + lateNightStrain);
      const burnoutScore = Math.min(100, Math.round((effectiveLoad / 280) * 100));

      let burnoutRisk: StudyDNA['burnoutRisk'] = 'Low';
      if (burnoutScore >= 82) burnoutRisk = 'Critical';
      else if (burnoutScore >= 60) burnoutRisk = 'High';
      else if (burnoutScore >= 35) burnoutRisk = 'Moderate';

      let computedEnergy = Math.round(100 - (burnoutScore * 0.72) + Math.min(12, streak * 1.5));
      computedEnergy = Math.max(10, Math.min(100, computedEnergy));

      // MEMORY DECAY (refreshed by Focus sessions, Flashcards & Simulated Exams)
      const latestAnyExamTs = simulatedExams.reduce((mx, ex) => Math.max(mx, ex.completedAt || 0), 0);
      const effectiveLastTs = Math.max(lastSessionTs, latestFlashcardTs, latestAnyExamTs);
      const hoursSinceLastActivity = effectiveLastTs > 0 ? Math.max(0, (now - effectiveLastTs) / (1000 * 60 * 60)) : 0;
      const hasActiveStudy = totalSessions > 0 || totalFlashcardReviews > 0 || simulatedExams.length > 0;
      let memoryHealth = 100;
      if (hasActiveStudy) {
          memoryHealth = Math.max(15, 100 - (hoursSinceLastActivity * 1.8));
          if (streak >= 5) memoryHealth += 15;
          memoryHealth = Math.min(100, memoryHealth);
      }

      // TASK DISCIPLINE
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
      let disciplineScore = Math.round((taskRatio * 0.8) + streakBonus);
      disciplineScore = Math.min(100, disciplineScore);

      // REAL EXAM WEIGHTED GRADE CALCULATION
      const gradedTests = tests.filter(t => ((t.grade !== undefined && t.grade !== null) || t.cumLaude) && t.type !== 'simulation');
      let weightedSum = 0;
      let totalWeights = 0;
      let highGradesCount = 0;

      gradedTests.forEach(t => {
          const max = Number(t.maxScore) && Number(t.maxScore) > 0 ? Number(t.maxScore) : 30;
          let gradeVal = 0;
          if (t.cumLaude) gradeVal = max;
          else if (t.grade !== undefined && t.grade !== null) gradeVal = Number(t.grade);

          const normalizedGrade = (gradeVal / max) * 30;
          if (normalizedGrade >= 25) highGradesCount++;

          const weight = Number(t.cfu) || 6;
          weightedSum += normalizedGrade * weight;
          totalWeights += weight;
      });
      const averageGrade = totalWeights > 0 ? weightedSum / totalWeights : 0;

      // SIMULATED EXAM AVERAGE
      const gradedSims = simulatedExams.filter(s => s.grade !== undefined && s.grade !== null && !isNaN(Number(s.grade)));
      const avgSimScorePct = gradedSims.length > 0
          ? (gradedSims.reduce((acc, s) => acc + ((Number(s.grade) / (Number(s.maxScore) || 30)) * 100), 0) / gradedSims.length)
          : null;

      // SM-2 FLASHCARD RETENTION & MASTERY SCORE
      let flashcardRetentionPct: number | null = null;
      if (reviewedCards.length > 0) {
          const avgEase = reviewedCards.reduce((acc, c) => acc + (Number(c.easeFactor) || 2.5), 0) / reviewedCards.length;
          const masteredRatio = reviewedCards.filter(c => (c.repetitions || 0) >= 2).length / reviewedCards.length;
          const easeNormalized = Math.max(0, Math.min(1, (avgEase - 1.3) / 1.4));
          flashcardRetentionPct = Math.round(Math.min(100, easeNormalized * 65 + masteredRatio * 35));
      }

      // 5 DISTINCT RADAR METRICS
      // 1. Attention (distraction-free focus stamina + active recall focus)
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

      // 2. Memory (blends SM-2 Flashcard Retention + Simulated Exams + Real Grades + Recency)
      const memSignals: { val: number; w: number }[] = [];
      if (flashcardRetentionPct !== null) memSignals.push({ val: flashcardRetentionPct, w: 0.45 });
      if (avgSimScorePct !== null) memSignals.push({ val: Math.min(100, avgSimScorePct), w: 0.30 });
      if (gradedTests.length > 0) memSignals.push({ val: Math.min(100, (averageGrade / 30) * 100), w: 0.35 });
      if (hasActiveStudy) memSignals.push({ val: memoryHealth, w: 0.25 });

      const memoryMetric = memSignals.length > 0
          ? Math.round(
              memSignals.reduce((acc, s) => acc + s.val * s.w, 0) /
              memSignals.reduce((acc, s) => acc + s.w, 0)
            )
          : 50;

      // 3. Consistency (14-day active ratio + current streak)
      let activeDaysLast14 = 0;
      for (let i = 0; i < 14; i++) {
          const dStr = addDaysToLocalDate(today, -i);
          const dAct = activityMap.get(dStr);
          if (dAct && dAct.score > 0) activeDaysLast14++;
      }
      const consistencyMetric = Math.min(100, Math.round((activeDaysLast14 / 14) * 70 + Math.min(30, streak * 4)));

      // 4. Efficiency (Focus ratings + Simulated exam performance + Flashcard retention + Task execution)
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
          ? Math.round(
              effSignals.reduce((acc, s) => acc + s.val * s.w, 0) /
              effSignals.reduce((acc, s) => acc + s.w, 0)
            )
          : 0;

      // CHRONOTYPE (uses ALL timestamped study activity: Focus Sessions, Flashcards & Simulated Exams)
      const allStudyTimestamps: number[] = [];
      completedSessions.forEach(s => { if (s.timestamp) allStudyTimestamps.push(s.timestamp); });
      allCards.forEach(c => { if (c.lastReviewedAt) allStudyTimestamps.push(c.lastReviewedAt); });
      simulatedExams.forEach(ex => { if (ex.completedAt) allStudyTimestamps.push(ex.completedAt); });

      let chronotype: StudyDNA['chronotype'] = 'Undetermined';
      if (allStudyTimestamps.length >= 2) {
          let morning = 0;
          let afternoon = 0;
          let night = 0;
          allStudyTimestamps.forEach(ts => {
              const h = new Date(ts).getHours();
              if (h >= 5 && h < 12) morning++;
              else if (h >= 12 && h < 19) afternoon++;
              else night++;
          });
          const totalTs = allStudyTimestamps.length;
          if (morning / totalTs >= 0.45) chronotype = 'Morning Lark';
          else if (night / totalTs >= 0.45) chronotype = 'Night Owl';
          else if (afternoon / totalTs >= 0.45) chronotype = 'Afternoon Power';
          else chronotype = 'Flexible';
      } else if (hasActiveStudy) {
          chronotype = 'Flexible';
      }

      // LEARNING STYLE (inferred from Focus vs Flashcards vs Simulated Exams mix)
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

      if (user.level >= 5 && !hasBadge('scholar_apprentice')) badgesToAward.push('scholar_apprentice');
      if (user.level >= 10 && !hasBadge('scholar_supreme')) badgesToAward.push('scholar_supreme');
      if (user.level >= 20 && !hasBadge('scholar_master')) badgesToAward.push('scholar_master');
      if (user.level >= 50 && !hasBadge('scholar_grandmaster')) badgesToAward.push('scholar_grandmaster');

      if (badgesToAward.length > 0) {
          updateUserStats(badgesToAward.length * 10, badgesToAward);
      }

  }, [tasks, sessions, tests, decks, user, projects, updateUserStats, now]);

  // --- ACTIONS ---
  const t = useCallback((key: string) => {
      const keys = key.split('.');
      let val: any = translations[settings.language];
      for (const k of keys) {
          val = val?.[k];
      }
      if (val !== undefined && val !== null) return val;
      let fallback: any = translations['it'];
      for (const k of keys) {
          fallback = fallback?.[k];
      }
      if (fallback !== undefined && fallback !== null) return fallback;
      let enFallback: any = translations['en'];
      for (const k of keys) {
          enFallback = enFallback?.[k];
      }
      return enFallback || key;
  }, [settings.language]);

  const updateSettings = useCallback((updates: Partial<AppSettings>) => {
      setSettings(prev => {
          const next = { ...prev, ...updates };
          settingsRef.current = next;
          if (user) {
              localStorage.setItem(`settings_${user.id}`, JSON.stringify(next));
              scheduleDebouncedPush(user.id);
          }
          // Keep idle timer synced with updated durations
          if (updates.focusDuration !== undefined || updates.shortBreakDuration !== undefined || updates.longBreakDuration !== undefined) {
              setTimer(curr => {
                  if (curr.isActive) return curr;
                  const dur = curr.mode === 'focus'
                      ? next.focusDuration
                      : curr.mode === 'shortBreak'
                          ? next.shortBreakDuration
                          : next.longBreakDuration;
                  return { ...curr, timeLeft: dur * 60, endTime: undefined };
              });
          }
          return next;
      });
  }, [user, scheduleDebouncedPush]);

  const importDatabase = (sql: string) => dbService.importFromSQL(sql);
  const compressDatabase = () => dbService.compressDatabase();
  const getStorageUsage = () => dbService.getStorageUsage();

  const addTasks = useCallback((newTasks: Task[]) => {
      if(!user) return;
      const sanitized = newTasks.map(t => ({
          ...t,
          date: t.date && t.date !== 'null' ? normalizeDate(t.date) : getLocalDate()
      }));
      const current = dbService.getTasks(user.id);
      const next = [...current, ...sanitized];
      dbService.setTasks(user.id, next);
      setTasks(next);
  }, [user]);
  const addTask = useCallback((task: Task) => addTasks([task]), [addTasks]);
  const batchUpdateTasks = useCallback((updates: { id: string, changes: Partial<Task> }[]) => {
      if(!user) return;
      const current = dbService.getTasks(user.id);
      const newTasks = current.map(t => {
          const update = updates.find(u => u.id === t.id);
          if (!update) return t;
          const nextChanges = { ...update.changes };
          if (nextChanges.date && nextChanges.date !== 'null') {
              nextChanges.date = normalizeDate(nextChanges.date);
          }
          return { ...t, ...nextChanges };
      });
      dbService.setTasks(user.id, newTasks);
      setTasks(newTasks);
  }, [user]);
  const updateTaskTitle = useCallback((id: string, title: string) => batchUpdateTasks([{ id, changes: { title } }]), [batchUpdateTasks]);
  const updateTaskPriority = useCallback((id: string, priority: any) => batchUpdateTasks([{ id, changes: { priority } }]), [batchUpdateTasks]);
  const updateTaskDate = useCallback((id: string, date: string) => batchUpdateTasks([{ id, changes: { date } }]), [batchUpdateTasks]);
  const toggleTaskComplete = useCallback((id: string) => {
      if(!user) return;
      const current = dbService.getTasks(user.id);
      const task = current.find(t => t.id === id);
      if(task) {
          const nextCompleted = !task.completed;
          batchUpdateTasks([{
              id,
              changes: {
                  completed: nextCompleted,
                  completedDate: nextCompleted ? getLocalDate() : undefined
              }
          }]);
      }
  }, [user, batchUpdateTasks]);
  const deleteTask = useCallback((id: string) => {
      if(!user) return;
      const current = dbService.getTasks(user.id);
      const newTasks = current.filter(t => t.id !== id);
      dbService.setTasks(user.id, newTasks);
      setTasks(newTasks);
  }, [user]);
  const clearCompletedTasks = useCallback(() => {
      if(!user) return;
      const current = dbService.getTasks(user.id);
      const newTasks = current.filter(t => !t.completed);
      dbService.setTasks(user.id, newTasks);
      setTasks(newTasks);
  }, [user]);
  const reorderTasks = useCallback((reorderedSubset: Task[]) => {
      if(!user) return;
      const current = dbService.getTasks(user.id);
      const orderMap = new Map(reorderedSubset.map((t, idx) => [t.id, idx]));
      const mergedTasks = current.map(t =>
          orderMap.has(t.id) ? { ...t, order: orderMap.get(t.id) } : t
      );
      dbService.setTasks(user.id, mergedTasks);
      setTasks(mergedTasks);
  }, [user]);

  const addTests = useCallback((newTests: Test[]) => {
      if(!user) return;
      const current = dbService.getTests(user.id);
      const next = [...current, ...newTests];
      dbService.setTests(user.id, next);
      setTests(next);
  }, [user]);
  const addTest = useCallback((test: Test) => addTests([test]), [addTests]);
  const updateTest = useCallback((id: string, updates: Partial<Test>) => {
      if(!user) return;
      const current = dbService.getTests(user.id);
      const newTests = current.map(t => t.id === id ? { ...t, ...updates } : t);
      dbService.setTests(user.id, newTests);
      setTests(newTests);
  }, [user]);
  const deleteTest = useCallback((id: string) => {
      if(!user) return;
      const current = dbService.getTests(user.id);
      const newTests = current.filter(t => t.id !== id);
      dbService.setTests(user.id, newTests);
      setTests(newTests);
  }, [user]);

  const addProjects = useCallback((newProjs: Project[]) => {
      if(!user) return;
      const current = dbService.getProjects(user.id);
      const next = [...current, ...newProjs];
      dbService.setProjects(user.id, next);
      setProjects(next);
  }, [user]);
  const addProject = useCallback((p: Project) => addProjects([p]), [addProjects]);
  const updateProject = useCallback((id: string, updates: Partial<Project>) => {
      if(!user) return;
      const current = dbService.getProjects(user.id);
      const newProjs = current.map(p => p.id === id ? { ...p, ...updates } : p);
      dbService.setProjects(user.id, newProjs);
      setProjects(newProjs);
  }, [user]);
  const deleteProject = useCallback((id: string) => {
      if(!user) return;
      const current = dbService.getProjects(user.id);
      const newProjs = current.filter(p => p.id !== id);
      dbService.setProjects(user.id, newProjs);
      setProjects(newProjs);

      // Also clean up tasks belonging exclusively to this deleted project
      const currentTasks = dbService.getTasks(user.id);
      const cleanedTasks = currentTasks.filter(t => t.projectId !== id);
      if (cleanedTasks.length !== currentTasks.length) {
          dbService.setTasks(user.id, cleanedTasks);
          setTasks(cleanedTasks);
      }
  }, [user]);

  const addSession = useCallback((session: Session) => {
      if(!user) return;
      const current = dbService.getSessions(user.id);
      const newSessions = [...current, session];
      dbService.setSessions(user.id, newSessions);
      setSessions(newSessions);
  }, [user]);
  const updateSession = useCallback((id: string, updates: Partial<Session>) => {
    if(!user) return;
    const current = dbService.getSessions(user.id);
    const newSessions = current.map(s => s.id === id ? { ...s, ...updates } : s);
    dbService.setSessions(user.id, newSessions);
    setSessions(newSessions);
  }, [user]);

  // FLASHCARD DECKS (SM-2 PERSISTENT LIBRARY)
  const addDeck = useCallback((deck: FlashcardDeck) => {
    if (!user) return;
    const current = dbService.getFlashcardDecks(user.id);
    const next = [deck, ...current];
    dbService.setFlashcardDecks(user.id, next);
    setDecks(next);
  }, [user]);

  const updateDeck = useCallback((id: string, updates: Partial<FlashcardDeck>) => {
    if (!user) return;
    const current = dbService.getFlashcardDecks(user.id);
    const next = current.map(d => d.id === id ? { ...d, ...updates, updatedAt: Date.now() } : d);
    dbService.setFlashcardDecks(user.id, next);
    setDecks(next);
  }, [user]);

  const deleteDeck = useCallback((id: string) => {
    if (!user) return;
    const current = dbService.getFlashcardDecks(user.id);
    const next = current.filter(d => d.id !== id);
    dbService.setFlashcardDecks(user.id, next);
    setDecks(next);
  }, [user]);

  const addCardsToDeck = useCallback((deckId: string, newCards: Flashcard[]) => {
    if (!user || newCards.length === 0) return;
    const current = dbService.getFlashcardDecks(user.id);
    const next = current.map(d =>
      d.id === deckId ? { ...d, cards: [...d.cards, ...newCards], updatedAt: Date.now() } : d
    );
    dbService.setFlashcardDecks(user.id, next);
    setDecks(next);
  }, [user]);

  const updateCardInDeck = useCallback((deckId: string, cardId: string, updates: Partial<Flashcard>) => {
    if (!user) return;
    const current = dbService.getFlashcardDecks(user.id);
    const next = current.map(d =>
      d.id === deckId
        ? {
            ...d,
            cards: d.cards.map(c => c.id === cardId ? { ...c, ...updates } : c),
            updatedAt: Date.now()
          }
        : d
    );
    dbService.setFlashcardDecks(user.id, next);
    setDecks(next);
  }, [user]);

  const deleteCardFromDeck = useCallback((deckId: string, cardId: string) => {
    if (!user) return;
    const current = dbService.getFlashcardDecks(user.id);
    const next = current.map(d =>
      d.id === deckId
        ? { ...d, cards: d.cards.filter(c => c.id !== cardId), updatedAt: Date.now() }
        : d
    );
    dbService.setFlashcardDecks(user.id, next);
    setDecks(next);
  }, [user]);

  const reviewCardInDeck = useCallback((deckId: string, cardId: string, rating: SM2Rating): Flashcard | null => {
    if (!user) return null;
    const today = getLocalDate();
    const current = dbService.getFlashcardDecks(user.id);
    let updatedCard: Flashcard | null = null;
    const next = current.map(d => {
      if (d.id !== deckId) return d;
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
          updatedCard = {
            ...calculateSM2(c, rating, today),
            reviewDates: trimmedDates,
          };
          return updatedCard;
        })
      };
    });
    dbService.setFlashcardDecks(user.id, next);
    setDecks(next);
    return updatedCard;
  }, [user]);

  // FOCUS SESSION ACTIONS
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

  // Global Keyboard Shortcuts for Focus Session & Modals
  useEffect(() => {
      const handleKeyDown = (e: KeyboardEvent) => {
          if (e.key === 'Escape') {
              if (isSettingsOpen) {
                  setIsSettingsOpen(false);
                  return;
              }
              if (isSoundMenuOpen) {
                  setIsSoundMenuOpen(false);
                  return;
              }
              if (isFocusSessionActive) {
                  exitFocusSession();
              }
          }
          if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'f' || e.key === 'F')) {
              e.preventDefault();
              toggleFocusSession();
          }
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFocusSessionActive, isSettingsOpen, isSoundMenuOpen, exitFocusSession, toggleFocusSession]);

  const createNewChatSession = async (title: string) => {
      if(!user) return '';
      const session = dbService.createChatSession(user.id, title);
      setChatSessions(prev => [session, ...prev]);
      setCurrentChatSessionId(session.id);
      currentChatSessionIdRef.current = session.id;
      return session.id;
  };
  const selectChatSession = (id: string) => {
      setCurrentChatSessionId(id);
      currentChatSessionIdRef.current = id;
  };
  const deleteChatSession = (id: string) => {
      if(!user) return;
      dbService.deleteChatSession(user.id, id);
      setChatSessions(prev => prev.filter(s => s.id !== id));
      if(currentChatSessionId === id) {
          setCurrentChatSessionId(null);
          currentChatSessionIdRef.current = null;
      }
  };
  const renameChatSession = (id: string, title: string) => {
      if(!user) return;
      dbService.updateChatSession(user.id, id, { title });
      setChatSessions(prev => prev.map(s => s.id === id ? { ...s, title } : s));
  };
  const addChatMessage = (msg: ChatMessage) => {
      if(!user) return;
      dbService.addChatMessage(user.id, msg);
      
      if(msg.sessionId === currentChatSessionIdRef.current) {
          setCurrentChatHistory(prev => [...prev, msg]);
      }
      
      if(msg.sessionId) {
          setChatSessions(prev => {
              const idx = prev.findIndex(s => s.id === msg.sessionId);
              if(idx === -1) return prev;
              const newSessions = [...prev];
              newSessions[idx] = { ...newSessions[idx], updatedAt: Date.now() };
              return newSessions.sort((a,b) => b.updatedAt - a.updatedAt);
          });
      }
  };
  const clearChat = () => {
      if(!user || !currentChatSessionId) return;
      dbService.clearSessionMessages(user.id, currentChatSessionId);
      setCurrentChatHistory([]);
  };

  const updateDraft = useCallback((key: keyof PageDrafts, value: any) => {
      setDrafts(prev => {
          if (prev[key] === value) return prev;
          return { ...prev, [key]: value };
      });
  }, []);

  // --- DRIFT-PROOF GLOBAL TIMER LOGIC WITH WEB AUDIO CHIME & NOTIFICATIONS ---
  const sendGlobalNotification = useCallback((title: string, body: string) => {
     if (settings.notifications && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        new Notification(title, { body, icon: '/favicon.ico' });
     }
  }, [settings.notifications]);

  // Prevent accidental close when Global Timer is running
  useEffect(() => {
      const handleBeforeUnload = (e: BeforeUnloadEvent) => {
          if (timer.isActive) {
              e.preventDefault();
              e.returnValue = '';
          }
      };
      
      if (timer.isActive) {
          window.addEventListener('beforeunload', handleBeforeUnload);
      }
      
      return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [timer.isActive]);

  useEffect(() => {
      if (!timer.isActive || !timer.endTime) return;

      const interval = setInterval(() => {
          const remaining = Math.max(0, Math.ceil((timer.endTime! - Date.now()) / 1000));
          if (remaining <= 0) {
              clearInterval(interval);
              if (settings.notifications) {
                  playTimerChime(timer.mode === 'focus' ? 'focus' : 'break');
              }
              sendGlobalNotification(t('nav.timer'), t('activeSession.focus') + " " + t('common.completed'));
              
              if (timer.mode === 'focus') {
                  const duration = settings.focusDuration;
                  const newSession: Session = {
                      id: generateId(),
                      title: "Quick Focus",
                      date: getLocalDate(),
                      durationMinutes: duration,
                      completed: true,
                      timestamp: Date.now(),
                      preSession: { method: 'Timer', when: new Date().toLocaleTimeString(), why: 'Quick Focus' },
                      postSession: { certainty: 'Definite', efficiencyRating: 8 }
                  };
                  addSession(newSession);
                  updateUserStats(Math.max(10, duration * 2));
              }

              setTimer(prev => ({ ...prev, isActive: false, timeLeft: 0, endTime: undefined }));
          } else {
              setTimer(prev => (prev.timeLeft === remaining ? prev : { ...prev, timeLeft: remaining }));
          }
      }, 250);

      return () => clearInterval(interval);
  }, [timer.isActive, timer.endTime, timer.mode, settings, addSession, updateUserStats, t, sendGlobalNotification]);

  const toggleTimer = useCallback(() => {
      if (typeof Notification !== 'undefined' && Notification.permission !== 'granted' && Notification.permission !== 'denied') {
          Notification.requestPermission().catch(() => {});
      }
      setTimer(prev => {
          if (prev.isActive) {
              return { ...prev, isActive: false, endTime: undefined };
          }
          const dur = prev.mode === 'focus' ? settings.focusDuration : prev.mode === 'shortBreak' ? settings.shortBreakDuration : settings.longBreakDuration;
          const secondsToRun = prev.timeLeft > 0 ? prev.timeLeft : dur * 60;
          return {
              ...prev,
              isActive: true,
              timeLeft: secondsToRun,
              endTime: Date.now() + secondsToRun * 1000
          };
      });
  }, [settings.focusDuration, settings.shortBreakDuration, settings.longBreakDuration]);

  const resetTimer = useCallback(() => setTimer(prev => {
      const dur = prev.mode === 'focus' ? settings.focusDuration : prev.mode === 'shortBreak' ? settings.shortBreakDuration : settings.longBreakDuration;
      return { ...prev, isActive: false, timeLeft: dur * 60, endTime: undefined };
  }), [settings.focusDuration, settings.shortBreakDuration, settings.longBreakDuration]);

  const addMinutesToTimer = useCallback((minutes: number) => {
      const deltaSeconds = minutes * 60;
      setTimer(prev => {
          const nextTime = Math.max(60, prev.timeLeft + deltaSeconds);
          return {
              ...prev,
              timeLeft: nextTime,
              endTime: prev.isActive ? Date.now() + nextTime * 1000 : undefined
          };
      });
  }, []);

  const setTimerMode = useCallback((mode: 'focus' | 'shortBreak' | 'longBreak') => {
      const dur = mode === 'focus' ? settings.focusDuration : mode === 'shortBreak' ? settings.shortBreakDuration : settings.longBreakDuration;
      setTimer(prev => ({ ...prev, mode, isActive: false, timeLeft: dur * 60, endTime: undefined }));
  }, [settings.focusDuration, settings.shortBreakDuration, settings.longBreakDuration]);

  const setTimerVisibility = useCallback((isVisible: boolean) => setTimer(prev => ({ ...prev, isVisible })), []);

  const getAllBadges = () => {
      const all: Badge[] = [];
      const lang = translations[settings.language]?.achievements || translations['en'].achievements;
      const en = translations['en'].achievements;
      Object.keys(en).forEach(key => {
          const icon = BADGE_ICONS[key] || '🏆';
          const entry = (lang as any)[key] || (en as any)[key];
          all.push({ id: key, name: entry.name, description: entry.desc, icon });
      });
      return all;
  };
  const triggerEasterEgg = (id: string) => {
      if(user && !user.badges.some(b => b.id === id)) updateUserStats(50, [id]);
  };
  const markBrainstormUsed = () => {
      if(user && !user.badges.some(b => b.id === 'planner_elite')) updateUserStats(20, ['planner_elite']);
  };

  // Memoize StudyContext Value to prevent re-renders when Timer updates
  const studyValue = useMemo(() => ({
      tasks, tests, projects, sessions, decks, stats,
      addTasks, addTask, updateTaskTitle, updateTaskPriority, updateTaskDate, toggleTaskComplete, deleteTask, clearCompletedTasks, batchUpdateTasks, reorderTasks,
      addTests, addTest, updateTest, deleteTest,
      addProjects, addProject, updateProject, deleteProject,
      addSession, updateSession,
      addDeck, updateDeck, deleteDeck, addCardsToDeck, updateCardInDeck, deleteCardFromDeck, reviewCardInDeck,
      isFocusSessionActive, toggleFocusSession, setFocusSessionActive, exitFocusSession,
      chatSessions, currentChatSessionId, currentChatHistory, createNewChatSession, selectChatSession, deleteChatSession, renameChatSession, addChatMessage, clearChat,
      settings, updateSettings, isSettingsOpen, setIsSettingsOpen, importDatabase, compressDatabase, getStorageUsage,
      drafts, updateDraft,
      isSoundMenuOpen, setIsSoundMenuOpen, currentSound, setCurrentSound, isSoundPlaying, setIsSoundPlaying,
      activeSounds, isMixMode, setIsMixMode, soundVolume, setSoundVolume, soundLoading, soundError,
      soundTimerDuration, soundTimeLeft, setSoundTimerDuration,
      playSound, toggleSound, setLayerVolume, applySoundPreset, stopAudio,
      syncStatus, syncBackend, syncLanUrls, syncServerOutdated, lastSyncedAt, syncNow,
      getAllBadges, triggerEasterEgg, markBrainstormUsed,
      t
  }), [
      tasks, tests, projects, sessions, decks, isFocusSessionActive, stats, chatSessions, currentChatSessionId, currentChatHistory, settings, isSettingsOpen, drafts, 
      isSoundMenuOpen, currentSound, isSoundPlaying, activeSounds, isMixMode, soundVolume, soundLoading, soundError, soundTimerDuration, soundTimeLeft,
      syncStatus, syncBackend, syncLanUrls, syncServerOutdated, lastSyncedAt, syncNow,
      user, settings.language,
      addTasks, addTask, updateTaskTitle, updateTaskPriority, updateTaskDate, toggleTaskComplete, deleteTask, clearCompletedTasks, batchUpdateTasks, reorderTasks,
      addTests, addTest, updateTest, deleteTest,
      addProjects, addProject, updateProject, deleteProject,
      addSession, updateSession,
      addDeck, updateDeck, deleteDeck, addCardsToDeck, updateCardInDeck, deleteCardFromDeck, reviewCardInDeck,
      toggleFocusSession, setFocusSessionActive, exitFocusSession,
      updateSettings, updateDraft,
      setSoundVolume, playSound, toggleSound, setLayerVolume, applySoundPreset, stopAudio, t
  ]);

  const timerValue = useMemo(() => ({
      timer, setTimerVisibility, toggleTimer, resetTimer, addMinutesToTimer, setTimerMode
  }), [timer, setTimerVisibility, toggleTimer, resetTimer, addMinutesToTimer, setTimerMode]);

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
