import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useStudy, generateId, getLocalDate } from '../../context/StudyContext';
import { useAuth } from '../../context/AuthContext';
import { useUI } from '../../context/UIContext';
import {
  runOralExamTurn,
  finishOralExam,
  uploadFileRawToGemini,
  OralExamFinalResult
} from '../../services/geminiService';
import { speakNatural, stopSpeaking } from '../../utils/speechUtils';
import { createFlashcard } from '../../utils/sm2';
import {
  ORAL_MEDIA_ACCEPT,
  OralAttachmentItem,
  MediaKind,
  inferMediaMimeType,
  categorizeMedia,
  normalizeYouTubeUrl,
  formatFileSize,
  fileToBase64,
  extractDroppedFiles
} from '../../utils/mediaFiles';
import { VaultDocument, FlashcardDeck } from '../../types';
import VaultPickerModal, { resolveVaultDocumentForAI } from '../VaultPickerModal';
import VoiceMicButton from '../VoiceMicButton';
import RichText from '../RichText';
import {
  ArrowLeft, Mic, Send, Loader2, Volume2, VolumeX, Award, Layers,
  StopCircle, GraduationCap, CheckCircle2, AlertTriangle,
  Upload, FolderArchive, Paperclip, X, FileText, Image as ImageIcon,
  Film, Music, FileSpreadsheet, FileCode, Link2, RefreshCw, BookmarkPlus,
  ChevronDown, ChevronUp, Plus
} from 'lucide-react';

interface OralExamViewProps {
  initialTopic: string;
  testId?: string;
  files?: { base64: string; mimeType: string; name?: string }[];
  fileUris?: { uri: string; mimeType: string; name?: string }[];
  onClose: () => void;
  onOpenDeck?: (deckId: string, createdDeck?: FlashcardDeck) => void;
}

type Persona = 'socratic' | 'strict' | 'supportive';

interface TranscriptAttachmentBadge {
  name: string;
  kind: MediaKind;
  previewUrl?: string;
}

interface TranscriptEntry {
  role: 'professor' | 'student';
  text: string;
  quality?: string;
  attachments?: TranscriptAttachmentBadge[];
}

const MAX_UPLOAD_BYTES = 200 * 1024 * 1024; // 200 MB
const INLINE_FALLBACK_LIMIT = 12 * 1024 * 1024; // 12 MB
const VAULT_SAVE_LIMIT = 40 * 1024 * 1024; // 40 MB

const MediaKindBadge: React.FC<{ kind: MediaKind; size?: number }> = ({ kind, size = 15 }) => {
  switch (kind) {
    case 'pdf':
      return <FileText size={size} className="text-amber-400" />;
    case 'image':
      return <ImageIcon size={size} className="text-blue-400" />;
    case 'video':
      return <Film size={size} className="text-purple-400" />;
    case 'youtube':
      return <Film size={size} className="text-red-400" />;
    case 'audio':
      return <Music size={size} className="text-emerald-400" />;
    case 'office':
      return <FileSpreadsheet size={size} className="text-cyan-400" />;
    default:
      return <FileCode size={size} className="text-slate-400" />;
  }
};

const kindBgClass = (kind: MediaKind) => {
  switch (kind) {
    case 'pdf': return 'bg-amber-500/15';
    case 'image': return 'bg-blue-500/15';
    case 'video': return 'bg-purple-500/15';
    case 'youtube': return 'bg-red-500/15';
    case 'audio': return 'bg-emerald-500/15';
    case 'office': return 'bg-cyan-500/15';
    default: return 'bg-slate-500/15';
  }
};

