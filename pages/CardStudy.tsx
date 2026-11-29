import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { useStudy, generateId, getLocalDate } from '../context/StudyContext';
import { useAuth } from '../context/AuthContext';
import { useUI } from '../context/UIContext';
import {
  generateFlashcardsStream,
  generateQuiz,
  evaluateQuiz,
  FlashcardCoverageDepth,
  FlashcardProgressEvent
} from '../services/geminiService';
import {
  createFlashcard,
  isCardDue,
  previewSM2Intervals,
  exportCardsToCSV,
  parseCSVToCards,
  SM2Rating
} from '../utils/sm2';
import { isTTSSupported, speakText, stopSpeaking } from '../utils/speechUtils';
import {
  Layers, Upload, RefreshCw, Brain, Rotate3D, Sparkles, CheckCircle, GraduationCap, X,
  FileQuestion, FileText, PenLine, BookOpen, Target, AlertCircle, ArrowRight, Check,
  Plus, Trash2, Edit2, Download, FolderOpen, Search, Clock, ArrowLeft, Play, Save, Volume2, VolumeX, Headphones
} from 'lucide-react';
import PageHeader from '../components/PageHeader';
import { QuizQuestion, QuizEvaluation, Flashcard, FlashcardDeck } from '../types';
import RichText from '../components/RichText';

const DEMO_CARDS = [
  { front: "What is Active Recall?", back: "The practice of stimulating memory during the learning process by retrieving information without looking at notes." },
  { front: "Explain the Pomodoro Technique.", back: "A time management method using 25-minute intervals of work separated by 5-minute breaks." },
  { front: "What is Spaced Repetition?", back: "Reviewing material at systematic intervals that increase over time to exploit the psychological spacing effect." }
];

type StudyMode = 'upload' | 'selection' | 'flashcards' | 'deck_editor' | 'quiz_taking' | 'quiz_results';

