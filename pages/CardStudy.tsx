import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useStudy, generateId, getLocalDate } from '../context/StudyContext';
import { generateFlashcards, generateQuiz, evaluateQuiz } from '../services/geminiService';
import { Layers, Upload, RefreshCw, Brain, Rotate3D, Sparkles, CheckCircle, GraduationCap, X, FileQuestion, ThumbsUp, ThumbsDown, FileText, PenLine, BookOpen, Target, AlertCircle, ArrowRight, Check } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import { QuizQuestion, QuizEvaluation } from '../types';
import { useAuth } from '../context/AuthContext';
import RichText from '../components/RichText';

const DEMO_CARDS = [
  { front: "What is Active Recall?", back: "The practice of stimulating memory during the learning process by retrieving information without looking at notes." },
  { front: "Explain the Pomodoro Technique.", back: "A time management method using 25-minute intervals of work separated by 5-minute breaks." },
  { front: "What is Spaced Repetition?", back: "Reviewing material at systematic intervals that increase over time to exploit the psychological spacing effect." }
];

type StudyMode = 'upload' | 'selection' | 'flashcards' | 'quiz_taking' | 'quiz_results';

const CardStudy = () => {
  const { t, settings, tests, addTest, isFocusSessionActive } = useStudy(); 
  const { updateUserStats } = useAuth();
  
  const [mode, setMode] = useState<StudyMode>('upload');
  const [uploadTab, setUploadTab] = useState<'files' | 'topic'>('files');
  
  // Data States
  const [cards, setCards] = useState<{front: string, back: string}[]>([]);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [userAnswers, setUserAnswers] = useState<Record<number, string>>({});
  const [evaluation, setEvaluation] = useState<QuizEvaluation | null>(null);
  
  // Topic / Text Notes States
  const [topicFocus, setTopicFocus] = useState<string>('');
  const [textNotes, setTextNotes] = useState<string>('');
  
  // File Reference
  const [uploadedFiles, setUploadedFiles] = useState<{base64: string, mimeType: string, name: string}[]>([]);

  // UI States
  const [isLoading, setIsLoading] = useState(false);
  const [loadingText, setLoadingText] = useState("");
  
  // Flashcard SRS State
  const [cardQueue, setCardQueue] = useState<number[]>([]);
  const [isFlipped, setIsFlipped] = useState(false);
  const [sessionCompleted, setSessionCompleted] = useState(false);
  
  const [error, setError] = useState<string | null>(null);
  const [isDemo, setIsDemo] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const currentCardIndex = cardQueue.length > 0 ? cardQueue[0] : -1;

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    setIsDemo(false);
    
    if (e.target.files && e.target.files.length > 0) {
      const files = Array.from(e.target.files);
      const newUploads: {base64: string, mimeType: string, name: string}[] = [];

      try {
          const promises = files.map((file: File) => new Promise<void>((resolve, reject) => {
              const reader = new FileReader();
              
              let mimeType = file.type;
              const ext = file.name.split('.').pop()?.toLowerCase();
              
              if (!mimeType || mimeType === '') {
                  if (['js','jsx','ts','tsx','mjs'].includes(ext || '')) mimeType = 'text/javascript';
                  else if (['md', 'txt', 'csv'].includes(ext || '')) mimeType = 'text/plain';
                  else if (['c','cpp','h','hpp'].includes(ext || '')) mimeType = 'text/x-c';
                  else if (['py'].includes(ext || '')) mimeType = 'text/x-python';
                  else if (['java'].includes(ext || '')) mimeType = 'text/x-java-source';
                  else if (['html'].includes(ext || '')) mimeType = 'text/html';
                  else if (['css'].includes(ext || '')) mimeType = 'text/css';
                  else if (['json'].includes(ext || '')) mimeType = 'application/json';
                  else mimeType = 'application/octet-stream'; 
              }

              reader.onload = (event) => {
                  if (event.target?.result) {
                      const base64String = (event.target.result as string).split(',')[1];
                      newUploads.push({ 
                          base64: base64String, 
                          mimeType: mimeType || 'application/pdf',
                          name: file.name 
                      });
                      resolve();
                  }
              };
              reader.onerror = () => reject(new Error(`Failed to read file: ${file.name}`));
              reader.readAsDataURL(file);
          }));

          await Promise.all(promises);
          setUploadedFiles(prev => [...prev, ...newUploads]);
          if (!topicFocus && files[0]?.name) {
              setTopicFocus(files[0].name.replace(/\.[^/.]+$/, ""));
          }
          setMode('selection');
      } catch (err: any) {
          setError(err.message || "Error processing files");
      }
    }
  };

  const handleTopicContinue = () => {
    if (!topicFocus.trim() && !textNotes.trim()) {
      setError(settings.language === 'it' 
        ? "Inserisci almeno un argomento o incolla degli appunti." 
        : "Please enter a topic or paste study notes.");
      return;
    }
    setError(null);
    setMode('selection');
  };

  // Helper to ensure payload files exist even when user just entered a topic/notes
  const getPayloadFiles = () => {
    if (uploadedFiles.length > 0) return uploadedFiles;
    const content = (topicFocus + (textNotes ? "\n\n" + textNotes : "")).trim();
    if (!content) return [];
    try {
      const utf8Bytes = new TextEncoder().encode(content);
      let binary = '';
      for (let i = 0; i < utf8Bytes.length; i++) {
        binary += String.fromCharCode(utf8Bytes[i]);
      }
      const base64 = btoa(binary);
      return [{
        base64,
        mimeType: 'text/plain',
        name: topicFocus ? `${topicFocus.slice(0, 25)}.txt` : 'topic-notes.txt'
      }];
    } catch (e) {
      return [];
    }
  };

  const shuffleArray = (array: number[]) => {
      for (let i = array.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [array[i], array[j]] = [array[j], array[i]];
      }
      return array;
  };

  const handleGenerateFlashcards = async () => {
      const payloadFiles = getPayloadFiles();
      if (payloadFiles.length === 0 && !topicFocus.trim() && !textNotes.trim()) {
          setError(settings.language === 'it' ? "Inserisci un argomento o carica dei file." : "Please provide a topic or upload files.");
          return;
      }
      setIsLoading(true);
      setLoadingText(t('cardStudy.generating'));
      setError(null);
      try {
          const newCards = await generateFlashcards(payloadFiles, settings.language, topicFocus || textNotes);
          if (newCards.length === 0) throw new Error(settings.language === 'it' ? "Nessuna flashcard generata. Prova a dettagliare l'argomento." : "Could not generate cards.");
          setCards(newCards);
          
          const initialIndices = newCards.map((_, i) => i);
          setCardQueue(shuffleArray(initialIndices));
          setSessionCompleted(false);
          setIsFlipped(false);
          
          setMode('flashcards');
          updateUserStats(10, ['flashcard_fanatic']);
      } catch (err: any) {
          setError(err.message || "Failed to generate.");
      } finally {
          setIsLoading(false);
      }
  };

  const handleRateCard = useCallback((rating: 'again' | 'good') => {
      setIsFlipped(false);
      
      setTimeout(() => {
          setCardQueue(prev => {
              if (prev.length === 0) return prev;
              const current = prev[0];
              const rest = prev.slice(1);
              
              if (rating === 'again') {
                  const insertIndex = Math.min(rest.length, 3);
                  return [...rest.slice(0, insertIndex), current, ...rest.slice(insertIndex)];
              } else {
                  return rest;
              }
          });
      }, 150);
  }, []);

  // Safely mark session completed in effect (never during render)
  useEffect(() => {
      if (mode === 'flashcards' && cardQueue.length === 0 && cards.length > 0 && !sessionCompleted) {
          setSessionCompleted(true);
      }
  }, [mode, cardQueue.length, cards.length, sessionCompleted]);

  // Keyboard shortcuts for Flashcard Study (Space = flip, 1/Left = Again, 2/Right = Good)
  useEffect(() => {
      if (mode !== 'flashcards' || sessionCompleted) return;
      const onKeyDown = (e: KeyboardEvent) => {
          const tag = (e.target as HTMLElement)?.tagName;
          if (tag === 'INPUT' || tag === 'TEXTAREA') return;
          if (e.code === 'Space') {
              e.preventDefault();
              setIsFlipped(prev => !prev);
          } else if (isFlipped && (e.key === '1' || e.key === 'ArrowLeft')) {
              e.preventDefault();
              handleRateCard('again');
          } else if (isFlipped && (e.key === '2' || e.key === 'ArrowRight')) {
              e.preventDefault();
              handleRateCard('good');
          }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, sessionCompleted, isFlipped, handleRateCard]);

  const restartDeck = () => {
      const initialIndices = cards.map((_, i) => i);
      setCardQueue(shuffleArray(initialIndices));
      setIsFlipped(false);
      setSessionCompleted(false);
  };

  const handleGenerateQuiz = async () => {
      const payloadFiles = getPayloadFiles();
      if (payloadFiles.length === 0 && !topicFocus.trim() && !textNotes.trim()) {
          setError(settings.language === 'it' ? "Inserisci un argomento o carica dei file." : "Please provide a topic or upload files.");
          return;
      }
      setIsLoading(true);
      setLoadingText(t('cardStudy.constructing'));
      setError(null);
      try {
          const newQuestions = await generateQuiz(payloadFiles, settings.language, { 
              pastTests: tests, 
              topicOrNotes: topicFocus || textNotes 
          });
          if (newQuestions.length === 0) throw new Error(settings.language === 'it' ? "Nessuna domanda generata. Prova a dettagliare l'argomento." : "Could not generate quiz.");
          setQuestions(newQuestions);
          setUserAnswers({});
          setMode('quiz_taking');
      } catch (err: any) {
          setError(err.message || "Failed to generate.");
      } finally {
          setIsLoading(false);
      }
  };

  const submitQuiz = async () => {
      const payloadFiles = getPayloadFiles();
      if (questions.length === 0) return;
      setIsLoading(true);
      setLoadingText(t('cardStudy.grading'));
      try {
          const result = await evaluateQuiz(payloadFiles, questions, userAnswers, settings.language);
          setEvaluation(result);
          setMode('quiz_results');
          
          const subjectName = topicFocus.trim() || (uploadedFiles[0]?.name ? uploadedFiles[0].name.replace(/\.[^/.]+$/, "") : 'AI Practice');
          addTest({
              id: generateId(),
              title: `AI Sim: ${subjectName.substring(0, 18)}${subjectName.length > 18 ? '...' : ''}`,
              subject: subjectName.substring(0, 15),
              date: getLocalDate(),
              grade: result.score,
              maxScore: 30,
              cfu: 2, 
              readiness: 10,
              type: 'simulation'
          });

          let xp = 20;
          if (result.score >= 18) xp += 30;
          if (result.score >= 28) {
              xp += 50;
              updateUserStats(xp, ['grade_hunter', 'exam_slayer']);
          } else {
              updateUserStats(xp);
          }

      } catch (err: any) {
          setError(err.message || "Failed to grade.");
      } finally {
          setIsLoading(false);
      }
  };

  const handleLoadDemo = () => {
      setCards(DEMO_CARDS);
      setError(null);
      setCardQueue([0, 1, 2]);
      setIsFlipped(false);
      setSessionCompleted(false);
      setIsDemo(true);
      setMode('flashcards');
  };

  const resetAll = () => {
      setCards([]);
      setQuestions([]);
      setEvaluation(null);
      setUserAnswers({});
      setUploadedFiles([]);
      setCardQueue([]);
      setTopicFocus('');
      setTextNotes('');
      setError(null);
      setIsDemo(false);
      setMode('upload');
  };

  const answeredCount = Object.keys(userAnswers).filter(k => typeof userAnswers[Number(k)] === 'string' && userAnswers[Number(k)].trim().length > 0).length;

  if (mode === 'upload') {
      return (
        <div className="p-8 max-w-5xl mx-auto min-h-screen flex flex-col">
            <PageHeader title={t('cardStudy.title')} icon={Layers} subtitle={t('cardStudy.subtitle')} />
            
            {error && (
                <div className="max-w-xl mx-auto w-full mb-6 p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-sm flex items-center gap-3 animate-fade-in">
                    <AlertCircle size={18} className="shrink-0" />
                    <span>{error}</span>
                </div>
            )}

            <div className="flex-1 flex flex-col items-center justify-center animate-fade-in py-8">
                {/* Mode Tabs: Files vs Topic & Notes */}
                <div className="flex items-center gap-2 bg-[var(--bg-input)] p-1.5 rounded-2xl border border-[var(--border)] mb-8 max-w-md w-full">
                    <button 
                        onClick={() => { setUploadTab('files'); setError(null); }}
                        className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-bold transition-all ${uploadTab === 'files' ? 'bg-[var(--bg-card)] text-[var(--text-main)] shadow-sm border border-[var(--border)]' : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'}`}
                    >
                        <Upload size={14} className={uploadTab === 'files' ? 'text-violet-500' : ''} />
                        {t('cardStudy.tabFiles')}
                    </button>
                    <button 
                        onClick={() => { setUploadTab('topic'); setError(null); }}
                        className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-bold transition-all ${uploadTab === 'topic' ? 'bg-[var(--bg-card)] text-[var(--text-main)] shadow-sm border border-[var(--border)]' : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'}`}
                    >
                        <PenLine size={14} className={uploadTab === 'topic' ? 'text-emerald-500' : ''} />
                        {t('cardStudy.tabTopic')}
                    </button>
                </div>

                {uploadTab === 'files' ? (
                    <div 
                        className="w-full max-w-xl border-2 border-dashed border-[var(--border)] rounded-3xl p-10 flex flex-col items-center justify-center bg-[var(--bg-card)] hover:bg-[var(--bg-input)] cursor-pointer transition-all duration-300 group hover:border-violet-500/50"
                        onClick={() => fileInputRef.current?.click()}
                    >
                        <input 
                            type="file" 
                            ref={fileInputRef} 
                            className="hidden" 
                            multiple
                            accept="application/pdf,image/*,text/*,.md,.txt,.js,.ts,.py,.java,.c,.cpp,.h,.hpp,.cs,.html,.css,.json,.sql" 
                            onChange={handleFileUpload} 
                        />
                        <div className="w-20 h-20 rounded-full bg-[var(--bg-input)] flex items-center justify-center mb-5 shadow-inner border border-[var(--border)] group-hover:scale-110 transition-transform">
                            <Upload size={36} className="text-[var(--text-muted)] group-hover:text-violet-500 transition-colors" />
                        </div>
                        <h2 className="text-2xl font-bold text-[var(--text-main)] mb-2">{t('cardStudy.upload')}</h2>
                        <p className="text-[var(--text-muted)] max-w-sm text-center text-sm leading-relaxed mb-6">{t('cardStudy.empty')}</p>
                        
                        <div className="mt-2 pt-4 border-t border-[var(--border)] w-full text-center" onClick={(e) => e.stopPropagation()}>
                            <button onClick={handleLoadDemo} className="text-xs text-emerald-500 hover:underline flex items-center justify-center gap-1 w-full">
                                <Sparkles size={12} /> {t('cardStudy.loadDemo')}
                            </button>
                        </div>
                    </div>
                ) : (
                    <div className="w-full max-w-xl bg-[var(--bg-card)] border border-[var(--border)] rounded-3xl p-8 shadow-sm">
                        <div className="flex items-center gap-3 mb-6 pb-4 border-b border-[var(--border)]">
                            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
                                <BookOpen size={20} />
                            </div>
                            <div>
                                <h3 className="font-bold text-lg text-[var(--text-main)]">{t('cardStudy.enterTopicOrNotes')}</h3>
                                <p className="text-xs text-[var(--text-muted)]">Inserisci il nome del tema d'esame e i tuoi appunti per una copertura completa</p>
                            </div>
                        </div>

                        <div className="space-y-4">
                            <div>
                                <label className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] block mb-1.5">{t('cardStudy.topicFocusLabel')}</label>
                                <input 
                                    type="text"
                                    value={topicFocus}
                                    onChange={(e) => setTopicFocus(e.target.value)}
                                    placeholder={t('cardStudy.topicPlaceholder')}
                                    className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl px-4 py-3 text-sm text-[var(--text-main)] outline-none focus:border-emerald-500 transition-colors"
                                />
                            </div>

                            <div>
                                <label className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] block mb-1.5">Appunti / Programma di Studio (Opzionale)</label>
                                <textarea 
                                    value={textNotes}
                                    onChange={(e) => setTextNotes(e.target.value)}
                                    placeholder={t('cardStudy.textNotesPlaceholder')}
                                    rows={5}
                                    className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl p-4 text-xs font-mono text-[var(--text-main)] outline-none focus:border-emerald-500 transition-colors resize-none leading-relaxed"
                                />
                            </div>

                            <button 
                                onClick={handleTopicContinue}
                                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3 px-4 rounded-xl flex items-center justify-center gap-2 transition-all shadow-lg shadow-emerald-500/20"
                            >
                                <span>Procedi alla Scelta Modalità</span>
                                <ArrowRight size={16} />
                            </button>
                        </div>
                    </div>
                )}

                {/* Adaptive Coverage Highlight Badge */}
                <div className="mt-8 max-w-xl w-full p-4 rounded-2xl bg-gradient-to-r from-violet-500/5 via-emerald-500/5 to-transparent border border-violet-500/20 flex items-start gap-3">
                    <Sparkles size={18} className="text-violet-400 shrink-0 mt-0.5" />
                    <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                        <strong className="text-[var(--text-main)]">Copertura Concettuale Adattiva: </strong>
                        {t('cardStudy.adaptiveNotice')}
                    </p>
                </div>
            </div>
        </div>
      );
  }

  if (isLoading) {
      return (
          <div className="flex flex-col items-center justify-center h-screen animate-fade-in p-6 text-center">
              <div className="relative mb-6">
                  <div className="w-24 h-24 rounded-full border-4 border-violet-500/30 border-t-violet-500 animate-spin"></div>
                  <div className="absolute inset-0 flex items-center justify-center animate-pulse">
                      <Brain size={32} className="text-violet-500" />
                  </div>
              </div>
              <h3 className="text-xl font-bold text-[var(--text-main)] mb-2">{loadingText}</h3>
              <p className="text-xs text-[var(--text-muted)] max-w-md">
                Estrazione di tutti i concetti, formule e principi dell'argomento per una copertura completa senza limiti arbitrari...
              </p>
          </div>
      );
  }

  if (mode === 'selection') {
      const sourceLabel = uploadedFiles.length > 0 
        ? `${uploadedFiles.length} file caricat${uploadedFiles.length === 1 ? 'o' : 'i'}: ${uploadedFiles.map(f => f.name).join(', ')}`
        : `Argomento personalizzato: ${topicFocus || 'Appunti di studio'}`;

      return (
          <div className="p-8 max-w-4xl mx-auto min-h-screen flex flex-col justify-center animate-scale-in">
              <h2 className="text-3xl font-bold text-center mb-2 text-[var(--text-main)]">{t('cardStudy.modeSelect')}</h2>
              
              <div className="text-center mb-6 flex flex-wrap items-center justify-center gap-2">
                  <span className="bg-[var(--bg-input)] px-3 py-1 rounded-full text-xs font-mono text-[var(--text-muted)] border border-[var(--border)] truncate max-w-md">
                      {sourceLabel}
                  </span>
              </div>

              {/* Editable Topic / Focus specification */}
              <div className="mb-6 p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)] max-w-xl mx-auto w-full">
                  <label className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] block mb-1.5 flex items-center gap-1.5">
                      <Target size={14} className="text-violet-400" />
                      {t('cardStudy.topicFocusLabel')}
                  </label>
                  <input 
                      type="text"
                      value={topicFocus}
                      onChange={(e) => setTopicFocus(e.target.value)}
                      placeholder={t('cardStudy.topicPlaceholder')}
                      className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl px-3 py-2 text-sm text-[var(--text-main)] outline-none focus:border-violet-500 transition-colors"
                  />
                  <span className="text-[11px] text-[var(--text-muted)] mt-1 block">
                      {t('cardStudy.topicFocusHint')}
                  </span>
              </div>

              {/* Informative Full-Coverage Banner */}
              <div className="mb-8 p-4 rounded-2xl bg-violet-500/10 border border-violet-500/20 max-w-xl mx-auto w-full flex items-start gap-3">
                  <Sparkles size={20} className="text-violet-400 shrink-0 mt-0.5" />
                  <div className="text-xs text-[var(--text-main)] leading-relaxed">
                      <strong className="text-violet-300 block mb-0.5">Copertura Concettuale Senza Limiti Fissi:</strong>
                      L'AI non si ferma a 20 domande o carte: genererà l'esatto numero necessario per coprire ogni singolo concetto, formula, definizione e caso particolare del materiale fornito.
                  </div>
              </div>

              {error && (
                <div className="max-w-xl mx-auto w-full mb-6 p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-sm flex items-center gap-3">
                    <AlertCircle size={18} className="shrink-0" />
                    <span>{error}</span>
                </div>
              )}

              <div className="grid md:grid-cols-2 gap-6 max-w-2xl mx-auto w-full">
                  <button 
                    onClick={handleGenerateFlashcards}
                    className="p-8 rounded-3xl bg-[var(--bg-card)] border border-[var(--border)] hover:border-violet-500 hover:shadow-2xl hover:shadow-violet-500/20 transition-all group text-left flex flex-col justify-between"
                  >
                      <div>
                          <div className="w-16 h-16 rounded-2xl bg-violet-500/10 text-violet-500 flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                              <Layers size={32} />
                          </div>
                          <h3 className="text-xl font-bold mb-2 text-[var(--text-main)]">{t('cardStudy.modeFlash')}</h3>
                          <p className="text-sm text-[var(--text-muted)] leading-relaxed mb-4">{t('cardStudy.descFlash')}</p>
                      </div>
                      <div className="text-xs font-bold text-violet-400 flex items-center gap-1.5 pt-3 border-t border-[var(--border)]">
                          <Check size={14} /> Tutte le flashcard necessarie per l'argomento
                      </div>
                  </button>

                  <button 
                    onClick={handleGenerateQuiz}
                    className="p-8 rounded-3xl bg-[var(--bg-card)] border border-[var(--border)] hover:border-emerald-500 hover:shadow-2xl hover:shadow-emerald-500/20 transition-all group text-left flex flex-col justify-between"
                  >
                      <div>
                          <div className="w-16 h-16 rounded-2xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                              <GraduationCap size={32} />
                          </div>
                          <h3 className="text-xl font-bold mb-2 text-[var(--text-main)]">{t('cardStudy.modeQuiz')}</h3>
                          <p className="text-sm text-[var(--text-muted)] leading-relaxed mb-4">{t('cardStudy.descQuiz')}</p>
                      </div>
                      <div className="text-xs font-bold text-emerald-400 flex items-center gap-1.5 pt-3 border-t border-[var(--border)]">
                          <Check size={14} /> Tutte le domande necessarie (0-30 scale)
                      </div>
                  </button>
              </div>

              <button onClick={resetAll} className="mt-8 text-[var(--text-muted)] hover:text-rose-500 flex items-center justify-center gap-2 text-sm transition-colors">
                  <X size={16} /> {t('cardStudy.cancel')}
              </button>
          </div>
      );
  }

  if (mode === 'flashcards') {
      if (sessionCompleted) {
          return (
              <div className="flex flex-col items-center justify-center h-screen animate-scale-in text-center p-8">
                  <div className="w-24 h-24 bg-emerald-500/10 text-emerald-500 rounded-full flex items-center justify-center mb-6">
                      <CheckCircle size={48} />
                  </div>
                  <h2 className="text-3xl font-bold text-[var(--text-main)] mb-2">{t('cardStudy.masteryReached')}</h2>
                  <p className="text-[var(--text-muted)] mb-8 max-w-md">
                      {t('cardStudy.allConceptsMastered')} (<strong className="text-emerald-400">{cards.length}</strong>)
                  </p>
                  <div className="flex items-center gap-3">
                    <button onClick={restartDeck} className="px-6 py-3 bg-violet-600 hover:bg-violet-500 text-white rounded-xl font-bold transition-colors flex items-center gap-2">
                        <RefreshCw size={16} /> {t('cardStudy.restartDeck')}
                    </button>
                    <button onClick={resetAll} className="px-6 py-3 bg-[var(--text-main)] text-[var(--bg-main)] rounded-xl font-bold hover:opacity-90">
                        {t('cardStudy.return')}
                    </button>
                  </div>
              </div>
          );
      }

      const currentCard = cards[currentCardIndex];

      return (
        <div className="p-8 max-w-5xl mx-auto min-h-screen flex flex-col">
            <PageHeader title={t('cardStudy.title')} icon={Layers} />
            <div className="flex-1 flex flex-col items-center justify-center py-6 w-full animate-scale-in relative">
                
                {/* Dynamic Conceptual Quantity Badge Bar */}
                <div className="absolute top-0 w-full max-w-2xl px-4 flex justify-between items-center text-xs font-mono text-[var(--text-muted)]">
                    <span className="flex items-center gap-1.5 text-violet-400 font-bold">
                        <Sparkles size={13} />
                        {cards.length} Carte (Copertura Completa Argomento)
                    </span>
                    <span>{cardQueue.length} {t('cardStudy.cardsLeft')}</span>
                </div>

                {isDemo && (
                    <div className="mb-4 bg-emerald-500/10 text-emerald-500 px-3 py-1 rounded-full text-xs font-bold border border-emerald-500/20 flex items-center gap-2">
                        <Sparkles size={12} /> {t('cardStudy.demoMode')}
                    </div>
                )}
                
                <div 
                    className="relative w-full max-w-2xl aspect-[3/2] group cursor-pointer mb-8" 
                    style={{ perspective: '1200px' }}
                    onClick={() => setIsFlipped(!isFlipped)}
                >
                    <div className="w-full h-full relative transition-transform duration-500 ease-in-out shadow-2xl rounded-3xl" style={{ transformStyle: 'preserve-3d', transform: isFlipped ? 'rotateY(180deg)' : 'rotateY(0deg)' }}>
                        {/* Front Side */}
                        <div className="absolute inset-0 w-full h-full bg-[var(--bg-card)] border border-[var(--border)] rounded-3xl flex flex-col p-8 md:p-12 z-10 shadow-lg" style={{ backfaceVisibility: 'hidden' }}>
                            <div className="flex justify-between items-center mb-4">
                                <div className="flex items-center gap-2">
                                    <div className="w-2 h-2 rounded-full bg-violet-500 animate-pulse"></div>
                                    <span className="text-xs font-mono text-[var(--text-muted)] uppercase tracking-widest">{t('cardStudy.front')}</span>
                                </div>
                                <Rotate3D size={16} className="text-[var(--text-muted)] opacity-50" />
                            </div>
                            <div className="flex-1 flex items-center justify-center text-center overflow-y-auto custom-scrollbar">
                                <div className="text-2xl md:text-3xl font-bold text-[var(--text-main)] leading-tight select-none">
                                    <RichText content={currentCard?.front || ""} />
                                </div>
                            </div>
                            <div className="mt-4 text-center text-[10px] text-[var(--text-muted)] uppercase tracking-wider opacity-60">{t('cardStudy.flip')}</div>
                        </div>
                        {/* Back Side */}
                        <div 
                            className="absolute inset-0 w-full h-full bg-[var(--bg-card)] border-2 border-emerald-500/40 rounded-3xl flex flex-col p-8 md:p-12 shadow-2xl z-10" 
                            style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}
                        >
                            <div className="flex justify-between items-center mb-4">
                                <div className="flex items-center gap-2">
                                    <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></div>
                                    <span className="text-xs font-mono font-bold text-emerald-500 uppercase tracking-widest">{t('cardStudy.back')}</span>
                                </div>
                                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                                    <CheckCircle size={12} />
                                    <span>{t('cardStudy.solution')}</span>
                                </div>
                            </div>
                            <div className="flex-1 flex items-center justify-center text-center w-full overflow-hidden">
                                <div className="text-lg md:text-xl font-medium text-[var(--text-main)] leading-relaxed overflow-y-auto max-h-full custom-scrollbar w-full px-2">
                                    <RichText content={currentCard?.back || ""} className="text-lg md:text-xl text-[var(--text-main)]" />
                                </div>
                            </div>
                            <div className="mt-4 text-center text-[10px] text-[var(--text-muted)] uppercase tracking-wider opacity-60">
                                {t('cardStudy.flip')}
                            </div>
                        </div>
                    </div>
                </div>

                <div className={`flex items-center gap-4 w-full max-w-md transition-all duration-300 ${isFlipped ? 'opacity-100 pointer-events-auto delay-300' : 'opacity-0 pointer-events-none'}`}>
                    <button 
                        onClick={(e) => { e.stopPropagation(); handleRateCard('again'); }} 
                        className="flex-1 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-500 hover:bg-rose-500 hover:text-white active:bg-rose-600 active:text-white transition-all font-bold flex flex-col items-center gap-1 group active:scale-95"
                    >
                        <ThumbsDown size={24} className="group-hover:scale-110 transition-transform text-current" />
                        <span className="text-xs uppercase tracking-wider">{t('cardStudy.again')}</span>
                    </button>
                    
                    <button 
                        onClick={(e) => { e.stopPropagation(); handleRateCard('good'); }} 
                        className="flex-1 p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-500 hover:bg-emerald-500 hover:text-white active:bg-emerald-600 active:text-white transition-all font-bold flex flex-col items-center gap-1 group active:scale-95"
                    >
                        <ThumbsUp size={24} className="group-hover:scale-110 transition-transform text-current" />
                        <span className="text-xs uppercase tracking-wider">{t('cardStudy.good')}</span>
                    </button>
                </div>

                <p className="mt-4 text-[10px] font-mono text-[var(--text-muted)] opacity-60">
                    {t('cardStudy.keyboardHint')}
                </p>

                <button onClick={resetAll} className="mt-4 text-xs text-[var(--text-muted)] hover:text-rose-500 transition-colors flex items-center gap-2 px-4 py-2 rounded-lg border border-transparent hover:border-rose-500/20">
                    <RefreshCw size={12}/> {t('cardStudy.discard')}
                </button>
            </div>
        </div>
      );
  }

  if (mode === 'quiz_taking') {
      const progressPercent = questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;

      return (
          <div className="p-8 max-w-4xl mx-auto min-h-screen flex flex-col animate-slide-up">
              {/* Header with full topic coverage info and progress */}
              <div className="mb-6 pb-4 border-b border-[var(--border)]">
                  <div className="flex items-center justify-between mb-3">
                      <div>
                          <h2 className="text-2xl font-bold text-[var(--text-main)] flex items-center gap-3">
                              <FileQuestion className="text-emerald-500"/> 
                              {t('cardStudy.modeQuiz')}
                          </h2>
                          <div className="flex items-center gap-2 mt-1">
                              <span className="text-xs font-mono text-emerald-400 font-bold flex items-center gap-1">
                                  <Sparkles size={12} />
                                  {questions.length} Domande (Copertura Completa Argomento)
                              </span>
                              {topicFocus && (
                                  <span className="text-xs text-[var(--text-muted)] truncate max-w-xs">• {topicFocus}</span>
                              )}
                          </div>
                      </div>
                      <button onClick={resetAll} className="text-[var(--text-muted)] hover:text-rose-500 p-2">
                          <X size={20}/>
                      </button>
                  </div>

                  {/* Progress Bar */}
                  <div className="space-y-1.5">
                      <div className="flex justify-between items-center text-xs text-[var(--text-muted)]">
                          <span>{t('cardStudy.examProgress')}: {answeredCount} di {questions.length} completate</span>
                          <span className="font-mono font-bold text-[var(--text-main)]">{progressPercent}%</span>
                      </div>
                      <div className="w-full h-1.5 bg-[var(--bg-input)] rounded-full overflow-hidden border border-[var(--border)]">
                          <div 
                              className="h-full bg-emerald-500 transition-all duration-300 rounded-full" 
                              style={{ width: `${progressPercent}%` }}
                          />
                      </div>
                  </div>
              </div>
              
              <div className="space-y-8 pb-24">
                  {questions.map((q, idx) => (
                      <div key={q.id} className="bg-[var(--bg-card)] p-6 rounded-2xl border border-[var(--border)] shadow-sm">
                          <div className="flex items-start justify-between gap-3 mb-4">
                              <div className="flex items-start gap-3 flex-1">
                                  <span className="bg-emerald-500/10 text-emerald-500 w-8 h-8 flex items-center justify-center rounded-lg font-bold text-sm border border-emerald-500/20 shrink-0">
                                      {idx + 1}
                                  </span>
                                  <div className="text-lg font-medium text-[var(--text-main)] pt-0.5 flex-1 leading-snug">
                                      <RichText content={q.question} />
                                  </div>
                              </div>
                              <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-1 rounded bg-[var(--bg-input)] text-[var(--text-muted)] border border-[var(--border)] shrink-0">
                                  {q.type === 'multiple_choice' ? t('cardStudy.multipleChoice') : t('cardStudy.openEnded')}
                              </span>
                          </div>
                          
                          {q.type === 'multiple_choice' ? (
                              <div className="grid grid-cols-1 gap-3 pl-11">
                                  {q.options?.map((opt, i) => {
                                      const isSelected = userAnswers[q.id] === opt;
                                      return (
                                          <label 
                                            key={i} 
                                            className={`flex items-center gap-3 p-4 rounded-xl border cursor-pointer transition-all ${isSelected ? 'bg-emerald-500/10 border-emerald-500' : 'bg-[var(--bg-input)] border-[var(--border)] hover:border-[var(--text-muted)]'}`}
                                          >
                                              <input 
                                                type="radio" 
                                                name={`q-${q.id}`} 
                                                className="hidden"
                                                checked={isSelected}
                                                onChange={() => setUserAnswers(prev => ({...prev, [q.id]: opt}))}
                                              />
                                              <div className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${isSelected ? 'border-emerald-500' : 'border-[var(--text-muted)]'}`}>
                                                  {isSelected && <div className="w-3 h-3 rounded-full bg-emerald-500"></div>}
                                              </div>
                                              <span className="text-sm text-[var(--text-main)] flex-1">
                                                  <RichText content={opt} />
                                              </span>
                                          </label>
                                      );
                                  })}
                              </div>
                          ) : (
                              <div className="pl-11">
                                  <textarea 
                                    className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl p-4 text-sm text-[var(--text-main)] focus:border-emerald-500 outline-none h-32 resize-none font-mono"
                                    placeholder="Scrivi la tua risposta analitica o codice qui..."
                                    value={userAnswers[q.id] || ''}
                                    onChange={(e) => setUserAnswers(prev => ({...prev, [q.id]: e.target.value}))}
                                  />
                              </div>
                          )}
                      </div>
                  ))}
              </div>

              <div className={`fixed bottom-0 right-0 p-4 bg-[var(--bg-card)]/95 backdrop-blur-md border-t border-[var(--border)] z-20 flex justify-center shadow-2xl transition-all duration-300 ${isFocusSessionActive ? 'left-0' : 'left-20 md:left-64'}`}>
                  <button 
                    onClick={submitQuiz}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white px-8 py-3 rounded-xl font-bold flex items-center gap-2 shadow-lg shadow-emerald-500/20 transition-all transform hover:scale-105"
                  >
                      <CheckCircle size={20} /> {t('cardStudy.submitExam')} ({answeredCount}/{questions.length})
                  </button>
              </div>
          </div>
      );
  }

  if (mode === 'quiz_results' && evaluation) {
      return (
          <div className="p-8 max-w-4xl mx-auto min-h-screen animate-fade-in pb-16">
              <div className="bg-[var(--bg-card)] p-8 rounded-3xl border border-[var(--border)] text-center mb-8 relative overflow-hidden">
                  <div className="absolute top-0 left-0 w-full h-2 bg-gradient-to-r from-rose-500 via-amber-500 to-emerald-500"></div>
                  <h2 className="text-sm font-bold text-[var(--text-muted)] uppercase tracking-widest mb-2">{t('cardStudy.score')}</h2>
                  <div className="text-6xl font-bold text-[var(--text-main)] mb-4 flex items-center justify-center gap-2">
                      {evaluation.score > 30 ? "30L" : evaluation.score}<span className="text-2xl text-[var(--text-muted)]">/30</span>
                  </div>
                  <p className="text-sm max-w-lg mx-auto bg-[var(--bg-input)] p-3 rounded-lg text-[var(--text-main)] italic">
                      "{evaluation.overallFeedback}"
                  </p>
                  <div className="mt-3 text-xs text-[var(--text-muted)] font-mono">
                      Esame valutato su {questions.length} domande complessive dell'argomento
                  </div>
              </div>

              <h3 className="text-xl font-bold text-[var(--text-main)] mb-6 flex items-center gap-2">
                  <FileText size={20} className="text-violet-500"/> {t('cardStudy.feedback')}
              </h3>
              
              <div className="space-y-6">
                  {questions.map((q, idx) => {
                      const correction = Array.isArray(evaluation.corrections) 
                        ? evaluation.corrections.find(c => c.questionId === q.id)
                        : null;
                      
                      if (!correction) return null;
                      
                      return (
                          <div key={q.id} className={`p-6 rounded-2xl border ${correction.isCorrect ? 'bg-emerald-500/5 border-emerald-500/30' : 'bg-rose-500/5 border-rose-500/30'}`}>
                              <div className="flex justify-between items-start mb-3">
                                  <div className="font-bold text-[var(--text-main)] flex-1 pr-4">
                                      <span className="text-xs font-mono text-[var(--text-muted)] mr-2">#{idx + 1}</span>
                                      <RichText content={q.question} />
                                  </div>
                                  {correction.isCorrect ? <CheckCircle className="text-emerald-500 shrink-0" size={24}/> : <X className="text-rose-500 shrink-0" size={24}/>}
                              </div>
                              
                              <div className="mb-4 p-3 bg-[var(--bg-card)] rounded-lg border border-[var(--border)]">
                                  <span className="text-xs font-bold text-[var(--text-muted)] uppercase block mb-1">{t('cardStudy.yourAnswer')}</span>
                                  <div className={`text-sm ${correction.isCorrect ? 'text-emerald-500' : 'text-rose-500'}`}>
                                      <RichText content={userAnswers[q.id] || "No answer"} />
                                  </div>
                              </div>

                              {correction.correctAnswer && (
                                  <div className="mb-4 p-3 bg-emerald-500/10 rounded-lg border border-emerald-500/20">
                                      <span className="text-xs font-bold text-emerald-600 uppercase block mb-1">{t('cardStudy.correctAnswer')}</span>
                                      <div className="text-sm text-emerald-700 dark:text-emerald-400">
                                          <RichText content={correction.correctAnswer} />
                                      </div>
                                  </div>
                              )}

                              <div className="text-sm text-[var(--text-muted)] leading-relaxed">
                                  <span className="font-bold">{t('cardStudy.professorNote')}: </span> 
                                  <RichText content={correction.feedback} />
                              </div>
                          </div>
                      );
                  })}
              </div>

              <div className="mt-12 text-center">
                  <button onClick={resetAll} className="px-8 py-3 bg-[var(--text-main)] text-[var(--bg-main)] rounded-xl font-bold hover:opacity-90 transition-opacity">
                      {t('cardStudy.return')}
                  </button>
              </div>
          </div>
      );
  }

  return null;
};

export default CardStudy;
