import React, { useState, useEffect } from 'react';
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
  const [modalTaskTitle, setModalTaskTitle] = useState('');
  const [modalPriority, setModalPriority] = useState<'low' | 'medium' | 'high'>('medium');

  const isItalian = settings.language === 'it';
  const locale = isItalian ? 'it-IT' : 'en-US';

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const rawFirstDay = new Date(year, month, 1).getDay(); // 0 = Sun
  // Monday-first for Italian, Sunday-first for English
  const startDay = isItalian ? (rawFirstDay === 0 ? 6 : rawFirstDay - 1) : rawFirstDay;

  const weekDays = isItalian
    ? ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom']
    : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const prevMonth = () => setCurrentDate(new Date(year, month - 1, 1));
  const nextMonth = () => setCurrentDate(new Date(year, month + 1, 1));
  const goToToday = () => setCurrentDate(new Date());

  const closeModal = () => {
    setSelectedDate(null);
    setModalTaskTitle('');
    setModalPriority('medium');
    if (onDaySelect) onDaySelect(false);
  };

  // Close day detail modal on Escape without exiting Focus Session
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

  // Events Mapping by exact Date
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
    setSelectedDate(date);
    setModalTaskTitle('');
    setModalPriority('medium');
    if (onDaySelect) onDaySelect(true);
    setIsSoundMenuOpen(false);
  };

  const cycleTaskPriority = (task: Task) => {
    const current = task.priority || 'medium';
    const next = current === 'low' ? 'medium' : current === 'medium' ? 'high' : 'low';
    updateTaskPriority(task.id, next);
  };

  const handleModalTaskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalTaskTitle.trim() || !selectedDate) return;
    const dStr = `${selectedDate.getFullYear()}-${String(selectedDate.getMonth() + 1).padStart(2, '0')}-${String(selectedDate.getDate()).padStart(2, '0')}`;
    addTask({
      id: generateId(),
      title: modalTaskTitle.trim(),
      completed: false,
      date: dStr,
      priority: modalPriority
    });
    setModalTaskTitle('');
  };

  const today = new Date();
  const isCurrentMonth = today.getFullYear() === year && today.getMonth() === month;

  const selectedEvents = selectedDate
    ? getEventsForDate(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate())
    : null;

  return (
    <div className="w-full bg-[var(--bg-card)] border border-[var(--border)] rounded-2xl shadow-sm overflow-hidden animate-fade-in">
      {/* Day Detail Modal rendered inline (stable identity -> never remounts on keystroke!) */}
      {selectedDate && selectedEvents && (
        <div
          onClick={closeModal}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[var(--bg-card)] w-full max-w-md rounded-2xl border border-[var(--border)] shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
          >
            <div className="p-4 border-b border-[var(--border)] flex justify-between items-center bg-[var(--bg-card)]">
              <h3 className="text-lg font-bold text-[var(--text-main)] flex items-center gap-2 capitalize">
                <CalIcon size={18} className="text-violet-500 shrink-0" />
                {selectedDate.toLocaleDateString(locale, { weekday: 'long', month: 'long', day: 'numeric' })}
              </h3>
              <button
                onClick={closeModal}
                className="p-2 hover:bg-[var(--bg-input)] rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
                aria-label="Close"
              >
                <X size={20} />
              </button>
            </div>

            <div className="p-6 overflow-y-auto custom-scrollbar space-y-6">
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
                              className="opacity-0 group-hover:opacity-100 text-rose-500 p-1 hover:bg-rose-500/10 rounded transition-all"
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
        </div>
      )}

      {/* Calendar Header */}
      <div className="p-4 flex items-center justify-between border-b border-[var(--border)]">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-violet-500/10 text-violet-500 rounded-lg">
            <CalIcon size={20} />
          </div>
          <h2 className="text-lg font-bold text-[var(--text-main)] capitalize">
            {currentDate.toLocaleDateString(locale, { month: 'long', year: 'numeric' })}
          </h2>
        </div>
        <div className="flex items-center gap-1.5">
          {!isCurrentMonth && (
            <button
              onClick={goToToday}
              className="px-2.5 py-1.5 text-xs font-bold rounded-lg bg-violet-500/10 text-violet-400 border border-violet-500/20 hover:bg-violet-500 hover:text-white transition-colors mr-1"
            >
              {t('tasks.today')}
            </button>
          )}
          <button
            onClick={prevMonth}
            className="p-2 hover:bg-[var(--bg-input)] rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
            aria-label="Previous month"
          >
            <ChevronLeft size={20} />
          </button>
          <button
            onClick={nextMonth}
            className="p-2 hover:bg-[var(--bg-input)] rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
            aria-label="Next month"
          >
            <ChevronRight size={20} />
          </button>
        </div>
      </div>

      {/* Weekday Labels */}
      <div className="grid grid-cols-7 border-b border-[var(--border)] bg-[var(--bg-input)]">
        {weekDays.map(day => (
          <div key={day} className="py-2 text-center text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
            {day}
          </div>
        ))}
      </div>

      {/* Days Grid */}
      <div className="grid grid-cols-7 bg-[var(--bg-card)]">
        {Array.from({ length: startDay }).map((_, i) => (
          <div key={`empty-${i}`} className="h-32 md:h-40 bg-[var(--bg-main)]/30 border-r border-b border-[var(--border)]" />
        ))}
        {Array.from({ length: daysInMonth }, (_, idx) => {
          const day = idx + 1;
          const { dayTasks, dayTests, dayProjects } = getEventsForDate(year, month, day);
          const isToday = today.getDate() === day && today.getMonth() === month && today.getFullYear() === year;

          return (
            <div
              key={day}
              onClick={() => handleDayClick(day)}
              className={`h-32 md:h-40 border-r border-b border-[var(--border)] p-1.5 transition-colors hover:bg-[var(--bg-hover)] relative group cursor-pointer flex flex-col ${isToday ? 'bg-violet-500/5' : ''}`}
            >
              <div className="flex justify-between items-start mb-1 px-1">
                <span className={`text-xs font-mono font-bold w-6 h-6 flex items-center justify-center rounded-full ${isToday ? 'bg-violet-500 text-white' : 'text-[var(--text-muted)]'}`}>
                  {day}
                </span>
                <span className="opacity-0 group-hover:opacity-60 text-[var(--text-muted)] transition-opacity">
                  <Plus size={12} />
                </span>
              </div>

              <div className="flex-1 flex flex-col gap-1 overflow-y-auto no-scrollbar">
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
      <div className="p-3 border-t border-[var(--border)] flex gap-4 text-[10px] text-[var(--text-muted)] justify-end">
        <span className="flex items-center gap-1"><Circle size={8} className="fill-rose-500 text-rose-500" /> {t('calendar.legend.exams')}</span>
        <span className="flex items-center gap-1"><Circle size={8} className="fill-violet-500 text-violet-500" /> {t('calendar.legend.projects')}</span>
        <span className="flex items-center gap-1"><Circle size={8} className="fill-blue-400 text-blue-400" /> {t('calendar.legend.tasks')}</span>
      </div>
    </div>
  );
};

export default CalendarWidget;
