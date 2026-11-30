import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStudy } from '../context/StudyContext';
import { isCardDue } from '../utils/sm2';
import {
  Search, X, Home, Sparkles, CheckSquare, BookOpen, Calendar, MessageSquare,
  Layers, BarChart3, FolderArchive, Play, Settings, Volume2, ArrowRight, FileText
} from 'lucide-react';

export function openCommandPalette() {
  window.dispatchEvent(new CustomEvent('mindflow-open-palette'));
}

interface PaletteItem {
  id: string;
  group: string;
  label: string;
  subtitle?: string;
  icon: React.ReactNode;
  keywords?: string;
  run: () => void;
}

const CommandPalette: React.FC = () => {
  const navigate = useNavigate();
  const {
    tasks, tests, projects, decks, vaultDocuments, chatSessions,
    selectChatSession, setIsSettingsOpen, setIsSoundMenuOpen, toggleFocusSession,
    settings, t
  } = useStudy();

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(prev => !prev);
      } else if (e.key === 'Escape' && open) {
        e.preventDefault();
        setOpen(false);
      }
    };
    const onOpenEvt = () => setOpen(true);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mindflow-open-palette', onOpenEvt);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mindflow-open-palette', onOpenEvt);
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  const isIt = settings.language === 'it';

  const items = useMemo<PaletteItem[]>(() => {
    const dueTotal = decks.reduce((acc, d) => acc + d.cards.filter(c => isCardDue(c)).length, 0);
    const list: PaletteItem[] = [
      // Quick Actions
      {
        id: 'act-session',
        group: isIt ? 'Azioni Rapide' : 'Quick Actions',
        label: isIt ? 'Avvia Sessione di Studio Attiva' : 'Start Active Study Session',
        subtitle: 'Pomodoro · Feynman · Blurting',
        icon: <Play size={15} className="text-emerald-400" />,
        keywords: 'focus timer pomodoro study sessione',
        run: () => navigate('/session'),
      },
      {
        id: 'act-due-cards',
        group: isIt ? 'Azioni Rapide' : 'Quick Actions',
        label: isIt ? `Ripassa Flashcard in scadenza (${dueTotal})` : `Study Due Flashcards (${dueTotal})`,
        subtitle: 'FSRS-5 Interleaved',
        icon: <Layers size={15} className="text-violet-400" />,
        keywords: 'flashcards anki fsrs ripasso studio',
        run: () => navigate('/cards', { state: { startInterleaved: true } }),
      },
      {
        id: 'act-focus-mode',
        group: isIt ? 'Azioni Rapide' : 'Quick Actions',
        label: isIt ? 'Attiva/Disattiva Focus Mode' : 'Toggle Focus Mode',
        subtitle: '⌘⇧F',
        icon: <Sparkles size={15} className="text-amber-400" />,
        keywords: 'zen distraction free focus',
        run: () => toggleFocusSession(),
      },
      {
        id: 'act-sounds',
        group: isIt ? 'Azioni Rapide' : 'Quick Actions',
        label: isIt ? 'Apri SoundScapes & Rumore Binaurale' : 'Open SoundScapes & Binaural Audio',
        icon: <Volume2 size={15} className="text-cyan-400" />,
        keywords: 'audio rain white noise binaural suoni',
        run: () => setIsSoundMenuOpen(true),
      },
      {
        id: 'act-settings',
        group: isIt ? 'Azioni Rapide' : 'Quick Actions',
        label: t('nav.settings'),
        icon: <Settings size={15} className="text-[var(--text-muted)]" />,
        keywords: 'theme backup sync notifications impostazioni',
        run: () => setIsSettingsOpen(true),
      },
      // Navigation
      {
        id: 'nav-home',
        group: isIt ? 'Navigazione' : 'Navigation',
        label: isIt ? 'Home · Command Center' : 'Home · Command Center',
        icon: <Home size={15} />,
        run: () => navigate('/'),
      },
      {
        id: 'nav-brainstorm',
        group: isIt ? 'Navigazione' : 'Navigation',
        label: t('nav.brainstorm'),
        icon: <Sparkles size={15} />,
        run: () => navigate('/brainstorm'),
      },
      {
        id: 'nav-tasks',
        group: isIt ? 'Navigazione' : 'Navigation',
        label: t('nav.tasks'),
        icon: <CheckSquare size={15} />,
        run: () => navigate('/tasks'),
      },
      {
        id: 'nav-overview',
        group: isIt ? 'Navigazione' : 'Navigation',
        label: t('nav.overview'),
        icon: <BookOpen size={15} />,
        run: () => navigate('/overview'),
      },
      {
        id: 'nav-calendar',
        group: isIt ? 'Navigazione' : 'Navigation',
        label: t('nav.calendar'),
        icon: <Calendar size={15} />,
        run: () => navigate('/calendar'),
      },
      {
        id: 'nav-vault',
        group: isIt ? 'Navigazione' : 'Navigation',
        label: 'Knowledge Vault',
        subtitle: `${vaultDocuments.length} ${isIt ? 'documenti' : 'documents'}`,
        icon: <FolderArchive size={15} />,
        keywords: 'pdf library files documenti vault',
        run: () => navigate('/vault'),
      },
      {
        id: 'nav-cards',
        group: isIt ? 'Navigazione' : 'Navigation',
        label: t('nav.cards'),
        subtitle: isIt ? 'Flashcard · Esame Scritto · Orale AI' : 'Flashcards · Written & Oral Exam',
        icon: <Layers size={15} />,
        run: () => navigate('/cards'),
      },
      {
        id: 'nav-chat',
        group: isIt ? 'Navigazione' : 'Navigation',
        label: t('nav.chat'),
        icon: <MessageSquare size={15} />,
        run: () => navigate('/chat'),
      },
      {
        id: 'nav-stats',
        group: isIt ? 'Navigazione' : 'Navigation',
        label: t('nav.stats'),
        icon: <BarChart3 size={15} />,
        run: () => navigate('/stats'),
      },
    ];

    // Exams
    tests.filter(ex => ex.type !== 'simulation').slice(0, 12).forEach(ex => {
      list.push({
        id: `exam-${ex.id}`,
        group: isIt ? 'Esami' : 'Exams',
        label: ex.title,
        subtitle: [ex.date || (isIt ? 'Data TBD' : 'TBD'), ex.subject].filter(Boolean).join(' · '),
        icon: <BookOpen size={15} className="text-rose-400" />,
        keywords: ex.subject || '',
        run: () => navigate('/overview'),
      });
    });

    // Projects
    projects.filter(p => !p.completed).slice(0, 10).forEach(p => {
      list.push({
        id: `proj-${p.id}`,
        group: isIt ? 'Progetti' : 'Projects',
        label: p.title,
        subtitle: p.deadline || (isIt ? 'Nessuna scadenza' : 'No deadline'),
        icon: <BookOpen size={15} className="text-blue-400" />,
        run: () => navigate('/overview'),
      });
    });

    // Flashcard Decks
    decks.slice(0, 15).forEach(d => {
      const due = d.cards.filter(c => isCardDue(c)).length;
      list.push({
        id: `deck-${d.id}`,
        group: 'Flashcards',
        label: d.title,
        subtitle: `${d.cards.length} card · ${due} ${isIt ? 'oggi' : 'due'}`,
        icon: <Layers size={15} className="text-violet-400" />,
        keywords: d.subject || '',
        run: () => navigate('/cards', { state: { openDeckId: d.id } }),
      });
    });

    // Vault Documents
    vaultDocuments.slice(0, 15).forEach(doc => {
      list.push({
        id: `vault-${doc.id}`,
        group: 'Knowledge Vault',
        label: doc.title,
        subtitle: doc.fileName,
        icon: <FileText size={15} className="text-amber-400" />,
        keywords: doc.subject || '',
        run: () => navigate('/vault'),
      });
    });

    // Active Tasks
    tasks.filter(tk => !tk.completed).slice(0, 15).forEach(tk => {
      list.push({
        id: `task-${tk.id}`,
        group: isIt ? 'Attività' : 'Tasks',
        label: tk.title,
        subtitle: tk.date || '',
        icon: <CheckSquare size={15} className="text-emerald-400" />,
        run: () => navigate('/session', { state: { taskId: tk.id, taskTitle: tk.title, testId: tk.testId } }),
      });
    });

    // Chat Sessions
    chatSessions.slice(0, 8).forEach(cs => {
      list.push({
        id: `chat-${cs.id}`,
        group: 'AI Coach',
        label: cs.title,
        icon: <MessageSquare size={15} className="text-indigo-400" />,
        run: () => {
          selectChatSession(cs.id);
          navigate('/chat');
        },
      });
    });

    return list;
  }, [
    decks, tests, projects, vaultDocuments, tasks, chatSessions,
    isIt, t, navigate, toggleFocusSession, setIsSoundMenuOpen, setIsSettingsOpen, selectChatSession
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 14);
    return items
      .filter(it =>
        it.label.toLowerCase().includes(q) ||
        (it.subtitle || '').toLowerCase().includes(q) ||
        (it.keywords || '').toLowerCase().includes(q) ||
        it.group.toLowerCase().includes(q)
      )
      .slice(0, 20);
  }, [items, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  if (!open) return null;

  const execute = (item?: PaletteItem) => {
    if (!item) return;
    setOpen(false);
    item.run();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx(i => (filtered.length ? (i + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx(i => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      execute(filtered[activeIdx]);
    }
  };

  return (
    <div
      onClick={() => setOpen(false)}
      className="fixed inset-0 z-[205] bg-black/65 backdrop-blur-sm flex items-start justify-center pt-[12vh] px-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="w-full max-w-xl bg-[var(--bg-card)] border border-[var(--border)] rounded-2xl shadow-2xl overflow-hidden animate-scale-in"
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[var(--border)]">
          <Search size={18} className="text-violet-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={isIt ? 'Cerca pagine, esami, mazzi, documenti, attività...' : 'Search pages, exams, decks, documents, tasks...'}
            className="flex-1 bg-transparent text-sm text-[var(--text-main)] placeholder-[var(--text-muted)] outline-none"
          />
          <kbd className="hidden sm:inline-flex px-1.5 py-0.5 text-[10px] font-mono rounded bg-[var(--bg-input)] border border-[var(--border)] text-[var(--text-muted)]">
            ESC
          </kbd>
          <button
            onClick={() => setOpen(false)}
            className="p-1 text-[var(--text-muted)] hover:text-[var(--text-main)] rounded-lg"
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2 space-y-1">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)] font-mono">
              {isIt ? 'Nessun risultato trovato.' : 'No matching items found.'}
            </div>
          ) : (
            filtered.map((item, idx) => {
              const showGroup = idx === 0 || filtered[idx - 1].group !== item.group;
              const isSelected = idx === activeIdx;
              return (
                <React.Fragment key={item.id}>
                  {showGroup && (
                    <div className="px-3 pt-2 pb-1 text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                      {item.group}
                    </div>
                  )}
                  <button
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => execute(item)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors ${
                      isSelected
                        ? 'bg-violet-500/15 text-[var(--text-main)] border border-violet-500/30'
                        : 'text-[var(--text-main)]/90 hover:bg-[var(--bg-input)] border border-transparent'
                    }`}
                  >
                    <div className="shrink-0">{item.icon}</div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium truncate">{item.label}</div>
                      {item.subtitle && (
                        <div className="text-[11px] text-[var(--text-muted)] truncate">{item.subtitle}</div>
                      )}
                    </div>
                    {isSelected && <ArrowRight size={14} className="text-violet-400 shrink-0" />}
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-[var(--border)] bg-[var(--bg-input)]/40 flex items-center justify-between text-[10px] font-mono text-[var(--text-muted)]">
          <span>↑↓ {isIt ? 'naviga' : 'navigate'} · ↵ {isIt ? 'apri' : 'open'}</span>
          <span>⌘K / Ctrl+K</span>
        </div>
      </div>
    </div>
  );
};

export default CommandPalette;
