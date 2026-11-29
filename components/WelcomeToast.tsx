
import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useStudy } from '../context/StudyContext';
import { Sparkles, Zap, Brain, Coffee, Moon, Sun, Terminal } from 'lucide-react';

const WelcomeToast = () => {
  const { user } = useAuth();
  const { t, settings } = useStudy(); // Access settings for theme detection
  const [isVisible, setIsVisible] = useState(false);
  const [message, setMessage] = useState({ title: '', subtitle: '', icon: Sparkles });

  useEffect(() => {
    if (!user) return;

    // 1. Determine Time of Day
    const hour = new Date().getHours();
    let timeGreeting = "";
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

    // 2. Random stylized subtitle (Second Brain / Cyberpunk style)
    // t() returns 'any', so we cast it to array if possible or fallback
    const rawSubtitles = t('welcome.subtitles');
    const subtitles = Array.isArray(rawSubtitles) ? rawSubtitles : [
        "Neural pathways synced.",
        "Ready to optimize your knowledge?",
        "Second brain systems online."
    ];
    
    const randomSub = subtitles[Math.floor(Math.random() * subtitles.length)];

    setMessage({
        title: `${timeGreeting}, ${user.name}`,
        subtitle: randomSub,
        icon: Icon
    });

    // 3. Show animation sequence
    const showTimer = setTimeout(() => setIsVisible(true), 500); // Slight delay after mount
    const hideTimer = setTimeout(() => setIsVisible(false), 4500); // Hide after 4.5s

    return () => {
        clearTimeout(showTimer);
        clearTimeout(hideTimer);
    };
  }, [user, t]);

  if (!isVisible) return null;

  const isLight = settings.theme === 'light';

  return (
    <div className="fixed top-[calc(1rem+env(safe-area-inset-top))] inset-x-0 z-[100] flex justify-center pointer-events-none px-4">
      <div className={`
        animate-slide-down backdrop-blur-xl px-4 sm:px-6 py-3 rounded-2xl flex items-center gap-3 sm:gap-4 w-full max-w-md transition-colors duration-300
        ${isLight 
            ? 'bg-white/60 border border-white/50 shadow-[0_8px_32px_rgba(0,0,0,0.08)] text-gray-800' 
            : 'bg-[#161616]/80 border border-violet-500/30 shadow-[0_0_30px_rgba(139,92,246,0.15)] text-[var(--text-main)]'}
      `}>
        <div className={`p-2 rounded-xl border shrink-0 ${isLight ? 'bg-violet-100/50 text-violet-600 border-violet-200/50' : 'bg-violet-500/10 text-violet-500 border-violet-500/20'}`}>
            <message.icon size={20} />
        </div>
        <div className="flex-1 text-center">
            <h3 className="text-sm font-bold font-sans tracking-tight">{message.title}</h3>
            <p className={`text-[10px] font-mono uppercase tracking-wider mt-0.5 flex items-center justify-center gap-1 ${isLight ? 'text-gray-500' : 'text-[var(--text-muted)]'}`}>
                <Terminal size={10} /> {message.subtitle}
            </p>
        </div>
        <div className="shrink-0 w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shadow-[0_0_10px_#10b981]"></div>
      </div>
    </div>
  );
};

export default WelcomeToast;