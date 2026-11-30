import { soundEngine } from './audioEngine';
import { generateGeminiTTS } from '../services/geminiService';

let activeHtmlAudio: HTMLAudioElement | null = null;
let cachedVoices: SpeechSynthesisVoice[] = [];
let speechCancelled = false;
let speechSeqId = 0;

// In-memory LRU cache (max 20 entries) so replaying the same card/question via Neural TTS is instant & free!
const ttsAudioCache = new Map<string, { audioBase64: string; mimeType: string }>();
const MAX_TTS_CACHE = 20;

function getCachedTts(key: string) {
  const hit = ttsAudioCache.get(key);
  if (!hit) return null;
  ttsAudioCache.delete(key);
  ttsAudioCache.set(key, hit);
  return hit;
}

function putCachedTts(key: string, val: { audioBase64: string; mimeType: string }) {
  if (ttsAudioCache.size >= MAX_TTS_CACHE) {
    const oldest = ttsAudioCache.keys().next().value;
    if (oldest) ttsAudioCache.delete(oldest);
  }
  ttsAudioCache.set(key, val);
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  const loadVoices = () => {
    try {
      cachedVoices = window.speechSynthesis.getVoices();
    } catch {}
  };
  loadVoices();
  window.speechSynthesis.onvoiceschanged = loadVoices;
}

export function isTTSSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

/**
 * Converts Markdown and common LaTeX math into natural spoken Italian/English
 * so Audio Flashcards & Commute Mode read formulas cleanly instead of "backslash frac"!
 */
export function stripMarkdownForSpeech(text: string, language: 'it' | 'en' = 'it'): string {
  const isIt = language === 'it';
  let out = (text || '')
    .replace(/\{\{c\d+::([^:}]+)(?:::[^}]+)?\}\}/gi, '$1')
    .replace(/```[\s\S]*?```/g, isIt ? ' blocco di codice ' : ' code block ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[.*?\]\(.*?\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

  // Spoken LaTeX conversion
  out = out
    .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, isIt ? '$1 fratto $2' : '$1 over $2')
    .replace(/\\sqrt\{([^}]+)\}/g, isIt ? 'radice quadrata di $1' : 'square root of $1')
    .replace(/\\sum/g, isIt ? 'sommatoria' : 'sum')
    .replace(/\\int/g, isIt ? 'integrale' : 'integral')
    .replace(/\\infty/g, isIt ? 'infinito' : 'infinity')
    .replace(/\\pi\b/g, isIt ? 'pi greco' : 'pi')
    .replace(/\\alpha\b/g, isIt ? 'alfa' : 'alpha')
    .replace(/\\beta\b/g, 'beta')
    .replace(/\\gamma\b/g, 'gamma')
    .replace(/\\delta\b/gi, 'delta')
    .replace(/\\theta\b/g, isIt ? 'teta' : 'theta')
    .replace(/\\lambda\b/g, 'lambda')
    .replace(/\\sigma\b/gi, 'sigma')
    .replace(/\\omega\b/gi, 'omega')
    .replace(/\\leq|\\le/g, isIt ? 'minore o uguale a' : 'less than or equal to')
    .replace(/\\geq|\\ge/g, isIt ? 'maggiore o uguale a' : 'greater than or equal to')
    .replace(/\\neq|\\ne/g, isIt ? 'diverso da' : 'not equal to')
    .replace(/\\approx/g, isIt ? 'circa uguale a' : 'approximately equal to')
    .replace(/\\times|\\cdot/g, isIt ? 'per' : 'times')
    .replace(/\\pm/g, isIt ? 'più o meno' : 'plus or minus')
    .replace(/\\rightarrow|\\to/g, isIt ? 'tende a' : 'maps to')
    .replace(/\\Rightarrow/g, isIt ? 'implica' : 'implies')
    .replace(/\^2\b/g, isIt ? ' al quadrato' : ' squared')
    .replace(/\^3\b/g, isIt ? ' al cubo' : ' cubed')
    .replace(/\$\$([^$]+)\$\$/g, ' $1 ')
    .replace(/\$([^$]+)\$/g, ' $1 ')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[{}_~#>*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return out;
}

export function stopSpeaking(): void {
  speechSeqId++;
  speechCancelled = true;
  soundEngine.setDucking(false);
  if (activeHtmlAudio) {
    try {
      activeHtmlAudio.pause();
      activeHtmlAudio.src = '';
    } catch {}
    activeHtmlAudio = null;
  }
  if (isTTSSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {}
  }
}

export function playBase64Audio(
  audioBase64: string,
  mimeType = 'audio/wav',
  rate = 1,
  onStart?: () => void,
  onEnd?: () => void
): HTMLAudioElement {
  stopSpeaking();
  const seq = speechSeqId;
  speechCancelled = false;
  const audio = new Audio(`data:${mimeType};base64,${audioBase64}`);
  audio.playbackRate = Math.max(0.6, Math.min(1.6, rate));
  activeHtmlAudio = audio;
  soundEngine.setDucking(true);
  audio.onplay = () => { if (seq === speechSeqId) onStart?.(); };
  audio.onended = () => {
    if (activeHtmlAudio === audio) activeHtmlAudio = null;
    if (seq === speechSeqId) {
      soundEngine.setDucking(false);
      onEnd?.();
    }
  };
  audio.onerror = () => {
    if (activeHtmlAudio === audio) activeHtmlAudio = null;
    if (seq === speechSeqId) {
      soundEngine.setDucking(false);
      onEnd?.();
    }
  };
  audio.play().catch(() => {
    if (activeHtmlAudio === audio) activeHtmlAudio = null;
    if (seq === speechSeqId) {
      soundEngine.setDucking(false);
      onEnd?.();
    }
  });
  return audio;
}

