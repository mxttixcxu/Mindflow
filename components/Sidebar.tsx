import React, { useMemo } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Home, Brain, ListTodo, Calendar, Bot, BarChart2, LogOut, Hexagon, Settings,
  Timer, Layers, FolderKanban, Volume2, Focus, FolderArchive, Search, Play,
  Cloud, RefreshCw, AlertCircle, Keyboard
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useStudy, useTimer, getLocalDate } from '../context/StudyContext';
import { SOUND_COLORS } from '../utils/soundConfig';
import { isCardDue } from '../utils/sm2';
import { addDaysToLocalDate, normalizeDate } from '../utils/dateUtils';
import { openCommandPalette } from './CommandPalette';
import { openShortcutsModal } from './ShortcutsModal';

interface SidebarProps {
  isCollapsed?: boolean;
}

const Sidebar: React.FC<SidebarProps> = ({ isCollapsed = false }) => {
  const { user, logout } = useAuth();
  const {
    setIsSettingsOpen,
    t,
    stats,
    tasks,
    decks,
    tests,
    vaultDocuments,
    settings,
    isSoundMenuOpen,
    setIsSoundMenuOpen,
    currentSound,
    isSoundPlaying,
    activeSounds,
    isFocusSessionActive,
    toggleFocusSession,
    syncStatus,
    syncBackend,
    syncNow,
  } = useStudy();
  const { timer, setTimerVisibility } = useTimer();
  const location = useLocation();
  const navigate = useNavigate();
  const pathname = location.pathname;

  const today = getLocalDate();
  const weekAhead = addDaysToLocalDate(today, 7);

  const badges = useMemo(() => {
    const activeTasks = tasks.filter(tk => !tk.completed && (!tk.date || tk.date === 'null' || normalizeDate(tk.date) <= today)).length;
    const dueCards = decks.reduce((acc, d) => acc + d.cards.filter(c => isCardDue(c, today)).length, 0);
    const soonExams = tests.filter(ex => ex.type !== 'simulation' && Boolean(ex.date) && ex.date! >= today && ex.date! <= weekAhead && ex.grade === undefined && !ex.cumLaude).length;
    return { activeTasks, dueCards, soonExams };
  }, [tasks, decks, tests, today, weekAhead]);

  const navItems = [
    { to: '/', icon: Home, label: t('nav.home') },
    { to: '/brainstorm', icon: Brain, label: t('nav.brainstorm') },
    { to: '/tasks', icon: ListTodo, label: t('nav.tasks'), badge: badges.activeTasks, badgeTone: 'bg-violet-500/20 text-violet-700 dark:text-violet-300' },
    { to: '/overview', icon: FolderKanban, label: t('nav.projects'), badge: badges.soonExams, badgeTone: 'bg-rose-500/20 text-rose-400' },
    { to: '/calendar', icon: Calendar, label: t('nav.calendar') },
    { to: '/vault', icon: FolderArchive, label: t('nav.vault'), badge: vaultDocuments.length > 0 ? vaultDocuments.length : 0, badgeTone: 'bg-[var(--bg-input)] text-[var(--text-muted)]' },
    { to: '/cards', icon: Layers, label: t('nav.cardStudy'), badge: badges.dueCards, badgeTone: 'bg-emerald-500/20 text-emerald-400' },
    { to: '/chat', icon: Bot, label: t('nav.aiCoach') },
    { to: '/stats', icon: BarChart2, label: t('nav.stats') },
  ];

  if (!user) return null;

  const getTimerButtonStyles = () => {
    if (!timer.isActive) return 'border-transparent hover:bg-[var(--bg-card)] hover:text-[var(--text-main)]';
    switch (timer.mode) {
      case 'shortBreak': return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-500';
      case 'longBreak': return 'border-blue-500/30 bg-blue-500/10 text-blue-500';
      default: return 'border-violet-500/30 bg-violet-500/10 text-violet-500';
    }
  };

  const getTimerIconClass = () => {
    if (!timer.isActive) return '';
    switch (timer.mode) {
      case 'shortBreak': return 'text-emerald-500 animate-pulse';
      case 'longBreak': return 'text-blue-500 animate-pulse';
      default: return 'text-violet-500 animate-pulse';
    }
  };

  const activeSoundColor = SOUND_COLORS[currentSound] || '#10b981';
  const isSoundActive = isSoundMenuOpen || isSoundPlaying;
  const activeLayerCount = isSoundPlaying ? Object.keys(activeSounds).length : 0;

  const getSoundButtonDynamicStyles = () => {
    if (isSoundActive) {
      return {
        color: activeSoundColor,
        backgroundColor: `${activeSoundColor}1A`,
        borderColor: `${activeSoundColor}4D`
      };
    }
    return {};
  };

  return (
    <div className={`hidden md:flex h-screen w-64 bg-[var(--bg-main)] text-[var(--text-muted)] flex-col fixed left-0 top-0 border-r border-[var(--border)] z-40 font-sans transition-all duration-300 ${
      isCollapsed ? '-translate-x-full opacity-0 pointer-events-none' : 'translate-x-0 opacity-100'
    }`}>
      {/* Logo & Command Palette Search */}
      <div className="px-5 pt-5 pb-3 space-y-3">
        <div className="flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5 group">
            <div className="relative w-8 h-8 flex items-center justify-center text-[var(--text-main)]">
              <Hexagon className="fill-transparent stroke-[1.5px] group-hover:text-violet-400 transition-colors" size={30} />
              <div className="absolute w-2 h-2 bg-current rounded-full"></div>
            </div>
            <span className="text-base font-semibold text-[var(--text-main)] tracking-widest font-mono uppercase">MindFlow</span>
          </Link>

          <button
            onClick={() => syncNow()}
            title={
              syncStatus === 'error'
                ? 'Sync Error — Click to retry'
                : syncStatus === 'syncing'
                  ? 'Syncing...'
                  : `${syncBackend === 'supabase' ? 'Supabase Cloud' : 'Sync'} OK`
            }
            className={`p-1.5 rounded-lg border transition-colors ${
              syncStatus === 'error'
                ? 'border-rose-500/40 bg-rose-500/10 text-rose-400'
                : syncStatus === 'syncing'
                  ? 'border-violet-500/30 bg-violet-500/10 text-violet-400'
                  : 'border-transparent hover:border-[var(--border)] text-emerald-400/80 hover:text-emerald-400'
            }`}
          >
            {syncStatus === 'syncing' ? (
              <RefreshCw size={13} className="animate-spin" />
            ) : syncStatus === 'error' ? (
              <AlertCircle size={13} />
            ) : (
              <Cloud size={13} />
            )}
          </button>
        </div>

        <button
          onClick={() => openCommandPalette()}
          className="w-full flex items-center justify-between px-3 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border)] hover:border-violet-500/40 text-xs text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
        >
          <span className="flex items-center gap-2">
            <Search size={13} />
            <span>{settings.language === 'it' ? 'Cerca...' : 'Search...'}</span>
          </span>
          <kbd className="text-[10px] font-mono opacity-60">⌘K</kbd>
        </button>
      </div>

      {/* Primary Navigation */}
      <nav className="flex-1 px-3 py-1 space-y-0.5 overflow-y-auto custom-scrollbar">
        {navItems.map((item) => {
          const isActive = pathname === item.to;
          return (
            <Link
              key={item.to}
              to={item.to}
              className={`flex items-center gap-3 px-3.5 py-2 rounded-lg transition-all duration-200 group ${
                isActive
                  ? 'bg-[var(--bg-card)] text-[var(--text-main)] shadow-sm font-medium'
                  : 'hover:bg-[var(--bg-card)] hover:text-[var(--text-main)]'
              }`}
            >
              <item.icon size={17} className={`transition-colors stroke-[1.6px] shrink-0 ${isActive ? 'text-violet-400' : 'text-[var(--text-muted)] group-hover:text-[var(--text-main)]'}`} />
              <span className="text-sm truncate flex-1">{item.label}</span>
              {typeof item.badge === 'number' && item.badge > 0 && (
                <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md ${item.badgeTone}`}>
                  {item.badge > 99 ? '99+' : item.badge}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Global Actions Area */}
      <div className="px-3 mb-2 space-y-1 pt-2 border-t border-[var(--border)]/60">
        <button
          onClick={() => navigate('/session')}
          className="w-full flex items-center gap-3 px-3.5 py-2 rounded-lg bg-violet-600/15 hover:bg-violet-600/25 border border-violet-500/30 text-violet-700 dark:text-violet-400 font-semibold text-sm transition-all min-w-0"
        >
          <Play size={15} fill="currentColor" className="shrink-0" />
          <span className="truncate min-w-0">{t('nav.activeSession')}</span>
        </button>

        <button
          onClick={toggleFocusSession}
          className={`w-full flex items-center gap-3 px-3.5 py-1.5 rounded-lg transition-all duration-200 group border min-w-0 ${
            isFocusSessionActive
              ? 'border-violet-500/40 bg-violet-500/15 text-violet-700 dark:text-violet-400 font-medium'
              : 'border-transparent hover:bg-[var(--bg-card)] hover:text-[var(--text-main)]'
          }`}
          title="Toggle Focus Session (Ctrl+Shift+F)"
        >
          <Focus size={16} className={`shrink-0 ${isFocusSessionActive ? 'text-violet-500 animate-pulse' : ''}`} />
          <span className="text-xs truncate min-w-0">{isFocusSessionActive ? t('focus.active') : t('nav.focusSession')}</span>
          <span className="text-[10px] font-mono ml-auto opacity-50 shrink-0">⇧⌘F</span>
        </button>

        <button
          onClick={() => setTimerVisibility(!timer.isVisible)}
          className={`w-full flex items-center gap-3 px-3.5 py-1.5 rounded-lg transition-all duration-200 group border min-w-0 ${getTimerButtonStyles()}`}
        >
          <Timer size={16} className={`shrink-0 ${getTimerIconClass()}`} />
          <span className="text-xs truncate min-w-0">{t('nav.timer')}</span>
          {timer.isActive && (
            <span className={`text-[10px] font-mono ml-auto px-1 rounded shrink-0 ${timer.mode === 'shortBreak' ? 'bg-emerald-500/20' : timer.mode === 'longBreak' ? 'bg-blue-500/20' : 'bg-violet-500/20'}`}>
              {Math.floor(timer.timeLeft / 60)}m
            </span>
          )}
        </button>

        <button
          onClick={() => setIsSoundMenuOpen(!isSoundMenuOpen)}
          className={`w-full flex items-center gap-3 px-3.5 py-1.5 rounded-lg transition-all duration-200 group border min-w-0 ${
            isSoundActive ? '' : 'border-transparent hover:bg-[var(--bg-card)] hover:text-[var(--text-main)]'
          }`}
          style={getSoundButtonDynamicStyles()}
        >
          <Volume2
            size={16}
            className={`shrink-0 ${isSoundPlaying ? 'animate-pulse' : ''}`}
            style={isSoundActive ? { color: activeSoundColor } : undefined}
          />
          <span className="text-xs truncate min-w-0">{t('nav.sounds')}</span>
          {activeLayerCount > 1 && (
            <span className="text-[10px] font-mono ml-auto px-1.5 py-0.5 rounded bg-[var(--bg-input)] border border-[var(--border)] shrink-0">
              {activeLayerCount}x
            </span>
          )}
        </button>
      </div>

      {/* User Footer */}
      <div className="p-4 border-t border-[var(--border)]">
        <div className="flex items-center gap-3 mb-3">
          <div className="w-9 h-9 rounded-lg bg-[var(--bg-input)] border border-[var(--border)] flex items-center justify-center text-sm shadow-inner shrink-0">
            {user.avatar || '🎓'}
          </div>
          <div className="overflow-hidden flex-1 min-w-0">
            <div className="flex justify-between items-center gap-2 min-w-0">
              <p className="text-xs font-semibold text-[var(--text-main)] truncate min-w-0 tracking-wide">{user.name}</p>
              <div className="flex items-center gap-2 shrink-0">
                {stats.streak > 0 && (
                  <span className="text-[10px] text-orange-500 font-mono font-bold flex items-center gap-0.5" title="Day Streak">
                    🔥 {stats.streak}
                  </span>
                )}
                <span className="text-[10px] text-[var(--text-muted)] font-mono">LVL {user.level}</span>
              </div>
            </div>
            <div className="h-1.5 w-full bg-[var(--bg-input)] rounded-full mt-1.5 overflow-hidden border border-[var(--border)]">
              <div className="h-full bg-gradient-to-r from-violet-600 to-indigo-500 rounded-full transition-all duration-500" style={{ width: `${(user.xp % 1000) / 10}%` }}></div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <button
            onClick={() => setIsSettingsOpen(true)}
            className="flex items-center justify-center gap-2 text-xs text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-card)] p-2 rounded-lg transition-colors"
            title={t('nav.settings')}
            aria-label={t('nav.settings')}
          >
            <Settings size={14} />
          </button>
          <button
            onClick={openShortcutsModal}
            className="flex items-center justify-center gap-1 text-xs text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-card)] p-2 rounded-lg transition-colors"
            title={settings.language === 'it' ? 'Scorciatoie da tastiera (?)' : 'Keyboard Shortcuts (?)'}
            aria-label={settings.language === 'it' ? 'Scorciatoie da tastiera' : 'Keyboard Shortcuts'}
          >
            <Keyboard size={14} />
          </button>
          <button
            onClick={logout}
            className="flex items-center justify-center gap-2 text-xs text-[var(--text-muted)] hover:text-rose-400 hover:bg-[var(--bg-card)] p-2 rounded-lg transition-colors"
            title={t('nav.logout')}
            aria-label={t('nav.logout')}
          >
            <LogOut size={14} />
          </button>
        </div>
      </div>
    </div>
  );
};

export default Sidebar;
