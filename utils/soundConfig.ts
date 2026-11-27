import { SoundType } from '../types';

export const SOUND_FILES: Record<SoundType, string> = {
  rainWindow: '/Sounds/Rain%20hitting%20window.mp3',
  softRain: '/Sounds/Soft%20rain.mp3',
  fire: '/Sounds/Fire.mp3',
  waves: '/Sounds/Waves.mp3',
  forest: '/Sounds/Forest.wav',
  night: '/Sounds/Nighty%20Forest.mp3',
  birds: '/Sounds/Birds.mp3',
  crickets: '/Sounds/Summer%20crickets.wav',
  brown: '/Sounds/Brown%20Noise.mp3',
  space: '/Sounds/Space.mp3',
  underwater: '/Sounds/Underwater.mp3',
  shower: '/Sounds/Shower.mp3',
  city: '/Sounds/City.mp3',
  people: '/Sounds/People%20talking.mp3',
  electric: '/Sounds/Eletric%20Sound.mp3',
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
};

export const SOUND_GAIN: Partial<Record<SoundType, number>> = {
  waves: 1.25,
  shower: 0.35,
  electric: 0.45,
};

export const SOUND_PRESETS: { id: string; sounds: Partial<Record<SoundType, number>> }[] = [
  { id: 'cozyRain', sounds: { rainWindow: 0.75, fire: 0.55 } },
  { id: 'deepForest', sounds: { forest: 0.7, birds: 0.45 } },
  { id: 'nightFocus', sounds: { night: 0.65, crickets: 0.4, brown: 0.35 } },
  { id: 'oceanStudy', sounds: { waves: 0.8, softRain: 0.4 } },
];

export function getAdjustedVolume(baseVol: number, sound: SoundType, layerVol = 1): number {
  const gain = SOUND_GAIN[sound] ?? 1;
  return Math.max(0, Math.min(1, baseVol * layerVol * gain));
}

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedAudioCtx) {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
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
  const ctx = getAudioContext();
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
