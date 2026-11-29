
import React, { useState, useMemo, useEffect } from 'react';
import { useStudy, generateId, getLocalDate } from '../context/StudyContext';
import { useUI } from '../context/UIContext';
import { addDaysToLocalDate, parseLocalDate, normalizeDate } from '../utils/dateUtils';
import { useNavigate } from 'react-router-dom';
import { CheckCircle, Circle, Clock, PlayCircle, Plus, Flag, MoreHorizontal, Edit2, Trash2, X, Check, Filter, CalendarClock, ArrowRight, RefreshCw, CalendarDays, GripVertical, Calendar, Search } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import { Task } from '../types';

const Tasks = () => {
  const { tasks, sessions, toggleTaskComplete, addTask, deleteTask, clearCompletedTasks, updateTaskTitle, updateTaskPriority, updateTaskDate, batchUpdateTasks, t, reorderTasks, settings } = useStudy();
  const { confirmDialog, showToast } = useUI();
  const navigate = useNavigate();

  // Reactive Local Date so leaving tab open past midnight rolls over accurately
  const [today, setToday] = useState<string>(() => getLocalDate());
  useEffect(() => {
    const syncToday = () => {
      const current = getLocalDate();
      setToday(prev => (prev !== current ? current : prev));
    };
    const interval = setInterval(syncToday, 30000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') syncToday();
    };
    window.addEventListener('focus', syncToday);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', syncToday);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  const tomorrow = useMemo(() => addDaysToLocalDate(today, 1), [today]);

  // Input States
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newPriority, setNewPriority] = useState<'low'|'medium'|'high'>('medium');
  const [newTaskDate, setNewTaskDate] = useState<string>(() => getLocalDate());

  // Keep default quick-add date aligned if it was pointing to yesterday after midnight rollover
  useEffect(() => {
    setNewTaskDate(prev => (!prev || prev < today ? today : prev));
  }, [today]);

  // UI States
  const [filter, setFilter] = useState<'all' | 'active' | 'completed' | 'high'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');

  // Drag and Drop State
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);

  // --- DERIVED DATA ---
  const overdueTasks = useMemo(() => {
    return tasks.filter(t => {
      if (!t.date || t.date === 'null') return false;
      const d = normalizeDate(t.date);
      return d < today && !t.completed;
    });
  }, [tasks, today]);

  const todaysTasks = useMemo(() => {
    return tasks.filter(t => {
      if (!t.date || t.date === 'null') return true;
      return normalizeDate(t.date) === today;
    });
  }, [tasks, today]);

  const upcomingTasks = useMemo(() => {
    return tasks
      .filter(t => {
        if (!t.date || t.date === 'null') return false;
        return normalizeDate(t.date) > today;
      })
      .sort((a, b) => {
        const dA = normalizeDate(a.date);
        const dB = normalizeDate(b.date);
        if (dA !== dB) return dA.localeCompare(dB);
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        return (a.order ?? 0) - (b.order ?? 0);
      });
  }, [tasks, today]);

  const groupedUpcoming = useMemo(() => {
    const groups: { date: string; tasks: Task[] }[] = [];
    const map = new Map<string, Task[]>();
    upcomingTasks.forEach(task => {
      const d = normalizeDate(task.date);
      if (!map.has(d)) {
        const arr: Task[] = [];
        map.set(d, arr);
        groups.push({ date: d, tasks: arr });
      }
      map.get(d)!.push(task);
    });
    return groups;
  }, [upcomingTasks]);

  const todaysSessions = sessions.filter(s => s.date === today);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return todaysTasks.filter(t => {
      if (q && !t.title.toLowerCase().includes(q)) return false;
      if (filter === 'active') return !t.completed;
      if (filter === 'completed') return t.completed;
      if (filter === 'high') return t.priority === 'high';
      return true;
    }).sort((a, b) => {
      if (a.completed !== b.completed) return a.completed ? 1 : -1;
      const orderA = a.order ?? 0;
      const orderB = b.order ?? 0;
      return orderA - orderB;
    });
  }, [todaysTasks, filter, searchQuery]);

  const completedTasksTotal = useMemo(() => tasks.filter(t => t.completed).length, [tasks]);

  const totalItems = todaysTasks.length + todaysSessions.length;
  const completedItems = todaysTasks.filter(t => t.completed).length + todaysSessions.filter(s => s.completed).length;
  const progress = totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : 0;

  // --- ACTIONS ---

  const handleQuickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    addTask({
      id: generateId(),
      title: newTaskTitle.trim(),
      completed: false,
      date: newTaskDate ? normalizeDate(newTaskDate) : today,
      priority: newPriority
    });
    setNewTaskTitle('');
    setNewPriority('medium');
  };

  const handleRescheduleOverdue = () => {
    const updates = overdueTasks.map(t => ({
      id: t.id,
      changes: { date: today }
    }));
    batchUpdateTasks(updates);
  };

  const postponeTask = (task: Task) => {
    updateTaskDate(task.id, tomorrow);
  };

  const cycleTaskPriority = (task: Task) => {
    const current = task.priority || 'medium';
    const next = current === 'low' ? 'medium' : current === 'medium' ? 'high' : 'low';
    updateTaskPriority(task.id, next);
  };

  const handleMenuToggle = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setActiveMenuId(activeMenuId === id ? null : id);
  };

  const startSession = (session: any) => {
    navigate('/session', { state: { session } });
  };

  const startTaskSession = (task: any) => {
    const session = {
      id: 'temp-' + generateId(),
      title: task.title,
      durationMinutes: 25,
      taskId: task.id,
      date: today,
      completed: false
    };
    navigate('/session', { state: { session } });
  };

  const handleEditSave = () => {
    if (editingTaskId && editTitle.trim()) {
      updateTaskTitle(editingTaskId, editTitle.trim());
    }
    setEditingTaskId(null);
  };

  // Drag and Drop Logic (merges order safely into full task list)
  const isDragEnabled = filter === 'all';

  const handleDragStart = (e: React.DragEvent, id: string) => {
    if (!isDragEnabled) return;
    setDraggedTaskId(id);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!isDragEnabled) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDrop = (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    if (!isDragEnabled || !draggedTaskId || draggedTaskId === targetId) {
      setDraggedTaskId(null);
      return;
    }

    const items = [...filteredTasks];
    const dragIndex = items.findIndex(t => t.id === draggedTaskId);
    const hoverIndex = items.findIndex(t => t.id === targetId);

    if (dragIndex === -1 || hoverIndex === -1) {
      setDraggedTaskId(null);
      return;
    }

    const [removed] = items.splice(dragIndex, 1);
    items.splice(hoverIndex, 0, removed);

    reorderTasks(items);
    setDraggedTaskId(null);
  };

  useEffect(() => {
    const handleClickOutside = () => setActiveMenuId(null);
    if (activeMenuId) document.addEventListener('click', handleClickOutside);
    return () => document.removeEventListener('click', handleClickOutside);
  }, [activeMenuId]);

  const formatUpcomingHeader = (dateStr: string) => {
    const locale = settings.language === 'it' ? 'it-IT' : 'en-US';
    const dt = parseLocalDate(dateStr);
    const formatted = dt.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
    if (dateStr === tomorrow) {
      return `${t('tasks.tomorrow')} • ${formatted}`;
    }
    return formatted;
  };

  const priorityColors = {
    low: 'bg-blue-500/10 text-blue-500 border-blue-500/20 hover:bg-blue-500/20',
    medium: 'bg-violet-500/10 text-violet-500 border-violet-500/20 hover:bg-violet-500/20',
    high: 'bg-rose-500/10 text-rose-500 border-rose-500/20 hover:bg-rose-500/20'
  };

  const renderTaskRow = (task: Task, isUpcoming: boolean) => {
    const isBeingDragged = !isUpcoming && draggedTaskId === task.id;

    return (
      <div
        key={task.id}
        draggable={!isUpcoming && isDragEnabled}
        onDragStart={!isUpcoming ? (e) => handleDragStart(e, task.id) : undefined}
        onDragOver={!isUpcoming ? handleDragOver : undefined}
        onDrop={!isUpcoming ? (e) => handleDrop(e, task.id) : undefined}
        className={`group flex items-center justify-between p-3 bg-[var(--bg-card)] rounded-xl border border-[var(--border)] hover:border-[var(--text-muted)] transition-all shadow-sm relative ${!isUpcoming && isDragEnabled ? 'cursor-move' : ''} ${isBeingDragged ? 'opacity-50 border-dashed border-violet-500' : ''}`}
      >
        {editingTaskId === task.id ? (
          <div className="flex items-center gap-2 w-full">
            <input
              autoFocus
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleEditSave()}
              className="flex-1 bg-[var(--bg-input)] text-sm px-3 py-2 rounded-lg border border-violet-500 outline-none text-[var(--text-main)]"
            />
            <button onClick={handleEditSave} className="text-emerald-500 hover:bg-[var(--bg-input)] p-2 rounded"><Check size={16}/></button>
            <button onClick={() => setEditingTaskId(null)} className="text-rose-500 hover:bg-[var(--bg-input)] p-2 rounded"><X size={16}/></button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 sm:gap-3 flex-1 min-w-0">
              {!isUpcoming && isDragEnabled && (
                <div className="hidden sm:block text-[var(--text-muted)] opacity-0 group-hover:opacity-50 cursor-move -ml-1">
                  <GripVertical size={14} />
                </div>
              )}

              <button onClick={() => toggleTaskComplete(task.id)} className="text-[var(--text-muted)] hover:text-emerald-500 transition-colors shrink-0">
                {task.completed ? <CheckCircle className="text-emerald-600 fill-emerald-600/10" size={20} /> : <Circle size={20} />}
              </button>

              <span className={`flex-1 min-w-[140px] block font-medium text-sm break-words sm:truncate transition-all ${task.completed ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-main)]'}`}>
                {task.title}
              </span>

              <div className="flex flex-wrap items-center gap-1.5 pl-7 sm:pl-0 shrink-0">
                {!task.completed && !isUpcoming && (
                  <button
                    onClick={(e) => { e.stopPropagation(); postponeTask(task); }}
                    className="flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded border bg-emerald-500/5 text-emerald-500 border-emerald-500/20 hover:bg-amber-500/10 hover:text-amber-500 hover:border-amber-500/20 transition-all group/date shrink-0"
                    title={t('tasks.tomorrow')}
                  >
                    <CalendarDays size={10} className="group-hover/date:hidden"/>
                    <ArrowRight size={10} className="hidden group-hover/date:block"/>
                    <span className="group-hover/date:hidden">{t('tasks.today')}</span>
                    <span className="hidden group-hover/date:inline">{t('tasks.later')}</span>
                  </button>
                )}

                {!task.completed && isUpcoming && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <input
                      type="date"
                      value={normalizeDate(task.date)}
                      onChange={(e) => {
                        if (e.target.value) updateTaskDate(task.id, e.target.value);
                      }}
                      onClick={(e) => e.stopPropagation()}
                      className="text-[10px] font-mono bg-[var(--bg-input)] border border-[var(--border)] rounded px-1.5 py-0.5 text-[var(--text-muted)] focus:border-violet-500 outline-none max-w-[125px]"
                    />
                    <button
                      onClick={(e) => { e.stopPropagation(); updateTaskDate(task.id, today); }}
                      className="text-[10px] font-mono px-1.5 py-0.5 rounded border bg-violet-500/10 text-violet-400 border-violet-500/20 hover:bg-violet-500 hover:text-white transition-all whitespace-nowrap"
                      title={t('tasks.moveToToday')}
                    >
                      {t('tasks.moveToToday')}
                    </button>
                  </div>
                )}

                {!task.completed && (
                  <button
                    onClick={(e) => { e.stopPropagation(); cycleTaskPriority(task); }}
                    className={`text-[9px] px-1.5 py-0.5 rounded border uppercase tracking-wider font-bold transition-colors cursor-pointer ${priorityColors[task.priority || 'medium']}`}
                    title="Click to change priority"
                  >
                    {t(`tasks.priority.${task.priority || 'medium'}`)}
                  </button>
                )}
                {task.completed && <span className="text-[9px] text-emerald-500">{t('common.completed')}</span>}
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity ml-2 shrink-0 self-start sm:self-center">
              {!task.completed && (
                <button
                  onClick={() => startTaskSession(task)}
                  className="text-xs bg-[var(--bg-input)] hover:bg-violet-500/10 text-[var(--text-muted)] hover:text-violet-500 px-2 py-1.5 rounded-lg border border-[var(--border)] transition-all flex items-center gap-1"
                >
                  <PlayCircle size={14}/>
                </button>
              )}
              <button onClick={(e) => handleMenuToggle(task.id, e)} className="text-[var(--text-muted)] hover:text-[var(--text-main)] p-1.5 hover:bg-[var(--bg-input)] rounded-lg relative">
                <MoreHorizontal size={16} />

                {activeMenuId === task.id && (
                  <div className="absolute right-0 top-8 bg-[var(--bg-card)] border border-[var(--border)] rounded-lg shadow-xl z-20 w-32 overflow-hidden animate-fade-in">
                    <div onClick={() => { setEditingTaskId(task.id); setEditTitle(task.title); setActiveMenuId(null); }} className="w-full text-left px-4 py-2 text-xs text-[var(--text-main)] hover:bg-[var(--bg-hover)] flex items-center gap-2 cursor-pointer">
                      <Edit2 size={12}/> {t('common.rename')}
                    </div>
                    <div onClick={() => { deleteTask(task.id); setActiveMenuId(null); }} className="w-full text-left px-4 py-2 text-xs hover:bg-[var(--bg-hover)] text-rose-500 flex items-center gap-2 cursor-pointer">
                      <Trash2 size={12}/> {t('common.delete')}
                    </div>
                  </div>
                )}
              </button>
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <div className="px-4 pt-3 pb-6 sm:p-6 md:p-8 max-w-6xl mx-auto min-h-[calc(100dvh-5rem)] md:min-h-screen animate-fade-in">
      <PageHeader
        title={t('tasks.title')}
        icon={CheckCircle}
        subtitle={new Date().toLocaleDateString(settings.language === 'it' ? 'it-IT' : 'en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
      />

      {overdueTasks.length > 0 && (
        <div className="mb-6 bg-amber-500/10 border border-amber-500/20 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-slide-up">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-amber-500/20 rounded-full text-amber-500 shrink-0">
              <CalendarClock size={20} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[var(--text-main)]">{t('tasks.recover')}</h3>
              <p className="text-xs text-[var(--text-muted)]">{t('tasks.recoverText')} ({overdueTasks.length})</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {overdueTasks.slice(0, 3).map(task => (
              <button
                key={task.id}
                onClick={() => updateTaskDate(task.id, today)}
                className="text-[10px] bg-amber-500/20 text-amber-500 px-2 py-1 rounded border border-amber-500/30 hover:bg-amber-500 hover:text-black transition-colors truncate max-w-[140px]"
                title={task.title}
              >
                + {task.title}
              </button>
            ))}
            <button
              onClick={handleRescheduleOverdue}
              className="flex items-center gap-2 px-4 py-2 bg-amber-500 text-black font-bold text-xs rounded-lg hover:bg-amber-400 transition-colors shadow-sm"
            >
              <RefreshCw size={14} /> {t('tasks.reschedule')}
            </button>
          </div>
        </div>
      )}

      <div className="mb-6 sm:mb-8 bg-[var(--bg-card)] p-4 sm:p-6 rounded-2xl border border-[var(--border)] shadow-sm flex items-center gap-4 sm:gap-6 relative overflow-hidden">
        <div className="absolute right-0 top-0 w-48 sm:w-64 h-full bg-gradient-to-l from-violet-500/5 to-transparent pointer-events-none"></div>

        <div className="relative w-16 h-16 sm:w-20 sm:h-20 flex-shrink-0">
          <svg className="w-full h-full -rotate-90" viewBox="0 0 36 36">
            <path className="text-[var(--bg-input)]" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" fill="none" stroke="currentColor" strokeWidth="3" />
            <path className="text-violet-500 transition-all duration-1000 ease-out" strokeDasharray={`${progress}, 100`} d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" fill="none" stroke="currentColor" strokeWidth="3" />
          </svg>
          <div className="absolute inset-0 flex items-center justify-center font-bold text-[var(--text-main)] text-xs sm:text-sm">{progress}%</div>
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-base sm:text-lg font-bold text-[var(--text-main)]">{t('tasks.progress')}</h2>
          <p className="text-[var(--text-muted)] text-xs sm:text-sm">{completedItems} / {totalItems} {t('tasks.done')}</p>
          <div className="flex flex-wrap gap-1.5 sm:gap-2 mt-2">
            {['low', 'medium', 'high'].map(p => {
              const count = todaysTasks.filter(t => t.priority === p && !t.completed).length;
              if (count === 0) return null;
              const colors = { low: 'text-blue-400 bg-blue-400/10 border-blue-400/20', medium: 'text-violet-400 bg-violet-400/10 border-violet-400/20', high: 'text-rose-400 bg-rose-400/10 border-rose-400/20' };
              return (
                <span key={p} className={`text-[10px] px-2 py-0.5 rounded border capitalize ${colors[p as keyof typeof colors]}`}>
                  {count} {t(`tasks.priority.${p}`)}
                </span>
              );
            })}
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-8">
        <div className="lg:col-span-1">
          <div className="sticky top-24">
            <h3 className="font-bold text-[var(--text-muted)] uppercase tracking-wider text-xs mb-4 flex items-center gap-2">
              <Clock size={14} /> {t('tasks.schedule')}
            </h3>

            <div className="space-y-4">
              {todaysSessions.length === 0 && (
                <div className="p-6 text-center border border-[var(--border)] border-dashed rounded-xl text-[var(--text-muted)] text-sm">
                  {t('tasks.noSessions')}
                </div>
              )}
              {todaysSessions.map((session, idx) => (
                <div key={session.id} className="relative pl-6 pb-2 border-l border-[var(--border)] last:border-0 group">
                  <div className={`absolute -left-1.5 top-1 w-3 h-3 rounded-full border border-[var(--bg-main)] transition-colors ${session.completed ? 'bg-emerald-500' : 'bg-violet-500'}`}></div>
                  <div className={`p-4 rounded-xl border transition-all ${session.completed ? 'bg-[var(--bg-input)] border-[var(--border)] opacity-60' : 'bg-[var(--bg-card)] border-[var(--border)] shadow-sm hover:border-violet-500/30'}`}>
                    <div className="flex justify-between items-start">
                      <div>
                        <div className="text-[10px] font-mono text-violet-500 mb-1 opacity-70">{t('tasks.session')} {idx + 1}</div>
                        <h4 className="font-bold text-[var(--text-main)] text-sm">{session.title}</h4>
                        <p className="text-[10px] text-[var(--text-muted)] mt-1">{session.durationMinutes} min • {t('tasks.retrospective')}</p>
                      </div>
                      {!session.completed ? (
                        <button onClick={() => startSession(session)} className="bg-violet-500 text-white p-2 rounded-full hover:bg-violet-600 transition-colors shadow-lg shadow-violet-500/20 group-hover:scale-110">
                          <PlayCircle size={18} />
                        </button>
                      ) : <CheckCircle size={18} className="text-emerald-500" />}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-6">
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              {[
                { id: 'all', label: 'filter.all' },
                { id: 'active', label: 'filter.active' },
                { id: 'high', label: 'filter.high', icon: Flag },
                { id: 'completed', label: 'filter.completed' }
              ].map(f => (
                <button
                  key={f.id}
                  onClick={() => setFilter(f.id as any)}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border transition-all whitespace-nowrap ${
                    filter === f.id
                      ? 'bg-[var(--text-main)] text-[var(--bg-main)] border-[var(--text-main)]'
                      : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border)] hover:border-[var(--text-muted)]'
                  }`}
                >
                  {f.icon && <f.icon size={12} />}
                  {t(`tasks.${f.label}`)}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:flex-initial">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder={t('tasks.searchPlaceholder')}
                  className="bg-[var(--bg-card)] border border-[var(--border)] rounded-xl sm:rounded-lg pl-9 pr-3 py-2 sm:py-1.5 text-sm sm:text-xs text-[var(--text-main)] placeholder-[var(--text-muted)] focus:border-violet-500 outline-none w-full sm:w-44"
                />
              </div>
              {completedTasksTotal > 0 && (
                <button
                  onClick={async () => {
                    const ok = await confirmDialog({
                      title: t('tasks.clearCompleted'),
                      message: t('tasks.clearCompletedConfirm'),
                      confirmLabel: t('common.delete'),
                      cancelLabel: t('common.cancel'),
                      variant: 'danger'
                    });
                    if (ok) {
                      clearCompletedTasks();
                      showToast(settings.language === 'it' ? 'Attività completate rimosse.' : 'Completed tasks cleared.', 'success');
                    }
                  }}
                  className="text-xs px-2.5 py-1.5 rounded-lg border border-rose-500/20 bg-rose-500/10 text-rose-400 hover:bg-rose-500 hover:text-white transition-colors whitespace-nowrap flex items-center gap-1"
                  title={t('tasks.clearCompleted')}
                >
                  <Trash2 size={12} />
                  <span className="hidden sm:inline">{t('tasks.clearCompleted')}</span>
                </button>
              )}
            </div>
          </div>

          <form onSubmit={handleQuickAdd} className="mb-6 relative group bg-[var(--bg-card)] border border-[var(--border)] rounded-2xl sm:rounded-xl shadow-sm focus-within:border-violet-500 transition-all flex flex-col sm:flex-row sm:items-center p-2.5 sm:p-1.5 gap-2.5 sm:gap-2">
            <div className="flex items-center flex-1 min-w-0 gap-2">
              <Plus className="text-[var(--text-muted)] ml-1 sm:ml-3 shrink-0" size={18} />
              <input
                type="text"
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder={t('tasks.quickAdd')}
                className="flex-1 min-w-0 bg-transparent border-none py-1.5 sm:py-2 text-sm text-[var(--text-main)] focus:outline-none placeholder-[var(--text-muted)]"
              />
              <button type="submit" className="sm:hidden p-2.5 bg-violet-600 hover:bg-violet-700 text-white rounded-xl transition-colors shrink-0">
                <ArrowRight size={16} />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 pt-2 sm:pt-0 border-t sm:border-t-0 border-[var(--border)]">
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setNewTaskDate(today)}
                  className={`text-[11px] sm:text-[10px] font-mono px-2.5 sm:px-2 py-1.5 sm:py-1 rounded-lg sm:rounded border transition-colors ${newTaskDate === today ? 'bg-violet-500/15 text-violet-400 border-violet-500/40 font-bold' : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border)] hover:text-[var(--text-main)]'}`}
                >
                  {t('tasks.today')}
                </button>
                <button
                  type="button"
                  onClick={() => setNewTaskDate(tomorrow)}
                  className={`text-[11px] sm:text-[10px] font-mono px-2.5 sm:px-2 py-1.5 sm:py-1 rounded-lg sm:rounded border transition-colors ${newTaskDate === tomorrow ? 'bg-violet-500/15 text-violet-400 border-violet-500/40 font-bold' : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border)] hover:text-[var(--text-main)]'}`}
                >
                  {t('tasks.tomorrow')}
                </button>
                <input
                  type="date"
                  value={newTaskDate}
                  onChange={(e) => e.target.value && setNewTaskDate(e.target.value)}
                  className="text-xs sm:text-[11px] font-mono bg-[var(--bg-input)] border border-[var(--border)] rounded-lg px-2 py-1 text-[var(--text-main)] focus:border-violet-500 outline-none max-w-[135px]"
                  aria-label="Task date"
                />
              </div>

              <div className="flex items-center gap-1.5">
                <div className="flex bg-[var(--bg-input)] rounded-lg p-1 gap-1">
                  {[
                    { id: 'low', color: 'bg-blue-500' },
                    { id: 'medium', color: 'bg-violet-500' },
                    { id: 'high', color: 'bg-rose-500' }
                  ].map(p => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setNewPriority(p.id as any)}
                      className={`w-7 h-7 sm:w-6 sm:h-6 rounded flex items-center justify-center transition-all ${newPriority === p.id ? 'bg-[var(--bg-hover)] ring-1 ring-inset ring-[var(--text-muted)]' : 'hover:bg-[var(--bg-hover)]'}`}
                      title={t(`tasks.priority.${p.id}`)}
                    >
                      <div className={`w-2.5 h-2.5 sm:w-2 sm:h-2 rounded-full ${p.color} ${newPriority === p.id ? 'scale-125' : 'opacity-50'}`}></div>
                    </button>
                  ))}
                </div>

                <button type="submit" className="hidden sm:flex p-2 bg-violet-600 hover:bg-violet-700 text-white rounded-lg transition-colors">
                  <ArrowRight size={16} />
                </button>
              </div>
            </div>
          </form>

          {/* Today's Tasks */}
          <div className="space-y-2">
            {filteredTasks.length === 0 && (
              <div className="p-12 text-center text-[var(--text-muted)] flex flex-col items-center gap-3 border border-dashed border-[var(--border)] rounded-xl opacity-50">
                <Filter size={24}/>
                <p className="text-sm">{t('tasks.noTasks')}</p>
              </div>
            )}
            {filteredTasks.map(task => renderTaskRow(task, false))}
          </div>

          {/* Upcoming / Future Days Tasks */}
          <div className="mt-10 pt-6 border-t border-[var(--border)]">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-[var(--text-muted)] uppercase tracking-wider text-xs flex items-center gap-2">
                <Calendar size={14} className="text-violet-500" />
                {t('tasks.upcoming')} ({upcomingTasks.length})
              </h3>
            </div>

            {groupedUpcoming.length === 0 ? (
              <div className="p-6 text-center text-[var(--text-muted)] text-xs border border-dashed border-[var(--border)] rounded-xl opacity-60">
                {t('tasks.noUpcoming')}
              </div>
            ) : (
              <div className="space-y-6">
                {groupedUpcoming.map(group => (
                  <div key={group.date} className="space-y-2">
                    <div className="flex items-center gap-2 px-1">
                      <span className="text-xs font-mono font-bold text-violet-400 capitalize">
                        {formatUpcomingHeader(group.date)}
                      </span>
                      <span className="text-[10px] font-mono text-[var(--text-muted)]">
                        ({group.tasks.length})
                      </span>
                    </div>
                    <div className="space-y-2">
                      {group.tasks.map(task => renderTaskRow(task, true))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Tasks;
