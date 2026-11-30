import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { FlashcardDeck } from '../../types';
import { generateStudyPodcast } from '../../services/geminiService';
import { useStudy, getLocalDate } from '../../context/StudyContext';
import { useUI } from '../../context/UIContext';
import { isCardDue, isCardLeech, renderClozeRevealed } from '../../utils/sm2';
import { speakText, stopSpeaking, isTTSSupported } from '../../utils/speechUtils';
import { X, Headphones, Loader2, Download, Sparkles, Volume2, VolumeX } from 'lucide-react';

interface PodcastModalProps {
  open: boolean;
  deck: FlashcardDeck | null;
  onClose: () => void;
}

const PodcastModal: React.FC<PodcastModalProps> = ({ open, deck, onClose }) => {
  const { settings } = useStudy();
  const { showToast } = useUI();
  const isIt = settings.language === 'it';

  const [loading, setLoading] = useState(false);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioMime, setAudioMime] = useState<string>('audio/mpeg');
  const [dialogue, setDialogue] = useState<{ speaker: string; text: string }[]>([]);
  const [isSpeakingLocal, setIsSpeakingLocal] = useState(false);

  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  // Reset stale podcast state whenever switching to a different deck or closing modal
  useEffect(() => {
    stopSpeaking();
    setIsSpeakingLocal(false);
    setDialogue([]);
    setAudioUrl(prev => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, [deck?.id, open]);

  if (!open || !deck) return null;

  const handleGenerate = async () => {
    setLoading(true);
    stopSpeaking();
    setIsSpeakingLocal(false);
    if (audioUrl) { URL.revokeObjectURL(audioUrl); setAudioUrl(null); }
    setDialogue([]);
    try {
      const today = getLocalDate();
      // Prioritize leech cards first, then due cards, then remaining cards (strip raw Cloze syntax!)
      const prioritized = [...deck.cards].sort((a, b) => {
        const aScore = (isCardLeech(a) ? 2 : 0) + (isCardDue(a, today) ? 1 : 0);
        const bScore = (isCardLeech(b) ? 2 : 0) + (isCardDue(b, today) ? 1 : 0);
        return bScore - aScore;
      });
      const sampleCards = prioritized.slice(0, 18).map(c => ({
        front: renderClozeRevealed(c.front).replace(/\*\*/g, ''),
        back: c.back,
      }));
      const res = await generateStudyPodcast({
        cards: sampleCards,
        topic: deck.title,
        language: settings.language,
      });
      setDialogue(res.dialogue || []);
      if (res.audioBase64) {
        const mime = res.mimeType || 'audio/wav';
        setAudioMime(mime);
        const bytes = Uint8Array.from(atob(res.audioBase64), ch => ch.charCodeAt(0));
        const blob = new Blob([bytes], { type: mime });
        setAudioUrl(URL.createObjectURL(blob));
      } else {
        showToast(isIt ? 'Copione generato! Usa la voce locale per ascoltarlo.' : 'Script generated! Use local speech playback to listen.', 'info');
      }
    } catch (e: any) {
      showToast(e?.message || 'Errore generazione podcast', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleLocalSpeech = () => {
    if (isSpeakingLocal) {
      stopSpeaking();
      setIsSpeakingLocal(false);
      return;
    }
    if (!dialogue.length || !isTTSSupported()) return;
    const fullText = dialogue.map(d => `${d.speaker}: ${d.text}`).join('. ');
    speakText(fullText, settings.language, 1.05, () => setIsSpeakingLocal(true), () => setIsSpeakingLocal(false));
  };

  const audioExt = audioMime.includes('mpeg') || audioMime.includes('mp3') ? 'mp3' : audioMime.includes('ogg') ? 'ogg' : 'wav';

  return createPortal(
    <div onClick={onClose} className="fixed inset-0 z-[185] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
      <div onClick={e => e.stopPropagation()} className="w-full max-w-xl bg-[var(--bg-card)] border border-[var(--border)] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85dvh] animate-scale-in">
        <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between">
          <h3 className="text-sm font-bold text-[var(--text-main)] flex items-center gap-2">
            <Headphones size={16} className="text-emerald-400" />
            {isIt ? 'Podcast di Ripasso a 2 Voci (Gemini 3.8 TTS)' : '2-Speaker Study Podcast (Gemini 3.8 TTS)'}
          </h3>
          <button onClick={onClose} className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-input)]"><X size={16} /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 custom-scrollbar">
          <div className="p-3.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border)] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-bold text-[var(--text-main)] truncate">{deck.title}</div>
              <div className="text-[11px] text-[var(--text-muted)]">
                {Math.min(18, deck.cards.length)} {isIt ? 'concetti prioritari (leech/in scadenza) tra Sofia & Alex' : 'priority concepts (leech/due first) between Sofia & Alex'}
              </div>
            </div>
            <button
              disabled={loading || deck.cards.length === 0}
              onClick={handleGenerate}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
            >
              {loading ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
              {loading ? (isIt ? 'Genero audio...' : 'Generating...') : (isIt ? 'Genera Episodio' : 'Generate Episode')}
            </button>
          </div>

          {audioUrl && (
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-2.5 animate-fade-in">
              <audio controls autoPlay src={audioUrl} className="w-full h-10" />
              <div className="flex justify-end">
                <a
                  href={audioUrl}
                  download={`${deck.title.replace(/[^a-z0-9_-]+/gi, '_')}_podcast.${audioExt}`}
                  className="text-xs text-emerald-400 hover:underline flex items-center gap-1 font-bold"
                >
                  <Download size={13} /> {isIt ? `Scarica Audio (.${audioExt})` : `Download Audio (.${audioExt})`}
                </a>
              </div>
            </div>
          )}

          {!audioUrl && dialogue.length > 0 && isTTSSupported() && (
            <button
              type="button"
              onClick={handleToggleLocalSpeech}
              className="w-full py-2.5 px-4 rounded-xl bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/30 text-violet-700 dark:text-violet-300 text-xs font-bold flex items-center justify-center gap-2"
            >
              {isSpeakingLocal ? <VolumeX size={14} /> : <Volume2 size={14} />}
              {isSpeakingLocal
                ? (isIt ? 'Ferma lettura vocale locale' : 'Stop local speech')
                : (isIt ? 'Ascolta copione con voce locale' : 'Listen to script with local voice')}
            </button>
          )}

          {dialogue.length > 0 && (
            <div className="space-y-2">
              <div className="text-[10px] font-mono uppercase text-[var(--text-muted)]">{isIt ? 'Trascrizione Episodio' : 'Episode Transcript'}</div>
              {dialogue.map((line, i) => (
                <div key={i} className="p-3 rounded-xl bg-[var(--bg-input)]/70 border border-[var(--border)] text-xs leading-relaxed">
                  <span className={`font-bold mr-1.5 ${line.speaker === 'Sofia' ? 'text-violet-400' : 'text-emerald-400'}`}>{line.speaker}:</span>
                  <span className="text-[var(--text-main)]">{line.text}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};

export default PodcastModal;
