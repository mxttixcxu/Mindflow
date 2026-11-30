import React, { useState, useRef, useEffect } from 'react';
import { useStudy } from '../context/StudyContext';
import { useAuth } from '../context/AuthContext';
import { useUI } from '../context/UIContext';
import { dbService } from '../services/DatabaseService';
import { getCloudConfig, saveCloudConfig, syncService, SUPABASE_SETUP_SQL } from '../services/SyncService';
import { playTimerChime } from '../utils/soundConfig';
import { sendAppNotification } from '../utils/notifications';
import { ACCENT_LIST, ACCENT_PALETTES } from '../utils/themeConfig';
import { idbClearAll } from '../utils/indexedDb';
import { AppTheme, FontScale, FontFamilyPref, GradingScale } from '../types';
import {
  X, Moon, Sun, Monitor, Sparkles, BookOpen, Timer, Minus, Plus, Check, Database,
  ChevronRight, User as UserIcon, Upload, Bell, Trash2, HardDrive, Zap, Volume2,
  Palette, Cloud, RefreshCw, Copy, Smartphone, AlertTriangle, Type, FileJson,
  GraduationCap, ShieldCheck, Keyboard
} from 'lucide-react';

const SettingsModal = () => {
  const {
    isSettingsOpen, setIsSettingsOpen, settings, updateSettings, t,
    importDatabase, exportJSON, importJSON, compressDatabase, getStorageUsage, getFullStorageQuota,
    syncStatus, syncBackend, syncLanUrls, syncServerOutdated, syncError, lastSyncedAt, syncNow
  } = useStudy();
  const { user, updateUserAvatar, updateUserName, updateUserStats } = useAuth();
  const { showToast, confirmDialog } = useUI();

  const isIt = settings.language === 'it';

  const [exportStatus, setExportStatus] = useState<'idle' | 'sql' | 'json'>('idle');
  const [compressStatus, setCompressStatus] = useState<'idle' | 'success'>('idle');
  const [nameSaved, setNameSaved] = useState(false);
  const [displayName, setDisplayName] = useState(user?.name || '');
  const [storageQuota, setStorageQuota] = useState<{ usedMB: number; quotaMB: number; localMB: number }>({
    usedMB: 0,
    quotaMB: 50,
    localMB: 0,
  });
  const [notifPerm, setNotifPerm] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );
  const [showSupabaseForm, setShowSupabaseForm] = useState(false);
  const [sbUrl, setSbUrl] = useState(() => getCloudConfig().url);
  const [sbKey, setSbKey] = useState(() => getCloudConfig().anonKey);
  const [sbEnabled, setSbEnabled] = useState(() => getCloudConfig().enabled);
  const [testingCloud, setTestingCloud] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const prevOpenRef = useRef(false);

  // Trigger open-only side effects on false -> true transition (eliminates 1Hz loop!)
  useEffect(() => {
    const justOpened = isSettingsOpen && !prevOpenRef.current;
    prevOpenRef.current = isSettingsOpen;

    if (!justOpened) return;

    const localMB = getStorageUsage();
    setStorageQuota(prev => ({ ...prev, localMB }));
    getFullStorageQuota().then(({ usedMB, quotaMB }) => {
      setStorageQuota({ usedMB: Math.max(usedMB, localMB), quotaMB: Math.max(50, quotaMB), localMB });
    }).catch(() => {});

    setDisplayName(user?.name || '');
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setNotifPerm(Notification.permission);
    }

    if (user) {
      const count = parseInt(localStorage.getItem(`settings_open_count_${user.id}`) || '0', 10) + 1;
      localStorage.setItem(`settings_open_count_${user.id}`, count.toString());
      if (count >= 10 && !user.badges.some(b => b.id === 'social_butterfly')) {
        updateUserStats(20, ['social_butterfly']);
      }
    }
  }, [isSettingsOpen]);

  if (!isSettingsOpen) return null;

  const handleSaveName = (e: React.FormEvent) => {
    e.preventDefault();
    if (displayName.trim() && displayName.trim() !== user?.name) {
      updateUserName(displayName.trim());
      setNameSaved(true);
      setTimeout(() => setNameSaved(false), 2000);
    }
  };

  const handleExportJSON = () => {
    if (!user) return;
    try {
      const jsonContent = exportJSON();
      const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `mindflow_backup_${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setExportStatus('json');
      showToast(isIt ? 'Backup JSON completo esportato!' : 'Full lossless JSON backup exported!', 'success');
      if (!user.badges.some(b => b.id === 'data_hoarder')) {
        updateUserStats(50, ['data_hoarder']);
      }
      setTimeout(() => setExportStatus('idle'), 3000);
    } catch {
      showToast(isIt ? 'Esportazione JSON fallita.' : 'JSON export failed.', 'error');
    }
  };

  const handleExportSQL = () => {
    if (!user) return;
    try {
      const sqlContent = dbService.exportToSQL();
      const blob = new Blob([sqlContent], { type: 'application/sql;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `mindflow_full_backup_${new Date().toISOString().split('T')[0]}.sql`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setExportStatus('sql');
      showToast(t('settings.exportSuccess'), 'success');
      if (!user.badges.some(b => b.id === 'data_hoarder')) {
        updateUserStats(50, ['data_hoarder']);
      }
      setTimeout(() => setExportStatus('idle'), 3000);
    } catch {
      showToast(isIt ? 'Esportazione SQL fallita.' : 'SQL export failed.', 'error');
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
      const res = compressDatabase();
      if (res.ok) {
        setCompressStatus('success');
        const localMB = getStorageUsage();
        const full = await getFullStorageQuota();
        setStorageQuota({ usedMB: Math.max(full.usedMB, localMB), quotaMB: Math.max(50, full.quotaMB), localMB });
        showToast(
          res.removedItems > 0
            ? (isIt ? `Database ottimizzato: ${res.removedItems} elementi vecchi rimossi!` : `Database optimized: ${res.removedItems} old items pruned!`)
            : (isIt ? 'Database già compatto e ottimizzato!' : 'Database already compact!'),
          'success'
        );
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
      const savedCloud = localStorage.getItem('mindflow_supabase_cloud_v1');
      localStorage.clear();
      if (savedCloud) {
        localStorage.setItem('mindflow_supabase_cloud_v1', savedCloud);
      }
      await idbClearAll();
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
      const content = event.target?.result as string;
      if (!content) return;
      const isJson = file.name.toLowerCase().endsWith('.json') || content.trim().startsWith('{');
      const success = isJson ? importJSON(content) : importDatabase(content);
      if (success) {
        showToast(isIt ? 'Backup ripristinato con successo!' : 'Backup restored successfully!', 'success');
        if (user && !user.badges.some(b => b.id === 'early_adopter')) {
          updateUserStats(50, ['early_adopter']);
        }
      } else {
        showToast(isIt ? 'File di backup non valido o corrotto.' : 'Invalid or corrupted backup file.', 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleRequestNotificationPermission = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      showToast(isIt ? 'Notifiche browser non supportate su questo dispositivo.' : 'Browser notifications are not supported here.', 'warning');
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setNotifPerm(result);
      if (result === 'granted') {
        updateSettings({ notifications: true });
        showToast(isIt ? 'Permesso notifiche concesso!' : 'Notification permission granted!', 'success');
        void sendAppNotification('MindFlow', {
          body: isIt ? 'Notifiche attive per Timer e Flashcard!' : 'Notifications active for Timer & Flashcards!',
          icon: '/icons/icon-192.png',
        });
      } else if (result === 'denied') {
        updateSettings({ notifications: false });
        showToast(
          isIt ? 'Notifiche bloccate dal browser. Sbloccale dalle impostazioni del sito.' : 'Notifications blocked. Unblock them in browser site settings.',
          'warning'
        );
      }
    } catch {
      showToast(isIt ? 'Impossibile richiedere il permesso.' : 'Could not request permission.', 'error');
    }
  };

  const handleTogglePushNotifications = async () => {
    if (!settings.notifications) {
      if (notifPerm === 'default') {
        await handleRequestNotificationPermission();
        return;
      }
      if (notifPerm === 'denied') {
        showToast(
          isIt ? 'Permesso bloccato dal browser. Riattivalo nelle impostazioni del browser.' : 'Permission denied in browser settings.',
          'warning'
        );
        return;
      }
      updateSettings({ notifications: true });
    } else {
      updateSettings({ notifications: false });
    }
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
    showToast(ok ? t('settings.syncSuccess') : (syncError || t('settings.syncFailed')), ok ? 'success' : 'error');
  };

  const adjustTime = (key: 'focusDuration' | 'shortBreakDuration' | 'longBreakDuration', amount: number) => {
    const defaults = { focusDuration: 25, shortBreakDuration: 5, longBreakDuration: 15 };
    const currentValue = settings[key] !== undefined ? settings[key] : defaults[key];
    const next = Math.max(1, Math.min(180, currentValue + amount));
    updateSettings({ [key]: next });
  };

  const setDirectTime = (key: 'focusDuration' | 'shortBreakDuration' | 'longBreakDuration', raw: string) => {
    const num = parseInt(raw, 10);
    if (isNaN(num)) return;
    updateSettings({ [key]: Math.max(1, Math.min(180, num)) });
  };

  const AVATARS = [
    '🧙', '🧝', '🧛', '🧟', '🧚', '🧞', '🦸', '🦹', '🤴', '👸', '🕵️', '👷', '👮', '👨‍🚀', '👩‍🔬', '👨‍🎤', '🥷',
    '🦊', '🦉', '🦁', '🐯', '🐼', '🐨', '🐺', '🦅', '🦄', '🐲', '🦖', '🦈', '🦍', '🐙', '🐈‍⬛', '🐸', '🐢', '🐍', '🐬', '🦋', '🐝',
    '🤖', '👾', '👽', '💀', '👻', '💻', '🖥️', '💾', '📼', '📷', '🔋', '📡', '🔬', '🧬', '🔭', '🪐', '🚀', '🛸',
    '🎓', '👑', '🎩', '🎒', '👓', '🎨', '🎬', '🎤', '🎧', '🎮', '🎲', '🧩', '🎯', '🎳', '🏆', '⚽', '🏀', '🏈', '⚾', '🎾'
  ];

  const THEMES: { id: AppTheme; label: string; icon: React.ReactNode }[] = [
    { id: 'dark', label: 'Dark', icon: <Moon size={15} className="text-violet-400" /> },
    { id: 'light', label: 'Light', icon: <Sun size={15} className="text-amber-500" /> },
    { id: 'system', label: isIt ? 'Auto' : 'System', icon: <Monitor size={15} className="text-blue-400" /> },
    { id: 'oled', label: 'OLED', icon: <Sparkles size={15} className="text-zinc-300" /> },
    { id: 'sepia', label: isIt ? 'Seppia' : 'Sepia', icon: <BookOpen size={15} className="text-amber-600" /> },
  ];

  const storagePct = Math.min(100, (storageQuota.usedMB / Math.max(1, storageQuota.quotaMB)) * 100);

  return (
    <div
      onClick={() => setIsSettingsOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-label={t('settings.title')}
      className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in p-0 sm:p-4"
    >
      <div onClick={(e) => e.stopPropagation()} className="bg-[var(--bg-card)] w-full max-w-lg rounded-t-3xl sm:rounded-3xl border-t sm:border border-[var(--border)] shadow-2xl overflow-hidden transition-colors duration-300 max-h-[90dvh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 sm:p-6 border-b border-[var(--border)] shrink-0 bg-[var(--bg-main)]/50 backdrop-blur-md">
          <h2 className="text-lg sm:text-xl font-bold text-[var(--text-main)] tracking-wide">{t('settings.title')}</h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setIsSettingsOpen(false);
                window.dispatchEvent(new CustomEvent('mindflow-open-shortcuts'));
              }}
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] border border-[var(--border)] text-[11px] font-mono text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
              title={isIt ? 'Scorciatoie da tastiera (?)' : 'Keyboard Shortcuts (?)'}
            >
              <Keyboard size={13} />
              <span>?</span>
            </button>
            <button
              onClick={() => setIsSettingsOpen(false)}
              className="text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors bg-[var(--bg-input)] p-2 rounded-full"
              aria-label={t('common.close')}
            >
              <X size={20} />
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] overflow-y-auto custom-scrollbar space-y-5 sm:space-y-6">

          {/* Storage Indicator (IndexedDB Unlimited + Local Cache) */}
          <div className="bg-[var(--bg-input)] p-4 rounded-2xl border border-[var(--border)]">
            <div className="flex items-center justify-between mb-1.5">
              <div className="flex items-center gap-2 text-[var(--text-muted)] font-bold text-xs uppercase tracking-wider">
                <HardDrive size={14} /> {t('settings.storageUsage')} (IndexedDB)
              </div>
              <span className="text-xs font-mono font-bold text-[var(--text-main)]">
                {storageQuota.usedMB.toFixed(2)} MB / {storageQuota.quotaMB} MB
              </span>
            </div>
            <div className="w-full h-2 bg-[var(--bg-main)] rounded-full overflow-hidden mb-2">
              <div
                className={`h-full transition-all duration-500 ${storagePct > 80 ? 'bg-rose-500' : 'bg-emerald-500'}`}
                style={{ width: `${Math.max(2, storagePct)}%` }}
              />
            </div>
            <p className="text-[10px] text-[var(--text-muted)] mb-3">
              {isIt
                ? `Archivio primario su IndexedDB (nessun limite 5 MB). Cache veloce: ${storageQuota.localMB} MB.`
                : `Primary storage on IndexedDB (no 5 MB limit). Fast cache: ${storageQuota.localMB} MB.`}
            </p>
            <button onClick={handleCompress} className="w-full py-2 bg-violet-500/10 hover:bg-violet-500/20 text-violet-500 border border-violet-500/30 rounded-lg text-xs font-bold flex items-center justify-center gap-2 transition-colors">
              {compressStatus === 'success' ? <Check size={14} /> : <Zap size={14} />}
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

            <div className="grid grid-cols-6 sm:grid-cols-8 gap-2 max-h-[140px] overflow-y-auto custom-scrollbar p-1">
              {AVATARS.map(emoji => (
                <button key={emoji} onClick={() => updateUserAvatar(emoji)} className={`w-10 h-10 flex items-center justify-center rounded-lg text-lg transition-all ${user?.avatar === emoji ? 'bg-violet-500/20 border border-violet-500 shadow-sm scale-110' : 'bg-[var(--bg-main)] border border-[var(--border)] hover:bg-[var(--bg-hover)]'}`}>{emoji}</button>
              ))}
            </div>
          </div>

          {/* 5-Theme Picker + Language */}
          <div className="bg-[var(--bg-input)] p-4 rounded-2xl border border-[var(--border)] space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider">{t('settings.theme')}</span>
              <div className="flex bg-[var(--bg-main)] p-1 rounded-lg border border-[var(--border)]">
                <button onClick={() => updateSettings({ language: 'en' })} className={`px-2.5 py-1 rounded-md text-xs font-bold transition-all ${settings.language === 'en' ? 'bg-[var(--bg-card)] shadow-sm text-[var(--text-main)]' : 'text-[var(--text-muted)]'}`}>EN</button>
                <button onClick={() => updateSettings({ language: 'it' })} className={`px-2.5 py-1 rounded-md text-xs font-bold transition-all ${settings.language === 'it' ? 'bg-[var(--bg-card)] shadow-sm text-[var(--text-main)]' : 'text-[var(--text-muted)]'}`}>IT</button>
              </div>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {THEMES.map(th => {
                const active = settings.theme === th.id;
                return (
                  <button
                    key={th.id}
                    onClick={() => updateSettings({ theme: th.id })}
                    className={`flex flex-col items-center gap-1 py-2.5 px-1 rounded-xl border text-[10px] font-bold transition-all ${
                      active
                        ? 'bg-[var(--bg-card)] border-violet-500 text-[var(--text-main)] shadow-sm'
                        : 'bg-[var(--bg-main)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    }`}
                  >
                    {th.icon}
                    <span>{th.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Visual Comfort & Typography */}
          <div className="bg-[var(--bg-input)] p-4 rounded-2xl border border-[var(--border)] space-y-3">
            <span className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider flex items-center gap-2">
              <Type size={14} className="text-violet-500" /> {isIt ? 'Comfort Visivo & Tipografia' : 'Visual Comfort & Typography'}
            </span>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="text-[10px] text-[var(--text-muted)] block mb-1.5">{isIt ? 'Dimensione testo' : 'Text Size'}</span>
                <div className="flex bg-[var(--bg-main)] p-1 rounded-xl border border-[var(--border)]">
                  {(['compact', 'normal', 'large'] as FontScale[]).map(sz => (
                    <button
                      key={sz}
                      onClick={() => updateSettings({ fontScale: sz })}
                      className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold transition-all ${(settings.fontScale || 'normal') === sz ? 'bg-[var(--bg-card)] text-[var(--text-main)] shadow-sm' : 'text-[var(--text-muted)]'}`}
                    >
                      {sz === 'compact' ? 'A-' : sz === 'large' ? 'A+' : 'A'}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <span className="text-[10px] text-[var(--text-muted)] block mb-1.5">{isIt ? 'Font lettura' : 'Reading Font'}</span>
                <div className="flex bg-[var(--bg-main)] p-1 rounded-xl border border-[var(--border)]">
                  {([
                    { id: 'default', label: 'Inter' },
                    { id: 'hyperlegible', label: 'Hyperlegible' }
                  ] as { id: FontFamilyPref; label: string }[]).map(f => (
                    <button
                      key={f.id}
                      onClick={() => updateSettings({ fontFamily: f.id })}
                      className={`flex-1 py-1.5 rounded-lg text-[10px] font-bold transition-all ${(settings.fontFamily || 'default') === f.id ? 'bg-[var(--bg-card)] text-[var(--text-main)] shadow-sm' : 'text-[var(--text-muted)]'}`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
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

          {/* Notifications & Sound Alerts Manager */}
          <div className="bg-[var(--bg-input)] p-4 rounded-2xl border border-[var(--border)] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider flex items-center gap-2">
                <Bell size={14} className="text-amber-500" /> {t('settings.notifications')}
              </span>
              <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                notifPerm === 'granted'
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
                  : notifPerm === 'denied'
                  ? 'bg-rose-500/10 text-rose-400 border-rose-500/25'
                  : 'bg-[var(--bg-main)] text-[var(--text-muted)] border-[var(--border)]'
              }`}>
                {notifPerm === 'granted'
                  ? (isIt ? 'Permesso OK' : 'Allowed')
                  : notifPerm === 'denied'
                  ? (isIt ? 'Bloccate' : 'Blocked')
                  : notifPerm === 'unsupported'
                  ? 'N/A'
                  : (isIt ? 'Non richiesto' : 'Not requested')}
              </span>
            </div>

            {/* Timer Chime (audio only) */}
            <div className="flex items-center justify-between py-1">
              <span className="text-xs font-medium text-[var(--text-main)]">{isIt ? 'Suono campana Timer' : 'Timer Bell Chime'}</span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => playTimerChime('focus')}
                  className="px-2 py-1 rounded-lg bg-[var(--bg-main)] border border-[var(--border)] hover:border-violet-500/40 text-[10px] text-[var(--text-muted)] hover:text-[var(--text-main)] flex items-center gap-1"
                >
                  <Volume2 size={11} /> {t('settings.testSound')}
                </button>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.timerChimeEnabled !== false}
                  aria-label={isIt ? 'Suono campana Timer' : 'Timer Bell Chime'}
                  onClick={() => updateSettings({ timerChimeEnabled: !(settings.timerChimeEnabled !== false) })}
                  className={`w-11 h-5.5 rounded-full transition-colors relative border ${settings.timerChimeEnabled !== false ? 'bg-emerald-500 border-emerald-600' : 'bg-zinc-400/40 dark:bg-zinc-700/70 border-[var(--border)]'}`}
                >
                  <div className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform duration-300 shadow-sm ${settings.timerChimeEnabled !== false ? 'translate-x-5' : 'translate-x-0'}`} />
                </button>
              </div>
            </div>

            {/* Browser Push Notifications */}
            <div className="flex items-center justify-between py-1 border-t border-[var(--border)]/60 pt-2.5">
              <div className="min-w-0 pr-2">
                <span className="text-xs font-medium text-[var(--text-main)] block">{isIt ? 'Notifiche Push Browser' : 'Browser Push Alerts'}</span>
                {notifPerm === 'default' && (
                  <button
                    onClick={handleRequestNotificationPermission}
                    className="mt-1 text-[10px] font-bold text-violet-400 hover:underline flex items-center gap-1"
                  >
                    <ShieldCheck size={11} /> {isIt ? 'Richiedi permesso al browser' : 'Request browser permission'}
                  </button>
                )}
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(settings.notifications && notifPerm === 'granted')}
                aria-label={isIt ? 'Notifiche Push Browser' : 'Browser Push Alerts'}
                onClick={handleTogglePushNotifications}
                className={`w-11 h-5.5 rounded-full transition-colors relative border shrink-0 ${settings.notifications && notifPerm === 'granted' ? 'bg-emerald-500 border-emerald-600' : 'bg-zinc-400/40 dark:bg-zinc-700/70 border-[var(--border)]'}`}
              >
                <div className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform duration-300 shadow-sm ${settings.notifications && notifPerm === 'granted' ? 'translate-x-5' : 'translate-x-0'}`} />
              </button>
            </div>

            {/* Daily Flashcard Reminder */}
            <div className="flex items-center justify-between py-1 border-t border-[var(--border)]/60 pt-2.5">
              <span className="text-xs font-medium text-[var(--text-main)]">{isIt ? 'Promemoria giornaliero Flashcard scadute' : 'Daily Due Flashcards Reminder'}</span>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(settings.dailyFlashcardReminder)}
                aria-label={isIt ? 'Promemoria giornaliero Flashcard scadute' : 'Daily Due Flashcards Reminder'}
                onClick={() => updateSettings({ dailyFlashcardReminder: !settings.dailyFlashcardReminder })}
                className={`w-11 h-5.5 rounded-full transition-colors relative border shrink-0 ${settings.dailyFlashcardReminder ? 'bg-emerald-500 border-emerald-600' : 'bg-zinc-400/40 dark:bg-zinc-700/70 border-[var(--border)]'}`}
              >
                <div className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform duration-300 shadow-sm ${settings.dailyFlashcardReminder ? 'translate-x-5' : 'translate-x-0'}`} />
              </button>
            </div>
          </div>

          {/* Timer Pro Config */}
          <div className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h3 className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider">{t('settings.timerConfig')}</h3>
              <div className="flex gap-1">
                {[
                  { label: '25/5', f: 25, s: 5, l: 15 },
                  { label: '50/10', f: 50, s: 10, l: 20 },
                  { label: '90/20', f: 90, s: 20, l: 30 },
                ].map(p => (
                  <button
                    key={p.label}
                    onClick={() => updateSettings({ focusDuration: p.f, shortBreakDuration: p.s, longBreakDuration: p.l })}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold border transition-colors ${
                      settings.focusDuration === p.f && settings.shortBreakDuration === p.s
                        ? 'bg-violet-600 text-white border-violet-600'
                        : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border)] hover:text-[var(--text-main)]'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2.5">
              {[
                { key: 'focusDuration', label: t('settings.focusDur'), color: 'text-violet-500', default: 25 },
                { key: 'shortBreakDuration', label: t('settings.shortBrk'), color: 'text-emerald-500', default: 5 },
                { key: 'longBreakDuration', label: t('settings.longBrk'), color: 'text-blue-500', default: 15 },
              ].map((item) => {
                const val = settings[item.key as keyof typeof settings];
                const displayVal = (val !== undefined && val !== null) ? Number(val) : item.default;
                return (
                  <div key={item.key} className="flex items-center justify-between p-3.5 bg-[var(--bg-input)] rounded-2xl border border-[var(--border)]">
                    <div className="flex items-center gap-3">
                      <Timer size={17} className={item.color} />
                      <span className="text-xs sm:text-sm font-medium text-[var(--text-main)]">{item.label}</span>
                    </div>
                    <div className="flex items-center gap-1.5 bg-[var(--bg-main)] rounded-xl p-1 border border-[var(--border)]">
                      <button onClick={() => adjustTime(item.key as any, -1)} className="w-7 h-7 flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-card)] rounded-lg transition-colors"><Minus size={13} /></button>
                      <input
                        type="number"
                        min={1}
                        max={180}
                        value={displayVal}
                        onChange={(e) => setDirectTime(item.key as any, e.target.value)}
                        className="w-11 text-center font-mono font-bold text-sm text-[var(--text-main)] bg-transparent outline-none"
                      />
                      <button onClick={() => adjustTime(item.key as any, 1)} className="w-7 h-7 flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-card)] rounded-lg transition-colors"><Plus size={13} /></button>
                    </div>
                  </div>
                );
              })}

              <div className="bg-[var(--bg-input)] p-3.5 rounded-2xl border border-[var(--border)] space-y-2.5">
                {[
                  { key: 'autoStartBreak' as const, label: isIt ? 'Avvia automaticamente la pausa a fine Focus' : 'Auto-start break when Focus ends' },
                  { key: 'autoStartFocus' as const, label: isIt ? 'Avvia automaticamente il Focus a fine pausa' : 'Auto-start Focus when break ends' },
                  { key: 'autoPlaySoundInFocus' as const, label: isIt ? 'Avvia/pausa SoundScapes automaticamente col Timer' : 'Auto-play/pause SoundScapes with Timer' },
                ].map(opt => (
                  <div key={opt.key} className="flex items-center justify-between gap-2">
                    <span className="text-xs text-[var(--text-main)]">{opt.label}</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(settings[opt.key])}
                      aria-label={opt.label}
                      onClick={() => updateSettings({ [opt.key]: !settings[opt.key] })}
                      className={`w-10 h-5 rounded-full transition-colors relative border shrink-0 ${settings[opt.key] ? 'bg-violet-600 border-violet-500' : 'bg-zinc-400/40 dark:bg-zinc-700/70 border-[var(--border)]'}`}
                    >
                      <div className={`absolute top-0.5 left-0.5 w-3.5 h-3.5 rounded-full bg-white transition-transform ${settings[opt.key] ? 'translate-x-5' : 'translate-x-0'}`} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Academic & FSRS-5 Preferences */}
          <div className="bg-[var(--bg-input)] p-4 rounded-2xl border border-[var(--border)] space-y-4">
            <span className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider flex items-center gap-2">
              <GraduationCap size={14} className="text-emerald-500" /> {isIt ? 'Preferenze Studio & FSRS-5' : 'Study & FSRS-5 Preferences'}
            </span>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="text-[var(--text-main)] font-medium">{isIt ? 'Target Ritenzione FSRS-5' : 'FSRS-5 Target Retention'}</span>
                <span className="font-mono font-bold text-violet-400">{Math.round((settings.targetRetention ?? 0.90) * 100)}%</span>
              </div>
              <input
                type="range"
                min={80}
                max={95}
                step={1}
                value={Math.round((settings.targetRetention ?? 0.90) * 100)}
                onChange={e => updateSettings({ targetRetention: Number(e.target.value) / 100 })}
                className="w-full accent-violet-500 cursor-pointer"
              />
              <div className="flex justify-between text-[10px] text-[var(--text-muted)] font-mono">
                <span>80% ({isIt ? 'meno carte' : 'fewer cards'})</span>
                <span>90% (std)</span>
                <span>95% ({isIt ? 'esame tosto' : 'exam crunch'})</span>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[var(--border)]/60">
              <span className="text-xs font-medium text-[var(--text-main)]">{isIt ? 'Scala Voti Statistiche' : 'Grade Display Scale'}</span>
              <div className="flex bg-[var(--bg-main)] p-1 rounded-xl border border-[var(--border)]">
                {(['30', '100', '4'] as GradingScale[]).map(sc => (
                  <button
                    key={sc}
                    onClick={() => updateSettings({ gradingScale: sc })}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold transition-all ${(settings.gradingScale || '30') === sc ? 'bg-[var(--bg-card)] text-[var(--text-main)] shadow-sm' : 'text-[var(--text-muted)]'}`}
                  >
                    {sc === '4' ? '4.0' : `/${sc}`}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Multi-Device & Cloud Sync */}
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

            {syncStatus === 'error' && syncError && (
              <div className="flex items-start gap-2 p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-[11px] leading-snug">
                <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                <span>{syncError}</span>
              </div>
            )}

            {syncServerOutdated && (
              <div className="flex items-start gap-2 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 text-[11px] leading-snug">
                <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                <span>
                  {isIt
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
                      {isIt ? 'Indirizzo iPhone / Telefono (stesso Wi-Fi)' : 'Phone URL (same Wi-Fi)'}
                    </span>
                    <span className="block text-xs font-mono text-[var(--text-main)] truncate">{syncLanUrls[0]}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(syncLanUrls[0]).then(() => {
                      showToast(isIt ? 'Link Wi-Fi copiato!' : 'Wi-Fi URL copied!', 'success');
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
                    role="switch"
                    aria-checked={sbEnabled}
                    aria-label={t('settings.enableSupabase')}
                    onClick={() => setSbEnabled(!sbEnabled)}
                    className={`w-10 h-5 rounded-full transition-colors relative border ${sbEnabled ? 'bg-emerald-500 border-emerald-600' : 'bg-zinc-400/40 dark:bg-zinc-700/70 border-[var(--border)]'}`}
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

          {/* Backup & Restore (JSON Lossless + SQL) */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider mb-1 px-1">{t('settings.backupRestore')}</h3>
            <button onClick={handleExportJSON} className="w-full p-3.5 rounded-2xl hover:bg-[var(--bg-input)] border border-violet-500/25 transition-all flex items-center justify-between text-[var(--text-main)] group bg-violet-500/5 shadow-sm">
              <div className="flex items-center gap-3">
                <FileJson size={19} className={exportStatus === 'json' ? 'text-emerald-500' : 'text-violet-400'} />
                <div className="text-left">
                  <span className="text-sm font-semibold block">{exportStatus === 'json' ? t('settings.exportSuccess') : (isIt ? 'Esporta Backup JSON (Completo)' : 'Export JSON Backup (Lossless)')}</span>
                  <span className="text-[10px] text-[var(--text-muted)]">{isIt ? 'Include FSRS-5, Vault, Quiz, Calibrazione e Impostazioni' : 'Includes FSRS-5, Vault, Quizzes, Calibration & Settings'}</span>
                </div>
              </div>
              {exportStatus === 'json' ? <Check size={18} className="text-emerald-500" /> : <ChevronRight size={18} className="text-[var(--text-muted)] group-hover:translate-x-1 transition-transform" />}
            </button>
            <button onClick={handleExportSQL} className="w-full p-3.5 rounded-2xl hover:bg-[var(--bg-input)] border border-[var(--border)] transition-all flex items-center justify-between text-[var(--text-main)] group bg-[var(--bg-card)] shadow-sm">
              <div className="flex items-center gap-3">
                <Database size={18} className={exportStatus === 'sql' ? 'text-emerald-500' : 'text-[var(--text-muted)]'} />
                <span className="text-sm font-medium">{exportStatus === 'sql' ? t('settings.exportSuccess') : t('settings.exportDb')}</span>
              </div>
              {exportStatus === 'sql' ? <Check size={18} className="text-emerald-500" /> : <ChevronRight size={18} className="text-[var(--text-muted)] group-hover:translate-x-1 transition-transform" />}
            </button>
            <button onClick={handleImportClick} className="w-full p-3.5 rounded-2xl hover:bg-[var(--bg-input)] border border-[var(--border)] transition-all flex items-center justify-between text-[var(--text-main)] group bg-[var(--bg-card)] shadow-sm">
              <div className="flex items-center gap-3">
                <Upload size={18} className="text-[var(--text-muted)]" />
                <span className="text-sm font-medium">{isIt ? 'Importa Backup (.json / .sql)' : 'Import Backup (.json / .sql)'}</span>
              </div>
              <ChevronRight size={18} className="text-[var(--text-muted)] group-hover:translate-x-1 transition-transform" />
            </button>
            <input type="file" ref={fileInputRef} className="hidden" accept=".json,.sql" onChange={handleFileChange} />
            <p className="text-[10px] text-[var(--text-muted)] mt-1 px-2 text-center opacity-70">{t('settings.warning')}</p>
          </div>

          <div className="mt-6 pt-5 border-t border-[var(--border)]">
            <h3 className="text-xs font-bold text-rose-500 uppercase tracking-wider mb-3 px-1">{t('settings.dangerZone')}</h3>
            <button onClick={handleFactoryReset} className="w-full p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-500 hover:bg-rose-500 hover:text-white transition-all flex items-center justify-center gap-2 text-sm font-bold">
              <Trash2 size={17} /> {t('settings.resetData')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SettingsModal;
