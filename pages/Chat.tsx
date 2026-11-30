import React, { useState, useRef, useEffect, useMemo, useLayoutEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  getCoachResponseStream,
  generateChatTitle,
  generateFlashcards,
  startDeepResearch,
  pollDeepResearch,
  uploadFileRawToGemini,
  uploadToGeminiFiles,
} from '../services/geminiService';
import { syncService } from '../services/SyncService';
import { inferMediaMimeType } from '../utils/mediaFiles';
import { analyzeYoutubeVideo, extractVideoId } from '../services/youtubeService';
import { useStudy, useTimer, generateId, getLocalDate } from '../context/StudyContext';
import { useUI } from '../context/UIContext';
import {
  Send, Bot, User, Hexagon, BookOpen, Paperclip, X, FileText, Image as ImageIcon,
  Network, AlertCircle, Code, Copy, Check, Youtube, Loader2, MessageSquarePlus,
  Trash2, Edit2, PanelLeft, Timer, ArrowDown, FileSearch, FileQuestion, Focus,
  Wand2, Sparkles, Layers, FolderArchive, Square, Download, Printer, Microscope,
  Calendar, RefreshCw, Target, ChevronDown
} from 'lucide-react';
import { Attachment, ChatMessage, FlashcardDeck, VaultDocument } from '../types';
import RichText from '../components/RichText';
import CoachActionCard from '../components/CoachActionCard';
import VoiceMicButton from '../components/VoiceMicButton';
import VaultPickerModal, { resolveVaultDocumentForAI } from '../components/VaultPickerModal';
import { extractCoachActions } from '../utils/coachActions';
import { createFlashcard, isCardDue, isCardLeech } from '../utils/sm2';

// Helper function for attachments
const getAttachmentIcon = (mimeType: string) => {
  if (mimeType.startsWith('image/')) return <ImageIcon size={14} className="text-violet-500" />;
  if (mimeType.includes('pdf')) return <FileText size={14} className="text-rose-500" />;
  if (mimeType.includes('text') || mimeType.includes('json') || mimeType.includes('javascript')) return <Code size={14} className="text-emerald-500" />;
  return <FileText size={14} className="text-blue-500" />;
};

