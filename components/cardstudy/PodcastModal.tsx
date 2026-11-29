import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { FlashcardDeck } from '../../types';
import { generateStudyPodcast } from '../../services/geminiService';
import { useStudy } from '../../context/StudyContext';
import { useUI } from '../../context/UIContext';
import { X, Headphones, Loader2, Download, Sparkles } from 'lucide-react';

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
  const [dialogue, setDialogue] = useState<{ speaker: string; text: string }[]>([]);

  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  if (!open || !deck) return null;

  const handleGenerate = async () => {
    setLoading(true);
    if (audioUrl) { URL.revokeObjectURL(audioUrl); setAudioUrl(null); }
    setDialogue([]);
    try {
      const sampleCards = deck.cards.slice(0, 18).map(c => ({ front: c.front, back: c.back }));
      const res = await generateStudyPodcast({
        cards: sampleCards,
        topic: deck.title,
        language: settings.language,
      });
      setDialogue(res.dialogue || []);
      if (res.audioBase64) {
        const bytes = Uint8Array.from(atob(res.audioBase64), ch => ch.charCodeAt(0));
        const blob = new Blob([bytes], { type: res.mimeType || 'audio/wav' });
        setAudioUrl(URL.createObjectURL(blob));
      } else {
        showToast(isIt ? 'Copione generato! Audio TTS temporaneamente non disponibile.' : 'Script generated! Audio TTS temporarily unavailable.', 'info');
      }
    } catch (e: any) {
      showToast(e?.message || 'Errore generazione podcast', 'error');
    } finally {
      setLoading(false);
    }
  };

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
                {Math.min(18, deck.cards.length)} {isIt ? 'concetti trasformati in un dialogo vivace tra Alex & Giulia' : 'concepts turned into a lively dialogue between Alex & Maya'}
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
                  download={`${deck.title.replace(/[^a-z0-9_-]+/gi, '_')}_podcast.wav`}
                  className="text-xs text-emerald-400 hover:underline flex items-center gap-1 font-bold"
                >
                  <Download size={13} /> {isIt ? 'Scarica Audio (.wav)' : 'Download Audio (.wav)'}
                </a>
              </div>
            </div>
          )}

          {dialogue.length > 0 && (
            <div className="space-y-2">
              <div className="text-[10px] font-mono uppercase text-[var(--text-muted)]">{isIt ? 'Trascrizione Episodio' : 'Episode Transcript'}</div>
              {dialogue.map((line, i) => (
                <div key={i} className="p-3 rounded-xl bg-[var(--bg-input)]/70 border border-[var(--border)] text-xs leading-relaxed">
                  <span className={`font-bold mr-1.5 ${i % 2 === 0 ? 'text-violet-400' : 'text-emerald-400'}`}>{line.speaker}:</span>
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
