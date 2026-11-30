import React, { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useStudy, useTimer } from '../context/StudyContext';
import { SoundType } from '../types';
import { SOUND_FILES, SOUND_COLORS, SOUND_PRESETS, SYNTH_SOUNDS, isSynthSound } from '../utils/soundConfig';
import {
  Volume2, VolumeX, X,
  Users, CloudRain, Building2, Moon, Trees,
  Bug, Bird, Disc, CloudDrizzle, Droplets,
  ShowerHead, Flame, Rocket, Waves, Zap,
  StopCircle, Loader2, SlidersHorizontal, Sparkles, AlertCircle,
  Radio, AudioLines, Brain, Activity, BookmarkPlus, Check, Timer
} from 'lucide-react';

const ICONS: Record<SoundType, React.ElementType> = {
  people: Users,
  rainWindow: CloudRain,
  city: Building2,
  night: Moon,
  forest: Trees,
  crickets: Bug,
  birds: Bird,
  brown: Disc,
  softRain: CloudDrizzle,
  underwater: Droplets,
  shower: ShowerHead,
  fire: Flame,
  space: Rocket,
  waves: Waves,
  electric: Zap,
  whiteNoise: Radio,
  pinkNoise: AudioLines,
  binauralAlpha: Brain,
  binauralBeta: Activity,
};

const AMBIENT_SOUNDS = (Object.keys(SOUND_FILES) as SoundType[]).filter(k => !isSynthSound(k));

