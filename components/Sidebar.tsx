import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Brain, ListTodo, Calendar, Bot, BarChart2, LogOut, Hexagon, Settings, Timer, Layers, FolderKanban, Volume2, Focus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useStudy, useTimer } from '../context/StudyContext';
import { SOUND_COLORS } from '../utils/soundConfig';

interface SidebarProps {
  isCollapsed?: boolean;
}

const Sidebar: React.FC<SidebarProps> = ({ isCollapsed = false }) => {
  const { user, logout } = useAuth();
  const { 
    setIsSettingsOpen, 
    t, 
    stats, 
    isSoundMenuOpen, 
    setIsSoundMenuOpen, 
    currentSound, 
    isSoundPlaying,
    activeSounds,
    isFocusSessionActive,
    toggleFocusSession 
  } = useStudy();
  const { timer, setTimerVisibility } = useTimer();
  const location = useLocation();
  const pathname = location.pathname;
  
  const navItems = [
    { to: "/", icon: Brain, label: t('nav.brainstorm') },
    { to: "/tasks", icon: ListTodo, label: t('nav.tasks') },
    { to: "/overview", icon: FolderKanban, label: t('nav.projects') },
    { to: "/calendar", icon: Calendar, label: t('nav.calendar') },
    { to: "/chat", icon: Bot, label: t('nav.aiCoach') },
    { to: "/cards", icon: Layers, label: t('nav.cardStudy') },
    { to: "/stats", icon: BarChart2, label: t('nav.stats') },
  ];

  if (!user) return null;

  const getTimerButtonStyles = () => {
      if (!timer.isActive) return "border-transparent hover:bg-[var(--bg-card)] hover:text-[var(--text-main)]";
      
      switch (timer.mode) {
          case 'shortBreak':
              return "border-emerald-500/30 bg-emerald-500/10 text-emerald-500";
          case 'longBreak':
              return "border-blue-500/30 bg-blue-500/10 text-blue-500";
          case 'focus':
          default:
              return "border-violet-500/30 bg-violet-500/10 text-violet-500";
      }
  };

  const getTimerIconClass = () => {
      if (!timer.isActive) return "";
      switch (timer.mode) {
          case 'shortBreak': return "text-emerald-500 animate-pulse";
          case 'longBreak': return "text-blue-500 animate-pulse";
          default: return "text-violet-500 animate-pulse";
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
      {/* Minimal Logo Area */}
      <div className="p-6 flex items-center justify-center md:justify-start gap-3 mb-2">
        <div className="relative w-8 h-8 flex items-center justify-center text-[var(--text-main)]">
          <Hexagon className="fill-transparent stroke-[1.5px]" size={32} />
          <div className="absolute w-2 h-2 bg-current rounded-full"></div>
        </div>
        <span className="text-lg font-medium text-[var(--text-main)] hidden md:block tracking-widest font-mono uppercase">MindFlow</span>
      </div>
      
      <nav className="flex-1 px-3 py-2 space-y-1 overflow-y-auto custom-scrollbar">
        {navItems.map((item) => {
          const isActive = pathname === item.to;
          return (
            <Link
              key={item.to}
              to={item.to}
              className={`flex items-center gap-3 px-4 py-2 rounded-lg transition-all duration-200 group ${
                isActive 
                  ? "bg-[var(--bg-card)] text-[var(--text-main)] shadow-sm font-medium" 
                  : "hover:bg-[var(--bg-card)] hover:text-[var(--text-main)]"
              }`}
            >
              <item.icon size={18} className={`transition-colors stroke-[1.5px] ${isActive ? "text-[var(--text-main)]" : "text-[var(--text-muted)] group-hover:text-[var(--text-muted)]"}`} />
              <span className={`hidden md:block text-sm`}>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      {/* Global Actions Area */}
      <div className="px-3 mb-2 space-y-2">
        {/* Focus Mode Toggle */}
        <button
          onClick={toggleFocusSession}
          className={`w-full flex items-center gap-3 px-4 py-2 rounded-lg transition-all duration-200 group border ${
            isFocusSessionActive
              ? 'border-violet-500/40 bg-violet-500/15 text-violet-400 font-medium'
              : 'border-transparent hover:bg-[var(--bg-card)] hover:text-[var(--text-main)]'
          }`}
          title="Toggle Focus Session (Ctrl+Shift+F)"
        >
          <Focus size={18} className={isFocusSessionActive ? 'text-violet-400 animate-pulse' : ''} />
          <span className="hidden md:block text-sm">{isFocusSessionActive ? t('focus.active') : t('nav.focusSession')}</span>
          <span className="hidden md:inline text-[10px] font-mono ml-auto opacity-50">⇧⌘F</span>
        </button>

        {/* Global Timer Button */}
        <button
          onClick={() => setTimerVisibility(!timer.isVisible)}
          className={`w-full flex items-center gap-3 px-4 py-2 rounded-lg transition-all duration-200 group border ${getTimerButtonStyles()}`}
        >
           <Timer size={18} className={getTimerIconClass()} />
           <span className="hidden md:block text-sm">{t('nav.timer')}</span>
           {timer.isActive && (
               <span className={`text-[10px] font-mono ml-auto px-1 rounded ${timer.mode === 'shortBreak' ? 'bg-emerald-500/20' : timer.mode === 'longBreak' ? 'bg-blue-500/20' : 'bg-violet-500/20'}`}>
                   {Math.floor(timer.timeLeft / 60)}m
               </span>
           )}
        </button>
        
        {/* SoundScapes Toggle */}
        <button
          onClick={() => setIsSoundMenuOpen(!isSoundMenuOpen)}
          className={`w-full flex items-center gap-3 px-4 py-2 rounded-lg transition-all duration-200 group border ${
              isSoundActive 
                ? '' 
                : 'border-transparent hover:bg-[var(--bg-card)] hover:text-[var(--text-main)]'
          }`}
          style={getSoundButtonDynamicStyles()}
        >
           <Volume2 
             size={18} 
             className={isSoundPlaying ? 'animate-pulse' : ''} 
             style={isSoundActive ? { color: activeSoundColor } : undefined}
           />
           <span className="hidden md:block text-sm">{t('nav.sounds')}</span>
           {activeLayerCount > 1 && (
               <span className="hidden md:inline text-[10px] font-mono ml-auto px-1.5 py-0.5 rounded bg-white/10">
                   {activeLayerCount}x
               </span>
           )}
        </button>
      </div>
      
      <div className="p-4 border-t border-[var(--border)]">
        <div className="flex items-center gap-3 mb-4">
           <div className="w-9 h-9 rounded bg-[var(--bg-input)] border border-[var(--border)] flex items-center justify-center text-sm shadow-inner shrink-0">
             {user.avatar || '🧙'}
           </div>
           <div className="hidden md:block overflow-hidden w-full">
             <div className="flex justify-between items-center">
                <p className="text-xs font-semibold text-[var(--text-main)] truncate tracking-wide">{user.name}</p>
                <div className="flex items-center gap-2">
                    {stats.streak > 0 && (
                        <span className="text-[10px] text-orange-500 font-mono font-bold flex items-center gap-0.5" title="Day Streak">
                            🔥 {stats.streak}
                        </span>
                    )}
                    <span className="text-[10px] text-[var(--text-muted)] font-mono">LVL {user.level}</span>
                </div>
             </div>
             
             <div className="h-1.5 w-full bg-[var(--bg-input)] rounded-full mt-1.5 overflow-hidden border border-[var(--border)]">
               <div className="h-full bg-gradient-to-r from-violet-600 to-indigo-500 rounded-full transition-all duration-500" style={{width: `${(user.xp % 1000) / 10}%`}}></div>
             </div>
           </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button 
            onClick={() => setIsSettingsOpen(true)}
            className="flex items-center justify-center gap-2 text-xs text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-card)] p-2 rounded transition-colors"
            title={t('nav.settings')}
          >
            <Settings size={14} />
          </button>
          <button 
            onClick={logout}
            className="flex items-center justify-center gap-2 text-xs text-[var(--text-muted)] hover:text-rose-400 hover:bg-[var(--bg-card)] p-2 rounded transition-colors"
            title={t('nav.logout')}
          >
            <LogOut size={14} />
          </button>
        </div>
      </div>
    </div>
  );
};

export default Sidebar;
