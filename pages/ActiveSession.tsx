import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useStudy, generateId, getLocalDate } from '../context/StudyContext';
import { useAuth } from '../context/AuthContext';
import { useUI } from '../context/UIContext';
import { playTimerChime, SOUND_COLORS } from '../utils/soundConfig';
import { getAccentPalette } from '../utils/themeConfig';
import VoiceMicButton from '../components/VoiceMicButton';
import { Play, Pause, Square, BrainCircuit, Star, Timer, BookOpen, Repeat, Zap, SkipForward, TrendingUp, Loader2, X, Maximize, Minimize, ParkingSquare, Ghost, PencilLine, FileQuestion, Plus, Minus, Coffee, Volume2, VolumeX } from 'lucide-react';
import { Session } from '../types';

const ActiveSession = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as { session: Session } | undefined;
  
  const { updateSession, addSession, settings, sessions, isSoundPlaying, currentSound, isSoundMenuOpen, setIsSoundMenuOpen, t } = useStudy();
  const { updateUserStats } = useAuth();
  const { showToast, confirmDialog } = useUI();
  const accentPal = getAccentPalette(settings.accentColor);
  
  const isLight = settings.theme === 'light';

  const sessionData: Session = state?.session || {
    id: 'temp-' + generateId(),
    title: 'Focus Session',
    durationMinutes: 25,
    date: getLocalDate(),
    completed: false
  };

  const [step, setStep] = useState<'pre' | 'priming' | 'timer' | 'post'>('pre');
  const [duration, setDuration] = useState(sessionData.durationMinutes);
  const [timeLeft, setTimeLeft] = useState(duration * 60);
  const [isActive, setIsActive] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  
  // Timer Drift Protection
  const [endTime, setEndTime] = useState<number | null>(null);
  
  // Zen Mode & Parking Lot
  const [isZenMode, setIsZenMode] = useState(false);
  const [zenModeUsed, setZenModeUsed] = useState(false); 
  const [distractions, setDistractions] = useState<string[]>([]);
  const [distractionInput, setDistractionInput] = useState('');
  
  // Serious Study Inputs
  const [primingQuestions, setPrimingQuestions] = useState('');
  const [learningOutcome, setLearningOutcome] = useState('');
  
  // Pomodoro Specific State
  const [pomodoroConfig, setPomodoroConfig] = useState({
      cycles: 4,
      breakDuration: 5,
      currentCycle: 1,
      mode: 'focus' as 'focus' | 'break'
  });

  const [preForm, setPreForm] = useState({
    when: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    method: 'Pomodoro',
    why: 'Deep Work'
  });

  const [postForm, setPostForm] = useState<{
    certainty: Session['postSession']['certainty'];
    efficiencyRating: number;
  }>({
    certainty: 'Maybe',
    efficiencyRating: 5
  });

  // Request Notification Permission on Mount
  useEffect(() => {
      if (Notification.permission !== 'granted' && Notification.permission !== 'denied') {
          Notification.requestPermission();
      }
  }, []);

  const sendNotification = (title: string, body: string) => {
      if (settings.notifications && Notification.permission === 'granted') {
          new Notification(title, { body, icon: '/favicon.ico' });
      }
  };

  // Prevent Navigation when Active
  useEffect(() => {
      const handleBeforeUnload = (e: BeforeUnloadEvent) => {
          if (isActive) {
              e.preventDefault();
              e.returnValue = '';
          }
      };
      window.addEventListener('beforeunload', handleBeforeUnload);
      return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isActive]);

  const methodologies = [
      { 
          name: 'Pomodoro', 
          icon: Timer, 
          desc: t('activeSession.methods.pomodoro.desc'), 
          boost: '+ Consistency', 
          color: 'text-violet-500',
          badgeColor: 'bg-violet-500/10 text-violet-500 border-violet-500/20'
      },
      { 
          name: 'Feynman', 
          icon: BookOpen, 
          desc: t('activeSession.methods.feynman.desc'), 
          boost: '+ Attention', 
          color: 'text-emerald-500',
          badgeColor: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20'
      },
      { 
          name: 'Active Recall', 
          icon: Repeat, 
          desc: t('activeSession.methods.activeRecall.desc'), 
          boost: '+ Memory', 
          color: 'text-blue-500',
          badgeColor: 'bg-blue-500/10 text-blue-500 border-blue-500/20'
      },
      { 
          name: 'Blurting', 
          icon: Zap, 
          desc: t('activeSession.methods.blurting.desc'), 
          boost: '+ Memory', 
          color: 'text-amber-500',
          badgeColor: 'bg-amber-500/10 text-amber-500 border-amber-500/20'
      }
  ];

  useEffect(() => {
      if (step === 'pre') {
          setTimeLeft(duration * 60);
      }
  }, [duration, step]);

  const toggleZenMode = async () => {
      if (!isZenMode) {
          try {
              await document.documentElement.requestFullscreen();
              setIsZenMode(true);
              setZenModeUsed(true); 
          } catch (e) {
              console.error("Fullscreen blocked", e);
              setIsZenMode(true); 
              setZenModeUsed(true);
          }
      } else {
          if (document.fullscreenElement) {
              document.exitFullscreen().catch(() => {});
          }
          setIsZenMode(false);
      }
  };

  // Keep Zen Mode state synced if user exits fullscreen with Escape
  useEffect(() => {
      const handleFsChange = () => {
          if (!document.fullscreenElement) {
              setIsZenMode(false);
          }
      };
      document.addEventListener('fullscreenchange', handleFsChange);
      return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  const handleDistractionSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      if (distractionInput.trim()) {
          setDistractions(prev => [...prev, distractionInput.trim()]);
          setDistractionInput('');
      }
  };

  const playNotification = (type: 'focus' | 'break') => {
    if (!settings.notifications) return;
    playTimerChime(type);
  };

  const handlePhaseComplete = useCallback(() => {
      setEndTime(null); // Clear delta timer
      
      if (preForm.method === 'Pomodoro') {
           if (pomodoroConfig.mode === 'focus') {
               playNotification('focus');
               sendNotification("Focus Complete", "Great job! Time for a break.");
               
               if (pomodoroConfig.currentCycle < pomodoroConfig.cycles) {
                   setPomodoroConfig(prev => ({ ...prev, mode: 'break' }));
                   setTimeLeft(pomodoroConfig.breakDuration * 60);
                   setIsActive(false); 
               } else {
                   setIsActive(false);
                   if(document.fullscreenElement) document.exitFullscreen();
                   setIsZenMode(false);
                   setStep('post');
               }
           } else {
               playNotification('break');
               sendNotification("Break Over", "Time to get back to focus!");
               
               setPomodoroConfig(prev => ({ ...prev, mode: 'focus', currentCycle: prev.currentCycle + 1 }));
               setTimeLeft(duration * 60);
               setIsActive(false); 
           }
       } else {
           playNotification('focus');
           sendNotification("Session Complete", "Well done! Session finished.");
           
           setIsActive(false);
           if(document.fullscreenElement) document.exitFullscreen();
           setIsZenMode(false);
           setStep('post');
       }
  }, [pomodoroConfig, preForm.method, duration, settings.notifications]);

  const handleSkip = () => {
      // Manual skip triggers phase completion logic
      setIsActive(false);
      setEndTime(null);
      handlePhaseComplete();
  };

  // --- DRIFT PROOF TIMER LOGIC ---
  useEffect(() => {
    let interval: any;
    if (isActive && endTime) {
      interval = setInterval(() => {
        const now = Date.now();
        const diff = Math.ceil((endTime - now) / 1000);
        
        if (diff <= 0) {
            setTimeLeft(0);
            setIsActive(false);
            setEndTime(null);
            handlePhaseComplete();
        } else {
            setTimeLeft(diff);
        }
      }, 200); // Higher frequency check for smooth UI updates
    }
    return () => clearInterval(interval);
  }, [isActive, endTime, handlePhaseComplete]);

  // Update browser tab title with live ActiveSession countdown
  useEffect(() => {
    if (step !== 'timer' || !isActive) {
      document.title = 'MindFlow';
      return;
    }
    const mins = Math.floor(timeLeft / 60);
    const secs = timeLeft % 60;
    const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    const prefix = pomodoroConfig.mode === 'focus' ? '🎯' : '☕';
    document.title = `${prefix} ${formatted} · ${sessionData.title} · MindFlow`;
    return () => {
      document.title = 'MindFlow';
    };
  }, [step, isActive, timeLeft, pomodoroConfig.mode, sessionData.title]);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const handleInitSession = () => {
      // All methods now benefit from the Priming Phase to set intentions
      setStep('priming');
  };

  const startTimer = useCallback(() => {
    if (step === 'pre' || step === 'priming') setStep('timer');
    
    // Set End Time based on CURRENT timeLeft
    const target = Date.now() + (timeLeft * 1000);
    setEndTime(target);
    setIsActive(true);
  }, [step, timeLeft]);

  const pauseTimer = useCallback(() => {
      setIsActive(false);
      setEndTime(null);
      // timeLeft retains current remaining seconds
  }, []);

  // Spacebar shortcut to toggle play/pause during timer step
  useEffect(() => {
      if (step !== 'timer') return;
      const onKeyDown = (e: KeyboardEvent) => {
          const tag = (e.target as HTMLElement)?.tagName;
          if (tag === 'INPUT' || tag === 'TEXTAREA') return;
          if (e.code === 'Space') {
              e.preventDefault();
              if (isActive) pauseTimer();
              else startTimer();
          }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
  }, [step, isActive, startTimer, pauseTimer]);

  const handleStopToPost = () => {
      setIsActive(false);
      setEndTime(null);
      if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
      }
      setIsZenMode(false);
      setStep('post');
  };

  const handleExit = async () => {
      if (isActive) {
          const ok = await confirmDialog({
              title: t('activeSession.deepFocus'),
              message: t('activeSession.leaveZen'),
              confirmLabel: t('common.confirm'),
              cancelLabel: t('common.cancel'),
              variant: 'danger'
          });
          if (ok) {
              setIsActive(false);
              setEndTime(null);
              if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
              navigate(-1);
          }
      } else {
          if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
          navigate(-1);
      }
  };

  const handleFinish = async () => {
    setIsSaving(true);
    let xpEarned = Math.floor(duration * 2); 
    const badgesToAdd: string[] = [];
    
    if (postForm.efficiencyRating >= 8) {
      xpEarned += 50;
      badgesToAdd.push('high_performer');
    }
    
    if (postForm.certainty === 'Definite') {
        xpEarned += 25;
    } else if (postForm.certainty === 'Not sure' || postForm.certainty === 'Definitely not') {
       const nextSessionDate = new Date();
       nextSessionDate.setDate(nextSessionDate.getDate() + 1);
       const y = nextSessionDate.getFullYear();
       const m = String(nextSessionDate.getMonth() + 1).padStart(2, '0');
       const d = String(nextSessionDate.getDate()).padStart(2, '0');
       const nextDayStr = `${y}-${m}-${d}`;

       addSession({
         id: generateId(),
         title: `Review: ${sessionData.title}`,
         date: nextDayStr,
         durationMinutes: 25,
         testId: sessionData.testId,
         completed: false
       });
       showToast(t('activeSession.lowCertainty'), 'info');
    }
    
    if (duration >= 60) badgesToAdd.push('marathon_runner');
    if (duration >= 300) badgesToAdd.push('focus_monk'); 
    if (zenModeUsed) badgesToAdd.push('zen_master');
    if (preForm.method === 'Feynman' && learningOutcome.length > 50) badgesToAdd.push('feynman_grandmaster');
    if (preForm.method === 'Blurting' && learningOutcome.length > 50) badgesToAdd.push('blurting_beast');
    if (preForm.method === 'Active Recall' && primingQuestions.length > 20) badgesToAdd.push('active_recall_god');

    updateUserStats(xpEarned, badgesToAdd);

    const finalOutcome = primingQuestions 
        ? `[PRIMING/TOPIC]:\n${primingQuestions}\n\n[OUTCOME]:\n${learningOutcome}` 
        : learningOutcome;

    const finishTime = Date.now();
    const existsInDb = sessions.some(s => s.id === sessionData.id);
    
    if (existsInDb && !sessionData.id.startsWith('temp')) {
      updateSession(sessionData.id, {
        completed: true,
        durationMinutes: duration,
        preSession: preForm,
        postSession: postForm,
        timestamp: finishTime,
        distractions: distractions,
        learningOutcome: finalOutcome
      });
    } else {
       addSession({
           ...sessionData,
           id: generateId(),
           completed: true,
           durationMinutes: duration,
           preSession: preForm,
           postSession: postForm,
           timestamp: finishTime,
           distractions: distractions,
           learningOutcome: finalOutcome
       });
    }

    setTimeout(() => {
        setIsSaving(false);
        navigate('/stats'); 
    }, 800);
  };

  const ringCircumference = 2 * Math.PI * 16;
  const totalDuration = pomodoroConfig.mode === 'focus' ? duration * 60 : pomodoroConfig.breakDuration * 60;
  const safeTotalDuration = totalDuration > 0 ? totalDuration : 1; 
  const progressPercent = Math.max(0, Math.min(1, timeLeft / safeTotalDuration));
  
  const isFocus = pomodoroConfig.mode === 'focus';
  const themeColor = isFocus ? (isLight ? accentPal.primary : accentPal.light) : (isLight ? '#10b981' : '#34d399'); 
  const glowColor = isFocus ? accentPal.glow : 'rgba(16, 185, 129, 0.5)';
  const solidColor = isFocus ? accentPal.primary : '#10b981';
  const timerTextColor = isFocus ? (isZenMode ? (isLight ? 'text-violet-900' : 'text-white') : (isLight ? 'text-violet-900' : 'text-white')) : (isZenMode ? (isLight ? 'text-emerald-900' : 'text-white') : (isLight ? 'text-emerald-900' : 'text-emerald-50'));

  const getOutcomeLabel = () => {
      if (preForm.method === 'Feynman') return 'Explain the concept simply (Feynman):';
      if (preForm.method === 'Active Recall') return 'List questions you answered correctly:';
      if (preForm.method === 'Blurting') return 'Blurting Output (Dump your memory):';
      return 'Session Summary / Key Takeaways:';
  };

  const getOutcomePlaceholder = () => {
      if (preForm.method === 'Feynman') return 'Imagine you are teaching a 5-year-old...';
      if (preForm.method === 'Active Recall') return '1. What is X? (Correct)\n2. Why Y? (Incorrect)';
      if (preForm.method === 'Blurting') return 'Start typing everything you remember about the topic...';
      return 'What did you accomplish?';
  };

  // Dynamic Priming Text Logic based on Method
  const getPrimingTitle = () => {
      // Fallback logic handled by t() but defining explicit keys for clarity
      if (preForm.method === 'Blurting') return t('activeSession.primingPrompts.blurting.title') || t('activeSession.primingPrompts.blurtingTitle');
      if (preForm.method === 'Feynman') return t('activeSession.primingPrompts.feynman.title');
      if (preForm.method === 'Active Recall') return t('activeSession.primingPrompts.activerecall.title');
      if (preForm.method === 'Pomodoro') return t('activeSession.primingPrompts.pomodoro.title');
      return t('activeSession.priming'); // default
  };

  const getPrimingDesc = () => {
      if (preForm.method === 'Blurting') return t('activeSession.primingPrompts.blurting.desc');
      if (preForm.method === 'Feynman') return t('activeSession.primingPrompts.feynman.desc');
      if (preForm.method === 'Active Recall') return t('activeSession.primingPrompts.activerecall.desc');
      if (preForm.method === 'Pomodoro') return t('activeSession.primingPrompts.pomodoro.desc');
      return t('activeSession.primingDesc');
  };

  const getPrimingPlaceholder = () => {
      if (preForm.method === 'Blurting') return t('activeSession.primingPrompts.blurting.placeholder');
      if (preForm.method === 'Feynman') return t('activeSession.primingPrompts.feynman.placeholder');
      if (preForm.method === 'Active Recall') return t('activeSession.primingPrompts.activerecall.placeholder');
      if (preForm.method === 'Pomodoro') return t('activeSession.primingPrompts.pomodoro.placeholder');
      return t('activeSession.primingPlaceholder');
  };

  if (step === 'pre') {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-[var(--bg-main)] text-[var(--text-main)] p-6 animate-fade-in transition-colors">
        <div className="bg-[var(--bg-card)] p-8 rounded-2xl border border-[var(--border)] shadow-2xl max-w-xl w-full relative">
          <button onClick={handleExit} className="absolute top-4 right-4 p-2 text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors rounded-full hover:bg-[var(--bg-input)]"><X size={20} /></button>
          <h2 className="text-xl font-bold mb-6 flex items-center gap-2 text-[var(--text-main)]"><BrainCircuit className="text-violet-500" /> Process Mapping</h2>
          
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4">
                <div>
                    <label className="block text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-2 font-bold">{t('activeSession.context')}</label>
                    <input value={preForm.when} onChange={(e) => setPreForm({...preForm, when: e.target.value})} className="w-full p-3 bg-[var(--bg-input)] border border-[var(--border)] rounded-xl text-[var(--text-main)] font-mono text-sm focus:border-violet-500 focus:outline-none transition-colors" />
                </div>
                <div>
                    <label className="block text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-2 font-bold">{t('activeSession.intent')}</label>
                    <input value={preForm.why} onChange={e => setPreForm({...preForm, why: e.target.value})} placeholder="e.g. Deep Work" className="w-full p-3 bg-[var(--bg-input)] border border-[var(--border)] rounded-xl text-[var(--text-main)] text-sm focus:border-violet-500 focus:outline-none transition-colors"/>
                </div>
            </div>

            <div>
              <label className="block text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-3 font-bold">{t('activeSession.methodology')}</label>
              <div className="grid grid-cols-2 gap-3">
                  {methodologies.map(m => (
                      <button key={m.name} onClick={() => setPreForm({...preForm, method: m.name})} className={`relative p-3 rounded-xl border flex flex-col items-center gap-1.5 transition-all overflow-hidden group h-24 justify-center ${preForm.method === m.name ? 'bg-violet-500/10 border-violet-500 text-[var(--text-main)]' : 'bg-[var(--bg-input)] border-[var(--border)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)]'}`}>
                          <div className={`absolute top-2 right-2 text-[9px] font-bold px-1.5 py-0.5 rounded border uppercase tracking-wider ${m.badgeColor}`}>{m.boost}</div>
                          <m.icon size={20} className={`mt-2 ${preForm.method === m.name ? m.color : 'text-[var(--text-muted)] group-hover:text-[var(--text-main)]'}`} />
                          <div className="text-center z-10">
                              <div className="text-sm font-bold">{m.name}</div>
                              <div className="text-[10px] opacity-70">{m.desc}</div>
                          </div>
                      </button>
                  ))}
              </div>
            </div>
            
            {preForm.method === 'Pomodoro' ? (
                <div className="bg-[var(--bg-input)] p-4 rounded-xl border border-[var(--border)] space-y-4 animate-slide-up">
                    <div>
                        <div className="flex justify-between items-end mb-2">
                            <label className="block text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-bold flex items-center gap-1"><Timer size={12}/> {t('activeSession.focusDuration')}</label>
                            <span className="text-violet-500 font-mono font-bold">{duration} min</span>
                        </div>
                        <input type="range" min="5" max="90" step="5" value={duration} onChange={(e) => setDuration(parseInt(e.target.value))} className="w-full h-2 bg-[var(--bg-main)] rounded-lg appearance-none cursor-pointer accent-violet-500"/>
                    </div>
                    
                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <label className="block text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-bold mb-2 flex items-center gap-1"><Repeat size={12}/> Cycles</label>
                            {/* Adjusted width to be more compact */}
                            <div className="flex items-center gap-2 bg-[var(--bg-main)] p-1 rounded-lg border border-[var(--border)] justify-between max-w-[120px]">
                                <button onClick={() => setPomodoroConfig(p => ({...p, cycles: Math.max(1, p.cycles - 1)}))} className="w-7 h-7 flex items-center justify-center hover:bg-[var(--bg-card)] rounded text-[var(--text-muted)] transition-colors"><Minus size={14}/></button>
                                <span className="font-mono font-bold text-sm text-[var(--text-main)] flex-1 text-center">{pomodoroConfig.cycles}</span>
                                <button onClick={() => setPomodoroConfig(p => ({...p, cycles: Math.min(12, p.cycles + 1)}))} className="w-7 h-7 flex items-center justify-center hover:bg-[var(--bg-card)] rounded text-[var(--text-muted)] transition-colors"><Plus size={14}/></button>
                            </div>
                        </div>

                        <div>
                            <div className="flex justify-between items-end mb-2">
                                <label className="block text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-bold flex items-center gap-1"><Coffee size={12}/> Break</label>
                                <span className="text-emerald-500 font-mono font-bold">{pomodoroConfig.breakDuration} min</span>
                            </div>
                            <input type="range" min="1" max="30" step="1" value={pomodoroConfig.breakDuration} onChange={(e) => setPomodoroConfig({...pomodoroConfig, breakDuration: parseInt(e.target.value)})} className="w-full h-2 bg-[var(--bg-main)] rounded-lg appearance-none cursor-pointer accent-emerald-500"/>
                        </div>
                    </div>
                </div>
            ) : (
                <div>
                    <div className="flex justify-between items-end mb-2">
                        <label className="block text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-bold">{t('activeSession.focusDuration')}</label>
                        <span className="text-violet-500 font-mono font-bold">{duration} min</span>
                    </div>
                    <input type="range" min="5" max="90" step="5" value={duration} onChange={(e) => setDuration(parseInt(e.target.value))} className="w-full h-2 bg-[var(--bg-input)] rounded-lg appearance-none cursor-pointer accent-violet-500"/>
                </div>
            )}

            <button onClick={handleInitSession} className="w-full bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white py-3.5 rounded-xl font-bold mt-2 shadow-lg shadow-violet-900/20 flex items-center justify-center gap-2 transition-all transform hover:scale-[1.02]">
              <Play size={18} fill="currentColor" /> {t('activeSession.initSession')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- PRIMING PHASE (Now universal for all methods) ---
  if (step === 'priming') {
      return (
        <div className="flex flex-col items-center justify-center min-h-screen bg-[var(--bg-main)] text-[var(--text-main)] p-6 animate-fade-in transition-colors">
            <div className="bg-[var(--bg-card)] p-8 rounded-2xl border border-[var(--border)] shadow-2xl max-w-xl w-full relative">
                <button onClick={handleExit} className="absolute top-4 right-4 p-2 text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors rounded-full hover:bg-[var(--bg-input)]"><X size={20} /></button>
                <div className="flex items-center justify-between gap-2 mb-4 pr-8">
                  <h2 className="text-xl font-bold flex items-center gap-2 text-[var(--text-main)]"><FileQuestion className="text-blue-500" /> {getPrimingTitle()}</h2>
                  <VoiceMicButton
                    onTranscript={(spoken) => setPrimingQuestions(prev => prev ? `${prev.trimEnd()} ${spoken}` : spoken)}
                    className="w-9 h-9 rounded-xl border border-[var(--border)] bg-[var(--bg-input)] shrink-0"
                    size={16}
                  />
                </div>
                <p className="text-sm text-[var(--text-muted)] mb-6">{getPrimingDesc()}</p>
                <textarea value={primingQuestions} onChange={(e) => setPrimingQuestions(e.target.value)} placeholder={getPrimingPlaceholder()} className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl p-4 text-sm focus:border-blue-500 outline-none h-48 resize-none mb-6 font-mono leading-relaxed" autoFocus />
                <div className="flex items-center gap-3">
                  <button onClick={startTimer} className="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-3.5 rounded-xl font-bold shadow-lg shadow-blue-900/20 flex items-center justify-center gap-2 transition-all transform hover:scale-[1.02]">
                      <Play size={18} fill="currentColor" /> {primingQuestions.trim() ? t('activeSession.startFocus') : t('activeSession.skipPriming')}
                  </button>
                </div>
            </div>
        </div>
      );
  }

  if (step === 'post') {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-[var(--bg-main)] text-[var(--text-main)] p-6 animate-fade-in transition-colors">
         <div className="bg-[var(--bg-card)] p-8 rounded-2xl border border-[var(--border)] shadow-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto custom-scrollbar">
          <h2 className="text-xl font-bold mb-6 text-[var(--text-main)] flex items-center gap-2"><TrendingUp size={20} className="text-emerald-500" /> {t('activeSession.retrospective')}</h2>
          
          {distractions.length > 0 && (
              <div className="mb-6 bg-amber-500/10 border border-amber-500/20 p-4 rounded-xl">
                  <h3 className="text-xs font-bold text-amber-500 uppercase tracking-wider mb-2 flex items-center gap-2"><Ghost size={14} /> {t('activeSession.parkingLot')}</h3>
                  <ul className="space-y-1">{distractions.map((d, i) => (<li key={i} className="text-sm text-[var(--text-main)] border-b border-amber-500/10 last:border-0 pb-1 mb-1">{d}</li>))}</ul>
              </div>
          )}

          {primingQuestions && (
              <div className="mb-6 bg-blue-500/10 border border-blue-500/20 p-4 rounded-xl">
                  <h3 className="text-xs font-bold text-blue-500 uppercase tracking-wider mb-2 flex items-center gap-2"><FileQuestion size={14} /> {getPrimingTitle()}</h3>
                  <div className="text-sm text-[var(--text-main)] whitespace-pre-wrap font-mono opacity-80 leading-relaxed">{primingQuestions}</div>
              </div>
          )}

          <div className="space-y-6">
            <div className="animate-slide-up">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <label className="text-xs uppercase tracking-wider text-[var(--text-muted)] font-bold flex items-center gap-2"><PencilLine size={14} /> {getOutcomeLabel()}</label>
                  <VoiceMicButton
                    onTranscript={(spoken) => setLearningOutcome(prev => prev ? `${prev.trimEnd()} ${spoken}` : spoken)}
                    className="w-8 h-8 rounded-lg border border-[var(--border)] bg-[var(--bg-input)] shrink-0"
                    size={15}
                  />
                </div>
                <textarea value={learningOutcome} onChange={(e) => setLearningOutcome(e.target.value)} placeholder={getOutcomePlaceholder()} className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl p-3 text-sm focus:border-violet-500 outline-none h-32 resize-none" />
            </div>

            <div>
              <label className="block text-xs uppercase tracking-wider text-[var(--text-muted)] mb-3">{t('activeSession.certainty')}</label>
              <div className="grid grid-cols-2 gap-3">
                {['Definite', 'Maybe', 'Not sure', 'Definitely not'].map((opt) => (
                  <button key={opt} onClick={() => setPostForm({...postForm, certainty: opt as any})} className={`p-3 rounded-lg border text-sm font-medium transition-all ${postForm.certainty === opt ? 'bg-violet-600 text-white border-violet-600' : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border)] hover:bg-[var(--bg-hover)]'}`}>{opt}</button>
                ))}
              </div>
            </div>
            
            <div>
              <label className="block text-xs uppercase tracking-wider text-[var(--text-muted)] mb-3">{t('activeSession.efficiency')}</label>
              <input type="range" min="1" max="10" value={postForm.efficiencyRating} onChange={e => setPostForm({...postForm, efficiencyRating: parseInt(e.target.value)})} className="w-full h-2 bg-[var(--bg-input)] rounded-lg appearance-none cursor-pointer accent-violet-500" />
              <div className="text-center mt-2 font-bold text-violet-500">{postForm.efficiencyRating}/10</div>
            </div>

            <button onClick={handleFinish} disabled={isSaving} className="w-full bg-emerald-600 text-white py-3 rounded-xl font-bold hover:bg-emerald-700 transition-colors flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-wait mt-4 shadow-lg shadow-emerald-900/20">
              {isSaving ? <Loader2 className="animate-spin" size={18}/> : <Star size={18} />} {t('activeSession.complete')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- ZEN MODE / TIMER RENDER ---
  const containerClass = isZenMode ? `fixed inset-0 z-50 flex flex-col items-center justify-center ${isLight ? 'bg-white text-gray-900' : 'bg-black text-white'}` : "flex flex-col items-center justify-center h-screen bg-[var(--bg-main)] text-[var(--text-main)] transition-colors relative overflow-hidden";

  // Neon Effect Calculation
  const neonShadow = isFocus 
    ? `drop-shadow(0 0 8px ${accentPal.glow}) drop-shadow(0 0 15px ${accentPal.glow})` 
    : `drop-shadow(0 0 8px rgba(16, 185, 129, 0.6)) drop-shadow(0 0 15px rgba(16, 185, 129, 0.4))`;

  return (
    <div className={containerClass}>
      {!isZenMode && <div className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[800px] h-[800px] rounded-full blur-[150px] pointer-events-none transition-colors duration-1000 ${isLight ? 'opacity-30 mix-blend-multiply' : 'opacity-10 mix-blend-screen'}`} style={{ backgroundColor: isFocus ? accentPal.primary : '#10b981' }}></div>}

      <div className="mb-8 text-center relative z-10 animate-slide-up">
        <h2 className={`text-3xl md:text-4xl font-bold mb-3 tracking-tight font-sans ${isZenMode ? 'text-inherit' : 'bg-clip-text text-transparent bg-gradient-to-br from-[var(--text-main)] to-[var(--text-muted)]'}`}>{sessionData.title}</h2>
        <div className={`inline-block px-4 py-1.5 rounded-full text-xs font-bold border flex items-center gap-2 mx-auto uppercase tracking-widest transition-all duration-500 ${isZenMode ? (isLight ? 'bg-gray-100 border-gray-200 text-gray-500' : 'bg-gray-900 border-gray-800 text-gray-500') : isFocus ? 'bg-violet-500/10 text-violet-500 border-violet-500/30' : 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30'}`}>
             {preForm.method === 'Pomodoro' ? <>{t('activeSession.cycle')} {pomodoroConfig.currentCycle}/{pomodoroConfig.cycles} • {isFocus ? t('activeSession.focus') : t('activeSession.break')}</> : t('activeSession.deepFocus')}
        </div>
      </div>

      <div className="relative mb-8 z-10 group cursor-default">
        {!isZenMode && <div className={`absolute inset-0 rounded-full blur-3xl opacity-20 transition-colors duration-700`} style={{ backgroundColor: themeColor }}></div>}
        <svg className="w-96 h-96 drop-shadow-2xl" viewBox="0 0 36 36">
            {/* Background Ring */}
            <circle cx="18" cy="18" r="16" fill="none" stroke={isZenMode ? (isLight ? '#f3f4f6' : '#111') : isLight ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.05)'} strokeWidth="1" strokeLinecap="round" />
            
            {/* Progress Ring with Neon Drop Shadow */}
            <circle 
                cx="18" cy="18" r="16" fill="none" 
                stroke={isZenMode ? (isFocus ? '#4c1d95' : '#064e3b') : `url(#gradient-${isFocus ? 'violet' : 'emerald'})`} 
                strokeWidth="1" 
                strokeLinecap="round" 
                strokeDasharray={`${progressPercent * ringCircumference}, ${ringCircumference}`} 
                transform="rotate(-90 18 18)" 
                className="transition-all duration-300 ease-linear"
                style={{ filter: !isZenMode ? neonShadow : 'none' }}
            />
            
            {/* The Dot: Rotates with progress */}
            <g transform={`rotate(${(progressPercent * 360) - 90} 18 18)`} className="transition-transform duration-300 ease-linear">
                <circle 
                    cx="34" cy="18" r="1" 
                    fill={solidColor}
                    className="transition-colors duration-500"
                    style={{ filter: `drop-shadow(0 0 4px ${solidColor})` }}
                />
            </g>

            <defs>
                <linearGradient id="gradient-violet" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stopColor={accentPal.dark} /><stop offset="100%" stopColor={accentPal.light} /></linearGradient>
                <linearGradient id="gradient-emerald" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stopColor="#059669" /><stop offset="100%" stopColor="#34d399" /></linearGradient>
            </defs>
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
            <div className={`text-7xl font-mono font-bold tracking-wider tabular-nums transition-colors duration-500 ${timerTextColor}`} style={!isZenMode ? { textShadow: `0 0 20px ${glowColor}` } : {}}>{formatTime(timeLeft)}</div>
            <div className={`text-sm uppercase tracking-[0.2em] mt-3 font-bold opacity-60 ${isZenMode ? (isLight ? 'text-gray-400' : 'text-gray-600') : isLight ? 'text-gray-500' : 'text-gray-400'} ${isActive ? 'animate-pulse' : ''}`}>{isActive ? t('activeSession.running') : t('activeSession.paused')}</div>
        </div>
      </div>

      <div className="w-full max-w-md mb-8 z-20 px-4">
          <form onSubmit={handleDistractionSubmit} className="relative group">
              <input value={distractionInput} onChange={(e) => setDistractionInput(e.target.value)} placeholder={t('activeSession.parkingPlaceholder')} className={`w-full bg-transparent border-b ${isZenMode ? (isLight ? 'border-gray-300 text-gray-700 placeholder:text-gray-400 focus:border-gray-500' : 'border-gray-800 text-gray-400 focus:border-gray-500') : 'border-[var(--border)] text-[var(--text-main)] focus:border-violet-500'} py-2 px-1 text-sm outline-none transition-colors text-center placeholder:opacity-40`} />
              <div className="absolute right-0 top-2 opacity-0 group-focus-within:opacity-50 transition-opacity"><ParkingSquare size={16} /></div>
          </form>
          {distractions.length > 0 && <div className="text-center mt-2 text-[10px] opacity-40 font-mono">{distractions.length} {t('activeSession.distractionsParked')}</div>}
      </div>

      <div className="flex items-center gap-4 sm:gap-6 z-10">
        <button onClick={handleStopToPost} className={`group w-14 h-14 sm:w-16 sm:h-16 rounded-2xl flex items-center justify-center transition-all hover:scale-105 shadow-lg ${isZenMode ? (isLight ? 'bg-gray-100 border border-gray-200 text-gray-600 hover:text-red-500' : 'bg-gray-900 border border-gray-800 text-gray-500 hover:text-red-500') : 'bg-[var(--bg-card)] text-rose-500 border border-[var(--border)] hover:bg-rose-500/10'}`} title="Stop Session"><Square size={22} fill="currentColor" /></button>

        <button
          onClick={() => setIsSoundMenuOpen(!isSoundMenuOpen)}
          className={`group w-14 h-14 sm:w-16 sm:h-16 rounded-2xl flex items-center justify-center transition-all hover:scale-105 shadow-lg border ${
            isSoundPlaying || isSoundMenuOpen
              ? ''
              : isZenMode
              ? isLight
                ? 'bg-gray-100 border-gray-200 text-gray-600 hover:text-black'
                : 'bg-gray-900 border-gray-800 text-gray-500 hover:text-white'
              : 'bg-[var(--bg-card)] text-[var(--text-main)] border-[var(--border)] hover:bg-[var(--bg-hover)]'
          }`}
          style={
            isSoundPlaying || isSoundMenuOpen
              ? {
                  color: SOUND_COLORS[currentSound],
                  backgroundColor: `${SOUND_COLORS[currentSound]}1F`,
                  borderColor: `${SOUND_COLORS[currentSound]}55`
                }
              : undefined
          }
          title={t('nav.sounds')}
        >
          {isSoundPlaying ? <Volume2 size={22} className="animate-pulse" /> : <VolumeX size={22} />}
        </button>
        
        <button onClick={isActive ? pauseTimer : startTimer} className={`w-20 h-20 sm:w-24 sm:h-24 rounded-3xl flex items-center justify-center hover:opacity-90 transition-all shadow-2xl hover:scale-105 hover:-translate-y-1 ${isFocus ? 'bg-gradient-to-br from-violet-600 to-indigo-600 text-white shadow-violet-900/40' : 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-emerald-900/40'}`} title="Space">
          {isActive ? <Pause size={36} fill="currentColor" /> : <Play size={36} fill="currentColor" className="ml-1" />}
        </button>

        {preForm.method === 'Pomodoro' && (
            <button onClick={handleSkip} className={`group w-14 h-14 sm:w-16 sm:h-16 rounded-2xl flex items-center justify-center transition-all hover:scale-105 shadow-lg ${isZenMode ? (isLight ? 'bg-gray-100 border border-gray-200 text-gray-600 hover:text-violet-500' : 'bg-gray-900 border border-gray-800 text-gray-500 hover:text-violet-500') : 'bg-[var(--bg-card)] text-[var(--text-main)] border border-[var(--border)] hover:bg-[var(--bg-hover)]'}`} title="Skip Phase">
                <SkipForward size={22} />
            </button>
        )}

        <button onClick={toggleZenMode} className={`group w-14 h-14 sm:w-16 sm:h-16 rounded-2xl flex items-center justify-center transition-all hover:scale-105 shadow-lg ${isZenMode ? (isLight ? 'bg-gray-100 border border-gray-200 text-gray-600 hover:text-black' : 'bg-gray-900 border border-gray-800 text-gray-500 hover:text-white') : 'bg-[var(--bg-card)] text-[var(--text-main)] border border-[var(--border)] hover:bg-[var(--bg-hover)]'}`} title={isZenMode ? "Exit Zen Mode" : "Enter Zen Mode"}>{isZenMode ? <Minimize size={22} /> : <Maximize size={22} />}</button>
      </div>
      
      {isZenMode && <div className={`absolute top-4 right-4 text-xs font-mono animate-pulse ${isLight ? 'text-gray-400' : 'text-gray-700'}`}>{t('activeSession.zenActive')}</div>}
    </div>
  );
};

export default ActiveSession;