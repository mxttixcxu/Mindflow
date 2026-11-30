import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { useStudy, generateId, getLocalDate } from '../context/StudyContext';
import { useAuth } from '../context/AuthContext';
import { useUI } from '../context/UIContext';
import {
  generateFlashcardsStream,
  generateQuiz,
  evaluateQuiz,
  semanticGradeAnswer,
  uploadFileRawToGemini,
  FlashcardCoverageDepth,
  FlashcardProgressEvent
} from '../services/geminiService';
import {
  ORAL_MEDIA_ACCEPT,
  inferMediaMimeType,
  fileToBase64,
  categorizeMedia,
  formatFileSize,
  extractDroppedFiles
} from '../utils/mediaFiles';
import {
  createFlashcard,
  isCardDue,
  isCardLeech,
  previewFSRSIntervals,
  computeExamCountdownBudget,
  hasClozeSyntax,
  extractClozeAnswers,
  renderClozeFront,
  renderClozeRevealed,
  exportCardsToCSV,
  parseCSVToCards,
  SM2Rating
} from '../utils/sm2';
import { isTTSSupported, speakNatural, stopSpeaking } from '../utils/speechUtils';
import VaultPickerModal, { resolveVaultDocumentForAI } from '../components/VaultPickerModal';
import OralExamView from '../components/cardstudy/OralExamView';
import ImageOcclusionModal from '../components/cardstudy/ImageOcclusionModal';
import PodcastModal from '../components/cardstudy/PodcastModal';
import {
  Layers, Upload, RefreshCw, Brain, Rotate3D, Sparkles, CheckCircle, GraduationCap, X,
  FileQuestion, FileText, PenLine, BookOpen, Target, AlertCircle, ArrowRight, Check,
  Plus, Trash2, Edit2, Download, FolderOpen, Search, Clock, ArrowLeft, Play, Save,
  Volume2, VolumeX, Headphones, Mic, FolderArchive, Image as ImageIcon, Keyboard,
  History, ShieldAlert, Shuffle, Car, Loader2, MessageSquare, Code2, Copy,
  Film, Music, FileSpreadsheet, FolderPlus
} from 'lucide-react';
import PageHeader from '../components/PageHeader';
import {
  QuizQuestion, QuizEvaluation, Flashcard, FlashcardDeck,
  VaultDocument, ConfidenceLevel, OcclusionMask, WrittenExamMode, ExamDifficulty
} from '../types';
import RichText from '../components/RichText';

const DEMO_CARDS = [
  { front: 'What is Active Recall?', back: 'The practice of stimulating memory during the learning process by retrieving information without looking at notes.' },
  { front: 'The {{c1::Pomodoro Technique}} uses {{c2::25-minute}} focus blocks.', back: 'Time-boxed focused intervals separated by short breaks to prevent cognitive fatigue.' },
  { front: 'What is Spaced Repetition (FSRS-5)?', back: 'Scheduling reviews right before memory retrievability drops below your target retention (e.g., 90%).' }
];

type StudyMode = 'upload' | 'selection' | 'flashcards' | 'deck_editor' | 'quiz_taking' | 'quiz_results' | 'oral_exam';

interface QueueEntry {
  deckId: string | null;
  cardId: string;
}

interface UploadedStudyFile {
  id: string;
  base64?: string;
  uri?: string;
  mimeType: string;
  name: string;
  sizeBytes?: number;
}

const renderStudyMediaIcon = (mimeType: string, size = 14) => {
  const kind = categorizeMedia(mimeType);
  if (kind === 'image') return <ImageIcon size={size} className="shrink-0 text-blue-400" />;
  if (kind === 'video') return <Film size={size} className="shrink-0 text-purple-400" />;
  if (kind === 'audio') return <Music size={size} className="shrink-0 text-emerald-400" />;
  if (kind === 'office') return <FileSpreadsheet size={size} className="shrink-0 text-cyan-400" />;
  if (kind === 'text') return <Code2 size={size} className="shrink-0 text-indigo-400" />;
  return <FileText size={size} className="shrink-0 text-violet-400" />;
};

