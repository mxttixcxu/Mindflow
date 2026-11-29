import { soundEngine } from './audioEngine';
import { generateGeminiTTS } from '../services/geminiService';

let activeHtmlAudio: HTMLAudioElement | null = null;
let cachedVoices: SpeechSynthesisVoice[] = [];
let speechCancelled = false;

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
    .replace(/\\alpha\b/g, 'alfa')
    .replace(/\\beta\b/g, 'beta')
    .replace(/\\gamma\b/g, 'gamma')
    .replace(/\\delta\b/gi, 'delta')
    .replace(/\\theta\b/g, 'teta')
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
  speechCancelled = false;
  const audio = new Audio(`data:${mimeType};base64,${audioBase64}`);
  audio.playbackRate = Math.max(0.6, Math.min(1.6, rate));
  activeHtmlAudio = audio;
  soundEngine.setDucking(true);
  audio.onplay = () => onStart?.();
  audio.onended = () => {
    activeHtmlAudio = null;
    soundEngine.setDucking(false);
    onEnd?.();
  };
  audio.onerror = () => {
    activeHtmlAudio = null;
    soundEngine.setDucking(false);
    onEnd?.();
  };
  audio.play().catch(() => {
    activeHtmlAudio = null;
    soundEngine.setDucking(false);
    onEnd?.();
  });
  return audio;
}

/**
 * Gemini 3.8 Neural TTS with seamless fallback to browser Web Speech API.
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

  if (options?.useNeuralTTS) {
    try {
      const res = await generateGeminiTTS({
        text: cleaned,
        language,
        voice: options.voice || 'Kore',
      });
      if (res.audioBase64) {
        playBase64Audio(res.audioBase64, res.mimeType, options.rate ?? 1, options.onStart, options.onEnd);
        return true;
      }
    } catch {
      // Fall through cleanly to local browser speech synthesis
    }
  }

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

    // Split into <= 190-char sentence chunks so Chrome/Safari never cuts off long explanations
    const sentences = cleaned.match(/[^.!?;]+[.!?;]?/g) || [cleaned];
    const chunks: string[] = [];
    let current = '';
    for (const s of sentences) {
      if ((current + ' ' + s).trim().length > 190 && current) {
        chunks.push(current.trim());
        current = s;
      } else {
        current = (current + ' ' + s).trim();
      }
    }
    if (current) chunks.push(current);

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
