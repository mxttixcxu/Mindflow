import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useStudy, generateId, getLocalDate } from '../context/StudyContext';
import { useUI } from '../context/UIContext';
import { addDaysToLocalDate, normalizeDate, parseLocalDate } from '../utils/dateUtils';
import { isCardDue, isCardLeech } from '../utils/sm2';
import { openCommandPalette } from '../components/CommandPalette';
import PageHeader from '../components/PageHeader';
import {
  Sparkles, Play, CheckCircle2, Circle, Layers, BookOpen, FolderArchive,
  Flame, Battery, AlertTriangle, ShieldCheck, ArrowRight, Calendar, Plus,
  Search, Brain, Clock, Zap
} from 'lucide-react';

const CommandCenter: React.FC = () => {
  const { user } = useAuth();
  const {
    tasks, tests, sessions, decks, vaultDocuments, stats, settings,
    addTask, toggleTaskComplete, batchUpdateTasks, updateDraft, t
  } = useStudy();
  const { showToast } = useUI();
  const navigate = useNavigate();

  const [quickInput, setQuickInput] = useState('');
  const isIt = settings.language === 'it';
  const today = getLocalDate();
  const tomorrow = addDaysToLocalDate(today, 1);

  const hour = new Date().getHours();
  const greeting = hour < 5
    ? t('welcome.lateNight')
    : hour < 12
      ? t('welcome.morning')
      : hour < 18
        ? t('welcome.afternoon')
        : t('welcome.evening');

  // Today + Overdue incomplete tasks
  const todayTasks = useMemo(() => {
    const rank = { high: 0, medium: 1, low: 2 };
    return tasks
      .filter(tk => !tk.completed && (!tk.date || tk.date === 'null' || normalizeDate(tk.date) <= today))
      .sort((a, b) => {
        const aOverdue = a.date && normalizeDate(a.date) < today ? 0 : 1;
        const bOverdue = b.date && normalizeDate(b.date) < today ? 0 : 1;
        if (aOverdue !== bOverdue) return aOverdue - bOverdue;
        return (rank[a.priority || 'medium'] ?? 1) - (rank[b.priority || 'medium'] ?? 1);
      });
  }, [tasks, today]);

  const completedTodayCount = useMemo(
    () => tasks.filter(tk => tk.completed && (tk.completedDate === today || tk.date === today)).length,
    [tasks, today]
  );

  // Due FSRS Flashcards & Leeches
  const { dueCardsTotal, leechCount, dueDecksCount } = useMemo(() => {
    let due = 0;
    let leeches = 0;
    let dCount = 0;
    decks.forEach(d => {
      const deckDue = d.cards.filter(c => isCardDue(c, today)).length;
      if (deckDue > 0) dCount++;
      due += deckDue;
      leeches += d.cards.filter(c => isCardLeech(c)).length;
    });
    return { dueCardsTotal: due, leechCount: leeches, dueDecksCount: dCount };
  }, [decks, today]);

  // Scheduled Sessions for today or overdue
  const pendingSessions = useMemo(
    () => sessions
      .filter(s => !s.completed && s.date <= today)
      .sort((a, b) => a.date.localeCompare(b.date)),
    [sessions, today]
  );

  // Next upcoming real exam (with a scheduled date)
  const nextExam = useMemo(() => {
    const upcoming = tests
      .filter(ex => ex.type !== 'simulation' && Boolean(ex.date) && ex.date! >= today && ex.grade === undefined && !ex.cumLaude)
      .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    return upcoming[0] || null;
  }, [tests, today]);

  const nextExamDaysLeft = useMemo(() => {
    if (!nextExam?.date) return null;
    const diff = parseLocalDate(nextExam.date).getTime() - parseLocalDate(today).getTime();
    return Math.max(0, Math.round(diff / (1000 * 60 * 60 * 24)));
  }, [nextExam, today]);

  const deferrableLowTasks = useMemo(
    () => todayTasks.filter(tk => tk.priority === 'low' || !tk.priority),
    [todayTasks]
  );

  const handleProtectEnergy = () => {
    if (deferrableLowTasks.length === 0) {
      showToast(
        isIt ? 'Nessuna attività a bassa priorità da rimandare oggi. Fai una pausa rigenerante!' : 'No low-priority tasks left to defer today. Take a restorative break!',
        'info'
      );
      return;
    }
    const backup = deferrableLowTasks.map(tk => ({ id: tk.id, oldDate: tk.date || today }));
    batchUpdateTasks(deferrableLowTasks.map(tk => ({ id: tk.id, changes: { date: tomorrow } })));
    showToast(
      isIt
        ? `${deferrableLowTasks.length} attività spostate a domani per proteggere la tua energia.`
        : `Deferred ${deferrableLowTasks.length} low-priority tasks to tomorrow to protect your energy.`,
      'success',
      isIt ? 'Energia Protetta' : 'Energy Protected',
      6500,
      {
        label: isIt ? 'Annulla' : 'Undo',
        onClick: () => batchUpdateTasks(backup.map(b => ({ id: b.id, changes: { date: b.oldDate } }))),
      }
    );
  };

  const handleQuickAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    const text = quickInput.trim();
    if (!text) return;
    addTask({
      id: generateId(),
      title: text,
      completed: false,
      date: today,
      priority: 'medium',
    });
    setQuickInput('');
    showToast(isIt ? 'Attività aggiunta per oggi' : 'Task added for today', 'success');
  };

  const handleSendToBrainstorm = () => {
    const text = quickInput.trim();
    if (text) updateDraft('brainstormInput', text);
    navigate('/brainstorm');
  };

  const burnout = stats.dna.burnoutRisk;
  const isHighBurnout = burnout === 'High' || burnout === 'Critical';
  const burnoutColor =
    burnout === 'Critical' ? 'text-red-500 border-red-500/35 bg-red-500/10' :
    burnout === 'High' ? 'text-rose-400 border-rose-500/30 bg-rose-500/10' :
    burnout === 'Moderate' ? 'text-amber-400 border-amber-500/30 bg-amber-500/10' :
    'text-emerald-400 border-emerald-500/30 bg-emerald-500/10';

  const testTitleMap = useMemo(() => new Map(tests.map(ex => [ex.id, ex.title])), [tests]);

  return (
    <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 sm:pt-8 pb-12 space-y-6 animate-fade-in">
      {/* Header + ⌘K Search Pill */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="flex-1 min-w-0">
          <PageHeader
            title={`${greeting}, ${user?.name || 'Student'}`}
            subtitle={
              isIt
                ? `Cronotipo: ${stats.dna.chronotype} · Stile: ${stats.dna.learningStyle}`
                : `Chronotype: ${stats.dna.chronotype} · Style: ${stats.dna.learningStyle}`
            }
          />
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => openCommandPalette()}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border)] hover:border-violet-500/40 text-xs text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
          >
            <Search size={14} />
            <span>{isIt ? 'Cerca ovunque...' : 'Search anything...'}</span>
            <kbd className="hidden sm:inline px-1.5 py-0.5 rounded bg-[var(--bg-input)] border border-[var(--border)] text-[10px] font-mono">⌘K</kbd>
          </button>
          <button
            onClick={() => navigate('/session')}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold shadow-lg shadow-violet-500/20 transition-all active:scale-95"
          >
            <Play size={13} fill="currentColor" />
            <span>{isIt ? 'Studia Ora' : 'Start Study'}</span>
          </button>
        </div>
      </div>

      {/* Adaptive Burnout Protection Alert */}
      {isHighBurnout && (
        <div className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${burnoutColor}`}>
          <div className="flex items-start gap-3">
            <AlertTriangle size={20} className="shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-bold">
                {burnout === 'Critical'
                  ? (isIt ? 'Rischio Burnout Critico rilevato' : 'Critical Burnout Risk Detected')
                  : (isIt ? 'Carico Cognitivo Elevato oggi' : 'High Cognitive Load Today')}
              </div>
              <p className="text-xs opacity-90 mt-0.5">
                {isIt
                  ? `Energia residua ${stats.dna.metrics.energy}%. Conviene fare ripasso leggero (FSRS) o spostare le attività secondarie a domani.`
                  : `Remaining energy ${stats.dna.metrics.energy}%. Stick to light FSRS review or defer non-urgent tasks to tomorrow.`}
              </p>
            </div>
          </div>
          <button
            onClick={handleProtectEnergy}
            className="px-3.5 py-2 rounded-xl bg-[var(--bg-card)] border border-current text-xs font-bold flex items-center gap-1.5 shrink-0 hover:opacity-90 transition-opacity"
          >
            <ShieldCheck size={14} />
            {isIt ? `Proteggi Energia (${deferrableLowTasks.length})` : `Protect Energy (${deferrableLowTasks.length})`}
          </button>
        </div>
      )}

      {/* Quick Capture / Brainstorm Strip */}
      <form
        onSubmit={handleQuickAddTask}
        className="bg-[var(--bg-card)] border border-[var(--border)] focus-within:border-violet-500/50 rounded-2xl p-2 sm:p-2.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shadow-sm transition-colors"
      >
        <div className="flex items-center gap-2.5 flex-1 px-2">
          <Sparkles size={16} className="text-violet-400 shrink-0" />
          <input
            type="text"
            value={quickInput}
            onChange={e => setQuickInput(e.target.value)}
            placeholder={isIt ? 'Aggiungi attività veloce per oggi o invia a Brainstorm AI...' : 'Quick add a task for today or send to AI Brainstorm...'}
            className="flex-1 bg-transparent text-sm text-[var(--text-main)] placeholder-[var(--text-muted)] outline-none py-1.5"
          />
        </div>
        <div className="flex items-center gap-1.5 justify-end">
          <button
            type="submit"
            disabled={!quickInput.trim()}
            className="px-3 py-2 rounded-xl bg-[var(--bg-input)] hover:bg-violet-500/15 border border-[var(--border)] hover:border-violet-500/30 text-xs font-bold text-[var(--text-main)] disabled:opacity-40 flex items-center gap-1.5 transition-colors"
          >
            <Plus size={14} /> {isIt ? 'Task Oggi' : 'Today Task'}
          </button>
          <button
            type="button"
            onClick={handleSendToBrainstorm}
            className="px-3 py-2 rounded-xl bg-violet-600/15 hover:bg-violet-600/25 border border-violet-500/30 text-xs font-bold text-violet-400 flex items-center gap-1.5 transition-colors"
          >
            <Brain size={14} /> Brainstorm AI
          </button>
        </div>
      </form>

      {/* Top KPI / Action Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* Due Flashcards FSRS-5 */}
        <button
          onClick={() => navigate('/cards', { state: { startInterleaved: dueCardsTotal > 0 } })}
          className="text-left p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)] hover:border-violet-500/40 transition-all group"
        >
          <div className="flex items-center justify-between mb-2">
            <div className="p-2 rounded-xl bg-violet-500/15 text-violet-400">
              <Layers size={18} />
            </div>
            <ArrowRight size={14} className="text-[var(--text-muted)] group-hover:translate-x-0.5 group-hover:text-violet-400 transition-all" />
          </div>
          <div className="text-2xl font-bold font-mono text-[var(--text-main)]">{dueCardsTotal}</div>
          <div className="text-xs font-medium text-[var(--text-muted)] mt-0.5">
            {isIt ? `Flashcard oggi (${dueDecksCount} mazzi)` : `Cards due (${dueDecksCount} decks)`}
          </div>
          {leechCount > 0 && (
            <div className="mt-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/15 text-rose-400 text-[10px] font-bold">
              🩸 {leechCount} {isIt ? 'difficili' : 'leeches'}
            </div>
          )}
        </button>

        {/* Next Exam Countdown */}
        <button
          onClick={() => navigate('/overview')}
          className="text-left p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)] hover:border-rose-500/40 transition-all group"
        >
          <div className="flex items-center justify-between mb-2">
            <div className="p-2 rounded-xl bg-rose-500/15 text-rose-400">
              <BookOpen size={18} />
            </div>
            {nextExamDaysLeft !== null && (
              <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-400">
                -{nextExamDaysLeft}g
              </span>
            )}
          </div>
          {nextExam ? (
            <>
              <div className="text-sm font-bold text-[var(--text-main)] truncate">{nextExam.title}</div>
              <div className="text-xs text-[var(--text-muted)] mt-1 font-mono">{nextExam.date}</div>
              {nextExam.syllabus && nextExam.syllabus.length > 0 && (
                <div className="mt-2 h-1.5 w-full rounded-full bg-[var(--bg-input)] overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 rounded-full"
                    style={{
                      width: `${Math.round((nextExam.syllabus.filter(s => s.confidence === 'green').length / nextExam.syllabus.length) * 100)}%`
                    }}
                  />
                </div>
              )}
            </>
          ) : (
            <>
              <div className="text-sm font-bold text-[var(--text-main)]">{isIt ? 'Nessun esame vicino' : 'No upcoming exam'}</div>
              <div className="text-xs text-[var(--text-muted)] mt-0.5">{isIt ? 'Aggiungi esame o syllabus' : 'Add an exam or syllabus'}</div>
            </>
          )}
        </button>

        {/* Energy, Streak & DNA */}
        <button
          onClick={() => navigate('/stats')}
          className="text-left p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)] hover:border-emerald-500/40 transition-all group"
        >
          <div className="flex items-center justify-between mb-2">
            <div className="p-2 rounded-xl bg-emerald-500/15 text-emerald-400">
              <Battery size={18} />
            </div>
            <span className="text-xs font-mono font-bold text-orange-400 flex items-center gap-1">
              <Flame size={13} /> {stats.streak}d
            </span>
          </div>
          <div className="text-2xl font-bold font-mono text-[var(--text-main)]">{stats.dna.metrics.energy}%</div>
          <div className="text-xs font-medium text-[var(--text-muted)] mt-0.5">
            {isIt ? `Energia · Memoria ${stats.dna.memoryHealth}%` : `Energy · Memory ${stats.dna.memoryHealth}%`}
          </div>
        </button>

        {/* Knowledge Vault */}
        <button
          onClick={() => navigate('/vault')}
          className="text-left p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border)] hover:border-amber-500/40 transition-all group"
        >
          <div className="flex items-center justify-between mb-2">
            <div className="p-2 rounded-xl bg-amber-500/15 text-amber-400">
              <FolderArchive size={18} />
            </div>
            <ArrowRight size={14} className="text-[var(--text-muted)] group-hover:translate-x-0.5 group-hover:text-amber-400 transition-all" />
          </div>
          <div className="text-2xl font-bold font-mono text-[var(--text-main)]">{vaultDocuments.length}</div>
          <div className="text-xs font-medium text-[var(--text-muted)] mt-0.5">
            {isIt ? 'Knowledge Vault (PDF/Note)' : 'Knowledge Vault (PDFs)'}
          </div>
        </button>
      </div>

      {/* Main Two-Column Focus Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Left 2 cols: Today's Tasks */}
        <div className="lg:col-span-2 bg-[var(--bg-card)] border border-[var(--border)] rounded-2xl p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-[var(--text-main)] uppercase tracking-wider font-mono">
                {isIt ? 'Priorità di Oggi' : "Today's Focus Queue"}
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-[var(--bg-input)] text-[var(--text-muted)]">
                {todayTasks.length} {isIt ? 'attive' : 'left'} · {completedTodayCount} ✓
              </span>
            </div>
            <button
              onClick={() => navigate('/tasks')}
              className="text-xs text-violet-400 hover:underline font-medium flex items-center gap-1"
            >
              {isIt ? 'Tutte' : 'View all'} <ArrowRight size={12} />
            </button>
          </div>

          {todayTasks.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-10 text-center">
              <CheckCircle2 size={32} className="text-emerald-500/70 mb-2" />
              <p className="text-sm font-semibold text-[var(--text-main)]">
                {isIt ? 'Tutto pulito per oggi!' : 'All clear for today!'}
              </p>
              <p className="text-xs text-[var(--text-muted)] mt-1">
                {isIt ? 'Ottimo momento per ripassare le flashcard o simulare un orale AI.' : 'Great moment for FSRS review or an AI oral exam.'}
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {todayTasks.slice(0, 8).map(task => {
                const isOverdue = Boolean(task.date && normalizeDate(task.date) < today);
                const linkedExamName = task.testId ? testTitleMap.get(task.testId) : undefined;
                return (
                  <div
                    key={task.id}
                    className="flex items-center gap-3 p-3 rounded-xl bg-[var(--bg-input)]/60 hover:bg-[var(--bg-input)] border border-[var(--border)] transition-colors group"
                  >
                    <button
                      onClick={() => toggleTaskComplete(task.id)}
                      className="text-[var(--text-muted)] hover:text-emerald-400 transition-colors shrink-0"
                      aria-label="Complete task"
                    >
                      <Circle size={18} />
                    </button>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium text-[var(--text-main)] truncate">{task.title}</div>
                      <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                        {isOverdue && (
                          <span className="text-[10px] font-mono font-bold text-rose-400">
                            {isIt ? 'Scaduta' : 'Overdue'} · {task.date}
                          </span>
                        )}
                        {linkedExamName && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-400 font-medium truncate max-w-[160px]">
                            🎓 {linkedExamName}
                          </span>
                        )}
                        {task.priority === 'high' && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-400 font-bold">HIGH</span>
                        )}
                      </div>
                    </div>
                    <button
                      onClick={() => navigate('/session', { state: { taskId: task.id, taskTitle: task.title, testId: task.testId } })}
                      className="px-2.5 py-1.5 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 text-violet-400 text-xs font-bold flex items-center gap-1 shrink-0 transition-colors"
                    >
                      <Play size={12} fill="currentColor" />
                      <span className="hidden sm:inline">Focus</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right col: Scheduled Sessions & Quick Study Launchers */}
        <div className="space-y-4">
          <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-2xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-bold text-[var(--text-main)] uppercase tracking-wider font-mono flex items-center gap-1.5">
                <Clock size={14} className="text-violet-400" />
                {isIt ? 'Sessioni Pianificate' : 'Scheduled Sessions'}
              </h2>
              <button onClick={() => navigate('/calendar')} className="text-xs text-violet-400 hover:underline">
                <Calendar size={14} />
              </button>
            </div>
            {pendingSessions.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-3">
                {isIt ? 'Nessuna sessione pianificata per oggi.' : 'No study sessions scheduled for today.'}
              </p>
            ) : (
              <div className="space-y-2">
                {pendingSessions.slice(0, 4).map(s => (
                  <div key={s.id} className="p-3 rounded-xl bg-[var(--bg-input)]/70 border border-[var(--border)] flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-[var(--text-main)] truncate">{s.title}</div>
                      <div className="text-[10px] font-mono text-[var(--text-muted)] mt-0.5">
                        {s.date} · {s.durationMinutes}m
                      </div>
                    </div>
                    <button
                      onClick={() => navigate('/session', { state: { sessionId: s.id, taskTitle: s.title, testId: s.testId, taskId: s.taskId } })}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 text-[11px] font-bold shrink-0"
                    >
                      {isIt ? 'Avvia' : 'Start'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Quick AI Tools Card */}
          <div className="bg-[var(--bg-card)] border border-[var(--border)] rounded-2xl p-5 space-y-2.5">
            <h2 className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider font-mono flex items-center gap-1.5">
              <Zap size={13} className="text-amber-400" />
              {isIt ? 'Strumenti AI Rapidi' : 'Quick AI Launchers'}
            </h2>
            <button
              onClick={() => navigate('/cards', { state: { openOral: true } })}
              className="w-full p-3 rounded-xl bg-gradient-to-r from-violet-500/15 to-indigo-500/10 border border-violet-500/25 hover:border-violet-500/50 text-left flex items-center justify-between transition-all"
            >
              <div>
                <div className="text-xs font-bold text-[var(--text-main)]">
                  🎙️ {isIt ? 'Simulazione Esame Orale AI' : 'AI Oral Exam Simulator'}
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  {isIt ? 'Professore Socratico/Severo + voto /30' : 'Professor persona + /30 rubric'}
                </div>
              </div>
              <ArrowRight size={14} className="text-violet-400 shrink-0" />
            </button>
            <button
              onClick={() => navigate('/chat')}
              className="w-full p-3 rounded-xl bg-[var(--bg-input)]/70 hover:bg-[var(--bg-input)] border border-[var(--border)] text-left flex items-center justify-between transition-all"
            >
              <div>
                <div className="text-xs font-bold text-[var(--text-main)]">
                  🤖 {isIt ? 'AI Coach & Deep Research' : 'AI Coach & Deep Research'}
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  {isIt ? 'Studia con PDF del Vault + diagrammi' : 'Chat with Vault PDFs + diagrams'}
                </div>
              </div>
              <ArrowRight size={14} className="text-[var(--text-muted)] shrink-0" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CommandCenter;