/**
 * Gemini 3.8 Neural TTS with LRU caching, monotonic race cancellation, and seamless Web Speech API fallback.
 */
export async function speakNatural(
  text: string,
  language: 'it' | 'en',
  options?: {
    useNeuralTTS?: boolean;
    rate?: number;
    voice?: string;
    onStart?: () => void;
    onEnd?: () => void;
  }
): Promise<boolean> {
  const cleaned = stripMarkdownForSpeech(text, language);
  if (!cleaned) {
    options?.onEnd?.();
    return false;
  }

  // Always cancel any active audio/request BEFORE starting an async Neural TTS fetch!
  stopSpeaking();
  const mySeq = speechSeqId;
  speechCancelled = false;

  if (options?.useNeuralTTS) {
    const voice = options.voice || 'Kore';
    const cacheKey = `${language}:${voice}:${cleaned.slice(0, 400)}`;
    try {
      let res = getCachedTts(cacheKey);
      if (!res) {
        const fetched = await generateGeminiTTS({
          text: cleaned,
          language,
          voice,
        });
        if (fetched?.audioBase64) {
          res = { audioBase64: fetched.audioBase64, mimeType: fetched.mimeType || 'audio/wav' };
          putCachedTts(cacheKey, res);
        }
      }
      // Drop stale response if another speakNatural() or stopSpeaking() happened while awaiting network!
      if (mySeq !== speechSeqId || speechCancelled) return false;
      if (res?.audioBase64) {
        playBase64Audio(res.audioBase64, res.mimeType, options.rate ?? 1, options.onStart, options.onEnd);
        return true;
      }
    } catch {
      if (mySeq !== speechSeqId || speechCancelled) return false;
      // Fall through cleanly to local browser speech synthesis
    }
  }

  if (mySeq !== speechSeqId || speechCancelled) return false;
  return speakText(cleaned, language, options?.rate ?? 1, options?.onStart, options?.onEnd);
}

/**
 * Chunked browser Web Speech API TTS (avoids Chromium's ~15s silent cutoff + ducks ambient audio).
 */
export function speakText(
  text: string,
  language: 'it' | 'en',
  rate = 1,
  onStart?: () => void,
  onEnd?: () => void
): boolean {
  if (!isTTSSupported()) return false;
  const cleaned = stripMarkdownForSpeech(text, language);
  if (!cleaned) return false;

  try {
    stopSpeaking();
    speechCancelled = false;

    const targetLang = language === 'it' ? 'it-IT' : 'en-US';
    const voices = cachedVoices.length > 0 ? cachedVoices : window.speechSynthesis.getVoices();
    const prefix = language === 'it' ? 'it' : 'en';
    const matchingVoice =
      voices.find((v) => v.lang.toLowerCase() === targetLang.toLowerCase()) ||
      voices.find((v) => v.lang.toLowerCase().startsWith(prefix));

    // Split into <= 190-char sentence/word chunks so Chrome/Safari never cuts off long unpunctuated explanations
    const rawSentences = cleaned.match(/[^.!?;]+[.!?;]?/g) || [cleaned];
    const chunks: string[] = [];
    let current = '';
    const flushChunk = () => {
      if (current.trim()) {
        chunks.push(current.trim());
        current = '';
      }
    };
    for (const s of rawSentences) {
      const trimmed = s.trim();
      if (!trimmed) continue;
      if (trimmed.length > 190) {
        flushChunk();
        const words = trimmed.split(/\s+/);
        for (const w of words) {
          if ((current + ' ' + w).trim().length > 185 && current) {
            flushChunk();
            current = w;
          } else {
            current = (current + ' ' + w).trim();
          }
        }
      } else if ((current + ' ' + trimmed).trim().length > 190 && current) {
        flushChunk();
        current = trimmed;
      } else {
        current = (current + ' ' + trimmed).trim();
      }
    }
    flushChunk();

    let idx = 0;
    let started = false;
    soundEngine.setDucking(true);

    const speakNext = () => {
      if (speechCancelled || idx >= chunks.length) {
        soundEngine.setDucking(false);
        onEnd?.();
        return;
      }
      const utterance = new SpeechSynthesisUtterance(chunks[idx++]);
      utterance.lang = targetLang;
      utterance.rate = Math.max(0.6, Math.min(1.6, rate));
      if (matchingVoice) utterance.voice = matchingVoice;

      utterance.onstart = () => {
        if (!started) {
          started = true;
          onStart?.();
        }
      };
      utterance.onend = () => {
        if (speechCancelled) return;
        speakNext();
      };
      utterance.onerror = () => {
        soundEngine.setDucking(false);
        onEnd?.();
      };

      window.speechSynthesis.speak(utterance);
    };

    speakNext();
    return true;
  } catch {
    soundEngine.setDucking(false);
    onEnd?.();
    return false;
  }
}
