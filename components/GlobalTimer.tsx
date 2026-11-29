import React from 'react';
import { useTimer, useStudy } from '../context/StudyContext';
import { getAccentPalette } from '../utils/themeConfig';
import { Play, Pause, RotateCcw, X, Zap, Coffee, Brain } from 'lucide-react';

const GlobalTimer = () => {
  const { timer, toggleTimer, resetTimer, addMinutesToTimer, setTimerVisibility, setTimerMode } = useTimer();
  const { t, settings } = useStudy();
  const accentPal = getAccentPalette(settings.accentColor);

  if (!timer.isVisible) return null;

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const totalSeconds =
    (timer.mode === 'focus'
      ? settings.focusDuration
      : timer.mode === 'shortBreak'
      ? settings.shortBreakDuration
      : settings.longBreakDuration) * 60;
  const remainingPercent = totalSeconds > 0
    ? Math.max(0, Math.min(100, (timer.timeLeft / totalSeconds) * 100))
    : 0;

  // Visual Theme Config based on Mode
  const modeConfig = {
    focus: {
        color: 'text-violet-500',
        bg: 'bg-violet-500/10',
        border: 'border-violet-500/20',
        glow: 'shadow-[0_4px_20px_rgba(139,92,246,0.15)]',
        label: t('focus.work') || 'Focus',
        icon: Zap,
        progressColor: 'bg-violet-500'
    },
    shortBreak: {
        color: 'text-emerald-500',
        bg: 'bg-emerald-500/10',
        border: 'border-emerald-500/20',
        glow: 'shadow-[0_4px_20px_rgba(16,185,129,0.15)]',
        label: t('settings.shortBrk') || 'Pausa Breve',
        icon: Coffee,
        progressColor: 'bg-emerald-500'
    },
    longBreak: {
        color: 'text-blue-500',
        bg: 'bg-blue-500/10',
        border: 'border-blue-500/20',
        glow: 'shadow-[0_4px_20px_rgba(59,130,246,0.15)]',
        label: t('settings.longBrk') || 'Pausa Lunga',
        icon: Brain,
        progressColor: 'bg-blue-500'
    }
  };

  const currentTheme = modeConfig[timer.mode];
  const Icon = currentTheme.icon;

  const handleCycleMode = () => {
      if (timer.mode === 'focus') setTimerMode('shortBreak');
      else if (timer.mode === 'shortBreak') setTimerMode('longBreak');
      else setTimerMode('focus');
  };

  return (
    <div className={`fixed bottom-20 md:bottom-6 right-4 md:right-6 z-[60] w-64 bg-[var(--bg-card)] border rounded-2xl animate-scale-in overflow-hidden transition-all duration-300 backdrop-blur-xl ${currentTheme.border} ${timer.isActive ? currentTheme.glow : 'shadow-lg'}`}>
      
      {/* Header */}
      <div className="flex justify-between items-center px-4 pt-3 pb-1">
          <div className="flex items-center gap-1.5">
              <Icon size={12} className={currentTheme.color} />
              <span className={`text-[10px] font-bold uppercase tracking-wider ${currentTheme.color}`}>{currentTheme.label}</span>
          </div>
          <div className="flex items-center gap-1.5">
              <button
                  onClick={() => addMinutesToTimer(5)}
                  className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-[var(--bg-input)] text-[var(--text-muted)] hover:text-violet-400 transition-colors"
                  title="+5 min"
              >
                  +5m
              </button>
              <button onClick={() => setTimerVisibility(false)} className="text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors">
                 <X size={14} />
              </button>
          </div>
      </div>

      <div className="p-4 pt-1 text-center">
        <div className={`text-5xl font-mono font-bold tracking-tight tabular-nums transition-colors duration-300 select-none ${timer.isActive ? currentTheme.color : 'text-[var(--text-main)]'}`}>
            {formatTime(timer.timeLeft)}
        </div>

        <div className="flex justify-center gap-4 mt-4 items-center">
            <button 
                onClick={resetTimer}
                className="p-2 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-input)] transition-all"
                title={t('focus.reset')}
            >
                <RotateCcw size={16} />
            </button>

            <button 
                onClick={toggleTimer}
                className={`w-12 h-12 flex items-center justify-center rounded-xl transition-all shadow-md active:scale-95 ${timer.isActive ? 'bg-[var(--bg-input)] text-[var(--text-main)] border border-[var(--border)]' : 'text-white shadow-lg'}`}
                style={{ backgroundColor: !timer.isActive ? (timer.mode === 'focus' ? accentPal.primary : timer.mode === 'shortBreak' ? '#10b981' : '#3b82f6') : '' }}
            >
                {timer.isActive ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
            </button>
            
            {/* Quick Switch Mode */}
            <button 
                onClick={handleCycleMode}
                className={`p-2 rounded-full transition-all hover:bg-[var(--bg-input)] ${
                    timer.mode === 'focus' ? 'text-emerald-500' : 
                    timer.mode === 'shortBreak' ? 'text-blue-500' : 
                    'text-violet-500'
                }`}
                title="Next Mode"
            >
                {timer.mode === 'focus' ? <Coffee size={16}/> : 
                 timer.mode === 'shortBreak' ? <Brain size={16}/> : 
                 <Zap size={16}/>}
            </button>
        </div>
      </div>

      {/* Real Progress Bar */}
      <div className="h-1 w-full bg-[var(--bg-input)]">
         <div
           className={`h-full ${currentTheme.progressColor} transition-all duration-500`}
           style={{ width: `${remainingPercent}%` }}
         />
      </div>
    </div>
  );
};

export default GlobalTimer;
