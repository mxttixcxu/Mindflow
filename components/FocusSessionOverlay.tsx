import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useStudy, useTimer, generateId, getLocalDate } from '../context/StudyContext';
import { SOUND_COLORS } from '../utils/soundConfig';
import { normalizeDate } from '../utils/dateUtils';
import {
  Play, Pause, RotateCcw, Volume2, VolumeX, Maximize2, Minimize2, X,
  CheckCircle2, Circle, SlidersHorizontal, Loader2, Plus, Lightbulb, ChevronDown
} from 'lucide-react';

const PARKED_NOTES_KEY = 'mindflow_focus_parked_notes_v1';

const FocusSessionOverlayContent: React.FC = () => {
  const {
    exitFocusSession,
    tasks,
    addTask,
    toggleTaskComplete,
    isSoundPlaying,
    toggleSound,
    setIsSoundMenuOpen,
    isSoundMenuOpen,
    currentSound,
    activeSounds,
    soundLoading,
    settings,
    t
  } = useStudy();

  const { timer, toggleTimer, resetTimer, addMinutesToTimer, setTimerMode, setActiveFocusTarget } = useTimer();
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isTaskMenuOpen, setIsTaskMenuOpen] = useState(false);
  const [isNoteOpen, setIsNoteOpen] = useState(false);
  const [quickNote, setQuickNote] = useState('');
  const [parkedNotes, setParkedNotes] = useState<string[]>(() => {
    try {
      const raw = sessionStorage.getItem(PARKED_NOTES_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string').slice(0, 10) : [];
    } catch {
      return [];
    }
  });
  // Separate refs for mobile & desktop dropdowns so desktop selection works reliably!
  const mobileTaskMenuRef = useRef<HTMLDivElement>(null);
  const desktopTaskMenuRef = useRef<HTMLDivElement>(null);

  const canFullscreen =
    typeof document !== 'undefined' && typeof document.documentElement?.requestFullscreen === 'function';

  useEffect(() => {
    try {
      sessionStorage.setItem(PARKED_NOTES_KEY, JSON.stringify(parkedNotes));
    } catch {}
  }, [parkedNotes]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  // Close open Focus HUD popovers on Escape BEFORE StudyContext exits Focus Mode
  useEffect(() => {
    if (!isTaskMenuOpen && !isNoteOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (isTaskMenuOpen) setIsTaskMenuOpen(false);
        if (isNoteOpen) setIsNoteOpen(false);
      }
    };
    window.addEventListener('keydown', handleEsc, true);
    return () => window.removeEventListener('keydown', handleEsc, true);
  }, [isTaskMenuOpen, isNoteOpen]);

  useEffect(() => {
    if (!isTaskMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      const inMobile = mobileTaskMenuRef.current?.contains(target);
      const inDesktop = desktopTaskMenuRef.current?.contains(target);
      if (!inMobile && !inDesktop) {
        setIsTaskMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isTaskMenuOpen]);

  const today = getLocalDate();

  const activeTasks = useMemo(() => {
    const priorityRank = { high: 0, medium: 1, low: 2 };
    return tasks
      .filter(task => !task.completed && (!task.date || task.date === 'null' || normalizeDate(task.date) <= today))
      .sort((a, b) => (priorityRank[a.priority || 'medium'] ?? 1) - (priorityRank[b.priority || 'medium'] ?? 1));
  }, [tasks, today]);

  const currentFocusTask = useMemo(() => {
    if (timer.activeTaskId) {
      const found = activeTasks.find(item => item.id === timer.activeTaskId);
      if (found) return found;
    }
    return activeTasks[0] || null;
  }, [activeTasks, timer.activeTaskId]);

  // Keep global timer activeTaskId synced with currentFocusTask when Focus HUD opens
  useEffect(() => {
    if (currentFocusTask && timer.activeTaskId !== currentFocusTask.id) {
      setActiveFocusTarget(currentFocusTask.id, currentFocusTask.testId || null);
    }
  }, [currentFocusTask, timer.activeTaskId, setActiveFocusTarget]);

  const toggleFullscreen = () => {
    if (!canFullscreen) return;
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else if (document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  };

  const handleSelectTask = (taskId: string, testId?: string) => {
    setActiveFocusTarget(taskId, testId || null);
    setIsTaskMenuOpen(false);
  };

  const handleParkNote = (e: React.FormEvent) => {
    e.preventDefault();
    const text = quickNote.trim();
    if (!text) return;
    setParkedNotes(prev => [text, ...prev].slice(0, 10));
    setQuickNote('');
  };

  const promoteNoteToTask = (idx: number) => {
    const text = parkedNotes[idx];
    if (!text) return;
    addTask({
      id: generateId(),
      title: text,
      completed: false,
      date: today,
      priority: 'medium',
      testId: currentFocusTask?.testId,
    });
    setParkedNotes(prev => prev.filter((_, i) => i !== idx));
  };

  const totalModeSeconds =
    (timer.mode === 'focus'
      ? settings.focusDuration
      : timer.mode === 'shortBreak'
      ? settings.shortBreakDuration
      : settings.longBreakDuration) * 60;
  const effectiveTotalSeconds = Math.max(timer.plannedDurationSeconds || totalModeSeconds, timer.timeLeft);
  const progressPercent = effectiveTotalSeconds > 0
    ? Math.max(0, Math.min(100, ((effectiveTotalSeconds - timer.timeLeft) / effectiveTotalSeconds) * 100))
    : 0;

  const minutes = Math.floor(timer.timeLeft / 60);
  const seconds = timer.timeLeft % 60;
  const timeFormatted = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

  const activeSoundColor = SOUND_COLORS[currentSound] || '#10b981';
  const activeLayerCount = isSoundPlaying ? Object.keys(activeSounds).length : 0;

  const timerColorCls = timer.isActive
    ? timer.mode === 'shortBreak'
      ? 'text-emerald-600 dark:text-emerald-400'
      : timer.mode === 'longBreak'
      ? 'text-blue-600 dark:text-blue-400'
      : 'text-violet-600 dark:text-violet-400'
    : 'text-[var(--text-main)]';

  return (
    <aside
      aria-label="Focus Session Controls"
      className="sticky top-[calc(0.45rem+env(safe-area-inset-top))] md:top-3 z-50 px-3 sm:px-4 mb-3 sm:mb-4 transition-all duration-300"
    >
      <div className="max-w-6xl mx-auto bg-[var(--bg-card)]/95 backdrop-blur-xl border border-violet-500/30 shadow-xl shadow-black/20 dark:shadow-black/40 rounded-2xl relative">

        {/* MOBILE LAYOUT (< md) */}
        <div className="md:hidden px-3.5 py-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div ref={mobileTaskMenuRef} className="flex items-center gap-2 min-w-0 flex-1 relative">
              <span className="relative flex h-2.5 w-2.5 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-violet-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-violet-500"></span>
              </span>

              {currentFocusTask ? (
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  <button
                    onClick={() => toggleTaskComplete(currentFocusTask.id)}
                    className="text-[var(--text-muted)] hover:text-emerald-400 transition-colors shrink-0 p-0.5"
                    title={t('focus.completeTask')}
                  >
                    <Circle size={15} />
                  </button>
                  <button
                    onClick={() => setIsTaskMenuOpen(!isTaskMenuOpen)}
                    className="flex items-center gap-1 text-xs text-[var(--text-main)] font-semibold min-w-0 flex-1 overflow-hidden text-left"
                    title={currentFocusTask.title}
                  >
                    <span className="truncate">{currentFocusTask.title}</span>
                    {activeTasks.length > 1 && <ChevronDown size={13} className="shrink-0 opacity-60" />}
                  </button>
                </div>
              ) : (
                <span className="text-xs font-semibold text-violet-600 dark:text-violet-400 flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
                  <span className="truncate">{t('focus.label')} · {timer.cycleCount || 1}/4</span>
                </span>
              )}

              {isTaskMenuOpen && activeTasks.length > 1 && (
                <div className="absolute left-0 top-8 w-72 max-w-[calc(100vw-2.5rem)] bg-[var(--bg-card)] border border-[var(--border)] rounded-xl shadow-2xl p-1.5 z-[60] animate-fade-in">
                  <div className="px-2.5 py-1 text-[10px] font-mono uppercase text-[var(--text-muted)]">
                    {t('focus.selectTask')}
                  </div>
                  <div className="max-h-48 overflow-y-auto custom-scrollbar space-y-0.5">
                    {activeTasks.map(task => (
                      <button
                        key={task.id}
                        onClick={() => handleSelectTask(task.id, task.testId)}
                        className={`w-full text-left px-2.5 py-2 rounded-lg text-xs transition-colors flex items-center justify-between gap-2 min-w-0 ${
                          currentFocusTask?.id === task.id
                            ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300 font-semibold'
                            : 'text-[var(--text-main)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <span className="truncate min-w-0 flex-1">{task.title}</span>
                        {task.priority === 'high' && <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <button
              onClick={exitFocusSession}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-400 text-[11px] font-bold active:scale-95 transition-all shrink-0"
              title={t('focus.exit')}
            >
              <X size={13} />
              <span>{t('focus.exit')}</span>
            </button>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 bg-[var(--bg-input)] border border-[var(--border)] px-2.5 py-1.5 rounded-xl">
              <span className={`font-mono text-base font-bold tabular-nums tracking-wider ${timerColorCls}`}>
                {timeFormatted}
              </span>
              <span className="text-[10px] font-mono text-[var(--text-muted)]">{timer.cycleCount || 1}/4</span>
              <div className="flex items-center gap-0.5 border-l border-[var(--border)] pl-1.5">
                <button
                  onClick={toggleTimer}
                  className="p-1.5 rounded-lg bg-violet-500/15 text-violet-400 active:scale-95 transition-all"
                  title={timer.isActive ? t('focus.pause') : t('focus.start')}
                >
                  {timer.isActive ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
                </button>
                <button
                  onClick={() => addMinutesToTimer(5)}
                  className="px-1.5 py-1 text-[10px] font-mono font-bold text-[var(--text-muted)] hover:text-violet-400 rounded-lg"
                >
                  +5m
                </button>
                <button
                  onClick={resetTimer}
                  className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-main)] rounded-lg"
                  title={t('focus.reset')}
                >
                  <RotateCcw size={13} />
                </button>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setIsNoteOpen(!isNoteOpen)}
                className={`p-2 rounded-xl border transition-colors relative ${
                  isNoteOpen
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-400'
                    : 'bg-[var(--bg-input)] border-[var(--border)] text-[var(--text-muted)]'
                }`}
                title={t('focus.quickCapture')}
              >
                <Lightbulb size={15} />
                {parkedNotes.length > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-amber-500 text-black text-[9px] font-bold flex items-center justify-center">
                    {parkedNotes.length}
                  </span>
                )}
              </button>

              <div className="flex items-center rounded-xl border border-[var(--border)] bg-[var(--bg-input)] overflow-hidden">
                <button
                  onClick={toggleSound}
                  className="p-2 transition-all"
                  style={
                    isSoundPlaying
                      ? { backgroundColor: `${activeSoundColor}22`, color: activeSoundColor }
                      : { color: 'var(--text-muted)' }
                  }
                  title={t('nav.sounds')}
                >
                  {soundLoading ? <Loader2 size={15} className="animate-spin" /> : isSoundPlaying ? <Volume2 size={15} className="animate-pulse" /> : <VolumeX size={15} />}
                </button>
                <button
                  onClick={() => setIsSoundMenuOpen(!isSoundMenuOpen)}
                  className={`p-2 border-l border-[var(--border)] transition-colors ${
                    isSoundMenuOpen ? 'bg-violet-500/20 text-violet-700 dark:text-violet-300' : 'text-[var(--text-muted)]'
                  }`}
                  title={t('focus.soundPicker')}
                >
                  <SlidersHorizontal size={14} />
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1 bg-[var(--bg-input)] p-1 rounded-xl border border-[var(--border)]">
            {([
              { id: 'focus', label: t('focus.work'), activeCls: 'bg-violet-500/20 text-violet-700 dark:text-violet-300' },
              { id: 'shortBreak', label: t('focus.break'), activeCls: 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300' },
              { id: 'longBreak', label: t('focus.longBreak'), activeCls: 'bg-blue-500/20 text-blue-700 dark:text-blue-300' },
            ] as const).map(m => (
              <button
                key={m.id}
                onClick={() => setTimerMode(m.id)}
                className={`py-1 rounded-lg text-[11px] font-bold transition-colors ${
                  timer.mode === m.id ? m.activeCls : 'text-[var(--text-muted)]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {/* DESKTOP LAYOUT (md+) */}
        <div className="hidden md:flex px-4 py-2.5 items-center justify-between gap-2.5 lg:gap-3 text-sm">
          <div ref={desktopTaskMenuRef} className="flex items-center gap-2.5 lg:gap-3 flex-1 min-w-0 relative">
            <div className="flex items-center gap-2 shrink-0">
              <span className="relative flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-violet-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-violet-500"></span>
              </span>
              <span className="text-xs font-semibold tracking-wide uppercase font-mono text-violet-600 dark:text-violet-400 whitespace-nowrap">
                <span className="hidden lg:inline">{t('focus.label')} · </span>{timer.cycleCount || 1}/4
              </span>
            </div>

            <div className="flex items-center gap-1.5 border-l border-[var(--border)] pl-2.5 lg:pl-3 text-xs flex-1 min-w-0 overflow-hidden">
              {currentFocusTask ? (
                <>
                  <button
                    onClick={() => toggleTaskComplete(currentFocusTask.id)}
                    className="text-[var(--text-muted)] hover:text-emerald-500 transition-colors shrink-0"
                    title={t('focus.completeTask')}
                  >
                    <Circle size={14} />
                  </button>
                  <button
                    onClick={() => setIsTaskMenuOpen(!isTaskMenuOpen)}
                    className="flex items-center gap-1 text-[var(--text-main)] hover:text-violet-600 dark:hover:text-violet-400 transition-colors flex-1 min-w-0 overflow-hidden text-left"
                    title={`${currentFocusTask.title} — ${t('focus.switchTask')}`}
                  >
                    <span className="truncate font-medium min-w-0">{currentFocusTask.title}</span>
                    {activeTasks.length > 1 && <ChevronDown size={12} className="shrink-0 opacity-60" />}
                  </button>
                </>
              ) : (
                <span
                  className="text-[var(--text-muted)] flex items-center gap-1.5 flex-1 min-w-0 overflow-hidden"
                  title={t('focus.noTasksLeft')}
                >
                  <CheckCircle2 size={13} className="text-emerald-500 shrink-0" />
                  <span className="truncate min-w-0">{t('focus.noTasksLeft')}</span>
                </span>
              )}
            </div>

            {isTaskMenuOpen && activeTasks.length > 1 && (
              <div className="absolute left-0 top-10 w-72 bg-[var(--bg-card)] border border-[var(--border)] rounded-xl shadow-2xl p-1.5 z-[60] animate-fade-in">
                <div className="px-2.5 py-1 text-[10px] font-mono uppercase text-[var(--text-muted)]">
                  {t('focus.selectTask')}
                </div>
                <div className="max-h-48 overflow-y-auto custom-scrollbar space-y-0.5">
                  {activeTasks.map(task => (
                    <button
                      key={task.id}
                      onClick={() => handleSelectTask(task.id, task.testId)}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs transition-colors flex items-center justify-between gap-2 min-w-0 ${
                        currentFocusTask?.id === task.id
                          ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300 font-semibold'
                          : 'text-[var(--text-main)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span className="truncate min-w-0 flex-1">{task.title}</span>
                      {task.priority === 'high' && <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0 bg-[var(--bg-input)] border border-[var(--border)] px-2.5 lg:px-3 py-1 rounded-xl">
            <span className={`font-mono text-base font-bold tabular-nums tracking-wider ${timerColorCls}`}>
              {timeFormatted}
            </span>

            <div className="flex items-center gap-1 border-l border-[var(--border)] pl-2">
              <button
                onClick={toggleTimer}
                className="p-1 hover:text-[var(--text-main)] text-[var(--text-muted)] transition-colors rounded"
                title={timer.isActive ? t('focus.pause') : t('focus.start')}
              >
                {timer.isActive ? <Pause size={14} /> : <Play size={14} />}
              </button>
              <button
                onClick={() => addMinutesToTimer(5)}
                className="px-1 py-0.5 text-[10px] font-mono font-bold hover:text-violet-600 dark:hover:text-violet-400 text-[var(--text-muted)] transition-colors rounded"
                title="+5 min"
              >
                +5m
              </button>
              <button
                onClick={resetTimer}
                className="p-1 hover:text-[var(--text-main)] text-[var(--text-muted)] transition-colors rounded"
                title={t('focus.reset')}
              >
                <RotateCcw size={13} />
              </button>
            </div>

            <div className="flex items-center text-[10px] font-mono gap-1 ml-1 border-l border-[var(--border)] pl-2">
              {([
                { id: 'focus', label: t('focus.work'), active: 'bg-violet-500/20 text-violet-700 dark:text-violet-300 font-semibold' },
                { id: 'shortBreak', label: t('focus.break'), active: 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-semibold' },
                { id: 'longBreak', label: t('focus.longBreak'), active: 'bg-blue-500/20 text-blue-700 dark:text-blue-300 font-semibold' },
              ] as const).map(m => (
                <button
                  key={m.id}
                  onClick={() => setTimerMode(m.id)}
                  className={`px-1.5 py-0.5 rounded transition-colors whitespace-nowrap ${
                    timer.mode === m.id ? m.active : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => setIsNoteOpen(!isNoteOpen)}
              className={`p-1.5 rounded-lg border transition-colors relative ${
                isNoteOpen
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-600 dark:text-amber-400'
                  : 'border-[var(--border)] hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
              title={t('focus.quickCapture')}
            >
              <Lightbulb size={14} />
              {parkedNotes.length > 0 && (
                <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-amber-500 text-black text-[9px] font-bold flex items-center justify-center">
                  {parkedNotes.length}
                </span>
              )}
            </button>

            <div className="flex items-center rounded-lg border border-[var(--border)] overflow-hidden">
              <button
                onClick={toggleSound}
                className="px-2 py-1.5 transition-all text-xs flex items-center gap-1.5"
                style={
                  isSoundPlaying
                    ? { backgroundColor: `${activeSoundColor}20`, color: activeSoundColor }
                    : { color: 'var(--text-muted)' }
                }
                title={`${t('nav.sounds')}: ${t(`sounds.${currentSound}`)}`}
              >
                {soundLoading ? <Loader2 size={14} className="animate-spin" /> : isSoundPlaying ? <Volume2 size={14} className="animate-pulse" /> : <VolumeX size={14} />}
                <span className="hidden xl:inline text-[11px] max-w-[85px] truncate">
                  {activeLayerCount > 1 ? `${t('sounds.mix')} (${activeLayerCount})` : t(`sounds.${currentSound}`)}
                </span>
              </button>
              <button
                onClick={() => setIsSoundMenuOpen(!isSoundMenuOpen)}
                className={`px-1.5 py-1.5 border-l border-[var(--border)] transition-colors ${
                  isSoundMenuOpen ? 'bg-violet-500/20 text-violet-700 dark:text-violet-300' : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)]'
                }`}
                title={t('focus.soundPicker')}
              >
                <SlidersHorizontal size={13} />
              </button>
            </div>

            {canFullscreen && (
              <button
                onClick={toggleFullscreen}
                className="p-1.5 rounded-lg border border-[var(--border)] hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
                title={isFullscreen ? t('focus.fullscreenExit') : t('focus.fullscreenEnter')}
              >
                {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              </button>
            )}

            <button
              onClick={exitFocusSession}
              className="flex items-center gap-1.5 px-2.5 lg:px-3 py-1.5 rounded-lg bg-[var(--bg-hover)] hover:bg-rose-500/15 border border-[var(--border)] hover:border-rose-500/30 text-[var(--text-main)] hover:text-rose-500 transition-all font-medium text-xs whitespace-nowrap"
              title={t('focus.exit')}
            >
              <X size={13} />
              <span>{t('focus.exit')}</span>
              <span className="hidden xl:inline text-[10px] font-mono text-[var(--text-muted)] opacity-60">Esc</span>
            </button>
          </div>
        </div>

        {/* Distraction Parking Lot (kept separate from tasks until promoted!) */}
        {isNoteOpen && (
          <div className="px-3.5 sm:px-4 py-2.5 border-t border-[var(--border)] bg-[var(--bg-input)]/80 space-y-2 animate-fade-in">
            <form onSubmit={handleParkNote} className="flex items-center gap-2">
              <Lightbulb size={15} className="text-amber-500 shrink-0" />
              <input
                type="text"
                autoFocus
                value={quickNote}
                onChange={e => setQuickNote(e.target.value)}
                placeholder={t('focus.quickCapturePlaceholder')}
                className="flex-1 min-w-0 bg-transparent text-xs text-[var(--text-main)] placeholder-[var(--text-muted)] outline-none"
              />
              <button
                type="submit"
                disabled={!quickNote.trim()}
                className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-40 text-amber-700 dark:text-amber-300 text-xs font-bold flex items-center gap-1 transition-colors shrink-0"
              >
                <Plus size={13} /> {settings.language === 'it' ? 'Parcheggia' : 'Park'}
              </button>
            </form>
            {parkedNotes.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {parkedNotes.map((note, idx) => (
                  <div key={idx} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border)] text-[11px] text-[var(--text-main)]">
                    <span className="max-w-[200px] truncate">{note}</span>
                    <button
                      type="button"
                      onClick={() => promoteNoteToTask(idx)}
                      className="text-[10px] font-bold text-violet-400 hover:underline"
                    >
                      +Task
                    </button>
                    <button
                      type="button"
                      onClick={() => setParkedNotes(prev => prev.filter((_, i) => i !== idx))}
                      className="text-[var(--text-muted)] hover:text-rose-400"
                    >
                      <X size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="h-1 w-full bg-[var(--bg-input)] rounded-b-2xl overflow-hidden">
          <div
            className={`h-full transition-all duration-500 ${
              timer.mode === 'shortBreak' ? 'bg-emerald-500' : timer.mode === 'longBreak' ? 'bg-blue-500' : 'bg-violet-500'
            }`}
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>
    </aside>
  );
};

// Lightweight outer wrapper: prevents subscribing to 1Hz useTimer() ticks when Focus Mode is OFF!
const FocusSessionOverlay: React.FC = () => {
  const { isFocusSessionActive } = useStudy();
  if (!isFocusSessionActive) return null;
  return <FocusSessionOverlayContent />;
};

export default FocusSessionOverlay;
