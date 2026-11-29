import { SoundType } from '../types';
import { getAdjustedVolume, getSharedAudioContext, isSynthSound, SOUND_FILES } from './soundConfig';

interface ActiveTrack {
  stop: () => void;
  setGain: (value: number) => void;
}

/**
 * Web Audio API sound engine for MindFlow SoundScapes:
 * - True GainNode volume & per-layer mixing on iOS Safari (where HTMLAudioElement.volume is read-only)
 * - Smooth 350ms fade-in/out & automatic ducking during TTS / Audio Flashcards
 * - Seamless decoded loop playback for compact ~235 KB .m4a tracks (zero loop gap)
 * - 0 KB procedural synthesis for White Noise, Pink Noise, Binaural Alpha (10 Hz) & Beta (18 Hz)
 */
class WebAudioSoundEngine {
  private bufferCache = new Map<SoundType, AudioBuffer>();
  private activeTracks = new Map<SoundType, ActiveTrack>();
  private masterGainNode: GainNode | null = null;
  private duckMultiplier = 1;
  private masterVolume = 0.5;
  private layerVolumes: Partial<Record<SoundType, number>> = {};

  private ensureMasterGain(): { ctx: AudioContext; master: GainNode } | null {
    const ctx = getSharedAudioContext();
    if (!ctx) return null;
    if (!this.masterGainNode) {
      this.masterGainNode = ctx.createGain();
      this.masterGainNode.gain.setValueAtTime(this.duckMultiplier, ctx.currentTime);
      this.masterGainNode.connect(ctx.destination);
    }
    return { ctx, master: this.masterGainNode };
  }

  public setDucking(ducked: boolean) {
    this.duckMultiplier = ducked ? 0.22 : 1.0;
    const ctx = getSharedAudioContext();
    if (ctx && this.masterGainNode) {
      const now = ctx.currentTime;
      this.masterGainNode.gain.cancelScheduledValues(now);
      this.masterGainNode.gain.setTargetAtTime(this.duckMultiplier, now, 0.12);
    }
  }

  public setMasterVolume(vol: number) {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    this.activeTracks.forEach((track, sound) => {
      const layerVol = this.layerVolumes[sound] ?? 1;
      track.setGain(getAdjustedVolume(this.masterVolume, sound, layerVol));
    });
  }

  public setLayerVolume(sound: SoundType, layerVol: number) {
    const clamped = Math.max(0, Math.min(1, layerVol));
    this.layerVolumes[sound] = clamped;
    const track = this.activeTracks.get(sound);
    if (track) {
      track.setGain(getAdjustedVolume(this.masterVolume, sound, clamped));
    }
  }

