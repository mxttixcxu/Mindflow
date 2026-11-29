
import React, { useState, useRef, useEffect, useCallback, useLayoutEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { getCoachResponseStream, generateChatTitle, generateFlashcards } from '../services/geminiService';
import { analyzeYoutubeVideo, extractVideoId } from '../services/youtubeService';
import { useStudy, useTimer, generateId, getLocalDate } from '../context/StudyContext';
import { useUI } from '../context/UIContext';
import { Send, Bot, User, Hexagon, BookOpen, Paperclip, X, FileText, Image as ImageIcon, Network, AlertCircle, Code, Copy, Check, Youtube, Loader2, MessageSquarePlus, Trash2, Edit2, PanelLeft, Timer, ArrowDown, FileSearch, FileQuestion, Focus, Wand2, Sparkles, Layers } from 'lucide-react';
import { Attachment, ChatMessage, FlashcardDeck } from '../types';
import RichText from '../components/RichText';
import CoachActionCard from '../components/CoachActionCard';
import VoiceMicButton from '../components/VoiceMicButton';
import { extractCoachActions } from '../utils/coachActions';
import { createFlashcard } from '../utils/sm2';

// Helper function for attachments
const getAttachmentIcon = (mimeType: string) => {
    if (mimeType.startsWith('image/')) return <ImageIcon size={14} className="text-violet-500"/>;
    if (mimeType.includes('pdf')) return <FileText size={14} className="text-rose-500"/>;
    if (mimeType.includes('text') || mimeType.includes('json') || mimeType.includes('javascript')) return <Code size={14} className="text-emerald-500"/>;
    return <FileText size={14} className="text-blue-500"/>;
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

    const parsed = msg.role === 'model' ? extractCoachActions(msg.text) : null;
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

    // Check for explicit error states from API
    if (msg.text.includes('Quota Exceeded') || msg.text.includes('System Overload')) {
        return (
            <div className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'} animate-fade-in`}>
                <div className="flex items-center gap-2 text-amber-500 bg-amber-500/10 p-3 rounded-lg border border-amber-500/20 max-w-[85%]">
                    <AlertCircle size={18} />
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

const Chat = () => {
  const { 
      currentChatHistory: chatHistory, 
      chatSessions, 
      currentChatSessionId,
      createNewChatSession,
      selectChatSession,
      deleteChatSession,
      renameChatSession,
      addChatMessage, 
      addDeck,
      tasks, tests, projects, stats, t, drafts, updateDraft, settings, clearChat,
      isFocusSessionActive, toggleFocusSession
  } = useStudy();

  const { timer, setTimerVisibility } = useTimer();
  const { showToast } = useUI();
  const navigate = useNavigate();

  const handleTurnMessageIntoFlashcards = async (messageText: string) => {
      try {
          const cards = await generateFlashcards([], settings.language, messageText.slice(0, 12000));
          if (!cards || cards.length === 0) {
              showToast(settings.language === 'it' ? 'Impossibile generare flashcard da questo messaggio.' : 'Could not generate flashcards from this message.', 'warning');
              return;
          }
          const sessionTitle = chatSessions.find(s => s.id === currentChatSessionId)?.title || 'AI Coach';
          const today = getLocalDate();
          const deck: FlashcardDeck = {
              id: generateId(),
              title: `${sessionTitle}`,
              subject: 'AI Coach',
              cards: cards.map(c => createFlashcard(generateId(), c.front, c.back, today)),
              createdAt: Date.now(),
              updatedAt: Date.now(),
          };
          addDeck(deck);
          showToast(`${cards.length} ${t('chat.flashcardsCreated')}`, 'success', deck.title);
          navigate('/cards');
      } catch (err: any) {
          showToast(err?.message || 'Errore generazione flashcard.', 'error');
      }
  };

  const [input, setInput] = useState(drafts.chatInput);
  const [isLoading, setIsLoading] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [isFetchingTranscript, setIsFetchingTranscript] = useState(false);
  const [showYoutubeInput, setShowYoutubeInput] = useState(false);
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  
  // Sidebar State with LocalStorage Persistence
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => {
      const saved = localStorage.getItem('mindflow_chat_sidebar');
      return saved !== null ? saved === 'true' : false; // Default closed
  });

  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [showScrollButton, setShowScrollButton] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const youtubeInputRef = useRef<HTMLInputElement>(null);
  
  // Visibility & Loading States for Scroll Logic
  const [isContentReady, setIsContentReady] = useState(false);
  const [initialLoadDone, setInitialLoadDone] = useState(false);

  // Reset states when session changes
  useEffect(() => {
      setInitialLoadDone(false);
      setIsContentReady(false);
  }, [currentChatSessionId]);

  // Persist Sidebar State
  useEffect(() => {
      localStorage.setItem('mindflow_chat_sidebar', String(isSidebarOpen));
  }, [isSidebarOpen]);

  // Auto-resize textarea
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

  // Debounce draft save
  useEffect(() => {
     const timer = setTimeout(() => {
         updateDraft('chatInput', input);
     }, 500);
     return () => clearTimeout(timer);
  }, [input, updateDraft]);

  useEffect(() => {
      if (showYoutubeInput && youtubeInputRef.current) {
          youtubeInputRef.current.focus();
      }
  }, [showYoutubeInput]);

  const scrollToBottom = (behavior: ScrollBehavior = 'smooth') => {
    if (messagesEndRef.current) {
        messagesEndRef.current.scrollIntoView({ behavior });
    }
  };

  // ROBUST SCROLL LOGIC
  useLayoutEffect(() => {
      const container = scrollContainerRef.current;
      if (!container) return;

      if (!initialLoadDone) {
          if (chatHistory.length > 0) {
              container.scrollTop = container.scrollHeight;
              const t = setTimeout(() => {
                  container.scrollTop = container.scrollHeight;
                  setInitialLoadDone(true);
                  setIsContentReady(true);
              }, 120);
              return () => clearTimeout(t);
          } else {
              setIsContentReady(true);
          }
      } else {
          scrollToBottom('smooth');
      }
  }, [chatHistory, initialLoadDone, currentChatSessionId]);

  const handleScroll = () => {
      if (scrollContainerRef.current) {
          const { scrollTop, scrollHeight, clientHeight } = scrollContainerRef.current;
          const isNotBottom = scrollHeight - scrollTop - clientHeight > 200;
          setShowScrollButton(isNotBottom);
      }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const files = Array.from(e.target.files) as File[];
      const promises = files.map(file => new Promise<Attachment>((resolve) => {
          const reader = new FileReader();
          let mimeType = file.type;
          
          if (!mimeType || mimeType === '') {
              mimeType = 'text/plain'; // Fallback
          }

          reader.onload = (event) => {
            if (event.target?.result) {
              const base64String = (event.target.result as string).split(',')[1];
              resolve({
                mimeType: mimeType,
                data: base64String,
                fileName: file.name
              });
            }
          };
          reader.readAsDataURL(file);
      }));

      const results = await Promise.all(promises);
      setAttachments(prev => [...prev, ...results]);
      e.target.value = '';
    }
  };

  const removeAttachment = (index: number) => {
    setAttachments(prev => prev.filter((_, i) => i !== index));
  };

  const handleYoutubeSubmit = async () => {
      const videoId = extractVideoId(youtubeUrl);
      if (!videoId) {
          showToast(settings.language === 'it' ? 'URL YouTube non valido.' : 'Invalid YouTube URL', 'error');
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
      } catch (error: any) {
          if (!activeSessionId) {
              activeSessionId = await createNewChatSession(t('chat.modes.videoAnalysis'));
          }
          addChatMessage({
              role: 'model',
              text: `⚠️ ${error?.message || (settings.language === 'it' ? 'Errore durante l\'analisi del video YouTube.' : 'Error analyzing YouTube video.')}`,
              timestamp: Date.now(),
              sessionId: activeSessionId
          });
      } finally {
          setIsFetchingTranscript(false);
      }
  };

  const handleSend = async (displayInput?: string, overridePrompt?: string) => {
    const textToSend = displayInput || input;
    const promptToSend = overridePrompt || input;

    if ((!textToSend.trim() && attachments.length === 0) || isLoading) return;

    const lowerText = textToSend.toLowerCase().trim();
    if (['delete chat', 'clear chat', 'reset chat', 'elimina chat', 'pulisci chat', 'cancella chat', 'resetta chat', 'svuota chat'].includes(lowerText)) {
        clearChat();
        setInput('');
        updateDraft('chatInput', '');
        return;
    }

    let activeSessionId = currentChatSessionId;
    if (!activeSessionId) {
        const title = await generateChatTitle(textToSend);
        activeSessionId = await createNewChatSession(title);
    }

    const userMsg: ChatMessage = { 
        role: 'user' as const, 
        text: textToSend, 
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
    setStreamingText('');

    try {
      const historyContext = chatHistory.slice(-8).map(m => ({ 
          role: m.role, 
          text: m.text,
          attachments: m.attachments 
      }));
      
      const response = await getCoachResponseStream(
        historyContext, 
        promptToSend,
        { tasks, tests, projects, dna: stats.dna },
        userMsg.attachments,
        settings.language,
        (chunkedText) => {
            setStreamingText(chunkedText);
        }
      );
      
      addChatMessage({ 
        role: 'model', 
        text: response.text || "I didn't catch that.",
        timestamp: Date.now(),
        attachments: response.attachments,
        sessionId: activeSessionId
      });
    } catch (e: any) {
      addChatMessage({ 
        role: 'model', 
        text: e?.message ? `⚠️ ${e.message}` : "⚠️ Connection error. Please try again later.",
        timestamp: Date.now(),
        sessionId: activeSessionId
      });
    } finally {
      setStreamingText('');
      setIsLoading(false);
    }
  };

  const triggerMode = (mode: string) => {
    let text = "";
    if (mode === 'feynman') text = t('chat.prompts.feynman');
    else if (mode === 'schema') text = t('chat.prompts.schema');
    else if (mode === 'actionPlan') text = t('chat.prompts.actionPlan');
    else if (mode === 'quiz') text = settings.language === 'it'
        ? "Interrogami su questo argomento. Genera tutte le domande necessarie a coprire l'intero programma/argomento senza limitarti a 20 o altri numeri prefissati: "
        : "Quiz me on this topic. Generate all necessary questions to cover every key concept and detail without restricting to 20 or fixed limits: ";
    
    setInput(text);
    if (textareaRef.current) {
        textareaRef.current.focus();
    }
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

  const triggerPdfMode = () => {
      if (fileInputRef.current) {
          fileInputRef.current.click();
      }
  };

  return (
    <div className={`flex bg-[var(--bg-main)] overflow-hidden relative w-full ${isFocusSessionActive ? 'h-[calc(100dvh-9rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] md:h-[calc(100vh-5.5rem)]' : 'h-[calc(100dvh-5.25rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] md:h-screen'}`}>
      
      {/* MOBILE DRAWER BACKDROP */}
      {isSidebarOpen && (
        <div
          onClick={() => setIsSidebarOpen(false)}
          className="md:hidden fixed inset-0 z-40 bg-black/60 backdrop-blur-sm animate-fade-in"
        />
      )}

      {/* SESSIONS SIDEBAR (Overlay Drawer on Mobile, Inline Collapsible on Desktop) */}
      <div 
        className={`border-r border-[var(--border)] bg-[var(--bg-card)] flex flex-col transition-all duration-300 ease-in-out fixed md:relative inset-y-0 left-0 z-50 md:z-auto pt-[env(safe-area-inset-top)] md:pt-0 pb-[env(safe-area-inset-bottom)] md:pb-0 ${isSidebarOpen ? 'w-72 max-w-[82vw] md:w-64 translate-x-0 opacity-100 shadow-2xl md:shadow-none' : '-translate-x-full md:translate-x-0 md:w-0 opacity-0 pointer-events-none md:pointer-events-auto overflow-hidden'}`}
      >
         <div className="p-4 border-b border-[var(--border)] flex justify-between items-center">
             <span className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider pl-1">Chats</span>
             <div className="flex items-center gap-1">
               <button onClick={() => { createNewChatSession(t('chat.newChat')); if (window.innerWidth < 768) setIsSidebarOpen(false); }} className="p-1.5 text-[var(--text-muted)] hover:text-violet-500 hover:bg-[var(--bg-input)] rounded-lg transition-colors" title={t('chat.newChat')}>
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
                    onClick={() => { selectChatSession(session.id); if (window.innerWidth < 768) setIsSidebarOpen(false); }}
                    className={`group flex items-center justify-between px-3 py-2.5 rounded-lg cursor-pointer transition-all ${currentChatSessionId === session.id ? 'bg-[var(--bg-input)] text-[var(--text-main)]' : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-main)]'}`}
                 >
                    <div className="flex items-center gap-3 overflow-hidden w-full">
                        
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
                            <span className="text-sm truncate font-medium flex-1">{session.title}</span>
                        )}
                        
                        {!editingSessionId && (
                            <div className="flex items-center gap-1 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity">
                                <button onClick={(e) => { e.stopPropagation(); startRename(session.id, session.title); }} className="p-1 hover:bg-[var(--bg-card)] rounded text-[var(--text-muted)] hover:text-[var(--text-main)]">
                                    <Edit2 size={12}/>
                                </button>
                                <button onClick={(e) => { e.stopPropagation(); deleteChatSession(session.id); }} className="p-1 hover:bg-rose-500/10 rounded text-[var(--text-muted)] hover:text-rose-500">
                                    <Trash2 size={12}/>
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
                <div className="flex flex-col justify-center min-w-0">
                    <h1 className="text-sm font-bold text-[var(--text-main)] truncate">
                        {chatSessions.find(s => s.id === currentChatSessionId)?.title || "AI Coach"}
                    </h1>
                </div>
            </div>
            
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
               <button
                    onClick={toggleFocusSession}
                    className={`flex items-center justify-center gap-1.5 p-2 sm:px-3 sm:py-1.5 rounded-xl text-xs font-medium transition-all border shadow-sm ${
                        isFocusSessionActive
                            ? 'bg-violet-500/20 text-violet-300 border-violet-500/40'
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
                      : t('nav.timer')
                      }
                    </span>
                </button>
            </div>
        </div>

        {/* MESSAGES */}
        <div 
            ref={scrollContainerRef}
            className={`flex-1 overflow-y-auto px-3 sm:px-4 md:px-12 space-y-4 sm:space-y-6 pb-4 pt-3 sm:pt-4 relative transition-opacity duration-300 ${isContentReady ? 'opacity-100' : 'opacity-0'}`}
            onScroll={handleScroll}
        >
            {chatHistory.length === 0 && (
                <div className="flex flex-col items-center justify-center h-[60vh] opacity-30 animate-scale-in">
                    <Hexagon size={64} className="text-[var(--text-muted)] mb-4 stroke-1"/>
                    <p className="text-[var(--text-muted)] font-mono text-sm">{t('chat.emptyState')}</p>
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
                            <Loader2 size={16} className="animate-spin text-red-500"/>
                            <span className="text-xs font-mono text-[var(--text-muted)]">{t('chat.downloading')}</span>
                        </div>
                    </div>
                </div>
            )}

            {isLoading && !isFetchingTranscript && (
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
                            <div className="w-1.5 h-1.5 bg-violet-500 rounded-full animate-bounce"></div>
                            <div className="w-1.5 h-1.5 bg-violet-500 rounded-full animate-bounce delay-75"></div>
                            <div className="w-1.5 h-1.5 bg-violet-500 rounded-full animate-bounce delay-150"></div>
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
                {/* Modes */}
                <div className="flex gap-2 overflow-x-auto no-scrollbar mb-3 px-1">
                    <button onClick={() => triggerMode('actionPlan')} className="flex items-center gap-2 text-xs bg-violet-500/10 border border-violet-500/30 px-3 py-1.5 rounded-full text-violet-400 hover:bg-violet-500 hover:text-white transition-colors whitespace-nowrap font-semibold">
                    <Wand2 size={12} /> {t('chat.modes.actionPlan')}
                    </button>
                    <button onClick={() => triggerMode('feynman')} className="flex items-center gap-2 text-xs bg-[var(--bg-card)] border border-[var(--border)] px-3 py-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:border-violet-500 transition-colors whitespace-nowrap">
                    <BookOpen size={12} className="text-violet-400" /> {t('chat.modes.feynman')}
                    </button>
                    <button onClick={() => triggerMode('schema')} className="flex items-center gap-2 text-xs bg-[var(--bg-card)] border border-[var(--border)] px-3 py-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:border-emerald-500 transition-colors whitespace-nowrap">
                    <Network size={12} className="text-emerald-400" /> {t('chat.modes.schema')}
                    </button>
                    <button onClick={() => triggerMode('quiz')} className="flex items-center gap-2 text-xs bg-[var(--bg-card)] border border-[var(--border)] px-3 py-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:border-amber-500 transition-colors whitespace-nowrap">
                    <FileQuestion size={12} className="text-amber-400" /> {t('chat.modes.quiz')}
                    </button>
                    <button onClick={triggerPdfMode} className="flex items-center gap-2 text-xs bg-[var(--bg-card)] border border-[var(--border)] px-3 py-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:border-blue-500 transition-colors whitespace-nowrap">
                    <FileSearch size={12} className="text-blue-500" /> {t('chat.modes.chatPdf')}
                    </button>
                    <button onClick={() => setShowYoutubeInput(true)} className="flex items-center gap-2 text-xs bg-[var(--bg-card)] border border-[var(--border)] px-3 py-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:border-red-500 transition-colors whitespace-nowrap">
                    <Youtube size={12} className="text-red-500" /> {t('chat.modes.videoAnalysis')}
                    </button>
                </div>

                <div className="relative bg-[var(--bg-input)] border border-[var(--border)] rounded-xl transition-all shadow-inner focus-within:ring-1 focus-within:ring-violet-500/20 focus-within:border-violet-500/50">
                
                {showYoutubeInput && (
                    <div className="absolute inset-0 bg-[var(--bg-card)] rounded-xl z-20 flex items-center p-2 gap-2 animate-fade-in border border-red-500/30">
                        <input 
                            ref={youtubeInputRef}
                            value={youtubeUrl}
                            onChange={(e) => setYoutubeUrl(e.target.value)}
                            placeholder={t('chat.youtubePlaceholder')}
                            className="flex-1 bg-transparent border-none focus:outline-none text-sm text-[var(--text-main)]"
                            onKeyDown={(e) => e.key === 'Enter' && handleYoutubeSubmit()}
                        />
                        <button onClick={handleYoutubeSubmit} className="text-xs bg-red-600 hover:bg-red-700 text-white px-3 py-1.5 rounded-lg font-bold transition-colors">{t('chat.analyze')}</button>
                        <button onClick={() => setShowYoutubeInput(false)} className="p-2 text-[var(--text-muted)] hover:text-[var(--text-main)]"><X size={16} /></button>
                    </div>
                )}

                {attachments.length > 0 && (
                    <div className="flex gap-2 p-3 border-b border-[var(--border)] bg-[var(--bg-card)] rounded-t-xl overflow-x-auto">
                        {attachments.map((att, i) => (
                            <div key={i} className="bg-[var(--bg-main)] p-1.5 px-3 rounded-lg border border-[var(--border)] flex items-center gap-2 shadow-sm shrink-0">
                                {getAttachmentIcon(att.mimeType)}
                                <span className="text-xs text-[var(--text-main)] truncate max-w-[120px]">{att.fileName}</span>
                                <button onClick={() => removeAttachment(i)} className="text-rose-500 hover:text-rose-400"><X size={12}/></button>
                            </div>
                        ))}
                    </div>
                )}

                <div className="flex items-end p-2 gap-1.5 sm:gap-2">
                    <input type="file" ref={fileInputRef} onChange={handleFileSelect} className="hidden" multiple />
                    <button onClick={() => fileInputRef.current?.click()} className="h-11 w-10 sm:w-11 text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)] rounded-xl transition-colors flex items-center justify-center shrink-0 mb-0.5">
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
                    <button 
                        onClick={() => handleSend()}
                        disabled={(!input.trim() && attachments.length === 0) || isLoading}
                        className="h-11 w-11 bg-[var(--text-main)] text-[var(--bg-main)] hover:opacity-90 rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center shrink-0 mb-0.5"
                    >
                        <Send size={20} />
                    </button>
                </div>
                </div>
            </div>
        </div>
      </div>
    </div>
  );
};

export default Chat;