const CardStudy = () => {
  const {
    t, settings, tests, addTest, isFocusSessionActive,
    decks, addDeck, updateDeck, deleteDeck, addCardsToDeck, updateCardInDeck, deleteCardFromDeck, reviewCardInDeck
  } = useStudy();
  const { updateUserStats } = useAuth();
  const { showToast, confirmDialog } = useUI();

  const isIt = settings.language === 'it';
  const todayStr = getLocalDate();

  const [mode, setMode] = useState<StudyMode>('upload');
  const [uploadTab, setUploadTab] = useState<'files' | 'topic'>('files');

  // Active Deck & Flashcard Study State
  const [activeDeckId, setActiveDeckId] = useState<string | null>(null);
  const [ephemeralCards, setEphemeralCards] = useState<Flashcard[]>([]);
  const [cardQueue, setCardQueue] = useState<string[]>([]);
  const [isFlipped, setIsFlipped] = useState(false);
  const [sessionCompleted, setSessionCompleted] = useState(false);
  const [sessionReviewedCount, setSessionReviewedCount] = useState(0);
  const [isDemo, setIsDemo] = useState(false);

  // Audio Flashcards (TTS) & Mobile Touch Swipe State
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [speechRate, setSpeechRate] = useState<number>(1);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const [swipeDeltaX, setSwipeDeltaX] = useState(0);
  const swipeConsumedRef = useRef(false);

  // Deck Creation / Editing State
  const [showNewDeckForm, setShowNewDeckForm] = useState(false);
  const [newDeckTitle, setNewDeckTitle] = useState('');
  const [newDeckSubject, setNewDeckSubject] = useState('');
  const [newDeckTestId, setNewDeckTestId] = useState('');

  // Editor Card State
  const [editorSearch, setEditorSearch] = useState('');
  const [newCardFront, setNewCardFront] = useState('');
  const [newCardBack, setNewCardBack] = useState('');
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [editFront, setEditFront] = useState('');
  const [editBack, setEditBack] = useState('');

  // Quiz States
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [userAnswers, setUserAnswers] = useState<Record<number, string>>({});
  const [evaluation, setEvaluation] = useState<QuizEvaluation | null>(null);

  // Topic / Files States
  const [topicFocus, setTopicFocus] = useState<string>('');
  const [textNotes, setTextNotes] = useState<string>('');
  const [uploadedFiles, setUploadedFiles] = useState<{ base64: string; mimeType: string; name: string }[]>([]);

  // UI States
  const [isLoading, setIsLoading] = useState(false);
  const [loadingText, setLoadingText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [coverageDepth, setCoverageDepth] = useState<FlashcardCoverageDepth>('exhaustive');
  const [genProgress, setGenProgress] = useState<FlashcardProgressEvent | null>(null);
  const [showExpandPanel, setShowExpandPanel] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const csvImportRef = useRef<HTMLInputElement>(null);
  const deckCsvImportRef = useRef<HTMLInputElement>(null);
  const expandFileInputRef = useRef<HTMLInputElement>(null);
  const quizStartTimeRef = useRef<number | null>(null);

  const activeDeck = useMemo(
    () => (activeDeckId ? decks.find(d => d.id === activeDeckId) || null : null),
    [decks, activeDeckId]
  );

  const studyCardsPool = activeDeck ? activeDeck.cards : ephemeralCards;
  const currentCardId = cardQueue.length > 0 ? cardQueue[0] : null;
  const currentCard = useMemo(
    () => (currentCardId ? studyCardsPool.find(c => c.id === currentCardId) || null : null),
    [studyCardsPool, currentCardId]
  );

  const shuffleStrings = (arr: string[]) => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  // --- START STUDYING A PERSISTENT DECK ---
  const startDeckStudy = (deck: FlashcardDeck, onlyDue: boolean) => {
    const pool = onlyDue ? deck.cards.filter(c => isCardDue(c, todayStr)) : deck.cards;
    const effectivePool = pool.length > 0 ? pool : deck.cards;
    if (effectivePool.length === 0) {
      showToast(t('cardStudy.emptyDeckWarning'), 'warning');
      setActiveDeckId(deck.id);
      setMode('deck_editor');
      return;
    }
    setActiveDeckId(deck.id);
    setIsDemo(false);
    setCardQueue(shuffleStrings(effectivePool.map(c => c.id)));
    setIsFlipped(false);
    setSessionCompleted(false);
    setSessionReviewedCount(0);
    setMode('flashcards');
  };

  // --- CREATE MANUAL DECK ---
  const handleCreateManualDeck = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDeckTitle.trim()) return;
    const linkedTest = tests.find(item => item.id === newDeckTestId);
    const deck: FlashcardDeck = {
      id: generateId(),
      title: newDeckTitle.trim(),
      subject: newDeckSubject.trim() || linkedTest?.subject || undefined,
      testId: newDeckTestId || undefined,
      cards: [],
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    addDeck(deck);
    setNewDeckTitle('');
    setNewDeckSubject('');
    setNewDeckTestId('');
    setShowNewDeckForm(false);
    setActiveDeckId(deck.id);
    setMode('deck_editor');
    showToast(t('cardStudy.deckCreated'), 'success');
  };

  // --- DELETE DECK ---
  const handleDeleteDeck = async (deck: FlashcardDeck) => {
    const ok = await confirmDialog({
      title: t('common.delete'),
      message: `${t('cardStudy.deleteDeckConfirm')} "${deck.title}"?`,
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      variant: 'danger'
    });
    if (!ok) return;
    deleteDeck(deck.id);
    if (activeDeckId === deck.id) {
      setActiveDeckId(null);
      setMode('upload');
    }
    showToast(t('cardStudy.deckDeleted'), 'info');
  };

  // --- CSV EXPORT (ANKI COMPATIBLE) ---
  const handleExportDeckCSV = (deck: FlashcardDeck) => {
    if (deck.cards.length === 0) {
      showToast(t('cardStudy.emptyDeckWarning'), 'warning');
      return;
    }
    const csv = exportCardsToCSV(deck.cards);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeName = deck.title.replace(/[^a-z0-9\-_]+/gi, '_').toLowerCase();
    a.download = `${safeName || 'mindflow_deck'}_anki.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(t('cardStudy.csvExported'), 'success');
  };

  // --- CSV IMPORT (NEW DECK OR INTO EXISTING DECK) ---
  const handleCSVImportFile = (e: React.ChangeEvent<HTMLInputElement>, targetDeckId?: string) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = String(ev.target?.result || '');
      const parsed = parseCSVToCards(text);
      if (parsed.length === 0) {
        showToast(t('cardStudy.csvImportError'), 'error');
        return;
      }

      const newCards: Flashcard[] = parsed.map(p => createFlashcard(generateId(), p.front, p.back, todayStr));

      if (targetDeckId) {
        addCardsToDeck(targetDeckId, newCards);
        showToast(`${newCards.length} ${t('cardStudy.cardsImported')}`, 'success');
      } else {
        const deckName = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Imported Deck';
        const deck: FlashcardDeck = {
          id: generateId(),
          title: deckName,
          subject: 'CSV Import',
          cards: newCards,
          createdAt: Date.now(),
          updatedAt: Date.now()
        };
        addDeck(deck);
        setActiveDeckId(deck.id);
        setMode('deck_editor');
        showToast(`${newCards.length} ${t('cardStudy.cardsImported')}`, 'success');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // --- SHARED FILE READER HELPER ---
  const readFilesToUploads = async (files: File[]) => {
    const newUploads: { base64: string; mimeType: string; name: string }[] = [];
    const promises = files.map((file: File) => new Promise<void>((resolve, reject) => {
      const reader = new FileReader();
      let mimeType = file.type;
      const ext = file.name.split('.').pop()?.toLowerCase();

      if (!mimeType || mimeType === '') {
        if (['js', 'jsx', 'ts', 'tsx', 'mjs'].includes(ext || '')) mimeType = 'text/javascript';
        else if (['md', 'txt', 'csv'].includes(ext || '')) mimeType = 'text/plain';
        else if (['c', 'cpp', 'h', 'hpp'].includes(ext || '')) mimeType = 'text/x-c';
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
    return newUploads;
  };

  // --- FILE UPLOAD FOR AI GENERATION ---
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    setIsDemo(false);

    if (e.target.files && e.target.files.length > 0) {
      const files = Array.from(e.target.files);
      try {
        const newUploads = await readFilesToUploads(files);
        setUploadedFiles(prev => [...prev, ...newUploads]);
        if (!topicFocus && files[0]?.name) {
          setTopicFocus(files[0].name.replace(/\.[^/.]+$/, ''));
        }
        setMode('selection');
      } catch (err: any) {
        setError(err.message || 'Error processing files');
      }
      e.target.value = '';
    }
  };

  const handleTopicContinue = () => {
    if (!topicFocus.trim() && !textNotes.trim()) {
      setError(isIt ? 'Inserisci almeno un argomento o incolla degli appunti.' : 'Please enter a topic or paste study notes.');
      return;
    }
    setError(null);
    setMode('selection');
  };

  const getPayloadFiles = () => {
    if (uploadedFiles.length > 0) return uploadedFiles;
    const content = (topicFocus + (textNotes ? '\n\n' + textNotes : '')).trim();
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
    } catch {
      return [];
    }
  };

  // --- AI FLASHCARD GENERATION (2-STAGE EXHAUSTIVE + LIVE PROGRESS) ---
  const handleGenerateFlashcards = async () => {
    const payloadFiles = getPayloadFiles();
    if (payloadFiles.length === 0 && !topicFocus.trim() && !textNotes.trim()) {
      setError(isIt ? 'Inserisci un argomento o carica dei file.' : 'Please provide a topic or upload files.');
      return;
    }
    setIsLoading(true);
    setLoadingText(t('cardStudy.generating'));
    setGenProgress(null);
    setError(null);
    try {
      const { cards: generated } = await generateFlashcardsStream(
        payloadFiles,
        settings.language,
        topicFocus || textNotes,
        { coverageDepth },
        (progress) => setGenProgress(progress)
      );
      if (generated.length === 0) {
        throw new Error(isIt ? 'Nessuna flashcard generata. Prova a dettagliare l\'argomento.' : 'Could not generate cards.');
      }

      const deckTitle = topicFocus.trim() || uploadedFiles[0]?.name.replace(/\.[^/.]+$/, '') || (isIt ? 'Mazzo AI' : 'AI Study Deck');
      const flashcardItems: Flashcard[] = generated.map(c => createFlashcard(generateId(), c.front, c.back, todayStr));
      const newDeck: FlashcardDeck = {
        id: generateId(),
        title: deckTitle,
        subject: topicFocus.trim() ? topicFocus.trim().slice(0, 28) : undefined,
        cards: flashcardItems,
        createdAt: Date.now(),
        updatedAt: Date.now()
      };

      addDeck(newDeck);
      setActiveDeckId(newDeck.id);
      setIsDemo(false);
      setCardQueue(shuffleStrings(flashcardItems.map(c => c.id)));
      setSessionCompleted(false);
      setSessionReviewedCount(0);
      setIsFlipped(false);
      setMode('flashcards');
      updateUserStats(15, ['flashcard_fanatic']);
      showToast(`${t('cardStudy.deckSavedToLibrary')} "${deckTitle}" (${flashcardItems.length})`, 'success');
    } catch (err: any) {
      setError(err.message || 'Failed to generate.');
    } finally {
      setIsLoading(false);
      setGenProgress(null);
    }
  };

  // --- AI GAP-FILLER: APPEND MISSING FLASHCARDS TO EXISTING DECK ---
  const handleExpandDeckWithAI = async (
    targetDeck: FlashcardDeck,
    filesOverride?: { base64: string; mimeType: string; name: string }[]
  ) => {
    const sourceFiles = filesOverride && filesOverride.length > 0 ? filesOverride : uploadedFiles;
    const topicHint = [targetDeck.title, targetDeck.subject].filter(Boolean).join(' — ');
    const payloadFiles = sourceFiles.map(({ base64, mimeType }) => ({ base64, mimeType }));

    setIsLoading(true);
    setLoadingText(t('cardStudy.expandDeckTitle'));
    setGenProgress(null);
    setError(null);
    setShowExpandPanel(false);
    try {
      const { cards: newGenerated } = await generateFlashcardsStream(
        payloadFiles,
        settings.language,
        topicHint,
        {
          coverageDepth: 'exhaustive',
          existingFronts: targetDeck.cards.map(c => c.front),
        },
        (progress) => setGenProgress(progress)
      );

      if (newGenerated.length === 0) {
        showToast(t('cardStudy.noMissingCardsFound'), 'info');
      } else {
        const flashcardItems: Flashcard[] = newGenerated.map(c =>
          createFlashcard(generateId(), c.front, c.back, todayStr)
        );
        addCardsToDeck(targetDeck.id, flashcardItems);
        showToast(`+${flashcardItems.length} ${t('cardStudy.missingCardsAdded')}`, 'success');
      }
      setMode('deck_editor');
    } catch (err: any) {
      showToast(err.message || 'Failed to generate missing cards.', 'error');
    } finally {
      setIsLoading(false);
      setGenProgress(null);
    }
  };

  const handleExpandFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, targetDeck: FlashcardDeck) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const files = Array.from(e.target.files);
    e.target.value = '';
    try {
      const uploads = await readFilesToUploads(files);
      setUploadedFiles(uploads);
      await handleExpandDeckWithAI(targetDeck, uploads);
    } catch (err: any) {
      showToast(err.message || 'Error reading file.', 'error');
    }
  };

  // --- SM-2 CARD RATING ---
  const handleRateCard = useCallback((rating: SM2Rating) => {
    if (!currentCardId) return;
    stopSpeaking();
    setIsSpeaking(false);
    setIsFlipped(false);
    setSwipeDeltaX(0);

    if (activeDeckId) {
      reviewCardInDeck(activeDeckId, currentCardId, rating);
    }

    setTimeout(() => {
      setSessionReviewedCount(c => c + 1);
      setCardQueue(prev => {
        if (prev.length === 0) return prev;
        const current = prev[0];
        const rest = prev.slice(1);
        if (rating === 'again') {
          const insertIndex = Math.min(rest.length, 3);
          return [...rest.slice(0, insertIndex), current, ...rest.slice(insertIndex)];
        }
        return rest;
      });
    }, 150);
  }, [currentCardId, activeDeckId, reviewCardInDeck]);

  // --- AUDIO FLASHCARDS (TTS) ---
  const handleSpeakCurrentSide = useCallback(() => {
    if (!currentCard) return;
    if (isSpeaking) {
      stopSpeaking();
      setIsSpeaking(false);
      return;
    }
    if (!isTTSSupported()) {
      showToast(t('cardStudy.ttsNotSupported'), 'warning');
      return;
    }
    const textToSpeak = isFlipped ? currentCard.back : currentCard.front;
    speakText(
      textToSpeak,
      settings.language,
      speechRate,
      () => setIsSpeaking(true),
      () => setIsSpeaking(false)
    );
  }, [currentCard, isFlipped, isSpeaking, settings.language, speechRate, showToast, t]);

  // Auto-read side when Audio Mode is enabled
  useEffect(() => {
    if (mode !== 'flashcards' || sessionCompleted || !autoSpeak || !currentCard) return;
    const textToSpeak = isFlipped ? currentCard.back : currentCard.front;
    const timer = setTimeout(() => {
      speakText(
        textToSpeak,
        settings.language,
        speechRate,
        () => setIsSpeaking(true),
        () => setIsSpeaking(false)
      );
    }, 220);
    return () => {
      clearTimeout(timer);
      stopSpeaking();
      setIsSpeaking(false);
    };
  }, [mode, sessionCompleted, autoSpeak, currentCard?.id, isFlipped, settings.language, speechRate]);

  // Stop speech on unmount or leaving flashcards mode
  useEffect(() => {
    if (mode !== 'flashcards') {
      stopSpeaking();
      setIsSpeaking(false);
    }
    return () => {
      stopSpeaking();
    };
  }, [mode]);

  // --- MOBILE SWIPE GESTURES ON FLASHCARD ---
  const handleCardTouchStart = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
    swipeConsumedRef.current = false;
  };

  const handleCardTouchMove = (e: React.TouchEvent) => {
    if (!touchStartRef.current) return;
    const touch = e.touches[0];
    if (!touch) return;
    const dx = touch.clientX - touchStartRef.current.x;
    const dy = touch.clientY - touchStartRef.current.y;
    // Engage horizontal swipe only if predominantly horizontal
    if (Math.abs(dx) > 16 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      setSwipeDeltaX(Math.max(-160, Math.min(160, dx)));
    }
  };

  const handleCardTouchEnd = () => {
    if (!touchStartRef.current) return;
    const dx = swipeDeltaX;
    touchStartRef.current = null;
    if (Math.abs(dx) >= 90) {
      swipeConsumedRef.current = true;
      handleRateCard(dx > 0 ? 'good' : 'again');
    } else {
      if (Math.abs(dx) > 16) swipeConsumedRef.current = true;
      setSwipeDeltaX(0);
    }
  };

  // Mark session complete cleanly via effect
  useEffect(() => {
    if (mode === 'flashcards' && cardQueue.length === 0 && studyCardsPool.length > 0 && !sessionCompleted) {
      setSessionCompleted(true);
      if (activeDeckId && sessionReviewedCount > 0) {
        updateUserStats(Math.min(60, sessionReviewedCount * 3));
      }
    }
  }, [mode, cardQueue.length, studyCardsPool.length, sessionCompleted, activeDeckId, sessionReviewedCount, updateUserStats]);

  // Keyboard shortcuts during SM-2 Flashcard study: Space = Flip, 1/2/3/4 = Again/Hard/Good/Easy
  useEffect(() => {
    if (mode !== 'flashcards' || sessionCompleted) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setIsFlipped(prev => !prev);
      } else if (isFlipped && e.key === '1') {
        e.preventDefault();
        handleRateCard('again');
      } else if (isFlipped && e.key === '2') {
        e.preventDefault();
        handleRateCard('hard');
      } else if (isFlipped && e.key === '3') {
        e.preventDefault();
        handleRateCard('good');
      } else if (isFlipped && e.key === '4') {
        e.preventDefault();
        handleRateCard('easy');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, sessionCompleted, isFlipped, handleRateCard]);

  const restartDeckStudy = () => {
    const ids = studyCardsPool.map(c => c.id);
    setCardQueue(shuffleStrings(ids));
    setIsFlipped(false);
    setSessionCompleted(false);
    setSessionReviewedCount(0);
  };

  // --- QUIZ GENERATION & EVALUATION ---
  const handleGenerateQuiz = async () => {
    const payloadFiles = getPayloadFiles();
    if (payloadFiles.length === 0 && !topicFocus.trim() && !textNotes.trim()) {
      setError(isIt ? 'Inserisci un argomento o carica dei file.' : 'Please provide a topic or upload files.');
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
      if (newQuestions.length === 0) {
        throw new Error(isIt ? 'Nessuna domanda generata. Prova a dettagliare l\'argomento.' : 'Could not generate quiz.');
      }
      setQuestions(newQuestions);
      setUserAnswers({});
      quizStartTimeRef.current = Date.now();
      setMode('quiz_taking');
    } catch (err: any) {
      setError(err.message || 'Failed to generate.');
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

      const subjectName = topicFocus.trim() || (uploadedFiles[0]?.name ? uploadedFiles[0].name.replace(/\.[^/.]+$/, '') : 'AI Practice');
      const elapsedMins = quizStartTimeRef.current
        ? Math.max(5, Math.min(180, Math.round((Date.now() - quizStartTimeRef.current) / 60000)))
        : Math.max(5, Math.round(questions.length * 1.5));
      quizStartTimeRef.current = null;

      addTest({
        id: generateId(),
        title: `AI Sim: ${subjectName.substring(0, 18)}${subjectName.length > 18 ? '...' : ''}`,
        subject: subjectName.substring(0, 15),
        date: getLocalDate(),
        grade: result.score,
        maxScore: 30,
        cfu: 2,
        readiness: 10,
        type: 'simulation',
        durationMinutes: elapsedMins,
        completedAt: Date.now()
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
      setError(err.message || 'Failed to grade.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleLoadDemo = () => {
    const demoItems = DEMO_CARDS.map((c, idx) => createFlashcard(`demo-${idx}`, c.front, c.back, todayStr));
    setActiveDeckId(null);
    setEphemeralCards(demoItems);
    setError(null);
    setCardQueue(demoItems.map(c => c.id));
    setIsFlipped(false);
    setSessionCompleted(false);
    setSessionReviewedCount(0);
    setIsDemo(true);
    setMode('flashcards');
  };

  const resetAll = () => {
    setActiveDeckId(null);
    setEphemeralCards([]);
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

  const answeredCount = Object.keys(userAnswers).filter(
    k => typeof userAnswers[Number(k)] === 'string' && userAnswers[Number(k)].trim().length > 0
  ).length;

  // --- DECK EDITOR HANDLERS ---
  const handleAddCardManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDeck || !newCardFront.trim() || !newCardBack.trim()) return;
    const card = createFlashcard(generateId(), newCardFront, newCardBack, todayStr);
    addCardsToDeck(activeDeck.id, [card]);
    setNewCardFront('');
    setNewCardBack('');
    showToast(t('cardStudy.cardAdded'), 'success');
  };

  const handleSaveCardEdit = (cardId: string) => {
    if (!activeDeck || !editFront.trim() || !editBack.trim()) return;
    updateCardInDeck(activeDeck.id, cardId, { front: editFront.trim(), back: editBack.trim() });
    setEditingCardId(null);
    showToast(t('cardStudy.cardUpdated'), 'success');
  };

  // =========================================================================
  // VIEW 1: LIBRARY + AI GENERATOR HUB
  // =========================================================================
  if (mode === 'upload') {
    const totalDueAll = decks.reduce((acc, d) => acc + d.cards.filter(c => isCardDue(c, todayStr)).length, 0);

    return (
      <div className="px-4 pt-3 pb-6 sm:p-6 md:p-8 max-w-6xl mx-auto min-h-[calc(100dvh-5rem)] md:min-h-screen flex flex-col animate-fade-in">
        <PageHeader title={t('cardStudy.title')} icon={Layers} subtitle={t('cardStudy.subtitle')} />

        {error && (
          <div className="mb-6 p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-sm flex items-center gap-3 animate-fade-in">
            <AlertCircle size={18} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* PERSISTENT FLASHCARD LIBRARY (SM-2) */}
        <section className="mb-10">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5">
              <FolderOpen size={18} className="text-violet-500" />
              <h2 className="text-lg font-bold text-[var(--text-main)]">{t('cardStudy.libraryTitle')}</h2>
              <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-[var(--bg-input)] border border-[var(--border)] text-[var(--text-muted)]">
                {decks.length}
              </span>
              {totalDueAll > 0 && (
                <span className="text-xs font-mono font-bold px-2.5 py-0.5 rounded-full bg-violet-500/15 text-violet-400 border border-violet-500/30">
                  {totalDueAll} {t('cardStudy.dueToday')}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="file"
                ref={csvImportRef}
                className="hidden"
                accept=".csv,.txt,.tsv"
                onChange={(e) => handleCSVImportFile(e)}
              />
              <button
                onClick={() => csvImportRef.current?.click()}
                className="px-3 py-2 rounded-xl text-xs font-bold bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[var(--text-main)] border border-[var(--border)] flex items-center gap-1.5 transition-colors"
              >
                <Upload size={14} className="text-emerald-500" />
                {t('cardStudy.importCsv')}
              </button>
              <button
                onClick={() => setShowNewDeckForm(!showNewDeckForm)}
                className="px-3.5 py-2 rounded-xl text-xs font-bold bg-violet-600 hover:bg-violet-500 text-white flex items-center gap-1.5 transition-colors shadow-lg shadow-violet-500/20"
              >
                <Plus size={14} />
                {t('cardStudy.newDeck')}
              </button>
            </div>
          </div>

          {showNewDeckForm && (
            <form
              onSubmit={handleCreateManualDeck}
              className="mb-5 p-4 rounded-2xl bg-[var(--bg-card)] border border-violet-500/30 shadow-sm grid sm:grid-cols-4 gap-3 items-end animate-slide-up"
            >
              <div className="sm:col-span-2">
                <label className="text-[10px] uppercase font-bold text-[var(--text-muted)] block mb-1">{t('cardStudy.deckTitleLabel')}</label>
                <input
                  autoFocus
                  value={newDeckTitle}
                  onChange={e => setNewDeckTitle(e.target.value)}
                  placeholder={t('cardStudy.deckTitlePlaceholder')}
                  className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl px-3 py-2 text-sm text-[var(--text-main)] focus:border-violet-500 outline-none"
                  required
                />
              </div>
              <div>
                <label className="text-[10px] uppercase font-bold text-[var(--text-muted)] block mb-1">{t('projects.subjectPlaceholder')}</label>
                <input
                  value={newDeckSubject}
                  onChange={e => setNewDeckSubject(e.target.value)}
                  placeholder={isIt ? 'es. Analisi 1' : 'e.g. Calculus'}
                  className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl px-3 py-2 text-sm text-[var(--text-main)] focus:border-violet-500 outline-none"
                />
              </div>
              <div className="flex gap-2">
                <button type="submit" className="flex-1 bg-violet-600 hover:bg-violet-500 text-white py-2 px-3 rounded-xl text-xs font-bold transition-colors">
                  {t('common.save')}
                </button>
                <button type="button" onClick={() => setShowNewDeckForm(false)} className="p-2 rounded-xl bg-[var(--bg-input)] text-[var(--text-muted)] hover:text-[var(--text-main)] border border-[var(--border)]">
                  <X size={16} />
                </button>
              </div>
              {tests.length > 0 && (
                <div className="sm:col-span-4">
                  <label className="text-[10px] uppercase font-bold text-[var(--text-muted)] block mb-1">{t('cardStudy.linkExamOptional')}</label>
                  <select
                    value={newDeckTestId}
                    onChange={e => setNewDeckTestId(e.target.value)}
                    className="w-full sm:w-72 bg-[var(--bg-input)] border border-[var(--border)] rounded-xl px-3 py-1.5 text-xs text-[var(--text-main)] focus:border-violet-500 outline-none"
                  >
                    <option value="">—</option>
                    {tests.filter(item => item.type !== 'simulation').map(exam => (
                      <option key={exam.id} value={exam.id}>{exam.title} ({exam.date})</option>
                    ))}
                  </select>
                </div>
              )}
            </form>
          )}

          {decks.length === 0 ? (
            <div className="p-8 rounded-2xl border border-dashed border-[var(--border)] bg-[var(--bg-card)]/40 text-center">
              <Layers size={28} className="mx-auto mb-2 text-[var(--text-muted)] opacity-40" />
              <p className="text-sm font-medium text-[var(--text-main)]">{t('cardStudy.noDecksYet')}</p>
              <p className="text-xs text-[var(--text-muted)] mt-1">{t('cardStudy.noDecksHint')}</p>
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {decks.map(deck => {
                const dueCount = deck.cards.filter(c => isCardDue(c, todayStr)).length;
                const masteredCount = deck.cards.filter(c => c.repetitions >= 2).length;
                const masteryPct = deck.cards.length > 0 ? Math.round((masteredCount / deck.cards.length) * 100) : 0;
                const linkedExam = deck.testId ? tests.find(x => x.id === deck.testId) : null;

                return (
                  <div
                    key={deck.id}
                    className="bg-[var(--bg-card)] border border-[var(--border)] hover:border-violet-500/40 rounded-2xl p-5 flex flex-col justify-between transition-all shadow-sm group"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div className="min-w-0">
                          <h3 className="font-bold text-base text-[var(--text-main)] truncate">{deck.title}</h3>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            {deck.subject && (
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-violet-500/10 text-violet-400 border border-violet-500/20 font-medium">
                                {deck.subject}
                              </span>
                            )}
                            {linkedExam && (
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-400 border border-rose-500/20 font-mono">
                                🎓 {linkedExam.title}
                              </span>
                            )}
                          </div>
                        </div>

                        {dueCount > 0 ? (
                          <span className="text-[10px] font-mono font-bold px-2 py-1 rounded-lg bg-violet-500/15 text-violet-400 border border-violet-500/30 shrink-0">
                            {dueCount} {t('cardStudy.dueShort')}
                          </span>
                        ) : (
                          <span className="text-[10px] font-mono font-bold px-2 py-1 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0">
                            ✓ {t('cardStudy.caughtUp')}
                          </span>
                        )}
                      </div>

                      <div className="mt-3 mb-4">
                        <div className="flex justify-between text-[11px] text-[var(--text-muted)] mb-1">
                          <span>{deck.cards.length} {t('cardStudy.cardsCount')}</span>
                          <span className="font-mono">{masteryPct}% {t('cardStudy.mastered')}</span>
                        </div>
                        <div className="h-1.5 w-full bg-[var(--bg-input)] rounded-full overflow-hidden">
                          <div className="h-full bg-violet-500 transition-all duration-500" style={{ width: `${masteryPct}%` }} />
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 pt-3 border-t border-[var(--border)]">
                      <button
                        onClick={() => startDeckStudy(deck, dueCount > 0)}
                        className="flex-1 py-2 px-3 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Play size={13} fill="currentColor" />
                        {dueCount > 0 ? `${t('cardStudy.reviewNow')} (${dueCount})` : t('cardStudy.studyAll')}
                      </button>
                      <button
                        onClick={() => { setActiveDeckId(deck.id); setEditorSearch(''); setMode('deck_editor'); }}
                        className="p-2 rounded-xl bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-main)] border border-[var(--border)] transition-colors"
                        title={t('cardStudy.editDeck')}
                      >
                        <Edit2 size={14} />
                      </button>
                      <button
                        onClick={() => handleExportDeckCSV(deck)}
                        className="p-2 rounded-xl bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-emerald-400 border border-[var(--border)] transition-colors"
                        title={t('cardStudy.exportCsv')}
                      >
                        <Download size={14} />
                      </button>
                      <button
                        onClick={() => handleDeleteDeck(deck)}
                        className="p-2 rounded-xl bg-[var(--bg-input)] hover:bg-rose-500/15 text-[var(--text-muted)] hover:text-rose-400 border border-[var(--border)] transition-colors"
                        title={t('common.delete')}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* AI GENERATOR SECTION */}
        <section className="pt-8 border-t border-[var(--border)]">
          <div className="flex items-center justify-center gap-2 mb-6">
            <Sparkles size={18} className="text-violet-500" />
            <h2 className="text-lg font-bold text-[var(--text-main)]">{t('cardStudy.aiGeneratorTitle')}</h2>
          </div>

          <div className="flex flex-col items-center">
            <div className="flex items-center gap-2 bg-[var(--bg-input)] p-1.5 rounded-2xl border border-[var(--border)] mb-6 max-w-md w-full">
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
                className="w-full max-w-xl border-2 border-dashed border-[var(--border)] rounded-3xl p-5 sm:p-8 flex flex-col items-center justify-center bg-[var(--bg-card)] hover:bg-[var(--bg-input)] cursor-pointer transition-all duration-300 group hover:border-violet-500/50"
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
                <div className="w-16 h-16 rounded-full bg-[var(--bg-input)] flex items-center justify-center mb-4 shadow-inner border border-[var(--border)] group-hover:scale-110 transition-transform">
                  <Upload size={30} className="text-[var(--text-muted)] group-hover:text-violet-500 transition-colors" />
                </div>
                <h3 className="text-xl font-bold text-[var(--text-main)] mb-1.5">{t('cardStudy.upload')}</h3>
                <p className="text-[var(--text-muted)] max-w-sm text-center text-xs leading-relaxed mb-4">{t('cardStudy.empty')}</p>

                <div className="pt-3 border-t border-[var(--border)] w-full text-center" onClick={(e) => e.stopPropagation()}>
                  <button onClick={handleLoadDemo} className="text-xs text-emerald-500 hover:underline flex items-center justify-center gap-1 w-full">
                    <Sparkles size={12} /> {t('cardStudy.loadDemo')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="w-full max-w-xl bg-[var(--bg-card)] border border-[var(--border)] rounded-3xl p-6 shadow-sm">
                <div className="flex items-center gap-3 mb-5 pb-4 border-b border-[var(--border)]">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
                    <BookOpen size={20} />
                  </div>
                  <div>
                    <h3 className="font-bold text-base text-[var(--text-main)]">{t('cardStudy.enterTopicOrNotes')}</h3>
                    <p className="text-xs text-[var(--text-muted)]">{t('cardStudy.topicFocusHint')}</p>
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
                    <label className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] block mb-1.5">{t('cardStudy.notesOptional')}</label>
                    <textarea
                      value={textNotes}
                      onChange={(e) => setTextNotes(e.target.value)}
                      placeholder={t('cardStudy.textNotesPlaceholder')}
                      rows={4}
                      className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl p-4 text-xs font-mono text-[var(--text-main)] outline-none focus:border-emerald-500 transition-colors resize-none leading-relaxed"
                    />
                  </div>

                  <button
                    onClick={handleTopicContinue}
                    className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3 px-4 rounded-xl flex items-center justify-center gap-2 transition-all shadow-lg shadow-emerald-500/20"
                  >
                    <span>{t('cardStudy.continueToMode')}</span>
                    <ArrowRight size={16} />
                  </button>
                </div>
              </div>
            )}

            <div className="mt-6 max-w-xl w-full p-4 rounded-2xl bg-gradient-to-r from-violet-500/5 via-emerald-500/5 to-transparent border border-violet-500/20 flex items-start gap-3">
              <Sparkles size={18} className="text-violet-400 shrink-0 mt-0.5" />
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                {t('cardStudy.adaptiveNotice')}
              </p>
            </div>
          </div>
        </section>
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: DECK EDITOR (ADD / EDIT / DELETE CARDS, CSV IMPORT/EXPORT)
  // =========================================================================
  if (mode === 'deck_editor' && activeDeck) {
    const filteredCards = activeDeck.cards.filter(c => {
      const q = editorSearch.trim().toLowerCase();
      if (!q) return true;
      return c.front.toLowerCase().includes(q) || c.back.toLowerCase().includes(q);
    });
    const dueCount = activeDeck.cards.filter(c => isCardDue(c, todayStr)).length;

    return (
      <div className="px-4 pt-3 pb-10 sm:p-6 md:p-8 max-w-5xl mx-auto min-h-[calc(100dvh-5rem)] md:min-h-screen animate-fade-in">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6 pb-4 border-b border-[var(--border)]">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMode('upload')}
              className="p-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
            >
              <ArrowLeft size={18} />
            </button>
            <div className="min-w-0">
              <input
                value={activeDeck.title}
                onChange={e => updateDeck(activeDeck.id, { title: e.target.value })}
                className="text-xl font-bold bg-transparent text-[var(--text-main)] outline-none border-b border-transparent focus:border-violet-500 truncate w-full"
              />
              <div className="flex items-center gap-2 mt-1">
                <input
                  value={activeDeck.subject || ''}
                  onChange={e => updateDeck(activeDeck.id, { subject: e.target.value })}
                  placeholder={t('projects.subjectPlaceholder')}
                  className="text-xs bg-transparent text-[var(--text-muted)] outline-none border-b border-transparent focus:border-violet-500"
                />
                <span className="text-[11px] font-mono text-violet-400">
                  • {activeDeck.cards.length} {t('cardStudy.cardsCount')} ({dueCount} {t('cardStudy.dueShort')})
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="file"
              ref={deckCsvImportRef}
              className="hidden"
              accept=".csv,.txt,.tsv"
              onChange={(e) => handleCSVImportFile(e, activeDeck.id)}
            />
            <input
              type="file"
              ref={expandFileInputRef}
              className="hidden"
              multiple
              accept="application/pdf,image/*,text/*,.md,.txt,.js,.ts,.py,.java,.c,.cpp,.h,.hpp,.cs,.html,.css,.json,.sql"
              onChange={(e) => handleExpandFileUpload(e, activeDeck)}
            />
            <button
              onClick={() => setShowExpandPanel(prev => !prev)}
              className={`px-3 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 transition-colors ${
                showExpandPanel
                  ? 'bg-violet-500/15 border-violet-500/40 text-violet-400'
                  : 'bg-[var(--bg-card)] border-[var(--border)] hover:border-violet-500/40 text-[var(--text-main)]'
              }`}
            >
              <Sparkles size={13} className="text-violet-400" /> {t('cardStudy.expandDeckBtn')}
            </button>
            <button
              onClick={() => deckCsvImportRef.current?.click()}
              className="px-3 py-2 rounded-xl text-xs font-bold bg-[var(--bg-card)] border border-[var(--border)] hover:bg-[var(--bg-hover)] text-[var(--text-main)] flex items-center gap-1.5"
            >
              <Upload size={13} className="text-emerald-500" /> {t('cardStudy.importCsv')}
            </button>
            <button
              onClick={() => handleExportDeckCSV(activeDeck)}
              className="px-3 py-2 rounded-xl text-xs font-bold bg-[var(--bg-card)] border border-[var(--border)] hover:bg-[var(--bg-hover)] text-[var(--text-main)] flex items-center gap-1.5"
            >
              <Download size={13} className="text-blue-400" /> {t('cardStudy.exportCsv')}
            </button>
            <button
              onClick={() => startDeckStudy(activeDeck, dueCount > 0)}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-violet-600 hover:bg-violet-500 text-white flex items-center gap-1.5 shadow-lg shadow-violet-500/20"
            >
              <Play size={13} fill="currentColor" /> {dueCount > 0 ? `${t('cardStudy.reviewNow')} (${dueCount})` : t('cardStudy.studyAll')}
            </button>
          </div>
        </div>

        {/* AI Gap-Filler Panel */}
        {showExpandPanel && (
          <div className="mb-6 p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-violet-500/10 via-fuchsia-500/5 to-transparent border border-violet-500/30 animate-scale-in space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[var(--text-main)] flex items-center gap-2">
                  <Sparkles size={15} className="text-violet-400" />
                  {t('cardStudy.expandDeckTitle')}
                </h3>
                <p className="text-xs text-[var(--text-muted)] mt-1 leading-relaxed">
                  {t('cardStudy.expandDeckHint')}
                </p>
              </div>
              <button
                onClick={() => setShowExpandPanel(false)}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-input)]"
              >
                <X size={15} />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {uploadedFiles.length > 0 && (
                <button
                  onClick={() => handleExpandDeckWithAI(activeDeck, uploadedFiles)}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold bg-violet-600 hover:bg-violet-500 text-white flex items-center gap-1.5 shadow-md shadow-violet-500/20"
                >
                  <Sparkles size={13} />
                  <span className="truncate max-w-[240px]">
                    {t('cardStudy.expandUseCurrentFiles')} ({uploadedFiles[0].name}{uploadedFiles.length > 1 ? ` +${uploadedFiles.length - 1}` : ''})
                  </span>
                </button>
              )}
              <button
                onClick={() => expandFileInputRef.current?.click()}
                className="px-3.5 py-2 rounded-xl text-xs font-bold bg-[var(--bg-card)] border border-violet-500/40 hover:bg-violet-500/10 text-[var(--text-main)] flex items-center gap-1.5"
              >
                <Upload size={13} className="text-violet-400" /> {t('cardStudy.expandUploadPdf')}
              </button>
              <button
                onClick={() => handleExpandDeckWithAI(activeDeck, [])}
                className="px-3.5 py-2 rounded-xl text-xs font-bold bg-[var(--bg-input)] border border-[var(--border)] hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-main)] flex items-center gap-1.5"
              >
                <Brain size={13} /> {t('cardStudy.expandByTopic')}
              </button>
            </div>
          </div>
        )}

        {/* Add New Card Form */}
        <form onSubmit={handleAddCardManual} className="mb-8 p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)] shadow-sm space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
            <Plus size={14} className="text-violet-500" /> {t('cardStudy.addCard')}
          </h3>
          <div className="grid md:grid-cols-2 gap-3">
            <textarea
              value={newCardFront}
              onChange={e => setNewCardFront(e.target.value)}
              placeholder={`${t('cardStudy.front')} (Markdown / LaTeX)...`}
              rows={2}
              className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl p-3 text-sm text-[var(--text-main)] focus:border-violet-500 outline-none resize-none"
            />
            <textarea
              value={newCardBack}
              onChange={e => setNewCardBack(e.target.value)}
              placeholder={`${t('cardStudy.back')} (Markdown / LaTeX)...`}
              rows={2}
              className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl p-3 text-sm text-[var(--text-main)] focus:border-violet-500 outline-none resize-none"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={!newCardFront.trim() || !newCardBack.trim()}
              className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 transition-colors"
            >
              <Plus size={14} /> {t('cardStudy.addCard')}
            </button>
          </div>
        </form>

        {/* Search & Cards List */}
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="relative flex-1 max-w-sm">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              value={editorSearch}
              onChange={e => setEditorSearch(e.target.value)}
              placeholder={t('cardStudy.searchCards')}
              className="w-full bg-[var(--bg-card)] border border-[var(--border)] rounded-xl pl-9 pr-3 py-2 text-xs text-[var(--text-main)] focus:border-violet-500 outline-none"
            />
          </div>
          <span className="text-xs font-mono text-[var(--text-muted)]">
            {filteredCards.length} / {activeDeck.cards.length}
          </span>
        </div>

        {filteredCards.length === 0 ? (
          <div className="p-10 text-center rounded-2xl border border-dashed border-[var(--border)] text-sm text-[var(--text-muted)]">
            {t('cardStudy.noCardsInDeck')}
          </div>
        ) : (
          <div className="space-y-3">
            {filteredCards.map((card, idx) => {
              const due = isCardDue(card, todayStr);
              const isEditing = editingCardId === card.id;
              return (
                <div key={card.id} className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)] hover:border-violet-500/30 transition-all">
                  {isEditing ? (
                    <div className="space-y-3">
                      <div className="grid md:grid-cols-2 gap-3">
                        <textarea
                          autoFocus
                          value={editFront}
                          onChange={e => setEditFront(e.target.value)}
                          rows={3}
                          className="w-full bg-[var(--bg-input)] border border-violet-500 rounded-xl p-3 text-sm text-[var(--text-main)] outline-none resize-none"
                        />
                        <textarea
                          value={editBack}
                          onChange={e => setEditBack(e.target.value)}
                          rows={3}
                          className="w-full bg-[var(--bg-input)] border border-violet-500 rounded-xl p-3 text-sm text-[var(--text-main)] outline-none resize-none"
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <button onClick={() => setEditingCardId(null)} className="px-3 py-1.5 rounded-lg bg-[var(--bg-input)] text-xs text-[var(--text-muted)]">
                          {t('common.cancel')}
                        </button>
                        <button onClick={() => handleSaveCardEdit(card.id)} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold flex items-center gap-1">
                          <Save size={12} /> {t('common.save')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-4">
                      <div className="grid md:grid-cols-2 gap-4 flex-1 min-w-0">
                        <div className="min-w-0">
                          <span className="text-[10px] font-mono uppercase text-[var(--text-muted)] block mb-1">#{idx + 1} · {t('cardStudy.front')}</span>
                          <div className="text-sm font-medium text-[var(--text-main)] break-words">
                            <RichText content={card.front} />
                          </div>
                        </div>
                        <div className="min-w-0 md:border-l md:border-[var(--border)] md:pl-4">
                          <span className="text-[10px] font-mono uppercase text-emerald-500 block mb-1">{t('cardStudy.back')}</span>
                          <div className="text-sm text-[var(--text-main)]/90 break-words">
                            <RichText content={card.back} />
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-2 shrink-0">
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => { setEditingCardId(card.id); setEditFront(card.front); setEditBack(card.back); }}
                            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-input)] transition-colors"
                            title={t('common.edit')}
                          >
                            <Edit2 size={14} />
                          </button>
                          <button
                            onClick={() => deleteCardFromDeck(activeDeck.id, card.id)}
                            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                            title={t('common.delete')}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                        <span className={`text-[10px] font-mono px-2 py-0.5 rounded border flex items-center gap-1 ${due ? 'bg-violet-500/10 text-violet-400 border-violet-500/20' : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border)]'}`}>
                          <Clock size={10} />
                          {due ? t('cardStudy.dueShort') : card.nextReviewDate}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // LOADING SCREEN (WITH LIVE MULTI-STAGE FLASHCARD PROGRESS)
  // =========================================================================
  if (isLoading) {
    const progressPct = genProgress
      ? genProgress.phase === 'analyzing'
        ? 14
        : genProgress.phase === 'mapped'
          ? 24
          : genProgress.totalBatches > 0
            ? Math.min(96, Math.round(24 + (genProgress.completedBatches / genProgress.totalBatches) * 72))
            : 50
      : null;

    const stageSubtitle = genProgress
      ? genProgress.phase === 'analyzing'
        ? t('cardStudy.progressAnalyzing')
        : genProgress.phase === 'mapped'
          ? t('cardStudy.progressMapped')
          : `${t('cardStudy.progressGenerating')} ${Math.min(genProgress.completedBatches + (genProgress.completedBatches < genProgress.totalBatches ? 1 : 0), genProgress.totalBatches)}/${genProgress.totalBatches}${genProgress.currentSection ? `: ${genProgress.currentSection}` : ''}`
      : t('cardStudy.adaptiveNotice');

    return (
      <div className="flex flex-col items-center justify-center min-h-[calc(100dvh-5rem)] md:h-screen animate-fade-in p-6 text-center">
        <div className="relative mb-6">
          <div className="w-24 h-24 rounded-full border-4 border-violet-500/30 border-t-violet-500 animate-spin" />
          <div className="absolute inset-0 flex items-center justify-center animate-pulse">
            <Brain size={32} className="text-violet-500" />
          </div>
        </div>
        <h3 className="text-xl font-bold text-[var(--text-main)] mb-2">{loadingText}</h3>
        <p className="text-xs text-[var(--text-muted)] max-w-md leading-relaxed">{stageSubtitle}</p>

        {genProgress && progressPct !== null && (
          <div className="mt-5 w-full max-w-sm space-y-3">
            <div className="h-2 w-full bg-[var(--bg-input)] rounded-full overflow-hidden border border-[var(--border)]">
              <div
                className="h-full bg-gradient-to-r from-violet-500 to-fuchsia-500 transition-all duration-500 rounded-full"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-mono">
              {genProgress.totalConcepts > 0 && (
                <span className="px-2.5 py-1 rounded-full bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-muted)]">
                  {genProgress.totalConcepts} {t('cardStudy.progressConceptsFound')}
                </span>
              )}
              {genProgress.cardsCount > 0 && (
                <span className="px-2.5 py-1 rounded-full bg-violet-500/15 border border-violet-500/30 text-violet-400 font-bold">
                  ✨ {genProgress.cardsCount} {t('cardStudy.progressCardsGenerated')}
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // MODE SELECTION (AFTER UPLOAD OR TOPIC ENTRY)
  // =========================================================================
  if (mode === 'selection') {
    const sourceLabel = uploadedFiles.length > 0
      ? `${uploadedFiles.length} file: ${uploadedFiles.map(f => f.name).join(', ')}`
      : `${topicFocus || (isIt ? 'Appunti di studio' : 'Study Notes')}`;

    const depthOptions: { id: FlashcardCoverageDepth; title: string; desc: string; recommended?: boolean }[] = [
      {
        id: 'standard',
        title: t('cardStudy.coverageStandardTitle'),
        desc: t('cardStudy.coverageStandardDesc'),
      },
      {
        id: 'complete',
        title: t('cardStudy.coverageCompleteTitle'),
        desc: t('cardStudy.coverageCompleteDesc'),
      },
      {
        id: 'exhaustive',
        title: t('cardStudy.coverageExhaustiveTitle'),
        desc: t('cardStudy.coverageExhaustiveDesc'),
        recommended: true,
      },
    ];

    return (
      <div className="px-4 pt-3 pb-6 sm:p-6 md:p-8 max-w-4xl mx-auto min-h-[calc(100dvh-5rem)] md:min-h-screen flex flex-col justify-center animate-scale-in">
        <h2 className="text-3xl font-bold text-center mb-2 text-[var(--text-main)]">{t('cardStudy.modeSelect')}</h2>

        <div className="text-center mb-5 flex flex-wrap items-center justify-center gap-2">
          <span className="bg-[var(--bg-input)] px-3 py-1 rounded-full text-xs font-mono text-[var(--text-muted)] border border-[var(--border)] truncate max-w-md">
            {sourceLabel}
          </span>
        </div>

        <div className="mb-4 p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)] max-w-2xl mx-auto w-full">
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
          <span className="text-[11px] text-[var(--text-muted)] mt-1 block">{t('cardStudy.topicFocusHint')}</span>
        </div>

        {/* Coverage Depth Selector */}
        <div className="mb-6 p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)] max-w-2xl mx-auto w-full">
          <label className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2.5 flex items-center gap-1.5">
            <Sparkles size={14} className="text-violet-400" />
            {t('cardStudy.coverageLabel')}
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {depthOptions.map(opt => {
              const active = coverageDepth === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCoverageDepth(opt.id)}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    active
                      ? 'bg-violet-500/12 border-violet-500 ring-1 ring-violet-500/40'
                      : 'bg-[var(--bg-input)] border-[var(--border)] hover:border-violet-500/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5 mb-1">
                    <span className={`text-xs font-bold ${active ? 'text-violet-400' : 'text-[var(--text-main)]'}`}>
                      {opt.title}
                    </span>
                    {opt.recommended && (
                      <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-violet-500/20 text-violet-400">
                        {t('cardStudy.recommendedBadge')}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] leading-snug">{opt.desc}</p>
                </button>
              );
            })}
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
              <Check size={14} /> {t('cardStudy.autoSaveLibrary')}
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
              <Check size={14} /> 0–30 AI Grading
            </div>
          </button>
        </div>

        <button onClick={resetAll} className="mt-8 text-[var(--text-muted)] hover:text-rose-500 flex items-center justify-center gap-2 text-sm transition-colors">
          <X size={16} /> {t('cardStudy.cancel')}
        </button>
      </div>
    );
  }

  // =========================================================================
  // FLASHCARD SM-2 STUDY VIEW
  // =========================================================================
  if (mode === 'flashcards') {
    if (sessionCompleted) {
      return (
        <div className="flex flex-col items-center justify-center h-screen animate-scale-in text-center p-8">
          <div className="w-24 h-24 bg-emerald-500/10 text-emerald-500 rounded-full flex items-center justify-center mb-6">
            <CheckCircle size={48} />
          </div>
          <h2 className="text-3xl font-bold text-[var(--text-main)] mb-2">{t('cardStudy.masteryReached')}</h2>
          <p className="text-[var(--text-muted)] mb-8 max-w-md">
            {t('cardStudy.allConceptsMastered')} (<strong className="text-emerald-400">{sessionReviewedCount || studyCardsPool.length}</strong>)
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button onClick={restartDeckStudy} className="px-6 py-3 bg-violet-600 hover:bg-violet-500 text-white rounded-xl font-bold transition-colors flex items-center gap-2">
              <RefreshCw size={16} /> {t('cardStudy.restartDeck')}
            </button>
            {activeDeck && (
              <button onClick={() => setMode('deck_editor')} className="px-6 py-3 bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-main)] rounded-xl font-bold hover:bg-[var(--bg-hover)] flex items-center gap-2">
                <Edit2 size={16} /> {t('cardStudy.editDeck')}
              </button>
            )}
            <button onClick={resetAll} className="px-6 py-3 bg-[var(--text-main)] text-[var(--bg-main)] rounded-xl font-bold hover:opacity-90">
              {t('cardStudy.return')}
            </button>
          </div>
        </div>
      );
    }

    const intervals = currentCard ? previewSM2Intervals(currentCard, settings.language) : null;

    return (
      <div className="px-4 pt-3 pb-6 sm:p-6 md:p-8 max-w-5xl mx-auto min-h-[calc(100dvh-5rem)] md:min-h-screen flex flex-col">
        <PageHeader title={activeDeck ? activeDeck.title : t('cardStudy.title')} icon={Layers} subtitle={activeDeck?.subject} />
        <div className="flex-1 flex flex-col items-center justify-center py-4 sm:py-6 w-full animate-scale-in relative">
          {/* Top info & Audio Flashcards controls */}
          <div className="w-full max-w-2xl px-1 mb-4 flex flex-wrap justify-between items-center gap-2 text-xs font-mono text-[var(--text-muted)]">
            <span className="flex items-center gap-1.5 text-violet-400 font-bold">
              <Sparkles size={13} />
              SM-2 · {cardQueue.length}/{studyCardsPool.length} {t('cardStudy.cardsLeft')}
            </span>

            <div className="flex items-center gap-1.5">
              <button
                onClick={handleSpeakCurrentSide}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 transition-colors ${
                  isSpeaking
                    ? 'bg-violet-500/20 text-violet-300 border-violet-500/40'
                    : 'bg-[var(--bg-card)] text-[var(--text-main)] border-[var(--border)] hover:border-violet-500/40'
                }`}
                title={isSpeaking ? t('cardStudy.stopAudio') : t('cardStudy.listen')}
              >
                {isSpeaking ? <VolumeX size={13} /> : <Volume2 size={13} />}
                <span>{isSpeaking ? t('cardStudy.stopAudio') : t('cardStudy.listen')}</span>
              </button>

              <button
                onClick={() => setAutoSpeak(!autoSpeak)}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 transition-colors ${
                  autoSpeak
                    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35'
                    : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border)] hover:text-[var(--text-main)]'
                }`}
                title={t('cardStudy.audioMode')}
              >
                <Headphones size={13} />
                <span className="hidden sm:inline">{t('cardStudy.audioMode')}</span>
              </button>

              <button
                onClick={() => setSpeechRate(r => (r === 1 ? 1.2 : r === 1.2 ? 0.85 : 1))}
                className="px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--bg-card)] text-[10px] font-mono text-[var(--text-muted)] hover:text-[var(--text-main)]"
                title="Speed"
              >
                {speechRate}x
              </button>
            </div>
          </div>

          {isDemo && (
            <div className="mb-4 bg-emerald-500/10 text-emerald-500 px-3 py-1 rounded-full text-xs font-bold border border-emerald-500/20 flex items-center gap-2">
              <Sparkles size={12} /> {t('cardStudy.demoMode')}
            </div>
          )}

          <div
            className="relative w-full max-w-2xl min-h-[290px] sm:min-h-[360px] aspect-[4/3] sm:aspect-[3/2] group cursor-pointer mb-5 sm:mb-8 touch-pan-y select-none"
            style={{
              perspective: '1200px',
              transform: swipeDeltaX !== 0 ? `translateX(${swipeDeltaX}px) rotate(${swipeDeltaX * 0.04}deg)` : undefined,
              transition: swipeDeltaX === 0 ? 'transform 0.25s ease-out' : 'none',
            }}
            onTouchStart={handleCardTouchStart}
            onTouchMove={handleCardTouchMove}
            onTouchEnd={handleCardTouchEnd}
            onClick={() => {
              if (swipeConsumedRef.current) {
                swipeConsumedRef.current = false;
                return;
              }
              setIsFlipped(!isFlipped);
            }}
          >
            {/* Swipe directional visual feedback pill */}
            {swipeDeltaX > 40 && (
              <div className="absolute -top-3 right-4 z-30 px-3 py-1 rounded-full bg-emerald-500 text-white text-xs font-bold shadow-lg animate-fade-in">
                {t('cardStudy.good')} →
              </div>
            )}
            {swipeDeltaX < -40 && (
              <div className="absolute -top-3 left-4 z-30 px-3 py-1 rounded-full bg-rose-500 text-white text-xs font-bold shadow-lg animate-fade-in">
                ← {t('cardStudy.again')}
              </div>
            )}
            <div
              className="w-full h-full relative transition-transform duration-500 ease-in-out shadow-2xl rounded-3xl"
              style={{ transformStyle: 'preserve-3d', transform: isFlipped ? 'rotateY(180deg)' : 'rotateY(0deg)' }}
            >
              {/* Front Side */}
              <div className="absolute inset-0 w-full h-full bg-[var(--bg-card)] border border-[var(--border)] rounded-3xl flex flex-col p-5 sm:p-8 md:p-12 z-10 shadow-lg" style={{ backfaceVisibility: 'hidden' }}>
                <div className="flex justify-between items-center mb-3 sm:mb-4">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-violet-500 animate-pulse" />
                    <span className="text-xs font-mono text-[var(--text-muted)] uppercase tracking-widest">{t('cardStudy.front')}</span>
                  </div>
                  <Rotate3D size={16} className="text-[var(--text-muted)] opacity-50" />
                </div>
                <div className="flex-1 flex items-center justify-center text-center overflow-y-auto custom-scrollbar">
                  <div className="text-xl sm:text-2xl md:text-3xl font-bold text-[var(--text-main)] leading-snug sm:leading-tight select-none">
                    <RichText content={currentCard?.front || ''} />
                  </div>
                </div>
                <div className="mt-3 sm:mt-4 text-center text-[10px] text-[var(--text-muted)] uppercase tracking-wider opacity-60">{t('cardStudy.flip')}</div>
              </div>

              {/* Back Side */}
              <div
                className="absolute inset-0 w-full h-full bg-[var(--bg-card)] border-2 border-emerald-500/40 rounded-3xl flex flex-col p-5 sm:p-8 md:p-12 shadow-2xl z-10"
                style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}
              >
                <div className="flex justify-between items-center mb-3 sm:mb-4">
                  <div className="flex items-center gap-2">
                    <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                    <span className="text-xs font-mono font-bold text-emerald-500 uppercase tracking-widest">{t('cardStudy.back')}</span>
                  </div>
                  <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono font-semibold bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                    <CheckCircle size={12} />
                    <span>{t('cardStudy.solution')}</span>
                  </div>
                </div>
                <div className="flex-1 flex items-center justify-center text-center w-full overflow-hidden">
                  <div className="text-base sm:text-lg md:text-xl font-medium text-[var(--text-main)] leading-relaxed overflow-y-auto max-h-full custom-scrollbar w-full px-1 sm:px-2">
                    <RichText content={currentCard?.back || ''} className="text-base sm:text-lg md:text-xl text-[var(--text-main)]" />
                  </div>
                </div>
                <div className="mt-3 sm:mt-4 text-center text-[10px] text-[var(--text-muted)] uppercase tracking-wider opacity-60">{t('cardStudy.flip')}</div>
              </div>
            </div>
          </div>

          {/* 4 SM-2 Anki-style Rating Buttons (2x2 on mobile, 4x1 on tablet/desktop) */}
          <div className={`grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5 w-full max-w-2xl transition-all duration-300 ${isFlipped ? 'opacity-100 pointer-events-auto delay-200' : 'opacity-0 pointer-events-none'}`}>
            {[
              { id: 'again' as SM2Rating, keyHint: '1', label: t('cardStudy.again'), cls: 'bg-rose-500/10 border-rose-500/30 text-rose-500 hover:bg-rose-500 hover:text-white' },
              { id: 'hard' as SM2Rating, keyHint: '2', label: t('cardStudy.hard'), cls: 'bg-amber-500/10 border-amber-500/30 text-amber-500 hover:bg-amber-500 hover:text-black' },
              { id: 'good' as SM2Rating, keyHint: '3', label: t('cardStudy.good'), cls: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-500 hover:bg-emerald-500 hover:text-white' },
              { id: 'easy' as SM2Rating, keyHint: '4', label: t('cardStudy.easy'), cls: 'bg-blue-500/10 border-blue-500/30 text-blue-400 hover:bg-blue-500 hover:text-white' },
            ].map(btn => (
              <button
                key={btn.id}
                onClick={(e) => { e.stopPropagation(); handleRateCard(btn.id); }}
                className={`p-3.5 rounded-xl border transition-all font-bold flex flex-col items-center gap-0.5 active:scale-95 ${btn.cls}`}
              >
                <span className="text-xs uppercase tracking-wider">{btn.label}</span>
                <span className="text-[10px] font-mono opacity-75">{intervals ? intervals[btn.id] : ''}</span>
              </button>
            ))}
          </div>

          <p className="mt-4 text-[10px] font-mono text-[var(--text-muted)] opacity-60 text-center">
            <span className="hidden sm:inline">{t('cardStudy.sm2KeyboardHint')}</span>
            <span className="sm:hidden">{t('cardStudy.swipeHint')}</span>
          </p>

          <div className="flex items-center gap-3 mt-4">
            {activeDeck && (
              <button onClick={() => setMode('deck_editor')} className="text-xs text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--border)]">
                <Edit2 size={12} /> {t('cardStudy.editDeck')}
              </button>
            )}
            <button onClick={resetAll} className="text-xs text-[var(--text-muted)] hover:text-rose-500 transition-colors flex items-center gap-1.5 px-3 py-2 rounded-lg border border-transparent hover:border-rose-500/20">
              <ArrowLeft size={12} /> {t('cardStudy.return')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // SIMULATED EXAM VIEWS
  // =========================================================================
  if (mode === 'quiz_taking') {
    const progressPercent = questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;

    return (
      <div className="px-4 pt-3 pb-24 sm:p-6 md:p-8 max-w-4xl mx-auto min-h-[calc(100dvh-5rem)] md:min-h-screen flex flex-col animate-slide-up">
        <div className="mb-6 pb-4 border-b border-[var(--border)]">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-2xl font-bold text-[var(--text-main)] flex items-center gap-3">
                <FileQuestion className="text-emerald-500" />
                {t('cardStudy.modeQuiz')}
              </h2>
              <div className="flex items-center gap-2 mt-1">
                <span className="text-xs font-mono text-emerald-400 font-bold flex items-center gap-1">
                  <Sparkles size={12} />
                  {questions.length} {t('cardStudy.questionsWord')}
                </span>
                {topicFocus && (
                  <span className="text-xs text-[var(--text-muted)] truncate max-w-xs">• {topicFocus}</span>
                )}
              </div>
            </div>
            <button onClick={resetAll} className="text-[var(--text-muted)] hover:text-rose-500 p-2">
              <X size={20} />
            </button>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between items-center text-xs text-[var(--text-muted)]">
              <span>{t('cardStudy.examProgress')}: {answeredCount} / {questions.length}</span>
              <span className="font-mono font-bold text-[var(--text-main)]">{progressPercent}%</span>
            </div>
            <div className="w-full h-1.5 bg-[var(--bg-input)] rounded-full overflow-hidden border border-[var(--border)]">
              <div className="h-full bg-emerald-500 transition-all duration-300 rounded-full" style={{ width: `${progressPercent}%` }} />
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
                          onChange={() => setUserAnswers(prev => ({ ...prev, [q.id]: opt }))}
                        />
                        <div className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${isSelected ? 'border-emerald-500' : 'border-[var(--text-muted)]'}`}>
                          {isSelected && <div className="w-3 h-3 rounded-full bg-emerald-500" />}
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
                    placeholder={t('cardStudy.openEndedPlaceholder')}
                    value={userAnswers[q.id] || ''}
                    onChange={(e) => setUserAnswers(prev => ({ ...prev, [q.id]: e.target.value }))}
                  />
                </div>
              )}
            </div>
          ))}
        </div>

        <div className={`fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom))] md:bottom-0 right-0 p-3 sm:p-4 bg-[var(--bg-card)]/95 backdrop-blur-md border-t border-[var(--border)] z-20 flex justify-center shadow-2xl transition-all duration-300 ${isFocusSessionActive ? 'left-0' : 'left-0 md:left-64'}`}>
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
      <div className="px-4 pt-3 pb-10 sm:p-6 md:p-8 max-w-4xl mx-auto min-h-[calc(100dvh-5rem)] md:min-h-screen animate-fade-in">
        <div className="bg-[var(--bg-card)] p-5 sm:p-8 rounded-3xl border border-[var(--border)] text-center mb-6 sm:mb-8 relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-2 bg-gradient-to-r from-rose-500 via-amber-500 to-emerald-500" />
          <h2 className="text-sm font-bold text-[var(--text-muted)] uppercase tracking-widest mb-2">{t('cardStudy.score')}</h2>
          <div className="text-6xl font-bold text-[var(--text-main)] mb-4 flex items-center justify-center gap-2">
            {evaluation.score > 30 ? '30L' : evaluation.score}<span className="text-2xl text-[var(--text-muted)]">/30</span>
          </div>
          <p className="text-sm max-w-lg mx-auto bg-[var(--bg-input)] p-3 rounded-lg text-[var(--text-main)] italic">
            "{evaluation.overallFeedback}"
          </p>
        </div>

        <h3 className="text-xl font-bold text-[var(--text-main)] mb-6 flex items-center gap-2">
          <FileText size={20} className="text-violet-500" /> {t('cardStudy.feedback')}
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
                  {correction.isCorrect ? <CheckCircle className="text-emerald-500 shrink-0" size={24} /> : <X className="text-rose-500 shrink-0" size={24} />}
                </div>

                <div className="mb-4 p-3 bg-[var(--bg-card)] rounded-lg border border-[var(--border)]">
                  <span className="text-xs font-bold text-[var(--text-muted)] uppercase block mb-1">{t('cardStudy.yourAnswer')}</span>
                  <div className={`text-sm ${correction.isCorrect ? 'text-emerald-500' : 'text-rose-500'}`}>
                    <RichText content={userAnswers[q.id] || '—'} />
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