const OralExamView: React.FC<OralExamViewProps> = ({
  initialTopic,
  testId,
  files,
  fileUris,
  onClose,
  onOpenDeck,
}) => {
  const {
    settings, decks, vaultDocuments,
    addDeck, addCardsToDeck, addTest, addQuizAttempt,
    addVaultDocument, updateVaultDocument
  } = useStudy();
  const { updateUserStats } = useAuth();
  const { showToast } = useUI();
  const isIt = settings.language === 'it';

  const [phase, setPhase] = useState<'setup' | 'interview' | 'results'>('setup');
  const [topic, setTopic] = useState(initialTopic);
  const [persona, setPersona] = useState<Persona>('socratic');
  const [useNeuralVoice, setUseNeuralVoice] = useState(true);
  const [autoSpeakProf, setAutoSpeakProf] = useState(true);
  const [isSpeaking, setIsSpeaking] = useState(false);

  // Multimodal exam reference materials (PDF, images, video, YouTube, audio, Office, notes/code)
  const [attachments, setAttachments] = useState<OralAttachmentItem[]>(() => {
    const initial: OralAttachmentItem[] = [];
    if (fileUris?.length) {
      fileUris.forEach((f, idx) => {
        const yt = normalizeYouTubeUrl(f.uri);
        const mime = f.mimeType || (yt ? 'video/mp4' : 'application/pdf');
        initial.push({
          id: `init_uri_${idx}_${Date.now()}`,
          name: f.name || (yt ? `YouTube (${yt.videoId})` : `Materiale ${idx + 1}`),
          mimeType: mime,
          kind: categorizeMedia(mime, f.uri),
          uri: f.uri,
          previewUrl: yt?.thumbnail,
          status: 'ready',
        });
      });
    }
    if (files?.length) {
      files.forEach((f, idx) => {
        const mime = f.mimeType || 'application/pdf';
        const kind = categorizeMedia(mime);
        initial.push({
          id: `init_file_${idx}_${Date.now()}`,
          name: f.name || `Allegato ${idx + 1}`,
          mimeType: mime,
          kind,
          base64: f.base64,
          previewUrl: kind === 'image' ? `data:${mime};base64,${f.base64}` : undefined,
          status: 'ready',
        });
      });
    }
    return initial;
  });

  // Turn-specific attachments (e.g., student snaps photo of handwritten derivation/diagram mid-exam)
  const [turnAttachments, setTurnAttachments] = useState<OralAttachmentItem[]>([]);
  const [showMaterialsDrawer, setShowMaterialsDrawer] = useState(false);
  const [vaultPickerOpen, setVaultPickerOpen] = useState(false);
  const [showYouTubeInput, setShowYouTubeInput] = useState(false);
  const [youtubeInput, setYoutubeInput] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [savingVaultIds, setSavingVaultIds] = useState<Record<string, boolean>>({});

  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [answerInput, setAnswerInput] = useState('');
  const [currentSubtopic, setCurrentSubtopic] = useState('');
  const [suggestFinish, setSuggestFinish] = useState(false);
  const [loading, setLoading] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [finalResult, setFinalResult] = useState<OralExamFinalResult | null>(null);
  const [savedGaps, setSavedGaps] = useState(false);

  const startTsRef = useRef<number>(Date.now());
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const setupFileInputRef = useRef<HTMLInputElement>(null);
  const turnFileInputRef = useRef<HTMLInputElement>(null);
  const objectUrlsRef = useRef<Set<string>>(new Set());
  const submittedTurnItemsRef = useRef<OralAttachmentItem[]>([]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcript, loading]);

  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      stopSpeaking();
      urls.forEach(u => {
        try { URL.revokeObjectURL(u); } catch {}
      });
      urls.clear();
    };
  }, []);

  const uploadSingleAttachment = useCallback(async (
    itemId: string,
    file: File,
    mimeType: string,
    kind: MediaKind,
    target: 'exam' | 'turn'
  ) => {
    const setter = target === 'exam' ? setAttachments : setTurnAttachments;
    setter(prev => prev.map(it => it.id === itemId ? { ...it, status: 'uploading', error: undefined } : it));

    try {
      const uploaded = await uploadFileRawToGemini(file, { mimeType });
      setter(prev => prev.map(it =>
        it.id === itemId
          ? { ...it, uri: uploaded.uri, mimeType: uploaded.mimeType || mimeType, status: 'ready', error: undefined }
          : it
      ));
    } catch (err: any) {
      // Graceful inline base64 fallback for small non-video files
      if (file.size <= INLINE_FALLBACK_LIMIT && kind !== 'video') {
        try {
          const base64 = await fileToBase64(file);
          setter(prev => prev.map(it =>
            it.id === itemId
              ? { ...it, base64, status: 'ready', error: undefined }
              : it
          ));
          return;
        } catch {
          // fall through to error state
        }
      }
      const msg = err?.message || (isIt ? 'Caricamento fallito' : 'Upload failed');
      setter(prev => prev.map(it =>
        it.id === itemId ? { ...it, status: 'error', error: msg } : it
      ));
      showToast(`${file.name}: ${msg}`, 'error');
    }
  }, [isIt, showToast]);

  const handleAddLocalFiles = useCallback((fileList: FileList | File[], target: 'exam' | 'turn') => {
    const picked = Array.from(fileList || []);
    if (picked.length === 0) return;

    const setter = target === 'exam' ? setAttachments : setTurnAttachments;
    const newItems: { item: OralAttachmentItem; file: File }[] = [];

    for (const file of picked) {
      if (file.size > MAX_UPLOAD_BYTES) {
        showToast(
          isIt ? `${file.name}: limite massimo 200 MB` : `${file.name}: max size is 200 MB`,
          'warning'
        );
        continue;
      }
      const mimeType = inferMediaMimeType(file.name, file.type);
      const kind = categorizeMedia(mimeType);
      let previewUrl: string | undefined;
      if (kind === 'image') {
        previewUrl = URL.createObjectURL(file);
        objectUrlsRef.current.add(previewUrl);
      }
      const item: OralAttachmentItem = {
        id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        mimeType,
        kind,
        sizeBytes: file.size,
        previewUrl,
        rawFile: file,
        status: 'uploading',
      };
      newItems.push({ item, file });
    }

    if (newItems.length === 0) return;

    setter(prev => [...prev, ...newItems.map(x => x.item)]);

    if (target === 'exam' && !topic.trim() && newItems[0]) {
      const cleanName = newItems[0].file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
      if (cleanName) setTopic(cleanName);
    }

    // Kick off uploads concurrently
    newItems.forEach(({ item, file }) => {
      void uploadSingleAttachment(item.id, file, item.mimeType, item.kind, target);
    });
  }, [isIt, showToast, topic, uploadSingleAttachment]);

  const handleAddVaultDocs = async (docs: VaultDocument[]) => {
    const existingVaultIds = new Set(attachments.map(a => a.vaultDocId).filter(Boolean));
    const toAdd = docs.filter(d => !existingVaultIds.has(d.id));
    if (toAdd.length === 0) return;

    const placeholders: OralAttachmentItem[] = toAdd.map(doc => ({
      id: `vault_${doc.id}_${Date.now()}`,
      name: doc.title || doc.fileName,
      mimeType: doc.mimeType,
      kind: categorizeMedia(doc.mimeType),
      sizeBytes: doc.sizeBytes,
      vaultDocId: doc.id,
      status: 'uploading',
    }));

    setAttachments(prev => [...prev, ...placeholders]);
    if (!topic.trim() && toAdd[0]?.title) {
      setTopic(toAdd[0].title);
    }

    await Promise.all(
      toAdd.map(async (doc, idx) => {
        const placeholderId = placeholders[idx].id;
        try {
          const resolved = await resolveVaultDocumentForAI(doc, updateVaultDocument);
          setAttachments(prev =>
            prev.map(it =>
              it.id === placeholderId
                ? {
                    ...it,
                    uri: resolved.fileUri?.uri,
                    base64: resolved.inlineFile?.data,
                    mimeType: resolved.fileUri?.mimeType || resolved.inlineFile?.mimeType || doc.mimeType,
                    status: 'ready',
                    error: undefined,
                  }
                : it
            )
          );
        } catch (err: any) {
          const msg = err?.message || 'Vault error';
          setAttachments(prev =>
            prev.map(it => it.id === placeholderId ? { ...it, status: 'error', error: msg } : it)
          );
          showToast(msg, 'error');
        }
      })
    );
  };

  const handleAddYouTubeUrl = () => {
    const parsed = normalizeYouTubeUrl(youtubeInput);
    if (!parsed) {
      showToast(
        isIt ? 'Inserisci un link YouTube valido (es. https://www.youtube.com/watch?v=...)' : 'Enter a valid YouTube URL',
        'warning'
      );
      return;
    }
    if (attachments.some(a => a.uri === parsed.url)) {
      showToast(isIt ? 'Video YouTube già allegato.' : 'YouTube video already attached.', 'info');
      setYoutubeInput('');
      return;
    }
    const newItem: OralAttachmentItem = {
      id: `yt_${Date.now()}`,
      name: `YouTube · ${parsed.videoId}`,
      mimeType: 'video/mp4',
      kind: 'youtube',
      uri: parsed.url,
      previewUrl: parsed.thumbnail,
      status: 'ready',
    };
    setAttachments(prev => [...prev, newItem]);
    setYoutubeInput('');
    setShowYouTubeInput(false);
    showToast(isIt ? 'Video YouTube collegato all’esame orale!' : 'YouTube video attached!', 'success');
  };

  const handleRemoveAttachment = (id: string, target: 'exam' | 'turn') => {
    const setter = target === 'exam' ? setAttachments : setTurnAttachments;
    setter(prev => {
      const found = prev.find(x => x.id === id);
      if (found?.previewUrl?.startsWith('blob:')) {
        try { URL.revokeObjectURL(found.previewUrl); } catch {}
        objectUrlsRef.current.delete(found.previewUrl);
      }
      return prev.filter(x => x.id !== id);
    });
  };

  const handleSaveAttachmentToVault = async (item: OralAttachmentItem) => {
    if (!item.rawFile || item.vaultDocId || savingVaultIds[item.id]) return;
    if (item.rawFile.size > VAULT_SAVE_LIMIT) {
      showToast(isIt ? 'Nel Knowledge Vault locale si possono salvare file fino a 40 MB.' : 'Local Knowledge Vault supports up to 40 MB.', 'warning');
      return;
    }
    setSavingVaultIds(prev => ({ ...prev, [item.id]: true }));
    try {
      const base64 = item.base64 || await fileToBase64(item.rawFile);
      const docId = generateId();
      const cleanTitle = item.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim() || item.name;
      const doc: VaultDocument = {
        id: docId,
        title: cleanTitle,
        fileName: item.rawFile.name,
        mimeType: item.mimeType,
        sizeBytes: item.rawFile.size,
        testId: testId || undefined,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        geminiFileUri: item.uri,
        geminiFileExpiresAt: item.uri ? Date.now() + 46 * 60 * 60 * 1000 : undefined,
      };
      await addVaultDocument(doc, base64);
      setAttachments(prev => prev.map(x => x.id === item.id ? { ...x, vaultDocId: docId } : x));
      showToast(isIt ? `"${cleanTitle}" salvato nel Knowledge Vault!` : `"${cleanTitle}" saved to Knowledge Vault!`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Errore salvataggio Vault', 'error');
    } finally {
      setSavingVaultIds(prev => ({ ...prev, [item.id]: false }));
    }
  };

  const buildPayloadFromItems = (items: OralAttachmentItem[]) => {
    const ready = items.filter(it => it.status === 'ready');
    const outFiles: { base64: string; mimeType: string }[] = [];
    const outFileUris: { uri: string; mimeType?: string }[] = [];
    ready.forEach(it => {
      if (it.uri) {
        outFileUris.push({
          uri: it.uri,
          mimeType: it.kind === 'youtube' ? undefined : it.mimeType,
        });
      } else if (it.base64) {
        outFiles.push({ base64: it.base64, mimeType: it.mimeType });
      }
    });
    return { files: outFiles, fileUris: outFileUris };
  };

  const uploadingExamCount = attachments.filter(a => a.status === 'uploading').length;
  const readyExamCount = attachments.filter(a => a.status === 'ready').length;
  const uploadingTurnCount = turnAttachments.filter(a => a.status === 'uploading').length;
  const readyTurnCount = turnAttachments.filter(a => a.status === 'ready').length;

  const speakProfessor = (text: string, force = false) => {
    if ((!autoSpeakProf && !force) || !text) return;
    speakNatural(text, settings.language, {
      useNeuralTTS: useNeuralVoice,
      voice: persona === 'strict' ? 'Fenrir' : persona === 'supportive' ? 'Aoede' : 'Charon',
      onStart: () => setIsSpeaking(true),
      onEnd: () => setIsSpeaking(false),
    });
  };

  const handleStartExam = async () => {
    if (uploadingExamCount > 0) {
      showToast(isIt ? 'Attendi il completamento del caricamento dei file...' : 'Please wait for uploads to finish...', 'info');
      return;
    }
    const { files: examFiles, fileUris: examUris } = buildPayloadFromItems(attachments);
    if (!topic.trim() && examFiles.length === 0 && examUris.length === 0) {
      showToast(
        isIt ? 'Inserisci un argomento o carica almeno un file/video/PDF per iniziare.' : 'Enter a topic or attach at least one file/video/PDF to start.',
        'warning'
      );
      return;
    }

    setLoading(true);
    startTsRef.current = Date.now();
    try {
      const effectiveTopic = topic.trim() || attachments.find(a => a.status === 'ready')?.name || 'Materiale caricato';
      const res = await runOralExamTurn({
        action: 'start',
        persona,
        topic: effectiveTopic,
        files: examFiles,
        fileUris: examUris,
        transcript: [],
        language: settings.language,
      });
      if (!topic.trim()) setTopic(effectiveTopic);
      setTranscript([{ role: 'professor', text: res.professorMessage }]);
      setCurrentSubtopic(res.currentTopic || effectiveTopic);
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
    if (uploadingTurnCount > 0) {
      showToast(isIt ? 'Attendi il caricamento dell’allegato...' : 'Wait for attachment upload...', 'info');
      return;
    }
    const readyTurns = turnAttachments.filter(a => a.status === 'ready');
    if ((!cleaned && readyTurns.length === 0) || loading) return;

    stopSpeaking();
    setIsSpeaking(false);

    const turnBadges: TranscriptAttachmentBadge[] = readyTurns.map(a => ({
      name: a.name,
      kind: a.kind,
      previewUrl: a.previewUrl,
    }));
    const displayText = cleaned || (isIt ? `[Allegato inviato: ${readyTurns.map(a => a.name).join(', ')}]` : `[Attached: ${readyTurns.map(a => a.name).join(', ')}]`);

    const prevTranscript = transcript;
    const prevTurnAttachments = turnAttachments;
    const nextTranscript: TranscriptEntry[] = [
      ...prevTranscript,
      { role: 'student', text: displayText, attachments: turnBadges.length > 0 ? turnBadges : undefined }
    ];
    setTranscript(nextTranscript);
    setAnswerInput('');
    const { files: turnFiles, fileUris: turnFileUris } = buildPayloadFromItems(readyTurns);
    setTurnAttachments([]);
    setLoading(true);

    try {
      const { files: examFiles, fileUris: examUris } = buildPayloadFromItems(attachments);
      // Pass PRIOR transcript (before this studentAnswer) so server never double-counts turnCount or duplicates studentAnswer!
      const res = await runOralExamTurn({
        action: 'turn',
        persona,
        topic: topic.trim() || 'Esame Orale',
        files: examFiles,
        fileUris: examUris,
        turnFiles: turnFiles.length > 0 ? turnFiles : undefined,
        turnFileUris: turnFileUris.length > 0 ? turnFileUris : undefined,
        transcript: prevTranscript.map(m => ({ role: m.role, text: m.text })),
        studentAnswer: cleaned,
        language: settings.language,
      });
      if (readyTurns.length > 0) {
        submittedTurnItemsRef.current = [...submittedTurnItemsRef.current, ...readyTurns].slice(-12);
      }
      setTranscript(prev => [
        ...prev.slice(0, -1),
        { ...prev[prev.length - 1], quality: res.answerQuality },
        { role: 'professor', text: res.professorMessage },
      ]);
      if (res.currentTopic) setCurrentSubtopic(res.currentTopic);
      if (res.suggestFinish) setSuggestFinish(true);
      speakProfessor(res.professorMessage);
    } catch (err: any) {
      // Roll back optimistic bubble and restore user's text + attachments so nothing is ever lost!
      setTranscript(prevTranscript);
      setAnswerInput(cleaned);
      setTurnAttachments(prevTurnAttachments);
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
      const { files: examFiles, fileUris: examUris } = buildPayloadFromItems(attachments);
      const { files: allTurnFiles, fileUris: allTurnUris } = buildPayloadFromItems(submittedTurnItemsRef.current);
      const res = await finishOralExam({
        persona,
        topic: topic.trim() || 'Esame Orale',
        files: examFiles,
        fileUris: examUris,
        turnFiles: allTurnFiles.length > 0 ? allTurnFiles : undefined,
        turnFileUris: allTurnUris.length > 0 ? allTurnUris : undefined,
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
      const updatedLinked: FlashcardDeck = {
        ...linked,
        cards: [...linked.cards, ...cards],
        updatedAt: Date.now(),
      };
      addCardsToDeck(linked.id, cards);
      setSavedGaps(true);
      showToast(isIt ? `${cards.length} flashcard aggiunte a "${linked.title}"!` : `${cards.length} flashcards added to "${linked.title}"!`, 'success');
      onOpenDeck?.(linked.id, updatedLinked);
    } else {
      const deckId = generateId();
      const newDeck: FlashcardDeck = {
        id: deckId,
        title: `${topic.trim() || 'Orale AI'} · Lacune`,
        testId,
        cards,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      addDeck(newDeck);
      setSavedGaps(true);
      showToast(isIt ? `Mazzo creato con ${cards.length} flashcard sulle lacune!` : `Created deck with ${cards.length} gap flashcards!`, 'success');
      onOpenDeck?.(deckId, newDeck);
    }
  };

  const handleComposerPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const pastedFiles = Array.from(e.clipboardData?.files || []);
    if (pastedFiles.length > 0) {
      e.preventDefault();
      handleAddLocalFiles(pastedFiles, 'turn');
    }
  };

  const personas: { id: Persona; label: string; desc: string; emoji: string }[] = [
    { id: 'socratic', label: isIt ? 'Socratico' : 'Socratic', desc: isIt ? 'Domande di approfondimento e collegamenti critici' : 'Probing follow-ups and critical links', emoji: '🦉' },
    { id: 'strict', label: isIt ? 'Severo (Appello Reale)' : 'Strict Professor', desc: isIt ? 'Esige rigore formale, definizioni esatte e dimostrazioni' : 'Demands formal rigor and exact definitions', emoji: '⚖️' },
    { id: 'supportive', label: isIt ? 'Supportivo (Tutor)' : 'Supportive Tutor', desc: isIt ? 'Ti guida con indizi quando esiti e consolida le basi' : 'Guides you with hints and builds confidence', emoji: '🌱' },
  ];

  const renderAttachmentCard = (item: OralAttachmentItem, target: 'exam' | 'turn', compact = false) => {
    const canSaveVault = target === 'exam' && Boolean(item.rawFile) && !item.vaultDocId && (item.rawFile!.size <= VAULT_SAVE_LIMIT);
    return (
      <div
        key={item.id}
        className={`flex items-center gap-2.5 rounded-xl border transition-all ${
          compact ? 'px-2.5 py-1.5' : 'p-2.5'
        } ${
          item.status === 'error'
            ? 'bg-rose-500/10 border-rose-500/35'
            : 'bg-[var(--bg-input)] border-[var(--border)]'
        }`}
      >
        {item.previewUrl ? (
          <img
            src={item.previewUrl}
            alt={item.name}
            className={`${compact ? 'w-7 h-7' : 'w-10 h-10'} rounded-lg object-cover border border-[var(--border)] shrink-0`}
          />
        ) : (
          <div className={`${compact ? 'w-7 h-7' : 'w-10 h-10'} rounded-lg ${kindBgClass(item.kind)} flex items-center justify-center shrink-0`}>
            <MediaKindBadge kind={item.kind} size={compact ? 14 : 18} />
          </div>
        )}

        <div className="flex-1 min-w-0">
          <div className="text-xs font-semibold text-[var(--text-main)] truncate" title={item.name}>
            {item.name}
          </div>
          <div className="text-[10px] text-[var(--text-muted)] flex items-center gap-1.5 flex-wrap">
            <span className="uppercase font-mono">{item.kind}</span>
            {item.sizeBytes ? <span>· {formatFileSize(item.sizeBytes)}</span> : null}
            {item.status === 'uploading' && (
              <span className="text-violet-400 inline-flex items-center gap-1 font-medium">
                <Loader2 size={10} className="animate-spin" />
                {item.kind === 'video'
                  ? (isIt ? 'Caricamento & analisi video AI...' : 'Uploading & processing video...')
                  : (isIt ? 'Caricamento...' : 'Uploading...')}
              </span>
            )}
            {item.status === 'ready' && (
              <span className="text-emerald-400 inline-flex items-center gap-0.5 font-medium">
                <CheckCircle2 size={10} /> {isIt ? 'Pronto' : 'Ready'}
              </span>
            )}
            {item.status === 'error' && (
              <span className="text-rose-400 truncate max-w-[200px]" title={item.error}>
                {item.error || (isIt ? 'Errore' : 'Error')}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {item.status === 'error' && item.rawFile && (
            <button
              type="button"
              onClick={() => uploadSingleAttachment(item.id, item.rawFile!, item.mimeType, item.kind, target)}
              className="p-1.5 rounded-lg text-amber-400 hover:bg-amber-500/15"
              title={isIt ? 'Riprova upload' : 'Retry upload'}
            >
              <RefreshCw size={13} />
            </button>
          )}
          {canSaveVault && item.status === 'ready' && (
            <button
              type="button"
              disabled={savingVaultIds[item.id]}
              onClick={() => handleSaveAttachmentToVault(item)}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-amber-400 hover:bg-amber-500/15 disabled:opacity-40"
              title={isIt ? 'Salva anche nel Knowledge Vault' : 'Also save to Knowledge Vault'}
            >
              {savingVaultIds[item.id] ? <Loader2 size={13} className="animate-spin" /> : <BookmarkPlus size={13} />}
            </button>
          )}
          <button
            type="button"
            onClick={() => handleRemoveAttachment(item.id, target)}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-rose-400 hover:bg-rose-500/10"
            title={isIt ? 'Rimuovi' : 'Remove'}
          >
            <X size={13} />
          </button>
        </div>
      </div>
    );
  };

  if (phase === 'setup') {
    return (
      <div className="max-w-2xl mx-auto px-4 py-6 sm:py-10 space-y-6 animate-fade-in">
        <button onClick={onClose} className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-main)]">
          <ArrowLeft size={14} /> {isIt ? 'Torna a CardStudy' : 'Back to CardStudy'}
        </button>

        <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-3xl p-5 sm:p-8 shadow-xl space-y-6">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-rose-500/15 text-rose-400 flex items-center justify-center shrink-0">
              <Mic size={24} />
            </div>
            <div>
              <h2 className="text-xl font-bold text-[var(--text-main)]">
                {isIt ? 'Simulatore di Esame Orale AI' : 'AI Oral Exam Simulator'}
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                {isIt
                  ? 'Carica PDF, slide, immagini, video, audio o link YouTube · Voce Neurale & valutazione /30'
                  : 'Attach PDFs, slides, images, videos, audio or YouTube links · Neural voice & /30 rubric'}
              </p>
            </div>
          </div>

          {/* Topic Input */}
          <div>
            <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] block mb-1.5">
              {isIt ? 'Materia o Argomento dell’Orale' : 'Exam Subject or Topic'}
              {readyExamCount > 0 && (
                <span className="ml-1.5 font-normal normal-case opacity-75">
                  ({isIt ? 'opzionale se hai caricato materiali' : 'optional when materials are attached'})
                </span>
              )}
            </label>
            <input
              value={topic}
              onChange={e => setTopic(e.target.value)}
              placeholder={isIt ? 'es. Algoritmi e Strutture Dati — Grafi e Programmazione Dinamica' : 'e.g. Organic Chemistry — Reaction Mechanisms'}
              className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-xl px-4 py-3 text-sm text-[var(--text-main)] outline-none focus:border-violet-500"
            />
          </div>

          {/* Multimodal Materials Dropzone & Toolbar */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                {isIt ? 'Materiali Multimediali d’Esame' : 'Multimodal Study Materials'}
                {attachments.length > 0 && (
                  <span className="ml-1.5 px-1.5 py-0.5 rounded-md bg-violet-500/15 text-violet-400 font-mono text-[10px]">
                    {readyExamCount}/{attachments.length}
                  </span>
                )}
              </label>

              <div className="flex items-center gap-1.5 flex-wrap">
                {vaultDocuments.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setVaultPickerOpen(true)}
                    className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-400 text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <FolderArchive size={13} />
                    {isIt ? `Dal Vault (${vaultDocuments.length})` : `From Vault (${vaultDocuments.length})`}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowYouTubeInput(v => !v)}
                  className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors ${
                    showYouTubeInput
                      ? 'bg-red-500/15 border-red-500/40 text-red-400'
                      : 'bg-[var(--bg-input)] border-[var(--border)] text-[var(--text-muted)] hover:text-red-400 hover:border-red-500/30'
                  }`}
                >
                  <Link2 size={13} /> YouTube
                </button>
              </div>
            </div>

            <input
              ref={setupFileInputRef}
              type="file"
              multiple
              accept={ORAL_MEDIA_ACCEPT}
              onChange={e => {
                if (e.target.files?.length) handleAddLocalFiles(e.target.files, 'exam');
                e.target.value = '';
              }}
              className="hidden"
            />

            <div
              onClick={() => setupFileInputRef.current?.click()}
              onDragOver={e => { e.preventDefault(); setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={async e => {
                e.preventDefault();
                setIsDragging(false);
                const dropped = await extractDroppedFiles(e.dataTransfer);
                if (dropped.length) handleAddLocalFiles(dropped, 'exam');
              }}
              className={`rounded-2xl border-2 border-dashed p-4 sm:p-5 text-center cursor-pointer transition-all ${
                isDragging
                  ? 'border-violet-500 bg-violet-500/10'
                  : 'border-[var(--border)] bg-[var(--bg-input)]/50 hover:border-violet-500/50 hover:bg-[var(--bg-input)]'
              }`}
            >
              <div className="flex items-center justify-center gap-2 mb-2 text-[var(--text-muted)]">
                <span className="p-2 rounded-xl bg-amber-500/10 text-amber-400"><FileText size={16} /></span>
                <span className="p-2 rounded-xl bg-blue-500/10 text-blue-400"><ImageIcon size={16} /></span>
                <span className="p-2 rounded-xl bg-purple-500/10 text-purple-400"><Film size={16} /></span>
                <span className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400"><Music size={16} /></span>
                <span className="p-2 rounded-xl bg-cyan-500/10 text-cyan-400"><FileSpreadsheet size={16} /></span>
              </div>
              <p className="text-xs font-bold text-[var(--text-main)] flex items-center justify-center gap-1.5">
                <Upload size={14} className="text-violet-400" />
                {isIt ? 'Trascina o clicca per allegare materiali' : 'Drag & drop or click to attach study materials'}
              </p>
              <p className="text-[11px] text-[var(--text-muted)] mt-1">
                {isIt
                  ? 'PDF, Immagini, Video (MP4/MOV/WebM fino a 200 MB), Audio, Word/PPT/Excel, Appunti & Codice'
                  : 'PDF, Images, Video (MP4/MOV/WebM up to 200 MB), Audio, Word/PPT/Excel, Notes & Code'}
              </p>
            </div>

            {showYouTubeInput && (
              <div className="flex gap-2 animate-fade-in">
                <input
                  value={youtubeInput}
                  onChange={e => setYoutubeInput(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleAddYouTubeUrl(); } }}
                  placeholder="https://www.youtube.com/watch?v=... / https://youtu.be/..."
                  className="flex-1 bg-[var(--bg-input)] border border-red-500/35 focus:border-red-500 rounded-xl px-3.5 py-2 text-xs text-[var(--text-main)] outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddYouTubeUrl}
                  className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold shrink-0"
                >
                  {isIt ? 'Aggiungi' : 'Add'}
                </button>
              </div>
            )}

            {attachments.length > 0 && (
              <div className="space-y-2 max-h-56 overflow-y-auto custom-scrollbar pr-0.5">
                {attachments.map(item => renderAttachmentCard(item, 'exam'))}
              </div>
            )}
          </div>

          {/* Professor Persona */}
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
            disabled={loading || uploadingExamCount > 0}
            onClick={handleStartExam}
            className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-violet-600 to-rose-600 hover:from-violet-500 hover:to-rose-500 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-violet-500/20 disabled:opacity-60 transition-all"
          >
            {loading || uploadingExamCount > 0 ? <Loader2 size={18} className="animate-spin" /> : <GraduationCap size={18} />}
            {uploadingExamCount > 0
              ? (isIt ? `Preparazione materiali (${readyExamCount}/${attachments.length})...` : `Preparing materials (${readyExamCount}/${attachments.length})...`)
              : (isIt ? 'Inizia l’Esame Orale' : 'Start Oral Exam')}
          </button>
        </div>

        <VaultPickerModal
          open={vaultPickerOpen}
          onClose={() => setVaultPickerOpen(false)}
          selectedIds={attachments.map(a => a.vaultDocId).filter(Boolean) as string[]}
          onConfirm={handleAddVaultDocs}
        />
      </div>
    );
  }

  if (phase === 'results' && finalResult) {
    const norm = (v?: number) => {
      const n = Number(v ?? 0);
      return n > 10 ? Math.min(10, Math.round(n / 10)) : Math.max(0, Math.min(10, Math.round(n)));
    };
    const rubricRows = [
      { label: isIt ? 'Chiarezza Espositiva' : 'Clarity', val: norm(finalResult.rubric?.clarity) },
      { label: isIt ? 'Rigore & Terminologia' : 'Formal Rigor', val: norm(finalResult.rubric?.rigor) },
      { label: isIt ? 'Collegamenti Concettuali' : 'Connections', val: norm(finalResult.rubric?.connections) },
      { label: isIt ? 'Completezza' : 'Completeness', val: norm(finalResult.rubric?.completeness) },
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
                  <span key={idx} className="px-2.5 py-1 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-700 dark:text-rose-300 text-xs">{tp}</span>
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
      {/* Hidden inputs for mid-exam materials & turn attachments */}
      <input
        ref={setupFileInputRef}
        type="file"
        multiple
        accept={ORAL_MEDIA_ACCEPT}
        onChange={e => {
          if (e.target.files?.length) handleAddLocalFiles(e.target.files, 'exam');
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={turnFileInputRef}
        type="file"
        multiple
        accept={ORAL_MEDIA_ACCEPT}
        onChange={e => {
          if (e.target.files?.length) handleAddLocalFiles(e.target.files, 'turn');
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border)] shrink-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <button onClick={onClose} className="p-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)] shrink-0"><ArrowLeft size={16} /></button>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold text-[var(--text-main)] truncate">{topic || 'Esame Orale AI'}</div>
            <div className="text-[11px] font-mono text-[var(--text-muted)] truncate">
              {currentSubtopic} · {studentTurns} {isIt ? 'risposte' : 'turns'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowMaterialsDrawer(v => !v)}
            className={`px-2.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${
              showMaterialsDrawer || attachments.length > 0
                ? 'bg-amber-500/10 border-amber-500/30 text-amber-400'
                : 'bg-[var(--bg-card)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`}
            title={isIt ? 'Materiali di riferimento dell’esame' : 'Exam reference materials'}
          >
            <Paperclip size={14} />
            <span className="hidden sm:inline">{isIt ? 'Materiali' : 'Files'}</span>
            {attachments.length > 0 && <span className="font-mono text-[11px]">({readyExamCount})</span>}
            {showMaterialsDrawer ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>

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
            className={`px-3 sm:px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all disabled:opacity-40 ${
              suggestFinish
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white animate-pulse'
                : 'bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 border border-rose-500/30'
            }`}
          >
            {finishing ? <Loader2 size={14} className="animate-spin" /> : <StopCircle size={14} />}
            <span className="hidden sm:inline">{isIt ? 'Termina & Valuta (/30)' : 'Finish & Grade (/30)'}</span>
            <span className="sm:hidden">/30</span>
          </button>
        </div>
      </div>

      {/* Collapsible Reference Materials Drawer (view/add PDF, images, video, YouTube mid-exam) */}
      {showMaterialsDrawer && (
        <div className="py-3 px-3 mt-2 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)] space-y-2.5 shrink-0 animate-fade-in">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              {isIt ? 'Materiali attivi per il Professore AI' : 'Active Reference Materials'}
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setupFileInputRef.current?.click()}
                className="px-2.5 py-1 rounded-lg bg-violet-500/15 border border-violet-500/30 text-violet-400 text-[11px] font-bold inline-flex items-center gap-1"
              >
                <Plus size={12} /> {isIt ? 'File / Video / PDF' : 'File / Video / PDF'}
              </button>
              {vaultDocuments.length > 0 && (
                <button
                  type="button"
                  onClick={() => setVaultPickerOpen(true)}
                  className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-400 text-[11px] font-bold inline-flex items-center gap-1"
                >
                  <FolderArchive size={12} /> Vault
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowYouTubeInput(v => !v)}
                className="px-2.5 py-1 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-[11px] font-bold inline-flex items-center gap-1"
              >
                <Link2 size={12} /> YouTube
              </button>
            </div>
          </div>

          {showYouTubeInput && (
            <div className="flex gap-2">
              <input
                value={youtubeInput}
                onChange={e => setYoutubeInput(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleAddYouTubeUrl(); } }}
                placeholder="https://www.youtube.com/watch?v=..."
                className="flex-1 bg-[var(--bg-input)] border border-red-500/35 rounded-lg px-3 py-1.5 text-xs text-[var(--text-main)] outline-none"
              />
              <button type="button" onClick={handleAddYouTubeUrl} className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-bold">
                {isIt ? 'Aggiungi' : 'Add'}
              </button>
            </div>
          )}

          {attachments.length === 0 ? (
            <p className="text-[11px] text-[var(--text-muted)]">
              {isIt
                ? 'Nessun file di riferimento allegato. Puoi aggiungere PDF, immagini, video o link YouTube in qualsiasi momento.'
                : 'No reference files attached yet. Add PDFs, images, videos, or YouTube links anytime.'}
            </p>
          ) : (
            <div className="grid sm:grid-cols-2 gap-2 max-h-36 overflow-y-auto custom-scrollbar">
              {attachments.map(item => renderAttachmentCard(item, 'exam', true))}
            </div>
          )}
        </div>
      )}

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
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-mono uppercase opacity-70">
                    {msg.role === 'professor' ? (isIt ? 'Professore AI' : 'AI Professor') : (isIt ? 'Tu' : 'You')}
                  </span>
                  {msg.role === 'student' && msg.quality && msg.quality !== 'none' && (
                    <span
                      className={`text-[9px] font-mono uppercase font-bold px-1.5 py-0.2 rounded-full ${
                        msg.quality === 'strong'
                          ? 'bg-emerald-400/25 text-emerald-100'
                          : msg.quality === 'partial'
                            ? 'bg-amber-400/25 text-amber-100'
                            : 'bg-rose-400/30 text-rose-100'
                      }`}
                    >
                      {msg.quality === 'strong'
                        ? (isIt ? '✓ Ottima' : '✓ Strong')
                        : msg.quality === 'partial'
                          ? (isIt ? '~ Parziale' : '~ Partial')
                          : (isIt ? '! Da rivedere' : '! Weak')}
                    </span>
                  )}
                </div>
                {msg.role === 'professor' && (
                  <button
                    onClick={() => speakProfessor(msg.text, true)}
                    className="opacity-60 hover:opacity-100 text-violet-400"
                    title="Replay audio"
                  >
                    <Volume2 size={12} />
                  </button>
                )}
              </div>
              {msg.attachments && msg.attachments.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {msg.attachments.map((att, aIdx) => (
                    <div key={aIdx} className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-black/20 text-[11px] max-w-full">
                      {att.previewUrl ? (
                        <img src={att.previewUrl} alt={att.name} className="w-6 h-6 rounded object-cover shrink-0" />
                      ) : (
                        <MediaKindBadge kind={att.kind} size={13} />
                      )}
                      <span className="truncate max-w-[160px]">{att.name}</span>
                    </div>
                  ))}
                </div>
              )}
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

      {/* Turn Attachments Strip (photos of handwritten exercises, diagrams, PDFs, videos sent with answer) */}
      {turnAttachments.length > 0 && (
        <div className="pt-2 pb-1 space-y-1.5 shrink-0">
          <div className="flex flex-wrap gap-2">
            {turnAttachments.map(item => (
              <div key={item.id} className="max-w-full sm:max-w-[260px]">
                {renderAttachmentCard(item, 'turn', true)}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Voice + Multimodal Attachment + Text Answer Composer */}
      <form onSubmit={handleSendAnswer} className="pt-3 border-t border-[var(--border)] flex items-end gap-2 shrink-0">
        <VoiceMicButton
          preferGeminiSTT
          onTranscript={(spoken) => setAnswerInput(prev => prev ? `${prev.trimEnd()} ${spoken}` : spoken)}
          className="w-11 h-11 rounded-xl border border-violet-500/40 bg-violet-500/15 text-violet-400 shrink-0"
          size={19}
          title={isIt ? 'Registra risposta vocale (Gemini 3.5 Transcribe)' : 'Record voice answer (Gemini 3.5 Transcribe)'}
        />
        <button
          type="button"
          onClick={() => turnFileInputRef.current?.click()}
          className="w-11 h-11 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] hover:border-violet-500/40 hover:text-violet-400 text-[var(--text-muted)] flex items-center justify-center shrink-0 transition-colors"
          title={isIt ? 'Allega foto foglio, schema, PDF, video o file alla risposta' : 'Attach handwritten photo, diagram, PDF, video or file to answer'}
        >
          <Paperclip size={18} />
        </button>
        <textarea
          rows={2}
          value={answerInput}
          onChange={e => setAnswerInput(e.target.value)}
          onPaste={handleComposerPaste}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSendAnswer();
            }
          }}
          placeholder={
            isIt
              ? 'Rispondi a voce, scrivi o allega/incolla una foto del tuo svolgimento...'
              : 'Speak, type, or attach/paste a photo of your derivation...'
          }
          className="flex-1 bg-[var(--bg-card)] border border-[var(--border)] focus:border-violet-500 rounded-xl px-3.5 py-2.5 text-sm text-[var(--text-main)] outline-none resize-none"
        />
        <button
          type="submit"
          disabled={(!answerInput.trim() && readyTurnCount === 0) || loading || uploadingTurnCount > 0}
          className="w-11 h-11 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white flex items-center justify-center shrink-0"
        >
          {uploadingTurnCount > 0 ? <Loader2 size={17} className="animate-spin" /> : <Send size={17} />}
        </button>
      </form>

      <VaultPickerModal
        open={vaultPickerOpen}
        onClose={() => setVaultPickerOpen(false)}
        selectedIds={attachments.map(a => a.vaultDocId).filter(Boolean) as string[]}
        onConfirm={handleAddVaultDocs}
      />
    </div>
  );
};

export default OralExamView;
