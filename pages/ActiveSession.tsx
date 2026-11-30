import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useStudy, useTimer, generateId, getLocalDate } from '../context/StudyContext';
import { useAuth } from '../context/AuthContext';
import { useUI } from '../context/UIContext';
import { playTimerChime, SOUND_COLORS } from '../utils/soundConfig';
import { sendAppNotification } from '../utils/notifications';
import { getAccentPalette } from '../utils/themeConfig';
import { addDaysToLocalDate } from '../utils/dateUtils';
import { semanticGradeAnswer } from '../services/geminiService';
import { createFlashcard } from '../utils/sm2';
import VoiceMicButton from '../components/VoiceMicButton';
import {
  Play, Pause, Square, BrainCircuit, Star, Timer, BookOpen, Repeat, Zap,
  SkipForward, TrendingUp, Loader2, X, Maximize, Minimize, ParkingSquare,
  Ghost, PencilLine, FileQuestion, Plus, Minus, Coffee, Volume2, VolumeX,
  ArrowLeft, CheckSquare, Sparkles, ChevronDown, ChevronUp, Layers
} from 'lucide-react';
import { Session } from '../types';

const ACTIVE_SESSION_STORAGE_KEY = 'mindflow_active_session_ctx';
const ACTIVE_SESSION_RUNTIME_KEY = 'mindflow_active_session_runtime_v1';

const VALID_METHODS = ['Pomodoro', 'Feynman', 'Active Recall', 'Blurting'] as const;

interface ActiveSessionRuntimeSnapshot {
  sessionId: string;
  step: 'pre' | 'priming' | 'timer' | 'post';
  duration: number;
  timeLeft: number;
  phaseTotalSeconds: number;
  isActive: boolean;
  focusedSeconds: number;
  endTime: number | null;
  distractions: string[];
  primingQuestions: string;
  learningOutcome: string;
  preForm: { when: string; method: string; why: string };
  pomodoroConfig: { cycles: number; breakDuration: number; currentCycle: number; mode: 'focus' | 'break' };
  savedAt: number;
}

interface LocationState {
  session?: Session;
  sessionId?: string;
  taskId?: string;
  taskTitle?: string;
  testId?: string;
}