const CardStudy = () => {
  const {
    t, settings, tests, addTest, isFocusSessionActive,
    decks, addDeck, updateDeck, deleteDeck, addCardsToDeck, updateCardInDeck, deleteCardFromDeck, reviewCardInDeck,
    vaultDocuments, updateVaultDocument, quizAttempts, addQuizAttempt, deleteQuizAttempt, recordCalibrationEntry
  } = useStudy();
  const { updateUserStats } = useAuth();
  const { showToast, confirmDialog } = useUI();
  const location = useLocation();
  const navigate = useNavigate();

  const isIt = settings.language === 'it';
  const todayStr = getLocalDate();

  const [mode, setMode] = useState<StudyMode>('upload');
  const [uploadTab, setUploadTab] = useState<'files' | 'topic'>('files');
  const [showHistorySection, setShowHistorySection] = useState(false);

  // Active Deck & Flashcard Study State (supports both Single Deck AND Interleaved Multi-Deck!)
  const [activeDeckId, setActiveDeckId] = useState<string | null>(null);
  const [isInterleaved, setIsInterleaved] = useState(false);
  const [cramMode, setCramMode] = useState(false);
  const [ephemeralCards, setEphemeralCards] = useState<Flashcard[]>([]);
  const [cardQueue, setCardQueue] = useState<QueueEntry[]>([]);
  const [totalSessionCards, setTotalSessionCards] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [sessionCompleted, setSessionCompleted] = useState(false);
  const [sessionReviewedCount, setSessionReviewedCount] = useState(0);
  const [isDemo, setIsDemo] = useState(false);

  // High-Yield Study Modes: Confidence, Type-Answer + AI Check, Image Occlusion Reveal, Commute Mode
  const [cardConfidence, setCardConfidence] = useState<ConfidenceLevel | null>(null);
  const cardConfidenceRef = useRef<ConfidenceLevel | null>(null);
  cardConfidenceRef.current = cardConfidence;
  const ratingLockRef = useRef<number>(0);
  const [typeAnswerMode, setTypeAnswerMode] = useState(false);
  const [typedAnswer, setTypedAnswer] = useState('');
  const [semanticResult, setSemanticResult] = useState<{
    isCorrect: boolean; scorePct: number; suggestedRating?: SM2Rating; feedback: string;
  } | null>(null);
  const [checkingTyped, setCheckingTyped] = useState(false);
  const [revealedMasks, setRevealedMasks] = useState<Set<string>>(new Set());

  // Audio Flashcards & Commute Auto-Play Loop
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [commuteMode, setCommuteMode] = useState(false);
  const [commuteCountdown, setCommuteCountdown] = useState<number | null>(null);
  const [useNeuralTTS, setUseNeuralTTS] = useState(false);
  const [speechRate, setSpeechRate] = useState<number>(1);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const [swipeDeltaX, setSwipeDeltaX] = useState(0);
  const swipeConsumedRef = useRef(false);

  // Modals (Vault Picker, Image Occlusion, 2-Speaker Podcast)
  const [vaultPickerOpen, setVaultPickerOpen] = useState(false);
  const [vaultPickerMode, setVaultPickerMode] = useState<'generate' | 'expand' | 'selection'>('generate');
  const [selectedVaultDocs, setSelectedVaultDocs] = useState<VaultDocument[]>([]);
  const [occlusionModalOpen, setOcclusionModalOpen] = useState(false);
  const [podcastDeck, setPodcastDeck] = useState<FlashcardDeck | null>(null);

  // Deck Creation / Editing State
  const [showNewDeckForm, setShowNewDeckForm] = useState(false);
  const [newDeckTitle, setNewDeckTitle] = useState('');
  const [newDeckSubject, setNewDeckSubject] = useState('');
  const [newDeckTestId, setNewDeckTestId] = useState('');
  const [genLinkTestId, setGenLinkTestId] = useState('');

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
  const [quizConfidence, setQuizConfidence] = useState<ConfidenceLevel>('medium');
  const [evaluation, setEvaluation] = useState<QuizEvaluation | null>(null);
  const [savedQuizMistakeCards, setSavedQuizMistakeCards] = useState(false);
  const [writtenExamMode, setWrittenExamMode] = useState<WrittenExamMode>('standard');
  const [cloneDifficulty, setCloneDifficulty] = useState<ExamDifficulty>('same');

  // Oral Exam Context
  const [oralTopic, setOralTopic] = useState('');
  const [oralTestId, setOralTestId] = useState<string | undefined>(undefined);
  const [oralFiles, setOralFiles] = useState<{ base64: string; mimeType: string; name?: string }[] | undefined>(undefined);
  const [oralFileUris, setOralFileUris] = useState<{ uri: string; mimeType: string; name?: string }[] | undefined>(undefined);

  // Topic / Files States
  const [topicFocus, setTopicFocus] = useState<string>('');
  const [textNotes, setTextNotes] = useState<string>('');
  const [uploadedFiles, setUploadedFiles] = useState<UploadedStudyFile[]>([]);
  const [isUploadingFiles, setIsUploadingFiles] = useState(false);
  const [uploadProgressLabel, setUploadProgressLabel] = useState('');
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  // Generation Options & Progress
  const [isLoading, setIsLoading] = useState(false);
  const [loadingText, setLoadingText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [coverageDepth, setCoverageDepth] = useState<FlashcardCoverageDepth>('exhaustive');
  const [cardStyle, setCardStyle] = useState<'standard' | 'cloze'>('standard');
  const [genProgress, setGenProgress] = useState<FlashcardProgressEvent | null>(null);
  const [showExpandPanel, setShowExpandPanel] = useState(false);
  const [expandStagedFiles, setExpandStagedFiles] = useState<UploadedStudyFile[]>([]);
  const [expandStagedVaultDocs, setExpandStagedVaultDocs] = useState<VaultDocument[]>([]);
  const [isUploadingExpand, setIsUploadingExpand] = useState(false);
  const [isDraggingExpand, setIsDraggingExpand] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const selectionFileInputRef = useRef<HTMLInputElement>(null);
  const csvImportRef = useRef<HTMLInputElement>(null);
  const deckCsvImportRef = useRef<HTMLInputElement>(null);
  const expandFileInputRef = useRef<HTMLInputElement>(null);
  const quizStartTimeRef = useRef<number | null>(null);
  const handledRouteKeyRef = useRef<string>('');
  const activeGenAbortRef = useRef<AbortController | null>(null);
  const [loadingElapsedSec, setLoadingElapsedSec] = useState(0);

  useEffect(() => {
    if (!isLoading) {
      setLoadingElapsedSec(0);
      return;
    }
    setLoadingElapsedSec(0);
    const id = setInterval(() => setLoadingElapsedSec(s => s + 1), 1000);
    return () => clearInterval(id);
  }, [isLoading]);

  useEffect(() => {
    return () => {
      activeGenAbortRef.current?.abort();
    };
  }, []);

  const handleCancelActiveGeneration = () => {
    activeGenAbortRef.current?.abort();
    activeGenAbortRef.current = null;
    setIsLoading(false);
    setGenProgress(null);
    showToast(isIt ? 'Generazione annullata.' : 'Generation cancelled.', 'info');
  };

  const realTests = useMemo(() => tests.filter(item => item.type !== 'simulation'), [tests]);

  const activeDeck = useMemo(
    () => (activeDeckId ? decks.find(d => d.id === activeDeckId) || null : null),
    [decks, activeDeckId]
  );

  const currentEntry = cardQueue.length > 0 ? cardQueue[0] : null;
  const currentCardDeck = useMemo(
    () => (currentEntry?.deckId ? decks.find(d => d.id === currentEntry.deckId) || null : null),
    [decks, currentEntry?.deckId]
  );
  const currentCard = useMemo(() => {
    if (!currentEntry) return null;
    if (currentEntry.deckId) {
      const d = decks.find(x => x.id === currentEntry.deckId);
      return d?.cards.find(c => c.id === currentEntry.cardId) || null;
    }
    return ephemeralCards.find(c => c.id === currentEntry.cardId) || null;
  }, [decks, ephemeralCards, currentEntry]);

  const shuffleArray = <T,>(arr: T[]): T[] => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  // Start studying a single deck
  const startDeckStudy = useCallback((deck: FlashcardDeck, onlyDue: boolean, isCram = false) => {
    const pool = onlyDue ? deck.cards.filter(c => isCardDue(c, todayStr)) : deck.cards;
    const effectivePool = pool.length > 0 ? pool : deck.cards;
    if (effectivePool.length === 0) {
      showToast(t('cardStudy.emptyDeckWarning'), 'warning');
      setActiveDeckId(deck.id);
      setMode('deck_editor');
      return;
    }
    const entries: QueueEntry[] = shuffleArray(effectivePool.map(c => ({ deckId: deck.id, cardId: c.id })));
    setActiveDeckId(deck.id);
    setIsInterleaved(false);
    setCramMode(isCram);
    setIsDemo(false);
    setCardQueue(entries);
    setTotalSessionCards(entries.length);
    setIsFlipped(false);
    setCardConfidence(null);
    setTypedAnswer('');
    setSemanticResult(null);
    setRevealedMasks(new Set());
    setSessionCompleted(false);
    setSessionReviewedCount(0);
    setMode('flashcards');
  }, [todayStr, showToast, t]);

  // Start Interleaved Study across ALL due cards from ALL decks
  const startInterleavedDueStudy = useCallback(() => {
    const entries: QueueEntry[] = [];
    decks.forEach(d => {
      d.cards.filter(c => isCardDue(c, todayStr)).forEach(c => {
        entries.push({ deckId: d.id, cardId: c.id });
      });
    });
    if (entries.length === 0) {
      showToast(isIt ? 'Nessuna flashcard in scadenza oggi! Ottimo lavoro.' : 'No flashcards due today! Great job.', 'info');
      return;
    }
    const shuffled = shuffleArray(entries);
    setActiveDeckId(null);
    setIsInterleaved(true);
    setCramMode(false);
    setIsDemo(false);
    setCardQueue(shuffled);
    setTotalSessionCards(shuffled.length);
    setIsFlipped(false);
    setCardConfidence(null);
    setTypedAnswer('');
    setSemanticResult(null);
    setRevealedMasks(new Set());
    setSessionCompleted(false);
    setSessionReviewedCount(0);
    setMode('flashcards');
  }, [decks, todayStr, isIt, showToast]);

  // Handle inbound navigation state from CommandCenter / Vault / TestsProjects
  useEffect(() => {
    const navState = location.state as {
      startInterleaved?: boolean;
      openDeckId?: string;
      openOral?: boolean;
      testId?: string;
      testTitle?: string;
      vaultDocId?: string;
      action?: 'flashcards' | 'quiz' | 'oral';
    } | null;

    if (!navState || handledRouteKeyRef.current === location.key) return;

    if (navState.startInterleaved) {
      if (decks.length === 0) return;
      handledRouteKeyRef.current = location.key;
      startInterleavedDueStudy();
      return;
    }
    if (navState.openDeckId) {
      const target = decks.find(d => d.id === navState.openDeckId);
      if (!target) return;
      handledRouteKeyRef.current = location.key;
      startDeckStudy(target, target.cards.some(c => isCardDue(c, todayStr)));
      return;
    }
    if (navState.openOral) {
      handledRouteKeyRef.current = location.key;
      setOralTopic(navState.testTitle || '');
      setOralTestId(navState.testId);
      setOralFiles(undefined);
      setOralFileUris(undefined);
      setMode('oral_exam');
      return;
    }
    if (navState.vaultDocId) {
      const doc = vaultDocuments.find(v => v.id === navState.vaultDocId);
      if (!doc) return;
      handledRouteKeyRef.current = location.key;
      setSelectedVaultDocs([doc]);
      setTopicFocus(doc.title);
      if (doc.testId) setGenLinkTestId(doc.testId);
      if (navState.action === 'oral') {
        resolveVaultDocumentForAI(doc, updateVaultDocument)
          .then(resolved => {
            setOralTopic(doc.title);
            setOralTestId(doc.testId);
            setOralFiles(resolved.inlineFile ? [{ base64: resolved.inlineFile.data, mimeType: resolved.inlineFile.mimeType, name: doc.title }] : undefined);
            setOralFileUris(resolved.fileUri ? [{ uri: resolved.fileUri.uri, mimeType: resolved.fileUri.mimeType, name: doc.title }] : undefined);
            setMode('oral_exam');
          })
          .catch(() => {
            setOralTopic(doc.title);
            setOralFiles(undefined);
            setOralFileUris(undefined);
            setMode('oral_exam');
          });
      } else {
        setMode('selection');
      }
      return;
    }
    handledRouteKeyRef.current = location.key;
  }, [location.key, location.state, decks, vaultDocuments, todayStr, startInterleavedDueStudy, startDeckStudy, updateVaultDocument]);

  // Resolve Vault docs + inline uploads into unified payload
  const resolveAllMaterialForAI = async (overrideInlineFiles?: { base64?: string; uri?: string; mimeType: string; name: string }[]) => {
    const inlineFiles: { base64: string; mimeType: string; name?: string }[] = [];
    const fileUris: { uri: string; mimeType: string; name?: string }[] = [];

    const sourceInline = overrideInlineFiles !== undefined ? overrideInlineFiles : uploadedFiles;
    sourceInline.forEach(f => {
      if (f.uri) fileUris.push({ uri: f.uri, mimeType: f.mimeType, name: f.name });
      else if (f.base64) inlineFiles.push({ base64: f.base64, mimeType: f.mimeType, name: f.name });
    });

    if (overrideInlineFiles === undefined && selectedVaultDocs.length > 0) {
      for (const doc of selectedVaultDocs) {
        try {
          const resolved = await resolveVaultDocumentForAI(doc, updateVaultDocument);
          if (resolved.fileUri) fileUris.push({ uri: resolved.fileUri.uri, mimeType: resolved.fileUri.mimeType, name: doc.title });
          else if (resolved.inlineFile) inlineFiles.push({ base64: resolved.inlineFile.data, mimeType: resolved.inlineFile.mimeType, name: doc.title });
        } catch (err: any) {
          showToast(err?.message || `Errore caricamento ${doc.fileName}`, 'warning');
        }
      }
    }

    if (inlineFiles.length === 0 && fileUris.length === 0 && (topicFocus.trim() || textNotes.trim())) {
      const content = (topicFocus + (textNotes ? '\n\n' + textNotes : '')).trim();
      try {
        const utf8Bytes = new TextEncoder().encode(content);
        let binary = '';
        for (let i = 0; i < utf8Bytes.length; i++) binary += String.fromCharCode(utf8Bytes[i]);
        inlineFiles.push({ base64: btoa(binary), mimeType: 'text/plain' });
      } catch {}
    }

    return { inlineFiles, fileUris };
  };

  // --- DECK CRUD & CSV ---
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
    setNewDeckTitle(''); setNewDeckSubject(''); setNewDeckTestId('');
    setShowNewDeckForm(false);
    setActiveDeckId(deck.id);
    setMode('deck_editor');
    showToast(t('cardStudy.deckCreated'), 'success');
  };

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
    if (activeDeckId === deck.id) { setActiveDeckId(null); setMode('upload'); }
    showToast(t('cardStudy.deckDeleted'), 'info');
  };

  const handleExportDeckCSV = (deck: FlashcardDeck) => {
    if (deck.cards.length === 0) { showToast(t('cardStudy.emptyDeckWarning'), 'warning'); return; }
    const csv = exportCardsToCSV(deck.cards); // Includes UTF-8 BOM for Excel Italian accents!
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${deck.title.replace(/[^a-z0-9\-_]+/gi, '_').toLowerCase() || 'mindflow_deck'}_anki.csv`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(t('cardStudy.csvExported'), 'success');
  };

  const handleCSVImportFile = (e: React.ChangeEvent<HTMLInputElement>, targetDeckId?: string) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const parsed = parseCSVToCards(String(ev.target?.result || ''));
      if (parsed.length === 0) { showToast(t('cardStudy.csvImportError'), 'error'); return; }
      const newCards: Flashcard[] = parsed.map(p => createFlashcard(generateId(), p.front, p.back, todayStr));
      if (targetDeckId) {
        addCardsToDeck(targetDeckId, newCards);
        showToast(`${newCards.length} ${t('cardStudy.cardsImported')}`, 'success');
      } else {
        const deck: FlashcardDeck = {
          id: generateId(),
          title: file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Imported Deck',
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

  const readFilesToUploads = async (
    files: File[],
    existingInlineBytes = 0,
    onProgress?: (label: string) => void
  ): Promise<UploadedStudyFile[]> => {
    const newUploads: UploadedStudyFile[] = [];
    let runningInlineBytes = existingInlineBytes;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const mimeType = inferMediaMimeType(file.name, file.type);
      const mustUseGeminiFilesApi =
        mimeType.startsWith('video/') ||
        mimeType.startsWith('audio/') ||
        file.size > 8 * 1024 * 1024 ||
        runningInlineBytes + file.size > 14 * 1024 * 1024;

      if (mustUseGeminiFilesApi) {
        if (file.size > 200 * 1024 * 1024) {
          throw new Error(`${file.name}: max 200 MB`);
        }
        onProgress?.(
          isIt
            ? `Caricamento su Gemini (${i + 1}/${files.length}): ${file.name}...`
            : `Uploading to Gemini (${i + 1}/${files.length}): ${file.name}...`
        );
        const uploaded = await uploadFileRawToGemini(file, { mimeType });
        newUploads.push({
          id: generateId(),
          uri: uploaded.uri,
          mimeType: uploaded.mimeType || mimeType,
          name: file.name,
          sizeBytes: file.size,
        });
      } else {
        onProgress?.(
          isIt
            ? `Lettura (${i + 1}/${files.length}): ${file.name}...`
            : `Reading (${i + 1}/${files.length}): ${file.name}...`
        );
        const base64 = await fileToBase64(file);
        runningInlineBytes += file.size;
        newUploads.push({
          id: generateId(),
          base64,
          mimeType,
          name: file.name,
          sizeBytes: file.size,
        });
      }
    }
    return newUploads;
  };

  const appendStudyFiles = async (incomingFiles: File[]) => {
    if (!incomingFiles.length) return;
    setError(null);
    setIsDemo(false);

    // Filter exact duplicates already staged (same name + same byte size)
    const existingKeys = new Set(uploadedFiles.map(f => `${f.name}::${f.sizeBytes ?? ''}`));
    const uniqueFiles = incomingFiles.filter(f => !existingKeys.has(`${f.name}::${f.size}`));
    const skippedCount = incomingFiles.length - uniqueFiles.length;

    if (uniqueFiles.length === 0) {
      showToast(
        isIt ? 'File già presente nella lista.' : 'File already in the list.',
        'info'
      );
      return;
    }

    const existingInlineBytes = uploadedFiles.reduce(
      (sum, f) => sum + (f.base64 ? (f.sizeBytes || Math.round(f.base64.length * 0.75)) : 0),
      0
    );

    setIsUploadingFiles(true);
    setUploadProgressLabel(
      isIt
        ? `Preparazione di ${uniqueFiles.length} ${uniqueFiles.length === 1 ? 'documento' : 'documenti'}...`
        : `Preparing ${uniqueFiles.length} ${uniqueFiles.length === 1 ? 'file' : 'files'}...`
    );
    try {
      const newUploads = await readFilesToUploads(uniqueFiles, existingInlineBytes, setUploadProgressLabel);
      setUploadedFiles(prev => [...prev, ...newUploads]);
      if (!topicFocus && uniqueFiles[0]?.name) {
        setTopicFocus(uniqueFiles[0].name.replace(/\.[^/.]+$/, ''));
      }
      const addedMsg = isIt
        ? `+${newUploads.length} ${newUploads.length === 1 ? 'documento aggiunto' : 'documenti aggiunti'}${skippedCount > 0 ? ` (${skippedCount} già presenti)` : ''}`
        : `+${newUploads.length} ${newUploads.length === 1 ? 'file added' : 'files added'}${skippedCount > 0 ? ` (${skippedCount} skipped)` : ''}`;
      showToast(addedMsg, 'success');
    } catch (err: any) {
      setError(err.message || (isIt ? 'Errore durante il caricamento dei file.' : 'Error processing files.'));
    } finally {
      setIsUploadingFiles(false);
      setUploadProgressLabel('');
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length > 0) {
      await appendStudyFiles(files);
    }
  };

  const appendExpandFiles = async (incomingFiles: File[]) => {
    if (!incomingFiles.length) return;
    const existingKeys = new Set(expandStagedFiles.map(f => `${f.name}::${f.sizeBytes ?? ''}`));
    const uniqueFiles = incomingFiles.filter(f => !existingKeys.has(`${f.name}::${f.size}`));
    if (uniqueFiles.length === 0) {
      showToast(isIt ? 'File già aggiunto.' : 'File already added.', 'info');
      return;
    }
    const existingInlineBytes = expandStagedFiles.reduce(
      (sum, f) => sum + (f.base64 ? (f.sizeBytes || Math.round(f.base64.length * 0.75)) : 0),
      0
    );
    setIsUploadingExpand(true);
    try {
      const newUploads = await readFilesToUploads(uniqueFiles, existingInlineBytes);
      setExpandStagedFiles(prev => [...prev, ...newUploads]);
      showToast(
        isIt
          ? `+${newUploads.length} ${newUploads.length === 1 ? 'file aggiunto' : 'file aggiunti'} per l’espansione`
          : `+${newUploads.length} ${newUploads.length === 1 ? 'file added' : 'files added'} for expansion`,
        'success'
      );
    } catch (err: any) {
      showToast(err.message || 'Error processing files', 'error');
    } finally {
      setIsUploadingExpand(false);
    }
  };

  // --- AI FLASHCARD GENERATION (FSRS-5 + Cloze + Vault) ---
  const handleGenerateFlashcards = async () => {
    activeGenAbortRef.current?.abort();
    const controller = new AbortController();
    activeGenAbortRef.current = controller;
    setIsLoading(true);
    setLoadingText(t('cardStudy.generating'));
    setGenProgress(null);
    setError(null);
    try {
      const { inlineFiles, fileUris } = await resolveAllMaterialForAI();
      if (controller.signal.aborted) return;
      if (inlineFiles.length === 0 && fileUris.length === 0 && !topicFocus.trim() && !textNotes.trim()) {
        throw new Error(isIt ? 'Inserisci un argomento o seleziona dei file.' : 'Please provide a topic or files.');
      }

      const { cards: generated } = await generateFlashcardsStream(
        inlineFiles,
        settings.language,
        topicFocus || textNotes,
        { coverageDepth, cardStyle, fileUris, signal: controller.signal },
        (progress) => setGenProgress(progress)
      );
      if (controller.signal.aborted) return;
      if (generated.length === 0) throw new Error(isIt ? 'Nessuna flashcard generata.' : 'No flashcards generated.');

      const deckTitle = topicFocus.trim() || selectedVaultDocs[0]?.title || uploadedFiles[0]?.name.replace(/\.[^/.]+$/, '') || 'AI Study Deck';
      const flashcardItems: Flashcard[] = generated.map(c =>
        createFlashcard(generateId(), c.front, c.back, todayStr, { cardType: cardStyle === 'cloze' || hasClozeSyntax(c.front) ? 'cloze' : 'basic' })
      );
      const newDeck: FlashcardDeck = {
        id: generateId(),
        title: deckTitle,
        subject: topicFocus.trim() ? topicFocus.trim().slice(0, 28) : undefined,
        testId: genLinkTestId || undefined,
        vaultDocIds: selectedVaultDocs.length > 0 ? selectedVaultDocs.map(d => d.id) : undefined,
        cards: flashcardItems,
        createdAt: Date.now(),
        updatedAt: Date.now()
      };

      addDeck(newDeck);
      startDeckStudy(newDeck, false);
      updateUserStats(15, ['flashcard_fanatic']);
      showToast(`${t('cardStudy.deckSavedToLibrary')} "${deckTitle}" (${flashcardItems.length})`, 'success');
    } catch (err: any) {
      if (controller.signal.aborted || err?.name === 'AbortError') return;
      setError(err.message || 'Failed to generate.');
    } finally {
      if (activeGenAbortRef.current === controller) {
        activeGenAbortRef.current = null;
        setIsLoading(false);
        setGenProgress(null);
      }
    }
  };

  // --- AI GAP-FILLER (FIXED stale uploadedFiles fallback bug!) ---
  const handleExpandDeckWithAI = async (
    targetDeck: FlashcardDeck,
    filesOverride?: { base64?: string; uri?: string; mimeType: string; name: string }[],
    vaultDocsOverride?: VaultDocument[]
  ) => {
    activeGenAbortRef.current?.abort();
    const controller = new AbortController();
    activeGenAbortRef.current = controller;
    const topicHint = [targetDeck.title, targetDeck.subject].filter(Boolean).join(' — ');
    setIsLoading(true);
    setLoadingText(t('cardStudy.expandDeckTitle'));
    setGenProgress(null);
    setError(null);
    setShowExpandPanel(false);
    setExpandStagedFiles([]);
    setExpandStagedVaultDocs([]);
    try {
      const sourceFiles = filesOverride !== undefined ? filesOverride : uploadedFiles;
      const inlineFiles: { base64: string; mimeType: string }[] = sourceFiles
        .filter((f): f is { base64: string; mimeType: string; name: string } => Boolean(f.base64))
        .map(({ base64, mimeType }) => ({ base64, mimeType }));
      const fileUris: { uri: string; mimeType: string }[] = sourceFiles
        .filter((f): f is { uri: string; mimeType: string; name: string } => Boolean(f.uri))
        .map(({ uri, mimeType }) => ({ uri, mimeType }));

      if (vaultDocsOverride?.length) {
        for (const doc of vaultDocsOverride) {
          const resolved = await resolveVaultDocumentForAI(doc, updateVaultDocument);
          if (resolved.fileUri) fileUris.push({ uri: resolved.fileUri.uri, mimeType: resolved.fileUri.mimeType });
          else if (resolved.inlineFile) inlineFiles.push({ base64: resolved.inlineFile.data, mimeType: resolved.inlineFile.mimeType });
        }
      }
      if (controller.signal.aborted) return;

      const { cards: newGenerated } = await generateFlashcardsStream(
        inlineFiles,
        settings.language,
        topicHint,
        { coverageDepth: 'exhaustive', existingFronts: targetDeck.cards.map(c => c.front), fileUris, signal: controller.signal },
        (progress) => setGenProgress(progress)
      );
      if (controller.signal.aborted) return;

      if (newGenerated.length === 0) {
        showToast(t('cardStudy.noMissingCardsFound'), 'info');
      } else {
        const flashcardItems = newGenerated.map(c => createFlashcard(generateId(), c.front, c.back, todayStr));
        addCardsToDeck(targetDeck.id, flashcardItems);
        showToast(`+${flashcardItems.length} ${t('cardStudy.missingCardsAdded')}`, 'success');
      }
      setMode('deck_editor');
    } catch (err: any) {
      if (controller.signal.aborted || err?.name === 'AbortError') return;
      showToast(err.message || 'Failed to generate missing cards.', 'error');
    } finally {
      if (activeGenAbortRef.current === controller) {
        activeGenAbortRef.current = null;
        setIsLoading(false);
        setGenProgress(null);
      }
    }
  };

  // --- FSRS-5 CARD RATING (with Cram Mode, Double-Rate Lock & Metacognitive Confidence) ---
  const handleRateCard = useCallback((rating: SM2Rating) => {
    if (!currentEntry) return;
    const now = Date.now();
    if (now - ratingLockRef.current < 180) return;
    ratingLockRef.current = now;

    stopSpeaking();
    setIsSpeaking(false);
    setIsFlipped(false);
    setSwipeDeltaX(0);
    setTypedAnswer('');
    setSemanticResult(null);
    setRevealedMasks(new Set());
    setCommuteCountdown(null);

    if (currentEntry.deckId && !cramMode) {
      reviewCardInDeck(currentEntry.deckId, currentEntry.cardId, rating, cardConfidenceRef.current || undefined);
    }
    setCardConfidence(null);

    setTimeout(() => {
      setSessionReviewedCount(c => c + 1);
      setCardQueue(prev => {
        if (prev.length === 0) return prev;
        const curr = prev[0];
        const rest = prev.slice(1);
        if (rating === 'again') {
          const insertIndex = Math.min(rest.length, 3);
          return [...rest.slice(0, insertIndex), curr, ...rest.slice(insertIndex)];
        }
        return rest;
      });
    }, 150);
  }, [currentEntry, cramMode, reviewCardInDeck]);

  const handleRateCardRef = useRef(handleRateCard);
  handleRateCardRef.current = handleRateCard;

  // --- TYPE-THE-ANSWER SEMANTIC AI GRADING (Cloze-aware: never leaks {{c1::...}} in question!) ---
  const handleCheckTypedAnswer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentCard || !typedAnswer.trim() || checkingTyped) return;
    setCheckingTyped(true);
    try {
      const cardIsCloze = currentCard.cardType === 'cloze' || hasClozeSyntax(currentCard.front);
      const clozeAnswers = cardIsCloze ? extractClozeAnswers(currentCard.front) : [];
      const questionForGrader = cardIsCloze ? renderClozeFront(currentCard.front) : currentCard.front;
      const expectedForGrader =
        cardIsCloze && clozeAnswers.length > 0
          ? `${clozeAnswers.join(' ; ')}${currentCard.back ? `\n\nContext: ${currentCard.back}` : ''}`
          : currentCard.back;

      const res = await semanticGradeAnswer({
        mode: 'flashcard',
        question: questionForGrader,
        expectedAnswer: expectedForGrader,
        userAnswer: typedAnswer.trim(),
        language: settings.language,
      });
      setSemanticResult(res);
      setIsFlipped(true);
    } catch (err: any) {
      showToast(err?.message || 'Errore verifica AI', 'error');
      setIsFlipped(true);
    } finally {
      setCheckingTyped(false);
    }
  };

  // --- AUDIO / COMMUTE HANDS-FREE MODE ---
  const handleSpeakCurrentSide = useCallback(() => {
    if (!currentCard) return;
    if (isSpeaking) {
      stopSpeaking();
      setIsSpeaking(false);
      return;
    }
    if (!useNeuralTTS && !isTTSSupported()) {
      showToast(t('cardStudy.ttsNotSupported'), 'warning');
      return;
    }
    const textToSpeak = isFlipped
      ? (hasClozeSyntax(currentCard.front) ? `${renderClozeRevealed(currentCard.front)}. ${currentCard.back}` : currentCard.back)
      : (hasClozeSyntax(currentCard.front) ? renderClozeFront(currentCard.front) : currentCard.front);

    speakNatural(textToSpeak, settings.language, {
      useNeuralTTS,
      rate: speechRate,
      onStart: () => setIsSpeaking(true),
      onEnd: () => setIsSpeaking(false),
    });
  }, [currentCard, isFlipped, isSpeaking, useNeuralTTS, settings.language, speechRate, showToast, t]);

  // Auto-read + Commute hands-free loop
  useEffect(() => {
    if (mode !== 'flashcards' || sessionCompleted || (!autoSpeak && !commuteMode) || !currentCard) return;
    let cancelled = false;
    let thinkInterval: ReturnType<typeof setInterval> | null = null;
    let advanceTimeout: ReturnType<typeof setTimeout> | null = null;

    const textToSpeak = isFlipped
      ? (hasClozeSyntax(currentCard.front) ? `${renderClozeRevealed(currentCard.front)}. ${currentCard.back}` : currentCard.back)
      : (hasClozeSyntax(currentCard.front) ? renderClozeFront(currentCard.front) : currentCard.front);

    const startTimer = setTimeout(() => {
      if (cancelled) return;
      speakNatural(textToSpeak, settings.language, {
        useNeuralTTS,
        rate: speechRate,
        onStart: () => { if (!cancelled) setIsSpeaking(true); },
        onEnd: () => {
          if (cancelled) return;
          setIsSpeaking(false);
          if (commuteMode) {
            if (!isFlipped) {
              let secs = 5;
              setCommuteCountdown(secs);
              thinkInterval = setInterval(() => {
                secs -= 1;
                if (secs <= 0) {
                  if (thinkInterval) clearInterval(thinkInterval);
                  setCommuteCountdown(null);
                  if (!cancelled) setIsFlipped(true);
                } else {
                  setCommuteCountdown(secs);
                }
              }, 1000);
            } else {
              advanceTimeout = setTimeout(() => {
                if (!cancelled) handleRateCardRef.current('good');
              }, 1400);
            }
          }
        },
      });
    }, 240);

    return () => {
      cancelled = true;
      clearTimeout(startTimer);
      if (thinkInterval) clearInterval(thinkInterval);
      if (advanceTimeout) clearTimeout(advanceTimeout);
      stopSpeaking();
      setIsSpeaking(false);
      setCommuteCountdown(null);
    };
  }, [mode, sessionCompleted, autoSpeak, commuteMode, currentCard?.id, isFlipped, settings.language, speechRate, useNeuralTTS]);

  useEffect(() => {
    if (mode !== 'flashcards') {
      stopSpeaking();
      setIsSpeaking(false);
      setCommuteMode(false);
    }
    return () => stopSpeaking();
  }, [mode]);

  // --- MOBILE SWIPE GESTURES (FIXED: NEVER rates card when !isFlipped!) ---
  const handleCardTouchStart = (e: React.TouchEvent) => {
    if (!isFlipped) return;
    const touch = e.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
    swipeConsumedRef.current = false;
  };

  const handleCardTouchMove = (e: React.TouchEvent) => {
    if (!isFlipped || !touchStartRef.current) return;
    const touch = e.touches[0];
    if (!touch) return;
    const dx = touch.clientX - touchStartRef.current.x;
    const dy = touch.clientY - touchStartRef.current.y;
    if (Math.abs(dx) > 16 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      setSwipeDeltaX(Math.max(-160, Math.min(160, dx)));
    }
  };

  const handleCardTouchEnd = () => {
    if (!isFlipped || !touchStartRef.current) return;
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

  useEffect(() => {
    if (mode === 'flashcards' && cardQueue.length === 0 && totalSessionCards > 0 && !sessionCompleted) {
      setSessionCompleted(true);
      if (!isDemo && sessionReviewedCount > 0) {
        updateUserStats(Math.min(75, sessionReviewedCount * 3));
      }
    }
  }, [mode, cardQueue.length, totalSessionCards, sessionCompleted, isDemo, sessionReviewedCount, updateUserStats]);

  // Keyboard shortcuts during study
  useEffect(() => {
    if (mode !== 'flashcards' || sessionCompleted) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space') { e.preventDefault(); setIsFlipped(prev => !prev); }
      else if (isFlipped && e.key === '1') { e.preventDefault(); handleRateCard('again'); }
      else if (isFlipped && e.key === '2') { e.preventDefault(); handleRateCard('hard'); }
      else if (isFlipped && e.key === '3') { e.preventDefault(); handleRateCard('good'); }
      else if (isFlipped && e.key === '4') { e.preventDefault(); handleRateCard('easy'); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, sessionCompleted, isFlipped, handleRateCard]);

  // --- QUIZ GENERATION & EVALUATION (Standard OR Similar/Clone Exam + Weak-Spot Flywheel) ---
  const handleGenerateQuiz = async (modeOverride: WrittenExamMode = 'standard') => {
    activeGenAbortRef.current?.abort();
    const controller = new AbortController();
    activeGenAbortRef.current = controller;
    setWrittenExamMode(modeOverride);
    setIsLoading(true);
    setLoadingText(
      modeOverride === 'clone_exam'
        ? (isIt ? 'Analisi tracce/codici e creazione esame simile inedito...' : 'Analyzing reference exams/code & crafting a brand-new similar exam...')
        : t('cardStudy.constructing')
    );
    setError(null);
    try {
      const { inlineFiles, fileUris } = await resolveAllMaterialForAI();
      if (controller.signal.aborted) return;
      if (inlineFiles.length === 0 && fileUris.length === 0 && !topicFocus.trim() && !textNotes.trim()) {
        throw new Error(isIt ? 'Inserisci un argomento o carica dei file.' : 'Please provide a topic or upload files.');
      }

      // Collect recent weak topics from past quizAttempts to reinforce weak spots!
      const recentWeakTopics = Array.from(new Set(
        quizAttempts
          .filter(a => !genLinkTestId || a.testId === genLinkTestId)
          .slice(0, 6)
          .flatMap(a => a.missedTopics || [])
      )).slice(0, 8);

      const newQuestions = await generateQuiz(inlineFiles, settings.language, {
        pastTests: tests,
        topicOrNotes: topicFocus || textNotes,
        weakTopics: recentWeakTopics,
        fileUris,
        examMode: modeOverride,
        difficulty: cloneDifficulty,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (newQuestions.length === 0) throw new Error(isIt ? 'Nessuna domanda generata.' : 'Could not generate quiz.');
      setQuestions(newQuestions);
      setUserAnswers({});
      setQuizConfidence('medium');
      setSavedQuizMistakeCards(false);
      quizStartTimeRef.current = Date.now();
      setMode('quiz_taking');
    } catch (err: any) {
      if (controller.signal.aborted || err?.name === 'AbortError') return;
      setError(err.message || 'Failed to generate.');
    } finally {
      if (activeGenAbortRef.current === controller) {
        activeGenAbortRef.current = null;
        setIsLoading(false);
      }
    }
  };

  const handleLaunchOralFromSelection = async () => {
    activeGenAbortRef.current?.abort();
    const controller = new AbortController();
    activeGenAbortRef.current = controller;
    setIsLoading(true);
    setLoadingText(isIt ? 'Preparazione commissione orale...' : 'Preparing oral exam...');
    try {
      const { inlineFiles, fileUris } = await resolveAllMaterialForAI();
      if (controller.signal.aborted) return;
      setOralTopic(topicFocus.trim() || selectedVaultDocs[0]?.title || uploadedFiles[0]?.name.replace(/\.[^/.]+$/, '') || 'Esame Orale');
      setOralTestId(genLinkTestId || undefined);
      setOralFiles(inlineFiles.length > 0 ? inlineFiles : undefined);
      setOralFileUris(fileUris.length > 0 ? fileUris : undefined);
      setMode('oral_exam');
    } catch (err: any) {
      if (controller.signal.aborted || err?.name === 'AbortError') return;
      setError(err?.message || 'Error preparing oral exam');
    } finally {
      if (activeGenAbortRef.current === controller) {
        activeGenAbortRef.current = null;
        setIsLoading(false);
      }
    }
  };

  const submitQuiz = async () => {
    if (questions.length === 0) return;
    if (answeredCount < questions.length) {
      const ok = await confirmDialog({
        title: isIt ? 'Consegnare l’esame?' : 'Submit Exam?',
        message: isIt
          ? `Hai risposto a ${answeredCount} domande su ${questions.length}. Vuoi consegnare comunque?`
          : `You answered ${answeredCount} of ${questions.length} questions. Submit anyway?`,
        confirmLabel: isIt ? 'Consegna' : 'Submit',
        cancelLabel: t('common.cancel'),
        variant: 'primary'
      });
      if (!ok) return;
    }

    activeGenAbortRef.current?.abort();
    const controller = new AbortController();
    activeGenAbortRef.current = controller;
    setIsLoading(true);
    setLoadingText(t('cardStudy.grading'));
    setError(null);
    try {
      const { inlineFiles, fileUris } = await resolveAllMaterialForAI();
      if (controller.signal.aborted) return;
      const result = await evaluateQuiz(inlineFiles, questions, userAnswers, settings.language, fileUris, writtenExamMode, controller.signal);
      if (controller.signal.aborted) return;
      setEvaluation(result);
      setMode('quiz_results');

      const subjectName = topicFocus.trim() || selectedVaultDocs[0]?.title || uploadedFiles[0]?.name.replace(/\.[^/.]+$/, '') || 'AI Practice';
      const titlePrefix = writtenExamMode === 'clone_exam' ? (isIt ? 'Esame Simile' : 'Similar Exam') : 'AI Sim';
      const elapsedMins = quizStartTimeRef.current
        ? Math.max(5, Math.min(180, Math.round((Date.now() - quizStartTimeRef.current) / 60000)))
        : Math.max(5, Math.round(questions.length * 1.5));
      quizStartTimeRef.current = null;

      const missedTopics = Array.from(new Set(
        (result.corrections || [])
          .filter(c => !c.isCorrect)
          .map(c => c.topic || questions.find(q => q.id === c.questionId)?.question.slice(0, 60) || '')
          .filter(Boolean)
      ));

      addTest({
        id: generateId(),
        title: `${titlePrefix}: ${subjectName.substring(0, 18)}${subjectName.length > 18 ? '...' : ''}`,
        subject: subjectName.substring(0, 18),
        date: todayStr,
        grade: result.score,
        maxScore: 30,
        cfu: 2,
        readiness: 10,
        type: 'simulation',
        durationMinutes: elapsedMins,
        completedAt: Date.now()
      });

      addQuizAttempt({
        id: generateId(),
        date: todayStr,
        timestamp: Date.now(),
        title: writtenExamMode === 'clone_exam' ? `${titlePrefix}: ${subjectName}` : subjectName,
        subject: subjectName,
        testId: genLinkTestId || undefined,
        mode: 'written',
        score: result.score,
        maxScore: 30,
        durationMinutes: elapsedMins,
        questionsCount: questions.length,
        missedTopics,
        overallFeedback: result.overallFeedback,
        questions,
        evaluation: result,
      });

      // Record metacognitive calibration entry (aligned to Italian university pass mark 18/30!)
      recordCalibrationEntry({
        source: 'quiz',
        confidence: quizConfidence,
        wasCorrect: result.score >= 18,
      });

      let xp = 20;
      if (result.score >= 18) xp += 30;
      if (result.score >= 28) updateUserStats(xp + 50, ['grade_hunter', 'exam_slayer']);
      else updateUserStats(xp);
    } catch (err: any) {
      if (controller.signal.aborted || err?.name === 'AbortError') return;
      setError(err.message || 'Failed to grade.');
    } finally {
      if (activeGenAbortRef.current === controller) {
        activeGenAbortRef.current = null;
        setIsLoading(false);
      }
    }
  };

  // Weak-Spot Flywheel: 1-Click Create Flashcards from Missed Exam Questions
  const handleCreateFlashcardsFromMissed = () => {
    if (!evaluation) return;
    const missed = (evaluation.corrections || []).filter(c => !c.isCorrect);
    if (missed.length === 0) return;

    const newCards: Flashcard[] = missed.map(c => {
      const q = questions.find(item => item.id === c.questionId);
      const front = q?.question || c.topic || 'Concetto da ripassare';
      const back = [c.correctAnswer, c.feedback].filter(Boolean).join('\n\n');
      return createFlashcard(generateId(), front, back, todayStr);
    });

    const linkedDeck = genLinkTestId ? decks.find(d => d.testId === genLinkTestId) : undefined;
    if (linkedDeck) {
      addCardsToDeck(linkedDeck.id, newCards);
      setSavedQuizMistakeCards(true);
      showToast(isIt ? `${newCards.length} flashcard aggiunte a "${linkedDeck.title}"!` : `${newCards.length} flashcards added to "${linkedDeck.title}"!`, 'success');
    } else {
      const title = `${topicFocus.trim() || 'Esame'} · Errori da Ripassare`;
      const newDeck: FlashcardDeck = {
        id: generateId(),
        title,
        testId: genLinkTestId || undefined,
        cards: newCards,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      addDeck(newDeck);
      setSavedQuizMistakeCards(true);
      showToast(isIt ? `Creato mazzo "${title}" con ${newCards.length} flashcard!` : `Created deck "${title}" with ${newCards.length} flashcards!`, 'success');
    }
  };

  const handleDrillMistakesInCoach = () => {
    if (!evaluation) return;
    const missedText = (evaluation.corrections || [])
      .filter(c => !c.isCorrect)
      .slice(0, 6)
      .map((c, idx) => {
        const q = questions.find(item => item.id === c.questionId);
        return `${idx + 1}. ${q?.question || c.topic}\n   Mia risposta: ${userAnswers[c.questionId] || '(vuota)'}\n   Errore: ${c.feedback}`;
      })
      .join('\n\n');
    const prompt = isIt
      ? `Ho appena completato una simulazione d'esame (${evaluation.score}/30). Spiegami con il metodo Feynman e dei mini-esercizi i concetti che ho sbagliato:\n\n${missedText}`
      : `I just finished a practice exam (${evaluation.score}/30). Please teach me these missed concepts using the Feynman technique and quick drills:\n\n${missedText}`;
    navigate('/chat', { state: { prefillPrompt: prompt } });
  };

  const handleLoadDemo = () => {
    const demoItems = DEMO_CARDS.map((c, idx) => createFlashcard(`demo-${idx}`, c.front, c.back, todayStr));
    setActiveDeckId(null);
    setIsInterleaved(false);
    setCramMode(false);
    setEphemeralCards(demoItems);
    setError(null);
    const entries: QueueEntry[] = demoItems.map(c => ({ deckId: null, cardId: c.id }));
    setCardQueue(entries);
    setTotalSessionCards(entries.length);
    setIsFlipped(false);
    setSessionCompleted(false);
    setSessionReviewedCount(0);
    setIsDemo(true);
    setMode('flashcards');
  };

  const resetAll = () => {
    setActiveDeckId(null);
    setIsInterleaved(false);
    setCramMode(false);
    setEphemeralCards([]);
    setQuestions([]);
    setEvaluation(null);
    setUserAnswers({});
    setUploadedFiles([]);
    setSelectedVaultDocs([]);
    setCardQueue([]);
    setTopicFocus('');
    setTextNotes('');
    setError(null);
    setIsDemo(false);
    setMode('upload');
  };

  const handleConfirmExitQuiz = async () => {
    const ok = await confirmDialog({
      title: isIt ? 'Abbandonare l’esame?' : 'Leave Exam?',
      message: isIt ? 'Le risposte inserite finora andranno perse.' : 'Your answers so far will be lost.',
      confirmLabel: isIt ? 'Esci' : 'Leave',
      cancelLabel: t('common.cancel'),
      variant: 'danger'
    });
    if (ok) resetAll();
  };

  const answeredCount = Object.keys(userAnswers).filter(k => typeof userAnswers[Number(k)] === 'string' && userAnswers[Number(k)].trim().length > 0).length;

  // --- DECK EDITOR HANDLERS ---
  const handleAddCardManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDeck || !newCardFront.trim() || !newCardBack.trim()) return;
    addCardsToDeck(activeDeck.id, [createFlashcard(generateId(), newCardFront, newCardBack, todayStr)]);
    setNewCardFront(''); setNewCardBack('');
    showToast(t('cardStudy.cardAdded'), 'success');
  };

  const handleSaveOcclusionCard = (cardData: { front: string; back: string; imageData: string; occlusionMasks: OcclusionMask[] }) => {
    if (!activeDeck) return;
    const card = createFlashcard(generateId(), cardData.front, cardData.back, todayStr, {
      cardType: 'occlusion',
      imageData: cardData.imageData,
      occlusionMasks: cardData.occlusionMasks,
    });
    addCardsToDeck(activeDeck.id, [card]);
    showToast(isIt ? 'Flashcard Image Occlusion aggiunta!' : 'Image Occlusion card added!', 'success');
  };

  const handleDeleteCardConfirm = async (deckId: string, cardId: string) => {
    const ok = await confirmDialog({
      title: t('common.delete'),
      message: isIt ? 'Eliminare questa flashcard dal mazzo?' : 'Delete this flashcard from the deck?',
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      variant: 'danger'
    });
    if (ok) deleteCardFromDeck(deckId, cardId);
  };

  const handleSaveCardEdit = (cardId: string) => {
    if (!activeDeck || !editFront.trim() || !editBack.trim()) return;
    const existing = activeDeck.cards.find(c => c.id === cardId);
    const nextCardType: Flashcard['cardType'] =
      existing?.cardType === 'occlusion'
        ? 'occlusion'
        : hasClozeSyntax(editFront)
          ? 'cloze'
          : 'basic';
    updateCardInDeck(activeDeck.id, cardId, {
      front: editFront.trim(),
      back: editBack.trim(),
      cardType: nextCardType,
    });
    setEditingCardId(null);
    showToast(t('cardStudy.cardUpdated'), 'success');
  };

  // =========================================================================
  // ORAL EXAM VIEW
  // =========================================================================
  if (mode === 'oral_exam') {
    return (
      <OralExamView
        initialTopic={oralTopic}
        testId={oralTestId}
        files={oralFiles}
        fileUris={oralFileUris}
        onClose={() => setMode('upload')}
        onOpenDeck={(deckId, createdDeck?: FlashcardDeck) => {
          const found = createdDeck || decks.find(d => d.id === deckId);
          if (found) startDeckStudy(found, false);
        }}
      />
    );
  }

  // =========================================================================
  // LOADING SCREEN
  // =========================================================================
  if (isLoading) {
    const progressPct = genProgress
      ? genProgress.phase === 'analyzing' ? 14 : genProgress.phase === 'mapped' ? 24
        : genProgress.totalBatches > 0 ? Math.min(96, Math.round(24 + (genProgress.completedBatches / genProgress.totalBatches) * 72)) : 50
      : null;

    const stageSubtitle = genProgress
      ? genProgress.phase === 'analyzing' ? t('cardStudy.progressAnalyzing')
        : genProgress.phase === 'mapped' ? t('cardStudy.progressMapped')
        : `${t('cardStudy.progressGenerating')} ${Math.min(genProgress.completedBatches + (genProgress.completedBatches < genProgress.totalBatches ? 1 : 0), genProgress.totalBatches)}/${genProgress.totalBatches}${genProgress.currentSection ? `: ${genProgress.currentSection}` : ''}`
      : t('cardStudy.adaptiveNotice');

    return (
      <div className="flex flex-col items-center justify-center min-h-[calc(100dvh-5rem)] md:h-screen animate-fade-in p-6 text-center">
        <div className="relative mb-6">
          <div className="w-24 h-24 rounded-full border-4 border-violet-500/30 border-t-violet-500 animate-spin" />
          <div className="absolute inset-0 flex items-center justify-center animate-pulse"><Brain size={32} className="text-violet-500" /></div>
        </div>
        <h3 className="text-xl font-bold text-[var(--text-main)] mb-2">{loadingText}</h3>
        <p className="text-xs text-[var(--text-muted)] max-w-md leading-relaxed">{stageSubtitle}</p>
        {genProgress && progressPct !== null && (
          <div className="mt-5 w-full max-w-sm space-y-3">
            <div className="h-2 w-full bg-[var(--bg-input)] rounded-full overflow-hidden border border-[var(--border)]">
              <div className="h-full bg-gradient-to-r from-violet-500 to-fuchsia-500 transition-all duration-500 rounded-full" style={{ width: `${progressPct}%` }} />
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-mono">
              {genProgress.totalConcepts > 0 && <span className="px-2.5 py-1 rounded-full bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-muted)]">{genProgress.totalConcepts} {t('cardStudy.progressConceptsFound')}</span>}
              {genProgress.cardsCount > 0 && <span className="px-2.5 py-1 rounded-full bg-violet-500/15 border border-violet-500/30 text-violet-400 font-bold">✨ {genProgress.cardsCount} {t('cardStudy.progressCardsGenerated')}</span>}
            </div>
          </div>
        )}
        <div className="mt-6 flex items-center gap-3">
          <span className="text-[11px] font-mono text-[var(--text-muted)]">
            {Math.floor(loadingElapsedSec / 60)}:{String(loadingElapsedSec % 60).padStart(2, '0')}
          </span>
          <button
            type="button"
            onClick={handleCancelActiveGeneration}
            className="px-3.5 py-1.5 rounded-xl bg-[var(--bg-card)] hover:bg-rose-500/10 border border-[var(--border)] hover:border-rose-500/40 text-xs font-bold text-[var(--text-muted)] hover:text-rose-500 flex items-center gap-1.5 transition-colors"
          >
            <X size={13} /> {t('cardStudy.cancel')}
          </button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW 1: LIBRARY + QUIZ HISTORY + AI GENERATOR HUB
  // =========================================================================
  if (mode === 'upload') {
    const totalDueAll = decks.reduce((acc, d) => acc + d.cards.filter(c => isCardDue(c, todayStr)).length, 0);

    return (
      <div className="px-4 pt-3 pb-10 sm:p-6 md:p-8 max-w-6xl mx-auto min-h-[calc(100dvh-5rem)] md:min-h-screen flex flex-col animate-fade-in">
        <PageHeader title={t('cardStudy.title')} icon={Layers} subtitle={t('cardStudy.subtitle')} />

        {error && (
          <div className="mb-6 p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-sm flex items-center gap-3">
            <AlertCircle size={18} className="shrink-0" /> <span>{error}</span>
          </div>
        )}

        {/* PERSISTENT FSRS-5 FLASHCARD LIBRARY */}
        <section className="mb-10">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5 flex-wrap">
              <FolderOpen size={18} className="text-violet-500" />
              <h2 className="text-lg font-bold text-[var(--text-main)]">{t('cardStudy.libraryTitle')}</h2>
              <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-[var(--bg-input)] border border-[var(--border)] text-[var(--text-muted)]">FSRS-5 · {decks.length}</span>
              {totalDueAll > 0 && (
                <button
                  onClick={startInterleavedDueStudy}
                  className="text-xs font-bold px-3 py-1 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 text-white flex items-center gap-1.5 shadow-md shadow-violet-500/25 hover:opacity-95 transition-opacity"
                >
                  <Shuffle size={12} /> {isIt ? `Ripassa Tutte (${totalDueAll})` : `Study All Due (${totalDueAll})`}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => { setOralTopic(''); setOralTestId(undefined); setOralFiles(undefined); setOralFileUris(undefined); setMode('oral_exam'); }}
                className="px-3 py-2 rounded-xl text-xs font-bold bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 border border-rose-500/30 flex items-center gap-1.5 transition-colors"
              >
                <Mic size={14} /> {isIt ? 'Esame Orale AI' : 'AI Oral Exam'}
              </button>
              {quizAttempts.length > 0 && (
                <button
                  onClick={() => setShowHistorySection(v => !v)}
                  className={`px-3 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 transition-colors ${showHistorySection ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35' : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border)]'}`}
                >
                  <History size={14} /> {isIt ? `Storico (${quizAttempts.length})` : `History (${quizAttempts.length})`}
                </button>
              )}
              <input type="file" ref={csvImportRef} className="hidden" accept=".csv,.txt,.tsv" onChange={(e) => handleCSVImportFile(e)} />
              <button onClick={() => csvImportRef.current?.click()} className="px-3 py-2 rounded-xl text-xs font-bold bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[var(--text-main)] border border-[var(--border)] flex items-center gap-1.5">
                <Upload size={14} className="text-emerald-500" /> CSV
              </button>
              <button onClick={() => setShowNewDeckForm(!showNewDeckForm)} className="px-3.5 py-2 rounded-xl text-xs font-bold bg-violet-600 hover:bg-violet-500 text-white flex items-center gap-1.5 shadow-lg shadow-violet-500/20">
                <Plus size={14} /> {t('cardStudy.newDeck')}
              </button>
            </div>
          </div>

          {/* Quiz & Oral Attempts History Drawer */}
          {showHistorySection && quizAttempts.length > 0 && (
            <div className="mb-6 p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)] space-y-2.5 animate-fade-in">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                  <History size={13} /> {isIt ? 'Storico Simulazioni Scritte & Orali' : 'Written & Oral Exam History'}
                </h3>
                <button onClick={() => setShowHistorySection(false)} className="text-[var(--text-muted)] hover:text-[var(--text-main)]"><X size={14} /></button>
              </div>
              <div className="grid sm:grid-cols-2 gap-2.5 max-h-64 overflow-y-auto custom-scrollbar">
                {quizAttempts.map(att => {
                  const canInspect = Boolean(att.questions && att.questions.length > 0 && att.evaluation);
                  return (
                  <div
                    key={att.id}
                    onClick={() => {
                      if (!canInspect) return;
                      setQuestions(att.questions || []);
                      setEvaluation(att.evaluation || null);
                      setUserAnswers({});
                      setTopicFocus(att.subject || att.title);
                      setSavedQuizMistakeCards(false);
                      setMode('quiz_results');
                    }}
                    className={`p-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border)] flex flex-col justify-between gap-2 ${
                      canInspect ? 'cursor-pointer hover:border-violet-500/40 transition-colors' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--text-main)] truncate">
                          {att.mode === 'oral' ? '🎙️ ' : '📝 '}{att.title}
                        </div>
                        <div className="text-[10px] font-mono text-[var(--text-muted)]">
                          {att.date} · {att.durationMinutes}m · {att.questionsCount} Q{canInspect ? (isIt ? ' · clicca per rivedere' : ' · click to inspect') : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className={`text-xs font-mono font-bold px-2 py-0.5 rounded-lg ${att.score >= 25 ? 'bg-emerald-500/15 text-emerald-400' : att.score >= 18 ? 'bg-violet-500/15 text-violet-400' : 'bg-rose-500/15 text-rose-400'}`}>
                          {att.score}/{att.maxScore}
                        </span>
                        <button onClick={(e) => { e.stopPropagation(); deleteQuizAttempt(att.id); }} className="text-[var(--text-muted)] hover:text-rose-400 p-1"><Trash2 size={12} /></button>
                      </div>
                    </div>
                    {att.missedTopics.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {att.missedTopics.slice(0, 3).map((mt, idx) => (
                          <span key={idx} className="text-[9px] px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-700 dark:text-rose-300 truncate max-w-[160px]">{mt}</span>
                        ))}
                      </div>
                    )}
                  </div>
                  );
                })}
              </div>
            </div>
          )}

          {showNewDeckForm && (
            <form onSubmit={handleCreateManualDeck} className="mb-5 p-4 rounded-2xl bg-[var(--bg-card)] border border-violet-500/30 shadow-sm grid sm:grid-cols-4 gap-3 items-end animate-slide-up">
              <div className="sm:col-span-2">
                <label className="text-[10px] uppercase font-bold text-[var(--text-muted)] block mb-1">{t('cardStudy.deckTitleLabel')}</label>
                <input autoFocus value={newDeckTitle} onChange={e => setNewDeckTitle(e.target.value)} placeholder={t('cardStudy.deckTitlePlaceholder')} className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl px-3 py-2 text-sm text-[var(--text-main)] focus:border-violet-500 outline-none" required />
              </div>
              <div>
                <label className="text-[10px] uppercase font-bold text-[var(--text-muted)] block mb-1">{t('projects.subjectPlaceholder')}</label>
                <input value={newDeckSubject} onChange={e => setNewDeckSubject(e.target.value)} placeholder={isIt ? 'es. Analisi 1' : 'e.g. Calculus'} className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl px-3 py-2 text-sm text-[var(--text-main)] focus:border-violet-500 outline-none" />
              </div>
              <div className="flex gap-2">
                <button type="submit" className="flex-1 bg-violet-600 hover:bg-violet-500 text-white py-2 px-3 rounded-xl text-xs font-bold">{t('common.save')}</button>
                <button type="button" onClick={() => setShowNewDeckForm(false)} className="p-2 rounded-xl bg-[var(--bg-input)] text-[var(--text-muted)] border border-[var(--border)]"><X size={16} /></button>
              </div>
              {realTests.length > 0 && (
                <div className="sm:col-span-4">
                  <label className="text-[10px] uppercase font-bold text-[var(--text-muted)] block mb-1">{t('cardStudy.linkExamOptional')}</label>
                  <select value={newDeckTestId} onChange={e => setNewDeckTestId(e.target.value)} className="w-full sm:w-72 bg-[var(--bg-input)] border border-[var(--border)] rounded-xl px-3 py-1.5 text-xs text-[var(--text-main)] outline-none">
                    <option value="">—</option>
                    {realTests.map(exam => <option key={exam.id} value={exam.id}>{exam.title}{exam.date ? ` (${exam.date})` : ''}</option>)}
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
                const leechCount = deck.cards.filter(c => isCardLeech(c)).length;
                const masteredCount = deck.cards.filter(c => c.repetitions >= 2).length;
                const masteryPct = deck.cards.length > 0 ? Math.round((masteredCount / deck.cards.length) * 100) : 0;
                const linkedExam = deck.testId ? tests.find(x => x.id === deck.testId) : null;
                const countdown = linkedExam && linkedExam.date >= todayStr ? computeExamCountdownBudget(deck.cards, linkedExam.date, todayStr) : null;

                return (
                  <div key={deck.id} className="bg-[var(--bg-card)] border border-[var(--border)] hover:border-violet-500/40 rounded-2xl p-5 flex flex-col justify-between transition-all shadow-sm">
                    <div>
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div className="min-w-0">
                          <h3 className="font-bold text-base text-[var(--text-main)] truncate">{deck.title}</h3>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            {deck.subject && <span className="text-[10px] px-2 py-0.5 rounded-full bg-violet-500/10 text-violet-400 border border-violet-500/20 font-medium">{deck.subject}</span>}
                            {linkedExam && <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-400 border border-rose-500/20 font-mono">🎓 {linkedExam.title}</span>}
                            {leechCount > 0 && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-rose-500/15 text-rose-400 font-bold">🩸 {leechCount}</span>}
                          </div>
                        </div>

                        {dueCount > 0 ? (
                          <span className="text-[10px] font-mono font-bold px-2 py-1 rounded-lg bg-violet-500/15 text-violet-400 border border-violet-500/30 shrink-0">{dueCount} {t('cardStudy.dueShort')}</span>
                        ) : (
                          <span className="text-[10px] font-mono font-bold px-2 py-1 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0">✓ {t('cardStudy.caughtUp')}</span>
                        )}
                      </div>

                      {countdown && (
                        <div className="mt-2 px-2.5 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] font-mono text-amber-700 dark:text-amber-300 flex items-center justify-between gap-2">
                          <span>⏳ -{countdown.daysUntilExam}g</span>
                          <span>{countdown.dailyBudget} {isIt ? 'card/giorno' : 'cards/day'}</span>
                        </div>
                      )}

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
                      <button onClick={() => startDeckStudy(deck, dueCount > 0, false)} className="flex-1 py-2 px-3 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold flex items-center justify-center gap-1.5">
                        <Play size={13} fill="currentColor" />
                        {dueCount > 0 ? `${t('cardStudy.reviewNow')} (${dueCount})` : t('cardStudy.studyAll')}
                      </button>
                      <button onClick={() => setPodcastDeck(deck)} className="p-2 rounded-xl bg-[var(--bg-input)] hover:bg-emerald-500/15 text-[var(--text-muted)] hover:text-emerald-400 border border-[var(--border)]" title={isIt ? 'Podcast AI 2 Voci' : '2-Speaker AI Podcast'}>
                        <Headphones size={14} />
                      </button>
                      <button onClick={() => { setActiveDeckId(deck.id); setEditorSearch(''); setMode('deck_editor'); }} className="p-2 rounded-xl bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-main)] border border-[var(--border)]" title={t('cardStudy.editDeck')}>
                        <Edit2 size={14} />
                      </button>
                      <button onClick={() => handleExportDeckCSV(deck)} className="p-2 rounded-xl bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-emerald-400 border border-[var(--border)]" title={t('cardStudy.exportCsv')}>
                        <Download size={14} />
                      </button>
                      <button onClick={() => handleDeleteDeck(deck)} className="p-2 rounded-xl bg-[var(--bg-input)] hover:bg-rose-500/15 text-[var(--text-muted)] hover:text-rose-400 border border-[var(--border)]" title={t('common.delete')}>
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
            {(() => {
              const totalStagedCount = uploadedFiles.length + selectedVaultDocs.length;
              return (
                <>
                  <div className="flex items-center gap-2 bg-[var(--bg-input)] p-1.5 rounded-2xl border border-[var(--border)] mb-5 max-w-md w-full">
                    <button onClick={() => { setUploadTab('files'); setError(null); }} className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-bold transition-all ${uploadTab === 'files' ? 'bg-[var(--bg-card)] text-[var(--text-main)] shadow-sm border border-[var(--border)]' : 'text-[var(--text-muted)]'}`}>
                      <Upload size={14} className={uploadTab === 'files' ? 'text-violet-500' : ''} />
                      <span>{t('cardStudy.tabFiles')}</span>
                      {totalStagedCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-violet-600 text-white">
                          {totalStagedCount}
                        </span>
                      )}
                    </button>
                    <button onClick={() => { setUploadTab('topic'); setError(null); }} className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-bold transition-all ${uploadTab === 'topic' ? 'bg-[var(--bg-card)] text-[var(--text-main)] shadow-sm border border-[var(--border)]' : 'text-[var(--text-muted)]'}`}>
                      <PenLine size={14} className={uploadTab === 'topic' ? 'text-emerald-500' : ''} /> {t('cardStudy.tabTopic')}
                    </button>
                  </div>

                  {uploadTab === 'files' ? (
                    <div className="w-full max-w-xl space-y-3">
                      <input
                        type="file"
                        ref={fileInputRef}
                        className="hidden"
                        multiple
                        accept={ORAL_MEDIA_ACCEPT}
                        onChange={handleFileUpload}
                      />

                      {totalStagedCount === 0 ? (
                        <div
                          onClick={() => !isUploadingFiles && fileInputRef.current?.click()}
                          onDragOver={e => { e.preventDefault(); setIsDraggingFiles(true); }}
                          onDragLeave={e => {
                            if (!e.currentTarget.contains(e.relatedTarget as Node)) setIsDraggingFiles(false);
                          }}
                          onDrop={async e => {
                            e.preventDefault();
                            setIsDraggingFiles(false);
                            const dropped = await extractDroppedFiles(e.dataTransfer);
                            if (dropped.length > 0) await appendStudyFiles(dropped);
                          }}
                          className={`w-full border-2 border-dashed rounded-3xl p-5 sm:p-8 flex flex-col items-center justify-center bg-[var(--bg-card)] cursor-pointer transition-all group ${
                            isDraggingFiles
                              ? 'border-violet-500 bg-violet-500/10 scale-[1.01]'
                              : 'border-[var(--border)] hover:bg-[var(--bg-input)] hover:border-violet-500/50'
                          }`}
                        >
                          <div className="w-16 h-16 rounded-full bg-[var(--bg-input)] flex items-center justify-center mb-4 shadow-inner border border-[var(--border)] group-hover:scale-110 transition-transform">
                            {isUploadingFiles ? (
                              <Loader2 size={28} className="text-violet-500 animate-spin" />
                            ) : (
                              <Upload size={30} className="text-[var(--text-muted)] group-hover:text-violet-500 transition-colors" />
                            )}
                          </div>
                          <h3 className="text-xl font-bold text-[var(--text-main)] mb-1.5">
                            {isUploadingFiles ? (isIt ? 'Caricamento materiale...' : 'Uploading material...') : t('cardStudy.upload')}
                          </h3>
                          <p className="text-[var(--text-muted)] max-w-sm text-center text-xs leading-relaxed mb-4">
                            {isUploadingFiles ? uploadProgressLabel : t('cardStudy.empty')}
                          </p>

                          <div className="flex flex-wrap items-center justify-center gap-3 pt-3 border-t border-[var(--border)] w-full" onClick={e => e.stopPropagation()}>
                            {vaultDocuments.length > 0 && (
                              <button
                                type="button"
                                onClick={() => { setVaultPickerMode('generate'); setVaultPickerOpen(true); }}
                                className="px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-500 text-xs font-bold flex items-center gap-1.5"
                              >
                                <FolderArchive size={14} /> {isIt ? `Scegli dal Knowledge Vault (${vaultDocuments.length})` : `Pick from Vault (${vaultDocuments.length})`}
                              </button>
                            )}
                            <button type="button" onClick={handleLoadDemo} className="text-xs text-emerald-500 hover:underline flex items-center gap-1">
                              <Sparkles size={12} /> {t('cardStudy.loadDemo')}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div
                          onDragOver={e => { e.preventDefault(); setIsDraggingFiles(true); }}
                          onDragLeave={e => {
                            if (!e.currentTarget.contains(e.relatedTarget as Node)) setIsDraggingFiles(false);
                          }}
                          onDrop={async e => {
                            e.preventDefault();
                            setIsDraggingFiles(false);
                            const dropped = await extractDroppedFiles(e.dataTransfer);
                            if (dropped.length > 0) await appendStudyFiles(dropped);
                          }}
                          className={`w-full rounded-3xl p-5 sm:p-6 bg-[var(--bg-card)] border-2 transition-all space-y-4 shadow-sm ${
                            isDraggingFiles ? 'border-violet-500 bg-violet-500/5' : 'border-violet-500/35'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <div className="w-8 h-8 rounded-xl bg-violet-500/15 text-violet-500 flex items-center justify-center shrink-0">
                                <Layers size={16} />
                              </div>
                              <div className="min-w-0">
                                <h3 className="text-sm font-bold text-[var(--text-main)]">
                                  {isIt
                                    ? `${totalStagedCount} ${totalStagedCount === 1 ? 'documento pronto' : 'documenti pronti'}`
                                    : `${totalStagedCount} ${totalStagedCount === 1 ? 'document ready' : 'documents ready'}`}
                                </h3>
                                <p className="text-[11px] text-[var(--text-muted)]">
                                  {isIt
                                    ? 'Puoi aggiungerne altri anche da cartelle diverse o trascinarli qui.'
                                    : 'Add more files from other folders or drag & drop them here.'}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => { setUploadedFiles([]); setSelectedVaultDocs([]); setError(null); }}
                              className="text-[11px] font-bold text-[var(--text-muted)] hover:text-rose-500 px-2.5 py-1 rounded-lg hover:bg-rose-500/10 transition-colors shrink-0"
                            >
                              {isIt ? 'Svuota' : 'Clear'}
                            </button>
                          </div>

                          {/* Staged files & Vault docs list */}
                          <div className="space-y-1.5 max-h-60 overflow-y-auto custom-scrollbar pr-1">
                            {selectedVaultDocs.map(doc => (
                              <div
                                key={`vault-${doc.id}`}
                                className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/25"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <FolderArchive size={14} className="shrink-0 text-amber-500" />
                                  <span className="text-xs font-medium text-[var(--text-main)] truncate">{doc.title}</span>
                                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0">Vault</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setSelectedVaultDocs(prev => prev.filter(d => d.id !== doc.id))}
                                  className="p-1 rounded-lg text-[var(--text-muted)] hover:text-rose-500 hover:bg-rose-500/10 transition-colors shrink-0"
                                  title={isIt ? 'Rimuovi' : 'Remove'}
                                >
                                  <X size={13} />
                                </button>
                              </div>
                            ))}
                            {uploadedFiles.map(f => (
                              <div
                                key={f.id}
                                className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--bg-input)] border border-[var(--border)]"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  {renderStudyMediaIcon(f.mimeType, 14)}
                                  <span className="text-xs font-medium text-[var(--text-main)] truncate">{f.name}</span>
                                  {f.sizeBytes ? (
                                    <span className="text-[10px] font-mono text-[var(--text-muted)] shrink-0">
                                      {formatFileSize(f.sizeBytes)}
                                    </span>
                                  ) : null}
                                  {f.uri && (
                                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-500 shrink-0">
                                      Gemini
                                    </span>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setUploadedFiles(prev => prev.filter(item => item.id !== f.id))}
                                  className="p-1 rounded-lg text-[var(--text-muted)] hover:text-rose-500 hover:bg-rose-500/10 transition-colors shrink-0"
                                  title={isIt ? 'Rimuovi' : 'Remove'}
                                >
                                  <X size={13} />
                                </button>
                              </div>
                            ))}
                          </div>

                          {/* Multi-folder Add More & Vault Controls */}
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <button
                              type="button"
                              disabled={isUploadingFiles}
                              onClick={() => fileInputRef.current?.click()}
                              className="flex-1 min-w-[200px] py-2.5 px-3.5 rounded-xl border border-dashed border-violet-500/45 bg-violet-500/8 hover:bg-violet-500/15 text-violet-500 text-xs font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                            >
                              {isUploadingFiles ? (
                                <Loader2 size={14} className="animate-spin" />
                              ) : (
                                <FolderPlus size={14} />
                              )}
                              <span>
                                {isUploadingFiles
                                  ? uploadProgressLabel || (isIt ? 'Caricamento...' : 'Uploading...')
                                  : isIt
                                    ? '+ Aggiungi altri file (altra cartella)'
                                    : '+ Add more files (another folder)'}
                              </span>
                            </button>
                            {vaultDocuments.length > 0 && (
                              <button
                                type="button"
                                disabled={isUploadingFiles}
                                onClick={() => { setVaultPickerMode('generate'); setVaultPickerOpen(true); }}
                                className="py-2.5 px-3.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-500 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
                              >
                                <FolderArchive size={14} /> {isIt ? '+ Dal Vault' : '+ From Vault'}
                              </button>
                            )}
                          </div>

                          {/* Proceed CTA */}
                          <button
                            type="button"
                            disabled={isUploadingFiles}
                            onClick={() => { setError(null); setMode('selection'); }}
                            className="w-full py-3 px-4 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-violet-500/25 transition-all"
                          >
                            <span>
                              {isIt
                                ? `Continua con ${totalStagedCount} ${totalStagedCount === 1 ? 'documento' : 'documenti'}`
                                : `Continue with ${totalStagedCount} ${totalStagedCount === 1 ? 'document' : 'documents'}`}
                            </span>
                            <ArrowRight size={16} />
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="w-full max-w-xl bg-[var(--bg-card)] border border-[var(--border)] rounded-3xl p-6 shadow-sm space-y-4">
                      {totalStagedCount > 0 && (
                        <div className="px-3 py-2 rounded-xl bg-violet-500/10 border border-violet-500/25 text-xs text-violet-500 flex items-center justify-between gap-2">
                          <span className="font-medium">
                            {isIt
                              ? `📎 ${totalStagedCount} ${totalStagedCount === 1 ? 'documento allegato' : 'documenti allegati'} saranno inclusi insieme agli appunti`
                              : `📎 ${totalStagedCount} attached ${totalStagedCount === 1 ? 'document' : 'documents'} will be included with your notes`}
                          </span>
                          <button
                            type="button"
                            onClick={() => setUploadTab('files')}
                            className="font-bold underline shrink-0"
                          >
                            {isIt ? 'Gestisci' : 'Manage'}
                          </button>
                        </div>
                      )}
                      <div>
                        <label className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] block mb-1.5">{t('cardStudy.topicFocusLabel')}</label>
                        <input type="text" value={topicFocus} onChange={(e) => setTopicFocus(e.target.value)} placeholder={t('cardStudy.topicPlaceholder')} className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl px-4 py-3 text-sm text-[var(--text-main)] outline-none focus:border-emerald-500" />
                      </div>
                      <div>
                        <label className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] block mb-1.5">{t('cardStudy.notesOptional')}</label>
                        <textarea value={textNotes} onChange={(e) => setTextNotes(e.target.value)} placeholder={t('cardStudy.textNotesPlaceholder')} rows={4} className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl p-4 text-xs font-mono text-[var(--text-main)] outline-none focus:border-emerald-500 resize-none" />
                      </div>
                      <button
                        onClick={() => {
                          if (!topicFocus.trim() && !textNotes.trim() && totalStagedCount === 0) { setError(isIt ? 'Inserisci almeno un argomento o degli appunti.' : 'Enter a topic or notes.'); return; }
                          setError(null); setMode('selection');
                        }}
                        className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3 px-4 rounded-xl flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20"
                      >
                        <span>{t('cardStudy.continueToMode')}</span> <ArrowRight size={16} />
                      </button>
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </section>

        <VaultPickerModal
          open={vaultPickerOpen && vaultPickerMode === 'generate'}
          onClose={() => setVaultPickerOpen(false)}
          selectedIds={selectedVaultDocs.map(d => d.id)}
          onConfirm={(docs) => {
            setSelectedVaultDocs(docs);
            if (!topicFocus && docs[0]) setTopicFocus(docs[0].title);
            if (docs[0]?.testId) setGenLinkTestId(docs[0].testId);
            setUploadTab('files');
          }}
        />
        <PodcastModal open={!!podcastDeck} deck={podcastDeck} onClose={() => setPodcastDeck(null)} />
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: DECK EDITOR (ADD / EDIT / DELETE / IMAGE OCCLUSION / EXPAND AI)
  // =========================================================================
  if (mode === 'deck_editor' && activeDeck) {
    const filteredCards = activeDeck.cards.filter(c => {
      const q = editorSearch.trim().toLowerCase();
      return !q || c.front.toLowerCase().includes(q) || c.back.toLowerCase().includes(q);
    });
    const dueCount = activeDeck.cards.filter(c => isCardDue(c, todayStr)).length;

    return (
      <div className="px-4 pt-3 pb-10 sm:p-6 md:p-8 max-w-5xl mx-auto min-h-[calc(100dvh-5rem)] md:min-h-screen animate-fade-in">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6 pb-4 border-b border-[var(--border)]">
          <div className="flex items-center gap-3 min-w-0">
            <button onClick={() => setMode('upload')} className="p-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)]"><ArrowLeft size={18} /></button>
            <div className="min-w-0">
              <input value={activeDeck.title} onChange={e => updateDeck(activeDeck.id, { title: e.target.value })} className="text-xl font-bold bg-transparent text-[var(--text-main)] outline-none border-b border-transparent focus:border-violet-500 truncate w-full" />
              <div className="flex flex-wrap items-center gap-2 mt-1">
                <input value={activeDeck.subject || ''} onChange={e => updateDeck(activeDeck.id, { subject: e.target.value })} placeholder={t('projects.subjectPlaceholder')} className="text-xs bg-transparent text-[var(--text-muted)] outline-none border-b border-transparent focus:border-violet-500 w-28" />
                {realTests.length > 0 && (
                  <select
                    value={activeDeck.testId || ''}
                    onChange={e => updateDeck(activeDeck.id, { testId: e.target.value || undefined })}
                    className="text-[11px] bg-[var(--bg-input)] border border-[var(--border)] rounded-lg px-2 py-0.5 text-[var(--text-muted)] outline-none"
                  >
                    <option value="">🎓 {isIt ? 'Collega esame...' : 'Link exam...'}</option>
                    {realTests.map(ex => <option key={ex.id} value={ex.id}>{ex.title}</option>)}
                  </select>
                )}
                <span className="text-[11px] font-mono text-violet-400">• {activeDeck.cards.length} ({dueCount} {t('cardStudy.dueShort')})</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input type="file" ref={deckCsvImportRef} className="hidden" accept=".csv,.txt,.tsv" onChange={(e) => handleCSVImportFile(e, activeDeck.id)} />
            <input type="file" ref={expandFileInputRef} className="hidden" multiple accept={ORAL_MEDIA_ACCEPT} onChange={async (e) => {
              const files = e.target.files ? Array.from(e.target.files) : [];
              e.target.value = '';
              if (files.length > 0) await appendExpandFiles(files);
            }} />
            <button onClick={() => setOcclusionModalOpen(true)} className="px-3 py-2 rounded-xl text-xs font-bold bg-[var(--bg-card)] border border-[var(--border)] hover:border-violet-500/40 text-[var(--text-main)] flex items-center gap-1.5">
              <ImageIcon size={13} className="text-amber-400" /> Occlusion
            </button>
            <button onClick={() => setShowExpandPanel(prev => !prev)} className={`px-3 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 ${showExpandPanel ? 'bg-violet-500/15 border-violet-500/40 text-violet-400' : 'bg-[var(--bg-card)] border-[var(--border)] text-[var(--text-main)]'}`}>
              <Sparkles size={13} className="text-violet-400" /> {t('cardStudy.expandDeckBtn')}
            </button>
            <button onClick={() => deckCsvImportRef.current?.click()} className="px-3 py-2 rounded-xl text-xs font-bold bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-main)] flex items-center gap-1.5"><Upload size={13} className="text-emerald-500" /> CSV</button>
            <button onClick={() => handleExportDeckCSV(activeDeck)} className="px-3 py-2 rounded-xl text-xs font-bold bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-main)] flex items-center gap-1.5"><Download size={13} className="text-blue-400" /> CSV</button>
            <button onClick={() => startDeckStudy(activeDeck, dueCount > 0, false)} className="px-4 py-2 rounded-xl text-xs font-bold bg-violet-600 hover:bg-violet-500 text-white flex items-center gap-1.5 shadow-lg shadow-violet-500/20">
              <Play size={13} fill="currentColor" /> {dueCount > 0 ? `${t('cardStudy.reviewNow')} (${dueCount})` : t('cardStudy.studyAll')}
            </button>
          </div>
        </div>

        {/* AI Gap-Filler Panel (supports multi-folder staging + Vault!) */}
        {showExpandPanel && (
          <div
            onDragOver={e => { e.preventDefault(); setIsDraggingExpand(true); }}
            onDragLeave={e => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setIsDraggingExpand(false);
            }}
            onDrop={async e => {
              e.preventDefault();
              setIsDraggingExpand(false);
              const dropped = await extractDroppedFiles(e.dataTransfer);
              if (dropped.length > 0) await appendExpandFiles(dropped);
            }}
            className={`mb-6 p-4 rounded-2xl bg-gradient-to-r from-violet-500/10 via-fuchsia-500/5 to-transparent border transition-all space-y-3 ${
              isDraggingExpand ? 'border-violet-500 ring-2 ring-violet-500/30' : 'border-violet-500/30'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[var(--text-main)] flex items-center gap-2"><Sparkles size={15} className="text-violet-400" /> {t('cardStudy.expandDeckTitle')}</h3>
                <p className="text-xs text-[var(--text-muted)] mt-1">{t('cardStudy.expandDeckHint')}</p>
              </div>
              <button
                onClick={() => { setShowExpandPanel(false); setExpandStagedFiles([]); setExpandStagedVaultDocs([]); }}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                <X size={15} />
              </button>
            </div>

            {(expandStagedFiles.length > 0 || expandStagedVaultDocs.length > 0) && (
              <div className="flex flex-wrap items-center gap-1.5">
                {expandStagedVaultDocs.map(doc => (
                  <span key={`exp-v-${doc.id}`} className="inline-flex items-center gap-1.5 bg-amber-500/15 border border-amber-500/30 text-amber-500 px-2.5 py-1 rounded-full text-xs font-mono max-w-[240px]">
                    <FolderArchive size={11} className="shrink-0" />
                    <span className="truncate">{doc.title}</span>
                    <button type="button" onClick={() => setExpandStagedVaultDocs(prev => prev.filter(d => d.id !== doc.id))} className="hover:text-rose-500">
                      <X size={11} />
                    </button>
                  </span>
                ))}
                {expandStagedFiles.map(f => (
                  <span key={f.id} className="inline-flex items-center gap-1.5 bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-main)] px-2.5 py-1 rounded-full text-xs font-mono max-w-[240px]">
                    {renderStudyMediaIcon(f.mimeType, 11)}
                    <span className="truncate">{f.name}</span>
                    <button type="button" onClick={() => setExpandStagedFiles(prev => prev.filter(item => item.id !== f.id))} className="text-[var(--text-muted)] hover:text-rose-500">
                      <X size={11} />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isUploadingExpand}
                onClick={() => expandFileInputRef.current?.click()}
                className="px-3.5 py-2 rounded-xl text-xs font-bold bg-[var(--bg-card)] border border-violet-500/40 text-[var(--text-main)] hover:border-violet-500 flex items-center gap-1.5 disabled:opacity-50"
              >
                {isUploadingExpand ? <Loader2 size={13} className="animate-spin text-violet-400" /> : <FolderPlus size={13} className="text-violet-400" />}
                {expandStagedFiles.length > 0
                  ? (isIt ? '+ Aggiungi altri file (altra cartella)' : '+ Add more files (another folder)')
                  : t('cardStudy.expandUploadPdf')}
              </button>
              {vaultDocuments.length > 0 && (
                <button
                  type="button"
                  onClick={() => { setVaultPickerMode('expand'); setVaultPickerOpen(true); }}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold bg-amber-500/15 border border-amber-500/35 text-amber-500 flex items-center gap-1.5"
                >
                  <FolderArchive size={13} /> {isIt ? '+ Da Knowledge Vault' : '+ From Vault'}
                </button>
              )}
              {expandStagedFiles.length + expandStagedVaultDocs.length > 0 ? (
                <button
                  type="button"
                  disabled={isUploadingExpand}
                  onClick={() => handleExpandDeckWithAI(activeDeck, expandStagedFiles, expandStagedVaultDocs)}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-violet-600 hover:bg-violet-500 text-white flex items-center gap-1.5 shadow-md shadow-violet-500/20 disabled:opacity-50"
                >
                  <Sparkles size={13} />
                  {isIt
                    ? `Genera flashcard mancanti (${expandStagedFiles.length + expandStagedVaultDocs.length})`
                    : `Generate missing cards (${expandStagedFiles.length + expandStagedVaultDocs.length})`}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleExpandDeckWithAI(activeDeck, [])}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold bg-[var(--bg-input)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)] flex items-center gap-1.5"
                >
                  <Brain size={13} /> {t('cardStudy.expandByTopic')}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Add New Card Form */}
        <form onSubmit={handleAddCardManual} className="mb-8 p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)] shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5"><Plus size={14} className="text-violet-500" /> {t('cardStudy.addCard')}</h3>
            <span className="text-[10px] font-mono text-[var(--text-muted)]">{isIt ? 'Supporta Cloze: {{c1::termine}}' : 'Supports Cloze: {{c1::term}}'}</span>
          </div>
          <div className="grid md:grid-cols-2 gap-3">
            <textarea value={newCardFront} onChange={e => setNewCardFront(e.target.value)} placeholder={`${t('cardStudy.front')} (Markdown / LaTeX / {{c1::Cloze}})...`} rows={2} className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl p-3 text-sm text-[var(--text-main)] focus:border-violet-500 outline-none resize-none" />
            <textarea value={newCardBack} onChange={e => setNewCardBack(e.target.value)} placeholder={`${t('cardStudy.back')} (Markdown / LaTeX)...`} rows={2} className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl p-3 text-sm text-[var(--text-main)] focus:border-violet-500 outline-none resize-none" />
          </div>
          <div className="flex justify-end">
            <button type="submit" disabled={!newCardFront.trim() || !newCardBack.trim()} className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5">
              <Plus size={14} /> {t('cardStudy.addCard')}
            </button>
          </div>
        </form>

        {/* Search & Cards List */}
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="relative flex-1 max-w-sm">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input value={editorSearch} onChange={e => setEditorSearch(e.target.value)} placeholder={t('cardStudy.searchCards')} className="w-full bg-[var(--bg-card)] border border-[var(--border)] rounded-xl pl-9 pr-3 py-2 text-xs text-[var(--text-main)] focus:border-violet-500 outline-none" />
          </div>
          <span className="text-xs font-mono text-[var(--text-muted)]">{filteredCards.length} / {activeDeck.cards.length}</span>
        </div>

        <div className="space-y-3">
          {filteredCards.map((card, idx) => {
            const due = isCardDue(card, todayStr);
            const leech = isCardLeech(card);
            const isEditing = editingCardId === card.id;
            return (
              <div key={card.id} className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)]">
                {isEditing ? (
                  <div className="space-y-3">
                    <div className="grid md:grid-cols-2 gap-3">
                      <textarea autoFocus value={editFront} onChange={e => setEditFront(e.target.value)} rows={3} className="w-full bg-[var(--bg-input)] border border-violet-500 rounded-xl p-3 text-sm outline-none resize-none" />
                      <textarea value={editBack} onChange={e => setEditBack(e.target.value)} rows={3} className="w-full bg-[var(--bg-input)] border border-violet-500 rounded-xl p-3 text-sm outline-none resize-none" />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button onClick={() => setEditingCardId(null)} className="px-3 py-1.5 rounded-lg bg-[var(--bg-input)] text-xs text-[var(--text-muted)]">{t('common.cancel')}</button>
                      <button onClick={() => handleSaveCardEdit(card.id)} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold flex items-center gap-1"><Save size={12} /> {t('common.save')}</button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start justify-between gap-4">
                    <div className="grid md:grid-cols-2 gap-4 flex-1 min-w-0">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 mb-1">
                          <span className="text-[10px] font-mono uppercase text-[var(--text-muted)]">#{idx + 1} · {card.cardType || 'basic'}</span>
                          {leech && <span className="text-[9px] px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-400 font-bold">🩸 Leech</span>}
                        </div>
                        <RichText content={card.front} />
                        {card.imageData && <img src={card.imageData} alt="" className="mt-2 max-h-24 rounded-lg border border-[var(--border)]" />}
                      </div>
                      <div className="min-w-0 md:border-l md:border-[var(--border)] md:pl-4">
                        <span className="text-[10px] font-mono uppercase text-emerald-500 block mb-1">{t('cardStudy.back')}</span>
                        <RichText content={card.back} />
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-2 shrink-0">
                      <div className="flex items-center gap-1">
                        <button onClick={() => { setEditingCardId(card.id); setEditFront(card.front); setEditBack(card.back); }} className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-input)]"><Edit2 size={14} /></button>
                        <button onClick={() => handleDeleteCardConfirm(activeDeck.id, card.id)} className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-rose-500 hover:bg-rose-500/10"><Trash2 size={14} /></button>
                      </div>
                      <span className={`text-[10px] font-mono px-2 py-0.5 rounded border flex items-center gap-1 ${due ? 'bg-violet-500/10 text-violet-400 border-violet-500/20' : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border)]'}`}>
                        <Clock size={10} /> {due ? t('cardStudy.dueShort') : card.nextReviewDate}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <ImageOcclusionModal open={occlusionModalOpen} onClose={() => setOcclusionModalOpen(false)} onSaveCard={handleSaveOcclusionCard} />
        <VaultPickerModal
          open={vaultPickerOpen && vaultPickerMode === 'expand'}
          onClose={() => setVaultPickerOpen(false)}
          selectedIds={expandStagedVaultDocs.map(d => d.id)}
          onConfirm={(docs) => setExpandStagedVaultDocs(docs)}
        />
      </div>
    );
  }

  // =========================================================================
  // VIEW 3: MODE SELECTION (FLASHCARDS / WRITTEN EXAM / SIMILAR EXAM / ORAL EXAM)
  // =========================================================================
  if (mode === 'selection') {
    const depthOptions: { id: FlashcardCoverageDepth; title: string; desc: string; recommended?: boolean }[] = [
      { id: 'standard', title: t('cardStudy.coverageStandardTitle'), desc: t('cardStudy.coverageStandardDesc') },
      { id: 'complete', title: t('cardStudy.coverageCompleteTitle'), desc: t('cardStudy.coverageCompleteDesc') },
      { id: 'exhaustive', title: t('cardStudy.coverageExhaustiveTitle'), desc: t('cardStudy.coverageExhaustiveDesc'), recommended: true },
    ];

    const difficultyOptions: { id: ExamDifficulty; label: string }[] = [
      { id: 'easier', label: isIt ? '🌱 Guidata' : '🌱 Guided' },
      { id: 'same', label: isIt ? '= Identica' : '= Identical' },
      { id: 'harder', label: isIt ? '🔥 +Difficile' : '🔥 Harder' },
    ];

    return (
      <div className="px-4 pt-3 pb-10 sm:p-6 md:p-8 max-w-4xl mx-auto min-h-[calc(100dvh-5rem)] md:min-h-screen flex flex-col justify-center animate-scale-in">
        <h2 className="text-2xl sm:text-3xl font-bold text-center mb-3 text-[var(--text-main)]">{t('cardStudy.modeSelect')}</h2>

        {/* Attached Files & Vault Sources Card (supports drag & drop + multi-folder stacking!) */}
        <div
          onDragOver={e => { e.preventDefault(); setIsDraggingFiles(true); }}
          onDragLeave={e => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setIsDraggingFiles(false);
          }}
          onDrop={async e => {
            e.preventDefault();
            setIsDraggingFiles(false);
            const dropped = await extractDroppedFiles(e.dataTransfer);
            if (dropped.length > 0) await appendStudyFiles(dropped);
          }}
          className={`mb-5 p-3.5 sm:p-4 rounded-2xl max-w-3xl mx-auto w-full border transition-all space-y-2.5 ${
            isDraggingFiles
              ? 'bg-violet-500/10 border-violet-500 ring-2 ring-violet-500/30'
              : 'bg-[var(--bg-card)] border-[var(--border)]'
          }`}
        >
          <input
            type="file"
            ref={selectionFileInputRef}
            className="hidden"
            multiple
            accept={ORAL_MEDIA_ACCEPT}
            onChange={handleFileUpload}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
              <Layers size={12} className="text-violet-400" />
              {isIt
                ? `Materiali caricati (${uploadedFiles.length + selectedVaultDocs.length})`
                : `Loaded materials (${uploadedFiles.length + selectedVaultDocs.length})`}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={isUploadingFiles}
                onClick={() => selectionFileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold bg-violet-500/12 hover:bg-violet-500/20 text-violet-500 border border-violet-500/35 transition-colors disabled:opacity-50"
              >
                {isUploadingFiles ? <Loader2 size={12} className="animate-spin" /> : <FolderPlus size={12} />}
                {isUploadingFiles
                  ? (uploadProgressLabel || (isIt ? 'Caricamento...' : 'Uploading...'))
                  : (isIt ? '+ Aggiungi da un’altra cartella' : '+ Add from another folder')}
              </button>
              {vaultDocuments.length > 0 && (
                <button
                  type="button"
                  disabled={isUploadingFiles}
                  onClick={() => { setVaultPickerMode('selection'); setVaultPickerOpen(true); }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold bg-amber-500/12 hover:bg-amber-500/20 text-amber-500 border border-amber-500/35 transition-colors disabled:opacity-50"
                >
                  <FolderArchive size={11} /> {isIt ? '+ Dal Vault' : '+ From Vault'}
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {selectedVaultDocs.map(doc => (
              <span key={doc.id} className="inline-flex items-center gap-1.5 bg-amber-500/10 border border-amber-500/30 text-amber-500 px-2.5 py-1 rounded-full text-xs font-mono max-w-[260px]">
                <FolderArchive size={11} className="shrink-0" />
                <span className="truncate">{doc.title}</span>
                <button
                  type="button"
                  onClick={() => setSelectedVaultDocs(prev => prev.filter(d => d.id !== doc.id))}
                  className="hover:text-rose-500 ml-0.5"
                  title={isIt ? 'Rimuovi' : 'Remove'}
                >
                  <X size={11} />
                </button>
              </span>
            ))}
            {uploadedFiles.map(f => (
              <span key={f.id} className="inline-flex items-center gap-1.5 bg-[var(--bg-input)] border border-[var(--border)] text-[var(--text-main)] px-2.5 py-1 rounded-full text-xs font-mono max-w-[260px]">
                {renderStudyMediaIcon(f.mimeType, 11)}
                <span className="truncate">{f.name}</span>
                {f.sizeBytes ? (
                  <span className="text-[10px] text-[var(--text-muted)] shrink-0">{formatFileSize(f.sizeBytes)}</span>
                ) : null}
                <button
                  type="button"
                  onClick={() => setUploadedFiles(prev => prev.filter(item => item.id !== f.id))}
                  className="text-[var(--text-muted)] hover:text-rose-500 ml-0.5"
                  title={isIt ? 'Rimuovi' : 'Remove'}
                >
                  <X size={11} />
                </button>
              </span>
            ))}
            {selectedVaultDocs.length === 0 && uploadedFiles.length === 0 && (
              <span className="text-xs text-[var(--text-muted)] italic">
                {topicFocus
                  ? (isIt ? `Solo argomento/appunti: "${topicFocus}" — trascina qui file o clicca sopra per allegarli` : `Topic/notes only: "${topicFocus}" — drop files here or click above to attach`)
                  : (isIt ? 'Trascina file/cartelle qui oppure clicca "+ Aggiungi da un’altra cartella"' : 'Drop files/folders here or click "+ Add from another folder"')}
              </span>
            )}
          </div>
        </div>

        <div className="mb-4 p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)] max-w-3xl mx-auto w-full grid sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] block mb-1.5 flex items-center gap-1.5">
              <Target size={13} className="text-violet-400" /> {t('cardStudy.topicFocusLabel')}
            </label>
            <input type="text" value={topicFocus} onChange={(e) => setTopicFocus(e.target.value)} placeholder={isIt ? 'es. Sistemi Operativi — Monitor, Semafori, Pipe POSIX' : t('cardStudy.topicPlaceholder')} className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl px-3 py-2 text-sm text-[var(--text-main)] outline-none focus:border-violet-500" />
          </div>
          <div>
            <label className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] block mb-1.5">
              🎓 {t('cardStudy.linkExamOptional')}
            </label>
            <select value={genLinkTestId} onChange={e => setGenLinkTestId(e.target.value)} className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl px-3 py-2 text-sm text-[var(--text-main)] outline-none focus:border-violet-500">
              <option value="">—</option>
              {realTests.map(ex => <option key={ex.id} value={ex.id}>{ex.title}{ex.date ? ` (${ex.date})` : ''}</option>)}
            </select>
          </div>
        </div>

        {/* Depth + Cloze Card Style Selector */}
        <div className="mb-6 p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)] max-w-3xl mx-auto w-full space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
              <Sparkles size={13} className="text-violet-400" /> {t('cardStudy.coverageLabel')}
            </label>
            <div className="flex bg-[var(--bg-input)] p-0.5 rounded-xl border border-[var(--border)] text-[11px] font-bold">
              <button type="button" onClick={() => setCardStyle('standard')} className={`px-2.5 py-1 rounded-lg ${cardStyle === 'standard' ? 'bg-violet-600 text-white' : 'text-[var(--text-muted)]'}`}>Q&A</button>
              <button type="button" onClick={() => setCardStyle('cloze')} className={`px-2.5 py-1 rounded-lg ${cardStyle === 'cloze' ? 'bg-violet-600 text-white' : 'text-[var(--text-muted)]'}`}>Cloze {"{{...}}"}</button>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {depthOptions.map(opt => {
              const active = coverageDepth === opt.id;
              return (
                <button key={opt.id} type="button" onClick={() => setCoverageDepth(opt.id)} className={`p-3 rounded-xl border text-left transition-all ${active ? 'bg-violet-500/12 border-violet-500 ring-1 ring-violet-500/40' : 'bg-[var(--bg-input)] border-[var(--border)]'}`}>
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <span className={`text-xs font-bold ${active ? 'text-violet-400' : 'text-[var(--text-main)]'}`}>{opt.title}</span>
                    {opt.recommended && <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-violet-500/20 text-violet-400">{t('cardStudy.recommendedBadge')}</span>}
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] leading-snug">{opt.desc}</p>
                </button>
              );
            })}
          </div>
        </div>

        {error && (
          <div className="max-w-3xl mx-auto w-full mb-5 p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-sm flex items-center gap-3">
            <AlertCircle size={18} className="shrink-0" /> <span>{error}</span>
          </div>
        )}

        <div className="grid sm:grid-cols-2 gap-4 max-w-3xl mx-auto w-full">
          {/* 1. Similar / Clone Exam Card (NEW!) */}
          <div className="p-5 sm:p-6 rounded-3xl bg-[var(--bg-card)] border-2 border-cyan-500/35 hover:border-cyan-500 transition-all group text-left flex flex-col justify-between shadow-sm">
            <div>
              <div className="flex items-start justify-between gap-2 mb-3">
                <div className="w-12 h-12 rounded-2xl bg-cyan-500/15 text-cyan-500 flex items-center justify-center group-hover:scale-105 transition-transform">
                  <Copy size={24} />
                </div>
                <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-cyan-500/15 text-cyan-500 border border-cyan-500/30">
                  {isIt ? 'Appelli & Codici' : 'Past Exams & Code'}
                </span>
              </div>
              <h3 className="text-lg font-bold mb-1.5 text-[var(--text-main)]">
                {isIt ? 'Esame Simile · Nuovi Esercizi' : 'Similar Exam · Fresh Problems'}
              </h3>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed mb-3">
                {isIt
                  ? 'Analizza i PDF d’esame, gli esercizi o il codice caricato e crea una traccia inedita con stessa impostazione, punteggi e difficoltà ma esercizi completamente diversi.'
                  : 'Mirrors the layout, coding/problem style, and difficulty of your uploaded past exams or code — generating 100% brand-new original exercises.'}
              </p>
              <div className="flex flex-wrap gap-1.5 mb-4">
                {difficultyOptions.map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setCloneDifficulty(opt.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                      cloneDifficulty === opt.id
                        ? 'bg-cyan-600 text-white border-cyan-600 shadow-sm'
                        : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border)] hover:border-cyan-500/40'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleGenerateQuiz('clone_exam')}
              className="w-full py-2.5 px-4 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-md shadow-cyan-500/20 transition-all"
            >
              <Code2 size={14} /> {isIt ? 'Genera Traccia Simile Inedita' : 'Generate Brand-New Similar Exam'}
            </button>
          </div>

          {/* 2. Standard Written Exam Card */}
          <button onClick={() => handleGenerateQuiz('standard')} className="p-5 sm:p-6 rounded-3xl bg-[var(--bg-card)] border border-[var(--border)] hover:border-emerald-500 transition-all group text-left flex flex-col justify-between">
            <div>
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center mb-4 group-hover:scale-105 transition-transform"><GraduationCap size={26} /></div>
              <h3 className="text-lg font-bold mb-1.5 text-[var(--text-main)]">{t('cardStudy.modeQuiz')}</h3>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed mb-4">{t('cardStudy.descQuiz')}</p>
            </div>
            <div className="text-xs font-bold text-emerald-500 flex items-center gap-1 pt-3 border-t border-[var(--border)]"><Check size={13} /> 0–30 + Weak-Spot</div>
          </button>

          {/* 3. Flashcards Card */}
          <button onClick={handleGenerateFlashcards} className="p-5 sm:p-6 rounded-3xl bg-[var(--bg-card)] border border-[var(--border)] hover:border-violet-500 transition-all group text-left flex flex-col justify-between">
            <div>
              <div className="w-12 h-12 rounded-2xl bg-violet-500/10 text-violet-500 flex items-center justify-center mb-4 group-hover:scale-105 transition-transform"><Layers size={26} /></div>
              <h3 className="text-lg font-bold mb-1.5 text-[var(--text-main)]">{t('cardStudy.modeFlash')}</h3>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed mb-4">{t('cardStudy.descFlash')}</p>
            </div>
            <div className="text-xs font-bold text-violet-400 flex items-center gap-1 pt-3 border-t border-[var(--border)]"><Check size={13} /> FSRS-5 · {cardStyle === 'cloze' ? 'Cloze' : 'Q&A'}</div>
          </button>

          {/* 4. Oral Exam Card */}
          <button onClick={handleLaunchOralFromSelection} className="p-5 sm:p-6 rounded-3xl bg-[var(--bg-card)] border border-[var(--border)] hover:border-rose-500 transition-all group text-left flex flex-col justify-between">
            <div>
              <div className="w-12 h-12 rounded-2xl bg-rose-500/10 text-rose-400 flex items-center justify-center mb-4 group-hover:scale-105 transition-transform"><Mic size={26} /></div>
              <h3 className="text-lg font-bold mb-1.5 text-[var(--text-main)]">{isIt ? 'Esame Orale AI' : 'AI Oral Exam'}</h3>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed mb-4">{isIt ? 'Interrogazione vocale adattiva con professore AI, allegati live e rubrica /30.' : 'Adaptive voice interrogation with AI professor, live attachments & /30 rubric.'}</p>
            </div>
            <div className="text-xs font-bold text-rose-400 flex items-center gap-1 pt-3 border-t border-[var(--border)]"><Check size={13} /> {isIt ? 'Voce + Media + Lacune' : 'Voice + Media + Gaps'}</div>
          </button>
        </div>

        <div className="mt-7 flex flex-wrap items-center justify-center gap-4">
          <button
            type="button"
            onClick={() => setMode('upload')}
            className="text-[var(--text-muted)] hover:text-violet-500 flex items-center justify-center gap-1.5 text-sm font-medium transition-colors"
          >
            <ArrowLeft size={15} /> {isIt ? 'Torna a modificare i file' : 'Back to edit files'}
          </button>
          <span className="text-[var(--border)]">•</span>
          <button
            type="button"
            onClick={resetAll}
            className="text-[var(--text-muted)] hover:text-rose-500 flex items-center justify-center gap-1.5 text-sm transition-colors"
          >
            <X size={15} /> {t('cardStudy.cancel')}
          </button>
        </div>

        <VaultPickerModal
          open={vaultPickerOpen && vaultPickerMode === 'selection'}
          onClose={() => setVaultPickerOpen(false)}
          selectedIds={selectedVaultDocs.map(d => d.id)}
          onConfirm={(docs) => {
            setSelectedVaultDocs(docs);
            if (!topicFocus && docs[0]) setTopicFocus(docs[0].title);
            if (docs[0]?.testId && !genLinkTestId) setGenLinkTestId(docs[0].testId);
          }}
        />
      </div>
    );
  }

  // =========================================================================
  // VIEW 4: FSRS-5 FLASHCARD STUDY VIEW (Cloze, Occlusion, Type-Answer, Commute, Calibration)
  // =========================================================================
  if (mode === 'flashcards') {
    if (sessionCompleted) {
      return (
        <div className="flex flex-col items-center justify-center min-h-[80dvh] animate-scale-in text-center p-8">
          <div className="w-24 h-24 bg-emerald-500/10 text-emerald-500 rounded-full flex items-center justify-center mb-6"><CheckCircle size={48} /></div>
          <h2 className="text-3xl font-bold text-[var(--text-main)] mb-2">{t('cardStudy.masteryReached')}</h2>
          <p className="text-[var(--text-muted)] mb-8 max-w-md">
            {t('cardStudy.allConceptsMastered')} (<strong className="text-emerald-400">{sessionReviewedCount || totalSessionCards}</strong>)
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            {activeDeck && (
              <button onClick={() => startDeckStudy(activeDeck, false, cramMode)} className="px-6 py-3 bg-violet-600 hover:bg-violet-500 text-white rounded-xl font-bold flex items-center gap-2">
                <RefreshCw size={16} /> {t('cardStudy.restartDeck')}
              </button>
            )}
            <button onClick={resetAll} className="px-6 py-3 bg-[var(--text-main)] text-[var(--bg-main)] rounded-xl font-bold hover:opacity-90">
              {t('cardStudy.return')}
            </button>
          </div>
        </div>
      );
    }

    const linkedExamDate = currentCardDeck?.testId
      ? tests.find(ex => ex.id === currentCardDeck.testId && Boolean(ex.date) && ex.date! >= todayStr)?.date
      : undefined;
    const intervals = currentCard
      ? previewFSRSIntervals(currentCard, settings.language, { targetRetention: settings.targetRetention ?? 0.90, examDate: linkedExamDate })
      : null;
    const isCloze = currentCard ? (currentCard.cardType === 'cloze' || hasClozeSyntax(currentCard.front)) : false;
    const isOcclusion = currentCard?.cardType === 'occlusion' && Boolean(currentCard.imageData);
    const isLeech = currentCard ? isCardLeech(currentCard) : false;

    return (
      <div className="px-4 pt-3 pb-10 sm:p-6 md:p-8 max-w-5xl mx-auto min-h-[calc(100dvh-5rem)] md:min-h-screen flex flex-col">
        <PageHeader
          title={isInterleaved ? (isIt ? 'Ripasso Interleaved' : 'Interleaved Review') : (activeDeck ? activeDeck.title : t('cardStudy.title'))}
          icon={Layers}
          subtitle={isInterleaved && currentCardDeck ? `📁 ${currentCardDeck.title}` : activeDeck?.subject}
        />

        <div className="flex-1 flex flex-col items-center justify-center py-2 sm:py-4 w-full animate-scale-in relative">
          {/* HUD Toolbar */}
          <div className="w-full max-w-2xl px-1 mb-3 flex flex-wrap justify-between items-center gap-2 text-xs font-mono text-[var(--text-muted)]">
            <span className="flex items-center gap-1.5 text-violet-400 font-bold">
              <Sparkles size={13} />
              FSRS-5 · {cardQueue.length}/{totalSessionCards} {t('cardStudy.cardsLeft')}
              {cramMode && <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 text-[10px]">CRAM</span>}
            </span>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                onClick={() => setCramMode(v => !v)}
                className={`px-2 py-1 rounded-lg border text-[10px] font-bold ${cramMode ? 'bg-amber-500/15 text-amber-400 border-amber-500/35' : 'bg-[var(--bg-card)] border-[var(--border)] text-[var(--text-muted)]'}`}
                title={isIt ? 'Modalità Pratica (non altera gli intervalli FSRS)' : 'Practice Mode (does not mutate FSRS schedule)'}
              >
                Cram
              </button>
              <button
                onClick={() => { setTypeAnswerMode(v => !v); setTypedAnswer(''); setSemanticResult(null); }}
                className={`px-2 py-1 rounded-lg border text-[10px] font-bold flex items-center gap-1 ${typeAnswerMode ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/35' : 'bg-[var(--bg-card)] border-[var(--border)] text-[var(--text-muted)]'}`}
                title={isIt ? 'Scrivi la risposta + Correzione AI' : 'Type-the-Answer + AI Grade'}
              >
                <Keyboard size={12} /> <span className="hidden sm:inline">{isIt ? 'Scrivi' : 'Type'}</span>
              </button>
              <button
                onClick={handleSpeakCurrentSide}
                className={`px-2 py-1 rounded-lg border text-[10px] font-bold flex items-center gap-1 ${isSpeaking ? 'bg-violet-500/20 text-violet-700 dark:text-violet-300 border-violet-500/40' : 'bg-[var(--bg-card)] border-[var(--border)] text-[var(--text-main)]'}`}
              >
                {isSpeaking ? <VolumeX size={12} /> : <Volume2 size={12} />}
              </button>
              <button
                onClick={() => {
                  const next = !commuteMode;
                  setCommuteMode(next);
                  setAutoSpeak(next);
                  if (!next) {
                    stopSpeaking();
                    setIsSpeaking(false);
                    setCommuteCountdown(null);
                  }
                }}
                className={`px-2 py-1 rounded-lg border text-[10px] font-bold flex items-center gap-1 ${commuteMode ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border-emerald-500/40 animate-pulse' : 'bg-[var(--bg-card)] border-[var(--border)] text-[var(--text-muted)]'}`}
                title={isIt ? 'Modalità Commute (Auto-play mani libere)' : 'Hands-free Commute Auto-Play'}
              >
                <Car size={12} /> <span className="hidden sm:inline">Commute</span>
              </button>
              <button
                onClick={() => setUseNeuralTTS(v => !v)}
                className={`px-2 py-1 rounded-lg border text-[10px] font-bold ${useNeuralTTS ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/35' : 'bg-[var(--bg-card)] border-[var(--border)] text-[var(--text-muted)]'}`}
                title="Gemini 3.8 Neural TTS"
              >
                AI TTS
              </button>
              <button
                onClick={() => setSpeechRate(r => (r === 1 ? 1.2 : r === 1.2 ? 0.85 : 1))}
                className="px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--bg-card)] text-[10px] font-mono text-[var(--text-muted)]"
              >
                {speechRate}x
              </button>
            </div>
          </div>

          {/* Leech Card Warning -> 1-Click Feynman Coach */}
          {isLeech && currentCard && (
            <div className="w-full max-w-2xl mb-3 px-3.5 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-between gap-2 text-xs">
              <span className="text-rose-700 dark:text-rose-300 flex items-center gap-1.5 font-semibold min-w-0">
                <ShieldAlert size={14} className="shrink-0" /> <span className="truncate">{isIt ? 'Carta Leech (difficile da ricordare)' : 'Leech card (frequent lapses)'}</span>
              </span>
              <button
                onClick={() => navigate('/chat', {
                  state: {
                    prefillPrompt: isIt
                      ? `Faccio fatica a ricordare questa flashcard. Spiegamela in modo intuitivo con il metodo Feynman e un'analogia memorabile:\n\nDomanda: ${currentCard.front}\nRisposta: ${currentCard.back}`
                      : `I keep forgetting this flashcard. Teach it to me intuitively using the Feynman method and a memorable analogy:\n\nFront: ${currentCard.front}\nBack: ${currentCard.back}`
                  }
                })}
                className="px-2.5 py-1 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-[11px] font-bold shrink-0"
              >
                {isIt ? 'Spiega con Feynman' : 'Feynman Coach'}
              </button>
            </div>
          )}

          {/* Commute Think Countdown */}
          {commuteCountdown !== null && (
            <div className="mb-3 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 text-xs font-mono font-bold animate-pulse">
              🚗 {isIt ? `Pensa alla risposta... ${commuteCountdown}s` : `Think of the answer... ${commuteCountdown}s`}
            </div>
          )}

          {/* FLASHCARD SURFACE */}
          <div
            className="relative w-full max-w-2xl min-h-[300px] sm:min-h-[360px] group cursor-pointer mb-4 touch-pan-y select-none"
            style={{
              perspective: '1200px',
              transform: swipeDeltaX !== 0 ? `translateX(${swipeDeltaX}px) rotate(${swipeDeltaX * 0.04}deg)` : undefined,
              transition: swipeDeltaX === 0 ? 'transform 0.25s ease-out' : 'none',
            }}
            onTouchStart={handleCardTouchStart}
            onTouchMove={handleCardTouchMove}
            onTouchEnd={handleCardTouchEnd}
            onClick={(e) => {
              if ((e.target as HTMLElement).closest('button, input, textarea, form')) return;
              if (swipeConsumedRef.current) { swipeConsumedRef.current = false; return; }
              setIsFlipped(prev => !prev);
            }}
          >
            {isFlipped && swipeDeltaX > 40 && (
              <div className="absolute -top-3 right-4 z-30 px-3 py-1 rounded-full bg-emerald-500 text-white text-xs font-bold shadow-lg">{t('cardStudy.good')} →</div>
            )}
            {isFlipped && swipeDeltaX < -40 && (
              <div className="absolute -top-3 left-4 z-30 px-3 py-1 rounded-full bg-rose-500 text-white text-xs font-bold shadow-lg">← {t('cardStudy.again')}</div>
            )}

            <div className={`w-full min-h-[300px] sm:min-h-[360px] bg-[var(--bg-card)] border-2 rounded-3xl p-5 sm:p-8 flex flex-col justify-between shadow-2xl transition-colors ${isFlipped ? 'border-emerald-500/45' : 'border-[var(--border)]'}`}>
              <div className="flex justify-between items-center mb-3">
                <div className="flex items-center gap-2">
                  <div className={`w-2.5 h-2.5 rounded-full animate-pulse ${isFlipped ? 'bg-emerald-500' : 'bg-violet-500'}`} />
                  <span className={`text-xs font-mono uppercase tracking-widest font-bold ${isFlipped ? 'text-emerald-500' : 'text-[var(--text-muted)]'}`}>
                    {isFlipped ? t('cardStudy.back') : (isCloze ? 'CLOZE' : isOcclusion ? 'IMAGE OCCLUSION' : t('cardStudy.front'))}
                  </span>
                </div>
                <Rotate3D size={16} className="text-[var(--text-muted)] opacity-50" />
              </div>

              {/* Card Body */}
              <div className="flex-1 flex flex-col items-center justify-center text-center overflow-y-auto custom-scrollbar py-2">
                {!isFlipped ? (
                  <>
                    <RichText
                      content={isCloze ? renderClozeFront(currentCard?.front || '') : (currentCard?.front || '')}
                      className="text-xl sm:text-2xl md:text-3xl font-bold text-[var(--text-main)] leading-snug"
                    />
                    {isOcclusion && currentCard?.imageData && (
                      <div className="relative mt-4 w-full max-w-md rounded-xl overflow-hidden border border-[var(--border)]">
                        <img src={currentCard.imageData} alt="Diagram" className="w-full h-auto block" />
                        {(currentCard.occlusionMasks || []).map((m, i) => {
                          const isRevealed = revealedMasks.has(m.id);
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setRevealedMasks(prev => {
                                  const next = new Set(prev);
                                  if (next.has(m.id)) next.delete(m.id);
                                  else next.add(m.id);
                                  return next;
                                });
                              }}
                              style={{ left: `${m.x}%`, top: `${m.y}%`, width: `${m.w}%`, height: `${m.h}%` }}
                              className={`absolute rounded border-2 flex items-center justify-center transition-all ${
                                isRevealed ? 'bg-emerald-500/15 border-emerald-400' : 'bg-violet-600/90 border-violet-300 text-white'
                              }`}
                            >
                              {!isRevealed && <span className="text-[10px] font-bold">{i + 1}</span>}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="w-full space-y-3">
                    {isCloze && (
                      <RichText content={renderClozeRevealed(currentCard?.front || '')} className="text-lg sm:text-xl font-bold text-emerald-400" />
                    )}
                    {isOcclusion && currentCard?.imageData && (
                      <div className="relative mx-auto w-full max-w-md rounded-xl overflow-hidden border border-emerald-500/35">
                        <img src={currentCard.imageData} alt="Revealed Diagram" className="w-full h-auto block" />
                      </div>
                    )}
                    <RichText content={currentCard?.back || ''} className="text-base sm:text-lg text-[var(--text-main)] leading-relaxed" />
                    {semanticResult && (
                      <div className={`mt-3 p-3 rounded-xl border text-left text-xs ${semanticResult.isCorrect ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300' : 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'}`}>
                        <div className="font-bold flex justify-between">
                          <span>AI Check: {semanticResult.scorePct}%</span>
                          {semanticResult.suggestedRating && <span className="uppercase font-mono">→ {semanticResult.suggestedRating}</span>}
                        </div>
                        <p className="mt-1 text-[var(--text-main)]">{semanticResult.feedback}</p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="mt-3 text-center text-[10px] text-[var(--text-muted)] uppercase tracking-wider opacity-60">
                {t('cardStudy.flip')}
              </div>
            </div>
          </div>

          {/* Optional Type-the-Answer Input (when enabled & !isFlipped) */}
          {typeAnswerMode && !isFlipped && (
            <form onSubmit={handleCheckTypedAnswer} className="w-full max-w-2xl mb-4 flex gap-2">
              <input
                value={typedAnswer}
                onChange={e => setTypedAnswer(e.target.value)}
                placeholder={isIt ? 'Scrivi la tua risposta qui prima di girare...' : 'Type your answer before flipping...'}
                className="flex-1 bg-[var(--bg-card)] border border-[var(--border)] focus:border-violet-500 rounded-xl px-4 py-2.5 text-sm text-[var(--text-main)] outline-none"
              />
              <button
                type="submit"
                disabled={!typedAnswer.trim() || checkingTyped}
                className="px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
              >
                {checkingTyped ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                {isIt ? 'Verifica AI' : 'AI Check'}
              </button>
            </form>
          )}

          {/* Optional Metacognitive Confidence Strip (before flipping) */}
          {!isFlipped && !cramMode && !isDemo && (
            <div className="flex items-center gap-2 mb-4 text-xs">
              <span className="text-[11px] text-[var(--text-muted)] font-mono">{isIt ? 'Sicurezza:' : 'Confidence:'}</span>
              {([
                { id: 'low', label: isIt ? 'Bassa' : 'Low', cls: 'border-rose-500/35 text-rose-400 bg-rose-500/10' },
                { id: 'medium', label: isIt ? 'Media' : 'Med', cls: 'border-amber-500/35 text-amber-400 bg-amber-500/10' },
                { id: 'high', label: isIt ? 'Alta' : 'High', cls: 'border-emerald-500/35 text-emerald-400 bg-emerald-500/10' },
              ] as const).map(c => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCardConfidence(prev => (prev === c.id ? null : c.id))}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-all ${
                    cardConfidence === c.id ? c.cls + ' ring-1 ring-current' : 'bg-[var(--bg-card)] border-[var(--border)] text-[var(--text-muted)]'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          )}

          {/* 4 FSRS-5 Rating Buttons */}
          <div className={`grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5 w-full max-w-2xl transition-all duration-300 ${isFlipped ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'}`}>
            {([
              { id: 'again', label: t('cardStudy.again'), cls: 'bg-rose-500/10 border-rose-500/30 text-rose-500 hover:bg-rose-500 hover:text-white' },
              { id: 'hard', label: t('cardStudy.hard'), cls: 'bg-amber-500/10 border-amber-500/30 text-amber-500 hover:bg-amber-500 hover:text-black' },
              { id: 'good', label: t('cardStudy.good'), cls: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-500 hover:bg-emerald-500 hover:text-white' },
              { id: 'easy', label: t('cardStudy.easy'), cls: 'bg-blue-500/10 border-blue-500/30 text-blue-400 hover:bg-blue-500 hover:text-white' },
            ] as const).map(btn => (
              <button
                key={btn.id}
                onClick={() => handleRateCard(btn.id)}
                className={`p-3.5 rounded-xl border transition-all font-bold flex flex-col items-center gap-0.5 active:scale-95 ${btn.cls} ${semanticResult?.suggestedRating === btn.id ? 'ring-2 ring-violet-400' : ''}`}
              >
                <span className="text-xs uppercase tracking-wider">{btn.label}</span>
                <span className="text-[10px] font-mono opacity-75">{cramMode ? 'Cram' : (intervals ? intervals[btn.id] : '')}</span>
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3 mt-5">
            {activeDeck && (
              <button onClick={() => setMode('deck_editor')} className="text-xs text-[var(--text-muted)] hover:text-[var(--text-main)] flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--border)]">
                <Edit2 size={12} /> {t('cardStudy.editDeck')}
              </button>
            )}
            <button onClick={resetAll} className="text-xs text-[var(--text-muted)] hover:text-rose-500 flex items-center gap-1.5 px-3 py-2 rounded-lg">
              <ArrowLeft size={12} /> {t('cardStudy.return')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW 5: WRITTEN SIMULATED EXAM (Portal-fixed footer, Coding/OS support, Section & Points)
  // =========================================================================
  if (mode === 'quiz_taking') {
    const progressPercent = questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;
    const totalPoints = questions.reduce((sum, q) => sum + (typeof q.points === 'number' && q.points > 0 ? q.points : 0), 0);

    const handleCodeKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>, qId: number) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        const el = e.currentTarget;
        const start = el.selectionStart;
        const end = el.selectionEnd;
        const val = userAnswers[qId] || '';
        const nextVal = val.slice(0, start) + '  ' + val.slice(end);
        setUserAnswers(prev => ({ ...prev, [qId]: nextVal }));
        requestAnimationFrame(() => {
          el.selectionStart = el.selectionEnd = start + 2;
        });
      }
    };

    const footerBar = createPortal(
      <div
        className={`fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom))] md:bottom-0 right-0 px-4 py-3 bg-[var(--bg-card)]/95 backdrop-blur-md border-t border-[var(--border)] z-30 shadow-[0_-6px_24px_rgba(0,0,0,0.12)] transition-all duration-300 ${
          isFocusSessionActive ? 'left-0' : 'left-0 md:left-64'
        }`}
      >
        <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-[var(--text-muted)] font-mono">{isIt ? 'Sicurezza:' : 'Confidence:'}</span>
            {(['low', 'medium', 'high'] as const).map(c => (
              <button
                key={c}
                type="button"
                onClick={() => setQuizConfidence(c)}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors ${
                  quizConfidence === c
                    ? 'bg-violet-600 border-violet-600 text-white shadow-sm'
                    : 'bg-[var(--bg-input)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                {c === 'low' ? (isIt ? 'Bassa' : 'Low') : c === 'medium' ? (isIt ? 'Media' : 'Med') : (isIt ? 'Alta' : 'High')}
              </button>
            ))}
          </div>

          <button
            onClick={submitQuiz}
            className="bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-2.5 rounded-xl font-bold text-sm flex items-center gap-2 shadow-lg shadow-emerald-500/20 ml-auto sm:ml-0"
          >
            <CheckCircle size={17} /> {t('cardStudy.submitExam')} ({answeredCount}/{questions.length})
          </button>
        </div>
      </div>,
      document.body
    );

    return (
      <div className="px-4 pt-3 pb-36 sm:p-6 sm:pb-32 md:p-8 md:pb-28 max-w-4xl mx-auto min-h-[calc(100dvh-5rem)] md:min-h-screen flex flex-col animate-fade-in">
        <div className="mb-6 pb-4 border-b border-[var(--border)]">
          <div className="flex items-center justify-between mb-3 gap-2">
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-[var(--text-main)] flex items-center gap-2.5 flex-wrap">
                {writtenExamMode === 'clone_exam' ? <Copy className="text-cyan-500 shrink-0" size={22} /> : <FileQuestion className="text-emerald-500 shrink-0" size={22} />}
                <span>
                  {writtenExamMode === 'clone_exam'
                    ? (isIt ? 'Esame Simile (Traccia Inedita)' : 'Similar Exam (Original Problems)')
                    : t('cardStudy.modeQuiz')}
                </span>
              </h2>
              <div className="flex items-center gap-2 mt-1 flex-wrap">
                <span className={`text-xs font-mono font-bold flex items-center gap-1 ${writtenExamMode === 'clone_exam' ? 'text-cyan-500' : 'text-emerald-500'}`}>
                  <Sparkles size={12} /> {questions.length} {writtenExamMode === 'clone_exam' ? (isIt ? 'esercizi' : 'exercises') : t('cardStudy.questionsWord')}
                </span>
                {totalPoints > 0 && (
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-cyan-500/10 text-cyan-500 border border-cyan-500/25 font-bold">
                    {totalPoints} pt
                  </span>
                )}
                {topicFocus && <span className="text-xs text-[var(--text-muted)] truncate max-w-xs">• {topicFocus}</span>}
              </div>
            </div>
            <button onClick={handleConfirmExitQuiz} className="text-[var(--text-muted)] hover:text-rose-500 p-2 shrink-0"><X size={20} /></button>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between items-center text-xs text-[var(--text-muted)]">
              <span>{t('cardStudy.examProgress')}: {answeredCount} / {questions.length}</span>
              <span className="font-mono font-bold text-[var(--text-main)]">{progressPercent}%</span>
            </div>
            <div className="w-full h-1.5 bg-[var(--bg-input)] rounded-full overflow-hidden border border-[var(--border)]">
              <div className={`h-full transition-all duration-300 rounded-full ${writtenExamMode === 'clone_exam' ? 'bg-cyan-500' : 'bg-emerald-500'}`} style={{ width: `${progressPercent}%` }} />
            </div>
          </div>
        </div>

        {/* Show grading errors visibly inside quiz_taking */}
        {error && (
          <div className="mb-5 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-sm flex items-center gap-3">
            <AlertCircle size={18} className="shrink-0" /> <span>{error}</span>
          </div>
        )}

        <div className="space-y-6">
          {questions.map((q, idx) => {
            const isCodeExercise = Boolean(q.isCoding || q.starterCode);
            return (
              <div key={q.id} className="bg-[var(--bg-card)] p-5 sm:p-6 rounded-2xl border border-[var(--border)] shadow-sm">
                {q.section && (
                  <div className="mb-2.5 flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-bold uppercase tracking-wider text-cyan-500">
                      {q.section}
                    </span>
                  </div>
                )}

                <div className="flex items-start justify-between gap-3 mb-4">
                  <div className="flex items-start gap-3 flex-1 min-w-0">
                    <span className={`w-8 h-8 flex items-center justify-center rounded-lg font-bold text-sm border shrink-0 ${
                      writtenExamMode === 'clone_exam'
                        ? 'bg-cyan-500/10 text-cyan-500 border-cyan-500/25'
                        : 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20'
                    }`}>
                      {idx + 1}
                    </span>
                    <div className="text-base sm:text-[17px] font-medium text-[var(--text-main)] pt-0.5 flex-1 min-w-0 leading-relaxed">
                      <RichText content={q.question} />
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                    {typeof q.points === 'number' && q.points > 0 && (
                      <span className="text-[10px] font-mono font-bold px-2 py-1 rounded bg-cyan-500/10 text-cyan-500 border border-cyan-500/25">
                        {q.points} pt
                      </span>
                    )}
                    {isCodeExercise && (
                      <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-1 rounded bg-violet-500/10 text-violet-400 border border-violet-500/25 inline-flex items-center gap-1">
                        <Code2 size={11} /> {isIt ? 'Codice' : 'Code'}
                      </span>
                    )}
                    <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-1 rounded bg-[var(--bg-input)] text-[var(--text-muted)] border border-[var(--border)]">
                      {q.type === 'multiple_choice' ? t('cardStudy.multipleChoice') : t('cardStudy.openEnded')}
                    </span>
                  </div>
                </div>

                {q.type === 'multiple_choice' ? (
                  <div className="grid grid-cols-1 gap-2.5 sm:pl-11">
                    {q.options?.map((opt, i) => {
                      const isSelected = userAnswers[q.id] === opt;
                      return (
                        <label key={i} className={`flex items-center gap-3 p-3.5 rounded-xl border cursor-pointer transition-all ${isSelected ? 'bg-emerald-500/10 border-emerald-500' : 'bg-[var(--bg-input)] border-[var(--border)] hover:border-[var(--text-muted)]'}`}>
                          <input type="radio" name={`q-${q.id}`} className="hidden" checked={isSelected} onChange={() => setUserAnswers(prev => ({ ...prev, [q.id]: opt }))} />
                          <div className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${isSelected ? 'border-emerald-500' : 'border-[var(--text-muted)]'}`}>
                            {isSelected && <div className="w-3 h-3 rounded-full bg-emerald-500" />}
                          </div>
                          <span className="text-sm text-[var(--text-main)] flex-1"><RichText content={opt} /></span>
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <div className="sm:pl-11 space-y-2">
                    {q.starterCode && (
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-[11px] font-mono text-[var(--text-muted)]">
                          {isIt ? 'Tab indenta 2 spazi · trascina l’angolo per espandere' : 'Tab indents 2 spaces · drag corner to resize'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setUserAnswers(prev => ({
                            ...prev,
                            [q.id]: prev[q.id]?.trim() ? `${prev[q.id]}\n\n${q.starterCode}` : (q.starterCode || '')
                          }))}
                          className="px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-500 text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors"
                        >
                          <Code2 size={12} /> {isIt ? 'Inserisci codice base' : 'Insert starter code'}
                        </button>
                      </div>
                    )}
                    <textarea
                      spellCheck={!isCodeExercise}
                      onKeyDown={(e) => handleCodeKeyDown(e, q.id)}
                      className={`w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl p-4 text-sm text-[var(--text-main)] focus:border-emerald-500 outline-none font-mono leading-relaxed resize-y ${
                        isCodeExercise || writtenExamMode === 'clone_exam' ? 'min-h-[13rem]' : 'min-h-[8rem]'
                      }`}
                      placeholder={
                        isCodeExercise
                          ? (isIt ? 'Scrivi qui il tuo codice, pseudocodice o soluzione (Tab per indentare)...' : 'Write your code or solution here (Tab to indent)...')
                          : t('cardStudy.openEndedPlaceholder')
                      }
                      value={userAnswers[q.id] || ''}
                      onChange={(e) => setUserAnswers(prev => ({ ...prev, [q.id]: e.target.value }))}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {footerBar}
      </div>
    );
  }

  // =========================================================================
  // VIEW 6: QUIZ RESULTS + WEAK-SPOT FLYWHEEL
  // =========================================================================
  if (mode === 'quiz_results' && evaluation) {
    const missedCount = (evaluation.corrections || []).filter(c => !c.isCorrect).length;

    return (
      <div className="px-4 pt-3 pb-12 sm:p-6 md:p-8 max-w-4xl mx-auto min-h-[calc(100dvh-5rem)] md:min-h-screen animate-fade-in">
        <div className="bg-[var(--bg-card)] p-5 sm:p-8 rounded-3xl border border-[var(--border)] text-center mb-6 relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-2 bg-gradient-to-r from-rose-500 via-amber-500 to-emerald-500" />
          <h2 className="text-sm font-bold text-[var(--text-muted)] uppercase tracking-widest mb-2">
            {writtenExamMode === 'clone_exam' ? (isIt ? 'Esito Esame Simile' : 'Similar Exam Score') : t('cardStudy.score')}
          </h2>
          <div className="text-6xl font-bold text-[var(--text-main)] mb-4 flex items-center justify-center gap-2">
            {evaluation.score > 30 ? '30L' : evaluation.score}<span className="text-2xl text-[var(--text-muted)]">/30</span>
          </div>
          <p className="text-sm max-w-lg mx-auto bg-[var(--bg-input)] p-3 rounded-lg text-[var(--text-main)] italic">"{evaluation.overallFeedback}"</p>

          {/* WEAK-SPOT FLYWHEEL + RETRY SIMILAR EXAM CTA */}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            {writtenExamMode === 'clone_exam' && (
              <button
                onClick={() => handleGenerateQuiz('clone_exam')}
                className="px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold flex items-center gap-2 shadow-lg shadow-cyan-500/20"
              >
                <RefreshCw size={15} /> {isIt ? 'Genera un altro Esame Simile (Nuovi Esercizi)' : 'Generate Another Similar Exam'}
              </button>
            )}
            {missedCount > 0 && (
              <>
                <button
                  disabled={savedQuizMistakeCards}
                  onClick={handleCreateFlashcardsFromMissed}
                  className="px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-2 shadow-lg shadow-violet-500/20"
                >
                  <Layers size={15} />
                  {savedQuizMistakeCards
                    ? (isIt ? 'Flashcard create!' : 'Flashcards created!')
                    : (isIt ? `Crea Flashcard dalle ${missedCount} domande sbagliate` : `Create Flashcards from ${missedCount} Missed Questions`)}
                </button>
                <button
                  onClick={handleDrillMistakesInCoach}
                  className="px-4 py-2.5 rounded-xl bg-[var(--bg-input)] hover:bg-violet-500/15 border border-violet-500/35 text-violet-400 text-xs font-bold flex items-center gap-2"
                >
                  <MessageSquare size={15} /> {isIt ? 'Ripassa errori con AI Coach' : 'Drill Mistakes with AI Coach'}
                </button>
              </>
            )}
          </div>
        </div>

        <h3 className="text-xl font-bold text-[var(--text-main)] mb-5 flex items-center gap-2"><FileText size={20} className="text-violet-500" /> {t('cardStudy.feedback')}</h3>

        <div className="space-y-5">
          {questions.map((q, idx) => {
            const rawCorrection = Array.isArray(evaluation.corrections) ? evaluation.corrections.find(c => c.questionId === q.id) : null;
            const correction = rawCorrection || {
              questionId: q.id,
              isCorrect: false,
              feedback: isIt
                ? 'Correzione non restituita dal valutatore AI per questa domanda.'
                : 'No individual correction was returned by the AI grader for this question.',
            };
            const maxPt = correction.maxPoints ?? q.points;
            return (
              <div key={q.id} className={`p-5 sm:p-6 rounded-2xl border ${correction.isCorrect ? 'bg-emerald-500/5 border-emerald-500/30' : 'bg-rose-500/5 border-rose-500/30'}`}>
                <div className="flex justify-between items-start gap-3 mb-3">
                  <div className="font-bold text-[var(--text-main)] flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <span className="text-xs font-mono text-[var(--text-muted)]">#{idx + 1}</span>
                      {q.section && <span className="text-xs font-bold text-cyan-500">{q.section}</span>}
                    </div>
                    <RichText content={q.question} />
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {typeof correction.pointsEarned === 'number' && typeof maxPt === 'number' && maxPt > 0 && (
                      <span className={`text-xs font-mono font-bold px-2.5 py-1 rounded-lg border ${
                        correction.isCorrect ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30' : 'bg-amber-500/10 text-amber-500 border-amber-500/30'
                      }`}>
                        {correction.pointsEarned}/{maxPt} pt
                      </span>
                    )}
                    {correction.isCorrect ? <CheckCircle className="text-emerald-500 shrink-0" size={22} /> : <X className="text-rose-500 shrink-0" size={22} />}
                  </div>
                </div>
                <div className="mb-3 p-3 bg-[var(--bg-card)] rounded-lg border border-[var(--border)]">
                  <span className="text-xs font-bold text-[var(--text-muted)] uppercase block mb-1">{t('cardStudy.yourAnswer')}</span>
                  {q.isCoding || q.starterCode ? (
                    <pre className="text-xs font-mono whitespace-pre-wrap overflow-x-auto text-[var(--text-main)]">{userAnswers[q.id] || '—'}</pre>
                  ) : (
                    <div className={`text-sm ${correction.isCorrect ? 'text-emerald-500' : 'text-rose-500'}`}><RichText content={userAnswers[q.id] || '—'} /></div>
                  )}
                </div>
                {correction.correctAnswer && (
                  <div className="mb-3 p-3 bg-emerald-500/10 rounded-lg border border-emerald-500/20">
                    <span className="text-xs font-bold text-emerald-500 uppercase block mb-1">{t('cardStudy.correctAnswer')}</span>
                    <RichText content={correction.correctAnswer} />
                  </div>
                )}
                <div className="text-sm text-[var(--text-muted)]"><span className="font-bold">{t('cardStudy.professorNote')}: </span><RichText content={correction.feedback} /></div>
              </div>
            );
          })}
        </div>

        <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
          {writtenExamMode === 'clone_exam' && (
            <button onClick={() => handleGenerateQuiz('clone_exam')} className="px-6 py-3 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl font-bold flex items-center gap-2 shadow-lg shadow-cyan-500/20">
              <RefreshCw size={16} /> {isIt ? 'Nuova Traccia Simile' : 'New Similar Exam'}
            </button>
          )}
          <button onClick={resetAll} className="px-8 py-3 bg-[var(--text-main)] text-[var(--bg-main)] rounded-xl font-bold hover:opacity-90">{t('cardStudy.return')}</button>
        </div>
      </div>
    );
  }

  return null;
};

export default CardStudy;
