
import React, { useEffect, useState } from 'react';
import { Hexagon } from 'lucide-react';
import { useStudy } from '../context/StudyContext';

const LoadingScreen = () => {
  const { t } = useStudy();
  const [message, setMessage] = useState('');

  useEffect(() => {
    // Array of loading keys to pick from randomly
    const keys = ['loading.initializing', 'loading.neural', 'loading.memory', 'loading.context', 'loading.assets'];
    const randomKey = keys[Math.floor(Math.random() * keys.length)];
    // Simple check if translation exists, else fallback
    const translated = t(randomKey);
    setMessage(translated.startsWith('loading.') ? "Loading..." : translated);
  }, [t]);

  return (
    <div className="fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-[var(--bg-main)] transition-colors duration-500">
      <div className="relative mb-8">
        {/* Pulsing Outer Ring */}
        <div className="absolute inset-0 rounded-full bg-violet-500/20 animate-ping blur-xl"></div>
        
        {/* Rotating Hexagon */}
        <div className="relative animate-spin-slow">
            <Hexagon size={64} className="text-violet-500 stroke-[1.5px]" />
        </div>
        
        {/* Inner Dot */}
        <div className="absolute inset-0 flex items-center justify-center">
            <div className="w-3 h-3 bg-[var(--text-main)] rounded-full animate-pulse shadow-[0_0_15px_currentColor]"></div>
        </div>
      </div>

      <div className="flex flex-col items-center gap-2">
          <h2 className="text-2xl font-bold tracking-widest text-[var(--text-main)] font-mono uppercase animate-pulse">
              MindFlow
          </h2>
          <p className="text-sm text-[var(--text-muted)] font-mono h-5">
              {message}
          </p>
      </div>

      {/* Progress Bar */}
      <div className="w-64 h-1 bg-[var(--bg-input)] rounded-full mt-8 overflow-hidden relative">
          <div className="absolute inset-y-0 left-0 bg-gradient-to-r from-violet-600 to-indigo-500 animate-loading-bar rounded-full"></div>
      </div>
      
      <style>{`
        @keyframes spin-slow {
            from { transform: rotate(0deg); }
            to { transform: rotate(360deg); }
        }
        .animate-spin-slow {
            animation: spin-slow 3s linear infinite;
        }
        @keyframes loading-bar {
            0% { width: 0%; left: 0; }
            50% { width: 70%; left: 0; }
            100% { width: 100%; left: 100%; }
        }
        .animate-loading-bar {
            animation: loading-bar 1.5s ease-in-out infinite;
        }
      `}</style>
    </div>
  );
};

export default LoadingScreen;