const ActiveSession = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state as LocationState | undefined) || undefined;

  const {
    updateSession, addSession, addTask, toggleTaskComplete, tasks, decks,
    addDeck, addCardsToDeck, settings, sessions, isSoundPlaying, currentSound,
    isSoundMenuOpen, setIsSoundMenuOpen, toggleSound, stopAudio, t
  } = useStudy();
  const { pauseTimer: pauseGlobalTimer } = useTimer();
  const { updateUserStats } = useAuth();
  const { showToast, confirmDialog } = useUI();
  const accentPal = getAccentPalette(settings.accentColor);
  const isIt = settings.language === 'it';
  const prefersDark = typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const isLight = settings.theme === 'light' || settings.theme === 'sepia' || (settings.theme === 'system' && !prefersDark);

  // Resolve sessionData from route state or sessionStorage (survives page refresh!)
  const [sessionData] = useState<Session>(() => {
    if (state?.session) {
      try { sessionStorage.setItem(ACTIVE_SESSION_STORAGE_KEY, JSON.stringify(state.session)); } catch {}
      return state.session;
    }
    if (state?.sessionId) {
      const existing = sessions.find(s => s.id === state.sessionId);
      if (existing) {
        try { sessionStorage.setItem(ACTIVE_SESSION_STORAGE_KEY, JSON.stringify(existing)); } catch {}
        return existing;
      }
    }
    if (state?.taskTitle || state?.taskId || state?.testId) {
      const built: Session = {
        id: 'temp-' + generateId(),
        title: state.taskTitle || 'Focus Session',
        durationMinutes: settings.focusDuration || 25,
        taskId: state.taskId,
        testId: state.testId,
        date: getLocalDate(),
        completed: false,
      };
      try { sessionStorage.setItem(ACTIVE_SESSION_STORAGE_KEY, JSON.stringify(built)); } catch {}
      return built;
    }
    try {
      const cached = sessionStorage.getItem(ACTIVE_SESSION_STORAGE_KEY);
      if (cached) return JSON.parse(cached);
    } catch {}
    return {
      id: 'temp-' + generateId(),
      title: 'Focus Session',
      durationMinutes: settings.focusDuration || 25,
      date: getLocalDate(),
      completed: false,
    };
  });

  // Pause GlobalTimer on mount so two timers never double-log!
  useEffect(() => {
    pauseGlobalTimer();
  }, [pauseGlobalTimer]);

  // Restore in-progress runtime snapshot if page reloaded mid-session for this same sessionId
  const [restoredRuntime] = useState<ActiveSessionRuntimeSnapshot | null>(() => {
    try {
      const raw = sessionStorage.getItem(ACTIVE_SESSION_RUNTIME_KEY);
      if (!raw) return null;
      const snap = JSON.parse(raw) as ActiveSessionRuntimeSnapshot;
      if (snap?.sessionId !== sessionData.id) return null;
      // Ignore stale snapshots > 12h old
      if (Date.now() - (snap.savedAt || 0) > 12 * 60 * 60 * 1000) return null;
      if (snap.isActive && snap.endTime && snap.savedAt) {
        const now = Date.now();
        const remaining = Math.max(0, Math.ceil((snap.endTime - now) / 1000));
        const elapsedSinceSave =
          snap.pomodoroConfig.mode === 'focus'
            ? Math.max(0, Math.min((now - snap.savedAt) / 1000, Math.max(0, (snap.endTime - snap.savedAt) / 1000)))
            : 0;
        return {
          ...snap,
          timeLeft: remaining,
          focusedSeconds: (snap.focusedSeconds || 0) + elapsedSinceSave,
          isActive: remaining > 0,
          endTime: remaining > 0 ? snap.endTime : null,
          step: remaining === 0 && snap.step === 'timer' ? 'post' : snap.step,
        };
      }
      return snap;
    } catch {
      return null;
    }
  });

  const initialMethod = (() => {
    const preMethod = sessionData.preSession?.method;
    if (preMethod && (VALID_METHODS as readonly string[]).includes(preMethod)) return preMethod;
    return 'Pomodoro';
  })();

  const [step, setStep] = useState<'pre' | 'priming' | 'timer' | 'post'>(restoredRuntime?.step || 'pre');
  const [duration, setDuration] = useState(restoredRuntime?.duration || sessionData.durationMinutes || settings.focusDuration || 25);
  const [timeLeft, setTimeLeft] = useState(
    restoredRuntime ? restoredRuntime.timeLeft : (sessionData.durationMinutes || settings.focusDuration || 25) * 60
  );
  const [phaseTotalSeconds, setPhaseTotalSeconds] = useState(
    restoredRuntime ? restoredRuntime.phaseTotalSeconds : (sessionData.durationMinutes || settings.focusDuration || 25) * 60
  );
  const [isActive, setIsActive] = useState(Boolean(restoredRuntime?.isActive));
  const [isSaving, setIsSaving] = useState(false);

  // Accurate elapsed focus tracking across multi-cycle Pomodoros, background tabs & early stops
  const [focusedSeconds, setFocusedSeconds] = useState(restoredRuntime?.focusedSeconds || 0);
  const lastTickTsRef = useRef<number | null>(restoredRuntime?.isActive ? Date.now() : null);
  const [endTime, setEndTime] = useState<number | null>(restoredRuntime?.endTime ?? null);

  // Zen Mode & Parking Lot
  const [isZenMode, setIsZenMode] = useState(false);
  const [zenModeUsed, setZenModeUsed] = useState(false);
  const [distractions, setDistractions] = useState<string[]>(restoredRuntime?.distractions || []);
  const [promotedDistractions, setPromotedDistractions] = useState<Set<number>>(new Set());
  const [distractionInput, setDistractionInput] = useState('');

  // Serious Study Inputs
  const [primingQuestions, setPrimingQuestions] = useState(restoredRuntime?.primingQuestions || '');
  const [showPrimingInTimer, setShowPrimingInTimer] = useState(false);
  const [learningOutcome, setLearningOutcome] = useState(restoredRuntime?.learningOutcome || '');

  // Post-Session Closed Loop states
  const linkedTask = sessionData.taskId ? tasks.find(tk => tk.id === sessionData.taskId) : undefined;
  const [markTaskDone, setMarkTaskDone] = useState(Boolean(linkedTask && !linkedTask.completed));
  const [aiCheckingOutcome, setAiCheckingOutcome] = useState(false);
  const [aiOutcomeFeedback, setAiOutcomeFeedback] = useState<{
    scorePct: number;
    feedback: string;
    missingPoints: string[];
    suggestedFlashcards: { front: string; back: string }[];
  } | null>(null);
  const [savedAiCards, setSavedAiCards] = useState(false);

  const [pomodoroConfig, setPomodoroConfig] = useState(
    restoredRuntime?.pomodoroConfig || {
      cycles: 4,
      breakDuration: settings.shortBreakDuration || 5,
      currentCycle: 1,
      mode: 'focus' as 'focus' | 'break'
    }
  );

  const [preForm, setPreForm] = useState(
    restoredRuntime?.preForm || {
      when: sessionData.preSession?.when || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      method: initialMethod,
      why: sessionData.preSession?.why || sessionData.title || 'Deep Work'
    }
  );

  // Persist running session runtime snapshot so browser refresh / mobile Safari reload never loses progress
  useEffect(() => {
    try {
      const snap: ActiveSessionRuntimeSnapshot = {
        sessionId: sessionData.id,
        step,
        duration,
        timeLeft,
        phaseTotalSeconds,
        isActive,
        focusedSeconds,
        endTime,
        distractions,
        primingQuestions,
        learningOutcome,
        preForm,
        pomodoroConfig,
        savedAt: Date.now(),
      };
      sessionStorage.setItem(ACTIVE_SESSION_RUNTIME_KEY, JSON.stringify(snap));
    } catch {}
  }, [sessionData.id, step, duration, timeLeft, phaseTotalSeconds, isActive, focusedSeconds, endTime, distractions, primingQuestions, learningOutcome, preForm, pomodoroConfig]);

  const [postForm, setPostForm] = useState<{
    certainty: Session['postSession']['certainty'];
    efficiencyRating: number;
  }>({
    certainty: 'Maybe',
    efficiencyRating: 7
  });

  const sendNotification = useCallback((title: string, body: string) => {
    if (settings.notifications) {
      void sendAppNotification(title, { body, icon: '/icons/icon-192.png' });
    }
  }, [settings.notifications]);

  const playNotification = useCallback((type: 'focus' | 'break') => {
    if (settings.timerChimeEnabled !== false) {
      playTimerChime(type);
    }
  }, [settings.timerChimeEnabled]);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isActive) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isActive]);

  const methodologies = [
    { name: 'Pomodoro', icon: Timer, desc: t('activeSession.methods.pomodoro.desc'), boost: '+ Consistency', color: 'text-violet-500', badgeColor: 'bg-violet-500/10 text-violet-500 border-violet-500/20' },
    { name: 'Feynman', icon: BookOpen, desc: t('activeSession.methods.feynman.desc'), boost: '+ Attention', color: 'text-emerald-500', badgeColor: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20' },
    { name: 'Active Recall', icon: Repeat, desc: t('activeSession.methods.activeRecall.desc'), boost: '+ Memory', color: 'text-blue-500', badgeColor: 'bg-blue-500/10 text-blue-500 border-blue-500/20' },
    { name: 'Blurting', icon: Zap, desc: t('activeSession.methods.blurting.desc'), boost: '+ Memory', color: 'text-amber-500', badgeColor: 'bg-amber-500/10 text-amber-500 border-amber-500/20' }
  ];

  useEffect(() => {
    if (step === 'pre') {
      setTimeLeft(duration * 60);
      setPhaseTotalSeconds(duration * 60);
    }
  }, [duration, step]);

  const toggleZenMode = async () => {
    if (!isZenMode) {
      if (typeof document.documentElement.requestFullscreen === 'function') {
        try {
          await document.documentElement.requestFullscreen();
        } catch {}
      }
      setIsZenMode(true);
      setZenModeUsed(true);
    } else {
      if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
        document.exitFullscreen().catch(() => {});
      }
      setIsZenMode(false);
    }
  };

  useEffect(() => {
    const handleFsChange = () => {
      if (!document.fullscreenElement) setIsZenMode(false);
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  const handleDistractionSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (distractionInput.trim()) {
      setDistractions(prev => [...prev, distractionInput.trim()]);
      setDistractionInput('');
    }
  };

  const handlePromoteDistraction = (idx: number) => {
    const text = distractions[idx];
    if (!text || promotedDistractions.has(idx)) return;
    addTask({
      id: generateId(),
      title: text,
      completed: false,
      date: getLocalDate(),
      priority: 'medium',
      testId: sessionData.testId,
    });
    setPromotedDistractions(prev => new Set(prev).add(idx));
    showToast(isIt ? 'Distrazione trasformata in attività!' : 'Distraction promoted to task!', 'success');
  };

  const handlePhaseComplete = useCallback(() => {
    setEndTime(null);
    lastTickTsRef.current = null;

    if (preForm.method === 'Pomodoro') {
      if (pomodoroConfig.mode === 'focus') {
        playNotification('focus');
        sendNotification(isIt ? 'Focus Completato' : 'Focus Complete', isIt ? 'Ottimo lavoro! Tempo di pausa.' : 'Great job! Time for a break.');

        if (pomodoroConfig.currentCycle < pomodoroConfig.cycles) {
          const breakSecs = pomodoroConfig.breakDuration * 60;
          setPomodoroConfig(prev => ({ ...prev, mode: 'break' }));
          setTimeLeft(breakSecs);
          setPhaseTotalSeconds(breakSecs);
          if (settings.autoStartBreak) {
            setEndTime(Date.now() + breakSecs * 1000);
            setIsActive(true);
          } else {
            setIsActive(false);
          }
        } else {
          setIsActive(false);
          if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
          setIsZenMode(false);
          setStep('post');
        }
      } else {
        playNotification('break');
        sendNotification(isIt ? 'Pausa Terminata' : 'Break Over', isIt ? 'Pronto per il prossimo ciclo!' : 'Time to get back to focus!');

        const focusSecs = duration * 60;
        setPomodoroConfig(prev => ({ ...prev, mode: 'focus', currentCycle: prev.currentCycle + 1 }));
        setTimeLeft(focusSecs);
        setPhaseTotalSeconds(focusSecs);
        if (settings.autoStartFocus) {
          lastTickTsRef.current = Date.now();
          setEndTime(Date.now() + focusSecs * 1000);
          setIsActive(true);
        } else {
          setIsActive(false);
        }
      }
    } else {
      playNotification('focus');
      sendNotification(isIt ? 'Sessione Completata' : 'Session Complete', isIt ? 'Ottimo lavoro!' : 'Well done! Session finished.');
      setIsActive(false);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      setIsZenMode(false);
      setStep('post');
    }
  }, [pomodoroConfig, preForm.method, duration, settings.autoStartBreak, settings.autoStartFocus, playNotification, sendNotification, isIt]);

  const handleSkip = () => {
    setIsActive(false);
    setEndTime(null);
    lastTickTsRef.current = null;
    handlePhaseComplete();
  };

  const handleAddFiveMinutes = () => {
    const delta = 5 * 60;
    setTimeLeft(prev => prev + delta);
    setPhaseTotalSeconds(prev => prev + delta);
    if (isActive && endTime) {
      setEndTime(prev => (prev ? prev + delta * 1000 : Date.now() + delta * 1000));
    }
  };

  // Drift-proof timer + true wall-clock focused seconds accumulator (works accurately even when tab is backgrounded / screen locked!)
  useEffect(() => {
    if (!isActive || !endTime) return;
    if (!lastTickTsRef.current) lastTickTsRef.current = Date.now();

    const interval = setInterval(() => {
      const now = Date.now();
      if (pomodoroConfig.mode === 'focus' && lastTickTsRef.current) {
        const effectiveNow = Math.min(now, endTime);
        const deltaSec = (effectiveNow - lastTickTsRef.current) / 1000;
        // Cap sanity bound at 4 hours to ignore wild system-clock jumps while preserving full background tab time
        if (deltaSec > 0 && deltaSec <= 14400) {
          setFocusedSeconds(prev => prev + deltaSec);
        }
      }
      lastTickTsRef.current = now;

      const diff = Math.ceil((endTime - now) / 1000);
      if (diff <= 0) {
        setTimeLeft(0);
        setIsActive(false);
        setEndTime(null);
        lastTickTsRef.current = null;
        handlePhaseComplete();
      } else {
        setTimeLeft(diff);
      }
    }, 250);

    return () => clearInterval(interval);
  }, [isActive, endTime, pomodoroConfig.mode, handlePhaseComplete]);

  useEffect(() => {
    if (step !== 'timer' || !isActive) {
      document.title = 'MindFlow';
      return;
    }
    const mins = Math.floor(timeLeft / 60);
    const secs = timeLeft % 60;
    const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    const prefix = pomodoroConfig.mode === 'focus' ? '🎯' : '☕';
    document.title = `${prefix} ${formatted} · ${sessionData.title} · MindFlow`;
    return () => { document.title = 'MindFlow'; };
  }, [step, isActive, timeLeft, pomodoroConfig.mode, sessionData.title]);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const startTimer = useCallback(() => {
    if (step === 'pre' || step === 'priming') setStep('timer');
    if (pomodoroConfig.mode === 'focus' && settings.autoPlaySoundInFocus && !isSoundPlaying) {
      toggleSound();
    }
    lastTickTsRef.current = Date.now();
    setEndTime(Date.now() + timeLeft * 1000);
    setIsActive(true);
  }, [step, timeLeft, pomodoroConfig.mode, settings.autoPlaySoundInFocus, isSoundPlaying, toggleSound]);

  const pauseTimer = useCallback(() => {
    if (settings.autoPlaySoundInFocus && isSoundPlaying) {
      stopAudio();
    }
    setIsActive(false);
    setEndTime(null);
    lastTickTsRef.current = null;
  }, [settings.autoPlaySoundInFocus, isSoundPlaying, stopAudio]);

  useEffect(() => {
    if (step !== 'timer') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (isActive) pauseTimer();
        else startTimer();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [step, isActive, startTimer, pauseTimer]);

  const handleStopToPost = () => {
    if (settings.autoPlaySoundInFocus && isSoundPlaying) {
      stopAudio();
    }
    setIsActive(false);
    setEndTime(null);
    lastTickTsRef.current = null;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    setIsZenMode(false);
    setStep('post');
  };

  const handleExit = async () => {
    if (isActive) {
      const ok = await confirmDialog({
        title: t('activeSession.deepFocus'),
        message: t('activeSession.leaveZen'),
        confirmLabel: t('common.confirm'),
        cancelLabel: t('common.cancel'),
        variant: 'danger'
      });
      if (!ok) return;
    }
    if (settings.autoPlaySoundInFocus && isSoundPlaying) {
      stopAudio();
    }
    setIsActive(false);
    setEndTime(null);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    try {
      sessionStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
      sessionStorage.removeItem(ACTIVE_SESSION_RUNTIME_KEY);
    } catch {}
    navigate(-1);
  };

  const handleVerifyOutcomeWithAI = async () => {
    if (!learningOutcome.trim()) return;
    setAiCheckingOutcome(true);
    try {
      const res = await semanticGradeAnswer({
        mode: 'feynman',
        topic: `${sessionData.title}${primingQuestions ? ` — ${primingQuestions.slice(0, 200)}` : ''}`,
        userAnswer: learningOutcome,
        language: settings.language,
      });
      setAiOutcomeFeedback({
        scorePct: res.scorePct,
        feedback: res.feedback,
        missingPoints: res.missingPoints || [],
        suggestedFlashcards: res.suggestedFlashcards || [],
      });
      setSavedAiCards(false);
    } catch (e: any) {
      showToast(e?.message || 'Errore verifica AI', 'error');
    } finally {
      setAiCheckingOutcome(false);
    }
  };

  const handleSaveAiGapCards = () => {
    if (!aiOutcomeFeedback?.suggestedFlashcards?.length) return;
    const today = getLocalDate();
    const newCards = aiOutcomeFeedback.suggestedFlashcards.map(fc => createFlashcard(generateId(), fc.front, fc.back, today));
    const existingDeck = sessionData.testId ? decks.find(d => d.testId === sessionData.testId) : undefined;
    if (existingDeck) {
      addCardsToDeck(existingDeck.id, newCards);
      showToast(
        isIt ? `${newCards.length} flashcard aggiunte a "${existingDeck.title}"!` : `${newCards.length} flashcards added to "${existingDeck.title}"!`,
        'success'
      );
    } else {
      addDeck({
        id: generateId(),
        title: `${sessionData.title} · Gap Review`,
        testId: sessionData.testId,
        cards: newCards,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      showToast(
        isIt ? `Nuovo mazzo creato con ${newCards.length} flashcard!` : `Created new deck with ${newCards.length} flashcards!`,
        'success'
      );
    }
    setSavedAiCards(true);
  };

  const actualLoggedMinutes = Math.max(1, Math.round(focusedSeconds / 60));

  const handleFinish = async () => {
    setIsSaving(true);
    const loggedMinutes = actualLoggedMinutes;
    let xpEarned = Math.max(10, Math.floor(loggedMinutes * 2));
    const badgesToAdd: string[] = [];

    if (postForm.efficiencyRating >= 8) {
      xpEarned += 50;
      badgesToAdd.push('high_performer');
    }

    if (postForm.certainty === 'Definite') {
      xpEarned += 25;
    } else {
      // Graded retrospective interval spacing (deduplicated "Review:" prefix, linked to test & task)
      const daysAhead =
        postForm.certainty === 'Definitely not' ? 1 :
        postForm.certainty === 'Not sure' ? 2 : 5;
      const nextDateStr = addDaysToLocalDate(getLocalDate(), daysAhead);
      const cleanBaseTitle = sessionData.title.replace(/^Review:\s*/i, '');

      addSession({
        id: generateId(),
        title: `Review: ${cleanBaseTitle}`,
        date: nextDateStr,
        durationMinutes: Math.min(35, Math.max(15, duration)),
        testId: sessionData.testId,
        taskId: sessionData.taskId,
        completed: false
      });
      showToast(
        isIt
          ? `Sessione di ripasso programmata tra ${daysAhead} ${daysAhead === 1 ? 'giorno' : 'giorni'} (${nextDateStr}).`
          : `Retrospective review scheduled in ${daysAhead} day(s) (${nextDateStr}).`,
        'info'
      );
    }

    if (loggedMinutes >= 60) badgesToAdd.push('marathon_runner');
    if (loggedMinutes >= 300) badgesToAdd.push('focus_monk');
    if (zenModeUsed) badgesToAdd.push('zen_master');
    if (preForm.method === 'Feynman' && learningOutcome.length > 50) badgesToAdd.push('feynman_grandmaster');
    if (preForm.method === 'Blurting' && learningOutcome.length > 50) badgesToAdd.push('blurting_beast');
    if (preForm.method === 'Active Recall' && primingQuestions.length > 20) badgesToAdd.push('active_recall_god');

    updateUserStats(xpEarned, badgesToAdd);

    if (markTaskDone && linkedTask && !linkedTask.completed) {
      toggleTaskComplete(linkedTask.id);
    }

    const finishTime = Date.now();
    const completedDate = getLocalDate();
    const existsInDb = sessions.some(s => s.id === sessionData.id);

    if (existsInDb && !sessionData.id.startsWith('temp')) {
      updateSession(sessionData.id, {
        date: completedDate,
        completed: true,
        durationMinutes: loggedMinutes,
        preSession: preForm,
        postSession: postForm,
        timestamp: finishTime,
        distractions,
        primingQuestions: primingQuestions.trim() || undefined,
        learningOutcome: learningOutcome.trim() || undefined,
      });
    } else {
      addSession({
        ...sessionData,
        date: completedDate,
        id: generateId(),
        completed: true,
        durationMinutes: loggedMinutes,
        preSession: preForm,
        postSession: postForm,
        timestamp: finishTime,
        distractions,
        primingQuestions: primingQuestions.trim() || undefined,
        learningOutcome: learningOutcome.trim() || undefined,
      });
    }

    try {
      sessionStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
      sessionStorage.removeItem(ACTIVE_SESSION_RUNTIME_KEY);
    } catch {}
    setTimeout(() => {
      setIsSaving(false);
      navigate('/stats');
    }, 650);
  };

  const ringCircumference = 2 * Math.PI * 16;
  const safeTotalDuration = phaseTotalSeconds > 0 ? phaseTotalSeconds : 1;
  const progressPercent = Math.max(0, Math.min(1, timeLeft / safeTotalDuration));

  const isFocus = pomodoroConfig.mode === 'focus';
  const themeColor = isFocus ? (isLight ? accentPal.primary : accentPal.light) : (isLight ? '#10b981' : '#34d399');
  const glowColor = isFocus ? accentPal.glow : 'rgba(16, 185, 129, 0.5)';
  const solidColor = isFocus ? accentPal.primary : '#10b981';
  const timerTextColor = isFocus ? (isLight ? 'text-violet-900' : 'text-white') : (isLight ? 'text-emerald-900' : 'text-emerald-50');

  const getOutcomeLabel = () => {
    if (preForm.method === 'Feynman') return isIt ? 'Spiega il concetto in modo semplice (Feynman):' : 'Explain the concept simply (Feynman):';
    if (preForm.method === 'Active Recall') return isIt ? 'Domande a cui hai risposto / Lacune:' : 'Questions answered / Gaps found:';
    if (preForm.method === 'Blurting') return isIt ? 'Blurting Output (scrivi tutto ciò che ricordi):' : 'Blurting Output (dump your memory):';
    return isIt ? 'Sintesi della sessione / Concetti chiave:' : 'Session Summary / Key Takeaways:';
  };

  const getOutcomePlaceholder = () => {
    if (preForm.method === 'Feynman') return isIt ? 'Immagina di spiegarlo a un principiante...' : 'Imagine teaching this to a beginner...';
    if (preForm.method === 'Active Recall') return '1. ... ✓\n2. ... ✗';
    if (preForm.method === 'Blurting') return isIt ? 'Scrivi tutto quello che ricordi senza guardare gli appunti...' : 'Write everything you remember without notes...';
    return isIt ? 'Cosa hai consolidato in questa sessione?' : 'What did you consolidate?';
  };

  const getPrimingTitle = () => {
    if (preForm.method === 'Blurting') return t('activeSession.primingPrompts.blurting.title') || t('activeSession.priming');
    if (preForm.method === 'Feynman') return t('activeSession.primingPrompts.feynman.title');
    if (preForm.method === 'Active Recall') return t('activeSession.primingPrompts.activerecall.title');
    if (preForm.method === 'Pomodoro') return t('activeSession.primingPrompts.pomodoro.title');
    return t('activeSession.priming');
  };

  const getPrimingDesc = () => {
    if (preForm.method === 'Blurting') return t('activeSession.primingPrompts.blurting.desc');
    if (preForm.method === 'Feynman') return t('activeSession.primingPrompts.feynman.desc');
    if (preForm.method === 'Active Recall') return t('activeSession.primingPrompts.activerecall.desc');
    if (preForm.method === 'Pomodoro') return t('activeSession.primingPrompts.pomodoro.desc');
    return t('activeSession.primingDesc');
  };

  const getPrimingPlaceholder = () => {
    if (preForm.method === 'Blurting') return t('activeSession.primingPrompts.blurting.placeholder');
    if (preForm.method === 'Feynman') return t('activeSession.primingPrompts.feynman.placeholder');
    if (preForm.method === 'Active Recall') return t('activeSession.primingPrompts.activerecall.placeholder');
    if (preForm.method === 'Pomodoro') return t('activeSession.primingPrompts.pomodoro.placeholder');
    return t('activeSession.primingPlaceholder');
  };

  if (step === 'pre') {
    return (
      <div className="flex flex-col items-center justify-center min-h-[100dvh] bg-[var(--bg-main)] text-[var(--text-main)] px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-6 animate-fade-in transition-colors">
        <div className="bg-[var(--bg-card)] p-5 sm:p-8 rounded-2xl border border-[var(--border)] shadow-2xl max-w-xl w-full relative">
          <button onClick={handleExit} className="absolute top-4 right-4 p-2 text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors rounded-full hover:bg-[var(--bg-input)]"><X size={20} /></button>
          <h2 className="text-lg sm:text-xl font-bold mb-1 flex items-center gap-2 text-[var(--text-main)] pr-8"><BrainCircuit className="text-violet-500 shrink-0" /> Process Mapping</h2>
          <p className="text-xs text-[var(--text-muted)] mb-5 truncate">{sessionData.title}</p>

          <div className="space-y-5 sm:space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-2 font-bold">{t('activeSession.context')}</label>
                <input value={preForm.when} onChange={(e) => setPreForm({ ...preForm, when: e.target.value })} className="w-full p-3 bg-[var(--bg-input)] border border-[var(--border)] rounded-xl text-[var(--text-main)] font-mono text-sm focus:border-violet-500 focus:outline-none transition-colors" />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-2 font-bold">{t('activeSession.intent')}</label>
                <input value={preForm.why} onChange={e => setPreForm({ ...preForm, why: e.target.value })} placeholder="e.g. Deep Work" className="w-full p-3 bg-[var(--bg-input)] border border-[var(--border)] rounded-xl text-[var(--text-main)] text-sm focus:border-violet-500 focus:outline-none transition-colors" />
              </div>
            </div>

            <div>
              <label className="block text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-3 font-bold">{t('activeSession.methodology')}</label>
              <div className="grid grid-cols-2 gap-3">
                {methodologies.map(m => (
                  <button key={m.name} onClick={() => setPreForm({ ...preForm, method: m.name })} className={`relative p-3 rounded-xl border flex flex-col items-center gap-1.5 transition-all overflow-hidden group h-24 justify-center ${preForm.method === m.name ? 'bg-violet-500/10 border-violet-500 text-[var(--text-main)]' : 'bg-[var(--bg-input)] border-[var(--border)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)]'}`}>
                    <div className={`absolute top-2 right-2 text-[9px] font-bold px-1.5 py-0.5 rounded border uppercase tracking-wider ${m.badgeColor}`}>{m.boost}</div>
                    <m.icon size={20} className={`mt-2 ${preForm.method === m.name ? m.color : 'text-[var(--text-muted)] group-hover:text-[var(--text-main)]'}`} />
                    <div className="text-center z-10">
                      <div className="text-sm font-bold">{m.name}</div>
                      <div className="text-[10px] opacity-70">{m.desc}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {preForm.method === 'Pomodoro' ? (
              <div className="bg-[var(--bg-input)] p-4 rounded-xl border border-[var(--border)] space-y-4 animate-slide-up">
                <div>
                  <div className="flex justify-between items-end mb-2">
                    <label className="block text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-bold flex items-center gap-1"><Timer size={12} /> {t('activeSession.focusDuration')}</label>
                    <span className="text-violet-500 font-mono font-bold">{duration} min</span>
                  </div>
                  <input type="range" min="5" max="90" step="5" value={duration} onChange={(e) => setDuration(parseInt(e.target.value))} className="w-full h-2 bg-[var(--bg-main)] rounded-lg appearance-none cursor-pointer accent-violet-500" />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-bold mb-2 flex items-center gap-1"><Repeat size={12} /> Cycles</label>
                    <div className="flex items-center gap-2 bg-[var(--bg-main)] p-1 rounded-lg border border-[var(--border)] justify-between max-w-[120px]">
                      <button onClick={() => setPomodoroConfig(p => ({ ...p, cycles: Math.max(1, p.cycles - 1) }))} className="w-7 h-7 flex items-center justify-center hover:bg-[var(--bg-card)] rounded text-[var(--text-muted)] transition-colors"><Minus size={14} /></button>
                      <span className="font-mono font-bold text-sm text-[var(--text-main)] flex-1 text-center">{pomodoroConfig.cycles}</span>
                      <button onClick={() => setPomodoroConfig(p => ({ ...p, cycles: Math.min(12, p.cycles + 1) }))} className="w-7 h-7 flex items-center justify-center hover:bg-[var(--bg-card)] rounded text-[var(--text-muted)] transition-colors"><Plus size={14} /></button>
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between items-end mb-2">
                      <label className="block text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-bold flex items-center gap-1"><Coffee size={12} /> Break</label>
                      <span className="text-emerald-500 font-mono font-bold">{pomodoroConfig.breakDuration} min</span>
                    </div>
                    <input type="range" min="1" max="30" step="1" value={pomodoroConfig.breakDuration} onChange={(e) => setPomodoroConfig({ ...pomodoroConfig, breakDuration: parseInt(e.target.value) })} className="w-full h-2 bg-[var(--bg-main)] rounded-lg appearance-none cursor-pointer accent-emerald-500" />
                  </div>
                </div>
              </div>
            ) : (
              <div>
                <div className="flex justify-between items-end mb-2">
                  <label className="block text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-bold">{t('activeSession.focusDuration')}</label>
                  <span className="text-violet-500 font-mono font-bold">{duration} min</span>
                </div>
                <input type="range" min="5" max="90" step="5" value={duration} onChange={(e) => setDuration(parseInt(e.target.value))} className="w-full h-2 bg-[var(--bg-input)] rounded-lg appearance-none cursor-pointer accent-violet-500" />
              </div>
            )}

            <button onClick={() => setStep('priming')} className="w-full bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white py-3.5 rounded-xl font-bold mt-2 shadow-lg shadow-violet-900/20 flex items-center justify-center gap-2 transition-all">
              <Play size={18} fill="currentColor" /> {t('activeSession.initSession')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (step === 'priming') {
    return (
      <div className="flex flex-col items-center justify-center min-h-[100dvh] bg-[var(--bg-main)] text-[var(--text-main)] px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-6 animate-fade-in transition-colors">
        <div className="bg-[var(--bg-card)] p-5 sm:p-8 rounded-2xl border border-[var(--border)] shadow-2xl max-w-xl w-full relative">
          <button onClick={handleExit} className="absolute top-4 right-4 p-2 text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors rounded-full hover:bg-[var(--bg-input)]"><X size={20} /></button>
          <div className="flex items-center justify-between gap-2 mb-4 pr-8">
            <h2 className="text-xl font-bold flex items-center gap-2 text-[var(--text-main)]"><FileQuestion className="text-blue-500" /> {getPrimingTitle()}</h2>
            <VoiceMicButton
              onTranscript={(spoken) => setPrimingQuestions(prev => prev ? `${prev.trimEnd()} ${spoken}` : spoken)}
              className="w-9 h-9 rounded-xl border border-[var(--border)] bg-[var(--bg-input)] shrink-0"
              size={16}
            />
          </div>
          <p className="text-sm text-[var(--text-muted)] mb-6">{getPrimingDesc()}</p>
          <textarea value={primingQuestions} onChange={(e) => setPrimingQuestions(e.target.value)} placeholder={getPrimingPlaceholder()} className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl p-4 text-sm focus:border-blue-500 outline-none h-48 resize-none mb-6 font-mono leading-relaxed" autoFocus />
          <div className="flex items-center gap-3">
            <button onClick={() => setStep('pre')} className="px-4 py-3.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)] text-sm font-bold flex items-center gap-1.5">
              <ArrowLeft size={16} /> {isIt ? 'Indietro' : 'Back'}
            </button>
            <button onClick={startTimer} className="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-3.5 rounded-xl font-bold shadow-lg shadow-blue-900/20 flex items-center justify-center gap-2 transition-all">
              <Play size={18} fill="currentColor" /> {primingQuestions.trim() ? t('activeSession.startFocus') : t('activeSession.skipPriming')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (step === 'post') {
    return (
      <div className="flex flex-col items-center justify-center min-h-[100dvh] bg-[var(--bg-main)] text-[var(--text-main)] px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-6 animate-fade-in transition-colors">
        <div className="bg-[var(--bg-card)] p-5 sm:p-8 rounded-2xl border border-[var(--border)] shadow-2xl max-w-xl w-full max-h-[90dvh] overflow-y-auto custom-scrollbar space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold text-[var(--text-main)] flex items-center gap-2">
              <TrendingUp size={20} className="text-emerald-500" /> {t('activeSession.retrospective')}
            </h2>
            <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-full bg-violet-500/15 text-violet-400">
              {actualLoggedMinutes} min {isIt ? 'reali' : 'actual'}
            </span>
          </div>

          {linkedTask && !linkedTask.completed && (
            <label className="flex items-center gap-3 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 cursor-pointer">
              <input
                type="checkbox"
                checked={markTaskDone}
                onChange={e => setMarkTaskDone(e.target.checked)}
                className="w-4 h-4 accent-emerald-500 rounded"
              />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
                  <CheckSquare size={14} /> {isIt ? 'Segna attività collegata come completata' : 'Mark linked task as completed'}
                </div>
                <div className="text-xs text-[var(--text-muted)] truncate">{linkedTask.title}</div>
              </div>
            </label>
          )}

          {distractions.length > 0 && (
            <div className="bg-amber-500/10 border border-amber-500/20 p-4 rounded-xl">
              <h3 className="text-xs font-bold text-amber-500 uppercase tracking-wider mb-2 flex items-center gap-2">
                <Ghost size={14} /> {t('activeSession.parkingLot')}
              </h3>
              <ul className="space-y-1.5">
                {distractions.map((d, i) => (
                  <li key={i} className="text-sm text-[var(--text-main)] flex items-center justify-between gap-2 border-b border-amber-500/10 last:border-0 pb-1.5">
                    <span className="break-words">{d}</span>
                    <button
                      type="button"
                      disabled={promotedDistractions.has(i)}
                      onClick={() => handlePromoteDistraction(i)}
                      className="px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-50 text-amber-700 dark:text-amber-300 text-[10px] font-bold shrink-0"
                    >
                      {promotedDistractions.has(i) ? '✓ Task' : '+ Task'}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {primingQuestions && (
            <div className="bg-blue-500/10 border border-blue-500/20 p-4 rounded-xl">
              <h3 className="text-xs font-bold text-blue-500 uppercase tracking-wider mb-2 flex items-center gap-2"><FileQuestion size={14} /> {getPrimingTitle()}</h3>
              <div className="text-xs text-[var(--text-main)] whitespace-pre-wrap font-mono opacity-80 leading-relaxed">{primingQuestions}</div>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs uppercase tracking-wider text-[var(--text-muted)] font-bold flex items-center gap-2"><PencilLine size={14} /> {getOutcomeLabel()}</label>
              <VoiceMicButton
                onTranscript={(spoken) => setLearningOutcome(prev => prev ? `${prev.trimEnd()} ${spoken}` : spoken)}
                className="w-8 h-8 rounded-lg border border-[var(--border)] bg-[var(--bg-input)] shrink-0"
                size={15}
              />
            </div>
            <textarea value={learningOutcome} onChange={(e) => setLearningOutcome(e.target.value)} placeholder={getOutcomePlaceholder()} className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl p-3 text-sm focus:border-violet-500 outline-none h-32 resize-none" />

            {learningOutcome.trim().length >= 20 && (
              <button
                type="button"
                disabled={aiCheckingOutcome}
                onClick={handleVerifyOutcomeWithAI}
                className="w-full py-2 rounded-xl bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/30 text-violet-700 dark:text-violet-300 text-xs font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
              >
                {aiCheckingOutcome ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                {isIt ? 'Verifica spiegazione con AI & Crea Flashcard sulle lacune' : 'Check Explanation with AI & Create Gap Flashcards'}
              </button>
            )}

            {aiOutcomeFeedback && (
              <div className="p-3.5 rounded-xl bg-violet-500/10 border border-violet-500/30 space-y-2 animate-fade-in">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-violet-700 dark:text-violet-300">AI Feynman Check</span>
                  <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-violet-500/20 text-violet-700 dark:text-violet-200 shrink-0">
                    {aiOutcomeFeedback.scorePct}/100
                  </span>
                </div>
                <p className="text-xs text-[var(--text-main)] leading-relaxed">{aiOutcomeFeedback.feedback}</p>
                {aiOutcomeFeedback.missingPoints.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {aiOutcomeFeedback.missingPoints.map((c, idx) => (
                      <span key={idx} className="text-[10px] px-2 py-0.5 rounded bg-rose-500/15 text-rose-700 dark:text-rose-300">{c}</span>
                    ))}
                  </div>
                )}
                {aiOutcomeFeedback.suggestedFlashcards.length > 0 && (
                  <button
                    type="button"
                    disabled={savedAiCards}
                    onClick={handleSaveAiGapCards}
                    className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <Layers size={13} />
                    {savedAiCards
                      ? (isIt ? 'Flashcard salvate nel mazzo!' : 'Flashcards saved!')
                      : (isIt ? `Salva ${aiOutcomeFeedback.suggestedFlashcards.length} Flashcard sulle lacune` : `Save ${aiOutcomeFeedback.suggestedFlashcards.length} Gap Flashcards`)}
                  </button>
                )}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs uppercase tracking-wider text-[var(--text-muted)] mb-2">{t('activeSession.certainty')}</label>
            <div className="grid grid-cols-2 gap-2.5">
              {(['Definite', 'Maybe', 'Not sure', 'Definitely not'] as const).map((opt) => (
                <button key={opt} onClick={() => setPostForm({ ...postForm, certainty: opt })} className={`p-2.5 rounded-lg border text-xs font-semibold transition-all ${postForm.certainty === opt ? 'bg-violet-600 text-white border-violet-600' : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border)] hover:bg-[var(--bg-hover)]'}`}>
                  {opt}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs uppercase tracking-wider text-[var(--text-muted)] mb-2">{t('activeSession.efficiency')}</label>
            <input type="range" min="1" max="10" value={postForm.efficiencyRating} onChange={e => setPostForm({ ...postForm, efficiencyRating: parseInt(e.target.value) })} className="w-full h-2 bg-[var(--bg-input)] rounded-lg appearance-none cursor-pointer accent-violet-500" />
            <div className="text-center mt-1 font-bold text-violet-500 text-sm">{postForm.efficiencyRating}/10</div>
          </div>

          <button onClick={handleFinish} disabled={isSaving} className="w-full bg-emerald-600 text-white py-3 rounded-xl font-bold hover:bg-emerald-700 transition-colors flex items-center justify-center gap-2 disabled:opacity-70 shadow-lg shadow-emerald-900/20">
            {isSaving ? <Loader2 className="animate-spin" size={18} /> : <Star size={18} />} {t('activeSession.complete')}
          </button>
        </div>
      </div>
    );
  }

  // TIMER RENDER
  const containerClass = `${
    isZenMode ? 'fixed inset-0 z-50' : 'min-h-[100dvh] relative'
  } flex flex-col items-center justify-center px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] bg-[var(--bg-main)] text-[var(--text-main)] transition-colors overflow-hidden`;

  const neonShadow = isFocus
    ? `drop-shadow(0 0 8px ${accentPal.glow}) drop-shadow(0 0 15px ${accentPal.glow})`
    : `drop-shadow(0 0 8px rgba(16, 185, 129, 0.6)) drop-shadow(0 0 15px rgba(16, 185, 129, 0.4))`;

  return (
    <div className={containerClass}>
      <div
        className="absolute inset-0 pointer-events-none transition-opacity duration-700"
        style={{
          background: `radial-gradient(circle at 50% 45%, ${isFocus ? accentPal.primary : '#10b981'}${isLight ? '26' : '1a'} 0%, transparent 62%)`,
        }}
      />

      <button
        onClick={handleExit}
        className="absolute top-[max(1rem,env(safe-area-inset-top))] left-4 z-20 p-2 rounded-xl bg-[var(--bg-card)]/80 border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)]"
        title={t('common.close')}
      >
        <X size={18} />
      </button>

      <div className="mb-4 sm:mb-6 text-center relative z-10 animate-slide-up max-w-full px-2">
        <h2 className="text-2xl sm:text-3xl md:text-4xl font-bold mb-2 tracking-tight font-sans break-words">{sessionData.title}</h2>
        <div className={`inline-flex px-3 sm:px-4 py-1 rounded-full text-[11px] sm:text-xs font-bold border items-center gap-2 mx-auto uppercase tracking-widest transition-colors duration-500 ${isFocus ? 'bg-violet-500/10 text-violet-500 border-violet-500/30' : 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30'}`}>
          {preForm.method === 'Pomodoro' ? <>{t('activeSession.cycle')} {pomodoroConfig.currentCycle}/{pomodoroConfig.cycles} • {isFocus ? t('activeSession.focus') : t('activeSession.break')}</> : t('activeSession.deepFocus')}
        </div>
      </div>

      {/* Collapsible Priming Notes reminder */}
      {primingQuestions.trim() && (
        <div className="w-full max-w-md mb-4 z-20 px-4">
          <button
            onClick={() => setShowPrimingInTimer(v => !v)}
            className="w-full flex items-center justify-between px-3 py-1.5 rounded-xl bg-[var(--bg-card)]/80 border border-[var(--border)] text-xs text-[var(--text-muted)] hover:text-[var(--text-main)]"
          >
            <span className="flex items-center gap-1.5"><FileQuestion size={13} className="text-blue-400" /> {isIt ? 'Note di Priming' : 'Priming Notes'}</span>
            {showPrimingInTimer ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
          {showPrimingInTimer && (
            <div className="mt-1.5 p-3 rounded-xl bg-[var(--bg-card)]/90 border border-[var(--border)] text-xs font-mono whitespace-pre-wrap max-h-28 overflow-y-auto text-[var(--text-main)]">
              {primingQuestions}
            </div>
          )}
        </div>
      )}

      <div className="relative mb-5 sm:mb-7 z-10 group cursor-default">
        <div
          className="absolute -inset-6 rounded-full pointer-events-none"
          style={{ background: `radial-gradient(circle, ${themeColor}28 0%, transparent 70%)` }}
        />
        <svg className="w-60 h-60 sm:w-80 sm:h-80 md:w-92 md:h-92 drop-shadow-2xl" viewBox="0 0 36 36">
          <circle cx="18" cy="18" r="16" fill="none" stroke={isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.06)'} strokeWidth="1" strokeLinecap="round" />
          <circle
            cx="18" cy="18" r="16" fill="none"
            stroke={`url(#gradient-${isFocus ? 'violet' : 'emerald'})`}
            strokeWidth="1"
            strokeLinecap="round"
            strokeDasharray={`${progressPercent * ringCircumference}, ${ringCircumference}`}
            transform="rotate(-90 18 18)"
            className="transition-all duration-300 ease-linear"
            style={{ filter: neonShadow }}
          />
          <g transform={`rotate(${(progressPercent * 360) - 90} 18 18)`} className="transition-transform duration-300 ease-linear">
            <circle cx="34" cy="18" r="1" fill={solidColor} style={{ filter: `drop-shadow(0 0 4px ${solidColor})` }} />
          </g>
          <defs>
            <linearGradient id="gradient-violet" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stopColor={accentPal.dark} /><stop offset="100%" stopColor={accentPal.light} /></linearGradient>
            <linearGradient id="gradient-emerald" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stopColor="#059669" /><stop offset="100%" stopColor="#34d399" /></linearGradient>
          </defs>
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <div className={`text-5xl sm:text-6xl md:text-7xl font-mono font-bold tracking-wider tabular-nums transition-colors duration-500 ${timerTextColor}`} style={{ textShadow: `0 0 20px ${glowColor}` }}>{formatTime(timeLeft)}</div>
          <div className={`text-xs sm:text-sm uppercase tracking-[0.2em] mt-2 font-bold opacity-60 ${isActive ? 'animate-pulse' : ''}`}>{isActive ? t('activeSession.running') : t('activeSession.paused')}</div>
        </div>
      </div>

      <div className="w-full max-w-md mb-6 z-20 px-4">
        <form onSubmit={handleDistractionSubmit} className="relative group">
          <input value={distractionInput} onChange={(e) => setDistractionInput(e.target.value)} placeholder={t('activeSession.parkingPlaceholder')} className="w-full bg-transparent border-b border-[var(--border)] text-[var(--text-main)] focus:border-violet-500 py-2 px-1 text-sm outline-none transition-colors text-center placeholder:opacity-40" />
          <div className="absolute right-0 top-2 opacity-0 group-focus-within:opacity-50 transition-opacity"><ParkingSquare size={16} /></div>
        </form>
        {distractions.length > 0 && <div className="text-center mt-2 text-[10px] opacity-50 font-mono">{distractions.length} {t('activeSession.distractionsParked')}</div>}
      </div>

      <div className="flex items-center flex-wrap justify-center gap-3 sm:gap-5 z-10 isolate">
        <button onClick={handleStopToPost} className="w-13 h-13 sm:w-15 sm:h-15 rounded-2xl flex items-center justify-center hover:scale-105 active:scale-95 shadow-lg bg-[var(--bg-card)] text-rose-500 border border-[var(--border)] hover:bg-rose-500/10" title="Stop & Review"><Square size={20} fill="currentColor" /></button>

        <button
          onClick={() => setIsSoundMenuOpen(!isSoundMenuOpen)}
          className={`w-13 h-13 sm:w-15 sm:h-15 rounded-2xl flex items-center justify-center hover:scale-105 active:scale-95 shadow-lg border ${
            isSoundPlaying || isSoundMenuOpen ? '' : 'bg-[var(--bg-card)] text-[var(--text-main)] border-[var(--border)] hover:bg-[var(--bg-hover)]'
          }`}
          style={isSoundPlaying || isSoundMenuOpen ? { color: SOUND_COLORS[currentSound], backgroundColor: `${SOUND_COLORS[currentSound]}1F`, borderColor: `${SOUND_COLORS[currentSound]}55` } : undefined}
          title={t('nav.sounds')}
        >
          {isSoundPlaying ? <Volume2 size={20} className="animate-pulse" /> : <VolumeX size={20} />}
        </button>

        <button onClick={isActive ? pauseTimer : startTimer} className={`w-20 h-20 sm:w-24 sm:h-24 rounded-3xl flex items-center justify-center hover:opacity-95 shadow-2xl hover:scale-105 active:scale-95 ${isFocus ? 'bg-gradient-to-br from-violet-600 to-indigo-600 text-white shadow-violet-900/35' : 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-emerald-900/35'}`} title="Play / Pause (Space)">
          {isActive ? <Pause size={34} fill="currentColor" /> : <Play size={34} fill="currentColor" className="ml-1" />}
        </button>

        <button onClick={handleAddFiveMinutes} className="w-13 h-13 sm:w-15 sm:h-15 rounded-2xl flex items-center justify-center hover:scale-105 active:scale-95 shadow-lg bg-[var(--bg-card)] text-[var(--text-main)] border border-[var(--border)] hover:text-violet-400 font-mono text-xs font-bold" title="+5 min">+5m</button>

        {preForm.method === 'Pomodoro' && (
          <button onClick={handleSkip} className="w-13 h-13 sm:w-15 sm:h-15 rounded-2xl flex items-center justify-center hover:scale-105 active:scale-95 shadow-lg bg-[var(--bg-card)] text-[var(--text-main)] border border-[var(--border)] hover:bg-[var(--bg-hover)]" title="Skip Phase">
            <SkipForward size={20} />
          </button>
        )}

        <button onClick={toggleZenMode} className="w-13 h-13 sm:w-15 sm:h-15 rounded-2xl flex items-center justify-center hover:scale-105 active:scale-95 shadow-lg bg-[var(--bg-card)] text-[var(--text-main)] border border-[var(--border)] hover:bg-[var(--bg-hover)]" title={isZenMode ? 'Exit Zen Mode' : 'Enter Zen Mode'}>
          {isZenMode ? <Minimize size={20} /> : <Maximize size={20} />}
        </button>
      </div>

      {isZenMode && <div className="absolute top-[max(1rem,env(safe-area-inset-top))] right-4 text-xs font-mono text-[var(--text-muted)] opacity-60">{t('activeSession.zenActive')}</div>}
    </div>
  );
};

export default ActiveSession;