// Memoized Message Component
const MessageBubble = React.memo(({
  msg,
  copyLabel,
  copiedLabel,
  preparingLabel,
  toFlashcardsLabel,
  generatingFlashcardsLabel,
  onCreateFlashcards,
  isStreamingMessage = false,
}: {
  msg: ChatMessage;
  copyLabel: string;
  copiedLabel: string;
  preparingLabel: string;
  toFlashcardsLabel: string;
  generatingFlashcardsLabel: string;
  onCreateFlashcards?: (text: string) => Promise<void>;
  isStreamingMessage?: boolean;
}) => {
  const [copied, setCopied] = useState(false);
  const [creatingDeck, setCreatingDeck] = useState(false);

  const parsed = useMemo(
    () => (msg.role === 'model' ? extractCoachActions(msg.text) : null),
    [msg.role, msg.text]
  );
  const displayText = parsed ? parsed.cleanText : msg.text;

  const handleCopy = () => {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(displayText).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }).catch(() => {});
  };

  const handleFlashcardsClick = async () => {
    if (!onCreateFlashcards || creatingDeck || !displayText.trim()) return;
    setCreatingDeck(true);
    try {
      await onCreateFlashcards(displayText);
    } finally {
      setCreatingDeck(false);
    }
  };

  // Case-insensitive check for explicit error states from API
  if (msg.role === 'model' && /quota exceeded|system overload|rate limit|resource_exhausted/i.test(msg.text)) {
    return (
      <div className="flex justify-start animate-fade-in">
        <div className="flex items-center gap-2 text-amber-500 bg-amber-500/10 p-3 rounded-xl border border-amber-500/20 max-w-[85%]">
          <AlertCircle size={18} className="shrink-0" />
          <p className="text-sm font-medium">{msg.text}</p>
        </div>
      </div>
    );
  }

  return (
    <div className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'} animate-fade-in group/msg w-full`}>
      <div className={`flex flex-col gap-1 max-w-[92%] sm:max-w-[85%] min-w-0 ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
        {msg.role === 'user' && msg.attachments && msg.attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-1 justify-end">
            {msg.attachments.map((att, i) => (
              <div key={i} className="bg-[var(--bg-card)] p-2 rounded-lg border border-[var(--border)] flex items-center gap-2 text-xs">
                {getAttachmentIcon(att.mimeType)}
                <span className="text-[var(--text-main)] truncate max-w-[150px]">{att.fileName || 'Attachment'}</span>
              </div>
            ))}
          </div>
        )}

        <div className={`flex gap-2 sm:gap-3 min-w-0 max-w-full ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}>
          <div className={`w-7 h-7 sm:w-8 sm:h-8 rounded-xl flex items-center justify-center flex-shrink-0 border shadow-sm ${msg.role === 'user' ? 'bg-[var(--bg-card)] border-[var(--border)] text-[var(--text-main)]' : 'bg-gradient-to-br from-violet-600 to-indigo-600 text-white border-transparent'}`}>
            {msg.role === 'user' ? <User size={15} /> : <Bot size={15} />}
          </div>

          <div className={`p-3 sm:p-4 rounded-2xl shadow-sm overflow-x-auto min-w-0 max-w-full ${
            msg.role === 'user'
              ? 'bg-[var(--bg-card)] text-[var(--text-main)] border border-[var(--border)] rounded-tr-none'
              : 'bg-[var(--bg-card)] border border-[var(--border)] rounded-tl-none'
          }`}>
            {msg.role === 'model' ? (
              <>
                {displayText && <RichText content={displayText} />}
                {parsed?.isStreamingActions && (
                  <div className="mt-3 px-3 py-2 rounded-xl bg-violet-500/10 border border-violet-500/25 text-violet-400 text-xs flex items-center gap-2 animate-pulse">
                    <Sparkles size={14} /> {preparingLabel}
                  </div>
                )}
                {parsed?.actionPlan && (
                  <CoachActionCard
                    plan={parsed.actionPlan}
                    actionId={`${msg.sessionId || 'chat'}_${msg.timestamp}`}
                  />
                )}
              </>
            ) : (
              <p className="text-sm whitespace-pre-wrap break-words leading-relaxed">{msg.text}</p>
            )}
          </div>
        </div>

        {msg.role === 'model' && displayText && !isStreamingMessage && (
          <div className="ml-11 mt-0.5 flex items-center gap-3 opacity-80 sm:opacity-0 sm:group-hover/msg:opacity-100 transition-opacity">
            <button
              onClick={handleCopy}
              className="text-[10px] text-[var(--text-muted)] hover:text-[var(--text-main)] flex items-center gap-1"
            >
              {copied ? <><Check size={11} className="text-emerald-500" /> {copiedLabel}</> : <><Copy size={11} /> {copyLabel}</>}
            </button>
            {onCreateFlashcards && displayText.length > 40 && (
              <button
                onClick={handleFlashcardsClick}
                disabled={creatingDeck}
                className="text-[10px] text-violet-400 hover:text-violet-300 disabled:opacity-50 flex items-center gap-1 font-medium"
              >
                {creatingDeck ? <><Loader2 size={11} className="animate-spin" /> {generatingFlashcardsLabel}</> : <><Layers size={11} /> {toFlashcardsLabel}</>}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}, (prev, next) => prev.msg.text === next.msg.text && prev.msg.timestamp === next.msg.timestamp && prev.copyLabel === next.copyLabel && prev.isStreamingMessage === next.isStreamingMessage);

const escapeHtml = (str: string) =>
  str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const Chat = () => {
  const {
    currentChatHistory: chatHistory,
    chatSessions,
    currentChatSessionId,
    createNewChatSession,
    selectChatSession,
    deleteChatSession,
    renameChatSession,
    updateChatSessionMeta,
    addChatMessage,
    addDeck,
    decks,
    vaultDocuments,
    addVaultDocument,
    updateVaultDocument,
    tasks, tests, projects, sessions, quizAttempts, stats, t, drafts, updateDraft, settings, clearChat,
    isFocusSessionActive, toggleFocusSession
  } = useStudy();

  const { timer, setTimerVisibility } = useTimer();
  const { showToast, confirmDialog } = useUI();
  const navigate = useNavigate();
  const location = useLocation();
  const isIt = settings.language === 'it';

  const activeSession = useMemo(
    () => chatSessions.find(s => s.id === currentChatSessionId) || null,
    [chatSessions, currentChatSessionId]
  );

  const [input, setInput] = useState(drafts.chatInput);
  const [isLoading, setIsLoading] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [streamingSessionId, setStreamingSessionId] = useState<string | null>(null);
  const [isFetchingTranscript, setIsFetchingTranscript] = useState(false);
  const [showYoutubeInput, setShowYoutubeInput] = useState(false);
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [showVaultPicker, setShowVaultPicker] = useState(false);
  const [pendingVaultIds, setPendingVaultIds] = useState<string[]>([]);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showToolsMenu, setShowToolsMenu] = useState(false);
  const toolsMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showToolsMenu) return;
    const onDocClick = (e: MouseEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(e.target as Node)) {
        setShowToolsMenu(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [showToolsMenu]);

  // Deep Research State (persisted in localStorage so navigating away does not lose running jobs!)
  const DEEP_RESEARCH_JOB_KEY = 'mindflow_active_deep_research_v1';
  const [showDeepResearchInput, setShowDeepResearchInput] = useState(false);
  const [deepResearchTopic, setDeepResearchTopic] = useState('');
  const [deepResearchRunning, setDeepResearchRunning] = useState(false);
  const [deepResearchStatus, setDeepResearchStatus] = useState('');
  const deepResearchPollRef = useRef<number | null>(null);
  const deepResearchCancelledRef = useRef(false);

  // Abort & race guards
  const abortControllerRef = useRef<AbortController | null>(null);
  const sendingRef = useRef(false);

  // Sidebar State with LocalStorage Persistence
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => {
    const saved = localStorage.getItem('mindflow_chat_sidebar');
    return saved !== null ? saved === 'true' : false;
  });

  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [showScrollButton, setShowScrollButton] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const youtubeInputRef = useRef<HTMLInputElement>(null);
  const deepResearchInputRef = useRef<HTMLInputElement>(null);

  const [isContentReady, setIsContentReady] = useState(false);
  const [initialLoadDone, setInitialLoadDone] = useState(false);

  // Compute active pinned Vault documents for this chat (prevents Turn 2+ PDF amnesia!)
  const pinnedVaultIds = activeSession ? (activeSession.linkedVaultIds || []) : pendingVaultIds;
  const pinnedVaultDocs = useMemo(
    () => vaultDocuments.filter(d => pinnedVaultIds.includes(d.id)),
    [vaultDocuments, pinnedVaultIds]
  );

  // Decks summary for AI Coach context awareness
  const decksSummary = useMemo(() => {
    const today = getLocalDate();
    let dueToday = 0;
    const leechCards: string[] = [];
    decks.forEach(deck => {
      (deck.cards || []).forEach(c => {
        if (isCardDue(c, today)) dueToday++;
        if (isCardLeech(c) && leechCards.length < 10) {
          leechCards.push(c.front.slice(0, 90));
        }
      });
    });
    return { totalDecks: decks.length, dueToday, leechCards };
  }, [decks]);

  // Context-aware starter chips (shown ONLY in empty-chat welcome state to avoid button clutter!)
  const smartStarters = useMemo(() => {
    const today = getLocalDate();
    const upcomingExam = tests
      .filter(ex => ex.type !== 'simulation' && ex.date && ex.date >= today)
      .sort((a, b) => a.date.localeCompare(b.date))[0];

    const backlogTasks = tasks.filter(tk => !tk.completed && tk.date && tk.date <= today);
    const redTopics = tests
      .filter(ex => ex.type !== 'simulation')
      .flatMap(ex => (ex.syllabus || []).filter(tp => tp.confidence === 'red').map(tp => tp.title));
    const recentMistakes = quizAttempts.slice(0, 5).flatMap(a => a.missedTopics || []);
    const weakCount = redTopics.length + recentMistakes.length;

    const chips: { id: string; icon: 'calendar' | 'recover' | 'weak'; label: string; prompt: string; autoSend: boolean }[] = [];

    if (upcomingExam) {
      chips.push({
        id: 'plan-exam',
        icon: 'calendar',
        label: isIt ? `Pianifica fino a "${upcomingExam.title}"` : `Plan up to "${upcomingExam.title}"`,
        prompt: isIt
          ? `Crea un calendario di studio giorno per giorno fino al mio esame "${upcomingExam.title}" (${upcomingExam.date}), dando priorità agli argomenti deboli/rossi del syllabus e agli errori recenti, evitando di sovraccaricare i giorni già pieni. Proponi attività e sessioni pronte da aggiungere al calendario.`
          : `Build a day-by-day study calendar up to my exam "${upcomingExam.title}" (${upcomingExam.date}), prioritizing weak/red syllabus topics and recent mistakes while avoiding overloaded days. Propose tasks and focus sessions ready to add to the calendar.`,
        autoSend: true,
      });
    } else {
      chips.push({
        id: 'plan-generic',
        icon: 'calendar',
        label: isIt ? 'Crea un calendario di studio' : 'Build a study calendar',
        prompt: isIt
          ? 'Crea un calendario di studio giorno per giorno per il prossimo esame/materia, tenendo conto dei giorni già occupati: '
          : 'Create a day-by-day study calendar for my upcoming exam/subject, balancing around my busy days: ',
        autoSend: false,
      });
    }

    if (backlogTasks.length > 0) {
      chips.push({
        id: 'recover-backlog',
        icon: 'recover',
        label: isIt ? `Riprogramma arretrati / oggi (${backlogTasks.length})` : `Reschedule overdue / today (${backlogTasks.length})`,
        prompt: isIt
          ? `Ho ${backlogTasks.length} attività arretrate o in scadenza oggi. Riprogrammale in modo realistico sui prossimi giorni liberi o più leggeri in base al mio carico giornaliero, così posso approvare gli spostamenti con un click.`
          : `I have ${backlogTasks.length} overdue or due-today tasks. Realistically reschedule them across upcoming lighter/free days based on my daily load so I can approve the moves in one click.`,
        autoSend: true,
      });
    } else {
      chips.push({
        id: 'rebalance-week',
        icon: 'recover',
        label: isIt ? 'Ribilancia la mia settimana' : 'Rebalance my week',
        prompt: isIt
          ? 'Analizza i miei impegni e task della settimana e proponi come ribilanciare o spostare le attività nei giorni migliori per evitare sovraccarico.'
          : 'Review my upcoming tasks and exams this week and propose how to rebalance or reschedule them onto lighter days to avoid overload.',
        autoSend: true,
      });
    }

    if (weakCount > 0) {
      chips.push({
        id: 'weak-spots',
        icon: 'weak',
        label: isIt ? 'Piano lampo sui punti deboli' : 'Quick plan for weak spots',
        prompt: isIt
          ? 'Analizza i miei argomenti rossi del syllabus, le flashcard difficili e gli errori delle ultime simulazioni, poi proponi un mini-piano di recupero nei prossimi giorni con attività e sessioni mirate.'
          : 'Analyze my red syllabus topics, leech flashcards, and recent quiz mistakes, then propose a targeted recovery schedule over the next few days.',
        autoSend: true,
      });
    }

    return chips;
  }, [tests, tasks, quizAttempts, isIt]);

  // Handle inbound navigation state (from Vault, Leech→Feynman, Weak-Spot Flywheel)
  useEffect(() => {
    const st = location.state as { prefillPrompt?: string; vaultDocId?: string } | null;
    if (!st) return;

    if (st.prefillPrompt) {
      setInput(st.prefillPrompt);
      setTimeout(() => textareaRef.current?.focus(), 100);
    }

    if (st.vaultDocId) {
      const targetDoc = vaultDocuments.find(d => d.id === st.vaultDocId);
      if (targetDoc) {
        if (currentChatSessionId && activeSession) {
          const existing = activeSession.linkedVaultIds || [];
          if (!existing.includes(targetDoc.id)) {
            updateChatSessionMeta(currentChatSessionId, {
              linkedVaultIds: [...existing, targetDoc.id],
              lastInteractionId: undefined,
            });
          }
        } else {
          setPendingVaultIds(prev => (prev.includes(targetDoc.id) ? prev : [...prev, targetDoc.id]));
        }
        showToast(
          isIt ? `Documento "${targetDoc.title}" collegato alla chat!` : `Document "${targetDoc.title}" pinned to chat!`,
          'info'
        );
      }
    }

    navigate(location.pathname, { replace: true, state: null });
  }, [location.state, location.pathname, navigate, vaultDocuments, currentChatSessionId, activeSession, updateChatSessionMeta, showToast, isIt]);

  // Cleanup Deep Research polling and active stream on unmount
  useEffect(() => {
    return () => {
      if (deepResearchPollRef.current) window.clearTimeout(deepResearchPollRef.current);
      abortControllerRef.current?.abort();
    };
  }, []);

  // Reset states when session changes
  useEffect(() => {
    setInitialLoadDone(false);
    setIsContentReady(false);
  }, [currentChatSessionId]);

  useEffect(() => {
    localStorage.setItem('mindflow_chat_sidebar', String(isSidebarOpen));
  }, [isSidebarOpen]);

  const adjustHeight = () => {
    const el = textareaRef.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
    }
  };

  useEffect(() => {
    adjustHeight();
  }, [input]);

  useEffect(() => {
    const timerHandle = setTimeout(() => {
      updateDraft('chatInput', input);
    }, 500);
    return () => clearTimeout(timerHandle);
  }, [input, updateDraft]);

  useEffect(() => {
    if (showYoutubeInput && youtubeInputRef.current) youtubeInputRef.current.focus();
  }, [showYoutubeInput]);

  useEffect(() => {
    if (showDeepResearchInput && deepResearchInputRef.current) deepResearchInputRef.current.focus();
  }, [showDeepResearchInput]);

  const scrollToBottom = (behavior: ScrollBehavior = 'smooth') => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior });
    }
  };

  useLayoutEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    if (!initialLoadDone) {
      if (chatHistory.length > 0) {
        container.scrollTop = container.scrollHeight;
        const timerHandle = setTimeout(() => {
          container.scrollTop = container.scrollHeight;
          setInitialLoadDone(true);
          setIsContentReady(true);
        }, 120);
        return () => clearTimeout(timerHandle);
      } else {
        setIsContentReady(true);
      }
    } else {
      scrollToBottom('smooth');
    }
  }, [chatHistory, initialLoadDone, currentChatSessionId]);

  // Smoothly track streaming output unless user scrolled up
  useEffect(() => {
    if (streamingText && !showScrollButton) {
      scrollToBottom('auto');
    }
  }, [streamingText, showScrollButton]);

  const handleScroll = () => {
    if (scrollContainerRef.current) {
      const { scrollTop, scrollHeight, clientHeight } = scrollContainerRef.current;
      setShowScrollButton(scrollHeight - scrollTop - clientHeight > 200);
    }
  };

  const setSessionPinnedVaultIds = (nextIds: string[]) => {
    if (currentChatSessionId) {
      // Clear previousInteractionId when document context changes so the model sees updated files cleanly
      updateChatSessionMeta(currentChatSessionId, {
        linkedVaultIds: nextIds,
        lastInteractionId: undefined,
      });
    } else {
      setPendingVaultIds(nextIds);
    }
  };

  const handleVaultPickerConfirm = (docs: VaultDocument[]) => {
    const nextIds = Array.from(new Set([...pinnedVaultIds, ...docs.map(d => d.id)]));
    setSessionPinnedVaultIds(nextIds);
    showToast(
      isIt
        ? `${docs.length} ${docs.length === 1 ? 'documento collegato' : 'documenti collegati'} alla chat (persistente su tutti i turni!)`
        : `${docs.length} document(s) pinned to chat (persistent across turns!)`,
      'success'
    );
  };

  const unpinVaultDoc = (docId: string) => {
    setSessionPinnedVaultIds(pinnedVaultIds.filter(id => id !== docId));
  };

  const handleTurnMessageIntoFlashcards = async (messageText: string) => {
    try {
      const cards = await generateFlashcards([], settings.language, messageText.slice(0, 14000), {
        coverageDepth: 'complete',
      });
      if (!cards || cards.length === 0) {
        showToast(isIt ? 'Impossibile generare flashcard da questo messaggio.' : 'Could not generate flashcards from this message.', 'warning');
        return;
      }
      const sessionTitle = activeSession?.title || 'AI Coach';
      const today = getLocalDate();
      const deck: FlashcardDeck = {
        id: generateId(),
        title: sessionTitle,
        subject: 'AI Coach',
        cards: cards.map(c => createFlashcard(generateId(), c.front, c.back, today)),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      addDeck(deck);
      showToast(
        `${cards.length} ${t('chat.flashcardsCreated')}`,
        'success',
        deck.title,
        6000,
        {
          label: isIt ? 'Apri Mazzo' : 'Open Deck',
          onClick: () => navigate('/cards', { state: { openDeckId: deck.id } }),
        }
      );
    } catch (err: any) {
      showToast(err?.message || (isIt ? 'Errore generazione flashcard.' : 'Flashcard generation error.'), 'error');
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const files = Array.from(e.target.files) as File[];
    e.target.value = '';

    const results: Attachment[] = [];
    const newlyPinnedIds: string[] = [];

    for (const file of files) {
      if (file.size > 40 * 1024 * 1024) {
        showToast(`${file.name}: max 40 MB`, 'warning');
        continue;
      }

      const base64String = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = (event) => {
          const str = String(event.target?.result || '');
          resolve(str.includes(',') ? str.split(',')[1] : str);
        };
        reader.onerror = () => resolve('');
        reader.readAsDataURL(file);
      });
      if (!base64String) continue;

      const mimeType = inferMediaMimeType(file.name, file.type);

      // Auto-save PDFs & documents into Knowledge Vault (local IDB + Cloud Vault + Gemini Files) so Turn 2+ & other devices never lose them!
      if (mimeType.includes('pdf') || mimeType.startsWith('image/') || file.size > 120 * 1024) {
        const docId = generateId();
        const [geminiRes, cloudPath] = await Promise.all([
          (async () => {
            try {
              return await uploadFileRawToGemini(file, { mimeType });
            } catch {
              if (file.size < 24 * 1024 * 1024) {
                try {
                  return await uploadToGeminiFiles(base64String, mimeType, file.name);
                } catch {
                  return null;
                }
              }
              return null;
            }
          })(),
          syncService.uploadVaultBlobCloud(docId, file, mimeType, file.name).catch(() => null),
        ]);

        const vaultDoc: VaultDocument = {
          id: docId,
          title: file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' '),
          fileName: file.name,
          mimeType,
          sizeBytes: file.size,
          subject: activeSession?.title || 'AI Coach',
          createdAt: Date.now(),
          updatedAt: Date.now(),
          geminiFileUri: geminiRes?.uri,
          geminiFileExpiresAt: geminiRes?.expiresAt,
          cloudBlobPath: cloudPath || undefined,
        };
        await addVaultDocument(vaultDoc, base64String);
        newlyPinnedIds.push(vaultDoc.id);
      } else {
        results.push({
          mimeType,
          data: base64String,
          fileName: file.name,
        });
      }
    }

    if (newlyPinnedIds.length > 0) {
      setSessionPinnedVaultIds(Array.from(new Set([...pinnedVaultIds, ...newlyPinnedIds])));
      showToast(
        isIt
          ? `${newlyPinnedIds.length} file salvato nel Vault e collegato a tutta la conversazione!`
          : `${newlyPinnedIds.length} file(s) saved to Vault & pinned to this conversation!`,
        'info'
      );
    }
    if (results.length > 0) {
      setAttachments(prev => [...prev, ...results]);
    }
  };

  const removeAttachment = (index: number) => {
    setAttachments(prev => prev.filter((_, i) => i !== index));
  };

  const handleYoutubeSubmit = async () => {
    const videoId = extractVideoId(youtubeUrl);
    if (!videoId) {
      showToast(isIt ? 'URL YouTube non valido.' : 'Invalid YouTube URL', 'error');
      return;
    }

    const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
    const displayMsg = `${t('chat.modes.videoAnalysis')}: ${canonicalUrl}`;

    setShowYoutubeInput(false);
    setYoutubeUrl('');
    setIsFetchingTranscript(true);

    let activeSessionId = currentChatSessionId;
    try {
      if (!activeSessionId) {
        activeSessionId = await createNewChatSession(`${t('chat.modes.videoAnalysis')} (${videoId})`);
      }

      addChatMessage({
        role: 'user',
        text: displayMsg,
        timestamp: Date.now(),
        sessionId: activeSessionId
      });

      const analysis = await analyzeYoutubeVideo(canonicalUrl, settings.language);

      addChatMessage({
        role: 'model',
        text: analysis.text,
        timestamp: Date.now(),
        sessionId: activeSessionId
      });
      // Reset stateful interaction chain so follow-up questions in this chat see the YouTube analysis!
      if (activeSessionId) {
        updateChatSessionMeta(activeSessionId, { lastInteractionId: undefined });
      }
    } catch (error: any) {
      if (!activeSessionId) {
        activeSessionId = await createNewChatSession(t('chat.modes.videoAnalysis'));
      }
      addChatMessage({
        role: 'model',
        text: `⚠️ ${error?.message || (isIt ? 'Errore durante l\'analisi del video YouTube.' : 'Error analyzing YouTube video.')}`,
        timestamp: Date.now(),
        sessionId: activeSessionId
      });
    } finally {
      setIsFetchingTranscript(false);
    }
  };

  const startDeepResearchPolling = (researchId: string, activeSessionId: string, startedAt: number) => {
    setDeepResearchRunning(true);
    deepResearchCancelledRef.current = false;
    try {
      localStorage.setItem(DEEP_RESEARCH_JOB_KEY, JSON.stringify({ researchId, sessionId: activeSessionId, startedAt }));
    } catch {}

    const pollOnce = async () => {
      if (deepResearchCancelledRef.current) return;
      try {
        const res = await pollDeepResearch(researchId);
        if (deepResearchCancelledRef.current) return;

        if (res.status === 'completed' || res.text) {
          try { localStorage.removeItem(DEEP_RESEARCH_JOB_KEY); } catch {}
          addChatMessage({
            role: 'model',
            text: res.text || (isIt ? 'Ricerca completata senza testo.' : 'Research completed without text.'),
            timestamp: Date.now(),
            sessionId: activeSessionId,
          });
          updateChatSessionMeta(activeSessionId, { lastInteractionId: undefined });
          setDeepResearchRunning(false);
          setDeepResearchStatus('');
          showToast(isIt ? 'Study Brief Deep Research completato!' : 'Deep Research Study Brief ready!', 'success');
          return;
        }

        if (res.status === 'failed' || res.status === 'cancelled' || res.error) {
          throw new Error(res.error || `Deep Research ${res.status}`);
        }

        const elapsedSec = Math.round((Date.now() - startedAt) / 1000);
        setDeepResearchStatus(
          isIt
            ? `Deep Research in corso (${elapsedSec}s)... puoi continuare a leggere`
            : `Deep Research running (${elapsedSec}s)...`
        );

        if (elapsedSec > 600) {
          throw new Error(isIt ? 'Timeout Deep Research (10 min).' : 'Deep Research timed out.');
        }

        deepResearchPollRef.current = window.setTimeout(pollOnce, 4000);
      } catch (err: any) {
        if (deepResearchCancelledRef.current) return;
        try { localStorage.removeItem(DEEP_RESEARCH_JOB_KEY); } catch {}
        addChatMessage({
          role: 'model',
          text: `⚠️ Deep Research: ${err?.message || 'Error'}`,
          timestamp: Date.now(),
          sessionId: activeSessionId,
        });
        setDeepResearchRunning(false);
        setDeepResearchStatus('');
      }
    };

    deepResearchPollRef.current = window.setTimeout(pollOnce, 2500);
  };

  // Resume any in-flight Deep Research job if user navigated away and came back
  useEffect(() => {
    try {
      const raw = localStorage.getItem(DEEP_RESEARCH_JOB_KEY);
      if (!raw) return;
      const job = JSON.parse(raw) as { researchId?: string; sessionId?: string; startedAt?: number };
      if (!job?.researchId || !job?.sessionId || !job?.startedAt) return;
      if (Date.now() - job.startedAt > 12 * 60 * 1000) {
        localStorage.removeItem(DEEP_RESEARCH_JOB_KEY);
        return;
      }
      setDeepResearchStatus(isIt ? 'Ripresa Deep Research in corso...' : 'Resuming Deep Research...');
      startDeepResearchPolling(job.researchId, job.sessionId, job.startedAt);
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCancelDeepResearch = () => {
    deepResearchCancelledRef.current = true;
    try { localStorage.removeItem(DEEP_RESEARCH_JOB_KEY); } catch {}
    if (deepResearchPollRef.current) {
      window.clearTimeout(deepResearchPollRef.current);
      deepResearchPollRef.current = null;
    }
    setDeepResearchRunning(false);
    setDeepResearchStatus('');
    showToast(isIt ? 'Deep Research interrotta.' : 'Deep Research cancelled.', 'info');
  };

  const handleDeepResearchSubmit = async () => {
    const topic = deepResearchTopic.trim();
    if (!topic || deepResearchRunning) return;

    setShowDeepResearchInput(false);
    setDeepResearchTopic('');
    setDeepResearchRunning(true);
    setDeepResearchStatus(isIt ? 'Avvio agente Deep Research...' : 'Starting Deep Research agent...');
    deepResearchCancelledRef.current = false;

    let activeSessionId = currentChatSessionId;
    try {
      if (!activeSessionId) {
        activeSessionId = await createNewChatSession(`Deep Research: ${topic.slice(0, 38)}`);
      }

      addChatMessage({
        role: 'user',
        text: `🔬 **Deep Research Brief:** ${topic}`,
        timestamp: Date.now(),
        sessionId: activeSessionId,
      });

      const started = await startDeepResearch(topic, settings.language);
      if (deepResearchCancelledRef.current) return;

      if (started.mode === 'direct' && started.text) {
        addChatMessage({
          role: 'model',
          text: started.text,
          timestamp: Date.now(),
          sessionId: activeSessionId,
        });
        updateChatSessionMeta(activeSessionId, { lastInteractionId: undefined });
        setDeepResearchRunning(false);
        setDeepResearchStatus('');
        return;
      }

      if (!started.interactionId) {
        throw new Error(isIt ? 'Nessun ID ricerca restituito.' : 'No research ID returned.');
      }

      setDeepResearchStatus(isIt ? 'Ricerca fonti e sintesi accademica in corso...' : 'Researching sources & synthesizing brief...');
      startDeepResearchPolling(started.interactionId, activeSessionId, Date.now());
    } catch (err: any) {
      if (!activeSessionId) {
        activeSessionId = await createNewChatSession('Deep Research');
      }
      addChatMessage({
        role: 'model',
        text: `⚠️ Deep Research: ${err?.message || (isIt ? 'Errore avvio ricerca.' : 'Failed to start research.')}`,
        timestamp: Date.now(),
        sessionId: activeSessionId,
      });
      setDeepResearchRunning(false);
      setDeepResearchStatus('');
    }
  };

  const handleStopStream = () => {
    abortControllerRef.current?.abort();
  };

  const handleSend = async (displayInput?: string, overridePrompt?: string) => {
    const textToSend = displayInput || input;
    const promptToSend = overridePrompt || input;

    if ((!textToSend.trim() && attachments.length === 0) || isLoading || sendingRef.current) return;

    const lowerText = textToSend.toLowerCase().trim();
    if (['delete chat', 'clear chat', 'reset chat', 'elimina chat', 'pulisci chat', 'cancella chat', 'resetta chat', 'svuota chat'].includes(lowerText)) {
      const ok = await confirmDialog({
        title: isIt ? 'Svuota Conversazione' : 'Clear Conversation',
        message: isIt ? 'Vuoi cancellare tutti i messaggi di questa chat?' : 'Clear all messages in this conversation?',
        confirmLabel: isIt ? 'Svuota' : 'Clear',
        cancelLabel: t('common.cancel'),
        variant: 'danger',
      });
      if (ok) {
        clearChat();
        setInput('');
        updateDraft('chatInput', '');
      }
      return;
    }

    sendingRef.current = true;
    const controller = new AbortController();
    abortControllerRef.current = controller;

    let activeSessionId = currentChatSessionId;
    const initialPendingVault = [...pendingVaultIds];
    if (!activeSessionId) {
      const title = await generateChatTitle(textToSend || pinnedVaultDocs[0]?.title || 'AI Coach');
      activeSessionId = await createNewChatSession(title);
      if (initialPendingVault.length > 0) {
        updateChatSessionMeta(activeSessionId, { linkedVaultIds: initialPendingVault });
        setPendingVaultIds([]);
      }
    }

    const userMsg: ChatMessage = {
      role: 'user' as const,
      text: textToSend || (isIt ? 'Analizza i documenti allegati.' : 'Analyze the attached documents.'),
      timestamp: Date.now(),
      attachments: attachments.length > 0 ? [...attachments] : undefined,
      sessionId: activeSessionId
    };

    addChatMessage(userMsg);

    if (!displayInput) {
      setInput('');
      updateDraft('chatInput', '');
      if (textareaRef.current) textareaRef.current.style.height = 'auto';
    }
    setAttachments([]);
    setIsLoading(true);
    setStreamingSessionId(activeSessionId);
    setStreamingText('');

    let latestStreamed = '';

    try {
      // Only send pinned Vault PDFs when starting a new / reset interaction (previousInteractionId already holds them server-side!)
      const hasStatefulChain = Boolean(activeSession?.lastInteractionId);
      const docsToResolve = hasStatefulChain
        ? []
        : activeSession
          ? vaultDocuments.filter(d => (activeSession.linkedVaultIds || []).includes(d.id))
          : vaultDocuments.filter(d => initialPendingVault.includes(d.id));

      const vaultFiles: { uri?: string; base64?: string; mimeType: string; fileName?: string }[] = [];
      for (const doc of docsToResolve) {
        try {
          const resolved = await resolveVaultDocumentForAI(doc, updateVaultDocument);
          if (resolved.fileUri) {
            vaultFiles.push({
              uri: resolved.fileUri.uri,
              mimeType: resolved.fileUri.mimeType,
              fileName: doc.fileName,
            });
          } else if (resolved.inlineFile) {
            vaultFiles.push({
              base64: resolved.inlineFile.data,
              mimeType: resolved.inlineFile.mimeType,
              fileName: doc.fileName,
            });
          }
        } catch (err: any) {
          showToast(err?.message || `Vault error: ${doc.title}`, 'warning');
        }
      }

      const historyContext = chatHistory.slice(-10).map(m => ({
        role: m.role,
        text: m.text,
        attachments: m.attachments
      }));

      const response = await getCoachResponseStream(
        historyContext,
        promptToSend || userMsg.text,
        { tasks, tests, projects, sessions, quizAttempts, dna: stats.dna, decksSummary },
        userMsg.attachments,
        settings.language,
        (chunkedText) => {
          latestStreamed = chunkedText;
          setStreamingText(chunkedText);
        },
        {
          previousInteractionId: activeSession?.lastInteractionId,
          vaultFiles: vaultFiles.length > 0 ? vaultFiles : undefined,
          signal: controller.signal,
        }
      );

      if (response.interactionId && activeSessionId) {
        updateChatSessionMeta(activeSessionId, { lastInteractionId: response.interactionId });
      }

      addChatMessage({
        role: 'model',
        text: response.text || (isIt ? 'Non ho ricevuto una risposta.' : "I didn't catch that."),
        timestamp: Date.now(),
        attachments: response.attachments,
        sessionId: activeSessionId
      });
    } catch (e: any) {
      if (e?.name === 'AbortError') {
        if (latestStreamed.trim()) {
          addChatMessage({
            role: 'model',
            text: `${latestStreamed}\n\n_${isIt ? '(generazione interrotta)' : '(generation stopped)'}_`,
            timestamp: Date.now(),
            sessionId: activeSessionId
          });
        }
      } else {
        addChatMessage({
          role: 'model',
          text: e?.message ? `⚠️ ${e.message}` : '⚠️ Connection error. Please try again later.',
          timestamp: Date.now(),
          sessionId: activeSessionId
        });
      }
    } finally {
      setStreamingText('');
      setStreamingSessionId(null);
      setIsLoading(false);
      sendingRef.current = false;
      abortControllerRef.current = null;
    }
  };

  const handleExportMarkdown = () => {
    setShowExportMenu(false);
    if (chatHistory.length === 0) return;
    const title = activeSession?.title || 'MindFlow AI Coach';
    const mdLines = [
      `# ${title}`,
      `_Exported from MindFlow on ${new Date().toLocaleString(isIt ? 'it-IT' : 'en-US')}_`,
      '',
    ];
    chatHistory.forEach(msg => {
      const roleLabel = msg.role === 'user' ? (isIt ? 'Tu' : 'You') : 'MindFlow AI Coach';
      const clean = msg.role === 'model' ? extractCoachActions(msg.text).cleanText : msg.text;
      mdLines.push(`## ${roleLabel}`);
      mdLines.push(clean);
      mdLines.push('');
    });
    const blob = new Blob(['\uFEFF' + mdLines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 40) || 'chat'}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(isIt ? 'Chat esportata in Markdown (.md)!' : 'Chat exported as Markdown (.md)!', 'success');
  };

  const handleExportPDF = () => {
    setShowExportMenu(false);
    if (chatHistory.length === 0) return;
    const title = activeSession?.title || 'MindFlow AI Coach';
    const win = window.open('', '_blank', 'width=860,height=720');
    if (!win) {
      showToast(isIt ? 'Consenti i popup per esportare in PDF.' : 'Allow popups to print/export PDF.', 'warning');
      return;
    }
    const formatMarkdownToSafeHtml = (raw: string) => {
      let html = escapeHtml(raw);
      html = html.replace(/```[a-zA-Z0-9_-]*\n([\s\S]*?)```/g, '<pre style="background:#f1f5f9;border:1px solid #e2e8f0;border-radius:8px;padding:10px;overflow-x:auto;font-family:ui-monospace,monospace;font-size:12px;margin:8px 0;"><code>$1</code></pre>');
      html = html.replace(/^###\s+(.+)$/gm, '<h4 style="margin:10px 0 4px;font-size:14px;font-weight:700;">$1</h4>');
      html = html.replace(/^##\s+(.+)$/gm, '<h3 style="margin:12px 0 6px;font-size:15px;font-weight:700;">$1</h3>');
      html = html.replace(/^#\s+(.+)$/gm, '<h2 style="margin:14px 0 6px;font-size:17px;font-weight:700;">$1</h2>');
      html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      html = html.replace(/`([^`]+)`/g, '<code style="background:#f1f5f9;padding:1px 4px;border-radius:4px;font-family:ui-monospace,monospace;font-size:12px;">$1</code>');
      html = html.replace(/\n/g, '<br/>');
      return html;
    };

    const bodyHtml = chatHistory.map(msg => {
      const isUser = msg.role === 'user';
      const clean = isUser ? msg.text : extractCoachActions(msg.text).cleanText;
      return `
        <div style="margin-bottom:18px;padding:14px 16px;border-radius:12px;border:1px solid ${isUser ? '#d4d4d8' : '#c4b5fd'};background:${isUser ? '#f8fafc' : '#faf5ff'};page-break-inside:avoid;">
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:${isUser ? '#475569' : '#6d28d9'};margin-bottom:6px;">
            ${isUser ? (isIt ? 'Tu' : 'You') : 'MindFlow AI Coach'}
          </div>
          <div style="font-size:13px;line-height:1.65;color:#18181b;">${formatMarkdownToSafeHtml(clean)}</div>
        </div>`;
    }).join('');

    win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
      <style>body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:760px;margin:32px auto;padding:0 20px;color:#18181b;}h1{margin:0 0 4px;font-size:22px;}p.meta{margin:0 0 24px;color:#64748b;font-size:12px;}@media print{body{margin:0;}}</style>
      </head><body><h1>${escapeHtml(title)}</h1><p class="meta">MindFlow AI Coach · ${new Date().toLocaleString(isIt ? 'it-IT' : 'en-US')}</p>${bodyHtml}</body></html>`);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 250);
  };

  const handleDeleteSession = async (id: string, title: string) => {
    const ok = await confirmDialog({
      title: isIt ? 'Elimina Conversazione' : 'Delete Conversation',
      message: isIt ? `Vuoi eliminare "${title}"?` : `Delete "${title}"?`,
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      variant: 'danger',
    });
    if (ok) deleteChatSession(id);
  };

  const triggerMode = (mode: string) => {
    let text = '';
    if (mode === 'feynman') text = t('chat.prompts.feynman');
    else if (mode === 'schema') text = t('chat.prompts.schema');
    else if (mode === 'actionPlan') text = t('chat.prompts.actionPlan');
    else if (mode === 'quiz') {
      text = isIt
        ? "Interrogami su questo argomento. Genera tutte le domande necessarie a coprire l'intero programma/argomento senza limitarti a 20 o altri numeri prefissati: "
        : 'Quiz me on this topic. Generate all necessary questions to cover every key concept and detail without restricting to 20 or fixed limits: ';
    }

    setInput(text);
    textareaRef.current?.focus();
  };

  const startRename = (id: string, currentTitle: string) => {
    setEditingSessionId(id);
    setEditTitle(currentTitle);
  };

  const finishRename = (id: string) => {
    if (editTitle.trim()) {
      renameChatSession(id, editTitle);
    }
    setEditingSessionId(null);
  };

  return (
    <div className={`flex bg-[var(--bg-main)] overflow-hidden relative w-full ${isFocusSessionActive ? 'h-[calc(100dvh-9rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] md:h-[calc(100vh-5.5rem)]' : 'h-[calc(100dvh-5.25rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] md:h-screen'}`}>
      <VaultPickerModal
        open={showVaultPicker}
        onClose={() => setShowVaultPicker(false)}
        selectedIds={pinnedVaultIds}
        multiSelect
        onConfirm={handleVaultPickerConfirm}
      />

      {/* MOBILE DRAWER BACKDROP */}
      {isSidebarOpen && (
        <div
          onClick={() => setIsSidebarOpen(false)}
          className="md:hidden fixed inset-0 z-40 bg-black/60 backdrop-blur-sm animate-fade-in"
        />
      )}

      {/* SESSIONS SIDEBAR */}
      <div
        className={`border-r border-[var(--border)] bg-[var(--bg-card)] flex flex-col transition-all duration-300 ease-in-out fixed md:relative inset-y-0 left-0 z-50 md:z-auto pt-[env(safe-area-inset-top)] md:pt-0 pb-[env(safe-area-inset-bottom)] md:pb-0 ${isSidebarOpen ? 'w-72 max-w-[82vw] md:w-64 translate-x-0 opacity-100 shadow-2xl md:shadow-none' : '-translate-x-full md:translate-x-0 md:w-0 opacity-0 pointer-events-none md:pointer-events-auto overflow-hidden'}`}
      >
        <div className="p-4 border-b border-[var(--border)] flex justify-between items-center">
          <span className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider pl-1">Chats</span>
          <div className="flex items-center gap-1">
            <button
              onClick={() => {
                createNewChatSession(t('chat.newChat'));
                if (window.innerWidth < 768) setIsSidebarOpen(false);
              }}
              className="p-1.5 text-[var(--text-muted)] hover:text-violet-500 hover:bg-[var(--bg-input)] rounded-lg transition-colors"
              title={t('chat.newChat')}
            >
              <MessageSquarePlus size={18} />
            </button>
            <button onClick={() => setIsSidebarOpen(false)} className="md:hidden p-1.5 text-[var(--text-muted)] hover:text-[var(--text-main)] rounded-lg">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto custom-scrollbar p-2 space-y-0.5">
          {chatSessions.length === 0 && (
            <p className="text-xs text-[var(--text-muted)] italic text-center py-6 px-2 opacity-70">
              {t('chat.noChats')}
            </p>
          )}
          {chatSessions.map(session => (
            <div
              key={session.id}
              onClick={() => {
                selectChatSession(session.id);
                if (window.innerWidth < 768) setIsSidebarOpen(false);
              }}
              className={`group flex items-center justify-between px-3 py-2.5 rounded-lg cursor-pointer transition-all ${currentChatSessionId === session.id ? 'bg-[var(--bg-input)] text-[var(--text-main)]' : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-main)]'}`}
            >
              <div className="flex items-center gap-2 overflow-hidden w-full">
                {editingSessionId === session.id ? (
                  <input
                    autoFocus
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && finishRename(session.id)}
                    onBlur={() => finishRename(session.id)}
                    onClick={(e) => e.stopPropagation()}
                    className="bg-[var(--bg-main)] text-xs px-2 py-1 rounded border border-violet-500 outline-none w-full"
                  />
                ) : (
                  <span className="text-sm font-medium flex-1 min-w-0 flex items-center gap-1.5 overflow-hidden">
                    <span className="truncate min-w-0">{session.title}</span>
                    {session.linkedVaultIds && session.linkedVaultIds.length > 0 && (
                      <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0">
                        📎{session.linkedVaultIds.length}
                      </span>
                    )}
                  </span>
                )}

                {!editingSessionId && (
                  <div className="flex items-center gap-1 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity shrink-0">
                    <button onClick={(e) => { e.stopPropagation(); startRename(session.id, session.title); }} className="p-1 hover:bg-[var(--bg-card)] rounded text-[var(--text-muted)] hover:text-[var(--text-main)]">
                      <Edit2 size={12} />
                    </button>
                    <button onClick={(e) => { e.stopPropagation(); handleDeleteSession(session.id, session.title); }} className="p-1 hover:bg-rose-500/10 rounded text-[var(--text-muted)] hover:text-rose-500">
                      <Trash2 size={12} />
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* MAIN CHAT AREA */}
      <div className="flex-1 flex flex-col h-full relative min-w-0 w-full">
        {/* HEADER */}
        <div className="px-3 sm:px-4 py-2.5 sm:py-3 border-b border-[var(--border)] bg-[var(--bg-main)] flex justify-between items-center gap-2 z-20">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <button
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              className="p-2 -ml-1 text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-input)] rounded-lg transition-colors shrink-0"
              aria-label="Toggle chats"
            >
              <PanelLeft size={20} />
            </button>
            <div className="flex flex-col justify-center min-w-0 flex-1">
              <h1 className="text-sm font-bold text-[var(--text-main)] flex items-center gap-2 min-w-0 overflow-hidden">
                <span className="truncate min-w-0">{activeSession?.title || 'AI Coach'}</span>
                {activeSession?.lastInteractionId && (
                  <span className="hidden lg:inline-flex items-center gap-1 text-[9px] font-mono px-1.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                    Stateful
                  </span>
                )}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 relative">
            {/* Export Chat Dropdown */}
            {chatHistory.length > 0 && (
              <div className="relative">
                <button
                  onClick={() => setShowExportMenu(v => !v)}
                  className="p-2 sm:px-2.5 sm:py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)] text-xs flex items-center gap-1.5 transition-colors"
                  title={isIt ? 'Esporta conversazione' : 'Export conversation'}
                >
                  <Download size={14} />
                  <span className="hidden lg:inline">{isIt ? 'Esporta' : 'Export'}</span>
                </button>
                {showExportMenu && (
                  <>
                    <div className="fixed inset-0 z-20" onClick={() => setShowExportMenu(false)} />
                    <div className="absolute right-0 mt-1.5 w-44 bg-[var(--bg-card)] border border-[var(--border)] rounded-xl shadow-xl py-1 z-30 animate-scale-in">
                      <button
                        onClick={handleExportMarkdown}
                        className="w-full px-3 py-2 text-left text-xs text-[var(--text-main)] hover:bg-[var(--bg-hover)] flex items-center gap-2"
                      >
                        <FileText size={13} className="text-violet-400" />
                        Markdown (.md)
                      </button>
                      <button
                        onClick={handleExportPDF}
                        className="w-full px-3 py-2 text-left text-xs text-[var(--text-main)] hover:bg-[var(--bg-hover)] flex items-center gap-2"
                      >
                        <Printer size={13} className="text-emerald-400" />
                        {isIt ? 'Stampa / PDF' : 'Print / PDF'}
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            <button
              onClick={toggleFocusSession}
              className={`flex items-center justify-center gap-1.5 p-2 sm:px-3 sm:py-1.5 rounded-xl text-xs font-medium transition-all border shadow-sm ${
                isFocusSessionActive
                  ? 'bg-violet-500/20 text-violet-700 dark:text-violet-300 border-violet-500/40'
                  : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border)] hover:text-[var(--text-main)]'
              }`}
              title="Ctrl+Shift+F / Esc"
            >
              <Focus size={15} className={isFocusSessionActive ? 'text-violet-400 animate-pulse' : ''} />
              <span className="hidden sm:inline">{isFocusSessionActive ? t('focus.exit') : t('nav.focusSession')}</span>
            </button>
            <button
              onClick={() => setTimerVisibility(!timer.isVisible)}
              className={`flex items-center justify-center gap-1.5 p-2 sm:px-3 sm:py-1.5 rounded-xl text-xs sm:text-sm font-mono transition-all border shadow-sm ${
                !timer.isActive
                  ? 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border)]'
                  : timer.mode === 'shortBreak'
                  ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30 animate-pulse'
                  : timer.mode === 'longBreak'
                  ? 'bg-blue-500/10 text-blue-500 border-blue-500/30 animate-pulse'
                  : 'bg-violet-500/10 text-violet-500 border-violet-500/30 animate-pulse'
              }`}
            >
              <Timer size={15} />
              <span className={timer.isActive ? 'inline' : 'hidden sm:inline'}>
                {timer.isActive
                  ? `${Math.floor(timer.timeLeft / 60)}:${(timer.timeLeft % 60).toString().padStart(2, '0')}`
                  : t('nav.timer')}
              </span>
            </button>
          </div>
        </div>

        {/* PINNED KNOWLEDGE VAULT CONTEXT BAR (FIXES TURN 2+ PDF AMNESIA) */}
        {pinnedVaultDocs.length > 0 && (
          <div className="px-3 sm:px-4 py-2 border-b border-[var(--border)] bg-amber-500/5 flex items-center gap-2 overflow-x-auto no-scrollbar">
            <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1 shrink-0">
              <FolderArchive size={12} /> {isIt ? 'Contesto Attivo:' : 'Active Context:'}
            </span>
            {pinnedVaultDocs.map(doc => (
              <span
                key={doc.id}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--bg-card)] border border-amber-500/30 text-[11px] text-[var(--text-main)] shrink-0"
              >
                {getAttachmentIcon(doc.mimeType)}
                <span className="max-w-[150px] truncate font-medium">{doc.title}</span>
                <button
                  onClick={() => unpinVaultDoc(doc.id)}
                  className="text-[var(--text-muted)] hover:text-rose-400"
                  aria-label="Remove document"
                >
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        )}

        {/* DEEP RESEARCH PROGRESS BANNER */}
        {deepResearchRunning && (
          <div className="px-4 py-2.5 border-b border-indigo-500/25 bg-indigo-500/10 flex items-center justify-between gap-3 animate-fade-in">
            <div className="flex items-center gap-2.5 text-xs text-indigo-300 min-w-0">
              <Loader2 size={15} className="animate-spin shrink-0 text-indigo-400" />
              <span className="truncate font-medium">{deepResearchStatus}</span>
            </div>
            <button
              onClick={handleCancelDeepResearch}
              className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-400 text-[11px] font-bold shrink-0"
            >
              {isIt ? 'Annulla' : 'Cancel'}
            </button>
          </div>
        )}

        {/* MESSAGES */}
        <div
          ref={scrollContainerRef}
          className={`flex-1 overflow-y-auto px-3 sm:px-4 md:px-12 space-y-4 sm:space-y-6 pb-4 pt-3 sm:pt-4 relative transition-opacity duration-300 ${isContentReady ? 'opacity-100' : 'opacity-0'}`}
          onScroll={handleScroll}
        >
          {chatHistory.length === 0 && (
            <div className="flex flex-col items-center justify-center min-h-[55vh] py-8 animate-scale-in">
              <Hexagon size={56} className="text-[var(--text-muted)] opacity-30 mb-3 stroke-1" />
              <p className="text-[var(--text-muted)] opacity-60 font-mono text-xs sm:text-sm text-center px-4 mb-6">
                {t('chat.emptyState')}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 max-w-2xl px-2">
                {smartStarters.map(chip => (
                  <button
                    key={chip.id}
                    type="button"
                    disabled={isLoading}
                    onClick={() => {
                      if (chip.autoSend) {
                        handleSend(chip.label, chip.prompt);
                      } else {
                        setInput(chip.prompt);
                        textareaRef.current?.focus();
                      }
                    }}
                    className="flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border)] hover:border-violet-500/45 text-xs font-medium text-[var(--text-main)] shadow-sm transition-all"
                  >
                    {chip.icon === 'calendar' && <Calendar size={13} className="text-violet-500 shrink-0" />}
                    {chip.icon === 'recover' && <RefreshCw size={13} className="text-amber-500 shrink-0" />}
                    {chip.icon === 'weak' && <Target size={13} className="text-rose-500 shrink-0" />}
                    <span>{chip.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {chatHistory.map((msg, idx) => (
            <MessageBubble
              key={idx}
              msg={msg}
              copyLabel={t('chat.copy')}
              copiedLabel={t('chat.copied')}
              preparingLabel={t('chat.actions.preparing')}
              toFlashcardsLabel={t('chat.toFlashcards')}
              generatingFlashcardsLabel={t('chat.generatingFlashcards')}
              onCreateFlashcards={handleTurnMessageIntoFlashcards}
            />
          ))}

          {isFetchingTranscript && (
            <div className="flex justify-start animate-fade-in">
              <div className="flex gap-3 max-w-[80%]">
                <div className="w-8 h-8 rounded-xl bg-red-600/10 text-red-500 border border-red-500/20 flex items-center justify-center">
                  <Youtube size={16} />
                </div>
                <div className="p-4 bg-[var(--bg-card)] border border-[var(--border)] rounded-2xl rounded-tl-none flex items-center gap-3">
                  <Loader2 size={16} className="animate-spin text-red-500" />
                  <span className="text-xs font-mono text-[var(--text-muted)]">{t('chat.downloading')}</span>
                </div>
              </div>
            </div>
          )}

          {isLoading && !isFetchingTranscript && (!streamingSessionId || streamingSessionId === currentChatSessionId) && (
            streamingText ? (
              <MessageBubble
                msg={{
                  role: 'model',
                  text: streamingText,
                  timestamp: Date.now(),
                }}
                copyLabel={t('chat.copy')}
                copiedLabel={t('chat.copied')}
                preparingLabel={t('chat.actions.preparing')}
                toFlashcardsLabel={t('chat.toFlashcards')}
                generatingFlashcardsLabel={t('chat.generatingFlashcards')}
                isStreamingMessage
              />
            ) : (
              <div className="flex justify-start animate-pulse">
                <div className="flex gap-3 max-w-[80%]">
                  <div className="w-8 h-8 rounded-xl bg-[var(--bg-input)] text-[var(--text-muted)] border border-[var(--border)] flex items-center justify-center">
                    <Bot size={16} />
                  </div>
                  <div className="p-4 bg-[var(--bg-card)] border border-[var(--border)] rounded-2xl rounded-tl-none flex items-center gap-2">
                    <div className="w-1.5 h-1.5 bg-violet-500 rounded-full animate-bounce" />
                    <div className="w-1.5 h-1.5 bg-violet-500 rounded-full animate-bounce delay-75" />
                    <div className="w-1.5 h-1.5 bg-violet-500 rounded-full animate-bounce delay-150" />
                  </div>
                </div>
              </div>
            )
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* INPUT AREA */}
        <div className="p-2.5 sm:p-4 md:p-6 bg-[var(--bg-main)] border-t border-[var(--border)] relative">
          {showScrollButton && (
            <button
              onClick={() => scrollToBottom()}
              className="absolute -top-14 right-6 md:right-12 p-2.5 bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-input)] rounded-lg shadow-sm transition-all z-30 flex items-center justify-center"
            >
              <ArrowDown size={18} />
            </button>
          )}

          <div className="max-w-4xl mx-auto">
            {/* Compact, uncluttered quick modes (4 pills instead of 8!) */}
            <div className="flex flex-wrap items-center gap-2 mb-2.5 px-0.5">
              <button
                type="button"
                onClick={() => triggerMode('actionPlan')}
                className="flex items-center gap-1.5 text-xs bg-violet-500/10 border border-violet-500/30 px-3 py-1.5 rounded-full text-violet-500 hover:bg-violet-500 hover:text-white transition-colors whitespace-nowrap font-semibold"
              >
                <Wand2 size={12} /> {t('chat.modes.actionPlan')}
              </button>
              <button
                type="button"
                onClick={() => setShowVaultPicker(true)}
                className="flex items-center gap-1.5 text-xs bg-amber-500/10 border border-amber-500/30 px-3 py-1.5 rounded-full text-amber-500 hover:bg-amber-500 hover:text-white transition-colors whitespace-nowrap font-semibold"
              >
                <FolderArchive size={12} /> Vault{pinnedVaultDocs.length > 0 ? ` (${pinnedVaultDocs.length})` : ''}
              </button>
              <button
                type="button"
                onClick={() => setShowDeepResearchInput(true)}
                className="flex items-center gap-1.5 text-xs bg-indigo-500/10 border border-indigo-500/30 px-3 py-1.5 rounded-full text-indigo-500 hover:bg-indigo-500 hover:text-white transition-colors whitespace-nowrap font-semibold"
              >
                <Microscope size={12} /> Deep Research
              </button>

              <div className="relative" ref={toolsMenuRef}>
                <button
                  type="button"
                  onClick={() => setShowToolsMenu(v => !v)}
                  className={`flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full border transition-colors whitespace-nowrap font-medium ${
                    showToolsMenu
                      ? 'bg-[var(--bg-card)] border-violet-500/50 text-[var(--text-main)]'
                      : 'bg-[var(--bg-card)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)] hover:border-violet-500/40'
                  }`}
                >
                  <Sparkles size={12} className="text-violet-400" />
                  <span>{isIt ? 'Strumenti' : 'Tools'}</span>
                  <ChevronDown size={12} className={`transition-transform ${showToolsMenu ? 'rotate-180' : ''}`} />
                </button>

                {showToolsMenu && (
                  <div className="absolute bottom-full left-0 mb-2 w-52 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)] shadow-xl p-1.5 space-y-0.5 z-40 animate-fade-in">
                    <button
                      type="button"
                      onClick={() => { setShowToolsMenu(false); triggerMode('feynman'); }}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs text-[var(--text-main)] hover:bg-[var(--bg-input)] text-left"
                    >
                      <BookOpen size={13} className="text-violet-400 shrink-0" /> {t('chat.modes.feynman')}
                    </button>
                    <button
                      type="button"
                      onClick={() => { setShowToolsMenu(false); triggerMode('schema'); }}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs text-[var(--text-main)] hover:bg-[var(--bg-input)] text-left"
                    >
                      <Network size={13} className="text-emerald-400 shrink-0" /> {t('chat.modes.schema')}
                    </button>
                    <button
                      type="button"
                      onClick={() => { setShowToolsMenu(false); triggerMode('quiz'); }}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs text-[var(--text-main)] hover:bg-[var(--bg-input)] text-left"
                    >
                      <FileQuestion size={13} className="text-amber-400 shrink-0" /> {t('chat.modes.quiz')}
                    </button>
                    <button
                      type="button"
                      onClick={() => { setShowToolsMenu(false); setShowYoutubeInput(true); }}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs text-[var(--text-main)] hover:bg-[var(--bg-input)] text-left"
                    >
                      <Youtube size={13} className="text-red-500 shrink-0" /> {t('chat.modes.videoAnalysis')}
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="relative bg-[var(--bg-input)] border border-[var(--border)] rounded-xl transition-all shadow-inner focus-within:ring-1 focus-within:ring-violet-500/20 focus-within:border-violet-500/50">
              {showYoutubeInput && (
                <div className="absolute inset-0 bg-[var(--bg-card)] rounded-xl z-20 flex items-center p-2 gap-2 animate-fade-in border border-red-500/30">
                  <input
                    ref={youtubeInputRef}
                    value={youtubeUrl}
                    onChange={(e) => setYoutubeUrl(e.target.value)}
                    placeholder={t('chat.youtubePlaceholder')}
                    className="flex-1 bg-transparent border-none focus:outline-none text-sm text-[var(--text-main)] px-2"
                    onKeyDown={(e) => e.key === 'Enter' && handleYoutubeSubmit()}
                  />
                  <button onClick={handleYoutubeSubmit} className="text-xs bg-red-600 hover:bg-red-700 text-white px-3 py-1.5 rounded-lg font-bold transition-colors">{t('chat.analyze')}</button>
                  <button onClick={() => setShowYoutubeInput(false)} className="p-2 text-[var(--text-muted)] hover:text-[var(--text-main)]"><X size={16} /></button>
                </div>
              )}

              {showDeepResearchInput && (
                <div className="absolute inset-0 bg-[var(--bg-card)] rounded-xl z-20 flex items-center p-2 gap-2 animate-fade-in border border-indigo-500/40">
                  <Microscope size={16} className="text-indigo-400 shrink-0 ml-1" />
                  <input
                    ref={deepResearchInputRef}
                    value={deepResearchTopic}
                    onChange={(e) => setDeepResearchTopic(e.target.value)}
                    placeholder={isIt ? 'Argomento per Deep Research Study Brief (es. Meccanismi epigenetici)...' : 'Topic for Deep Research Study Brief...'}
                    className="flex-1 bg-transparent border-none focus:outline-none text-sm text-[var(--text-main)]"
                    onKeyDown={(e) => e.key === 'Enter' && handleDeepResearchSubmit()}
                  />
                  <button
                    onClick={handleDeepResearchSubmit}
                    disabled={!deepResearchTopic.trim() || deepResearchRunning}
                    className="text-xs bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white px-3 py-1.5 rounded-lg font-bold transition-colors"
                  >
                    {isIt ? 'Avvia' : 'Start'}
                  </button>
                  <button onClick={() => setShowDeepResearchInput(false)} className="p-2 text-[var(--text-muted)] hover:text-[var(--text-main)]"><X size={16} /></button>
                </div>
              )}

              {attachments.length > 0 && (
                <div className="flex gap-2 p-3 border-b border-[var(--border)] bg-[var(--bg-card)] rounded-t-xl overflow-x-auto">
                  {attachments.map((att, i) => (
                    <div key={i} className="bg-[var(--bg-main)] p-1.5 px-3 rounded-lg border border-[var(--border)] flex items-center gap-2 shadow-sm shrink-0">
                      {getAttachmentIcon(att.mimeType)}
                      <span className="text-xs text-[var(--text-main)] truncate max-w-[120px]">{att.fileName}</span>
                      <button onClick={() => removeAttachment(i)} className="text-rose-500 hover:text-rose-400"><X size={12} /></button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-end p-2 gap-1.5 sm:gap-2">
                <input type="file" ref={fileInputRef} onChange={handleFileSelect} className="hidden" multiple />
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="h-11 w-10 sm:w-11 text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)] rounded-xl transition-colors flex items-center justify-center shrink-0 mb-0.5"
                  title={isIt ? 'Allega file (PDF salvati automaticamente nel Vault)' : 'Attach file (PDFs auto-saved to Vault)'}
                >
                  <Paperclip size={19} />
                </button>
                <VoiceMicButton
                  onTranscript={(spoken) => setInput(prev => prev ? `${prev.trimEnd()} ${spoken}` : spoken)}
                  className="h-11 w-10 sm:w-11 rounded-xl shrink-0 mb-0.5"
                  size={19}
                />
                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); } }}
                  placeholder={t('chat.placeholder')}
                  className="flex-1 bg-transparent border-none focus:ring-0 outline-none text-[var(--text-main)] placeholder-[var(--text-muted)] font-sans text-sm resize-none max-h-[200px] overflow-y-auto py-3 leading-6"
                  style={{ minHeight: '44px' }}
                />
                {isLoading ? (
                  <button
                    onClick={handleStopStream}
                    className="h-11 w-11 bg-rose-600 hover:bg-rose-500 text-white rounded-xl transition-all flex items-center justify-center shrink-0 mb-0.5"
                    title={isIt ? 'Ferma generazione' : 'Stop generation'}
                  >
                    <Square size={16} className="fill-current" />
                  </button>
                ) : (
                  <button
                    onClick={() => handleSend()}
                    disabled={!input.trim() && attachments.length === 0}
                    className="h-11 w-11 bg-[var(--text-main)] text-[var(--bg-main)] hover:opacity-90 rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center shrink-0 mb-0.5"
                  >
                    <Send size={20} />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Chat;
