import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useStudy } from '../context/StudyContext';
import { Sparkles, Coffee, Moon, Sun, Terminal } from 'lucide-react';

const WelcomeToast = () => {
  const { user } = useAuth();
  const { t, settings } = useStudy();
  const [isVisible, setIsVisible] = useState(false);
  const [message, setMessage] = useState({ title: '', subtitle: '', icon: Sparkles });

  useEffect(() => {
    if (!user) return;

    // Show only once per browser session (fixes re-triggering when returning from /session)
    const shownKey = `mindflow_welcome_shown_${user.id}`;
    try {
      if (sessionStorage.getItem(shownKey) === '1') return;
      sessionStorage.setItem(shownKey, '1');
    } catch {}

    const hour = new Date().getHours();
    let timeGreeting = '';
    let Icon = Sparkles;

    if (hour < 5) {
      timeGreeting = t('welcome.lateNight');
      Icon = Moon;
    } else if (hour < 12) {
      timeGreeting = t('welcome.morning');
      Icon = Sun;
    } else if (hour < 18) {
      timeGreeting = t('welcome.afternoon');
      Icon = Coffee;
    } else {
      timeGreeting = t('welcome.evening');
      Icon = Moon;
    }

    const rawSubtitles = t('welcome.subtitles');
    const subtitles = Array.isArray(rawSubtitles) ? rawSubtitles : [
      'Neural pathways synced.',
      'Ready to optimize your knowledge?',
      'Second brain systems online.'
    ];
    const randomSub = subtitles[Math.floor(Math.random() * subtitles.length)];

    setMessage({
      title: `${timeGreeting}, ${user.name}`,
      subtitle: randomSub,
      icon: Icon
    });

    const showTimer = setTimeout(() => setIsVisible(true), 450);
    const hideTimer = setTimeout(() => setIsVisible(false), 4200);

    return () => {
      clearTimeout(showTimer);
      clearTimeout(hideTimer);
    };
  }, [user?.id, t]);

  if (!isVisible) return null;

  const prefersDark = typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const isLight = settings.theme === 'light' || settings.theme === 'sepia' || (settings.theme === 'system' && !prefersDark);

  return (
    <div className="fixed top-[calc(1rem+env(safe-area-inset-top))] inset-x-0 z-[100] flex justify-center pointer-events-none px-4">
      <div className={`
        animate-slide-down backdrop-blur-xl px-4 sm:px-6 py-3 rounded-2xl flex items-center gap-3 sm:gap-4 w-full max-w-md transition-colors duration-300
        ${isLight
          ? 'bg-[var(--bg-card)]/90 border border-[var(--border)] shadow-[0_8px_32px_rgba(0,0,0,0.08)] text-[var(--text-main)]'
          : 'bg-[#161616]/85 border border-violet-500/30 shadow-[0_0_30px_rgba(139,92,246,0.15)] text-[var(--text-main)]'}
      `}>
        <div className="p-2 rounded-xl border shrink-0 bg-violet-500/10 text-violet-500 border-violet-500/20">
          <message.icon size={20} />
        </div>
        <div className="flex-1 text-center min-w-0">
          <h3 className="text-sm font-bold font-sans tracking-tight truncate">{message.title}</h3>
          <p className="text-[10px] font-mono uppercase tracking-wider mt-0.5 flex items-center justify-center gap-1 text-[var(--text-muted)] min-w-0 overflow-hidden">
            <Terminal size={10} className="shrink-0" /> <span className="truncate min-w-0">{message.subtitle}</span>
          </p>
        </div>
        <div className="shrink-0 w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shadow-[0_0_10px_#10b981]"></div>
      </div>
    </div>
  );
};

export default WelcomeToast;
