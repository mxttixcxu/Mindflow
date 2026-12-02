import React, { useState, useMemo, useEffect } from 'react';
import { useStudy, generateId, getLocalDate } from '../context/StudyContext';
import { useUI } from '../context/UIContext';
import { addDaysToLocalDate, parseLocalDate, normalizeDate } from '../utils/dateUtils';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle, Circle, Clock, PlayCircle, Plus, Flag, MoreHorizontal, Edit2, Trash2, X, Check,
  Filter, CalendarClock, ArrowRight, RefreshCw, CalendarDays, GripVertical, Calendar, Search,
  ChevronUp, ChevronDown, GraduationCap, FolderKanban
} from 'lucide-react';
import PageHeader from '../components/PageHeader';
import { Task, Test } from '../types';

const Tasks = () => {
  const {
    tasks, tests, projects, sessions,
    toggleTaskComplete, addTask, deleteTask, clearCompletedTasks,
    updateTaskPriority, updateTaskDate, batchUpdateTasks,
    updateSession, reorderTasks, settings, t
  } = useStudy();
  const { confirmDialog, showToast } = useUI();
  const navigate = useNavigate();
  const isIt = settings.language === 'it';

  const [today, setToday] = useState<string>(() => getLocalDate());
  useEffect(() => {
    const syncToday = () => {
      const current = getLocalDate();
      setToday(prev => (prev !== current ? current : prev));
    };
    const interval = setInterval(syncToday, 30000);
    const handleVisibility = () => { if (document.visibilityState === 'visible') syncToday(); };
    window.addEventListener('focus', syncToday);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', syncToday);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  const tomorrow = useMemo(() => addDaysToLocalDate(today, 1), [today]);

  // Quick-add input states
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newPriority, setNewPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [newTaskDate, setNewTaskDate] = useState<string>(() => getLocalDate());
  const [newTaskTestId, setNewTaskTestId] = useState<string>('');
  const [newTaskProjectId, setNewTaskProjectId] = useState<string>('');

  useEffect(() => {
    setNewTaskDate(prev => (!prev || prev < today ? today : prev));
  }, [today]);

  // Filter & UI states
  const [filter, setFilter] = useState<'all' | 'active' | 'completed' | 'high'>('all');
  const [scopeFilter, setScopeFilter] = useState<string>('all'); // 'all' | 'test:<id>' | 'proj:<id>'
  const [searchQuery, setSearchQuery] = useState('');
  const [showAllOverdue, setShowAllOverdue] = useState(false);
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editPriority, setEditPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [editTestId, setEditTestId] = useState('');
  const [editProjectId, setEditProjectId] = useState('');
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);

  const realTests = useMemo(() => tests.filter(ex => ex.type !== 'simulation'), [tests]);
  const testMap = useMemo(() => new Map(realTests.map(ex => [ex.id, ex])), [realTests]);
  const projectMap = useMemo(() => new Map(projects.map(p => [p.id, p])), [projects]);

  const activeTests = useMemo(() => realTests.filter(ex => {
    const isGraded = (ex.grade !== undefined && ex.grade !== null && !isNaN(ex.grade)) || Boolean(ex.cumLaude);
    const isPast = Boolean(ex.date && normalizeDate(ex.date) < today);
    return !isGraded && !isPast;
  }), [realTests, today]);
  const activeTestIds = useMemo(() => new Set(activeTests.map(ex => ex.id)), [activeTests]);

  const activeProjects = useMemo(() => projects.filter(p => {
    if (p.completed) return false;
    if (p.deadline && normalizeDate(p.deadline) < today) return false;
    return true;
  }), [projects, today]);
  const activeProjectIds = useMemo(() => new Set(activeProjects.map(p => p.id)), [activeProjects]);

  const formatExamLabel = (ex: Test) => {
    const subj = ex.subject?.trim();
    if (subj && subj.toLowerCase() !== 'general' && subj.toLowerCase() !== ex.title.trim().toLowerCase()) {
      return `${ex.title} · ${subj}`;
    }
    return ex.title;
  };

  const matchesActiveFilters = (task: Task) => {
    const q = searchQuery.trim().toLowerCase();
    if (q && !task.title.toLowerCase().includes(q)) return false;
    if (filter === 'active' && task.completed) return false;
    if (filter === 'completed' && !task.completed) return false;
    if (filter === 'high' && task.priority !== 'high') return false;
    if (scopeFilter.startsWith('test:') && task.testId !== scopeFilter.slice(5)) return false;
    if (scopeFilter.startsWith('proj:') && task.projectId !== scopeFilter.slice(5)) return false;
    return true;
  };

  // Derived lists
  const overdueTasks = useMemo(() =>
    tasks.filter(tk => tk.date && tk.date !== 'null' && normalizeDate(tk.date) < today && !tk.completed),
    [tasks, today]
  );

  const overdueSessions = useMemo(() =>
    sessions.filter(s => !s.completed && s.date < today),
    [sessions, today]
  );

  const todaysTasks = useMemo(() =>
    tasks.filter(tk => !tk.date || tk.date === 'null' || normalizeDate(tk.date) === today),
    [tasks, today]
  );

  const filteredTasks = useMemo(() =>
    todaysTasks
      .filter(matchesActiveFilters)
      .sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        return (a.order ?? 0) - (b.order ?? 0);
      }),
    [todaysTasks, filter, searchQuery, scopeFilter]
  );

  const upcomingTasks = useMemo(() =>
    tasks
      .filter(tk => tk.date && tk.date !== 'null' && normalizeDate(tk.date) > today)
      .filter(matchesActiveFilters)
      .sort((a, b) => {
        const dA = normalizeDate(a.date);
        const dB = normalizeDate(b.date);
        if (dA !== dB) return dA.localeCompare(dB);
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        return (a.order ?? 0) - (b.order ?? 0);
      }),
    [tasks, today, filter, searchQuery, scopeFilter]
  );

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

  const todaysSessions = useMemo(() => sessions.filter(s => s.date === today), [sessions, today]);
  const completedTasksTotal = useMemo(() => tasks.filter(tk => tk.completed).length, [tasks]);
  const totalItems = todaysTasks.length + todaysSessions.length;
  const completedItems = todaysTasks.filter(tk => tk.completed).length + todaysSessions.filter(s => s.completed).length;
  const progress = totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : 0;

  // Actions
  const handleQuickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    addTask({
      id: generateId(),
      title: newTaskTitle.trim(),
      completed: false,
      date: newTaskDate ? normalizeDate(newTaskDate) : today,
      priority: newPriority,
      testId: newTaskTestId || undefined,
      projectId: newTaskProjectId || undefined,
    });
    setNewTaskTitle('');
    setNewPriority('medium');
  };

  const handleDeleteWithUndo = (task: Task) => {
    deleteTask(task.id);
    setActiveMenuId(null);
    showToast(
      isIt ? `Attività "${task.title}" eliminata.` : `Task "${task.title}" deleted.`,
      'info',
      undefined,
      6000,
      {
        label: isIt ? 'Annulla' : 'Undo',
        onClick: () => addTask(task),
      }
    );
  };

  const handleRescheduleOverdue = () => {
    batchUpdateTasks(overdueTasks.map(tk => ({ id: tk.id, changes: { date: today } })));
    showToast(isIt ? `${overdueTasks.length} attività spostate a oggi.` : `Rescheduled ${overdueTasks.length} overdue tasks to today.`, 'success');
  };

  const handleRescheduleOverdueSessions = () => {
    overdueSessions.forEach(s => updateSession(s.id, { date: today }));
    showToast(isIt ? `${overdueSessions.length} sessioni spostate a oggi.` : `Rescheduled ${overdueSessions.length} missed sessions to today.`, 'success');
  };

  const cycleTaskPriority = (task: Task) => {
    const current = task.priority || 'medium';
    const next = current === 'low' ? 'medium' : current === 'medium' ? 'high' : 'low';
    updateTaskPriority(task.id, next);
  };

  const startSession = (session: any) => navigate('/session', { state: { session } });

  const startTaskSession = (task: Task) => {
    navigate('/session', {
      state: {
        session: {
          id: 'temp-' + generateId(),
          title: task.title,
          durationMinutes: settings.focusDuration || 25,
          taskId: task.id,
          testId: task.testId,
          date: today,
          completed: false
        }
      }
    });
  };

  const startEditingTask = (task: Task) => {
    setEditingTaskId(task.id);
    setEditTitle(task.title);
    setEditDate(task.date && task.date !== 'null' ? normalizeDate(task.date) : today);
    setEditPriority(task.priority || 'medium');
    setEditTestId(task.testId || '');
    setEditProjectId(task.projectId || '');
    setActiveMenuId(null);
  };

  const handleEditSave = () => {
    if (editingTaskId && editTitle.trim()) {
      batchUpdateTasks([{
        id: editingTaskId,
        changes: {
          title: editTitle.trim(),
          date: editDate ? normalizeDate(editDate) : today,
          priority: editPriority,
          testId: editTestId || undefined,
          projectId: editProjectId || undefined,
        }
      }]);
    }
    setEditingTaskId(null);
  };

  const updateTaskSubject = (taskId: string, testId: string) => {
    batchUpdateTasks([{ id: taskId, changes: { testId: testId || undefined } }]);
  };

  // Drag & Drop + Mobile Reorder (ONLY enabled when unfiltered!)
  const isDragEnabled = filter === 'all' && !searchQuery.trim() && scopeFilter === 'all';

  const moveTaskByStep = (taskId: string, delta: -1 | 1) => {
    if (!isDragEnabled) return;
    const items = [...filteredTasks];
    const idx = items.findIndex(tk => tk.id === taskId);
    const targetIdx = idx + delta;
    if (idx === -1 || targetIdx < 0 || targetIdx >= items.length) return;
    const [removed] = items.splice(idx, 1);
    items.splice(targetIdx, 0, removed);
    reorderTasks(items);
  };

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
    const dragIndex = items.findIndex(tk => tk.id === draggedTaskId);
    const hoverIndex = items.findIndex(tk => tk.id === targetId);
    if (dragIndex === -1 || hoverIndex === -1) { setDraggedTaskId(null); return; }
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
    const locale = isIt ? 'it-IT' : 'en-US';
    const dt = parseLocalDate(dateStr);
    const formatted = dt.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
    return dateStr === tomorrow ? `${t('tasks.tomorrow')} • ${formatted}` : formatted;
  };

  const priorityColors = {
    low: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/25 hover:bg-blue-500/20',
    medium: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25 hover:bg-amber-500/20',
    high: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/25 hover:bg-rose-500/20'
  };

  const renderTaskRow = (task: Task, isUpcoming: boolean, idx = 0, totalLen = 0) => {
    const isBeingDragged = !isUpcoming && draggedTaskId === task.id;
    const linkedExam = task.testId ? testMap.get(task.testId) : undefined;
    const linkedProject = task.projectId ? projectMap.get(task.projectId) : undefined;

    return (
      <div
        key={task.id}
        draggable={!isUpcoming && isDragEnabled && editingTaskId !== task.id}
        onDragStart={!isUpcoming && editingTaskId !== task.id ? (e) => handleDragStart(e, task.id) : undefined}
        onDragOver={!isUpcoming ? handleDragOver : undefined}
        onDrop={!isUpcoming ? (e) => handleDrop(e, task.id) : undefined}
        className={`group flex items-center justify-between p-3 bg-[var(--bg-card)] rounded-xl border border-[var(--border)] hover:border-[var(--text-muted)] transition-all shadow-sm relative ${!isUpcoming && isDragEnabled && editingTaskId !== task.id ? 'cursor-move' : ''} ${isBeingDragged ? 'opacity-50 border-dashed border-violet-500' : ''}`}
      >
        {editingTaskId === task.id ? (
          <div className="w-full space-y-2.5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 w-full">
              <input
                autoFocus
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleEditSave();
                  if (e.key === 'Escape') setEditingTaskId(null);
                }}
                className="flex-1 min-w-0 bg-[var(--bg-input)] text-sm px-3 py-2 rounded-lg border border-violet-500 outline-none text-[var(--text-main)]"
              />
              <button type="button" onClick={handleEditSave} className="text-emerald-500 hover:bg-[var(--bg-input)] p-2 rounded-lg" title={t('common.save')}><Check size={16} /></button>
              <button type="button" onClick={() => setEditingTaskId(null)} className="text-rose-500 hover:bg-[var(--bg-input)] p-2 rounded-lg" title={t('common.cancel')}><X size={16} /></button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[var(--border)]/60">
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  type="date"
                  value={editDate}
                  onChange={(e) => e.target.value && setEditDate(e.target.value)}
                  className="text-[11px] font-mono bg-[var(--bg-input)] border border-[var(--border)] rounded-lg px-2 py-1 text-[var(--text-main)] focus:border-violet-500 outline-none max-w-[132px]"
                />
                {(activeTests.length > 0 || (editTestId && testMap.has(editTestId))) && (
                  <select
                    value={editTestId}
                    onChange={(e) => setEditTestId(e.target.value)}
                    className="text-[11px] bg-[var(--bg-input)] border border-[var(--border)] rounded-lg px-2 py-1 text-[var(--text-main)] focus:border-violet-500 outline-none max-w-[175px]"
                  >
                    <option value="">🎓 {isIt ? 'Nessuna materia' : 'No subject'}</option>
                    {editTestId && !activeTestIds.has(editTestId) && testMap.get(editTestId) && (
                      <option value={editTestId}>
                        {formatExamLabel(testMap.get(editTestId)!)} ({isIt ? 'passato' : 'past'})
                      </option>
                    )}
                    {activeTests.map(ex => (
                      <option key={ex.id} value={ex.id}>{formatExamLabel(ex)}</option>
                    ))}
                  </select>
                )}
                {(activeProjects.length > 0 || (editProjectId && projectMap.has(editProjectId))) && (
                  <select
                    value={editProjectId}
                    onChange={(e) => setEditProjectId(e.target.value)}
                    className="text-[11px] bg-[var(--bg-input)] border border-[var(--border)] rounded-lg px-2 py-1 text-[var(--text-main)] focus:border-violet-500 outline-none max-w-[160px]"
                  >
                    <option value="">📁 {isIt ? 'Nessun progetto' : 'No project'}</option>
                    {editProjectId && !activeProjectIds.has(editProjectId) && projectMap.get(editProjectId) && (
                      <option value={editProjectId}>
                        {projectMap.get(editProjectId)!.title} ({isIt ? 'passato' : 'past'})
                      </option>
                    )}
                    {activeProjects.map(p => (
                      <option key={p.id} value={p.id}>{p.title}</option>
                    ))}
                  </select>
                )}
              </div>
              <div className="flex items-center gap-1 bg-[var(--bg-input)] p-0.5 rounded-lg border border-[var(--border)]">
                {(['low', 'medium', 'high'] as const).map(p => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setEditPriority(p)}
                    className={`text-[9px] px-2 py-0.5 rounded uppercase font-bold transition-colors ${
                      editPriority === p
                        ? `${priorityColors[p]} border`
                        : 'text-[var(--text-muted)] hover:text-[var(--text-main)] border border-transparent'
                    }`}
                  >
                    {t(`tasks.priority.${p}`)}
                  </button>
                ))}
              </div>
            </div>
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

              <div className="flex-1 min-w-[140px]">
                <span className={`block font-medium text-sm break-words sm:truncate transition-all ${task.completed ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-main)]'}`}>
                  {task.title}
                </span>
                {((activeTests.length > 0 || linkedExam) && (linkedExam || !task.completed) || linkedProject) && (
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    {(activeTests.length > 0 || linkedExam) && (linkedExam || !task.completed) && (
                      <div
                        className="relative inline-flex items-center"
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <GraduationCap
                          size={10}
                          className={`pointer-events-none absolute left-1.5 ${linkedExam ? 'text-rose-500' : 'text-[var(--text-muted)]'}`}
                        />
                        <select
                          value={task.testId || ''}
                          onChange={(e) => updateTaskSubject(task.id, e.target.value)}
                          aria-label={isIt ? 'Materia associata' : 'Linked subject'}
                          title={isIt ? 'Associa o cambia materia/esame' : 'Assign or change subject/exam'}
                          className={`appearance-none cursor-pointer text-[10px] pl-5 pr-4 py-0.5 rounded-md outline-none max-w-[180px] truncate transition-colors ${
                            linkedExam
                              ? 'font-medium bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/25 hover:bg-rose-500/20'
                              : 'border border-dashed border-[var(--border)] text-[var(--text-muted)] hover:text-rose-500 hover:border-rose-500/40 bg-transparent hover:bg-rose-500/5 opacity-75 md:opacity-55 md:group-hover:opacity-100 md:group-focus-within:opacity-100'
                          }`}
                        >
                          <option value="">
                            {linkedExam
                              ? (isIt ? '— Nessuna materia' : '— No subject')
                              : (isIt ? '+ Materia' : '+ Subject')}
                          </option>
                          {linkedExam && !activeTestIds.has(linkedExam.id) && (
                            <option value={linkedExam.id}>
                              {formatExamLabel(linkedExam)} ({isIt ? 'passato' : 'past'})
                            </option>
                          )}
                          {activeTests.map(ex => (
                            <option key={ex.id} value={ex.id}>{formatExamLabel(ex)}</option>
                          ))}
                        </select>
                        <ChevronDown
                          size={9}
                          className={`pointer-events-none absolute right-1 ${linkedExam ? 'text-rose-500/70' : 'text-[var(--text-muted)]/70'}`}
                        />
                      </div>
                    )}
                    {linkedProject && (
                      <button
                        type="button"
                        onClick={() => navigate('/overview')}
                        className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-violet-500/10 text-violet-500 dark:text-violet-400 border border-violet-500/20 hover:bg-violet-500/20"
                      >
                        <FolderKanban size={9} /> {linkedProject.title}
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pl-7 sm:pl-0 shrink-0">
                {!task.completed && !isUpcoming && (
                  <button
                    onClick={(e) => { e.stopPropagation(); updateTaskDate(task.id, tomorrow); }}
                    className="flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded border bg-emerald-500/5 text-emerald-500 border-emerald-500/20 hover:bg-amber-500/10 hover:text-amber-500 hover:border-amber-500/20 transition-all group/date shrink-0"
                    title={t('tasks.tomorrow')}
                  >
                    <CalendarDays size={10} className="group-hover/date:hidden" />
                    <ArrowRight size={10} className="hidden group-hover/date:block" />
                    <span className="group-hover/date:hidden">{t('tasks.today')}</span>
                    <span className="hidden group-hover/date:inline">{t('tasks.later')}</span>
                  </button>
                )}

                {!task.completed && isUpcoming && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <input
                      type="date"
                      value={normalizeDate(task.date)}
                      onChange={(e) => { if (e.target.value) updateTaskDate(task.id, e.target.value); }}
                      onClick={(e) => e.stopPropagation()}
                      className="text-[10px] font-mono bg-[var(--bg-input)] border border-[var(--border)] rounded px-1.5 py-0.5 text-[var(--text-muted)] focus:border-violet-500 outline-none max-w-[125px]"
                    />
                    <button
                      onClick={(e) => { e.stopPropagation(); updateTaskDate(task.id, today); }}
                      className="text-[10px] font-mono px-1.5 py-0.5 rounded border bg-violet-500/10 text-violet-400 border-violet-500/20 hover:bg-violet-500 hover:text-white transition-all whitespace-nowrap"
                    >
                      {t('tasks.moveToToday')}
                    </button>
                  </div>
                )}

                {!task.completed && (
                  <button
                    onClick={(e) => { e.stopPropagation(); cycleTaskPriority(task); }}
                    className={`text-[9px] px-1.5 py-0.5 rounded border uppercase tracking-wider font-bold transition-colors cursor-pointer ${priorityColors[task.priority || 'medium']}`}
                  >
                    {t(`tasks.priority.${task.priority || 'medium'}`)}
                  </button>
                )}
                {task.completed && <span className="text-[9px] text-emerald-500">{t('common.completed')}</span>}
              </div>
            </div>

            <div className="flex items-center gap-1 sm:gap-1.5 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 transition-opacity ml-2 shrink-0 self-start sm:self-center">
              {!isUpcoming && isDragEnabled && totalLen > 1 && (
                <div className="flex sm:hidden items-center">
                  <button
                    disabled={idx === 0}
                    onClick={() => moveTaskByStep(task.id, -1)}
                    className="p-1 text-[var(--text-muted)] disabled:opacity-30"
                    aria-label="Move up"
                  >
                    <ChevronUp size={14} />
                  </button>
                  <button
                    disabled={idx === totalLen - 1}
                    onClick={() => moveTaskByStep(task.id, 1)}
                    className="p-1 text-[var(--text-muted)] disabled:opacity-30"
                    aria-label="Move down"
                  >
                    <ChevronDown size={14} />
                  </button>
                </div>
              )}

              {!task.completed && (
                <button
                  onClick={() => startTaskSession(task)}
                  className="text-xs bg-[var(--bg-input)] hover:bg-violet-500/10 text-[var(--text-muted)] hover:text-violet-500 px-2 py-1.5 rounded-lg border border-[var(--border)] transition-all flex items-center gap-1"
                  title="Start Focus Session"
                >
                  <PlayCircle size={14} />
                </button>
              )}
              <button
                onClick={(e) => { e.stopPropagation(); setActiveMenuId(activeMenuId === task.id ? null : task.id); }}
                className="text-[var(--text-muted)] hover:text-[var(--text-main)] p-1.5 hover:bg-[var(--bg-input)] rounded-lg relative"
              >
                <MoreHorizontal size={16} />
                {activeMenuId === task.id && (
                  <div className="absolute right-0 top-8 bg-[var(--bg-card)] border border-[var(--border)] rounded-lg shadow-xl z-20 w-36 overflow-hidden animate-fade-in">
                    <button onClick={() => startEditingTask(task)} className="w-full text-left px-3.5 py-2 text-xs text-[var(--text-main)] hover:bg-[var(--bg-hover)] flex items-center gap-2">
                      <Edit2 size={12} /> {t('common.edit')}
                    </button>
                    <button onClick={() => handleDeleteWithUndo(task)} className="w-full text-left px-3.5 py-2 text-xs hover:bg-[var(--bg-hover)] text-rose-500 flex items-center gap-2">
                      <Trash2 size={12} /> {t('common.delete')}
                    </button>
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
        subtitle={new Date().toLocaleDateString(isIt ? 'it-IT' : 'en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
      />

      {/* Overdue Tasks Banner (Full Expandable Recovery) */}
      {overdueTasks.length > 0 && (
        <div className="mb-4 bg-amber-500/10 border border-amber-500/20 rounded-xl p-4 space-y-3 animate-slide-up">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-amber-500/20 rounded-full text-amber-500 shrink-0"><CalendarClock size={20} /></div>
              <div>
                <h3 className="text-sm font-bold text-[var(--text-main)]">{t('tasks.recover')}</h3>
                <p className="text-xs text-[var(--text-muted)]">{t('tasks.recoverText')} ({overdueTasks.length})</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {overdueTasks.length > 3 && (
                <button
                  onClick={() => setShowAllOverdue(v => !v)}
                  className="px-3 py-1.5 rounded-lg border border-amber-500/30 text-amber-400 text-xs font-bold hover:bg-amber-500/15"
                >
                  {showAllOverdue ? (isIt ? 'Riduci' : 'Show less') : (isIt ? `Mostra tutte (${overdueTasks.length})` : `Show all (${overdueTasks.length})`)}
                </button>
              )}
              <button
                onClick={handleRescheduleOverdue}
                className="flex items-center gap-2 px-4 py-2 bg-amber-500 text-black font-bold text-xs rounded-lg hover:bg-amber-400 transition-colors shadow-sm"
              >
                <RefreshCw size={14} /> {t('tasks.reschedule')}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {(showAllOverdue ? overdueTasks : overdueTasks.slice(0, 4)).map(task => (
              <div key={task.id} className="inline-flex items-center gap-1.5 text-[11px] bg-[var(--bg-card)] text-[var(--text-main)] px-2.5 py-1 rounded-lg border border-amber-500/30">
                <button onClick={() => updateTaskDate(task.id, today)} className="text-amber-400 hover:underline truncate max-w-[180px]" title={task.title}>
                  + {task.title}
                </button>
                <span className="text-[9px] font-mono text-[var(--text-muted)]">{task.date}</span>
                <button onClick={() => handleDeleteWithUndo(task)} className="text-[var(--text-muted)] hover:text-rose-400">
                  <X size={11} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Overdue Scheduled Sessions Recovery */}
      {overdueSessions.length > 0 && (
        <div className="mb-6 bg-violet-500/10 border border-violet-500/25 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-[var(--text-main)]">
            <span className="font-bold text-violet-400">{overdueSessions.length}</span>{' '}
            {isIt ? 'sessioni di studio pianificate nei giorni scorsi non completate.' : 'missed study sessions from previous days.'}
          </div>
          <button
            onClick={handleRescheduleOverdueSessions}
            className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold shrink-0"
          >
            {isIt ? 'Sposta tutte a oggi' : 'Move all to today'}
          </button>
        </div>
      )}

      {/* Daily Progress Header */}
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
            {(['low', 'medium', 'high'] as const).map(p => {
              const count = todaysTasks.filter(tk => tk.priority === p && !tk.completed).length;
              if (count === 0) return null;
              const colors = { low: 'text-blue-400 bg-blue-400/10 border-blue-400/20', medium: 'text-violet-400 bg-violet-400/10 border-violet-400/20', high: 'text-rose-400 bg-rose-400/10 border-rose-400/20' };
              return (
                <span key={p} className={`text-[10px] px-2 py-0.5 rounded border capitalize ${colors[p]}`}>
                  {count} {t(`tasks.priority.${p}`)}
                </span>
              );
            })}
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-8">
        {/* Left: Today's Study Sessions */}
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
                    <div className="flex justify-between items-start gap-2">
                      <div className="min-w-0">
                        <div className="text-[10px] font-mono text-violet-500 mb-1 opacity-70">{t('tasks.session')} {idx + 1}</div>
                        <h4 className="font-bold text-[var(--text-main)] text-sm break-words">{session.title}</h4>
                        <p className="text-[10px] text-[var(--text-muted)] mt-1">{session.durationMinutes} min • {t('tasks.retrospective')}</p>
                      </div>
                      {!session.completed ? (
                        <button onClick={() => startSession(session)} className="bg-violet-500 text-white p-2 rounded-full hover:bg-violet-600 transition-colors shadow-lg shadow-violet-500/20 shrink-0">
                          <PlayCircle size={18} />
                        </button>
                      ) : <CheckCircle size={18} className="text-emerald-500 shrink-0" />}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Tasks List & Filters */}
        <div className="lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
              {[
                { id: 'all', label: 'filter.all' },
                { id: 'active', label: 'filter.active' },
                { id: 'high', label: 'filter.high', icon: Flag },
                { id: 'completed', label: 'filter.completed' }
              ].map(f => (
                <button
                  key={f.id}
                  onClick={() => setFilter(f.id as any)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-all whitespace-nowrap ${
                    filter === f.id
                      ? 'bg-[var(--text-main)] text-[var(--bg-main)] border-[var(--text-main)]'
                      : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border)] hover:border-[var(--text-muted)]'
                  }`}
                >
                  {f.icon && <f.icon size={12} />}
                  {t(`tasks.${f.label}`)}
                </button>
              ))}

              {(activeTests.length > 0 || activeProjects.length > 0) && (
                <select
                  value={scopeFilter}
                  onChange={e => setScopeFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg text-xs bg-[var(--bg-card)] border border-[var(--border)] text-[var(--text-main)] outline-none focus:border-violet-500 max-w-[160px]"
                >
                  <option value="all">{isIt ? 'Tutte materie/progetti' : 'All exams/projects'}</option>
                  {activeTests.map(ex => (
                    <option key={ex.id} value={`test:${ex.id}`}>🎓 {formatExamLabel(ex)}</option>
                  ))}
                  {activeProjects.map(p => (
                    <option key={p.id} value={`proj:${p.id}`}>📁 {p.title}</option>
                  ))}
                </select>
              )}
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
                      showToast(isIt ? 'Attività completate rimosse.' : 'Completed tasks cleared.', 'success');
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

          {/* Quick-Add Form with Exam/Project Link */}
          <form onSubmit={handleQuickAdd} className="mb-6 bg-[var(--bg-card)] border border-[var(--border)] rounded-2xl sm:rounded-xl shadow-sm focus-within:border-violet-500 transition-all p-2.5 space-y-2">
            <div className="flex items-center gap-2">
              <Plus className="text-[var(--text-muted)] ml-1 shrink-0" size={18} />
              <input
                type="text"
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder={t('tasks.quickAdd')}
                className="flex-1 min-w-0 bg-transparent border-none py-1.5 text-sm text-[var(--text-main)] focus:outline-none placeholder-[var(--text-muted)]"
              />
              <button type="submit" className="p-2 bg-violet-600 hover:bg-violet-700 text-white rounded-lg transition-colors shrink-0">
                <ArrowRight size={16} />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border)]/60">
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setNewTaskDate(today)}
                  className={`text-[10px] font-mono px-2 py-1 rounded border transition-colors ${newTaskDate === today ? 'bg-violet-500/15 text-violet-400 border-violet-500/40 font-bold' : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border)]'}`}
                >
                  {t('tasks.today')}
                </button>
                <button
                  type="button"
                  onClick={() => setNewTaskDate(tomorrow)}
                  className={`text-[10px] font-mono px-2 py-1 rounded border transition-colors ${newTaskDate === tomorrow ? 'bg-violet-500/15 text-violet-400 border-violet-500/40 font-bold' : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border)]'}`}
                >
                  {t('tasks.tomorrow')}
                </button>
                <input
                  type="date"
                  value={newTaskDate}
                  onChange={(e) => e.target.value && setNewTaskDate(e.target.value)}
                  className="text-[11px] font-mono bg-[var(--bg-input)] border border-[var(--border)] rounded-lg px-2 py-1 text-[var(--text-main)] focus:border-violet-500 outline-none max-w-[130px]"
                />

                {activeTests.length > 0 && (
                  <select
                    value={newTaskTestId}
                    onChange={e => setNewTaskTestId(e.target.value)}
                    className="text-[11px] bg-[var(--bg-input)] border border-[var(--border)] rounded-lg px-2 py-1 text-[var(--text-muted)] focus:border-violet-500 outline-none max-w-[155px]"
                  >
                    <option value="">🎓 {isIt ? 'Materia / Esame...' : 'Subject / Exam...'}</option>
                    {activeTests.map(ex => <option key={ex.id} value={ex.id}>{formatExamLabel(ex)}</option>)}
                  </select>
                )}

                {activeProjects.length > 0 && (
                  <select
                    value={newTaskProjectId}
                    onChange={e => setNewTaskProjectId(e.target.value)}
                    className="text-[11px] bg-[var(--bg-input)] border border-[var(--border)] rounded-lg px-2 py-1 text-[var(--text-muted)] focus:border-violet-500 outline-none max-w-[135px]"
                  >
                    <option value="">📁 {isIt ? 'Progetto...' : 'Project...'}</option>
                    {activeProjects.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
                  </select>
                )}
              </div>

              <div className="flex bg-[var(--bg-input)] rounded-lg p-1 gap-1">
                {([
                  { id: 'low', color: 'bg-blue-500' },
                  { id: 'medium', color: 'bg-violet-500' },
                  { id: 'high', color: 'bg-rose-500' }
                ] as const).map(p => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setNewPriority(p.id)}
                    className={`w-6 h-6 rounded flex items-center justify-center transition-all ${newPriority === p.id ? 'bg-[var(--bg-hover)] ring-1 ring-inset ring-[var(--text-muted)]' : 'hover:bg-[var(--bg-hover)]'}`}
                    title={t(`tasks.priority.${p.id}`)}
                  >
                    <div className={`w-2 h-2 rounded-full ${p.color} ${newPriority === p.id ? 'scale-125' : 'opacity-50'}`}></div>
                  </button>
                ))}
              </div>
            </div>
          </form>

          {/* Today's Tasks */}
          <div className="space-y-2">
            {filteredTasks.length === 0 && (
              <div className="p-12 text-center text-[var(--text-muted)] flex flex-col items-center gap-3 border border-dashed border-[var(--border)] rounded-xl opacity-50">
                <Filter size={24} />
                <p className="text-sm">{t('tasks.noTasks')}</p>
              </div>
            )}
            {filteredTasks.map((task, idx) => renderTaskRow(task, false, idx, filteredTasks.length))}
          </div>

          {/* Upcoming Tasks (also filtered!) */}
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
                      <span className="text-xs font-mono font-bold text-violet-400 capitalize">{formatUpcomingHeader(group.date)}</span>
                      <span className="text-[10px] font-mono text-[var(--text-muted)]">({group.tasks.length})</span>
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