export default function SoundScapes() {
  const {
    isSoundMenuOpen,
    setIsSoundMenuOpen,
    currentSound,
    isSoundPlaying,
    activeSounds,
    isMixMode,
    setIsMixMode,
    soundVolume,
    setSoundVolume,
    soundLoading,
    soundError,
    soundTimerDuration,
    setSoundTimerDuration,
    playSound,
    toggleSound,
    keepOnlySound,
    setLayerVolume,
    applySoundPreset,
    saveCustomSoundMix,
    deleteCustomSoundMix,
    stopAudio,
    isFocusSessionActive,
    settings,
    updateSettings,
    t
  } = useStudy();
  const { soundTimeLeft } = useTimer();

  const [savingMix, setSavingMix] = useState(false);
  const [mixName, setMixName] = useState('');

  const location = useLocation();
  const isStandaloneSession = location.pathname === '/session';
  const isIt = settings.language === 'it';

  // Return null when closed so hidden buttons cannot trap keyboard focus
  if (!isSoundMenuOpen) return null;

  const activeColor = SOUND_COLORS[currentSound] || '#60a5fa';
  const volumePercentage = Math.round(soundVolume * 100);
  const activeSoundKeys = Object.keys(activeSounds) as SoundType[];
  const ActiveIcon = ICONS[currentSound] || Volume2;
  const customMixes = settings.customSoundMixes || [];

  const formatTime = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`;

  const handleToggleMixMode = () => {
    if (isMixMode) {
      // Atomically disable Mix Mode while cleanly keeping only currentSound playing
      if (activeSoundKeys.length > 1) {
        keepOnlySound(currentSound);
      } else {
        setIsMixMode(false);
      }
    } else {
      setIsMixMode(true);
    }
  };

  const handleSaveCustomMix = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = mixName.trim();
    if (!trimmed) return;
    saveCustomSoundMix(trimmed);
    setMixName('');
    setSavingMix(false);
  };

  return (
    <>
      <div
        onClick={() => setIsSoundMenuOpen(false)}
        className="md:hidden fixed inset-0 z-[104] bg-black/45 backdrop-blur-[2px] animate-fade-in"
      />
      <div
        className={`fixed z-[105] inset-x-4 md:inset-x-auto md:w-[340px] transition-all duration-200 animate-scale-in ${
          isStandaloneSession
            ? 'bottom-[calc(1.5rem+env(safe-area-inset-bottom))] md:bottom-6 md:left-6'
            : isFocusSessionActive
            ? 'bottom-[calc(5rem+env(safe-area-inset-bottom))] md:bottom-auto md:top-20 md:right-6'
            : 'bottom-[calc(5rem+env(safe-area-inset-bottom))] md:bottom-6 md:left-68'
        }`}
      >
        <div className="bg-[var(--bg-card)]/95 backdrop-blur-xl border border-[var(--border)] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[82dvh]">
          {/* Header */}
          <div
            className="p-3.5 border-b border-[var(--border)] flex items-center justify-between gap-2 shrink-0"
            style={{ backgroundColor: isSoundPlaying ? `${activeColor}15` : '' }}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`p-2 rounded-lg transition-all shrink-0 ${isSoundPlaying ? 'animate-pulse' : ''}`}
                style={{ backgroundColor: `${activeColor}25`, color: activeColor }}
              >
                {soundLoading ? <Loader2 size={18} className="animate-spin" /> : <ActiveIcon size={18} />}
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-[var(--text-main)] truncate tracking-tight">
                  {activeSoundKeys.length > 1 && isSoundPlaying
                    ? `${t('sounds.mixActive')} (${activeSoundKeys.length})`
                    : t(`sounds.${currentSound}`)}
                </h3>
                <div className="flex items-center gap-2">
                  {soundLoading ? (
                    <span className="text-[10px] font-mono text-[var(--text-muted)]">{t('sounds.loading')}</span>
                  ) : soundTimerDuration && isSoundPlaying ? (
                    <span className="text-[10px] font-mono font-bold" style={{ color: activeColor }}>
                      ⏱ {formatTime(soundTimeLeft)}
                    </span>
                  ) : (
                    <span className="text-[10px] font-mono text-[var(--text-muted)]">
                      {isSoundPlaying ? t('focus.playing') : t('focus.muted')}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                onClick={handleToggleMixMode}
                className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-all flex items-center gap-1 ${
                  isMixMode
                    ? 'bg-violet-500/20 text-violet-400 border-violet-500/40'
                    : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border)] hover:text-[var(--text-main)]'
                }`}
                title={t('sounds.mixTooltip')}
              >
                <SlidersHorizontal size={11} />
                <span>{t('sounds.mix')}</span>
              </button>

              <button
                onClick={() => setIsSoundMenuOpen(false)}
                className="p-1.5 hover:bg-[var(--bg-hover)] rounded-full transition-colors text-[var(--text-muted)] hover:text-[var(--text-main)]"
                aria-label="Close sounds menu"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {/* Error banner */}
          {soundError && (
            <div className="px-3 py-2 bg-rose-500/10 border-b border-rose-500/20 text-rose-400 text-[11px] flex items-center gap-2 shrink-0">
              <AlertCircle size={13} className="shrink-0" />
              <span className="truncate">{t('sounds.error')}</span>
            </div>
          )}

          <div className="overflow-y-auto custom-scrollbar">
            {/* Presets + Custom Saved Mixes */}
            <div className="px-3 pt-2.5 pb-1.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <Sparkles size={12} className="text-violet-400 shrink-0 mr-0.5" />
              {SOUND_PRESETS.map(preset => (
                <button
                  key={preset.id}
                  onClick={() => applySoundPreset(preset.sounds)}
                  className="text-[10px] px-2 py-1 rounded-full bg-[var(--bg-input)] hover:bg-violet-500/15 hover:text-violet-400 border border-[var(--border)] hover:border-violet-500/30 text-[var(--text-muted)] whitespace-nowrap transition-colors font-medium shrink-0"
                >
                  {t(`sounds.presets.${preset.id}`)}
                </button>
              ))}
              {customMixes.map(mix => (
                <span
                  key={mix.id}
                  className="inline-flex items-center gap-1 text-[10px] pl-2 pr-1 py-0.5 rounded-full bg-violet-500/10 border border-violet-500/30 text-violet-700 dark:text-violet-300 whitespace-nowrap shrink-0"
                >
                  <button onClick={() => applySoundPreset(mix.sounds)} className="font-semibold hover:underline">
                    {mix.name}
                  </button>
                  <button
                    onClick={() => deleteCustomSoundMix(mix.id)}
                    className="p-0.5 rounded-full hover:bg-rose-500/20 hover:text-rose-400"
                    title={t('common.delete')}
                  >
                    <X size={10} />
                  </button>
                </span>
              ))}
            </div>

            {/* 0 KB Focus Synth Row (White/Pink Noise + Binaural Alpha/Beta) */}
            <div className="px-3 pt-1.5 pb-2 border-b border-[var(--border)]/60">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[9px] font-bold uppercase tracking-wider text-violet-400">
                  Focus Synth · 0 KB Offline
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {SYNTH_SOUNDS.map(key => {
                  const Icon = ICONS[key];
                  const isLayerOn = isSoundPlaying && activeSounds[key] !== undefined;
                  const isSelected = currentSound === key;
                  const soundCol = SOUND_COLORS[key];
                  return (
                    <button
                      key={key}
                      onClick={() => playSound(key)}
                      title={t(`sounds.${key}`)}
                      className={`flex flex-col items-center justify-center py-2 px-1 rounded-xl transition-all border gap-0.5 ${
                        isLayerOn || isSelected
                          ? 'shadow-sm'
                          : 'bg-[var(--bg-input)]/70 border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                      }`}
                      style={{
                        borderColor: isLayerOn ? soundCol : isSelected ? `${soundCol}66` : '',
                        backgroundColor: isLayerOn ? `${soundCol}20` : isSelected ? `${soundCol}0D` : '',
                        color: isLayerOn || isSelected ? soundCol : ''
                      }}
                    >
                      <Icon size={15} className={isLayerOn ? 'animate-pulse' : ''} />
                      <span className="text-[8.5px] leading-tight truncate w-full text-center font-medium">
                        {t(`sounds.${key}`)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Grid of 15 Ambient Loops */}
            <div className="p-3 grid grid-cols-5 gap-1.5 bg-[var(--bg-main)]/30">
              {AMBIENT_SOUNDS.map(key => {
                const Icon = ICONS[key];
                const isLayerOn = isSoundPlaying && activeSounds[key] !== undefined;
                const isSelected = currentSound === key;
                const isThisLoading = soundLoading === key;
                const soundCol = SOUND_COLORS[key];

                return (
                  <button
                    key={key}
                    onClick={() => playSound(key)}
                    title={t(`sounds.${key}`)}
                    className={`flex flex-col items-center justify-center h-13 rounded-xl transition-all border relative overflow-hidden gap-0.5 px-1 ${
                      isLayerOn || isSelected
                        ? 'shadow-sm'
                        : 'bg-[var(--bg-card)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)] hover:border-[var(--text-muted)]/40'
                    }`}
                    style={{
                      borderColor: isLayerOn ? soundCol : isSelected ? `${soundCol}66` : '',
                      backgroundColor: isLayerOn ? `${soundCol}20` : isSelected ? `${soundCol}0D` : '',
                      color: isLayerOn || isSelected ? soundCol : ''
                    }}
                  >
                    {isThisLoading ? (
                      <Loader2 size={16} className="animate-spin" />
                    ) : (
                      <Icon size={16} className={isLayerOn ? 'animate-pulse' : ''} />
                    )}
                    <span className="text-[8px] leading-tight truncate w-full text-center opacity-85">
                      {t(`sounds.${key}`)}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Active Mix Layer Sliders + Save Custom Mix */}
            {isMixMode && isSoundPlaying && activeSoundKeys.length > 0 && (
              <div className="px-3.5 py-2.5 bg-[var(--bg-main)]/40 border-t border-[var(--border)] space-y-2">
                <div className="space-y-1.5 max-h-28 overflow-y-auto custom-scrollbar">
                  {activeSoundKeys.map(key => {
                    const vol = activeSounds[key] ?? 0.7;
                    const col = SOUND_COLORS[key];
                    return (
                      <div key={key} className="flex items-center gap-2 text-[11px]">
                        <span className="w-24 truncate font-medium" style={{ color: col }}>
                          {t(`sounds.${key}`)}
                        </span>
                        <input
                          type="range"
                          min="0.05"
                          max="1"
                          step="0.05"
                          value={vol}
                          onChange={e => setLayerVolume(key, parseFloat(e.target.value))}
                          className="flex-1 h-1.5 rounded-full appearance-none cursor-pointer"
                          style={{
                            background: `linear-gradient(to right, ${col} ${Math.round(vol * 100)}%, var(--bg-input) ${Math.round(vol * 100)}%)`,
                            accentColor: col
                          }}
                        />
                        <button
                          onClick={() => playSound(key)}
                          className="text-[var(--text-muted)] hover:text-rose-400 p-0.5"
                          title={t('common.delete')}
                        >
                          <X size={12} />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {savingMix ? (
                  <form onSubmit={handleSaveCustomMix} className="flex items-center gap-1.5 pt-1">
                    <input
                      autoFocus
                      value={mixName}
                      onChange={e => setMixName(e.target.value)}
                      placeholder={isIt ? 'Nome del mix (es. Esame Fisica)...' : 'Mix name (e.g. Exam Flow)...'}
                      className="flex-1 bg-[var(--bg-input)] border border-violet-500/40 rounded-lg px-2.5 py-1 text-[11px] text-[var(--text-main)] outline-none"
                    />
                    <button type="submit" className="p-1.5 rounded-lg bg-violet-600 text-white hover:bg-violet-500">
                      <Check size={12} />
                    </button>
                    <button type="button" onClick={() => setSavingMix(false)} className="p-1.5 rounded-lg bg-[var(--bg-input)] text-[var(--text-muted)]">
                      <X size={12} />
                    </button>
                  </form>
                ) : (
                  <button
                    onClick={() => setSavingMix(true)}
                    className="w-full py-1.5 rounded-lg bg-violet-500/10 hover:bg-violet-500/20 border border-violet-500/25 text-violet-400 text-[10px] font-bold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <BookmarkPlus size={12} /> {isIt ? 'Salva come Mix Personalizzato' : 'Save as Custom Mix'}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Master Volume, Auto-Play Focus & Sleep Timer Controls */}
          <div className="p-3.5 space-y-2.5 bg-[var(--bg-card)] border-t border-[var(--border)] shrink-0">
            <div className="flex items-center gap-3">
              <button
                onClick={toggleSound}
                className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-all active:scale-90"
                style={{
                  backgroundColor: isSoundPlaying ? activeColor : 'var(--bg-input)',
                  color: isSoundPlaying ? 'white' : 'var(--text-main)',
                  boxShadow: isSoundPlaying ? `0 4px 15px ${activeColor}40` : ''
                }}
                title={isSoundPlaying ? t('focus.muted') : t('focus.playing')}
              >
                {isSoundPlaying ? <Volume2 size={17} /> : <VolumeX size={17} />}
              </button>

              <div className="flex-1 flex flex-col gap-1">
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.01"
                  value={soundVolume}
                  onChange={e => setSoundVolume(parseFloat(e.target.value))}
                  className="w-full h-2 rounded-full appearance-none cursor-pointer border border-[var(--border)]"
                  style={{
                    background: `linear-gradient(to right, ${activeColor} ${volumePercentage}%, var(--bg-input) ${volumePercentage}%)`,
                    accentColor: activeColor
                  }}
                  aria-label="Master volume"
                />
              </div>
              <span className="text-[10px] font-mono font-bold w-8 text-right" style={{ color: activeColor }}>
                {volumePercentage}%
              </span>
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              {[15, 30, 60].map(m => (
                <button
                  key={m}
                  onClick={() => setSoundTimerDuration(m === soundTimerDuration ? null : m)}
                  className="py-1.5 rounded-lg text-[10px] font-bold border transition-all"
                  style={{
                    backgroundColor: soundTimerDuration === m ? activeColor : 'var(--bg-input)',
                    borderColor: soundTimerDuration === m ? activeColor : 'var(--border)',
                    color: soundTimerDuration === m ? 'white' : 'var(--text-muted)'
                  }}
                >
                  {m}M
                </button>
              ))}
              <button
                onClick={() => setSoundTimerDuration(null)}
                disabled={soundTimerDuration === null}
                title={t('sounds.clearTimer')}
                className={`flex items-center justify-center rounded-lg transition-all border text-[10px] font-bold ${
                  soundTimerDuration !== null
                    ? 'bg-amber-500/20 text-amber-400 border-amber-500/40 hover:bg-amber-500/30'
                    : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border)] opacity-40'
                }`}
              >
                OFF
              </button>
              <button
                onClick={stopAudio}
                disabled={!isSoundPlaying}
                title={t('sounds.stopAll')}
                className={`flex items-center justify-center rounded-lg transition-all border ${
                  isSoundPlaying
                    ? 'bg-rose-500 text-white border-rose-600 shadow-md shadow-rose-500/20 hover:bg-rose-600'
                    : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border)] opacity-40'
                }`}
              >
                <StopCircle size={14} />
              </button>
            </div>

            <button
              onClick={() => updateSettings({ autoPlaySoundInFocus: !settings.autoPlaySoundInFocus })}
              className={`w-full py-1.5 px-2.5 rounded-lg text-[10px] font-semibold border flex items-center justify-between transition-colors ${
                settings.autoPlaySoundInFocus
                  ? 'bg-violet-500/15 border-violet-500/35 text-violet-700 dark:text-violet-300'
                  : 'bg-[var(--bg-input)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
            >
              <span className="flex items-center gap-1.5">
                <Timer size={12} /> {isIt ? 'Auto-play durante il Timer Focus' : 'Auto-play during Focus Timer'}
              </span>
              <span className="font-mono font-bold">{settings.autoPlaySoundInFocus ? 'ON' : 'OFF'}</span>
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
