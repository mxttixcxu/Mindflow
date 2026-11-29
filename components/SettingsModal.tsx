import React, { useState, useRef, useEffect } from 'react';
import { useStudy } from '../context/StudyContext';
import { useAuth } from '../context/AuthContext';
import { useUI } from '../context/UIContext';
import { dbService } from '../services/DatabaseService';
import { getCloudConfig, saveCloudConfig, syncService, SUPABASE_SETUP_SQL } from '../services/SyncService';
import { playTimerChime } from '../utils/soundConfig';
import { ACCENT_LIST, ACCENT_PALETTES } from '../utils/themeConfig';
import { X, Moon, Sun, Timer, Minus, Plus, Check, Database, ChevronRight, User as UserIcon, Upload, Bell, Trash2, HardDrive, Zap, Volume2, Palette, Cloud, RefreshCw, Copy, Smartphone, AlertTriangle } from 'lucide-react';

const SettingsModal = () => {
  const { isSettingsOpen, setIsSettingsOpen, settings, updateSettings, t, importDatabase, compressDatabase, getStorageUsage, syncStatus, syncBackend, syncLanUrls, syncServerOutdated, lastSyncedAt, syncNow } = useStudy();
  const { user, updateUserAvatar, updateUserName, updateUserStats } = useAuth();
  const { showToast, confirmDialog } = useUI(); 
  const [exportStatus, setExportStatus] = useState<'idle' | 'success'>('idle');
  const [compressStatus, setCompressStatus] = useState<'idle' | 'success'>('idle');
  const [nameSaved, setNameSaved] = useState(false);
  const [displayName, setDisplayName] = useState(user?.name || '');
  const [storageUsed, setStorageUsed] = useState(0);
  const [showSupabaseForm, setShowSupabaseForm] = useState(false);
  const [sbUrl, setSbUrl] = useState(() => getCloudConfig().url);
  const [sbKey, setSbKey] = useState(() => getCloudConfig().anonKey);
  const [sbEnabled, setSbEnabled] = useState(() => getCloudConfig().enabled);
  const [testingCloud, setTestingCloud] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
      if (isSettingsOpen) {
          setStorageUsed(getStorageUsage());
          setDisplayName(user?.name || '');
          if (user) {
              const count = parseInt(localStorage.getItem(`settings_open_count_${user.id}`) || '0') + 1;
              localStorage.setItem(`settings_open_count_${user.id}`, count.toString());
              if (count >= 10 && !user.badges.some(b => b.id === 'social_butterfly')) {
                  updateUserStats(20, ['social_butterfly']);
              }
          }
      }
  }, [isSettingsOpen, user, getStorageUsage]);

  if (!isSettingsOpen) return null;

  const handleSaveName = (e: React.FormEvent) => {
      e.preventDefault();
      if (displayName.trim() && displayName.trim() !== user?.name) {
          updateUserName(displayName.trim());
          setNameSaved(true);
          setTimeout(() => setNameSaved(false), 2000);
      }
  };

  const handleExport = () => {
    if (!user) return;
    try {
        const sqlContent = dbService.exportToSQL();
        const blob = new Blob([sqlContent], { type: 'application/sql' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `mindflow_full_backup_${new Date().toISOString().split('T')[0]}.sql`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        
        setExportStatus('success');
        showToast(t('settings.exportSuccess'), 'success');
        if (!user.badges.some(b => b.id === 'data_hoarder')) {
            updateUserStats(50, ['data_hoarder']);
        }
        setTimeout(() => setExportStatus('idle'), 3000);
    } catch (e) {
        console.error("Export failed", e);
        showToast(settings.language === 'it' ? 'Esportazione fallita.' : 'Export failed.', 'error');
    }
  };

  const handleCompress = async () => {
      const ok = await confirmDialog({
          title: t('settings.compressDb'),
          message: t('settings.compressConfirm'),
          confirmLabel: t('common.confirm'),
          cancelLabel: t('common.cancel'),
          variant: 'primary'
      });
      if (ok) {
          const success = compressDatabase();
          if (success) {
              setCompressStatus('success');
              setStorageUsed(getStorageUsage());
              showToast(t('settings.optimized'), 'success');
              setTimeout(() => setCompressStatus('idle'), 2000);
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

  const handleImportClick = () => {
      fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = (event) => {
          const sql = event.target?.result as string;
          if (sql) {
              const success = importDatabase(sql);
              if (success && user && !user.badges.some(b => b.id === 'early_adopter')) {
                  updateUserStats(50, ['early_adopter']);
              }
          }
      };
      reader.readAsText(file);
      e.target.value = '';
  };

  const handleSaveSupabase = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!sbEnabled) {
          saveCloudConfig({ url: sbUrl, anonKey: sbKey, enabled: false });
          showToast(t('settings.cloudDisabled'), 'info');
          return;
      }
      setTestingCloud(true);
      const test = await syncService.testSupabaseConnection(sbUrl, sbKey);
      setTestingCloud(false);
      if (!test.ok) {
          showToast(`${t('settings.cloudTestFailed')}: ${test.error}`, 'error');
          return;
      }
      saveCloudConfig({ url: sbUrl, anonKey: sbKey, enabled: true });
      const ok = await syncNow();
      showToast(ok ? t('settings.cloudConnected') : t('settings.cloudSaved'), 'success');
  };

  const handleCopySql = () => {
      if (navigator.clipboard) {
          navigator.clipboard.writeText(SUPABASE_SETUP_SQL).then(() => {
              showToast(t('settings.sqlCopied'), 'success');
          }).catch(() => {});
      }
  };

  const handleManualSync = async () => {
      const ok = await syncNow();
      showToast(ok ? t('settings.syncSuccess') : t('settings.syncFailed'), ok ? 'success' : 'error');
  };

  const adjustTime = (key: 'focusDuration' | 'shortBreakDuration' | 'longBreakDuration', amount: number) => {
      const defaults = { focusDuration: 25, shortBreakDuration: 5, longBreakDuration: 15 };
      const currentValue = settings[key] !== undefined ? settings[key] : defaults[key];
      const next = Math.max(1, Math.min(180, currentValue + amount));
      updateSettings({ [key]: next });
  };

  const AVATARS = [
      '🧙', '🧝', '🧛', '🧟', '🧚', '🧞', '🦸', '🦹', '🤴', '👸', '🕵️', '👷', '👮', '👨‍🚀', '👩‍🔬', '👨‍🎤', '🥷',
      '🦊', '🦉', '🦁', '🐯', '🐼', '🐨', '🐺', '🦅', '🦄', '🐲', '🦖', '🦈', '🦍', '🐙', '🐈‍⬛', '🐸', '🐢', '🐍', '🐬', '🦋', '🐝',
      '🤖', '👾', '👽', '💀', '👻', '💻', '🖥️', '💾', '📼', '📷', '🔋', '📡', '🔬', '🧬', '🔭', '🪐', '🚀', '🛸', 
      '🎓', '👑', '🎩', '🎒', '👓', '🎨', '🎬', '🎤', '🎧', '🎮', '🎲', '🧩', '🎯', '🎳', '🏆', '⚽', '🏀', '🏈', '⚾', '🎾'
  ];

  return (
    <div onClick={() => setIsSettingsOpen(false)} className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in p-0 sm:p-4">
      <div onClick={(e) => e.stopPropagation()} className="bg-[var(--bg-card)] w-full max-w-lg rounded-t-3xl sm:rounded-3xl border-t sm:border border-[var(--border)] shadow-2xl overflow-hidden transition-colors duration-300 max-h-[90dvh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 sm:p-6 border-b border-[var(--border)] shrink-0 bg-[var(--bg-main)]/50 backdrop-blur-md">
          <h2 className="text-lg sm:text-xl font-bold text-[var(--text-main)] tracking-wide">{t('settings.title')}</h2>
          <button onClick={() => setIsSettingsOpen(false)} className="text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors bg-[var(--bg-input)] p-2 rounded-full">
            <X size={20} />
          </button>
        </div>

        <div className="p-4 sm:p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] overflow-y-auto custom-scrollbar space-y-5 sm:space-y-6">
          
          {/* Storage Indicator */}
          <div className="bg-[var(--bg-input)] p-4 rounded-2xl border border-[var(--border)]">
              <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2 text-[var(--text-muted)] font-bold text-xs uppercase tracking-wider">
                      <HardDrive size={14} /> {t('settings.storageUsage')}
                  </div>
                  <span className={`text-xs font-mono font-bold ${storageUsed > 4.5 ? 'text-rose-500' : 'text-[var(--text-main)]'}`}>{storageUsed} MB / 5.0 MB</span>
              </div>
              <div className="w-full h-2 bg-[var(--bg-main)] rounded-full overflow-hidden mb-3">
                  <div className={`h-full transition-all duration-500 ${storageUsed > 4 ? 'bg-rose-500' : 'bg-emerald-500'}`} style={{ width: `${Math.min(100, (storageUsed / 5) * 100)}%` }}></div>
              </div>
              
              <button onClick={handleCompress} className="w-full py-2 bg-violet-500/10 hover:bg-violet-500/20 text-violet-500 border border-violet-500/30 rounded-lg text-xs font-bold flex items-center justify-center gap-2 transition-colors">
                  {compressStatus === 'success' ? <Check size={14}/> : <Zap size={14}/>}
                  {compressStatus === 'success' ? t('settings.optimized') : t('settings.compressDb')}
              </button>
          </div>

          {/* Profile Name & Avatar */}
          <div className="bg-[var(--bg-input)] p-4 rounded-2xl border border-[var(--border)] space-y-4">
              <div className="flex items-center gap-2 text-[var(--text-muted)] font-bold text-xs uppercase tracking-wider">
                  <UserIcon size={14} /> {t('settings.profileAvatar')}
              </div>

              <form onSubmit={handleSaveName} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={t('auth.username')}
                    className="flex-1 bg-[var(--bg-main)] border border-[var(--border)] rounded-xl px-3 py-2 text-sm text-[var(--text-main)] focus:border-violet-500 outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!displayName.trim() || displayName.trim() === user?.name}
                    className="px-3 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-xs font-bold transition-colors flex items-center gap-1"
                  >
                    {nameSaved ? <Check size={14} /> : t('common.save')}
                  </button>
              </form>

              <div className="grid grid-cols-6 sm:grid-cols-8 gap-2 max-h-[150px] overflow-y-auto custom-scrollbar p-1">
                  {AVATARS.map(emoji => (
                      <button key={emoji} onClick={() => updateUserAvatar(emoji)} className={`w-10 h-10 flex items-center justify-center rounded-lg text-lg transition-all ${user?.avatar === emoji ? 'bg-violet-500/20 border border-violet-500 shadow-sm scale-110' : 'bg-[var(--bg-main)] border border-[var(--border)] hover:bg-[var(--bg-hover)]'}`}>{emoji}</button>
                  ))}
              </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
               <div className="bg-[var(--bg-input)] p-4 rounded-2xl border border-[var(--border)] flex flex-col items-center justify-center gap-3">
                   <span className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider">{t('settings.theme')}</span>
                   <div className="flex bg-[var(--bg-main)] p-1.5 rounded-xl border border-[var(--border)] w-full justify-between">
                      <button onClick={() => updateSettings({ theme: 'light' })} className={`flex-1 py-2 rounded-lg text-sm transition-all flex justify-center ${settings.theme === 'light' ? 'bg-[var(--bg-card)] shadow-sm text-amber-500' : 'text-[var(--text-muted)]'}`}><Sun size={18}/></button>
                      <button onClick={() => updateSettings({ theme: 'dark' })} className={`flex-1 py-2 rounded-lg text-sm transition-all flex justify-center ${settings.theme === 'dark' ? 'bg-[var(--bg-card)] shadow-sm text-violet-500' : 'text-[var(--text-muted)]'}`}><Moon size={18}/></button>
                   </div>
               </div>
               <div className="bg-[var(--bg-input)] p-4 rounded-2xl border border-[var(--border)] flex flex-col items-center justify-center gap-3">
                   <span className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider">{t('settings.language')}</span>
                   <div className="flex bg-[var(--bg-main)] p-1.5 rounded-xl border border-[var(--border)] w-full justify-between">
                      <button onClick={() => updateSettings({ language: 'en' })} className={`flex-1 py-2 rounded-lg text-sm transition-all font-bold ${settings.language === 'en' ? 'bg-[var(--bg-card)] shadow-sm text-[var(--text-main)]' : 'text-[var(--text-muted)]'}`}>EN</button>
                      <button onClick={() => updateSettings({ language: 'it' })} className={`flex-1 py-2 rounded-lg text-sm transition-all font-bold ${settings.language === 'it' ? 'bg-[var(--bg-card)] shadow-sm text-[var(--text-main)]' : 'text-[var(--text-muted)]'}`}>IT</button>
                   </div>
               </div>
          </div>

          {/* Accent Color Selector */}
          <div className="bg-[var(--bg-input)] p-4 rounded-2xl border border-[var(--border)]">
              <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider flex items-center gap-2">
                      <Palette size={14} className="text-violet-500" /> {t('settings.accentColor')}
                  </span>
                  <span className="text-[11px] font-mono text-violet-400 font-bold">
                      {t(`settings.accents.${settings.accentColor || 'violet'}`)}
                  </span>
              </div>
              <div className="grid grid-cols-5 gap-2">
                  {ACCENT_LIST.map((accentKey) => {
                      const pal = ACCENT_PALETTES[accentKey];
                      const isSelected = (settings.accentColor || 'violet') === accentKey;
                      return (
                          <button
                              key={accentKey}
                              onClick={() => updateSettings({ accentColor: accentKey })}
                              className={`flex flex-col items-center gap-1.5 py-2.5 px-1 rounded-xl border transition-all ${
                                  isSelected
                                      ? 'bg-[var(--bg-card)] border-[var(--text-main)]/30 shadow-sm scale-[1.03]'
                                      : 'bg-[var(--bg-main)] border-[var(--border)] hover:bg-[var(--bg-hover)]'
                              }`}
                              title={t(`settings.accents.${accentKey}`)}
                          >
                              <span
                                  className="w-6 h-6 rounded-full flex items-center justify-center transition-transform"
                                  style={{
                                      backgroundColor: pal.primary,
                                      boxShadow: isSelected ? `0 0 14px ${pal.glow}` : 'none'
                                  }}
                              >
                                  {isSelected && <Check size={13} className="text-white stroke-[3px]" />}
                              </span>
                              <span className={`text-[10px] font-semibold ${isSelected ? 'text-[var(--text-main)]' : 'text-[var(--text-muted)]'}`}>
                                  {t(`settings.accents.${accentKey}`)}
                              </span>
                          </button>
                      );
                  })}
              </div>
          </div>

          <div className="flex items-center justify-between p-4 bg-[var(--bg-input)] rounded-2xl border border-[var(--border)]">
              <div className="flex items-center gap-3">
                  <Bell size={18} className="text-amber-500" />
                  <span className="text-sm font-medium text-[var(--text-main)]">{t('settings.notifications')}</span>
              </div>
              <div className="flex items-center gap-2">
                  <button
                    onClick={() => playTimerChime('focus')}
                    className="px-2.5 py-1 rounded-lg bg-[var(--bg-main)] border border-[var(--border)] hover:border-violet-500/40 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-main)] flex items-center gap-1 transition-colors"
                    title={t('settings.testSound')}
                  >
                    <Volume2 size={12} /> {t('settings.testSound')}
                  </button>
                  <button onClick={() => updateSettings({ notifications: !settings.notifications })} className={`w-12 h-6 rounded-full transition-colors relative border ${settings.notifications ? 'bg-emerald-500 border-emerald-600' : 'bg-[var(--bg-main)] border-[var(--border)]'}`}>
                      <div className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform duration-300 shadow-sm ${settings.notifications ? 'translate-x-6' : 'translate-x-0'}`} />
                  </button>
              </div>
          </div>

          <div>
            <h3 className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider mb-4 px-1">{t('settings.timerConfig')}</h3>
            <div className="space-y-3">
                {[
                    { key: 'focusDuration', label: t('settings.focusDur'), color: 'text-violet-500', default: 25 },
                    { key: 'shortBreakDuration', label: t('settings.shortBrk'), color: 'text-emerald-500', default: 5 },
                    { key: 'longBreakDuration', label: t('settings.longBrk'), color: 'text-blue-500', default: 15 },
                ].map((item) => {
                    const val = settings[item.key as keyof typeof settings];
                    const displayVal = (val !== undefined && val !== null) ? val : item.default;
                    return (
                        <div key={item.key} className="flex items-center justify-between p-4 bg-[var(--bg-input)] rounded-2xl border border-[var(--border)]">
                            <div className="flex items-center gap-3">
                                <Timer size={18} className={item.color} />
                                <span className="text-sm font-medium text-[var(--text-main)]">{item.label}</span>
                            </div>
                            <div className="flex items-center gap-3 bg-[var(--bg-main)] rounded-xl p-1 border border-[var(--border)]">
                                <button onClick={() => adjustTime(item.key as any, -1)} className="w-8 h-8 flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-card)] rounded-lg transition-colors"><Minus size={14}/></button>
                                <span className="w-8 text-center font-mono font-bold text-[var(--text-main)]">{Number(displayVal)}</span>
                                <button onClick={() => adjustTime(item.key as any, 1)} className="w-8 h-8 flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-card)] rounded-lg transition-colors"><Plus size={14}/></button>
                            </div>
                        </div>
                    );
                })}
            </div>
          </div>
          
           {/* Multi-Device & Cloud Sync (Local Server + Optional Supabase) */}
           <div className="bg-[var(--bg-input)] p-4 rounded-2xl border border-[var(--border)] space-y-3">
             <div className="flex items-center justify-between">
               <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                 <Cloud size={14} className="text-violet-500" />
                 {t('settings.cloudSyncTitle')}
               </div>
               <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                 syncStatus === 'synced'
                   ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                   : syncStatus === 'error'
                   ? 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                   : 'bg-violet-500/10 text-violet-400 border-violet-500/20'
               }`}>
                 {syncBackend === 'supabase' ? 'Supabase Cloud' : syncBackend === 'local-server' ? t('settings.localServerSync') : 'Offline'}
               </span>
             </div>

             <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
               {t('settings.cloudSyncDesc')}
               {lastSyncedAt && (
                 <span className="block font-mono text-[10px] mt-1 text-[var(--text-main)]/70">
                   {t('settings.lastSynced')}: {new Date(lastSyncedAt).toLocaleTimeString()}
                 </span>
               )}
             </p>

             {syncServerOutdated && (
               <div className="flex items-start gap-2 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 text-[11px] leading-snug">
                 <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                 <span>
                   {settings.language === 'it'
                     ? 'Il server sul Mac sta eseguendo una versione precedente. Riavvia MindFlow (mindflow.sh o npm run dev) per attivare la sincronizzazione Mac ↔ iPhone.'
                     : 'The Mac server is running an older version. Restart MindFlow (mindflow.sh or npm run dev) to enable Mac ↔ iPhone sync.'}
                 </span>
               </div>
             )}

             {syncLanUrls.length > 0 && (
               <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--bg-main)] border border-[var(--border)]">
                 <div className="flex items-center gap-2 min-w-0">
                   <Smartphone size={14} className="text-violet-500 shrink-0" />
                   <div className="min-w-0">
                     <span className="block text-[10px] uppercase tracking-wider font-bold text-[var(--text-muted)]">
                       {settings.language === 'it' ? 'Indirizzo iPhone / Telefono (stesso Wi-Fi)' : 'Phone URL (same Wi-Fi)'}
                     </span>
                     <span className="block text-xs font-mono text-[var(--text-main)] truncate">{syncLanUrls[0]}</span>
                   </div>
                 </div>
                 <button
                   type="button"
                   onClick={() => {
                     navigator.clipboard?.writeText(syncLanUrls[0]).then(() => {
                       showToast(settings.language === 'it' ? 'Link Wi-Fi copiato!' : 'Wi-Fi URL copied!', 'success');
                     }).catch(() => {});
                   }}
                   className="p-1.5 rounded-lg bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors shrink-0"
                   title={t('chat.copy')}
                 >
                   <Copy size={13} />
                 </button>
               </div>
             )}

             <div className="flex gap-2">
               <button
                 onClick={handleManualSync}
                 disabled={syncStatus === 'syncing'}
                 className="flex-1 py-2 px-3 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
               >
                 <RefreshCw size={13} className={syncStatus === 'syncing' ? 'animate-spin' : ''} />
                 {t('settings.syncNow')}
               </button>
               <button
                 onClick={() => setShowSupabaseForm(!showSupabaseForm)}
                 className="py-2 px-3 rounded-xl bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border)] text-xs font-bold text-[var(--text-main)] transition-colors"
               >
                 Supabase
               </button>
             </div>

             {showSupabaseForm && (
               <form onSubmit={handleSaveSupabase} className="pt-3 border-t border-[var(--border)] space-y-2.5 animate-fade-in">
                 <div className="flex items-center justify-between">
                   <span className="text-xs font-medium text-[var(--text-main)]">{t('settings.enableSupabase')}</span>
                   <button
                     type="button"
                     onClick={() => setSbEnabled(!sbEnabled)}
                     className={`w-10 h-5 rounded-full transition-colors relative border ${sbEnabled ? 'bg-emerald-500 border-emerald-600' : 'bg-[var(--bg-main)] border-[var(--border)]'}`}
                   >
                     <div className={`absolute top-0.5 left-0.5 w-3.5 h-3.5 rounded-full bg-white transition-transform ${sbEnabled ? 'translate-x-5' : 'translate-x-0'}`} />
                   </button>
                 </div>
                 <input
                   type="url"
                   value={sbUrl}
                   onChange={e => setSbUrl(e.target.value)}
                   placeholder="https://xxxxx.supabase.co"
                   className="w-full bg-[var(--bg-main)] border border-[var(--border)] rounded-xl px-3 py-2 text-xs font-mono text-[var(--text-main)] focus:border-violet-500 outline-none"
                 />
                 <input
                   type="password"
                   value={sbKey}
                   onChange={e => setSbKey(e.target.value)}
                   placeholder="Supabase Anon Public Key"
                   className="w-full bg-[var(--bg-main)] border border-[var(--border)] rounded-xl px-3 py-2 text-xs font-mono text-[var(--text-main)] focus:border-violet-500 outline-none"
                 />
                 <div className="flex gap-2">
                   <button
                     type="button"
                     onClick={handleCopySql}
                     className="px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border)] text-[11px] font-bold text-[var(--text-muted)] hover:text-[var(--text-main)] flex items-center gap-1"
                   >
                     <Copy size={12} /> {t('settings.copySql')}
                   </button>
                   <button
                     type="submit"
                     disabled={testingCloud}
                     className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors"
                   >
                     {testingCloud ? '...' : t('settings.testAndSave')}
                   </button>
                 </div>
               </form>
             )}
           </div>

           <div className="space-y-3">
             <h3 className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider mb-2 px-1">{t('settings.backupRestore')}</h3>
             <button onClick={handleExport} className="w-full p-4 rounded-2xl hover:bg-[var(--bg-input)] border border-transparent hover:border-[var(--border)] transition-all flex items-center justify-between text-[var(--text-main)] group bg-[var(--bg-card)] shadow-sm">
               <div className="flex items-center gap-3">
                 <Database size={20} className={exportStatus === 'success' ? "text-emerald-500" : "text-[var(--text-muted)]"} />
                 <span className="text-sm font-medium">{exportStatus === 'success' ? t('settings.exportSuccess') : t('settings.exportDb')}</span>
               </div>
               {exportStatus === 'success' ? <Check size={18} className="text-emerald-500 animate-scale-in" /> : <ChevronRight size={18} className="text-[var(--text-muted)] group-hover:translate-x-1 transition-transform" />}
            </button>
            <button onClick={handleImportClick} className="w-full p-4 rounded-2xl hover:bg-[var(--bg-input)] border border-transparent hover:border-[var(--border)] transition-all flex items-center justify-between text-[var(--text-main)] group bg-[var(--bg-card)] shadow-sm">
               <div className="flex items-center gap-3"><Upload size={20} className="text-[var(--text-muted)]" /><span className="text-sm font-medium">{t('settings.importDb')}</span></div>
               <ChevronRight size={18} className="text-[var(--text-muted)] group-hover:translate-x-1 transition-transform" />
            </button>
            <input type="file" ref={fileInputRef} className="hidden" accept=".sql" onChange={handleFileChange} />
            <p className="text-[10px] text-[var(--text-muted)] mt-2 px-2 text-center opacity-70">{t('settings.warning')}</p>
           </div>

           <div className="mt-8 pt-6 border-t border-[var(--border)]">
              <h3 className="text-xs font-bold text-rose-500 uppercase tracking-wider mb-4 px-1">{t('settings.dangerZone')}</h3>
              <button onClick={handleFactoryReset} className="w-full p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-500 hover:bg-rose-500 hover:text-white transition-all flex items-center justify-center gap-2 text-sm font-bold">
                  <Trash2 size={18} /> {t('settings.resetData')}
              </button>
           </div>
        </div>
      </div>
    </div>
  );
};

export default SettingsModal;
