import { SoundType } from '../types';

export const SYNTH_SOUNDS: SoundType[] = ['whiteNoise', 'pinkNoise', 'binauralAlpha', 'binauralBeta'];

export function isSynthSound(sound: SoundType): boolean {
  return SYNTH_SOUNDS.includes(sound);
}

export const SOUND_FILES: Record<SoundType, string> = {
  rainWindow: '/Sounds/Rain%20hitting%20window.m4a',
  softRain: '/Sounds/Soft%20rain.m4a',
  fire: '/Sounds/Fire.m4a',
  waves: '/Sounds/Waves.m4a',
  forest: '/Sounds/Forest.m4a',
  night: '/Sounds/Nighty%20Forest.m4a',
  birds: '/Sounds/Birds.m4a',
  crickets: '/Sounds/Summer%20crickets.m4a',
  brown: '/Sounds/Brown%20Noise.m4a',
  space: '/Sounds/Space.m4a',
  underwater: '/Sounds/Underwater.m4a',
  shower: '/Sounds/Shower.m4a',
  city: '/Sounds/City.m4a',
  people: '/Sounds/People%20talking.m4a',
  electric: '/Sounds/Eletric%20Sound.m4a',
  // 0 KB synthesized Web Audio tracks
  whiteNoise: '',
  pinkNoise: '',
  binauralAlpha: '',
  binauralBeta: '',
};

export const SOUND_COLORS: Record<SoundType, string> = {
  people: '#fbbf24',
  rainWindow: '#60a5fa',
  city: '#94a3b8',
  night: '#818cf8',
  forest: '#4ade80',
  crickets: '#a3e635',
  birds: '#f472b6',
  brown: '#a8a29e',
  softRain: '#38bdf8',
  underwater: '#2dd4bf',
  shower: '#0ea5e9',
  fire: '#fb7185',
  space: '#c084fc',
  waves: '#22d3ee',
  electric: '#f59e0b',
  whiteNoise: '#64748b',
  pinkNoise: '#f472b6',
  binauralAlpha: '#8b5cf6',
  binauralBeta: '#06b6d4',
};

export const SOUND_GAIN: Partial<Record<SoundType, number>> = {
  waves: 1.25,
  shower: 0.35,
  electric: 0.45,
  whiteNoise: 0.22,
  pinkNoise: 0.32,
  binauralAlpha: 0.24,
  binauralBeta: 0.22,
};

export const SOUND_PRESETS: { id: string; sounds: Partial<Record<SoundType, number>> }[] = [
  { id: 'cozyRain', sounds: { rainWindow: 0.75, fire: 0.55 } },
  { id: 'deepForest', sounds: { forest: 0.7, birds: 0.45 } },
  { id: 'nightFocus', sounds: { night: 0.65, crickets: 0.4, pinkNoise: 0.35 } },
  { id: 'oceanStudy', sounds: { waves: 0.8, softRain: 0.4 } },
  { id: 'deepAlpha', sounds: { binauralAlpha: 0.7, softRain: 0.45 } },
];

export function getAdjustedVolume(baseVol: number, sound: SoundType, layerVol = 1): number {
  const gain = SOUND_GAIN[sound] ?? 1;
  return Math.max(0, Math.min(1, baseVol * layerVol * gain));
}

let sharedAudioCtx: AudioContext | null = null;

export function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedAudioCtx) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
  }
  if (sharedAudioCtx && sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function playTimerChime(type: 'focus' | 'break' = 'focus'): void {
  const ctx = getSharedAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const masterGain = ctx.createGain();
    masterGain.connect(ctx.destination);
    masterGain.gain.setValueAtTime(0.22, now);

    if (type === 'focus') {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.11);
        gain.connect(masterGain);
        gain.gain.setValueAtTime(0.0001, now + i * 0.11);
        gain.gain.linearRampToValueAtTime(0.32, now + i * 0.11 + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + i * 0.11 + 0.85);
        osc.connect(gain);
        osc.start(now + i * 0.11);
        osc.stop(now + i * 0.11 + 0.9);
      });
    } else {
      const notes = [880, 659.25];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.22);
        gain.connect(masterGain);
        gain.gain.setValueAtTime(0.0001, now + i * 0.22);
        gain.gain.linearRampToValueAtTime(0.25, now + i * 0.22 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + i * 0.22 + 0.4);
        osc.connect(gain);
        osc.start(now + i * 0.22);
        osc.stop(now + i * 0.22 + 0.45);
      });
    }
  } catch {
    // Ignore audio context autoplay errors
  }
}
