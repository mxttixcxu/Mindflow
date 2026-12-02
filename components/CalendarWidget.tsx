import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  ChevronLeft, ChevronRight, Calendar as CalIcon, Circle, X, CheckCircle, Trash2, Plus,
  Clock, Layers, Play, List, Columns3, LayoutGrid, GraduationCap, ChevronDown
} from 'lucide-react';
import { useStudy, generateId } from '../context/StudyContext';
import { useUI } from '../context/UIContext';
import { normalizeDate, addDaysToLocalDate } from '../utils/dateUtils';
import { Task, Session, Test } from '../types';

interface CalendarWidgetProps {
  onDaySelect?: (isOpen: boolean) => void;
}

type ViewMode = 'month' | 'week' | 'agenda';

const CalendarWidget: React.FC<CalendarWidgetProps> = ({ onDaySelect }) => {
  const {
    tasks, tests, projects, sessions, decks,
    addTask, deleteTask, toggleTaskComplete, updateTaskPriority, updateTaskDate, batchUpdateTasks,
    addSession, updateSession, deleteSession,
    settings, t, setIsSoundMenuOpen
  } = useStudy();
  const { showToast } = useUI();
  const navigate = useNavigate();

  const [viewMode, setViewMode] = useState<ViewMode>('month');
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [mobileSelectedDate, setMobileSelectedDate] = useState<Date>(() => new Date());
  const [modalTaskTitle, setModalTaskTitle] = useState('');
  const [modalPriority, setModalPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [modalTestId, setModalTestId] = useState('');
  const [inlineTaskTitle, setInlineTaskTitle] = useState('');
  const [inlinePriority, setInlinePriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [inlineTestId, setInlineTestId] = useState('');
  const touchStartXRef = useRef<number | null>(null);

  const isItalian = settings.language === 'it';
  const locale = isItalian ? 'it-IT' : 'en-US';

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const rawFirstDay = new Date(year, month, 1).getDay();
  const startDay = isItalian ? (rawFirstDay === 0 ? 6 : rawFirstDay - 1) : rawFirstDay;

  const weekDays = isItalian ? ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'] : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const weekDaysShort = isItalian ? ['L', 'M', 'M', 'G', 'V', 'S', 'D'] : ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

  const prevPeriod = () => {
    if (viewMode === 'week') {
      const d = new Date(currentDate);
      d.setDate(d.getDate() - 7);
      setCurrentDate(d);
    } else {
      setCurrentDate(new Date(year, month - 1, 1));
    }
  };
  const nextPeriod = () => {
    if (viewMode === 'week') {
      const d = new Date(currentDate);
      d.setDate(d.getDate() + 7);
      setCurrentDate(d);
    } else {
      setCurrentDate(new Date(year, month + 1, 1));
    }
  };
  const goToToday = () => {
    const now = new Date();
    setCurrentDate(now);
    setMobileSelectedDate(now);
  };

  const closeModal = () => {
    setSelectedDate(null);
    setModalTaskTitle('');
    setModalPriority('medium');
    setModalTestId('');
    if (onDaySelect) onDaySelect(false);
  };

  useEffect(() => {
    if (!selectedDate) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        closeModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [selectedDate]);

  const getPriorityColor = (p?: 'low' | 'medium' | 'high') =>
    p === 'high' ? 'bg-rose-500' : p === 'low' ? 'bg-blue-500' : 'bg-amber-500';

  const getPriorityStyle = (p?: 'low' | 'medium' | 'high') =>
    p === 'high'
      ? { bg: 'bg-rose-500/10', text: 'text-rose-600 dark:text-rose-400', border: 'border-rose-500/25' }
      : p === 'low'
        ? { bg: 'bg-blue-500/10', text: 'text-blue-600 dark:text-blue-400', border: 'border-blue-500/25' }
        : { bg: 'bg-amber-500/10', text: 'text-amber-600 dark:text-amber-400', border: 'border-amber-500/25' };

  const formatDateStr = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  const today = new Date();
  const todayStr = formatDateStr(today);

  // Pre-index all calendar entities by YYYY-MM-DD so Month/Week/Agenda cells do O(1) lookups!
  const eventsIndex = useMemo(() => {
    const tasksByDate = new Map<string, Task[]>();
    const testsByDate = new Map<string, Test[]>();
    const projectsByDate = new Map<string, typeof projects>();
    const sessionsByDate = new Map<string, Session[]>();
    const dueCardsByDate = new Map<string, number>();

    for (const task of tasks) {
      if (!task.date || task.date === 'null') continue;
      const key = normalizeDate(task.date);
      const list = tasksByDate.get(key);
      if (list) list.push(task);
      else tasksByDate.set(key, [task]);
    }
    const pVal = { high: 0, medium: 1, low: 2 };
    tasksByDate.forEach((list) => {
      list.sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        const diff = pVal[a.priority || 'medium'] - pVal[b.priority || 'medium'];
        return diff !== 0 ? diff : (a.order ?? 0) - (b.order ?? 0);
      });
    });

    for (const test of tests) {
      if (test.type === 'simulation' || !test.date) continue;
      const key = normalizeDate(test.date);
      const list = testsByDate.get(key);
      if (list) list.push(test);
      else testsByDate.set(key, [test]);
    }

    for (const proj of projects) {
      if (!proj.deadline || proj.completed) continue;
      const key = normalizeDate(proj.deadline);
      const list = projectsByDate.get(key);
      if (list) list.push(proj);
      else projectsByDate.set(key, [proj]);
    }

    for (const s of sessions) {
      if (!s.date) continue;
      const key = normalizeDate(s.date);
      const list = sessionsByDate.get(key);
      if (list) list.push(s);
      else sessionsByDate.set(key, [s]);
    }

    for (const deck of decks) {
      for (const c of deck.cards) {
        const target = !c.nextReviewDate || c.nextReviewDate <= todayStr ? todayStr : c.nextReviewDate;
        dueCardsByDate.set(target, (dueCardsByDate.get(target) || 0) + 1);
      }
    }

    return { tasksByDate, testsByDate, projectsByDate, sessionsByDate, dueCardsByDate };
  }, [tasks, tests, projects, sessions, decks, todayStr]);

  const getEventsForDateStr = (dateStr: string) => ({
    dayTasks: eventsIndex.tasksByDate.get(dateStr) || [],
    dayTests: eventsIndex.testsByDate.get(dateStr) || [],
    dayProjects: eventsIndex.projectsByDate.get(dateStr) || [],
    daySessions: eventsIndex.sessionsByDate.get(dateStr) || [],
    dueCardsCount: eventsIndex.dueCardsByDate.get(dateStr) || 0,
    dateStr,
  });

  const handleDayOpen = (date: Date, forceModal = false) => {
    setMobileSelectedDate(date);
    setIsSoundMenuOpen(false);
    if (forceModal || (typeof window !== 'undefined' && window.innerWidth >= 640)) {
      setSelectedDate(date);
      setModalTaskTitle('');
      setModalPriority('medium');
      setModalTestId('');
      if (onDaySelect) onDaySelect(true);
    }
  };

  const realTests = useMemo(() => tests.filter(item => item.type !== 'simulation'), [tests]);
  const realExamById = useMemo(() => {
    const map = new Map<string, string>();
    realTests.forEach(item => map.set(item.id, item.title));
    return map;
  }, [realTests]);
  const realExamMap = useMemo(() => new Map(realTests.map(item => [item.id, item])), [realTests]);

  const activeTests = useMemo(() => realTests.filter(ex => {
    const isGraded = (ex.grade !== undefined && ex.grade !== null && !isNaN(ex.grade)) || Boolean(ex.cumLaude);
    const isPast = Boolean(ex.date && normalizeDate(ex.date) < todayStr);
    return !isGraded && !isPast;
  }), [realTests, todayStr]);
  const activeTestIds = useMemo(() => new Set(activeTests.map(ex => ex.id)), [activeTests]);

  const formatExamLabel = (ex: Test) => {
    const subj = ex.subject?.trim();
    if (subj && subj.toLowerCase() !== 'general' && subj.toLowerCase() !== ex.title.trim().toLowerCase()) {
      return `${ex.title} · ${subj}`;
    }
    return ex.title;
  };

  const updateTaskSubject = (taskId: string, testId: string) => {
    batchUpdateTasks([{ id: taskId, changes: { testId: testId || undefined } }]);
  };

  const formatDurationShort = (mins: number) => {
    if (mins < 60) return `${mins}m`;
    const h = Math.floor(mins / 60);
    const rem = mins % 60;
    return rem > 0 ? `${h}h ${rem}m` : `${h}h`;
  };

  const handleDeleteTaskWithUndo = (task: Task) => {
    deleteTask(task.id);
    showToast(
      isItalian ? `"${task.title}" eliminata.` : `"${task.title}" deleted.`,
      'info',
      undefined,
      6000,
      { label: isItalian ? 'Annulla' : 'Undo', onClick: () => addTask(task) }
    );
  };

  const handleDeleteSessionWithUndo = (session: Session) => {
    deleteSession(session.id);
    showToast(
      isItalian ? `Sessione "${session.title}" eliminata.` : `Session "${session.title}" deleted.`,
      'info',
      undefined,
      6000,
      { label: isItalian ? 'Annulla' : 'Undo', onClick: () => addSession(session) }
    );
  };

  const cycleTaskPriority = (task: Task) => {
    const current = task.priority || 'medium';
    updateTaskPriority(task.id, current === 'low' ? 'medium' : current === 'medium' ? 'high' : 'low');
  };

  const addTaskForDate = (targetDate: Date, title: string, priority: 'low' | 'medium' | 'high', testId?: string) => {
    if (!title.trim()) return;
    addTask({
      id: generateId(),
      title: title.trim(),
      completed: false,
      date: formatDateStr(targetDate),
      priority,
      ...(testId ? { testId } : {}),
    });
  };

  const handleModalTaskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalTaskTitle.trim() || !selectedDate) return;
    addTaskForDate(selectedDate, modalTaskTitle, modalPriority, modalTestId);
    setModalTaskTitle('');
  };

  const handleInlineTaskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inlineTaskTitle.trim()) return;
    addTaskForDate(mobileSelectedDate, inlineTaskTitle, inlinePriority, inlineTestId);
    setInlineTaskTitle('');
  };

  const handleGridTouchStart = (e: React.TouchEvent) => { touchStartXRef.current = e.touches[0].clientX; };
  const handleGridTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null) return;
    const dx = e.changedTouches[0].clientX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(dx) > 55) { if (dx < 0) nextPeriod(); else prevPeriod(); }
  };

  // Current week 7-day range for Week View
  const weekDates = useMemo(() => {
    const base = new Date(currentDate);
    const dow = base.getDay();
    const offset = isItalian ? (dow === 0 ? -6 : 1 - dow) : -dow;
    base.setDate(base.getDate() + offset);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(base);
      d.setDate(base.getDate() + i);
      return d;
    });
  }, [currentDate, isItalian]);

  // 21-day upcoming list for Agenda View
  const agendaDays = useMemo(() => {
    return Array.from({ length: 21 }, (_, i) => {
      const dStr = addDaysToLocalDate(todayStr, i);
      const ev = {
        dayTasks: eventsIndex.tasksByDate.get(dStr) || [],
        dayTests: eventsIndex.testsByDate.get(dStr) || [],
        dayProjects: eventsIndex.projectsByDate.get(dStr) || [],
        daySessions: eventsIndex.sessionsByDate.get(dStr) || [],
        dueCardsCount: eventsIndex.dueCardsByDate.get(dStr) || 0,
        dateStr: dStr,
      };
      const total = ev.dayTests.length + ev.dayProjects.length + ev.dayTasks.length + ev.daySessions.length + (ev.dueCardsCount > 0 ? 1 : 0);
      return { total, ...ev };
    }).filter(d => d.total > 0 || d.dateStr === todayStr);
  }, [todayStr, eventsIndex]);

  const isCurrentMonth = today.getFullYear() === year && today.getMonth() === month;
  const selectedEvents = selectedDate ? getEventsForDateStr(formatDateStr(selectedDate)) : null;
  const mobileEvents = getEventsForDateStr(formatDateStr(mobileSelectedDate));
  const mobileTotalEvents =
    mobileEvents.dayTests.length + mobileEvents.dayProjects.length +
    mobileEvents.dayTasks.length + mobileEvents.daySessions.length;

  return (
    <div className="space-y-4">
      <div className="w-full bg-[var(--bg-card)] border border-[var(--border)] rounded-2xl shadow-sm overflow-hidden animate-fade-in">
        {/* Desktop Day Detail Modal */}
        {selectedDate && selectedEvents && createPortal(
          <div onClick={closeModal} className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 animate-fade-in">
            <div onClick={(e) => e.stopPropagation()} className="bg-[var(--bg-card)] w-full max-w-md rounded-t-3xl sm:rounded-2xl border-t sm:border border-[var(--border)] shadow-2xl overflow-hidden flex flex-col max-h-[85dvh]">
              <div className="w-10 h-1 rounded-full bg-[var(--border)] mx-auto mt-2.5 sm:hidden" />
              <div className="px-5 py-3.5 sm:p-4 border-b border-[var(--border)] flex justify-between items-center gap-2 bg-[var(--bg-card)]">
                <h3 className="text-base sm:text-lg font-bold text-[var(--text-main)] flex items-center gap-2 capitalize min-w-0 flex-1 overflow-hidden">
                  <CalIcon size={18} className="text-violet-500 shrink-0" />
                  <span className="truncate min-w-0">{selectedDate.toLocaleDateString(locale, { weekday: 'long', month: 'long', day: 'numeric' })}</span>
                </h3>
                <button onClick={closeModal} className="p-2 hover:bg-[var(--bg-input)] rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] shrink-0" aria-label="Close">
                  <X size={20} />
                </button>
              </div>

              <div className="p-4 sm:p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] overflow-y-auto custom-scrollbar space-y-5">
                {selectedEvents.dueCardsCount > 0 && (
                  <button
                    onClick={() => { closeModal(); navigate('/cards', { state: { startInterleaved: true } }); }}
                    className="w-full p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 hover:bg-emerald-500/15 flex items-center justify-between gap-2 text-left transition-colors"
                  >
                    <span className="flex items-center gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-400 min-w-0">
                      <Layers size={15} className="shrink-0" /> <span className="truncate">{selectedEvents.dueCardsCount} {isItalian ? 'Flashcard FSRS in scadenza' : 'FSRS Flashcards due'}</span>
                    </span>
                    <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 shrink-0">{isItalian ? 'Studia →' : 'Study →'}</span>
                  </button>
                )}

                {selectedEvents.dayTests.length > 0 && (
                  <div>
                    <h4 className="text-xs font-bold text-rose-500 uppercase tracking-wider mb-2 flex items-center gap-2">
                      <Circle size={8} fill="currentColor" /> {t('calendar.legend.exams')} ({selectedEvents.dayTests.length})
                    </h4>
                    <div className={selectedEvents.dayTests.length > 2 ? 'grid grid-cols-1 sm:grid-cols-2 gap-2' : 'space-y-2'}>
                      {selectedEvents.dayTests.map(test => {
                        const gradeLabel = test.cumLaude
                          ? '30L'
                          : (test.grade !== undefined && test.grade !== null && !isNaN(test.grade) ? `${test.grade}/${test.maxScore || 30}` : null);
                        return (
                          <button
                            key={test.id}
                            onClick={() => { closeModal(); navigate('/overview'); }}
                            className="w-full text-left bg-rose-500/10 hover:bg-rose-500/15 border border-rose-500/20 p-2.5 sm:p-3 rounded-lg transition-colors flex items-start justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-sm text-[var(--text-main)] truncate">{test.title}</div>
                              {test.subject && test.subject.toLowerCase() !== 'general' && (
                                <div className="text-xs text-[var(--text-muted)] truncate">{test.subject}</div>
                              )}
                            </div>
                            {gradeLabel && (
                              <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 shrink-0">
                                {gradeLabel}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {selectedEvents.dayProjects.length > 0 && (
                  <div>
                    <h4 className="text-xs font-bold text-purple-600 dark:text-purple-400 uppercase tracking-wider mb-2 flex items-center gap-2">
                      <Circle size={8} fill="currentColor" /> {t('calendar.legend.projects')}
                    </h4>
                    <div className="space-y-2">
                      {selectedEvents.dayProjects.map(p => (
                        <button
                          key={p.id}
                          onClick={() => { closeModal(); navigate('/overview'); }}
                          className="w-full text-left bg-purple-500/10 hover:bg-purple-500/15 border border-purple-500/25 p-3 rounded-lg transition-colors"
                        >
                          <div className="font-bold text-sm text-[var(--text-main)]">{p.title}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {selectedEvents.daySessions.length > 0 && (() => {
                  const totalPlannedMins = selectedEvents.daySessions.filter(s => !s.completed).reduce((sum, s) => sum + (s.durationMinutes || 0), 0);
                  return (
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <h4 className="text-xs font-bold text-amber-500 uppercase tracking-wider flex items-center gap-2">
                          <Clock size={11} /> {isItalian ? 'Sessioni di Studio' : 'Study Sessions'}
                        </h4>
                        {totalPlannedMins > 0 && (
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 font-bold">
                            ⏱ {formatDurationShort(totalPlannedMins)}
                          </span>
                        )}
                      </div>
                      <div className="space-y-2">
                        {selectedEvents.daySessions.map(s => {
                          const linkedExamTitle = s.testId ? realExamById.get(s.testId) : undefined;
                          return (
                            <div key={s.id} className="bg-amber-500/10 border border-amber-500/25 p-3 rounded-xl space-y-2 group">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className={`font-bold text-xs truncate ${s.completed ? 'line-through opacity-60' : 'text-[var(--text-main)]'}`}>{s.title}</div>
                                  <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                    <span className="text-[10px] font-mono text-[var(--text-muted)]">
                                      {s.durationMinutes} min {s.completed ? '· ✓' : ''}
                                    </span>
                                    {linkedExamTitle && (
                                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-500 border border-rose-500/20 truncate max-w-[140px]">
                                        🎓 {linkedExamTitle}
                                      </span>
                                    )}
                                  </div>
                                </div>
                                {!s.completed && (
                                  <button
                                    onClick={() => { closeModal(); navigate('/session', { state: { session: s } }); }}
                                    className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-[11px] font-bold flex items-center gap-1 shrink-0 transition-colors"
                                  >
                                    <Play size={11} fill="currentColor" /> {isItalian ? 'Avvia Focus' : 'Start Focus'}
                                  </button>
                                )}
                              </div>
                              {!s.completed && (
                                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-amber-500/15">
                                  <input
                                    type="date"
                                    value={normalizeDate(s.date)}
                                    onChange={(e) => e.target.value && updateSession(s.id, { date: e.target.value })}
                                    className="text-[10px] font-mono bg-transparent border border-amber-500/25 rounded px-1.5 py-0.5 text-[var(--text-muted)]"
                                    title={isItalian ? 'Sposta sessione' : 'Reschedule session'}
                                  />
                                  <button
                                    onClick={() => handleDeleteSessionWithUndo(s)}
                                    className="text-rose-500 p-1 hover:bg-rose-500/10 rounded"
                                    title={isItalian ? 'Elimina sessione' : 'Delete session'}
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                <div>
                  <h4 className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider mb-2 flex items-center gap-2">
                    <CheckCircle size={12} /> {t('calendar.legend.tasks')}
                  </h4>
                  <form onSubmit={handleModalTaskSubmit} className="space-y-2 mb-3">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        autoFocus
                        value={modalTaskTitle}
                        onChange={(e) => setModalTaskTitle(e.target.value)}
                        placeholder={t('tasks.addForDay')}
                        className="flex-1 min-w-0 bg-[var(--bg-input)] border border-[var(--border)] rounded-lg px-3 py-1.5 text-xs text-[var(--text-main)] focus:border-violet-500 outline-none"
                      />
                      <div className="flex bg-[var(--bg-input)] rounded-lg p-0.5 gap-0.5 border border-[var(--border)] shrink-0">
                        {(['low', 'medium', 'high'] as const).map(p => (
                          <button key={p} type="button" onClick={() => setModalPriority(p)} className={`w-5 h-5 rounded flex items-center justify-center ${modalPriority === p ? 'bg-[var(--bg-hover)] ring-1 ring-[var(--text-muted)]' : 'opacity-50'}`} title={t(`tasks.priority.${p}`)}>
                            <span className={`w-2 h-2 rounded-full ${getPriorityColor(p)}`} />
                          </button>
                        ))}
                      </div>
                      <button type="submit" disabled={!modalTaskTitle.trim()} className="p-1.5 bg-violet-600 hover:bg-violet-700 disabled:opacity-40 text-white rounded-lg shrink-0">
                        <Plus size={14} />
                      </button>
                    </div>
                    {activeTests.length > 0 && (
                      <select
                        value={modalTestId}
                        onChange={(e) => setModalTestId(e.target.value)}
                        className="w-full sm:w-auto text-[11px] bg-[var(--bg-input)] border border-[var(--border)] rounded-lg px-2 py-1 text-[var(--text-muted)] focus:border-violet-500 outline-none max-w-full"
                      >
                        <option value="">🎓 {isItalian ? 'Associa a una materia (opzionale)...' : 'Link to a subject (optional)...'}</option>
                        {activeTests.map(ex => (
                          <option key={ex.id} value={ex.id}>{formatExamLabel(ex)}</option>
                        ))}
                      </select>
                    )}
                  </form>

                  {selectedEvents.dayTasks.length === 0 ? (
                    <p className="text-sm text-[var(--text-muted)] italic">{t('calendar.empty')}</p>
                  ) : (
                    <div className="space-y-2">
                      {selectedEvents.dayTasks.map(task => {
                        const pStyle = getPriorityStyle(task.priority || 'medium');
                        const linkedExam = task.testId ? realExamMap.get(task.testId) : undefined;
                        const linkedExamTitle = linkedExam?.title;
                        return (
                          <div key={task.id} className={`flex items-center justify-between p-2 rounded-lg hover:bg-[var(--bg-input)] border border-transparent hover:border-[var(--border)] group transition-all ${task.completed ? 'opacity-50' : ''}`}>
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                              <button onClick={() => toggleTaskComplete(task.id)} className="text-[var(--text-muted)] hover:text-emerald-500 shrink-0">
                                {task.completed ? <CheckCircle size={16} className="text-emerald-500" /> : <Circle size={16} />}
                              </button>
                              <div className="min-w-0 flex-1">
                                <span className={`text-sm block truncate ${task.completed ? 'text-[var(--text-muted)] line-through' : 'text-[var(--text-main)]'}`}>{task.title}</span>
                                {(activeTests.length > 0 || linkedExam) && (linkedExamTitle || !task.completed) && (
                                  <div className="relative inline-flex items-center mt-0.5">
                                    <GraduationCap
                                      size={9}
                                      className={`pointer-events-none absolute left-1.5 ${linkedExamTitle ? 'text-rose-500' : 'text-[var(--text-muted)]'}`}
                                    />
                                    <select
                                      value={task.testId || ''}
                                      onChange={(e) => updateTaskSubject(task.id, e.target.value)}
                                      onClick={(e) => e.stopPropagation()}
                                      aria-label={isItalian ? 'Materia associata' : 'Linked subject'}
                                      title={isItalian ? 'Associa o cambia materia/esame' : 'Assign or change subject/exam'}
                                      className={`appearance-none cursor-pointer text-[9.5px] pl-4 pr-3.5 py-0.5 rounded outline-none max-w-[165px] truncate transition-colors ${
                                        linkedExamTitle
                                          ? 'font-medium bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/25 hover:bg-rose-500/20'
                                          : 'border border-dashed border-[var(--border)] text-[var(--text-muted)] hover:text-rose-500 hover:border-rose-500/40 bg-transparent hover:bg-rose-500/5 opacity-70 group-hover:opacity-100 group-focus-within:opacity-100'
                                      }`}
                                    >
                                      <option value="">
                                        {linkedExamTitle
                                          ? (isItalian ? '— Nessuna materia' : '— No subject')
                                          : (isItalian ? '+ Materia' : '+ Subject')}
                                      </option>
                                      {linkedExam && !activeTestIds.has(linkedExam.id) && (
                                        <option value={linkedExam.id}>
                                          {formatExamLabel(linkedExam)} ({isItalian ? 'passato' : 'past'})
                                        </option>
                                      )}
                                      {activeTests.map(ex => (
                                        <option key={ex.id} value={ex.id}>{formatExamLabel(ex)}</option>
                                      ))}
                                    </select>
                                    <ChevronDown
                                      size={8}
                                      className={`pointer-events-none absolute right-1 ${linkedExamTitle ? 'text-rose-500/70' : 'text-[var(--text-muted)]/70'}`}
                                    />
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0 ml-2">
                              {!task.completed && (
                                <>
                                  <button
                                    onClick={() => {
                                      closeModal();
                                      navigate('/session', { state: { taskId: task.id, taskTitle: task.title, testId: task.testId } });
                                    }}
                                    className="p-1.5 rounded-lg text-amber-500 hover:bg-amber-500/15 transition-colors"
                                    title={isItalian ? 'Avvia Focus su questa attività' : 'Start Focus on this task'}
                                  >
                                    <Play size={12} fill="currentColor" />
                                  </button>
                                  <input
                                    type="date"
                                    value={normalizeDate(task.date)}
                                    onChange={(e) => e.target.value && updateTaskDate(task.id, e.target.value)}
                                    className="text-[9px] font-mono bg-transparent border border-[var(--border)] rounded px-1 py-0.5 text-[var(--text-muted)] w-[90px]"
                                    title={isItalian ? 'Sposta data' : 'Reschedule'}
                                  />
                                  <button onClick={() => cycleTaskPriority(task)} className={`text-[9px] px-1.5 py-0.5 rounded border uppercase font-bold ${pStyle.bg} ${pStyle.text} ${pStyle.border}`}>
                                    {t(`tasks.priority.${task.priority || 'medium'}`)}
                                  </button>
                                </>
                              )}
                              <button onClick={() => handleDeleteTaskWithUndo(task)} className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 text-rose-500 p-1 hover:bg-rose-500/10 rounded">
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

        {/* Header with Month / Week / Agenda Switcher */}
        <div className="px-4 py-3 sm:p-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="hidden sm:flex p-2 bg-violet-500/10 text-violet-500 rounded-lg shrink-0"><CalIcon size={19} /></div>
            <h2 className="text-base sm:text-lg font-bold text-[var(--text-main)] capitalize truncate">
              {viewMode === 'agenda'
                ? (isItalian ? 'Agenda (21 giorni)' : 'Agenda (21 Days)')
                : currentDate.toLocaleDateString(locale, { month: 'long', year: 'numeric' })}
            </h2>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* View Mode Toggle */}
            <div className="flex bg-[var(--bg-input)] p-0.5 rounded-xl border border-[var(--border)] text-[11px] font-bold">
              {([
                { id: 'month', label: isItalian ? 'Mese' : 'Month', icon: LayoutGrid },
                { id: 'week', label: isItalian ? 'Settimana' : 'Week', icon: Columns3 },
                { id: 'agenda', label: 'Agenda', icon: List },
              ] as const).map(v => (
                <button
                  key={v.id}
                  onClick={() => setViewMode(v.id)}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg transition-colors ${
                    viewMode === v.id ? 'bg-[var(--bg-card)] text-[var(--text-main)] shadow-sm' : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  }`}
                >
                  <v.icon size={12} />
                  <span className="hidden sm:inline">{v.label}</span>
                </button>
              ))}
            </div>

            {viewMode !== 'agenda' && (
              <div className="flex items-center gap-1">
                {(!isCurrentMonth || mobileSelectedDate.toDateString() !== today.toDateString()) && (
                  <button onClick={goToToday} className="px-2.5 py-1.5 text-[11px] font-bold rounded-lg bg-violet-500/15 text-violet-400 border border-violet-500/25 hover:bg-violet-500 hover:text-white transition-colors">
                    {t('tasks.today')}
                  </button>
                )}
                <button onClick={prevPeriod} className="p-2 hover:bg-[var(--bg-input)] rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)]" aria-label="Previous"><ChevronLeft size={18} /></button>
                <button onClick={nextPeriod} className="p-2 hover:bg-[var(--bg-input)] rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)]" aria-label="Next"><ChevronRight size={18} /></button>
              </div>
            )}
          </div>
        </div>

        {/* MONTH VIEW */}
        {viewMode === 'month' && (
          <>
            <div className="grid grid-cols-7 border-b border-[var(--border)] bg-[var(--bg-input)]/70">
              {weekDays.map((day, idx) => (
                <div key={day} className="py-2 text-center text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <span className="sm:hidden">{weekDaysShort[idx]}</span>
                  <span className="hidden sm:inline">{day}</span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 bg-[var(--bg-card)] select-none" onTouchStart={handleGridTouchStart} onTouchEnd={handleGridTouchEnd}>
              {Array.from({ length: startDay }).map((_, i) => (
                <div key={`empty-${i}`} className="h-12 sm:h-32 md:h-40 bg-[var(--bg-main)]/20 border-r border-b border-[var(--border)]/60" />
              ))}
              {Array.from({ length: daysInMonth }, (_, idx) => {
                const day = idx + 1;
                const cellDate = new Date(year, month, day);
                const dateStr = formatDateStr(cellDate);
                const { dayTasks, dayTests, dayProjects, daySessions, dueCardsCount } = getEventsForDateStr(dateStr);
                const isToday = dateStr === todayStr;
                const isMobileSelected = formatDateStr(mobileSelectedDate) === dateStr;
                const totalCount = dayTests.length + dayProjects.length + dayTasks.length + daySessions.length;

                // Build crisp, non-squishing desktop rows with smart grouping for multiple exams
                const otherCount = dayProjects.length + daySessions.length + dayTasks.length;
                const cellRows: { key: string; underlying: number; node: React.ReactNode }[] = [];

                if (dayTests.length > 0) {
                  const shouldGroupExams = dayTests.length > 2 || (dayTests.length === 2 && otherCount > 2);
                  if (!shouldGroupExams) {
                    dayTests.forEach(test => {
                      cellRows.push({
                        key: `test-${test.id}`,
                        underlying: 1,
                        node: (
                          <div
                            title={test.title}
                            className="shrink-0 text-[10px] leading-tight bg-rose-500/10 text-rose-600 dark:text-rose-400 px-1.5 py-0.5 rounded border border-rose-500/25 truncate font-bold"
                          >
                            🎓 {test.title}
                          </div>
                        ),
                      });
                    });
                  } else {
                    const directShown = otherCount === 0 && dayTests.length > 2 ? 2 : 1;
                    dayTests.slice(0, directShown).forEach(test => {
                      cellRows.push({
                        key: `test-${test.id}`,
                        underlying: 1,
                        node: (
                          <div
                            title={test.title}
                            className="shrink-0 text-[10px] leading-tight bg-rose-500/10 text-rose-600 dark:text-rose-400 px-1.5 py-0.5 rounded border border-rose-500/25 truncate font-bold"
                          >
                            🎓 {test.title}
                          </div>
                        ),
                      });
                    });
                    const remainingExams = dayTests.length - directShown;
                    cellRows.push({
                      key: `tests-group-${dateStr}`,
                      underlying: remainingExams,
                      node: (
                        <div
                          title={dayTests.map(ex => ex.title).join(', ')}
                          className="shrink-0 text-[10px] leading-tight bg-rose-500/15 text-rose-600 dark:text-rose-300 px-1.5 py-0.5 rounded border border-rose-500/30 truncate font-bold"
                        >
                          🎓 +{remainingExams} {isItalian ? (remainingExams === 1 ? 'altro esame' : 'altri esami') : (remainingExams === 1 ? 'more exam' : 'more exams')}
                        </div>
                      ),
                    });
                  }
                }

                dayProjects.forEach(p => {
                  cellRows.push({
                    key: `proj-${p.id}`,
                    underlying: 1,
                    node: (
                      <div
                        title={p.title}
                        className="shrink-0 text-[10px] leading-tight bg-purple-500/10 text-purple-600 dark:text-purple-400 px-1.5 py-0.5 rounded border border-purple-500/25 truncate font-bold"
                      >
                        📁 {p.title}
                      </div>
                    ),
                  });
                });

                daySessions.forEach(s => {
                  cellRows.push({
                    key: `sess-${s.id}`,
                    underlying: 1,
                    node: (
                      <div
                        title={`${s.title} (${s.durationMinutes}m)`}
                        className={`shrink-0 text-[10px] leading-tight px-1.5 py-0.5 rounded border truncate font-semibold ${
                          s.completed
                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 opacity-75'
                            : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25'
                        }`}
                      >
                        ⏱ {s.title}
                      </div>
                    ),
                  });
                });

                dayTasks.forEach(task => {
                  cellRows.push({
                    key: `task-${task.id}`,
                    underlying: 1,
                    node: (
                      <div
                        title={task.title}
                        className={`shrink-0 text-[10px] leading-tight px-1 py-0.5 flex items-center gap-1.5 rounded min-w-0 overflow-hidden ${
                          task.completed ? 'text-[var(--text-muted)] line-through opacity-60' : 'text-[var(--text-main)]'
                        }`}
                      >
                        <div className={`min-w-[4px] h-[4px] rounded-full shrink-0 ${task.completed ? 'bg-[var(--text-muted)]' : getPriorityColor(task.priority)}`} />
                        <span className="truncate min-w-0">{task.title}</span>
                      </div>
                    ),
                  });
                });

                const MAX_VISIBLE_ROWS = 4;
                const hasOverflow = cellRows.length > MAX_VISIBLE_ROWS;
                const visibleRows = hasOverflow ? cellRows.slice(0, MAX_VISIBLE_ROWS - 1) : cellRows;
                const hiddenUnderlyingCount = hasOverflow
                  ? cellRows.slice(MAX_VISIBLE_ROWS - 1).reduce((sum, r) => sum + r.underlying, 0)
                  : 0;

                return (
                  <div
                    key={day}
                    onClick={() => handleDayOpen(cellDate)}
                    className={`h-12 sm:h-32 md:h-40 border-r border-b border-[var(--border)]/60 p-1 sm:p-1.5 transition-colors hover:bg-[var(--bg-hover)] relative group cursor-pointer flex flex-col items-center justify-center sm:items-stretch sm:justify-start overflow-hidden ${isToday ? 'sm:bg-violet-500/5' : ''} ${isMobileSelected ? 'bg-violet-500/10 sm:bg-transparent' : ''}`}
                  >
                    <div className="flex justify-center sm:justify-between items-center sm:items-start sm:mb-1 sm:px-1 w-full shrink-0">
                      <span className={`text-xs font-mono font-bold w-7 h-7 sm:w-6 sm:h-6 flex items-center justify-center rounded-full ${isToday ? 'bg-violet-500 text-white shadow-sm' : isMobileSelected ? 'ring-2 ring-violet-400 bg-violet-500/20 text-violet-700 dark:text-violet-300 sm:ring-0 sm:bg-transparent sm:text-[var(--text-muted)]' : 'text-[var(--text-main)] sm:text-[var(--text-muted)]'}`}>
                        {day}
                      </span>
                      {dueCardsCount > 0 && (
                        <span className="hidden sm:inline-flex items-center gap-0.5 text-[9px] font-mono px-1 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                          🃏{dueCardsCount}
                        </span>
                      )}
                    </div>

                    {/* Mobile indicators (rounded bars for event badges, dots for priority tasks) */}
                    <div className="flex sm:hidden items-center justify-center gap-0.5 h-2 mt-0.5">
                      {dayTests.length > 0 && <span className="w-2 h-1.5 rounded-sm bg-rose-500" />}
                      {dayProjects.length > 0 && <span className="w-2 h-1.5 rounded-sm bg-purple-500" />}
                      {daySessions.length > 0 && <span className="w-2 h-1.5 rounded-sm bg-amber-500" />}
                      {dueCardsCount > 0 && <span className="w-2 h-1.5 rounded-sm bg-emerald-500" />}
                      {dayTasks.slice(0, 2).map(tk => (
                        <span key={tk.id} className={`w-1.5 h-1.5 rounded-full ${tk.completed ? 'bg-[var(--text-muted)] opacity-40' : getPriorityColor(tk.priority)}`} />
                      ))}
                      {totalCount > 4 && <span className="w-1 h-1 rounded-full bg-[var(--text-muted)] opacity-60" />}
                    </div>

                    {/* Desktop pills (non-shrinking, capped cleanly with +N more) */}
                    <div className="hidden sm:flex flex-1 min-h-0 flex-col gap-1 overflow-hidden">
                      {visibleRows.map(row => (
                        <React.Fragment key={row.key}>{row.node}</React.Fragment>
                      ))}
                      {hasOverflow && hiddenUnderlyingCount > 0 && (
                        <div className="shrink-0 text-[9.5px] leading-tight font-mono font-semibold text-[var(--text-muted)] bg-[var(--bg-input)] border border-[var(--border)] px-1.5 py-0.5 rounded text-center truncate">
                          +{hiddenUnderlyingCount} {isItalian ? (hiddenUnderlyingCount === 1 ? 'altro' : 'altri') : 'more'}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* WEEK VIEW */}
        {viewMode === 'week' && (
          <div className="grid grid-cols-1 sm:grid-cols-7 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border)]">
            {weekDates.map(d => {
              const dStr = formatDateStr(d);
              const ev = getEventsForDateStr(dStr);
              const isToday = dStr === todayStr;
              return (
                <div key={dStr} onClick={() => handleDayOpen(d, true)} className={`p-3 min-h-[120px] sm:min-h-[340px] cursor-pointer hover:bg-[var(--bg-hover)]/40 transition-colors space-y-2 ${isToday ? 'bg-violet-500/5' : ''}`}>
                  <div className="flex items-center justify-between">
                    <span className={`text-xs font-bold capitalize ${isToday ? 'text-violet-400' : 'text-[var(--text-main)]'}`}>
                      {d.toLocaleDateString(locale, { weekday: 'short', day: 'numeric' })}
                    </span>
                    {ev.dueCardsCount > 0 && (
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">🃏 {ev.dueCardsCount}</span>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    {(ev.dayTests.length > 3 ? ev.dayTests.slice(0, 2) : ev.dayTests).map(test => (
                      <div key={test.id} title={test.title} className="text-[11px] bg-rose-500/10 text-rose-600 dark:text-rose-400 px-2 py-1 rounded-lg border border-rose-500/25 font-bold truncate">🎓 {test.title}</div>
                    ))}
                    {ev.dayTests.length > 3 && (
                      <div title={ev.dayTests.map(ex => ex.title).join(', ')} className="text-[11px] bg-rose-500/15 text-rose-600 dark:text-rose-300 px-2 py-1 rounded-lg border border-rose-500/30 font-bold truncate">
                        🎓 +{ev.dayTests.length - 2} {isItalian ? 'altri esami' : 'more exams'}
                      </div>
                    )}
                    {ev.dayProjects.map(p => (
                      <div key={p.id} className="text-[11px] bg-purple-500/10 text-purple-600 dark:text-purple-400 px-2 py-1 rounded-lg border border-purple-500/25 font-bold truncate">📁 {p.title}</div>
                    ))}
                    {ev.daySessions.map(s => (
                      <div
                        key={s.id}
                        className={`text-[11px] px-2 py-1 rounded-lg border font-semibold truncate ${
                          s.completed
                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 opacity-75'
                            : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25'
                        }`}
                      >
                        ⏱ {s.title} ({s.durationMinutes}m)
                      </div>
                    ))}
                    {ev.dayTasks.map(tk => (
                      <div key={tk.id} className={`text-[11px] flex items-center gap-1.5 ${tk.completed ? 'line-through text-[var(--text-muted)] opacity-60' : 'text-[var(--text-main)]'}`}>
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${tk.completed ? 'bg-[var(--text-muted)]' : getPriorityColor(tk.priority)}`} />
                        <span className="truncate">{tk.title}</span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* AGENDA VIEW */}
        {viewMode === 'agenda' && (
          <div className="divide-y divide-[var(--border)]">
            {agendaDays.map(day => {
              const dt = new Date(`${day.dateStr}T00:00:00`);
              const isToday = day.dateStr === todayStr;
              return (
                <div key={day.dateStr} className={`p-4 space-y-2.5 ${isToday ? 'bg-violet-500/5' : ''}`}>
                  <div className="flex items-center justify-between">
                    <h3 className={`text-sm font-bold capitalize ${isToday ? 'text-violet-400' : 'text-[var(--text-main)]'}`}>
                      {dt.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}
                      {isToday && <span className="ml-2 text-[10px] font-mono px-2 py-0.5 rounded-full bg-violet-500/20 text-violet-700 dark:text-violet-300">{t('tasks.today')}</span>}
                    </h3>
                    {day.dueCardsCount > 0 && (
                      <button onClick={() => navigate('/cards', { state: { startInterleaved: true } })} className="text-[11px] font-mono px-2 py-0.5 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/25 shrink-0">
                        🃏 {day.dueCardsCount} {isItalian ? 'flashcard' : 'cards'}
                      </button>
                    )}
                  </div>
                  <div className="grid sm:grid-cols-2 gap-2">
                    {day.dayTests.map(test => (
                      <button key={test.id} onClick={() => navigate('/overview')} className="text-left p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs font-bold text-rose-700 dark:text-rose-300 truncate">🎓 {test.title}</button>
                    ))}
                    {day.dayProjects.map(p => (
                      <button key={p.id} onClick={() => navigate('/overview')} className="text-left p-2.5 rounded-xl bg-purple-500/10 border border-purple-500/25 text-xs font-bold text-purple-700 dark:text-purple-300 truncate">📁 {p.title}</button>
                    ))}
                    {day.daySessions.map(s => {
                      const linkedExamTitle = s.testId ? realExamById.get(s.testId) : undefined;
                      return (
                        <div key={s.id} className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <span className={`font-semibold block truncate ${s.completed ? 'line-through opacity-60' : 'text-amber-600 dark:text-amber-400'}`}>⏱ {s.title} ({s.durationMinutes}m)</span>
                            {linkedExamTitle && <span className="text-[9px] text-rose-500 truncate block">🎓 {linkedExamTitle}</span>}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {!s.completed && (
                              <button onClick={() => navigate('/session', { state: { session: s } })} className="px-2 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-bold text-[10px] flex items-center gap-1">
                                <Play size={10} fill="currentColor" /> {isItalian ? 'Focus' : 'Start'}
                              </button>
                            )}
                            <button onClick={() => handleDeleteSessionWithUndo(s)} className="text-[var(--text-muted)] hover:text-rose-500 p-1"><Trash2 size={12} /></button>
                          </div>
                        </div>
                      );
                    })}
                    {day.dayTasks.map(tk => {
                      const linkedExamTitle = tk.testId ? realExamById.get(tk.testId) : undefined;
                      return (
                        <div key={tk.id} className="p-2.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border)] flex items-center justify-between gap-2 text-xs">
                          <button onClick={() => toggleTaskComplete(tk.id)} className="flex items-center gap-2 min-w-0 text-left flex-1">
                            {tk.completed ? <CheckCircle size={15} className="text-emerald-500 shrink-0" /> : <Circle size={15} className="text-[var(--text-muted)] shrink-0" />}
                            <div className="min-w-0">
                              <span className={`flex items-center gap-1.5 truncate ${tk.completed ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-main)]'}`}>
                                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${tk.completed ? 'bg-[var(--text-muted)]' : getPriorityColor(tk.priority)}`} />
                                <span className="truncate">{tk.title}</span>
                              </span>
                              {linkedExamTitle && <span className="text-[9px] text-rose-500 truncate block">🎓 {linkedExamTitle}</span>}
                            </div>
                          </button>
                          <div className="flex items-center gap-1 shrink-0">
                            {!tk.completed && (
                              <button
                                onClick={() => navigate('/session', { state: { taskId: tk.id, taskTitle: tk.title, testId: tk.testId } })}
                                className="p-1 text-amber-500 hover:bg-amber-500/15 rounded-lg"
                                title={isItalian ? 'Avvia Focus' : 'Start Focus'}
                              >
                                <Play size={12} fill="currentColor" />
                              </button>
                            )}
                            <button onClick={() => handleDeleteTaskWithUndo(tk)} className="text-[var(--text-muted)] hover:text-rose-500 p-1"><Trash2 size={13} /></button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Legend */}
        <div className="px-4 py-2.5 border-t border-[var(--border)] flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 text-[10px] text-[var(--text-muted)] sm:justify-end">
          {viewMode === 'month' && (
            <span className="sm:hidden text-[10px] opacity-60 text-center">
              {isItalian ? '← Scorri per cambiare mese →' : '← Swipe to switch month →'}
            </span>
          )}
          <div className="flex flex-wrap items-center justify-center sm:justify-end gap-x-2.5 gap-y-1.5">
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/25 font-semibold">
              🎓 {t('calendar.legend.exams')}
            </span>
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/25 font-semibold">
              📁 {t('calendar.legend.projects')}
            </span>
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/25 font-semibold">
              ⏱ {isItalian ? 'Sessioni' : 'Sessions'}
            </span>
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 font-semibold">
              🃏 Flashcards
            </span>

            <span className="hidden sm:inline-block h-3.5 w-px bg-[var(--border)] mx-0.5" aria-hidden="true" />

            <span className="inline-flex flex-wrap items-center gap-2">
              <span className="font-semibold text-[var(--text-main)]/80">{t('calendar.legend.tasks')}:</span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                {t('tasks.priority.high')}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                {t('tasks.priority.medium')}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />
                {t('tasks.priority.low')}
              </span>
            </span>
          </div>
        </div>
      </div>

      {/* MOBILE INLINE SELECTED-DAY AGENDA (Month view) */}
      {viewMode === 'month' && (
        <section className="sm:hidden bg-[var(--bg-card)] border border-[var(--border)] rounded-2xl p-4 shadow-sm space-y-4 animate-fade-in">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border)]">
            <h3 className="text-base font-bold text-[var(--text-main)] capitalize truncate">
              {mobileSelectedDate.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}
            </h3>
            <span className="text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-violet-500/10 text-violet-400 border border-violet-500/20 shrink-0">
              {mobileTotalEvents} {isItalian ? (mobileTotalEvents === 1 ? 'evento' : 'eventi') : (mobileTotalEvents === 1 ? 'item' : 'items')}
            </span>
          </div>

          {mobileEvents.dueCardsCount > 0 && (
            <button
              onClick={() => navigate('/cards', { state: { startInterleaved: true } })}
              className="w-full p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-between text-xs font-bold text-emerald-700 dark:text-emerald-400"
            >
              <span>🃏 {mobileEvents.dueCardsCount} {isItalian ? 'Flashcard oggi' : 'Cards due'}</span>
              <span>{isItalian ? 'Studia →' : 'Study →'}</span>
            </button>
          )}

          <form onSubmit={handleInlineTaskSubmit} className="space-y-2">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={inlineTaskTitle}
                onChange={(e) => setInlineTaskTitle(e.target.value)}
                placeholder={t('tasks.addForDay')}
                className="flex-1 min-w-0 bg-[var(--bg-input)] border border-[var(--border)] rounded-xl px-3 py-2 text-sm text-[var(--text-main)] focus:border-violet-500 outline-none"
              />
              <button
                type="button"
                onClick={() => setInlinePriority(p => (p === 'low' ? 'medium' : p === 'medium' ? 'high' : 'low'))}
                className="h-10 px-2.5 bg-[var(--bg-input)] border border-[var(--border)] rounded-xl flex items-center shrink-0"
              >
                <span className={`w-2.5 h-2.5 rounded-full ${getPriorityColor(inlinePriority)}`} />
              </button>
              <button type="submit" disabled={!inlineTaskTitle.trim()} className="w-10 h-10 bg-violet-600 disabled:opacity-40 text-white rounded-xl flex items-center justify-center shrink-0">
                <Plus size={18} />
              </button>
            </div>
            {activeTests.length > 0 && (
              <select
                value={inlineTestId}
                onChange={(e) => setInlineTestId(e.target.value)}
                className="w-full text-xs bg-[var(--bg-input)] border border-[var(--border)] rounded-xl px-3 py-1.5 text-[var(--text-muted)] focus:border-violet-500 outline-none"
              >
                <option value="">🎓 {isItalian ? 'Materia (opzionale)...' : 'Subject (optional)...'}</option>
                {activeTests.map(ex => (
                  <option key={ex.id} value={ex.id}>{formatExamLabel(ex)}</option>
                ))}
              </select>
            )}
          </form>

          {mobileTotalEvents === 0 ? (
            <p className="text-xs text-[var(--text-muted)] italic text-center py-4 opacity-75">{t('calendar.empty')}</p>
          ) : (
            <div className="space-y-2.5">
              {mobileEvents.dayTests.map(test => (
                <button key={test.id} onClick={() => navigate('/overview')} className="w-full text-left bg-rose-500/10 border border-rose-500/25 p-3 rounded-xl">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">{t('calendar.legend.exams')}</div>
                  <div className="font-bold text-sm text-[var(--text-main)] truncate">{test.title}</div>
                </button>
              ))}
              {mobileEvents.dayProjects.map(p => (
                <button key={p.id} onClick={() => navigate('/overview')} className="w-full text-left bg-purple-500/10 border border-purple-500/25 p-3 rounded-xl">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-purple-600 dark:text-purple-400">{t('calendar.legend.projects')}</div>
                  <div className="font-bold text-sm text-[var(--text-main)] truncate">{p.title}</div>
                </button>
              ))}
              {mobileEvents.daySessions.map(s => {
                const linkedExamTitle = s.testId ? realExamById.get(s.testId) : undefined;
                return (
                  <div key={s.id} className="bg-amber-500/10 border border-amber-500/25 p-3 rounded-xl flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                        {isItalian ? 'Sessione' : 'Session'} · {s.durationMinutes}m
                      </div>
                      <div className={`font-bold text-sm truncate ${s.completed ? 'line-through opacity-60' : 'text-[var(--text-main)]'}`}>{s.title}</div>
                      {linkedExamTitle && <div className="text-[10px] text-rose-500 truncate">🎓 {linkedExamTitle}</div>}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {!s.completed && (
                        <button onClick={() => navigate('/session', { state: { session: s } })} className="px-3 py-1.5 rounded-lg bg-amber-500 text-black text-xs font-bold flex items-center gap-1">
                          <Play size={11} fill="currentColor" /> {isItalian ? 'Focus' : 'Start'}
                        </button>
                      )}
                      <button onClick={() => handleDeleteSessionWithUndo(s)} className="text-rose-500 p-1.5 hover:bg-rose-500/10 rounded-lg">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
              {mobileEvents.dayTasks.map(task => {
                const pStyle = getPriorityStyle(task.priority || 'medium');
                const linkedExam = task.testId ? realExamMap.get(task.testId) : undefined;
                const linkedExamTitle = linkedExam?.title;
                return (
                  <div key={task.id} className={`flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border)] ${task.completed ? 'opacity-55' : ''}`}>
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <button onClick={() => toggleTaskComplete(task.id)} className="text-[var(--text-muted)] hover:text-emerald-500 shrink-0 p-0.5">
                        {task.completed ? <CheckCircle size={18} className="text-emerald-500" /> : <Circle size={18} />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <span className={`text-sm break-words block ${task.completed ? 'text-[var(--text-muted)] line-through' : 'text-[var(--text-main)]'}`}>{task.title}</span>
                        {(activeTests.length > 0 || linkedExam) && (linkedExamTitle || !task.completed) && (
                          <div className="relative inline-flex items-center mt-1">
                            <GraduationCap
                              size={10}
                              className={`pointer-events-none absolute left-1.5 ${linkedExamTitle ? 'text-rose-500' : 'text-[var(--text-muted)]'}`}
                            />
                            <select
                              value={task.testId || ''}
                              onChange={(e) => updateTaskSubject(task.id, e.target.value)}
                              onClick={(e) => e.stopPropagation()}
                              aria-label={isItalian ? 'Materia associata' : 'Linked subject'}
                              className={`appearance-none cursor-pointer text-[10px] pl-5 pr-4 py-0.5 rounded-md outline-none max-w-[175px] truncate transition-colors ${
                                linkedExamTitle
                                  ? 'font-medium bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/25'
                                  : 'border border-dashed border-[var(--border)] text-[var(--text-muted)] bg-transparent'
                              }`}
                            >
                              <option value="">
                                {linkedExamTitle
                                  ? (isItalian ? '— Nessuna materia' : '— No subject')
                                  : (isItalian ? '+ Materia' : '+ Subject')}
                              </option>
                              {linkedExam && !activeTestIds.has(linkedExam.id) && (
                                <option value={linkedExam.id}>
                                  {formatExamLabel(linkedExam)} ({isItalian ? 'passato' : 'past'})
                                </option>
                              )}
                              {activeTests.map(ex => (
                                <option key={ex.id} value={ex.id}>{formatExamLabel(ex)}</option>
                              ))}
                            </select>
                            <ChevronDown
                              size={9}
                              className={`pointer-events-none absolute right-1 ${linkedExamTitle ? 'text-rose-500/70' : 'text-[var(--text-muted)]/70'}`}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {!task.completed && (
                        <>
                          <button
                            onClick={() => navigate('/session', { state: { taskId: task.id, taskTitle: task.title, testId: task.testId } })}
                            className="p-1.5 text-amber-500 hover:bg-amber-500/15 rounded-lg"
                            title={isItalian ? 'Avvia Focus' : 'Start Focus'}
                          >
                            <Play size={13} fill="currentColor" />
                          </button>
                          <button onClick={() => cycleTaskPriority(task)} className={`text-[9px] px-1.5 py-0.5 rounded border uppercase font-bold ${pStyle.bg} ${pStyle.text} ${pStyle.border}`}>
                            {t(`tasks.priority.${task.priority || 'medium'}`)}
                          </button>
                        </>
                      )}
                      <button onClick={() => handleDeleteTaskWithUndo(task)} className="text-rose-400 p-1.5 hover:bg-rose-500/10 rounded-lg">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};

export default CalendarWidget;
