import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, Calendar as CalIcon, Circle, X, Clock, CheckCircle, Trash2, Plus } from 'lucide-react';
import { useStudy, generateId } from '../context/StudyContext';
import { normalizeDate } from '../utils/dateUtils';
import { Task } from '../types';

interface CalendarWidgetProps {
  onDaySelect?: (isOpen: boolean) => void;
}

const CalendarWidget: React.FC<CalendarWidgetProps> = ({ onDaySelect }) => {
  const { tasks, tests, projects, addTask, deleteTask, toggleTaskComplete, updateTaskPriority, t, setIsSoundMenuOpen } = useStudy();
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [modalTaskTitle, setModalTaskTitle] = useState('');
  
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  const getDaysInMonth = (year: number, month: number) => new Date(year, month + 1, 0).getDate();
  const getFirstDayOfMonth = (year: number, month: number) => new Date(year, month, 1).getDay();

  const daysInMonth = getDaysInMonth(year, month);
  const startDay = getFirstDayOfMonth(year, month); // 0 = Sunday

  const prevMonth = () => setCurrentDate(new Date(year, month - 1, 1));
  const nextMonth = () => setCurrentDate(new Date(year, month + 1, 1));

  const getPriorityColor = (p?: 'low' | 'medium' | 'high') => {
      switch(p) {
          case 'high': return 'bg-rose-500';
          case 'low': return 'bg-blue-400';
          default: return 'bg-violet-500';
      }
  };

  const getPriorityStyle = (p?: 'low' | 'medium' | 'high') => {
     switch(p) {
         case 'high': return { bg: 'bg-rose-500/10', text: 'text-rose-500', border: 'border-rose-500/20' };
         case 'low': return { bg: 'bg-blue-500/10', text: 'text-blue-500', border: 'border-blue-500/20' };
         default: return { bg: 'bg-violet-500/10', text: 'text-violet-500', border: 'border-violet-500/20' };
     }
  };

  // Events Mapping
  const getEventsForDay = (day: number) => {
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    
    // Sort tasks: Active first, then completed. By priority within status.
    const dayTasks = tasks.filter(t => t.date && normalizeDate(t.date) === dateStr).sort((a,b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        const pVal = { high: 0, medium: 1, low: 2 };
        const pA = pVal[a.priority || 'medium'];
        const pB = pVal[b.priority || 'medium'];
        return pA - pB;
    });

    const dayTests = tests.filter(t => t.date === dateStr);
    const dayProjects = projects.filter(p => p.deadline === dateStr && !p.completed);

    return { dayTasks, dayTests, dayProjects, dateStr };
  };

  const handleDayClick = (day: number) => {
      const date = new Date(year, month, day);
      setSelectedDate(date);
      if (onDaySelect) onDaySelect(true);
      setIsSoundMenuOpen(false); // Close sound menu when opening a day
  };

  const cycleTaskPriority = (task: Task) => {
      const current = task.priority || 'medium';
      const next = current === 'low' ? 'medium' : current === 'medium' ? 'high' : 'low';
      updateTaskPriority(task.id, next);
  };

  const renderDays = () => {
    const days = [];
    const today = new Date();

    for (let i = 0; i < startDay; i++) {
      days.push(<div key={`empty-${i}`} className="h-32 md:h-40 bg-[var(--bg-main)]/30 border-r border-b border-[var(--border)]"></div>);
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const { dayTasks, dayTests, dayProjects } = getEventsForDay(day);
      const isToday = today.getDate() === day && today.getMonth() === month && today.getFullYear() === year;

      days.push(
        <div 
            key={day} 
            onClick={() => handleDayClick(day)}
            className={`h-32 md:h-40 border-r border-b border-[var(--border)] p-1.5 transition-colors hover:bg-[var(--bg-hover)] relative group cursor-pointer flex flex-col ${isToday ? 'bg-violet-500/5' : ''}`}
        >
          <div className="flex justify-between items-start mb-1 px-1">
             <span className={`text-xs font-mono font-bold w-6 h-6 flex items-center justify-center rounded-full ${isToday ? 'bg-violet-500 text-white' : 'text-[var(--text-muted)]'}`}>
               {day}
             </span>
          </div>

          <div className="flex-1 flex flex-col gap-1 overflow-y-auto no-scrollbar">
             {dayTests.map(t => (
                 <div key={t.id} className="text-[9px] bg-rose-500/10 text-rose-500 px-1.5 py-0.5 rounded border border-rose-500/20 truncate font-bold shadow-sm">
                    {t.title}
                 </div>
             ))}
             {dayProjects.map(p => (
                 <div key={p.id} className="text-[9px] bg-violet-500/10 text-violet-500 px-1.5 py-0.5 rounded border border-violet-500/20 truncate font-bold shadow-sm">
                    {p.title}
                 </div>
             ))}
             {dayTasks.map(t => (
                 <div key={t.id} className={`text-[9px] px-1 truncate flex items-center gap-1.5 rounded transition-all ${t.completed ? 'text-[var(--text-muted)] line-through opacity-60' : 'text-[var(--text-main)] hover:bg-[var(--bg-input)]'}`}>
                    <div className={`min-w-[4px] h-[4px] rounded-full shrink-0 ${t.completed ? 'bg-[var(--text-muted)]' : getPriorityColor(t.priority)}`}></div> 
                    <span className="truncate">{t.title}</span>
                 </div>
             ))}
          </div>
        </div>
      );
    }
    return days;
  };

  const DayDetailModal = () => {
      if (!selectedDate) return null;
      
      const day = selectedDate.getDate();
      const { dayTasks, dayTests, dayProjects } = getEventsForDay(day);
      
      const sortedTasks = [...dayTasks].sort((a, b) => {
          if (a.completed !== b.completed) return a.completed ? 1 : -1;
          const pVal = { high: 0, medium: 1, low: 2 };
          const pA = pVal[a.priority || 'medium'];
          const pB = pVal[b.priority || 'medium'];
          if (pA !== pB) return pA - pB;
          return (a.order ?? 0) - (b.order ?? 0);
      });

      return (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-fade-in">
              <div className="bg-[var(--bg-card)] w-full max-w-md rounded-2xl border border-[var(--border)] shadow-2xl overflow-hidden flex flex-col max-h-[80vh]">
                  <div className="p-4 border-b border-[var(--border)] flex justify-between items-center bg-[var(--bg-card)]">
                      <h3 className="text-lg font-bold text-[var(--text-main)] flex items-center gap-2">
                          <CalIcon size={18} className="text-violet-500"/> 
                          {selectedDate.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
                      </h3>
                      <button onClick={() => { setSelectedDate(null); if (onDaySelect) onDaySelect(false); }} className="p-2 hover:bg-[var(--bg-input)] rounded-full text-[var(--text-muted)] transition-colors">
                          <X size={20}/>
                      </button>
                  </div>
                  
                  <div className="p-6 overflow-y-auto space-y-6">
                      {dayTests.length > 0 && (
                          <div>
                              <h4 className="text-xs font-bold text-rose-500 uppercase tracking-wider mb-2 flex items-center gap-2"><Circle size={8} fill="currentColor"/> {t('calendar.legend.exams')}</h4>
                              <div className="space-y-2">
                                  {dayTests.map(t => (
                                      <div key={t.id} className="bg-rose-500/10 border border-rose-500/20 p-3 rounded-lg">
                                          <div className="font-bold text-sm text-[var(--text-main)]">{t.title}</div>
                                          <div className="text-xs text-[var(--text-muted)]">{t.subject}</div>
                                      </div>
                                  ))}
                              </div>
                          </div>
                      )}

                      {dayProjects.length > 0 && (
                          <div>
                              <h4 className="text-xs font-bold text-violet-500 uppercase tracking-wider mb-2 flex items-center gap-2"><Circle size={8} fill="currentColor"/> {t('calendar.legend.projects')}</h4>
                              <div className="space-y-2">
                                  {dayProjects.map(p => (
                                      <div key={p.id} className="bg-violet-500/10 border border-violet-500/20 p-3 rounded-lg">
                                          <div className="font-bold text-sm text-[var(--text-main)]">{p.title}</div>
                                      </div>
                                  ))}
                              </div>
                          </div>
                      )}

                      <div>
                          <h4 className="text-xs font-bold text-blue-400 uppercase tracking-wider mb-2 flex items-center gap-2"><Circle size={8} fill="currentColor"/> {t('calendar.legend.tasks')}</h4>
                          <form
                              onSubmit={(e) => {
                                  e.preventDefault();
                                  if (!modalTaskTitle.trim() || !selectedDate) return;
                                  const dStr = `${selectedDate.getFullYear()}-${String(selectedDate.getMonth() + 1).padStart(2, '0')}-${String(selectedDate.getDate()).padStart(2, '0')}`;
                                  addTask({
                                      id: generateId(),
                                      title: modalTaskTitle.trim(),
                                      completed: false,
                                      date: dStr,
                                      priority: 'medium'
                                  });
                                  setModalTaskTitle('');
                              }}
                              className="flex items-center gap-2 mb-3"
                          >
                              <input
                                  type="text"
                                  value={modalTaskTitle}
                                  onChange={(e) => setModalTaskTitle(e.target.value)}
                                  placeholder={t('tasks.addForDay')}
                                  className="flex-1 bg-[var(--bg-input)] border border-[var(--border)] rounded-lg px-3 py-1.5 text-xs text-[var(--text-main)] focus:border-violet-500 outline-none"
                              />
                              <button
                                  type="submit"
                                  className="p-1.5 bg-violet-600 hover:bg-violet-700 text-white rounded-lg transition-colors"
                                  title={t('common.save')}
                              >
                                  <Plus size={14} />
                              </button>
                          </form>
                          {sortedTasks.length === 0 ? (
                              <p className="text-sm text-[var(--text-muted)] italic">{t('calendar.empty')}</p>
                          ) : (
                              <div className="space-y-2">
                                  {sortedTasks.map(t => {
                                      const pStyle = getPriorityStyle(t.priority || 'medium');
                                      return (
                                      <div 
                                        key={t.id} 
                                        className={`flex items-center justify-between p-2 rounded-lg hover:bg-[var(--bg-input)] border border-transparent hover:border-[var(--border)] group transition-all ${t.completed ? 'opacity-50' : ''}`}
                                      >
                                          <div className="flex items-center gap-3">
                                              <button onClick={(e) => { e.stopPropagation(); toggleTaskComplete(t.id); }} className="text-[var(--text-muted)] hover:text-emerald-500 transition-colors">
                                                  {t.completed ? <CheckCircle size={16} className="text-emerald-500"/> : <Circle size={16}/>}
                                              </button>
                                              <span className={`text-sm ${t.completed ? 'text-[var(--text-muted)] line-through' : 'text-[var(--text-main)]'}`}>{t.title}</span>
                                          </div>
                                          
                                          <div className="flex items-center gap-2">
                                              {!t.completed && (
                                                  <button 
                                                    onClick={(e) => { e.stopPropagation(); cycleTaskPriority(t); }}
                                                    className={`text-[9px] px-1.5 py-0.5 rounded border uppercase font-bold transition-all hover:scale-110 ${pStyle.bg} ${pStyle.text} ${pStyle.border}`}
                                                    title="Change Priority"
                                                  >
                                                      {t.priority ? t.priority : 'medium'}
                                                  </button>
                                              )}
                                              <button 
                                                onClick={(e) => { e.stopPropagation(); deleteTask(t.id); }} 
                                                className="opacity-0 group-hover:opacity-100 text-rose-500 p-1 hover:bg-rose-500/10 rounded transition-all"
                                                title="Delete Task"
                                              >
                                                  <Trash2 size={14} />
                                              </button>
                                          </div>
                                      </div>
                                  )})}
                              </div>
                          )}
                      </div>
                  </div>
              </div>
          </div>
      );
  };

  return (
    <div className="w-full bg-[var(--bg-card)] border border-[var(--border)] rounded-2xl shadow-sm overflow-hidden animate-fade-in">
      <DayDetailModal />
      <div className="p-4 flex items-center justify-between border-b border-[var(--border)]">
        <div className="flex items-center gap-3">
            <div className="p-2 bg-violet-500/10 text-violet-500 rounded-lg">
                <CalIcon size={20} />
            </div>
            <h2 className="text-lg font-bold text-[var(--text-main)] capitalize">
                {currentDate.toLocaleString('default', { month: 'long', year: 'numeric' })}
            </h2>
        </div>
        <div className="flex gap-1">
            <button onClick={prevMonth} className="p-2 hover:bg-[var(--bg-input)] rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"><ChevronLeft size={20}/></button>
            <button onClick={nextMonth} className="p-2 hover:bg-[var(--bg-input)] rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"><ChevronRight size={20}/></button>
        </div>
      </div>
      <div className="grid grid-cols-7 border-b border-[var(--border)] bg-[var(--bg-input)]">
         {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
             <div key={day} className="py-2 text-center text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                 {day}
             </div>
         ))}
      </div>
      <div className="grid grid-cols-7 bg-[var(--bg-card)]">
          {renderDays()}
      </div>
      <div className="p-3 border-t border-[var(--border)] flex gap-4 text-[10px] text-[var(--text-muted)] justify-end">
         <span className="flex items-center gap-1"><Circle size={8} className="fill-rose-500 text-rose-500"/> {t('calendar.legend.exams')}</span>
         <span className="flex items-center gap-1"><Circle size={8} className="fill-violet-500 text-violet-500"/> {t('calendar.legend.projects')}</span>
         <span className="flex items-center gap-1"><Circle size={8} className="fill-blue-400 text-blue-400"/> {t('calendar.legend.tasks')}</span>
      </div>
    </div>
  );
};

export default CalendarWidget;