  private createNoiseBuffer(ctx: AudioContext, type: 'white' | 'pink'): AudioBuffer {
    const seconds = 6;
    const length = ctx.sampleRate * seconds;
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const out = buffer.getChannelData(ch);
      if (type === 'white') {
        for (let i = 0; i < length; i++) {
          out[i] = (Math.random() * 2 - 1) * 0.55;
        }
      } else {
        // Paul Kellet's pink noise filter
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
          b6 = white * 0.115926;
        }
      }
      // Subtle crossfade at ends for seamless loop
      const fade = Math.floor(ctx.sampleRate * 0.25);
      for (let i = 0; i < fade; i++) {
        const t = i / fade;
        out[i] = out[i] * t + out[length - fade + i] * (1 - t);
      }
    }
    return buffer;
  }

  private startSynthTrack(sound: SoundType, layerVol: number): boolean {
    const setup = this.ensureMasterGain();
    if (!setup) return false;
    const { ctx, master } = setup;

    this.stopTrack(sound);
    this.layerVolumes[sound] = layerVol;
    const targetGain = getAdjustedVolume(this.masterVolume, sound, layerVol);

    const gainNode = ctx.createGain();
    gainNode.gain.setValueAtTime(0.0001, ctx.currentTime);
    gainNode.gain.linearRampToValueAtTime(Math.max(0.0001, targetGain), ctx.currentTime + 0.35);
    gainNode.connect(master);

    if (sound === 'whiteNoise' || sound === 'pinkNoise') {
      let buf = this.bufferCache.get(sound);
      if (!buf) {
        buf = this.createNoiseBuffer(ctx, sound === 'whiteNoise' ? 'white' : 'pink');
        this.bufferCache.set(sound, buf);
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.connect(gainNode);
      src.start();

      this.activeTracks.set(sound, {
        setGain: (v) => {
          const now = ctx.currentTime;
          gainNode.gain.cancelScheduledValues(now);
          gainNode.gain.setTargetAtTime(Math.max(0.0001, v), now, 0.08);
        },
        stop: () => {
          try {
            const now = ctx.currentTime;
            gainNode.gain.cancelScheduledValues(now);
            gainNode.gain.setTargetAtTime(0.0001, now, 0.05);
            setTimeout(() => {
              try { src.stop(); src.disconnect(); gainNode.disconnect(); } catch {}
            }, 180);
          } catch {}
        },
      });
      return true;
    }

    // Binaural Beats: Alpha (10 Hz: 200 Hz L / 210 Hz R), Beta (18 Hz: 220 Hz L / 238 Hz R)
    const baseFreq = sound === 'binauralAlpha' ? 200 : 220;
    const beatFreq = sound === 'binauralAlpha' ? 10 : 18;

    const oscL = ctx.createOscillator();
    const oscR = ctx.createOscillator();
    oscL.type = 'sine';
    oscR.type = 'sine';
    oscL.frequency.setValueAtTime(baseFreq, ctx.currentTime);
    oscR.frequency.setValueAtTime(baseFreq + beatFreq, ctx.currentTime);

    const merger = ctx.createChannelMerger(2);
    oscL.connect(merger, 0, 0);
    oscR.connect(merger, 0, 1);
    merger.connect(gainNode);

    oscL.start();
    oscR.start();

    this.activeTracks.set(sound, {
      setGain: (v) => {
        const now = ctx.currentTime;
        gainNode.gain.cancelScheduledValues(now);
        gainNode.gain.setTargetAtTime(Math.max(0.0001, v), now, 0.08);
      },
      stop: () => {
        try {
          const now = ctx.currentTime;
          gainNode.gain.cancelScheduledValues(now);
          gainNode.gain.setTargetAtTime(0.0001, now, 0.05);
          setTimeout(() => {
            try {
              oscL.stop(); oscR.stop();
              oscL.disconnect(); oscR.disconnect();
              merger.disconnect(); gainNode.disconnect();
            } catch {}
          }, 180);
        } catch {}
      },
    });
    return true;
  }

  public async startTrack(sound: SoundType, layerVol = 1): Promise<boolean> {
    const setup = this.ensureMasterGain();
    if (!setup) return false;
    const { ctx, master } = setup;

    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }

    if (isSynthSound(sound)) {
      return this.startSynthTrack(sound, layerVol);
    }

    const url = SOUND_FILES[sound];
    if (!url) return false;

    let buffer = this.bufferCache.get(sound);
    if (!buffer) {
      try {
        const res = await fetch(url);
        if (!res.ok) return false;
        const arr = await res.arrayBuffer();
        buffer = await ctx.decodeAudioData(arr.slice(0));
        // Evict oldest buffer if > 8 decoded tracks cached in RAM
        if (this.bufferCache.size >= 8) {
          const firstKey = this.bufferCache.keys().next().value;
          if (firstKey && !this.activeTracks.has(firstKey)) {
            this.bufferCache.delete(firstKey);
          }
        }
        this.bufferCache.set(sound, buffer);
      } catch {
        return false;
      }
    }

    this.stopTrack(sound);
    this.layerVolumes[sound] = layerVol;
    const targetGain = getAdjustedVolume(this.masterVolume, sound, layerVol);

    const gainNode = ctx.createGain();
    gainNode.gain.setValueAtTime(0.0001, ctx.currentTime);
    gainNode.gain.linearRampToValueAtTime(Math.max(0.0001, targetGain), ctx.currentTime + 0.35);
    gainNode.connect(master);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.connect(gainNode);
    src.start(0);

    this.activeTracks.set(sound, {
      setGain: (v) => {
        const now = ctx.currentTime;
        gainNode.gain.cancelScheduledValues(now);
        gainNode.gain.setTargetAtTime(Math.max(0.0001, v), now, 0.08);
      },
      stop: () => {
        try {
          const now = ctx.currentTime;
          gainNode.gain.cancelScheduledValues(now);
          gainNode.gain.setTargetAtTime(0.0001, now, 0.05);
          setTimeout(() => {
            try { src.stop(); src.disconnect(); gainNode.disconnect(); } catch {}
          }, 180);
        } catch {}
      },
    });
    return true;
  }

  public stopTrack(sound: SoundType) {
    const track = this.activeTracks.get(sound);
    if (track) {
      track.stop();
      this.activeTracks.delete(sound);
    }
  }

  public stopAll() {
    this.activeTracks.forEach((track) => track.stop());
    this.activeTracks.clear();
  }
}

export const soundEngine = new WebAudioSoundEngine();
