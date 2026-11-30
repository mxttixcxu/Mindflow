import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Keyboard, X } from 'lucide-react';
import { useStudy } from '../context/StudyContext';

export function openShortcutsModal() {
  window.dispatchEvent(new CustomEvent('mindflow-open-shortcuts'));
}

interface ShortcutRow {
  keys: string[];
  label: string;
}

interface ShortcutSection {
  title: string;
  items: ShortcutRow[];
}

const isEditableTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
};

const ShortcutsModal: React.FC = () => {
  const { settings } = useStudy();
  const [open, setOpen] = useState(false);

  const isIt = settings.language === 'it';
  const isMac =
    typeof navigator !== 'undefined' &&
    /Mac|iPod|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || '');
  const mod = isMac ? '⌘' : 'Ctrl';

  useEffect(() => {
    const onOpenEvt = () => setOpen(true);

    const onKeyDown = (e: KeyboardEvent) => {
      if (open && e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setOpen(false);
        return;
      }

      if (
        !open &&
        e.key === '?' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !isEditableTarget(e.target)
      ) {
        e.preventDefault();
        setOpen(true);
      }
    };

    window.addEventListener('mindflow-open-shortcuts', onOpenEvt);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('mindflow-open-shortcuts', onOpenEvt);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  if (!open) return null;

  const sections: ShortcutSection[] = [
    {
      title: isIt ? 'Scorciatoie Globali' : 'Global Shortcuts',
      items: [
        { keys: [mod, 'K'], label: isIt ? 'Apri Command Palette (cerca, comandi, > crea attività)' : 'Open Command Palette (search, commands, > create task)' },
        { keys: ['?'], label: isIt ? 'Apri / chiudi questa guida scorciatoie' : 'Open this shortcuts cheatsheet' },
        { keys: [mod, '⇧', 'N'], label: isIt ? 'Crea subito un’attività per oggi' : 'Quick-create a task for today' },
        { keys: [mod, '⇧', 'F'], label: isIt ? 'Attiva / disattiva Focus Mode' : 'Toggle Focus Mode' },
        { keys: [mod, '⇧', 'T'], label: isIt ? 'Avvia / metti in pausa il Timer Globale' : 'Start / pause Global Timer' },
        { keys: [mod, '⇧', 'S'], label: isIt ? 'Avvia / ferma SoundScapes' : 'Toggle SoundScapes audio' },
        { keys: ['Esc'], label: isIt ? 'Chiudi modale / popover attivo o esci dal Focus Mode' : 'Close active modal / popover or exit Focus Mode' },
      ],
    },
    {
      title: isIt ? 'Flashcard FSRS-5' : 'FSRS-5 Flashcards',
      items: [
        { keys: [isIt ? 'Spazio' : 'Space'], label: isIt ? 'Gira la carta / mostra soluzione' : 'Flip card / reveal answer' },
        { keys: ['1'], label: isIt ? 'Valuta: Ripeti (Again)' : 'Rate: Again' },
        { keys: ['2'], label: isIt ? 'Valuta: Difficile (Hard)' : 'Rate: Hard' },
        { keys: ['3'], label: isIt ? 'Valuta: Buono (Good)' : 'Rate: Good' },
        { keys: ['4'], label: isIt ? 'Valuta: Facile (Easy)' : 'Rate: Easy' },
      ],
    },
    {
      title: isIt ? 'Sessione Studio Attiva' : 'Active Study Session',
      items: [
        { keys: [isIt ? 'Spazio' : 'Space'], label: isIt ? 'Avvia / metti in pausa il timer della sessione' : 'Play / pause active session timer' },
      ],
    },
    {
      title: isIt ? 'AI Coach & Brainstorm' : 'AI Coach & Brainstorm',
      items: [
        { keys: [isIt ? 'Invio' : 'Enter'], label: isIt ? 'Invia messaggio nella chat AI' : 'Send message in AI Chat' },
        { keys: ['⇧', isIt ? 'Invio' : 'Enter'], label: isIt ? 'Vai a capo senza inviare' : 'Insert newline without sending' },
        { keys: [mod, isIt ? 'Invio' : 'Enter'], label: isIt ? 'Avvia analisi in Brainstorming' : 'Run Brainstorm planning' },
      ],
    },
  ];

  return createPortal(
    <div
      onClick={() => setOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-label={isIt ? 'Scorciatoie da tastiera' : 'Keyboard Shortcuts'}
      className="fixed inset-0 z-[195] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-[var(--bg-card)] border border-[var(--border)] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85dvh] animate-scale-in"
      >
        <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between gap-3 bg-[var(--bg-main)]/50">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-violet-500/15 text-violet-500 border border-violet-500/25">
              <Keyboard size={18} />
            </div>
            <div>
              <h2 className="text-base font-bold text-[var(--text-main)]">
                {isIt ? 'Scorciatoie da Tastiera' : 'Keyboard Shortcuts'}
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                {isIt
                  ? 'Usa ⌘K con ">" per creare attività al volo o cambiare tema'
                  : 'Use ⌘K with ">" to quick-create tasks or switch themes'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="p-2 rounded-full bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
            aria-label={isIt ? 'Chiudi' : 'Close'}
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-5 overflow-y-auto custom-scrollbar grid grid-cols-1 md:grid-cols-2 gap-4">
          {sections.map((section) => (
            <div
              key={section.title}
              className="bg-[var(--bg-input)]/70 border border-[var(--border)] rounded-xl p-3.5 space-y-2.5"
            >
              <h3 className="text-[10px] font-mono font-bold uppercase tracking-wider text-violet-500">
                {section.title}
              </h3>
              <div className="space-y-2">
                {section.items.map((row) => (
                  <div key={row.label} className="flex items-center justify-between gap-3 text-xs">
                    <span className="text-[var(--text-main)]/90 leading-snug">{row.label}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      {row.keys.map((k, idx) => (
                        <kbd
                          key={`${k}-${idx}`}
                          className="px-1.5 py-0.5 min-w-[22px] text-center text-[10px] font-mono font-bold rounded-md bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-main)] shadow-xs"
                        >
                          {k}
                        </kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="px-5 py-2.5 border-t border-[var(--border)] bg-[var(--bg-input)]/40 flex items-center justify-between text-[11px] font-mono text-[var(--text-muted)]">
          <span>{isIt ? 'Premi ? ovunque per aprire' : 'Press ? anywhere to open'}</span>
          <span>ESC {isIt ? 'per chiudere' : 'to close'}</span>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default ShortcutsModal;
