import React, { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Home, Brain, ListTodo, Bot, Layers, Menu, X, FolderKanban, Calendar, BarChart2,
  Volume2, Timer, Focus, Settings, LogOut, Cloud, FolderArchive, Play, Search
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useStudy, useTimer, getLocalDate } from '../context/StudyContext';
import { isCardDue } from '../utils/sm2';
import { normalizeDate } from '../utils/dateUtils';
import { openCommandPalette } from './CommandPalette';

const MobileNavBar: React.FC = () => {
  const { user, logout } = useAuth();
  const {
    t,
    tasks,
    decks,
    isFocusSessionActive,
    toggleFocusSession,
    setIsSettingsOpen,
    isSoundMenuOpen,
    setIsSoundMenuOpen,
    isSoundPlaying,
    syncStatus,
    syncBackend
  } = useStudy();
  const { timer, setTimerVisibility } = useTimer();
  const location = useLocation();
  const navigate = useNavigate();
  const pathname = location.pathname;
  const [drawerOpen, setDrawerOpen] = useState(false);

  const today = getLocalDate();
  const { dueCards, activeTasks } = useMemo(() => ({
    dueCards: decks.reduce((acc, d) => acc + d.cards.filter(c => isCardDue(c, today)).length, 0),
    activeTasks: tasks.filter(tk => !tk.completed && (!tk.date || tk.date === 'null' || normalizeDate(tk.date) <= today)).length,
  }), [decks, tasks, today]);

  if (!user) return null;

  const primaryTabs = [
    { to: '/', icon: Home, label: t('nav.home'), badge: 0 },
    { to: '/tasks', icon: ListTodo, label: t('nav.tasks'), badge: activeTasks },
    { to: '/cards', icon: Layers, label: t('nav.cardStudy'), badge: dueCards },
    { to: '/chat', icon: Bot, label: t('nav.aiCoach'), badge: 0 },
  ];

  const secondaryLinks = [
    { to: '/brainstorm', icon: Brain, label: t('nav.brainstorm') },
    { to: '/overview', icon: FolderKanban, label: t('nav.projects') },
    { to: '/calendar', icon: Calendar, label: t('nav.calendar') },
    { to: '/vault', icon: FolderArchive, label: t('nav.vault') },
    { to: '/stats', icon: BarChart2, label: t('nav.stats') },
  ];

  const isSecondaryActive = secondaryLinks.some(item => item.to === pathname);

  return (
    <>
      {drawerOpen && (
        <div
          onClick={() => setDrawerOpen(false)}
          className="md:hidden fixed inset-0 z-[85] bg-black/60 backdrop-blur-sm animate-fade-in"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="absolute bottom-0 inset-x-0 bg-[var(--bg-card)] border-t border-[var(--border)] rounded-t-3xl px-5 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl animate-slide-up space-y-4 max-h-[85dvh] overflow-y-auto"
          >
            <div className="w-10 h-1 rounded-full bg-[var(--border)] mx-auto" />
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[var(--bg-input)] border border-[var(--border)] flex items-center justify-center text-base">
                  {user.avatar || '🎓'}
                </div>
                <div>
                  <div className="text-sm font-bold text-[var(--text-main)]">{user.name}</div>
                  <div className="text-[10px] font-mono text-[var(--text-muted)] flex items-center gap-1.5">
                    <span>LVL {user.level}</span>
                    <span>•</span>
                    <span className={`inline-flex items-center gap-1 ${
                      syncStatus === 'error' ? 'text-rose-400' : syncStatus === 'synced' ? 'text-emerald-400' : 'text-[var(--text-muted)]'
                    }`}>
                      <Cloud size={10} />
                      {syncStatus === 'error' ? 'Sync Error' : syncBackend === 'supabase' ? 'Cloud' : syncBackend === 'local-server' ? 'Sync' : 'Offline'}
                    </span>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => { setDrawerOpen(false); openCommandPalette(); }}
                  className="p-2 rounded-full bg-[var(--bg-input)] text-[var(--text-muted)]"
                  aria-label="Search"
                >
                  <Search size={17} />
                </button>
                <button
                  onClick={() => setDrawerOpen(false)}
                  className="p-2 rounded-full bg-[var(--bg-input)] text-[var(--text-muted)]"
                  aria-label="Close menu"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Active Session CTA */}
            <button
              onClick={() => { setDrawerOpen(false); navigate('/session'); }}
              className="w-full py-2.5 rounded-2xl bg-violet-600 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-lg shadow-violet-500/20"
            >
              <Play size={14} fill="currentColor" /> {t('nav.activeSession')}
            </button>

            {/* Extra Navigation Pages */}
            <div className="grid grid-cols-3 gap-2">
              {secondaryLinks.map(item => {
                const active = pathname === item.to;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setDrawerOpen(false)}
                    className={`flex flex-col items-center gap-1.5 p-3 rounded-2xl border text-xs font-medium transition-colors ${
                      active
                        ? 'bg-violet-500/15 border-violet-500/40 text-violet-400'
                        : 'bg-[var(--bg-input)] border-[var(--border)] text-[var(--text-main)]'
                    }`}
                  >
                    <item.icon size={19} />
                    <span className="truncate max-w-full text-[11px]">{item.label}</span>
                  </Link>
                );
              })}
            </div>

            {/* Quick Tools Row */}
            <div className="grid grid-cols-3 gap-2">
              <button
                onClick={() => { setDrawerOpen(false); toggleFocusSession(); }}
                className={`flex flex-col items-center gap-1.5 p-3 rounded-2xl border text-[11px] font-medium ${
                  isFocusSessionActive
                    ? 'bg-violet-500/15 border-violet-500/40 text-violet-400'
                    : 'bg-[var(--bg-input)] border-[var(--border)] text-[var(--text-muted)]'
                }`}
              >
                <Focus size={18} />
                <span className="truncate">{t('nav.focusSession')}</span>
              </button>

              <button
                onClick={() => { setDrawerOpen(false); setTimerVisibility(!timer.isVisible); }}
                className={`flex flex-col items-center gap-1.5 p-3 rounded-2xl border text-[11px] font-medium ${
                  timer.isActive
                    ? 'bg-violet-500/15 border-violet-500/40 text-violet-400'
                    : 'bg-[var(--bg-input)] border-[var(--border)] text-[var(--text-muted)]'
                }`}
              >
                <Timer size={18} />
                <span>{t('nav.timer')}</span>
              </button>

              <button
                onClick={() => { setDrawerOpen(false); setIsSoundMenuOpen(!isSoundMenuOpen); }}
                className={`flex flex-col items-center gap-1.5 p-3 rounded-2xl border text-[11px] font-medium ${
                  isSoundPlaying
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                    : 'bg-[var(--bg-input)] border-[var(--border)] text-[var(--text-muted)]'
                }`}
              >
                <Volume2 size={18} className={isSoundPlaying ? 'animate-pulse' : ''} />
                <span>{t('nav.sounds')}</span>
              </button>
            </div>

            {/* Settings & Logout */}
            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--border)]">
              <button
                onClick={() => { setDrawerOpen(false); setIsSettingsOpen(true); }}
                className="flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border)] text-xs font-bold text-[var(--text-main)]"
              >
                <Settings size={15} /> {t('nav.settings')}
              </button>
              <button
                onClick={() => { setDrawerOpen(false); logout(); }}
                className="flex items-center justify-center gap-2 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs font-bold text-rose-400"
              >
                <LogOut size={15} /> {t('nav.logout')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fixed Bottom Navigation Bar */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-50 bg-[var(--bg-card)]/95 backdrop-blur-xl border-t border-[var(--border)] px-1.5 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
      >
        <div className="grid grid-cols-5 items-center max-w-lg mx-auto">
          {primaryTabs.map(tab => {
            const active = pathname === tab.to;
            return (
              <Link
                key={tab.to}
                to={tab.to}
                className={`flex flex-col items-center justify-center gap-1 py-1.5 px-1 rounded-xl transition-colors relative ${
                  active ? 'text-violet-400' : 'text-[var(--text-muted)]'
                }`}
              >
                <div className={`px-3 py-1 rounded-full transition-colors relative ${active ? 'bg-violet-500/15' : ''}`}>
                  <tab.icon size={20} className={active ? 'stroke-[2.2px]' : 'stroke-[1.7px]'} />
                  {tab.badge > 0 && (
                    <span className="absolute -top-0.5 right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-violet-600 text-white text-[9px] font-bold flex items-center justify-center">
                      {tab.badge > 99 ? '99' : tab.badge}
                    </span>
                  )}
                </div>
                <span className="text-[10px] font-medium truncate max-w-full leading-none">{tab.label}</span>
              </Link>
            );
          })}

          <button
            onClick={() => setDrawerOpen(!drawerOpen)}
            className={`flex flex-col items-center justify-center gap-1 py-1.5 px-1 rounded-xl transition-colors relative ${
              drawerOpen || isSecondaryActive ? 'text-violet-400' : 'text-[var(--text-muted)]'
            }`}
          >
            <div className={`px-3 py-1 rounded-full transition-colors ${drawerOpen || isSecondaryActive ? 'bg-violet-500/15' : ''}`}>
              <Menu size={20} />
            </div>
            <span className="text-[10px] font-medium leading-none">{t('nav.more')}</span>
            {(isSoundPlaying || timer.isActive) && (
              <span className="absolute top-1 right-4 w-2 h-2 rounded-full bg-violet-500 animate-pulse" />
            )}
          </button>
        </div>
      </nav>
    </>
  );
};

export default MobileNavBar;
