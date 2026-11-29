
import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useStudy } from '../context/StudyContext';
import { useUI } from '../context/UIContext';
import { getCloudConfig, saveCloudConfig, syncService } from '../services/SyncService';
import { ArrowRight, Lock, Mail, User as UserIcon, Hexagon, Loader2, AlertCircle, Trash2, Database, Cloud } from 'lucide-react';

const Login = () => {
  const { authenticate } = useAuth();
  const { t } = useStudy();
  const { showToast, confirmDialog } = useUI();
  const [isLogin, setIsLogin] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');

  // Optional Supabase Cloud setup right on login screen (useful when opening on a new phone!)
  const [showCloudSetup, setShowCloudSetup] = useState(false);
  const [sbUrl, setSbUrl] = useState(() => getCloudConfig().url);
  const [sbKey, setSbKey] = useState(() => getCloudConfig().anonKey);
  const [cloudSaving, setCloudSaving] = useState(false);

  const handleSaveCloudOnLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setCloudSaving(true);
    const res = await syncService.testSupabaseConnection(sbUrl, sbKey);
    setCloudSaving(false);
    if (!res.ok) {
      showToast(`Supabase: ${res.error}`, 'error');
      return;
    }
    saveCloudConfig({ url: sbUrl, anonKey: sbKey, enabled: true });
    showToast('Supabase Cloud collegato! Ora accedi con la tua email e password.', 'success');
    setShowCloudSetup(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    
    if (!email || !password || (!isLogin && !name)) {
      setError("Please fill in all fields.");
      return;
    }

    setIsLoading(true);
    const result = await authenticate(email, password, !isLogin, name);
    setIsLoading(false);

    if (result) {
      setError(result);
    }
  };

  const handleSmartReset = async () => {
      const ok = await confirmDialog({
          title: "Ottimizza Storage (Mantieni Account)",
          message: "Pulisce cronologia chat, allegati in cache e avatar pesanti per liberare spazio, mantenendo intatti Account, XP, Statistiche, Attività, Flashcard e Progetti. Procedere?",
          confirmLabel: "Ottimizza",
          cancelLabel: t('common.cancel'),
          variant: 'primary'
      });
      if (!ok) return;

      try {
          const DB_KEY = 'mindflow_sql_db_v1';
          const rawData = localStorage.getItem(DB_KEY);
          const activeSession = localStorage.getItem('mindflow_active_session_id_sql');
          
          if (rawData) {
              const db = JSON.parse(rawData);
              const cleanUsers = db.users?.map((u: any) => ({...u, avatar: '🎓'})) || [];
              const cleanDB = {
                  users: cleanUsers,
                  tasks: db.tasks || [],
                  tests: db.tests || [],
                  projects: db.projects || [],
                  sessions: db.sessions || [],
                  flashcard_decks: db.flashcard_decks || [],
                  chat_history: [],
                  chat_sessions: []
              };
              
              localStorage.clear();
              localStorage.setItem(DB_KEY, JSON.stringify(cleanDB));
              if (activeSession) {
                  localStorage.setItem('mindflow_active_session_id_sql', activeSession);
              }
              
              showToast("Storage ottimizzato! Account e dati al sicuro. Ricaricamento...", "success");
              setTimeout(() => window.location.reload(), 900);
          } else {
              localStorage.clear();
              window.location.reload();
          }
      } catch (e) {
          console.error(e);
          const fullReset = await confirmDialog({
              title: "Dati danneggiati",
              message: "Riparazione intelligente fallita. Eseguire un ripristino completo di fabbrica? (Tutti i dati verranno eliminati)",
              confirmLabel: "Ripristina tutto",
              cancelLabel: t('common.cancel'),
              variant: 'danger'
          });
          if (fullReset) {
              localStorage.clear();
              window.location.reload();
          }
      }
  };

  const handleFactoryReset = async () => {
      const ok = await confirmDialog({
          title: t('settings.resetData'),
          message: t('settings.resetConfirm'),
          confirmLabel: t('settings.resetData'),
          cancelLabel: t('common.cancel'),
          variant: 'danger'
      });
      if (ok) {
          localStorage.clear();
          window.location.reload();
      }
  };

  return (
    <div className="min-h-[100dvh] bg-[var(--bg-main)] flex items-center justify-center px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] transition-colors duration-300 animate-fade-in">
      <div className="w-full max-w-sm">
        <div className="text-center mb-7 sm:mb-10 flex flex-col items-center">
          <div className="relative w-12 h-12 flex items-center justify-center text-[var(--text-main)] mb-3 sm:mb-4 animate-scale-in">
            <Hexagon className="fill-transparent stroke-[1.5px]" size={48} />
            <div className="absolute w-3 h-3 bg-current rounded-full"></div>
          </div>
          <h1 className="text-2xl font-medium text-[var(--text-main)] font-mono tracking-widest uppercase">{t('auth.welcome')}</h1>
          <p className="text-[var(--text-muted)] text-xs mt-2 font-mono">{t('auth.tagline')}</p>
        </div>

        <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-2xl sm:rounded-xl p-5 sm:p-8 shadow-2xl relative overflow-hidden">
           
           {/* Header */}
           <h2 className="text-lg font-medium text-[var(--text-main)] mb-6 border-b border-[var(--border)] pb-4 flex justify-between items-center">
             <span>{isLogin ? t('auth.loginTitle') : t('auth.registerTitle')}</span>
             <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></div>
           </h2>

           {/* Elegant Error Toast */}
           {error && (
              <div className="mb-4 p-3 bg-rose-500/10 border border-rose-500/20 rounded-lg text-rose-500 text-xs flex items-center gap-2 animate-slide-up">
                <AlertCircle size={14} />
                {error}
              </div>
            )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {!isLogin && (
              <div className="space-y-1">
                <label className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-mono">{t('auth.username')}</label>
                <div className="relative group">
                  <UserIcon className="absolute left-3 top-3 text-[var(--text-muted)] group-focus-within:text-violet-500 transition-colors" size={16} />
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-lg px-3 py-2.5 pl-10 text-sm text-[var(--text-main)] focus:outline-none focus:border-violet-500 transition-all font-mono"
                    placeholder="student_id"
                  />
                </div>
              </div>
            )}
            
            <div className="space-y-1">
              <label className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-mono">{t('auth.email')}</label>
              <div className="relative group">
                <Mail className="absolute left-3 top-3 text-[var(--text-muted)] group-focus-within:text-violet-500 transition-colors" size={16} />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-lg px-3 py-2.5 pl-10 text-sm text-[var(--text-main)] focus:outline-none focus:border-violet-500 transition-all font-mono"
                  placeholder="user@mindflow.os"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-mono">{t('auth.password')}</label>
              <div className="relative group">
                <Lock className="absolute left-3 top-3 text-[var(--text-muted)] group-focus-within:text-violet-500 transition-colors" size={16} />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-lg px-3 py-2.5 pl-10 text-sm text-[var(--text-main)] focus:outline-none focus:border-violet-500 transition-all font-mono"
                  placeholder="••••••••"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full bg-[var(--text-main)] hover:bg-[var(--text-main)]/90 text-[var(--bg-main)] font-bold py-2.5 rounded-lg transition-all flex items-center justify-center gap-2 mt-6 text-sm shadow-lg shadow-white/5"
            >
              {isLoading ? <Loader2 className="animate-spin" size={16}/> : <>{isLogin ? t('auth.enter') : t('auth.create')} <ArrowRight size={16} /></>}
            </button>
          </form>

          <div className="mt-6 text-center">
            <button
              onClick={() => {
                setIsLogin(!isLogin);
                setError(null);
              }}
              className="text-[var(--text-muted)] hover:text-violet-500 text-xs transition-colors font-mono font-medium"
            >
              {isLogin ? t('auth.toRegister') : t('auth.toLogin')}
            </button>
          </div>
        </div>

        {/* Reset & Cloud Sync Actions */}
        <div className="mt-8 flex flex-col gap-3 items-center">
            <button
                onClick={() => setShowCloudSetup(!showCloudSetup)}
                className="text-[11px] text-violet-400 flex items-center gap-1.5 font-mono hover:underline"
            >
                <Cloud size={13} /> {showCloudSetup ? 'Nascondi Supabase Cloud' : 'Collega Supabase Cloud (opzionale)'}
            </button>

            {showCloudSetup && (
              <form onSubmit={handleSaveCloudOnLogin} className="w-full bg-[var(--bg-card)] border border-violet-500/30 rounded-xl p-4 space-y-2.5 animate-fade-in">
                <input
                  type="url"
                  value={sbUrl}
                  onChange={e => setSbUrl(e.target.value)}
                  placeholder="https://xxxxx.supabase.co"
                  className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-lg px-3 py-2 text-xs font-mono text-[var(--text-main)] outline-none focus:border-violet-500"
                  required
                />
                <input
                  type="password"
                  value={sbKey}
                  onChange={e => setSbKey(e.target.value)}
                  placeholder="Supabase Anon Key"
                  className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-lg px-3 py-2 text-xs font-mono text-[var(--text-main)] outline-none focus:border-violet-500"
                  required
                />
                <button
                  type="submit"
                  disabled={cloudSaving}
                  className="w-full py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold transition-colors"
                >
                  {cloudSaving ? '...' : 'Collega Cloud'}
                </button>
              </form>
            )}

            <div className="flex flex-col gap-2.5 items-center opacity-60 hover:opacity-100 transition-opacity mt-2">
              <button 
                  onClick={handleSmartReset}
                  className="text-[10px] text-amber-500 flex items-center gap-2 font-mono uppercase tracking-widest hover:underline"
                  title="Clears chat history but keeps your account safe"
              >
                  <Database size={12} /> Fix Storage (Smart Clean)
              </button>
               <button 
                  onClick={handleFactoryReset}
                  className="text-[10px] text-rose-500 flex items-center gap-2 font-mono uppercase tracking-widest hover:underline"
                  title="Deletes EVERYTHING. Use as last resort."
              >
                  <Trash2 size={12} /> Factory Reset (Delete All)
              </button>
            </div>
        </div>
      </div>
    </div>
  );
};

export default Login;
