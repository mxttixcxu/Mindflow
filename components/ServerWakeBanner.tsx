import React, { useEffect, useState } from 'react';
import { Cloud, Loader2 } from 'lucide-react';
import { useStudy } from '../context/StudyContext';

/**
 * Displays a non-intrusive pill banner when a backend API call takes >3.5s
 * (typically Render free-tier cold start after 15 min of inactivity).
 */
const ServerWakeBanner: React.FC = () => {
  const { settings } = useStudy();
  const [waking, setWaking] = useState(false);

  useEffect(() => {
    const onWake = (e: Event) => {
      const detail = (e as CustomEvent<{ waking?: boolean; active?: boolean }>).detail;
      setWaking(Boolean(detail?.waking ?? detail?.active));
    };
    window.addEventListener('mindflow-server-wake', onWake);
    return () => window.removeEventListener('mindflow-server-wake', onWake);
  }, []);

  if (!waking) return null;

  return (
    <div className="fixed top-[calc(0.75rem+env(safe-area-inset-top))] inset-x-0 z-[190] flex justify-center px-4 pointer-events-none">
      <div className="pointer-events-auto bg-[var(--bg-card)]/95 backdrop-blur-xl border border-violet-500/35 rounded-full px-4 py-2 shadow-2xl flex items-center gap-2.5 animate-slide-down max-w-md">
        <div className="relative flex items-center justify-center text-violet-400 shrink-0">
          <Cloud size={15} />
          <Loader2 size={10} className="animate-spin absolute -bottom-1 -right-1 text-emerald-400" />
        </div>
        <span className="text-xs font-medium text-[var(--text-main)] truncate">
          {settings.language === 'it'
            ? 'Risveglio server Render in corso (20–40s dopo inattività)...'
            : 'Waking up Render server (20–40s after inactivity)...'}
        </span>
      </div>
    </div>
  );
};

export default ServerWakeBanner;
