import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useStudy } from '../context/StudyContext';
import { useUI } from '../context/UIContext';
import { getCloudConfig, saveCloudConfig, syncService } from '../services/SyncService';
import { dbService } from '../services/DatabaseService';
import { idbClearAll } from '../utils/indexedDb';
import {
  ArrowRight, Lock, Mail, User as UserIcon, Hexagon, Loader2,
  AlertCircle, Trash2, Database, Cloud, Eye, EyeOff, Sun, Moon, Globe
} from 'lucide-react';

const Login = () => {
  const { authenticate } = useAuth();
  const { t, settings, updateSettings } = useStudy();
  const { showToast, confirmDialog } = useUI();
  const [isLogin, setIsLogin] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState('');

  // Optional Supabase Cloud setup right on login screen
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
    showToast(
      settings.language === 'it'
        ? 'Supabase Cloud collegato! Ora accedi con la tua email e password.'
        : 'Supabase Cloud connected! Now sign in with your email and password.',
      'success'
    );
    setShowCloudSetup(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!email || !password || (!isLogin && !name)) {
      setError(settings.language === 'it' ? 'Compila tutti i campi.' : 'Please fill in all fields.');
      return;
    }

    setIsLoading(true);
    const result = await authenticate(email, password, !isLogin, name);
    setIsLoading(false);

    if (result) {
      setError(result);
    }
  };

  // Safe non-destructive storage optimization: NEVER wipes Supabase cloud config or user data
  const handleSmartOptimize = async () => {
    const ok = await confirmDialog({
      title: settings.language === 'it' ? 'Ottimizza Storage Locale' : 'Optimize Local Storage',
      message: settings.language === 'it'
        ? 'Rimuove cache obsolete e allegati temporanei mantenendo intatti Account, Supabase Cloud, Attività, Esami, Flashcard e Vault. Procedere?'
        : 'Clears stale caches and temporary attachments while preserving Account, Supabase Cloud, Tasks, Exams, Flashcards and Vault. Continue?',
      confirmLabel: settings.language === 'it' ? 'Ottimizza' : 'Optimize',
      cancelLabel: t('common.cancel'),
      variant: 'primary'
    });
    if (!ok) return;

    try {
      const res = dbService.compressDatabase();
      showToast(
        settings.language === 'it'
          ? `Storage ottimizzato (${res.removedItems} elementi ripuliti). Tutti i tuoi dati sono al sicuro!`
          : `Storage optimized (${res.removedItems} items cleaned). All your data is safe!`,
        'success'
      );
    } catch (e) {
      console.error(e);
      showToast(
        settings.language === 'it' ? 'Errore durante la pulizia della cache.' : 'Cache optimization failed.',
        'error'
      );
    }
  };

  // Explicit double-confirmed reset that preserves Supabase Cloud config unless requested
  const handleFactoryReset = async () => {
    const first = await confirmDialog({
      title: settings.language === 'it' ? 'Reset Locale Dispositivo' : 'Local Device Reset',
      message: settings.language === 'it'
        ? 'Elimina i dati salvati su QUESTO dispositivo (i dati sincronizzati su Supabase/Server restano sul cloud). Vuoi continuare?'
        : 'Deletes data stored on THIS device (synced cloud data remains intact). Continue?',
      confirmLabel: settings.language === 'it' ? 'Continua' : 'Continue',
      cancelLabel: t('common.cancel'),
      variant: 'danger'
    });
    if (!first) return;

    const second = await confirmDialog({
      title: settings.language === 'it' ? 'Conferma definitiva' : 'Final Confirmation',
      message: settings.language === 'it'
        ? 'Tutti i dati locali non ancora sincronizzati andranno persi definitivamente. Confermi?'
        : 'All unsynced local data on this browser will be permanently erased. Confirm?',
      confirmLabel: settings.language === 'it' ? 'Elimina dati locali' : 'Erase Local Data',
      cancelLabel: t('common.cancel'),
      variant: 'danger'
    });
    if (!second) return;

    // Preserve cloud config so user can immediately sign back in & pull
    const savedCloud = localStorage.getItem('mindflow_supabase_cloud_v1');
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k !== 'mindflow_supabase_cloud_v1') keysToRemove.push(k);
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
    if (savedCloud) {
      try { localStorage.setItem('mindflow_supabase_cloud_v1', savedCloud); } catch {}
    }
    await idbClearAll().catch(() => {});
    window.location.reload();
  };

  const prefersDark = typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const isLight = settings.theme === 'light' || settings.theme === 'sepia' || (settings.theme === 'system' && !prefersDark);

  return (
    <div className="min-h-[100dvh] bg-[var(--bg-main)] flex items-center justify-center px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] transition-colors duration-300 animate-fade-in relative">
      {/* Pre-login Language & Theme Quick Switcher */}
      <div className="fixed top-[max(1rem,env(safe-area-inset-top))] right-4 flex items-center gap-2 z-20">
        <button
          type="button"
          onClick={() => updateSettings({ language: settings.language === 'it' ? 'en' : 'it' })}
          className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border)] text-xs font-mono text-[var(--text-muted)] hover:text-[var(--text-main)] flex items-center gap-1.5 transition-colors"
          title="Switch Language"
        >
          <Globe size={13} /> {settings.language.toUpperCase()}
        </button>
        <button
          type="button"
          onClick={() => updateSettings({ theme: isLight ? 'dark' : 'light' })}
          className="p-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
          title="Switch Theme"
        >
          {isLight ? <Moon size={14} /> : <Sun size={14} />}
        </button>
      </div>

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
          <h2 className="text-lg font-medium text-[var(--text-main)] mb-6 border-b border-[var(--border)] pb-4 flex justify-between items-center">
            <span>{isLogin ? t('auth.loginTitle') : t('auth.registerTitle')}</span>
            <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></div>
          </h2>

          {error && (
            <div className="mb-4 p-3 bg-rose-500/10 border border-rose-500/20 rounded-lg text-rose-500 text-xs flex items-center gap-2 animate-slide-up">
              <AlertCircle size={14} className="shrink-0" />
              <span>{error}</span>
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
                    autoComplete="name"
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
                  autoComplete="email"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-mono">{t('auth.password')}</label>
              <div className="relative group">
                <Lock className="absolute left-3 top-3 text-[var(--text-muted)] group-focus-within:text-violet-500 transition-colors" size={16} />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-lg px-3 py-2.5 pl-10 pr-10 text-sm text-[var(--text-main)] focus:outline-none focus:border-violet-500 transition-all font-mono"
                  placeholder="••••••••"
                  autoComplete={isLogin ? 'current-password' : 'new-password'}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(v => !v)}
                  className="absolute right-3 top-2.5 p-0.5 text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full bg-[var(--text-main)] hover:bg-[var(--text-main)]/90 text-[var(--bg-main)] font-bold py-2.5 rounded-lg transition-all flex items-center justify-center gap-2 mt-6 text-sm shadow-lg shadow-white/5 disabled:opacity-60"
            >
              {isLoading ? <Loader2 className="animate-spin" size={16} /> : <>{isLogin ? t('auth.enter') : t('auth.create')} <ArrowRight size={16} /></>}
            </button>
          </form>

          <div className="mt-6 text-center">
            <button
              type="button"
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

        {/* Cloud Sync & Safe Maintenance */}
        <div className="mt-8 flex flex-col gap-3 items-center">
          <button
            type="button"
            onClick={() => setShowCloudSetup(!showCloudSetup)}
            className="text-[11px] text-violet-400 flex items-center gap-1.5 font-mono hover:underline"
          >
            <Cloud size={13} /> {showCloudSetup ? (settings.language === 'it' ? 'Nascondi Supabase Cloud' : 'Hide Supabase Cloud') : (settings.language === 'it' ? 'Collega Supabase Cloud (opzionale)' : 'Connect Supabase Cloud (optional)')}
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
                {cloudSaving ? '...' : (settings.language === 'it' ? 'Collega Cloud' : 'Connect Cloud')}
              </button>
            </form>
          )}

          <div className="flex flex-col gap-2.5 items-center opacity-60 hover:opacity-100 transition-opacity mt-2">
            <button
              type="button"
              onClick={handleSmartOptimize}
              className="text-[10px] text-amber-500 flex items-center gap-2 font-mono uppercase tracking-widest hover:underline"
            >
              <Database size={12} /> {settings.language === 'it' ? 'Ottimizza Cache Locale' : 'Optimize Local Cache'}
            </button>
            <button
              type="button"
              onClick={handleFactoryReset}
              className="text-[10px] text-rose-500 flex items-center gap-2 font-mono uppercase tracking-widest hover:underline"
            >
              <Trash2 size={12} /> {settings.language === 'it' ? 'Reset Locale Dispositivo' : 'Local Device Reset'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Login;
