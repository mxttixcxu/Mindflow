/**
 * Free browser Web Speech API Text-to-Speech helper for Audio Flashcards.
 */
export function isTTSSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

export function stripMarkdownForSpeech(text: string): string {
  return (text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\$\$?([^$]+)\$\$?/g, '$1')
    .replace(/!\[.*?\]\(.*?\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#>*_~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stopSpeaking(): void {
  if (!isTTSSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore
  }
}

export function speakText(
  text: string,
  language: 'it' | 'en',
  rate = 1,
  onStart?: () => void,
  onEnd?: () => void
): boolean {
  if (!isTTSSupported()) return false;
  const cleaned = stripMarkdownForSpeech(text);
  if (!cleaned) return false;

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(cleaned);
    const targetLang = language === 'it' ? 'it-IT' : 'en-US';
    utterance.lang = targetLang;
    utterance.rate = Math.max(0.6, Math.min(1.6, rate));

    const voices = window.speechSynthesis.getVoices();
    const prefix = language === 'it' ? 'it' : 'en';
    const matchingVoice =
      voices.find(v => v.lang.toLowerCase() === targetLang.toLowerCase()) ||
      voices.find(v => v.lang.toLowerCase().startsWith(prefix));
    if (matchingVoice) {
      utterance.voice = matchingVoice;
    }

    utterance.onstart = () => onStart?.();
    utterance.onend = () => onEnd?.();
    utterance.onerror = () => onEnd?.();

    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    onEnd?.();
    return false;
  }
}
