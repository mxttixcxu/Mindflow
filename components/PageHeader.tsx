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
    <header className={`mb-6 flex items-start justify-between border-b border-[var(--border)] pb-4 bg-[var(--bg-main)] z-20 pt-4 -mt-4 gap-4 ${isFocusSessionActive ? 'static' : 'sticky top-0'}`}>
      <div>
        <h1 className="text-2xl font-bold text-[var(--text-main)] flex items-center gap-3">
          {Icon && <Icon className="text-[var(--text-muted)]" size={24} />}
          {title}
          {extra}
        </h1>
        {subtitle && <p className="text-[var(--text-muted)] text-sm mt-1">{subtitle}</p>}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          onClick={toggleFocusSession}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition-all border shadow-sm ${
            isFocusSessionActive
              ? 'bg-violet-500/20 text-violet-300 border-violet-500/40'
              : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border)] hover:text-[var(--text-main)] hover:border-[var(--text-muted)]'
          }`}
          title="Ctrl+Shift+F / Esc"
        >
          <Focus size={14} className={isFocusSessionActive ? 'text-violet-400 animate-pulse' : ''} />
          <span className="hidden sm:inline">{isFocusSessionActive ? t('focus.exit') : t('nav.focusSession')}</span>
        </button>

        <button 
          onClick={() => setTimerVisibility(!timer.isVisible)}
          className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-sm font-mono transition-all border shadow-sm ${getTimerStyles()}`}
        >
          <Timer size={16} />
          {timer.isActive 
            ? `${Math.floor(timer.timeLeft / 60)}:${(timer.timeLeft % 60).toString().padStart(2, '0')}` 
            : t('nav.timer')
          }
        </button>
      </div>
    </header>
  );
};

export default PageHeader;
