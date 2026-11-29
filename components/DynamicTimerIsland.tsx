import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTimer, useStudy } from '../context/StudyContext';
import { getAccentPalette } from '../utils/themeConfig';
import { syncMediaSessionOnStateChange, clearMediaSessionTimer } from '../utils/liveActivity';
import { Play, Pause, RotateCcw, Zap, Coffee, Brain, Hexagon, ChevronDown, ChevronUp, Volume2 } from 'lucide-react';

/**
 * DynamicTimerIsland — MindFlow-Native Floating Timer Island (Zero-Lag)
 * - Coherent with MindFlow's Light/Dark theme and dynamic Accent Color.
 * - On desktop (md+): floats cleanly at top-center.
 * - On iPhone/mobile (< md): floats just above the bottom nav bar (never covers the
 *   iPhone notch or PageHeader, easy one-handed thumb tap).
 * - Syncs iOS Media Session ONLY on state transitions (play/pause/mode/sound) — zero per-second lag.
 */
const DynamicTimerIsland: React.FC = () => {
  const { timer, toggleTimer, resetTimer, addMinutesToTimer, setTimerMode } = useTimer();
  const { t, settings, isFocusSessionActive, isSoundPlaying, setIsSoundMenuOpen, tasks } = useStudy();
  const [expanded, setExpanded] = useState(false);

  const accentPal = getAccentPalette(settings.accentColor);
  const isLight = settings.theme === 'light';

  const totalSeconds =
    (timer.mode === 'focus'
      ? settings.focusDuration
      : timer.mode === 'shortBreak'
      ? settings.shortBreakDuration
      : settings.longBreakDuration) * 60;

  const effectiveTotal = Math.max(totalSeconds, timer.timeLeft);
  const progressPct = effectiveTotal > 0
    ? Math.max(0, Math.min(100, ((effectiveTotal - timer.timeLeft) / effectiveTotal) * 100))
    : 0;

  const mins = Math.floor(timer.timeLeft / 60);
  const secs = timer.timeLeft % 60;
  const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  const activeTaskTitle = useMemo(() => {
    const first = tasks.find(tk => !tk.completed);
    return first?.title;
  }, [tasks]);

  const modeMeta = {
    focus: {
      label: t('focus.work') || 'Studio',
      color: accentPal.primary,
      icon: Zap,
    },
    shortBreak: {
      label: t('focus.break') || 'Pausa',
      color: '#10b981',
      icon: Coffee,
    },
    longBreak: {
      label: t('focus.longBreak') || 'Lunga',
      color: '#3b82f6',
      icon: Brain,
    },
  }[timer.mode];

  const ModeIcon = modeMeta.icon;

  // Keep latest timeLeft in a ref so Media Session effect does NOT re-run every second!
  const timeLeftRef = useRef(timer.timeLeft);
  timeLeftRef.current = timer.timeLeft;

  // Zero-lag Media Session sync: ONLY fires on play/pause/mode/ambient-sound state transitions
  useEffect(() => {
    if (!timer.isActive || !isSoundPlaying) {
      if (!isSoundPlaying) clearMediaSessionTimer();
      return;
    }

    syncMediaSessionOnStateChange(
      {
        modeLabel: modeMeta.label,
        taskTitle: activeTaskTitle,
        isActive: timer.isActive,
        totalSeconds: effectiveTotal,
        timeLeft: timeLeftRef.current,
      },
      {
        onPlay: () => {
          if (!timer.isActive) toggleTimer();
        },
        onPause: () => {
          if (timer.isActive) toggleTimer();
        },
        onStop: () => resetTimer(),
      }
    );
  }, [timer.isActive, timer.mode, isSoundPlaying, modeMeta.label, activeTaskTitle, effectiveTotal, toggleTimer, resetTimer]);

  // Collapse cleanly if GlobalTimer or FocusSession opens
  useEffect(() => {
    if (timer.isVisible || isFocusSessionActive) {
      setExpanded(false);
    }
  }, [timer.isVisible, isFocusSessionActive]);

  const isMidSession = timer.timeLeft > 0 && timer.timeLeft < totalSeconds;
  const shouldShowPill = (timer.isActive || isMidSession) && !timer.isVisible && !isFocusSessionActive;

  if (!shouldShowPill) return null;

  const ringR = 9;
  const ringCirc = 2 * Math.PI * ringR;
  const ringOffset = ringCirc * (1 - progressPct / 100);

  return createPortal(
    <>
      {/* Subtle tap-outside scrim when expanded */}
      {expanded && (
        <div
          onClick={() => setExpanded(false)}
          className="fixed inset-0 z-[108] bg-black/25 animate-fade-in"
        />
      )}

      <div className="fixed bottom-[calc(4.85rem+env(safe-area-inset-bottom))] md:bottom-auto md:top-3 inset-x-0 z-[109] flex justify-center px-4 pointer-events-none">
        <div
          className={`pointer-events-auto transform-gpu bg-[var(--bg-card)]/95 text-[var(--text-main)] backdrop-blur-md border transition-[transform,opacity] duration-200 overflow-hidden ${
            expanded
              ? 'w-full max-w-[356px] rounded-3xl shadow-2xl'
              : 'rounded-full shadow-lg'
          }`}
          style={{
            borderColor: timer.isActive ? `${modeMeta.color}55` : 'var(--border)',
            boxShadow: timer.isActive
              ? isLight
                ? `0 8px 28px ${modeMeta.color}24, 0 2px 8px rgba(15,23,42,0.08)`
                : `0 10px 32px ${modeMeta.color}22, 0 4px 14px rgba(0,0,0,0.45)`
              : undefined,
          }}
        >
          {!expanded ? (
            /* COMPACT MINDFLOW ISLAND PILL */
            <div className="flex items-center gap-2 pl-2 pr-2 py-1.5">
              <button
                type="button"
                onClick={() => setExpanded(true)}
                className="flex items-center gap-2.5 pl-1 pr-2 py-0.5 rounded-full active:scale-[0.98] transition-transform"
                aria-label="Espandi MindFlow Timer"
              >
                {/* MindFlow Circular Progress Badge */}
                <div className="relative w-6 h-6 flex items-center justify-center shrink-0">
                  <svg className="w-6 h-6 -rotate-90" viewBox="0 0 22 22">
                    <circle cx="11" cy="11" r={ringR} fill="none" stroke="var(--border)" strokeWidth="2.2" />
                    <circle
                      cx="11"
                      cy="11"
                      r={ringR}
                      fill="none"
                      stroke={modeMeta.color}
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeDasharray={ringCirc}
                      strokeDashoffset={ringOffset}
                    />
                  </svg>
                  <ModeIcon size={10} style={{ color: modeMeta.color }} className="absolute" />
                </div>

                <span
                  className="font-mono text-sm font-bold tracking-tight tabular-nums"
                  style={{ color: timer.isActive ? modeMeta.color : 'var(--text-main)' }}
                >
                  {formatted}
                </span>

                <span className="text-[11px] font-medium text-[var(--text-muted)] max-w-[110px] truncate">
                  {activeTaskTitle || modeMeta.label}
                </span>
              </button>

              {/* Direct one-tap Play/Pause button right on the pill */}
              <button
                type="button"
                onClick={toggleTimer}
                className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 active:scale-90 transition-transform"
                style={{
                  backgroundColor: timer.isActive ? `${modeMeta.color}20` : modeMeta.color,
                  color: timer.isActive ? modeMeta.color : '#ffffff',
                }}
                aria-label={timer.isActive ? t('focus.pause') : t('focus.start')}
              >
                {timer.isActive ? (
                  <Pause size={12} fill="currentColor" />
                ) : (
                  <Play size={12} fill="currentColor" className="ml-0.5" />
                )}
              </button>
            </div>
          ) : (
            /* EXPANDED MINDFLOW ISLAND CARD */
            <div className="p-4 space-y-3.5 animate-fade-in">
              {/* Top Row: MindFlow Brand + Mode + Collapse */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border"
                    style={{
                      backgroundColor: `${modeMeta.color}18`,
                      borderColor: `${modeMeta.color}35`,
                      color: modeMeta.color,
                    }}
                  >
                    <Hexagon size={15} className="stroke-[2.2px]" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: modeMeta.color }}>
                        {modeMeta.label}
                      </span>
                      <span className="text-[10px] font-mono text-[var(--text-muted)]">· MindFlow</span>
                    </div>
                    {activeTaskTitle && (
                      <div className="text-xs text-[var(--text-muted)] truncate max-w-[210px]">{activeTaskTitle}</div>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setExpanded(false)}
                  className="p-1.5 rounded-full bg-[var(--bg-input)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors shrink-0"
                  aria-label="Comprimi"
                >
                  <ChevronDown size={15} className="md:hidden" />
                  <ChevronUp size={15} className="hidden md:block" />
                </button>
              </div>

              {/* Center Row: Crisp Mono Timer + Quick Controls */}
              <div className="flex items-center justify-between gap-3">
                <div
                  className="font-mono text-4xl font-bold tracking-tight tabular-nums"
                  style={{ color: timer.isActive ? modeMeta.color : 'var(--text-main)' }}
                >
                  {formatted}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => addMinutesToTimer(5)}
                    className="px-2.5 py-2 rounded-xl bg-[var(--bg-input)] border border-[var(--border)] text-[11px] font-mono font-bold text-[var(--text-muted)] hover:text-[var(--text-main)] active:scale-95 transition-transform"
                  >
                    +5m
                  </button>
                  <button
                    type="button"
                    onClick={resetTimer}
                    className="p-2.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)] active:scale-95 transition-transform"
                    title={t('focus.reset')}
                    aria-label={t('focus.reset')}
                  >
                    <RotateCcw size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={toggleTimer}
                    className="w-11 h-11 rounded-2xl flex items-center justify-center shadow-md active:scale-95 transition-transform"
                    style={{
                      backgroundColor: timer.isActive ? 'var(--bg-input)' : modeMeta.color,
                      color: timer.isActive ? 'var(--text-main)' : '#ffffff',
                      border: timer.isActive ? '1px solid var(--border)' : 'none',
                    }}
                    title={timer.isActive ? t('focus.pause') : t('focus.start')}
                    aria-label={timer.isActive ? t('focus.pause') : t('focus.start')}
                  >
                    {timer.isActive ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" className="ml-0.5" />}
                  </button>
                </div>
              </div>

              {/* Thin Accent Progress Track */}
              <div className="h-1.5 w-full rounded-full bg-[var(--bg-input)] overflow-hidden">
                <div
                  className="h-full rounded-full transition-[width] duration-300"
                  style={{ width: `${progressPct}%`, backgroundColor: modeMeta.color }}
                />
              </div>

              {/* Bottom Row: Segmented Mode Switch + Ambient Sounds Shortcut */}
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <div className="flex items-center gap-1 bg-[var(--bg-input)] p-1 rounded-xl border border-[var(--border)] flex-1">
                  {(
                    [
                      { id: 'focus', label: t('focus.work') },
                      { id: 'shortBreak', label: t('focus.break') },
                      { id: 'longBreak', label: t('focus.longBreak') },
                    ] as const
                  ).map(m => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setTimerMode(m.id)}
                      className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-bold transition-colors ${
                        timer.mode === m.id
                          ? 'bg-[var(--bg-card)] text-[var(--text-main)] shadow-sm'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setExpanded(false);
                    setIsSoundMenuOpen(true);
                  }}
                  className={`p-2 rounded-xl border transition-colors shrink-0 ${
                    isSoundPlaying
                      ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30'
                      : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border)] hover:text-[var(--text-main)]'
                  }`}
                  title={t('nav.sounds')}
                  aria-label={t('nav.sounds')}
                >
                  <Volume2 size={16} />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </>,
    document.body
  );
};

export default DynamicTimerIsland;
