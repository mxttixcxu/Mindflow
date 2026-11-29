import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Calendar as CalIcon, Circle, X, CheckCircle, Trash2, Plus } from 'lucide-react';
import { useStudy, generateId } from '../context/StudyContext';
import { normalizeDate } from '../utils/dateUtils';
import { Task } from '../types';

interface CalendarWidgetProps {
  onDaySelect?: (isOpen: boolean) => void;
}

const CalendarWidget: React.FC<CalendarWidgetProps> = ({ onDaySelect }) => {
  const { tasks, tests, projects, addTask, deleteTask, toggleTaskComplete, updateTaskPriority, settings, t, setIsSoundMenuOpen } = useStudy();
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [mobileSelectedDate, setMobileSelectedDate] = useState<Date>(() => new Date());
  const [modalTaskTitle, setModalTaskTitle] = useState('');
  const [modalPriority, setModalPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [inlineTaskTitle, setInlineTaskTitle] = useState('');
  const [inlinePriority, setInlinePriority] = useState<'low' | 'medium' | 'high'>('medium');
  const touchStartXRef = useRef<number | null>(null);

  const isItalian = settings.language === 'it';
  const locale = isItalian ? 'it-IT' : 'en-US';

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const rawFirstDay = new Date(year, month, 1).getDay(); // 0 = Sun
  const startDay = isItalian ? (rawFirstDay === 0 ? 6 : rawFirstDay - 1) : rawFirstDay;

  const weekDays = isItalian
    ? ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom']
    : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const weekDaysShort = isItalian
    ? ['L', 'M', 'M', 'G', 'V', 'S', 'D']
    : ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

  const prevMonth = () => setCurrentDate(new Date(year, month - 1, 1));
  const nextMonth = () => setCurrentDate(new Date(year, month + 1, 1));
  const goToToday = () => {
    const now = new Date();
    setCurrentDate(now);
    setMobileSelectedDate(now);
  };

  const closeModal = () => {
    setSelectedDate(null);
    setModalTaskTitle('');
    setModalPriority('medium');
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

  const getPriorityColor = (p?: 'low' | 'medium' | 'high') => {
    switch (p) {
      case 'high': return 'bg-rose-500';
      case 'low': return 'bg-blue-400';
      default: return 'bg-violet-500';
    }
  };

  const getPriorityStyle = (p?: 'low' | 'medium' | 'high') => {
    switch (p) {
      case 'high': return { bg: 'bg-rose-500/10', text: 'text-rose-500', border: 'border-rose-500/20' };
      case 'low': return { bg: 'bg-blue-500/10', text: 'text-blue-500', border: 'border-blue-500/20' };
      default: return { bg: 'bg-violet-500/10', text: 'text-violet-500', border: 'border-violet-500/20' };
    }
  };

  const getEventsForDate = (targetYear: number, targetMonth: number, day: number) => {
    const dateStr = `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

    const dayTasks = tasks
      .filter(task => task.date && task.date !== 'null' && normalizeDate(task.date) === dateStr)
      .sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        const pVal = { high: 0, medium: 1, low: 2 };
        const pA = pVal[a.priority || 'medium'];
        const pB = pVal[b.priority || 'medium'];
        if (pA !== pB) return pA - pB;
        return (a.order ?? 0) - (b.order ?? 0);
      });

    const dayTests = tests.filter(test => test.date && normalizeDate(test.date) === dateStr);
    const dayProjects = projects.filter(proj => proj.deadline && normalizeDate(proj.deadline) === dateStr && !proj.completed);

    return { dayTasks, dayTests, dayProjects, dateStr };
  };

  const handleDayClick = (day: number) => {
    const date = new Date(year, month, day);
    setMobileSelectedDate(date);
    setIsSoundMenuOpen(false);
    // On mobile (< 640px), update the inline iOS agenda below the grid; on desktop/tablet open modal
    if (typeof window !== 'undefined' && window.innerWidth >= 640) {
      setSelectedDate(date);
      setModalTaskTitle('');
      setModalPriority('medium');
      if (onDaySelect) onDaySelect(true);
    }
  };

  const cycleTaskPriority = (task: Task) => {
    const current = task.priority || 'medium';
    const next = current === 'low' ? 'medium' : current === 'medium' ? 'high' : 'low';
    updateTaskPriority(task.id, next);
  };

  const addTaskForDate = (targetDate: Date, title: string, priority: 'low' | 'medium' | 'high') => {
    if (!title.trim()) return;
    const dStr = `${targetDate.getFullYear()}-${String(targetDate.getMonth() + 1).padStart(2, '0')}-${String(targetDate.getDate()).padStart(2, '0')}`;
    addTask({
      id: generateId(),
      title: title.trim(),
      completed: false,
      date: dStr,
      priority
    });
  };

  const handleModalTaskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalTaskTitle.trim() || !selectedDate) return;
    addTaskForDate(selectedDate, modalTaskTitle, modalPriority);
    setModalTaskTitle('');
  };

  const handleInlineTaskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inlineTaskTitle.trim()) return;
    addTaskForDate(mobileSelectedDate, inlineTaskTitle, inlinePriority);
    setInlineTaskTitle('');
  };

  const handleGridTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0].clientX;
  };

  const handleGridTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null) return;
    const dx = e.changedTouches[0].clientX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(dx) > 55) {
      if (dx < 0) nextMonth();
      else prevMonth();
    }
  };

  const today = new Date();
  const isCurrentMonth = today.getFullYear() === year && today.getMonth() === month;

  const selectedEvents = selectedDate
    ? getEventsForDate(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate())
    : null;

  const mobileEvents = getEventsForDate(
    mobileSelectedDate.getFullYear(),
    mobileSelectedDate.getMonth(),
    mobileSelectedDate.getDate()
  );
  const mobileTotalEvents = mobileEvents.dayTests.length + mobileEvents.dayProjects.length + mobileEvents.dayTasks.length;

  return (
    <div className="space-y-4">
      <div className="w-full bg-[var(--bg-card)] border border-[var(--border)] rounded-2xl shadow-sm overflow-hidden animate-fade-in">
        {/* Desktop Day Detail Modal via Portal */}
        {selectedDate && selectedEvents && createPortal(
          <div
            onClick={closeModal}
            className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 animate-fade-in"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-[var(--bg-card)] w-full max-w-md rounded-t-3xl sm:rounded-2xl border-t sm:border border-[var(--border)] shadow-2xl overflow-hidden flex flex-col max-h-[85dvh]"
            >
              <div className="w-10 h-1 rounded-full bg-[var(--border)] mx-auto mt-2.5 sm:hidden" />
              <div className="px-5 py-3.5 sm:p-4 border-b border-[var(--border)] flex justify-between items-center bg-[var(--bg-card)]">
                <h3 className="text-base sm:text-lg font-bold text-[var(--text-main)] flex items-center gap-2 capitalize truncate pr-2">
                  <CalIcon size={18} className="text-violet-500 shrink-0" />
                  <span className="truncate">{selectedDate.toLocaleDateString(locale, { weekday: 'long', month: 'long', day: 'numeric' })}</span>
                </h3>
                <button
                  onClick={closeModal}
                  className="p-2 hover:bg-[var(--bg-input)] rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors shrink-0"
                  aria-label="Close"
                >
                  <X size={20} />
                </button>
              </div>

              <div className="p-4 sm:p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] overflow-y-auto custom-scrollbar space-y-5 sm:space-y-6">
                {selectedEvents.dayTests.length > 0 && (
                  <div>
                    <h4 className="text-xs font-bold text-rose-500 uppercase tracking-wider mb-2 flex items-center gap-2">
                      <Circle size={8} fill="currentColor" /> {t('calendar.legend.exams')}
                    </h4>
                    <div className="space-y-2">
                      {selectedEvents.dayTests.map(test => (
                        <div key={test.id} className="bg-rose-500/10 border border-rose-500/20 p-3 rounded-lg">
                          <div className="font-bold text-sm text-[var(--text-main)]">{test.title}</div>
                          {test.subject && <div className="text-xs text-[var(--text-muted)]">{test.subject}</div>}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {selectedEvents.dayProjects.length > 0 && (
                  <div>
                    <h4 className="text-xs font-bold text-violet-500 uppercase tracking-wider mb-2 flex items-center gap-2">
                      <Circle size={8} fill="currentColor" /> {t('calendar.legend.projects')}
                    </h4>
                    <div className="space-y-2">
                      {selectedEvents.dayProjects.map(p => (
                        <div key={p.id} className="bg-violet-500/10 border border-violet-500/20 p-3 rounded-lg">
                          <div className="font-bold text-sm text-[var(--text-main)]">{p.title}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <h4 className="text-xs font-bold text-blue-400 uppercase tracking-wider mb-2 flex items-center gap-2">
                    <Circle size={8} fill="currentColor" /> {t('calendar.legend.tasks')}
                  </h4>
                  <form onSubmit={handleModalTaskSubmit} className="flex items-center gap-2 mb-3">
                    <input
                      type="text"
                      autoFocus
                      value={modalTaskTitle}
                      onChange={(e) => setModalTaskTitle(e.target.value)}
                      placeholder={t('tasks.addForDay')}
                      className="flex-1 bg-[var(--bg-input)] border border-[var(--border)] rounded-lg px-3 py-1.5 text-xs text-[var(--text-main)] focus:border-violet-500 outline-none"
                    />
                    <div className="flex bg-[var(--bg-input)] rounded-lg p-0.5 gap-0.5 border border-[var(--border)]">
                      {(['low', 'medium', 'high'] as const).map(p => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setModalPriority(p)}
                          className={`w-5 h-5 rounded flex items-center justify-center transition-all ${modalPriority === p ? 'bg-[var(--bg-hover)] ring-1 ring-[var(--text-muted)]' : 'opacity-50 hover:opacity-100'}`}
                          title={t(`tasks.priority.${p}`)}
                        >
                          <span className={`w-2 h-2 rounded-full ${getPriorityColor(p)}`} />
                        </button>
                      ))}
                    </div>
                    <button
                      type="submit"
                      disabled={!modalTaskTitle.trim()}
                      className="p-1.5 bg-violet-600 hover:bg-violet-700 disabled:opacity-40 text-white rounded-lg transition-colors"
                      title={t('common.save')}
                    >
                      <Plus size={14} />
                    </button>
                  </form>

                  {selectedEvents.dayTasks.length === 0 ? (
                    <p className="text-sm text-[var(--text-muted)] italic">{t('calendar.empty')}</p>
                  ) : (
                    <div className="space-y-2">
                      {selectedEvents.dayTasks.map(task => {
                        const pStyle = getPriorityStyle(task.priority || 'medium');
                        return (
                          <div
                            key={task.id}
                            className={`flex items-center justify-between p-2 rounded-lg hover:bg-[var(--bg-input)] border border-transparent hover:border-[var(--border)] group transition-all ${task.completed ? 'opacity-50' : ''}`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <button
                                onClick={(e) => { e.stopPropagation(); toggleTaskComplete(task.id); }}
                                className="text-[var(--text-muted)] hover:text-emerald-500 transition-colors shrink-0"
                              >
                                {task.completed ? <CheckCircle size={16} className="text-emerald-500" /> : <Circle size={16} />}
                              </button>
                              <span className={`text-sm truncate ${task.completed ? 'text-[var(--text-muted)] line-through' : 'text-[var(--text-main)]'}`}>
                                {task.title}
                              </span>
                            </div>

                            <div className="flex items-center gap-2 shrink-0 ml-2">
                              {!task.completed && (
                                <button
                                  onClick={(e) => { e.stopPropagation(); cycleTaskPriority(task); }}
                                  className={`text-[9px] px-1.5 py-0.5 rounded border uppercase font-bold transition-all hover:scale-105 ${pStyle.bg} ${pStyle.text} ${pStyle.border}`}
                                  title="Change Priority"
                                >
                                  {t(`tasks.priority.${task.priority || 'medium'}`)}
                                </button>
                              )}
                              <button
                                onClick={(e) => { e.stopPropagation(); deleteTask(task.id); }}
                                className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 text-rose-500 p-1.5 hover:bg-rose-500/10 rounded transition-all"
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
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

        {/* Calendar Month Header */}
        <div className="px-4 py-3 sm:p-4 flex items-center justify-between border-b border-[var(--border)]">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="hidden sm:flex p-2 bg-violet-500/10 text-violet-500 rounded-lg shrink-0">
              <CalIcon size={20} />
            </div>
            <h2 className="text-base sm:text-lg font-bold text-[var(--text-main)] capitalize truncate">
              {currentDate.toLocaleDateString(locale, { month: 'long', year: 'numeric' })}
            </h2>
          </div>
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {(!isCurrentMonth || mobileSelectedDate.toDateString() !== today.toDateString()) && (
              <button
                onClick={goToToday}
                className="px-2.5 py-1.5 text-[11px] sm:text-xs font-bold rounded-full sm:rounded-lg bg-violet-500/15 text-violet-400 border border-violet-500/25 hover:bg-violet-500 hover:text-white transition-colors mr-1"
              >
                {t('tasks.today')}
              </button>
            )}
            <button
              onClick={prevMonth}
              className="p-2 hover:bg-[var(--bg-input)] active:scale-95 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)] transition-all"
              aria-label="Previous month"
            >
              <ChevronLeft size={18} />
            </button>
            <button
              onClick={nextMonth}
              className="p-2 hover:bg-[var(--bg-input)] active:scale-95 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)] transition-all"
              aria-label="Next month"
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </div>

        {/* Weekday Labels */}
        <div className="grid grid-cols-7 border-b border-[var(--border)] bg-[var(--bg-input)]/70">
          {weekDays.map((day, idx) => (
            <div key={day} className="py-2 text-center text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              <span className="sm:hidden">{weekDaysShort[idx]}</span>
              <span className="hidden sm:inline">{day}</span>
            </div>
          ))}
        </div>

        {/* Days Grid (swipe left/right to switch month on mobile) */}
        <div
          className="grid grid-cols-7 bg-[var(--bg-card)] select-none"
          onTouchStart={handleGridTouchStart}
          onTouchEnd={handleGridTouchEnd}
        >
          {Array.from({ length: startDay }).map((_, i) => (
            <div key={`empty-${i}`} className="h-12 sm:h-28 md:h-40 bg-[var(--bg-main)]/20 border-r border-b border-[var(--border)]/60" />
          ))}
          {Array.from({ length: daysInMonth }, (_, idx) => {
            const day = idx + 1;
            const { dayTasks, dayTests, dayProjects } = getEventsForDate(year, month, day);
            const isToday = today.getDate() === day && today.getMonth() === month && today.getFullYear() === year;
            const isMobileSelected =
              mobileSelectedDate.getDate() === day &&
              mobileSelectedDate.getMonth() === month &&
              mobileSelectedDate.getFullYear() === year;
            const totalCount = dayTests.length + dayProjects.length + dayTasks.length;

            return (
              <div
                key={day}
                onClick={() => handleDayClick(day)}
                className={`h-12 sm:h-28 md:h-40 border-r border-b border-[var(--border)]/60 p-1 sm:p-1.5 transition-colors hover:bg-[var(--bg-hover)] active:bg-[var(--bg-hover)] relative group cursor-pointer flex flex-col items-center justify-center sm:items-stretch sm:justify-start ${
                  isToday ? 'sm:bg-violet-500/5' : ''
                } ${isMobileSelected ? 'bg-violet-500/10 sm:bg-transparent' : ''}`}
              >
                <div className="flex justify-center sm:justify-between items-center sm:items-start sm:mb-1 sm:px-1 w-full">
                  <span
                    className={`text-xs font-mono font-bold w-7 h-7 sm:w-6 sm:h-6 flex items-center justify-center rounded-full transition-all ${
                      isToday
                        ? 'bg-violet-500 text-white shadow-sm shadow-violet-500/40'
                        : isMobileSelected
                        ? 'ring-2 ring-violet-400 bg-violet-500/20 text-violet-300 sm:ring-0 sm:bg-transparent sm:text-[var(--text-muted)]'
                        : 'text-[var(--text-main)] sm:text-[var(--text-muted)]'
                    }`}
                  >
                    {day}
                  </span>
                  <span className="hidden sm:inline opacity-0 group-hover:opacity-60 text-[var(--text-muted)] transition-opacity">
                    <Plus size={12} />
                  </span>
                </div>

                {/* Compact Native iOS Dots on Mobile (< sm) */}
                <div className="flex sm:hidden items-center justify-center gap-0.5 h-2 mt-0.5">
                  {dayTests.length > 0 && <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />}
                  {dayProjects.length > 0 && <span className="w-1.5 h-1.5 rounded-full bg-violet-500" />}
                  {dayTasks.slice(0, Math.max(0, 3 - (dayTests.length > 0 ? 1 : 0) - (dayProjects.length > 0 ? 1 : 0))).map(task => (
                    <span
                      key={task.id}
                      className={`w-1.5 h-1.5 rounded-full ${task.completed ? 'bg-[var(--text-muted)] opacity-40' : getPriorityColor(task.priority)}`}
                    />
                  ))}
                  {totalCount > 3 && <span className="w-1 h-1 rounded-full bg-[var(--text-muted)] opacity-60" />}
                </div>

                {/* Rich Event Pills on Tablet / Desktop (sm+) */}
                <div className="hidden sm:flex flex-1 flex-col gap-1 overflow-y-auto no-scrollbar">
                  {dayTests.map(test => (
                    <div key={test.id} className="text-[9px] bg-rose-500/10 text-rose-500 px-1.5 py-0.5 rounded border border-rose-500/20 truncate font-bold shadow-sm">
                      {test.title}
                    </div>
                  ))}
                  {dayProjects.map(p => (
                    <div key={p.id} className="text-[9px] bg-violet-500/10 text-violet-500 px-1.5 py-0.5 rounded border border-violet-500/20 truncate font-bold shadow-sm">
                      {p.title}
                    </div>
                  ))}
                  {dayTasks.map(task => (
                    <div
                      key={task.id}
                      className={`text-[9px] px-1 truncate flex items-center gap-1.5 rounded transition-all ${task.completed ? 'text-[var(--text-muted)] line-through opacity-60' : 'text-[var(--text-main)] hover:bg-[var(--bg-input)]'}`}
                    >
                      <div className={`min-w-[4px] h-[4px] rounded-full shrink-0 ${task.completed ? 'bg-[var(--text-muted)]' : getPriorityColor(task.priority)}`} />
                      <span className="truncate">{task.title}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        {/* Legend */}
        <div className="px-4 py-2.5 border-t border-[var(--border)] flex flex-wrap gap-3 sm:gap-4 text-[10px] text-[var(--text-muted)] justify-between sm:justify-end">
          <span className="sm:hidden text-[10px] opacity-60">
            {isItalian ? '← Scorri per cambiare mese →' : '← Swipe to switch month →'}
          </span>
          <div className="flex items-center gap-3 sm:gap-4">
            <span className="flex items-center gap-1"><Circle size={7} className="fill-rose-500 text-rose-500" /> {t('calendar.legend.exams')}</span>
            <span className="flex items-center gap-1"><Circle size={7} className="fill-violet-500 text-violet-500" /> {t('calendar.legend.projects')}</span>
            <span className="flex items-center gap-1"><Circle size={7} className="fill-blue-400 text-blue-400" /> {t('calendar.legend.tasks')}</span>
          </div>
        </div>
      </div>

      {/* ================= MOBILE INLINE SELECTED-DAY AGENDA (< sm) ================= */}
      <section className="sm:hidden bg-[var(--bg-card)] border border-[var(--border)] rounded-2xl p-4 shadow-sm space-y-4 animate-fade-in">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border)]">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-[var(--text-main)] capitalize truncate">
              {mobileSelectedDate.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}
            </h3>
          </div>
          <span className="text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-violet-500/10 text-violet-400 border border-violet-500/20 shrink-0">
            {mobileTotalEvents} {isItalian ? (mobileTotalEvents === 1 ? 'evento' : 'eventi') : (mobileTotalEvents === 1 ? 'item' : 'items')}
          </span>
        </div>

        {/* Inline Quick-Add Task for Selected Day */}
        <form onSubmit={handleInlineTaskSubmit} className="flex items-center gap-2">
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
            className="h-10 px-2.5 bg-[var(--bg-input)] border border-[var(--border)] rounded-xl flex items-center gap-1.5 shrink-0 active:scale-95 transition-all"
            title={t(`tasks.priority.${inlinePriority}`)}
            aria-label={t(`tasks.priority.${inlinePriority}`)}
          >
            <span className={`w-2.5 h-2.5 rounded-full ${getPriorityColor(inlinePriority)}`} />
          </button>
          <button
            type="submit"
            disabled={!inlineTaskTitle.trim()}
            className="w-10 h-10 bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white rounded-xl flex items-center justify-center transition-colors shrink-0 active:scale-95"
            aria-label={t('common.save')}
          >
            <Plus size={18} />
          </button>
        </form>

        {/* Events List for Selected Day */}
        {mobileTotalEvents === 0 ? (
          <p className="text-xs text-[var(--text-muted)] italic text-center py-4 opacity-75">
            {t('calendar.empty')}
          </p>
        ) : (
          <div className="space-y-3">
            {mobileEvents.dayTests.map(test => (
              <div key={test.id} className="bg-rose-500/10 border border-rose-500/25 p-3 rounded-xl flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-rose-400">{t('calendar.legend.exams')}</div>
                  <div className="font-bold text-sm text-[var(--text-main)] truncate">{test.title}</div>
                  {test.subject && <div className="text-xs text-[var(--text-muted)] truncate">{test.subject}</div>}
                </div>
              </div>
            ))}

            {mobileEvents.dayProjects.map(p => (
              <div key={p.id} className="bg-violet-500/10 border border-violet-500/25 p-3 rounded-xl">
                <div className="text-[10px] font-bold uppercase tracking-wider text-violet-400">{t('calendar.legend.projects')}</div>
                <div className="font-bold text-sm text-[var(--text-main)] truncate">{p.title}</div>
              </div>
            ))}

            {mobileEvents.dayTasks.map(task => {
              const pStyle = getPriorityStyle(task.priority || 'medium');
              return (
                <div
                  key={task.id}
                  className={`flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border)] transition-all ${task.completed ? 'opacity-55' : ''}`}
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <button
                      onClick={() => toggleTaskComplete(task.id)}
                      className="text-[var(--text-muted)] hover:text-emerald-500 shrink-0 p-0.5"
                    >
                      {task.completed ? <CheckCircle size={18} className="text-emerald-500" /> : <Circle size={18} />}
                    </button>
                    <span className={`text-sm break-words ${task.completed ? 'text-[var(--text-muted)] line-through' : 'text-[var(--text-main)]'}`}>
                      {task.title}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!task.completed && (
                      <button
                        onClick={() => cycleTaskPriority(task)}
                        className={`text-[9px] px-1.5 py-0.5 rounded border uppercase font-bold ${pStyle.bg} ${pStyle.text} ${pStyle.border}`}
                      >
                        {t(`tasks.priority.${task.priority || 'medium'}`)}
                      </button>
                    )}
                    <button
                      onClick={() => deleteTask(task.id)}
                      className="text-rose-400 p-1.5 hover:bg-rose-500/10 rounded-lg"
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
    </div>
  );
};

export default CalendarWidget;
