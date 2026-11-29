import React, { useState, useRef, useEffect } from 'react';
import { useStudy, generateId, getLocalDate } from '../../context/StudyContext';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import {
  runOralExamTurn,
  finishOralExam,
  OralExamFinalResult
} from '../../services/geminiService';
import { speakNatural, stopSpeaking } from '../../utils/speechUtils';
import { createFlashcard } from '../../utils/sm2';
import VoiceMicButton from '../VoiceMicButton';
import RichText from '../RichText';
import {
  ArrowLeft, Mic, Send, Loader2, Volume2, VolumeX, Award, Layers,
  Sparkles, StopCircle, GraduationCap, CheckCircle2, AlertTriangle
} from 'lucide-react';

interface OralExamViewProps {
  initialTopic: string;
  testId?: string;
  files?: { base64: string; mimeType: string }[];
  fileUris?: { uri: string; mimeType: string }[];
  onClose: () => void;
  onOpenDeck?: (deckId: string) => void;
}

type Persona = 'socratic' | 'strict' | 'supportive';

const OralExamView: React.FC<OralExamViewProps> = ({
  initialTopic,
  testId,
  files,
  fileUris,
  onClose,
  onOpenDeck,
}) => {
  const { settings, decks, addDeck, addCardsToDeck, addTest, addQuizAttempt } = useStudy();
  const { updateUserStats } = useAuth();
  const { showToast } = useUI();
  const isIt = settings.language === 'it';

  const [phase, setPhase] = useState<'setup' | 'interview' | 'results'>('setup');
  const [topic, setTopic] = useState(initialTopic);
  const [persona, setPersona] = useState<Persona>('socratic');
  const [useNeuralVoice, setUseNeuralVoice] = useState(true);
  const [autoSpeakProf, setAutoSpeakProf] = useState(true);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const [transcript, setTranscript] = useState<{ role: 'professor' | 'student'; text: string; quality?: string }[]>([]);
  const [answerInput, setAnswerInput] = useState('');
  const [currentSubtopic, setCurrentSubtopic] = useState('');
  const [suggestFinish, setSuggestFinish] = useState(false);
  const [loading, setLoading] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [finalResult, setFinalResult] = useState<OralExamFinalResult | null>(null);
  const [savedGaps, setSavedGaps] = useState(false);

  const startTsRef = useRef<number>(Date.now());
  const scrollEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcript, loading]);

  useEffect(() => {
    return () => stopSpeaking();
  }, []);

  const speakProfessor = (text: string) => {
    if (!autoSpeakProf || !text) return;
    speakNatural(text, settings.language, {
      useNeuralTTS: useNeuralVoice,
      voice: persona === 'strict' ? 'Fenrir' : persona === 'supportive' ? 'Aoede' : 'Charon',
      onStart: () => setIsSpeaking(true),
      onEnd: () => setIsSpeaking(false),
    });
  };

  const handleStartExam = async () => {
    if (!topic.trim() && (!files || files.length === 0) && (!fileUris || fileUris.length === 0)) {
      showToast(isIt ? 'Inserisci un argomento per iniziare l’esame orale.' : 'Enter a topic to start the oral exam.', 'warning');
      return;
    }
    setLoading(true);
    startTsRef.current = Date.now();
    try {
      const res = await runOralExamTurn({
        action: 'start',
        persona,
        topic: topic.trim() || 'Materiale caricato',
        files,
        fileUris,
        transcript: [],
        language: settings.language,
      });
      setTranscript([{ role: 'professor', text: res.professorMessage }]);
      setCurrentSubtopic(res.currentTopic || topic);
      setPhase('interview');
      speakProfessor(res.professorMessage);
    } catch (e: any) {
      showToast(e?.message || 'Errore avvio orale', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleSendAnswer = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleaned = answerInput.trim();
    if (!cleaned || loading) return;
    stopSpeaking();
    setIsSpeaking(false);

    const nextTranscript = [...transcript, { role: 'student' as const, text: cleaned }];
    setTranscript(nextTranscript);
    setAnswerInput('');
    setLoading(true);

    try {
      const res = await runOralExamTurn({
        action: 'turn',
        persona,
        topic: topic.trim() || 'Esame Orale',
        files,
        fileUris,
        transcript: nextTranscript.map(m => ({ role: m.role, text: m.text })),
        studentAnswer: cleaned,
        language: settings.language,
      });
      setTranscript(prev => [
        ...prev.slice(0, -1),
        { ...prev[prev.length - 1], quality: res.answerQuality },
        { role: 'professor', text: res.professorMessage },
      ]);
      if (res.currentTopic) setCurrentSubtopic(res.currentTopic);
      if (res.suggestFinish) setSuggestFinish(true);
      speakProfessor(res.professorMessage);
    } catch (err: any) {
      showToast(err?.message || 'Errore risposta professore', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleFinishExam = async () => {
    if (finishing) return;
    stopSpeaking();
    setIsSpeaking(false);
    setFinishing(true);
    try {
      const res = await finishOralExam({
        persona,
        topic: topic.trim() || 'Esame Orale',
        files,
        fileUris,
        transcript: transcript.map(m => ({ role: m.role, text: m.text })),
        language: settings.language,
      });
      setFinalResult(res);
      setPhase('results');

      const durationMinutes = Math.max(3, Math.round((Date.now() - startTsRef.current) / 60000));
      const today = getLocalDate();
      const titleClean = (topic.trim() || 'Esame Orale').slice(0, 36);

      addTest({
        id: generateId(),
        title: `Orale AI: ${titleClean}`,
        subject: titleClean.slice(0, 20),
        date: today,
        grade: res.score,
        maxScore: 30,
        cfu: 2,
        readiness: 10,
        type: 'simulation',
        durationMinutes,
        completedAt: Date.now(),
      });

      addQuizAttempt({
        id: generateId(),
        date: today,
        timestamp: Date.now(),
        title: `Orale: ${titleClean}`,
        subject: titleClean,
        testId,
        mode: 'oral',
        score: res.score,
        maxScore: 30,
        durationMinutes,
        questionsCount: transcript.filter(m => m.role === 'student').length,
        missedTopics: res.missedTopics || [],
        overallFeedback: res.overallFeedback,
      });

      updateUserStats(res.score >= 28 ? 85 : res.score >= 18 ? 50 : 25, res.score >= 28 ? ['grade_hunter'] : []);
    } catch (err: any) {
      showToast(err?.message || 'Errore valutazione finale', 'error');
    } finally {
      setFinishing(false);
    }
  };

  const handleSaveGapFlashcards = () => {
    if (!finalResult?.gapFlashcards?.length) return;
    const today = getLocalDate();
    const cards = finalResult.gapFlashcards.map(fc => createFlashcard(generateId(), fc.front, fc.back, today));
    const linked = testId ? decks.find(d => d.testId === testId) : undefined;
    if (linked) {
      addCardsToDeck(linked.id, cards);
      setSavedGaps(true);
      showToast(isIt ? `${cards.length} flashcard aggiunte a "${linked.title}"!` : `${cards.length} flashcards added to "${linked.title}"!`, 'success');
      onOpenDeck?.(linked.id);
    } else {
      const deckId = generateId();
      addDeck({
        id: deckId,
        title: `${topic.trim() || 'Orale AI'} · Lacune`,
        testId,
        cards,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      setSavedGaps(true);
      showToast(isIt ? `Mazzo creato con ${cards.length} flashcard sulle lacune!` : `Created deck with ${cards.length} gap flashcards!`, 'success');
      onOpenDeck?.(deckId);
    }
  };

  const personas: { id: Persona; label: string; desc: string; emoji: string }[] = [
    { id: 'socratic', label: isIt ? 'Socratico' : 'Socratic', desc: isIt ? 'Domande di approfondimento e collegamenti critici' : 'Probing follow-ups and critical links', emoji: '🦉' },
    { id: 'strict', label: isIt ? 'Severo (Appello Reale)' : 'Strict Professor', desc: isIt ? 'Esige rigore formale, definizioni esatte e dimostrazioni' : 'Demands formal rigor and exact definitions', emoji: '⚖️' },
    { id: 'supportive', label: isIt ? 'Supportivo (Tutor)' : 'Supportive Tutor', desc: isIt ? 'Ti guida con indizi quando esiti e consolida le basi' : 'Guides you with hints and builds confidence', emoji: '🌱' },
  ];

  if (phase === 'setup') {
    return (
      <div className="max-w-2xl mx-auto px-4 py-6 sm:py-10 space-y-6 animate-fade-in">
        <button onClick={onClose} className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-main)]">
          <ArrowLeft size={14} /> {isIt ? 'Torna a CardStudy' : 'Back to CardStudy'}
        </button>

        <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-3xl p-6 sm:p-8 shadow-xl space-y-6">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-rose-500/15 text-rose-400 flex items-center justify-center">
              <Mic size={24} />
            </div>
            <div>
              <h2 className="text-xl font-bold text-[var(--text-main)]">
                {isIt ? 'Simulatore di Esame Orale AI' : 'AI Oral Exam Simulator'}
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                {isIt ? 'Rispondi a voce (Gemini 3.5 Transcribe) o testo · Valutazione /30 + flashcard sulle lacune' : 'Answer by voice (Gemini 3.5 Transcribe) or text · /30 rubric + gap flashcards'}
              </p>
            </div>
          </div>

          <div>
            <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] block mb-1.5">
              {isIt ? 'Materia o Argomento dell’Orale' : 'Exam Subject or Topic'}
            </label>
            <input
              value={topic}
              onChange={e => setTopic(e.target.value)}
              placeholder={isIt ? 'es. Algoritmi e Strutture Dati — Grafi e Programmazione Dinamica' : 'e.g. Organic Chemistry — Reaction Mechanisms'}
              className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl px-4 py-3 text-sm text-[var(--text-main)] outline-none focus:border-violet-500"
            />
          </div>

          <div>
            <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] block mb-2">
              {isIt ? 'Stile del Professore' : 'Professor Persona'}
            </label>
            <div className="grid sm:grid-cols-3 gap-2.5">
              {personas.map(p => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPersona(p.id)}
                  className={`p-3.5 rounded-2xl border text-left transition-all ${
                    persona === p.id
                      ? 'bg-violet-500/15 border-violet-500 ring-1 ring-violet-500/30'
                      : 'bg-[var(--bg-input)] border-[var(--border)] hover:border-violet-500/30'
                  }`}
                >
                  <div className="text-xl mb-1">{p.emoji}</div>
                  <div className="text-xs font-bold text-[var(--text-main)]">{p.label}</div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5 leading-snug">{p.desc}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-[var(--border)] text-xs">
            <label className="flex items-center gap-2 cursor-pointer text-[var(--text-main)]">
              <input type="checkbox" checked={autoSpeakProf} onChange={e => setAutoSpeakProf(e.target.checked)} className="accent-violet-500" />
              {isIt ? 'Leggi automaticamente le domande del prof' : 'Auto-read professor questions'}
            </label>
            <label className="flex items-center gap-2 cursor-pointer text-[var(--text-main)]">
              <input type="checkbox" checked={useNeuralVoice} onChange={e => setUseNeuralVoice(e.target.checked)} className="accent-violet-500" />
              {isIt ? 'Voce Neurale Gemini 3.8' : 'Gemini 3.8 Neural Voice'}
            </label>
          </div>

          <button
            disabled={loading}
            onClick={handleStartExam}
            className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-violet-600 to-rose-600 hover:from-violet-500 hover:to-rose-500 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-violet-500/20 disabled:opacity-60"
          >
            {loading ? <Loader2 size={18} className="animate-spin" /> : <GraduationCap size={18} />}
            {isIt ? 'Inizia l’Esame Orale' : 'Start Oral Exam'}
          </button>
        </div>
      </div>
    );
  }

  if (phase === 'results' && finalResult) {
    const rubricRows = [
      { label: isIt ? 'Chiarezza Espositiva' : 'Clarity', val: finalResult.rubric?.clarity ?? 0 },
      { label: isIt ? 'Rigore & Terminologia' : 'Formal Rigor', val: finalResult.rubric?.rigor ?? 0 },
      { label: isIt ? 'Collegamenti Concettuali' : 'Connections', val: finalResult.rubric?.connections ?? 0 },
      { label: isIt ? 'Completezza' : 'Completeness', val: finalResult.rubric?.completeness ?? 0 },
    ];
    return (
      <div className="max-w-3xl mx-auto px-4 py-6 sm:py-10 space-y-6 animate-fade-in">
        <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-3xl p-6 sm:p-8 shadow-xl space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[var(--border)]">
            <div>
              <span className="text-[11px] font-mono uppercase text-violet-400 font-bold">
                {isIt ? 'Verbale Esame Orale AI' : 'AI Oral Exam Report'}
              </span>
              <h2 className="text-2xl font-bold text-[var(--text-main)] mt-1">{topic || 'Esame Orale'}</h2>
            </div>
            <div className={`px-5 py-3 rounded-2xl border text-center ${finalResult.score >= 27 ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-400' : finalResult.score >= 18 ? 'bg-violet-500/15 border-violet-500/35 text-violet-400' : 'bg-rose-500/15 border-rose-500/35 text-rose-400'}`}>
              <div className="text-3xl font-mono font-extrabold">{finalResult.score}/30</div>
              <div className="text-[10px] font-mono uppercase">{finalResult.score >= 18 ? (isIt ? 'Superato' : 'Passed') : (isIt ? 'Da Ripetere' : 'Needs Review')}</div>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            {rubricRows.map(r => (
              <div key={r.label} className="p-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border)]">
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="font-semibold text-[var(--text-main)]">{r.label}</span>
                  <span className="font-mono font-bold text-violet-400">{r.val}/10</span>
                </div>
                <div className="h-1.5 rounded-full bg-[var(--bg-card)] overflow-hidden">
                  <div className="h-full bg-violet-500 rounded-full" style={{ width: `${Math.min(100, r.val * 10)}%` }} />
                </div>
              </div>
            ))}
          </div>

          <div className="p-4 rounded-2xl bg-[var(--bg-input)]/70 border border-[var(--border)]">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2 flex items-center gap-1.5">
              <Award size={14} className="text-amber-400" /> {isIt ? 'Giudizio della Commissione' : 'Examiner Feedback'}
            </h3>
            <RichText content={finalResult.overallFeedback} />
          </div>

          {finalResult.missedTopics?.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-rose-400 flex items-center gap-1.5">
                <AlertTriangle size={13} /> {isIt ? 'Lacune Rilevate' : 'Detected Weak Spots'}
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {finalResult.missedTopics.map((tp, idx) => (
                  <span key={idx} className="px-2.5 py-1 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-300 text-xs">{tp}</span>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-3 pt-2">
            {finalResult.gapFlashcards?.length > 0 && (
              <button
                disabled={savedGaps}
                onClick={handleSaveGapFlashcards}
                className="flex-1 py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20"
              >
                {savedGaps ? <CheckCircle2 size={15} /> : <Layers size={15} />}
                {savedGaps
                  ? (isIt ? 'Flashcard salvate!' : 'Flashcards saved!')
                  : (isIt ? `Salva ${finalResult.gapFlashcards.length} Flashcard sulle lacune` : `Save ${finalResult.gapFlashcards.length} Gap Flashcards`)}
              </button>
            )}
            <button onClick={onClose} className="px-5 py-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border)] text-xs font-bold text-[var(--text-main)]">
              {isIt ? 'Chiudi' : 'Done'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // INTERVIEW PHASE
  const studentTurns = transcript.filter(m => m.role === 'student').length;

  return (
    <div className="max-w-3xl mx-auto px-4 py-4 sm:py-6 flex flex-col h-[calc(100dvh-6rem)] md:h-[calc(100dvh-2rem)] animate-fade-in">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border)] shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button onClick={onClose} className="p-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)]"><ArrowLeft size={16} /></button>
          <div className="min-w-0">
            <div className="text-sm font-bold text-[var(--text-main)] truncate">{topic || 'Esame Orale AI'}</div>
            <div className="text-[11px] font-mono text-[var(--text-muted)] truncate">
              {currentSubtopic} · {studentTurns} {isIt ? 'risposte' : 'turns'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => {
              if (isSpeaking) { stopSpeaking(); setIsSpeaking(false); }
              setAutoSpeakProf(v => !v);
            }}
            className={`p-2 rounded-xl border text-xs ${autoSpeakProf ? 'bg-violet-500/15 border-violet-500/35 text-violet-400' : 'bg-[var(--bg-card)] border-[var(--border)] text-[var(--text-muted)]'}`}
            title="Toggle Professor Voice"
          >
            {autoSpeakProf ? <Volume2 size={15} className={isSpeaking ? 'animate-pulse' : ''} /> : <VolumeX size={15} />}
          </button>

          <button
            disabled={finishing || studentTurns === 0}
            onClick={handleFinishExam}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all disabled:opacity-40 ${
              suggestFinish
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white animate-pulse'
                : 'bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 border border-rose-500/30'
            }`}
          >
            {finishing ? <Loader2 size={14} className="animate-spin" /> : <StopCircle size={14} />}
            {isIt ? 'Termina & Valuta (/30)' : 'Finish & Grade (/30)'}
          </button>
        </div>
      </div>

      {/* Conversation Transcript */}
      <div className="flex-1 overflow-y-auto py-4 space-y-3 custom-scrollbar">
        {transcript.map((msg, idx) => (
          <div key={idx} className={`flex ${msg.role === 'student' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${
              msg.role === 'student'
                ? 'bg-violet-600 text-white rounded-br-sm'
                : 'bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-main)] rounded-bl-sm'
            }`}>
              <div className="flex items-center justify-between gap-3 mb-1">
                <span className="text-[10px] font-mono uppercase opacity-70">
                  {msg.role === 'professor' ? (isIt ? 'Professore AI' : 'AI Professor') : (isIt ? 'Tu' : 'You')}
                </span>
                {msg.role === 'professor' && (
                  <button
                    onClick={() => speakProfessor(msg.text)}
                    className="opacity-60 hover:opacity-100 text-violet-400"
                    title="Replay audio"
                  >
                    <Volume2 size={12} />
                  </button>
                )}
              </div>
              {msg.role === 'professor' ? <RichText content={msg.text} /> : <p className="whitespace-pre-wrap">{msg.text}</p>}
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex justify-start">
            <div className="px-4 py-3 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)] text-xs text-[var(--text-muted)] flex items-center gap-2">
              <Loader2 size={14} className="animate-spin text-violet-400" />
              {isIt ? 'Il professore sta valutando...' : 'Professor is thinking...'}
            </div>
          </div>
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Voice + Text Answer Composer */}
      <form onSubmit={handleSendAnswer} className="pt-3 border-t border-[var(--border)] flex items-end gap-2 shrink-0">
        <VoiceMicButton
          preferGeminiSTT
          onTranscript={(spoken) => setAnswerInput(prev => prev ? `${prev.trimEnd()} ${spoken}` : spoken)}
          className="w-11 h-11 rounded-xl border border-violet-500/40 bg-violet-500/15 text-violet-400 shrink-0"
          size={19}
          title={isIt ? 'Registra risposta vocale (Gemini 3.5 Transcribe)' : 'Record voice answer (Gemini 3.5 Transcribe)'}
        />
        <textarea
          rows={2}
          value={answerInput}
          onChange={e => setAnswerInput(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSendAnswer();
            }
          }}
          placeholder={isIt ? 'Rispondi parlando al microfono o scrivendo qui...' : 'Speak with the mic or type your oral answer...'}
          className="flex-1 bg-[var(--bg-card)] border border-[var(--border)] focus:border-violet-500 rounded-xl px-3.5 py-2.5 text-sm text-[var(--text-main)] outline-none resize-none"
        />
        <button
          type="submit"
          disabled={!answerInput.trim() || loading}
          className="w-11 h-11 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white flex items-center justify-center shrink-0"
        >
          <Send size={17} />
        </button>
      </form>
    </div>
  );
};

export default OralExamView;
