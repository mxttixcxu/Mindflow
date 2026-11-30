import React from 'react';
import { useTimer, useStudy } from '../context/StudyContext';
import { Timer, Focus } from 'lucide-react';

interface PageHeaderProps {
  title: React.ReactNode;
  icon?: React.ElementType;
  subtitle?: string;
  extra?: React.ReactNode;
}

const PageHeader: React.FC<PageHeaderProps> = ({ title, icon: Icon, subtitle, extra }) => {
  const { timer, setTimerVisibility } = useTimer();
  const { isFocusSessionActive, toggleFocusSession, t } = useStudy();

  const getTimerStyles = () => {
    if (!timer.isActive) {
        return 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border)] hover:border-[var(--text-muted)]';
    }
    
    switch (timer.mode) {
        case 'shortBreak':
            return 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30 animate-pulse';
        case 'longBreak':
            return 'bg-blue-500/10 text-blue-500 border-blue-500/30 animate-pulse';
        case 'focus':
        default:
            return 'bg-violet-500/10 text-violet-500 border-violet-500/30 animate-pulse';
    }
  };

  return (
    <header className={`mb-4 sm:mb-6 -mx-4 px-4 sm:mx-0 sm:px-0 flex items-center justify-between border-b border-[var(--border)]/80 pb-3 sm:pb-4 bg-[var(--bg-main)]/90 backdrop-blur-xl z-30 pt-2.5 sm:pt-4 -mt-3 sm:-mt-4 gap-3 ${isFocusSessionActive ? 'static' : 'sticky top-[env(safe-area-inset-top)] md:top-0'}`}>
      <div className="min-w-0 flex-1 flex items-center gap-2.5 sm:gap-3">
        {Icon && (
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-violet-500/10 border border-violet-500/20 flex items-center justify-center text-violet-400 shrink-0">
            <Icon size={18} className="sm:w-5 sm:h-5" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="text-lg sm:text-2xl font-bold text-[var(--text-main)] flex items-center gap-2 leading-tight tracking-tight">
            <span className="truncate">{title}</span>
            {extra}
          </h1>
          {subtitle && (
            <p className="text-[var(--text-muted)] text-[11px] sm:text-sm mt-0.5 truncate sm:whitespace-normal">
              {subtitle}
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        <button
          onClick={toggleFocusSession}
          className={`flex items-center justify-center gap-1.5 h-9 px-2.5 sm:px-3 rounded-full sm:rounded-xl text-xs font-semibold transition-all border shadow-sm active:scale-95 ${
            isFocusSessionActive
              ? 'bg-violet-500/20 text-violet-700 dark:text-violet-300 border-violet-500/40'
              : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border)] hover:text-[var(--text-main)] hover:border-[var(--text-muted)]'
          }`}
          title="Ctrl+Shift+F / Esc"
          aria-label={isFocusSessionActive ? t('focus.exit') : t('nav.focusSession')}
        >
          <Focus size={15} className={isFocusSessionActive ? 'text-violet-600 dark:text-violet-400 animate-pulse' : ''} />
          <span className="hidden sm:inline">{isFocusSessionActive ? t('focus.exit') : t('nav.focusSession')}</span>
        </button>

        <button 
          onClick={() => setTimerVisibility(!timer.isVisible)}
          className={`flex items-center justify-center gap-1.5 h-9 px-2.5 sm:px-3 rounded-full sm:rounded-xl text-xs sm:text-sm font-mono font-bold transition-all border shadow-sm active:scale-95 ${getTimerStyles()}`}
          aria-label={t('nav.timer')}
        >
          <Timer size={15} />
          <span className={timer.isActive ? 'inline tabular-nums' : 'hidden sm:inline'}>
            {timer.isActive 
              ? `${Math.floor(timer.timeLeft / 60)}:${(timer.timeLeft % 60).toString().padStart(2, '0')}` 
              : t('nav.timer')
            }
          </span>
        </button>
      </div>
    </header>
  );
};

export default PageHeader;
