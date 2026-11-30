import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStudy, useTimer, generateId, getLocalDate } from '../context/StudyContext';
import { useUI } from '../context/UIContext';
import { isCardDue } from '../utils/sm2';
import { openShortcutsModal } from './ShortcutsModal';
import { AppTheme } from '../types';
import {
  Search, X, Home, Sparkles, CheckSquare, BookOpen, Calendar, MessageSquare,
  Layers, BarChart3, FolderArchive, Play, Settings, Volume2, ArrowRight, FileText,
  Plus, RefreshCw, Keyboard, Palette, Timer
} from 'lucide-react';

export function openCommandPalette(initialQuery?: string) {
  window.dispatchEvent(new CustomEvent('mindflow-open-palette', { detail: { query: initialQuery ?? '' } }));
}

interface PaletteItem {
  id: string;
  group: string;
  label: string;
  subtitle?: string;
  icon: React.ReactNode;
  keywords?: string;
  keepOpen?: boolean;
  run: () => void;
}

const CommandPalette: React.FC = () => {
  const navigate = useNavigate();
  const {
    tasks, tests, projects, decks, vaultDocuments, chatSessions,
    addTask, deleteTask,
    selectChatSession, setIsSettingsOpen, setIsSoundMenuOpen, toggleFocusSession,
    settings, updateSettings, syncNow, t
  } = useStudy();
  const { timer, toggleTimer } = useTimer();
  const { showToast } = useUI();

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(prev => {
          const next = !prev;
          if (next) setQuery('');
          return next;
        });
      } else if (e.key === 'Escape' && open) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setOpen(false);
      }
    };
    const onOpenEvt = (e: Event) => {
      const detail = (e as CustomEvent<{ query?: string }>).detail;
      setQuery(typeof detail?.query === 'string' ? detail.query : '');
      setOpen(true);
    };
    const onQuickTaskEvt = () => {
      setQuery('> ');
      setOpen(true);
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('mindflow-open-palette', onOpenEvt);
    window.addEventListener('mindflow-open-quick-task', onQuickTaskEvt);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('mindflow-open-palette', onOpenEvt);
      window.removeEventListener('mindflow-open-quick-task', onQuickTaskEvt);
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      setActiveIdx(0);
      setTimeout(() => {
        const el = inputRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(el.value.length, el.value.length);
        }
      }, 25);
    }
  }, [open]);

  const isIt = settings.language === 'it';

  const createQuickTask = (rawTitle: string) => {
    const title = rawTitle.trim();
    if (!title) return;
    const newTask = {
      id: generateId(),
      title,
      completed: false,
      date: getLocalDate(),
      priority: 'medium' as const,
    };
    addTask(newTask);
    showToast(
      isIt ? `Attività creata per oggi: "${title}"` : `Task created for today: "${title}"`,
      'success',
      undefined,
      5000,
      { label: isIt ? 'Annulla' : 'Undo', onClick: () => deleteTask(newTask.id) }
    );
  };

  const baseItems = useMemo<PaletteItem[]>(() => {
    const dueTotal = decks.reduce((acc, d) => acc + d.cards.filter(c => isCardDue(c)).length, 0);
    const themeOptions: { id: AppTheme; label: string }[] = [
      { id: 'dark', label: 'Dark' },
      { id: 'light', label: 'Light' },
      { id: 'sepia', label: isIt ? 'Seppia' : 'Sepia' },
      { id: 'oled', label: 'OLED' },
      { id: 'system', label: isIt ? 'Sistema (Auto)' : 'System (Auto)' },
    ];

    const list: PaletteItem[] = [
      // Quick Actions
      {
        id: 'act-quick-task',
        group: isIt ? 'Azioni Rapide' : 'Quick Actions',
        label: isIt ? 'Crea nuova attività per oggi...' : 'Create new task for today...',
        subtitle: isIt ? 'Digita "> titolo attività" oppure ⌘⇧N' : 'Type "> task title" or press ⌘⇧N',
        icon: <Plus size={15} className="text-emerald-500" />,
        keywords: 'new task crea attività aggiungi todo >',
        keepOpen: true,
        run: () => {
          setQuery('> ');
          setTimeout(() => inputRef.current?.focus(), 20);
        },
      },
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
        id: 'act-timer-toggle',
        group: isIt ? 'Azioni Rapide' : 'Quick Actions',
        label: timer.isActive
          ? (isIt ? 'Metti in pausa Timer Globale' : 'Pause Global Timer')
          : (isIt ? 'Avvia Timer Globale' : 'Start Global Timer'),
        subtitle: '⌘⇧T',
        icon: <Timer size={15} className="text-violet-400" />,
        keywords: 'timer pomodoro play pause start',
        run: () => toggleTimer(),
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
        subtitle: '⌘⇧S',
        icon: <Volume2 size={15} className="text-cyan-400" />,
        keywords: 'audio rain white noise binaural suoni',
        run: () => setIsSoundMenuOpen(true),
      },
      {
        id: 'act-sync-now',
        group: isIt ? 'Azioni Rapide' : 'Quick Actions',
        label: isIt ? 'Sincronizza ora con Cloud / Server' : 'Sync now with Cloud / Server',
        subtitle: isIt ? 'Sync incrementale delta' : 'Incremental delta sync',
        icon: <RefreshCw size={15} className="text-blue-400" />,
        keywords: 'sync cloud backup supabase aggiorna',
        run: () => {
          syncNow().then((ok) => {
            showToast(
              ok
                ? (isIt ? 'Sincronizzazione completata!' : 'Sync completed!')
                : (isIt ? 'Sincronizzazione non riuscita.' : 'Sync failed.'),
              ok ? 'success' : 'error'
            );
          });
        },
      },
      {
        id: 'act-shortcuts',
        group: isIt ? 'Azioni Rapide' : 'Quick Actions',
        label: isIt ? 'Scorciatoie da tastiera' : 'Keyboard Shortcuts',
        subtitle: '?',
        icon: <Keyboard size={15} className="text-violet-400" />,
        keywords: 'shortcuts hotkeys cheatsheet tastiera guida help ?',
        run: () => openShortcutsModal(),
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
        label: 'Home · Command Center',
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
      // Theme Quick Switchers
      ...themeOptions.map((th) => ({
        id: `theme-${th.id}`,
        group: isIt ? 'Tema' : 'Theme',
        label: `${isIt ? 'Tema' : 'Theme'}: ${th.label}`,
        subtitle: settings.theme === th.id ? (isIt ? 'Attivo' : 'Active') : undefined,
        icon: <Palette size={15} className="text-amber-500" />,
        keywords: `theme tema appearance aspetto dark light sepia oled system ${th.id}`,
        run: () => {
          updateSettings({ theme: th.id });
          showToast(isIt ? `Tema impostato su ${th.label}` : `Theme switched to ${th.label}`, 'info');
        },
      })),
    ];

    // Index ALL items (no pre-filter slicing!) so every exam/project/deck/doc/task/chat is searchable
    tests.filter(ex => ex.type !== 'simulation').forEach(ex => {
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

    projects.filter(p => !p.completed).forEach(p => {
      list.push({
        id: `proj-${p.id}`,
        group: isIt ? 'Progetti' : 'Projects',
        label: p.title,
        subtitle: p.deadline || (isIt ? 'Nessuna scadenza' : 'No deadline'),
        icon: <BookOpen size={15} className="text-blue-400" />,
        run: () => navigate('/overview'),
      });
    });

    decks.forEach(d => {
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

    vaultDocuments.forEach(doc => {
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

    tasks.filter(tk => !tk.completed).forEach(tk => {
      list.push({
        id: `task-${tk.id}`,
        group: isIt ? 'Attività' : 'Tasks',
        label: tk.title,
        subtitle: tk.date || '',
        icon: <CheckSquare size={15} className="text-emerald-400" />,
        run: () => navigate('/session', { state: { taskId: tk.id, taskTitle: tk.title, testId: tk.testId } }),
      });
    });

    chatSessions.forEach(cs => {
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
    isIt, t, navigate, toggleFocusSession, setIsSoundMenuOpen, setIsSettingsOpen,
    selectChatSession, timer.isActive, toggleTimer, syncNow, showToast, settings.theme, updateSettings
  ]);

  const filtered = useMemo(() => {
    const raw = query.trim();

    // Quick-create mode: "> Task title"
    if (raw.startsWith('>')) {
      const taskTitle = raw.slice(1).trim();
      if (!taskTitle) {
        return [
          {
            id: 'quick-create-hint',
            group: isIt ? 'Creazione Rapida' : 'Quick Create',
            label: isIt ? 'Scrivi il titolo dell’attività dopo ">" e premi Invio' : 'Type a task title after ">" and press Enter',
            subtitle: isIt ? 'Verrà aggiunta alla giornata di oggi' : 'Will be added to today',
            icon: <Plus size={15} className="text-emerald-500" />,
            keepOpen: true,
            run: () => { inputRef.current?.focus(); },
          },
        ];
      }
      return [
        {
          id: 'quick-create-exec',
          group: isIt ? 'Creazione Rapida' : 'Quick Create',
          label: `${isIt ? 'Crea attività oggi' : 'Create task for today'}: "${taskTitle}"`,
          subtitle: isIt ? 'Premi Invio per salvare subito (priorità Media)' : 'Press Enter to save immediately (Medium priority)',
          icon: <Plus size={15} className="text-emerald-500" />,
          run: () => createQuickTask(taskTitle),
        },
      ];
    }

    const q = raw.toLowerCase();
    if (!q) {
      return baseItems.slice(0, 16);
    }

    // Filter across ALL items first, then cap per-group to max 6 (and max 24 total)
    const perGroupCount = new Map<string, number>();
    const matches: PaletteItem[] = [];
    for (const it of baseItems) {
      if (
        it.label.toLowerCase().includes(q) ||
        (it.subtitle || '').toLowerCase().includes(q) ||
        (it.keywords || '').toLowerCase().includes(q) ||
        it.group.toLowerCase().includes(q)
      ) {
        const count = perGroupCount.get(it.group) || 0;
        if (count >= 6) continue;
        perGroupCount.set(it.group, count + 1);
        matches.push(it);
        if (matches.length >= 24) break;
      }
    }

    // Always allow instant task creation from any non-empty search query
    if (raw.length >= 2) {
      matches.push({
        id: 'quick-create-fallback',
        group: isIt ? 'Creazione Rapida' : 'Quick Create',
        label: `${isIt ? 'Crea attività oggi' : 'Create task for today'}: "${raw}"`,
        subtitle: isIt ? 'Aggiungi subito alle attività di oggi' : 'Add immediately to today’s tasks',
        icon: <Plus size={15} className="text-emerald-500" />,
        run: () => createQuickTask(raw),
      });
    }

    return matches;
  }, [baseItems, query, isIt]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  // Keep active keyboard-selected item scrolled into view
  useEffect(() => {
    if (!open) return;
    const el = itemRefs.current[activeIdx];
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIdx, open, filtered.length]);

  if (!open) return null;

  const execute = (item?: PaletteItem) => {
    if (!item) return;
    if (!item.keepOpen) setOpen(false);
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
            placeholder={
              isIt
                ? 'Cerca pagine, esami, mazzi, file... oppure "> nuova attività"'
                : 'Search pages, exams, decks, files... or type "> new task"'
            }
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

        <div className="max-h-[55vh] overflow-y-auto custom-scrollbar p-2 space-y-1">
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
                    ref={(el) => { itemRefs.current[idx] = el; }}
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
          <span>↑↓ {isIt ? 'naviga' : 'navigate'} · ↵ {isIt ? 'esegui' : 'run'} · &gt; {isIt ? 'nuova attività' : 'quick task'}</span>
          <span>⌘K · ?</span>
        </div>
      </div>
    </div>
  );
};

export default CommandPalette;
