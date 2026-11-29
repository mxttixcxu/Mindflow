import React from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useTimer, useStudy } from '../context/StudyContext';
import { getAccentPalette } from '../utils/themeConfig';
import { Play, Pause, RotateCcw, X, Zap, Coffee, Brain, Plus, Maximize2 } from 'lucide-react';

const GlobalTimer = () => {
  const { timer, toggleTimer, resetTimer, addMinutesToTimer, setTimerVisibility, setTimerMode } = useTimer();
  const { t, settings, tasks } = useStudy();
  const navigate = useNavigate();
  const accentPal = getAccentPalette(settings.accentColor);

  if (!timer.isVisible) return null;

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const totalSeconds =
    (timer.mode === 'focus'
      ? settings.focusDuration
      : timer.mode === 'shortBreak'
      ? settings.shortBreakDuration
      : settings.longBreakDuration) * 60;
  const effectiveTotal = Math.max(timer.plannedDurationSeconds || totalSeconds, timer.timeLeft);
  const elapsedPercent = effectiveTotal > 0
    ? Math.max(0, Math.min(100, ((effectiveTotal - timer.timeLeft) / effectiveTotal) * 100))
    : 0;

  const linkedTask = timer.activeTaskId ? tasks.find(tk => tk.id === timer.activeTaskId) : undefined;

  const modeConfig = {
    focus: {
      hex: accentPal.primary,
      border: 'border-violet-500/30',
      label: t('focus.work') || 'Studio',
      icon: Zap,
    },
    shortBreak: {
      hex: '#10b981',
      border: 'border-emerald-500/30',
      label: t('focus.break') || 'Pausa',
      icon: Coffee,
    },
    longBreak: {
      hex: '#3b82f6',
      border: 'border-blue-500/30',
      label: t('focus.longBreak') || 'Lunga',
      icon: Brain,
    },
  };

  const currentTheme = modeConfig[timer.mode];
  const Icon = currentTheme.icon;

  const ringR = 54;
  const ringCirc = 2 * Math.PI * ringR;
  const ringOffset = ringCirc * (1 - elapsedPercent / 100);

  return createPortal(
    <>
      <div
        onClick={() => setTimerVisibility(false)}
        className="md:hidden fixed inset-0 z-[104] bg-black/40 animate-fade-in"
      />

      <div
        className={`fixed z-[105] inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] md:inset-x-auto md:bottom-6 md:right-6 md:w-76 bg-[var(--bg-card)]/95 border rounded-3xl animate-scale-in overflow-hidden backdrop-blur-md shadow-2xl ${currentTheme.border}`}
      >
        {/* Top Mode Segmented Switcher + Full Session + Close */}
        <div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-2">
          <div className="flex items-center gap-1 bg-[var(--bg-input)] p-1 rounded-xl border border-[var(--border)] flex-1">
            {([
              { id: 'focus', label: t('focus.work') },
              { id: 'shortBreak', label: t('focus.break') },
              { id: 'longBreak', label: t('focus.longBreak') },
            ] as const).map(m => (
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
              setTimerVisibility(false);
              navigate('/session', {
                state: linkedTask ? { taskId: linkedTask.id, taskTitle: linkedTask.title, testId: linkedTask.testId } : undefined
              });
            }}
            className="p-2 rounded-full bg-[var(--bg-input)] text-[var(--text-muted)] hover:text-violet-400 transition-colors shrink-0"
            title={t('nav.activeSession')}
            aria-label={t('nav.activeSession')}
          >
            <Maximize2 size={14} />
          </button>

          <button
            type="button"
            onClick={() => setTimerVisibility(false)}
            className="p-2 rounded-full bg-[var(--bg-input)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors shrink-0"
            aria-label={t('common.close')}
          >
            <X size={16} />
          </button>
        </div>

        <div className="px-5 pt-1 pb-5 flex flex-col items-center">
          {linkedTask && (
            <div className="text-[11px] text-[var(--text-muted)] truncate max-w-full mb-1 px-2">
              🎯 {linkedTask.title}
            </div>
          )}

          <div className="relative w-36 h-36 flex items-center justify-center my-1">
            <svg className="w-full h-full -rotate-90" viewBox="0 0 124 124">
              <circle cx="62" cy="62" r={ringR} fill="none" stroke="var(--bg-input)" strokeWidth="6" />
              <circle
                cx="62"
                cy="62"
                r={ringR}
                fill="none"
                stroke={currentTheme.hex}
                strokeWidth="6"
                strokeLinecap="round"
                strokeDasharray={ringCirc}
                strokeDashoffset={ringOffset}
                className="transition-[stroke-dashoffset] duration-300"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center select-none">
              <div className="flex items-center gap-1 mb-0.5">
                <Icon size={12} style={{ color: currentTheme.hex }} />
                <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  {currentTheme.label} · {timer.cycleCount || 1}/4
                </span>
              </div>
              <div
                className="text-4xl font-mono font-bold tracking-tight tabular-nums"
                style={{ color: timer.isActive ? currentTheme.hex : 'var(--text-main)' }}
              >
                {formatTime(timer.timeLeft)}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-center gap-4 mt-2 w-full">
            <button
              type="button"
              onClick={resetTimer}
              className="w-11 h-11 rounded-2xl bg-[var(--bg-input)] border border-[var(--border)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)] active:scale-95 transition-transform"
              title={t('focus.reset')}
              aria-label={t('focus.reset')}
            >
              <RotateCcw size={17} />
            </button>

            <button
              type="button"
              onClick={toggleTimer}
              className="w-16 h-14 flex items-center justify-center rounded-2xl shadow-lg active:scale-95 transition-transform"
              style={{
                backgroundColor: timer.isActive ? 'var(--bg-input)' : currentTheme.hex,
                color: timer.isActive ? 'var(--text-main)' : '#ffffff',
                border: timer.isActive ? '1px solid var(--border)' : 'none',
              }}
              aria-label={timer.isActive ? t('focus.pause') : t('focus.start')}
            >
              {timer.isActive ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" className="ml-0.5" />}
            </button>

            <button
              type="button"
              onClick={() => addMinutesToTimer(5)}
              className="w-11 h-11 rounded-2xl bg-[var(--bg-input)] border border-[var(--border)] flex items-center justify-center text-xs font-mono font-bold text-[var(--text-muted)] hover:text-violet-400 active:scale-95 transition-transform"
              title="+5 min"
              aria-label="+5 min"
            >
              <Plus size={12} />5m
            </button>
          </div>
        </div>
      </div>
    </>,
    document.body
  );
};

export default GlobalTimer;
