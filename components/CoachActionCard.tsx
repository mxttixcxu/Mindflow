import React, { useState, useEffect, useMemo } from 'react';
import { CoachActionPlan } from '../utils/coachActions';
import { useStudy, generateId } from '../context/StudyContext';
import { useAuth } from '../context/AuthContext';
import { useUI } from '../context/UIContext';
import { normalizeDate, addDaysToLocalDate, parseLocalDate, getLocalToday } from '../utils/dateUtils';
import { Task, Test, Project, Session } from '../types';
import {
  Check, CheckCircle2, Calendar, ListTodo, GraduationCap, FolderKanban,
  Sparkles, Clock, ArrowRight, RefreshCw, Trash2, AlertTriangle, CalendarClock
} from 'lucide-react';

interface CoachActionCardProps {
  plan: CoachActionPlan;
  actionId: string;
}

interface EditableTaskItem {
  title: string;
  date: string;
  priority: 'low' | 'medium' | 'high';
  testId?: string;
}

interface EditableSessionItem {
  title: string;
  date: string;
  durationMinutes: number;
  method?: string;
  testId?: string;
}

interface EditableRescheduleTaskItem {
  taskId: string;
  originalTitle: string;
  originalDate: string;
  originalPriority: 'low' | 'medium' | 'high';
  newDate: string;
  newTitle?: string;
  newPriority?: 'low' | 'medium' | 'high';
  reason?: string;
}

interface EditableRescheduleSessionItem {
  sessionId: string;
  originalTitle: string;
  originalDate: string;
  originalDuration: number;
  newDate: string;
  newDurationMinutes?: number;
  reason?: string;
}

interface ResolvedDeleteTaskItem {
  taskId: string;
  title: string;
  date?: string;
  reason?: string;
}

function getAppliedKey(userId?: string) {
  return `mindflow_applied_coach_actions_${userId || 'anon'}`;
}

function isActionApplied(actionId: string, userId?: string): boolean {
  try {
    const raw = localStorage.getItem(getAppliedKey(userId));
    if (!raw) return false;
    const list: string[] = JSON.parse(raw);
    return Array.isArray(list) && list.includes(actionId);
  } catch {
    return false;
  }
}

function markActionApplied(actionId: string, userId?: string) {
  try {
    const key = getAppliedKey(userId);
    const raw = localStorage.getItem(key);
    const list: string[] = raw ? JSON.parse(raw) : [];
    if (!list.includes(actionId)) {
      localStorage.setItem(key, JSON.stringify([...list.slice(-150), actionId]));
    }
  } catch {}
}

const formatShortHumanDate = (dateStr: string, locale: string, isIt: boolean): { label: string; tag?: string } => {
  const today = getLocalToday();
  const tomorrow = addDaysToLocalDate(today, 1);
  const dt = parseLocalDate(dateStr);
  const label = dt.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
  if (dateStr === today) return { label, tag: isIt ? 'Oggi' : 'Today' };
  if (dateStr === tomorrow) return { label, tag: isIt ? 'Domani' : 'Tomorrow' };
  return { label };
};

const CoachActionCard: React.FC<CoachActionCardProps> = ({ plan, actionId }) => {
  const { user } = useAuth();
  const {
    tasks: existingTasks,
    tests: existingTests,
    sessions: existingSessions,
    addTasks,
    addTests,
    addProjects,
    addSession,
    batchUpdateTasks,
    deleteTask,
    updateSession,
    settings,
    t,
  } = useStudy();
  const { showToast } = useUI();

  const isIt = settings.language === 'it';
  const locale = isIt ? 'it-IT' : 'en-US';

  const realExamMap = useMemo(() => {
    const map = new Map<string, Test>();
    existingTests.filter(ex => ex.type !== 'simulation').forEach(ex => map.set(ex.id, ex));
    return map;
  }, [existingTests]);

  const buildInitialTasks = (): EditableTaskItem[] =>
    (plan.tasks || []).map(item => ({
      title: item.title,
      date: normalizeDate(item.date),
      priority: item.priority || 'medium',
      testId: item.testId && realExamMap.has(item.testId) ? item.testId : undefined,
    }));

  const buildInitialSessions = (): EditableSessionItem[] =>
    (plan.sessions || []).map(item => ({
      title: item.title,
      date: normalizeDate(item.date),
      durationMinutes: item.durationMinutes || 35,
      method: item.method,
      testId: item.testId && realExamMap.has(item.testId) ? item.testId : undefined,
    }));

  const buildInitialRescheduleTasks = (): EditableRescheduleTaskItem[] => {
    const taskMap = new Map<string, Task>(existingTasks.map(tk => [tk.id, tk]));
    const out: EditableRescheduleTaskItem[] = [];
    for (const r of plan.rescheduleTasks || []) {
      const target = taskMap.get(r.taskId);
      if (!target) continue;
      const origDate = normalizeDate(target.date);
      out.push({
        taskId: target.id,
        originalTitle: target.title,
        originalDate: origDate,
        originalPriority: target.priority || 'medium',
        newDate: r.newDate ? normalizeDate(r.newDate) : origDate,
        newTitle: r.newTitle && r.newTitle !== target.title ? r.newTitle : undefined,
        newPriority: r.newPriority && r.newPriority !== (target.priority || 'medium') ? r.newPriority : undefined,
        reason: r.reason,
      });
    }
    return out;
  };

  const buildInitialRescheduleSessions = (): EditableRescheduleSessionItem[] => {
    const sessMap = new Map<string, Session>(existingSessions.map(s => [s.id, s]));
    const out: EditableRescheduleSessionItem[] = [];
    for (const r of plan.rescheduleSessions || []) {
      const target = sessMap.get(r.sessionId);
      if (!target) continue;
      const origDate = normalizeDate(target.date);
      out.push({
        sessionId: target.id,
        originalTitle: target.title,
        originalDate: origDate,
        originalDuration: target.durationMinutes,
        newDate: r.newDate ? normalizeDate(r.newDate) : origDate,
        newDurationMinutes: r.newDurationMinutes ?? target.durationMinutes,
        reason: r.reason,
      });
    }
    return out;
  };

  const buildInitialDeleteTasks = (): ResolvedDeleteTaskItem[] => {
    const taskMap = new Map<string, Task>(existingTasks.map(tk => [tk.id, tk]));
    const out: ResolvedDeleteTaskItem[] = [];
    for (const d of plan.deleteTasks || []) {
      const target = taskMap.get(d.taskId);
      if (!target) continue;
      out.push({
        taskId: target.id,
        title: target.title,
        date: target.date ? normalizeDate(target.date) : undefined,
        reason: d.reason,
      });
    }
    return out;
  };

  const [editableTasks, setEditableTasks] = useState<EditableTaskItem[]>(buildInitialTasks);
  const [editableSessions, setEditableSessions] = useState<EditableSessionItem[]>(buildInitialSessions);
  const [editableReschedTasks, setEditableReschedTasks] = useState<EditableRescheduleTaskItem[]>(buildInitialRescheduleTasks);
  const [editableReschedSessions, setEditableReschedSessions] = useState<EditableRescheduleSessionItem[]>(buildInitialRescheduleSessions);
  const [resolvedDeleteTasks, setResolvedDeleteTasks] = useState<ResolvedDeleteTaskItem[]>(buildInitialDeleteTasks);

  const tests = plan.tests || [];
  const projects = plan.projects || [];

  const [selectedTasks, setSelectedTasks] = useState<boolean[]>(() => editableTasks.map(() => true));
  const [selectedSessions, setSelectedSessions] = useState<boolean[]>(() => editableSessions.map(() => true));
  const [selectedTests, setSelectedTests] = useState<boolean[]>(() => tests.map(() => true));
  const [selectedProjects, setSelectedProjects] = useState<boolean[]>(() => projects.map(() => true));
  const [selectedReschedTasks, setSelectedReschedTasks] = useState<boolean[]>(() => editableReschedTasks.map(() => true));
  const [selectedReschedSessions, setSelectedReschedSessions] = useState<boolean[]>(() => editableReschedSessions.map(() => true));
  const [selectedDeleteTasks, setSelectedDeleteTasks] = useState<boolean[]>(() => resolvedDeleteTasks.map(() => true));
  const [applied, setApplied] = useState<boolean>(() => isActionApplied(actionId, user?.id));

  // Reset edits ONLY when actionId or user changes (NEVER when parent re-renders with a fresh `plan` reference!)
  useEffect(() => {
    const nextTasks = buildInitialTasks();
    const nextSessions = buildInitialSessions();
    const nextReschedTasks = buildInitialRescheduleTasks();
    const nextReschedSessions = buildInitialRescheduleSessions();
    const nextDeletes = buildInitialDeleteTasks();

    setEditableTasks(nextTasks);
    setEditableSessions(nextSessions);
    setEditableReschedTasks(nextReschedTasks);
    setEditableReschedSessions(nextReschedSessions);
    setResolvedDeleteTasks(nextDeletes);

    setSelectedTasks(nextTasks.map(() => true));
    setSelectedSessions(nextSessions.map(() => true));
    setSelectedTests((plan.tests || []).map(() => true));
    setSelectedProjects((plan.projects || []).map(() => true));
    setSelectedReschedTasks(nextReschedTasks.map(() => true));
    setSelectedReschedSessions(nextReschedSessions.map(() => true));
    setSelectedDeleteTasks(nextDeletes.map(() => true));
    setApplied(isActionApplied(actionId, user?.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionId, user?.id]);

  // Existing per-day calendar load & duplicate lookup
  const existingDayLoad = useMemo(() => {
    const map = new Map<string, { tasks: number; exams: number; sessions: number; taskTitles: Set<string> }>();
    const ensure = (d: string) => {
      let entry = map.get(d);
      if (!entry) {
        entry = { tasks: 0, exams: 0, sessions: 0, taskTitles: new Set() };
        map.set(d, entry);
      }
      return entry;
    };
    existingTasks.forEach(tk => {
      if (tk.completed || !tk.date) return;
      const d = normalizeDate(tk.date);
      const entry = ensure(d);
      entry.tasks += 1;
      entry.taskTitles.add(tk.title.trim().toLowerCase());
    });
    existingTests.forEach(ex => {
      if (ex.type === 'simulation' || !ex.date) return;
      ensure(normalizeDate(ex.date)).exams += 1;
    });
    existingSessions.forEach(s => {
      if (s.completed || !s.date) return;
      ensure(normalizeDate(s.date)).sessions += 1;
    });
    return map;
  }, [existingTasks, existingTests, existingSessions]);

  // Group all proposed new items chronologically by YYYY-MM-DD (Mini-Calendar Preview!)
  const dayGroups = useMemo(() => {
    const grouped = new Map<string, {
      date: string;
      taskIndices: number[];
      sessionIndices: number[];
      testIndices: number[];
      projectIndices: number[];
    }>();

    const ensure = (date: string) => {
      let g = grouped.get(date);
      if (!g) {
        g = { date, taskIndices: [], sessionIndices: [], testIndices: [], projectIndices: [] };
        grouped.set(date, g);
      }
      return g;
    };

    editableTasks.forEach((tk, idx) => ensure(tk.date).taskIndices.push(idx));
    editableSessions.forEach((s, idx) => ensure(s.date).sessionIndices.push(idx));
    tests.forEach((ex, idx) => ensure(normalizeDate(ex.date)).testIndices.push(idx));
    projects.forEach((p, idx) => ensure(normalizeDate(p.deadline)).projectIndices.push(idx));

    return Array.from(grouped.values()).sort((a, b) => a.date.localeCompare(b.date));
  }, [editableTasks, editableSessions, tests, projects]);

  const totalSelected =
    selectedTasks.filter(Boolean).length +
    selectedSessions.filter(Boolean).length +
    selectedTests.filter(Boolean).length +
    selectedProjects.filter(Boolean).length +
    selectedReschedTasks.filter(Boolean).length +
    selectedReschedSessions.filter(Boolean).length +
    selectedDeleteTasks.filter(Boolean).length;

  const hasDateShiftableItems =
    editableTasks.length > 0 ||
    editableSessions.length > 0 ||
    editableReschedTasks.length > 0 ||
    editableReschedSessions.length > 0;

  const handleShiftAllDates = (deltaDays: number) => {
    if (applied) return;
    setEditableTasks(prev => prev.map(item => ({ ...item, date: addDaysToLocalDate(item.date, deltaDays) })));
    setEditableSessions(prev => prev.map(item => ({ ...item, date: addDaysToLocalDate(item.date, deltaDays) })));
    setEditableReschedTasks(prev => prev.map(item => ({ ...item, newDate: addDaysToLocalDate(item.newDate, deltaDays) })));
    setEditableReschedSessions(prev => prev.map(item => ({ ...item, newDate: addDaysToLocalDate(item.newDate, deltaDays) })));
  };

  const cycleTaskPriority = (idx: number) => {
    if (applied) return;
    const order: ('low' | 'medium' | 'high')[] = ['low', 'medium', 'high'];
    setEditableTasks(prev =>
      prev.map((item, i) =>
        i === idx ? { ...item, priority: order[(order.indexOf(item.priority) + 1) % 3] } : item
      )
    );
  };

  const handleApply = () => {
    if (applied || totalSelected === 0) return;

    const tasksToAdd: Task[] = [];
    const testsToAdd: Test[] = [];
    const projectsToAdd: Project[] = [];
    const taskUpdates: { id: string; changes: Partial<Task> }[] = [];

    // 1. Dynamic Reschedules (Existing Tasks)
    editableReschedTasks.forEach((item, idx) => {
      if (!selectedReschedTasks[idx]) return;
      const changes: Partial<Task> = {};
      if (item.newDate && item.newDate !== item.originalDate) changes.date = normalizeDate(item.newDate);
      if (item.newTitle && item.newTitle.trim() && item.newTitle.trim() !== item.originalTitle) {
        changes.title = item.newTitle.trim();
      }
      if (item.newPriority && item.newPriority !== item.originalPriority) changes.priority = item.newPriority;
      if (Object.keys(changes).length > 0) {
        taskUpdates.push({ id: item.taskId, changes });
      }
    });

    // 2. Dynamic Reschedules (Existing Planned Sessions)
    editableReschedSessions.forEach((item, idx) => {
      if (!selectedReschedSessions[idx]) return;
      const changes: Partial<Session> = {};
      if (item.newDate && item.newDate !== item.originalDate) changes.date = normalizeDate(item.newDate);
      if (item.newDurationMinutes && item.newDurationMinutes !== item.originalDuration) {
        changes.durationMinutes = item.newDurationMinutes;
      }
      if (Object.keys(changes).length > 0) {
        updateSession(item.sessionId, changes);
      }
    });

    // 3. Explicit Deletions
    resolvedDeleteTasks.forEach((item, idx) => {
      if (!selectedDeleteTasks[idx]) return;
      deleteTask(item.taskId);
    });

    // 4. New Tasks (preserving testId!)
    editableTasks.forEach((item, idx) => {
      if (!selectedTasks[idx] || !item.title.trim()) return;
      tasksToAdd.push({
        id: generateId(),
        title: item.title.trim(),
        completed: false,
        date: normalizeDate(item.date),
        priority: item.priority || 'medium',
        ...(item.testId ? { testId: item.testId } : {}),
      });
    });

    // 5. New Tests (preserve optional dates — never coerce blank date to today!)
    tests.forEach((item, idx) => {
      if (!selectedTests[idx]) return;
      testsToAdd.push({
        id: generateId(),
        title: item.title,
        subject: item.subject || 'General',
        date: item.date ? normalizeDate(item.date) : undefined,
        maxScore: 30,
        cfu: item.cfu ?? 6,
        type: 'real',
      });
    });

    // 6. New Projects + Subtasks (preserve optional deadline)
    projects.forEach((item, idx) => {
      if (!selectedProjects[idx]) return;
      const projId = generateId();
      const deadline = item.deadline ? normalizeDate(item.deadline) : undefined;
      const fallbackTaskDate = deadline || getLocalToday();
      const subTaskObjs: Task[] = (item.subtasks || []).map(st => ({
        id: generateId(),
        title: st,
        completed: false,
        date: fallbackTaskDate,
        projectId: projId,
        priority: 'medium',
      }));
      projectsToAdd.push({
        id: projId,
        title: item.title,
        deadline,
        tasks: [],
      });
      tasksToAdd.push(...subTaskObjs);
    });

    // 7. New Planned Study Sessions (preserving testId & preSession.method!)
    editableSessions.forEach((item, idx) => {
      if (!selectedSessions[idx] || !item.title.trim()) return;
      const sessionObj: Session = {
        id: generateId(),
        title: item.title.trim(),
        date: normalizeDate(item.date),
        durationMinutes: Math.max(5, Math.min(180, Number(item.durationMinutes) || 35)),
        completed: false,
        ...(item.method
          ? { preSession: { when: '', method: item.method, why: item.title.trim() } }
          : {}),
        ...(item.testId ? { testId: item.testId } : {}),
      };
      addSession(sessionObj);
    });

    if (taskUpdates.length > 0) batchUpdateTasks(taskUpdates);
    if (tasksToAdd.length > 0) addTasks(tasksToAdd);
    if (testsToAdd.length > 0) addTests(testsToAdd);
    if (projectsToAdd.length > 0) addProjects(projectsToAdd);

    markActionApplied(actionId, user?.id);
    setApplied(true);
    showToast(`${t('chat.actions.appliedToast')} (${totalSelected})`, 'success');
  };

  const priorityBadge = (p?: string) => {
    if (p === 'high') return 'bg-rose-500/12 text-rose-600 dark:text-rose-400 border-rose-500/30';
    if (p === 'low') return 'bg-blue-500/12 text-blue-600 dark:text-blue-400 border-blue-500/30';
    return 'bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-500/30';
  };

  const hasRescheduleBlock =
    editableReschedTasks.length > 0 ||
    editableReschedSessions.length > 0 ||
    resolvedDeleteTasks.length > 0;

  // Guard: if plan ONLY contained invalid/stale task IDs that no longer exist
  if (!hasRescheduleBlock && dayGroups.length === 0) {
    return null;
  }

  return (
    <div className="mt-3 rounded-2xl border border-violet-500/30 bg-[var(--bg-input)]/90 overflow-hidden shadow-lg animate-fade-in">
      {/* Header */}
      <div className="px-4 py-3 bg-violet-500/10 border-b border-violet-500/20 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles size={15} className="text-violet-500 shrink-0" />
          <span className="text-xs font-bold text-[var(--text-main)] truncate">
            {plan.summary || t('chat.actions.cardTitle')}
          </span>
          {dayGroups.length > 1 && (
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-md bg-violet-500/15 text-violet-500 shrink-0">
              {dayGroups.length} {isIt ? 'giorni' : 'days'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!applied && hasDateShiftableItems && (
            <div className="flex items-center gap-1 bg-[var(--bg-card)] border border-[var(--border)] rounded-lg px-1 py-0.5">
              <CalendarClock size={11} className="text-[var(--text-muted)] ml-1" />
              <button
                type="button"
                onClick={() => handleShiftAllDates(-1)}
                className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded hover:bg-[var(--bg-input)] text-[var(--text-muted)] hover:text-[var(--text-main)]"
                title={isIt ? 'Anticipa tutto di 1 giorno' : 'Shift all -1 day'}
              >
                -1g
              </button>
              <button
                type="button"
                onClick={() => handleShiftAllDates(1)}
                className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded hover:bg-[var(--bg-input)] text-[var(--text-muted)] hover:text-[var(--text-main)]"
                title={isIt ? 'Posticipa tutto di 1 giorno' : 'Shift all +1 day'}
              >
                +1g
              </button>
            </div>
          )}

          {applied && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 flex items-center gap-1">
              <CheckCircle2 size={11} /> {t('chat.actions.applied')}
            </span>
          )}
        </div>
      </div>

      <div className="p-3.5 space-y-3.5 text-xs">
        {/* DYNAMIC RESCHEDULE / UPDATE / DELETE DIFF SECTION */}
        {hasRescheduleBlock && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 space-y-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-amber-500 flex items-center gap-1.5">
              <RefreshCw size={12} />
              {isIt ? 'Riprogrammazione & Modifiche al Calendario' : 'Calendar Rescheduling & Updates'}
            </div>

            {editableReschedTasks.map((item, idx) => {
              const fromFmt = formatShortHumanDate(item.originalDate, locale, isIt);
              return (
                <div
                  key={`rs-t-${item.taskId}-${idx}`}
                  className={`p-2 rounded-xl border bg-[var(--bg-card)]/85 border-[var(--border)] space-y-1 ${applied ? 'opacity-70' : ''}`}
                >
                  <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={applied}
                        checked={selectedReschedTasks[idx] ?? true}
                        onChange={() => setSelectedReschedTasks(prev => prev.map((v, i) => (i === idx ? !v : v)))}
                        className="accent-amber-500 rounded shrink-0"
                      />
                      <span className="font-medium text-[var(--text-main)] truncate">
                        {item.newTitle || item.originalTitle}
                      </span>
                    </label>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[10px] font-mono line-through text-[var(--text-muted)] capitalize">
                        {fromFmt.label}
                      </span>
                      <ArrowRight size={11} className="text-amber-500 shrink-0" />
                      <input
                        type="date"
                        disabled={applied}
                        value={item.newDate}
                        onChange={(e) =>
                          e.target.value &&
                          setEditableReschedTasks(prev =>
                            prev.map((x, i) => (i === idx ? { ...x, newDate: e.target.value } : x))
                          )
                        }
                        className="text-[10px] font-mono font-bold bg-amber-500/10 border border-amber-500/30 rounded px-1.5 py-0.5 text-amber-600 dark:text-amber-400 outline-none"
                      />
                      {item.newPriority && (
                        <span className={`text-[9px] px-1.5 py-0.5 rounded border uppercase font-bold ${priorityBadge(item.newPriority)}`}>
                          {t(`tasks.priority.${item.newPriority}`)}
                        </span>
                      )}
                    </div>
                  </div>
                  {item.reason && (
                    <p className="pl-6 text-[10px] text-[var(--text-muted)] italic">{item.reason}</p>
                  )}
                </div>
              );
            })}

            {editableReschedSessions.map((item, idx) => {
              const fromFmt = formatShortHumanDate(item.originalDate, locale, isIt);
              return (
                <div
                  key={`rs-s-${item.sessionId}-${idx}`}
                  className={`p-2 rounded-xl border bg-[var(--bg-card)]/85 border-[var(--border)] space-y-1 ${applied ? 'opacity-70' : ''}`}
                >
                  <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={applied}
                        checked={selectedReschedSessions[idx] ?? true}
                        onChange={() => setSelectedReschedSessions(prev => prev.map((v, i) => (i === idx ? !v : v)))}
                        className="accent-amber-500 rounded shrink-0"
                      />
                      <Clock size={12} className="text-amber-500 shrink-0" />
                      <span className="font-medium text-[var(--text-main)] truncate">{item.originalTitle}</span>
                    </label>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[10px] font-mono line-through text-[var(--text-muted)] capitalize">
                        {fromFmt.label}
                      </span>
                      <ArrowRight size={11} className="text-amber-500 shrink-0" />
                      <input
                        type="date"
                        disabled={applied}
                        value={item.newDate}
                        onChange={(e) =>
                          e.target.value &&
                          setEditableReschedSessions(prev =>
                            prev.map((x, i) => (i === idx ? { ...x, newDate: e.target.value } : x))
                          )
                        }
                        className="text-[10px] font-mono font-bold bg-amber-500/10 border border-amber-500/30 rounded px-1.5 py-0.5 text-amber-600 dark:text-amber-400 outline-none"
                      />
                      <div className="flex items-center bg-[var(--bg-input)] border border-[var(--border)] rounded px-1 py-0.5">
                        <input
                          type="number"
                          min={5}
                          max={180}
                          step={5}
                          disabled={applied}
                          value={item.newDurationMinutes ?? item.originalDuration}
                          onChange={(e) => {
                            const v = Math.max(5, Math.min(180, Number(e.target.value) || item.originalDuration));
                            setEditableReschedSessions(prev =>
                              prev.map((x, i) => (i === idx ? { ...x, newDurationMinutes: v } : x))
                            );
                          }}
                          className="w-8 text-[10px] font-mono text-right bg-transparent text-amber-600 dark:text-amber-400 font-bold outline-none"
                        />
                        <span className="text-[9px] font-mono text-[var(--text-muted)] ml-0.5">m</span>
                      </div>
                    </div>
                  </div>
                  {item.reason && (
                    <p className="pl-6 text-[10px] text-[var(--text-muted)] italic">{item.reason}</p>
                  )}
                </div>
              );
            })}

            {resolvedDeleteTasks.map((item, idx) => (
              <div
                key={`del-t-${item.taskId}-${idx}`}
                className={`p-2 rounded-xl border border-rose-500/30 bg-rose-500/8 flex items-center justify-between gap-2 ${applied ? 'opacity-70' : ''}`}
              >
                <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={applied}
                    checked={selectedDeleteTasks[idx] ?? true}
                    onChange={() => setSelectedDeleteTasks(prev => prev.map((v, i) => (i === idx ? !v : v)))}
                    className="accent-rose-500 rounded shrink-0"
                  />
                  <Trash2 size={12} className="text-rose-500 shrink-0" />
                  <span className="font-medium text-rose-500 line-through truncate">{item.title}</span>
                </label>
                {item.date && (
                  <span className="text-[10px] font-mono text-[var(--text-muted)] shrink-0">{item.date}</span>
                )}
              </div>
            ))}
          </div>
        )}

        {/* MINI-CALENDAR DAY-BY-DAY PREVIEW (NEW ITEMS) */}
        {dayGroups.length > 0 && (
          <div className="space-y-2.5 max-h-[420px] overflow-y-auto custom-scrollbar pr-0.5">
            {dayGroups.map(group => {
              const fmt = formatShortHumanDate(group.date, locale, isIt);
              const existing = existingDayLoad.get(group.date);
              const plannedMinsThisDay = group.sessionIndices.reduce(
                (sum, sIdx) => sum + (selectedSessions[sIdx] ? editableSessions[sIdx].durationMinutes : 0),
                0
              );
              const proposedCount =
                group.taskIndices.length + group.sessionIndices.length + group.testIndices.length + group.projectIndices.length;
              const isBusyConflict = Boolean(
                !applied && existing && (existing.exams > 0 || existing.tasks >= 3 || existing.tasks + proposedCount >= 5)
              );

              return (
                <div
                  key={group.date}
                  className="rounded-xl border border-[var(--border)] bg-[var(--bg-card)]/70 overflow-hidden"
                >
                  {/* Day Header with Live Conflict / Load Awareness */}
                  <div className="px-3 py-1.5 bg-[var(--bg-input)]/80 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <Calendar size={12} className="text-violet-500 shrink-0" />
                      <span className="font-bold text-[11px] text-[var(--text-main)] capitalize">{fmt.label}</span>
                      {fmt.tag && (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-violet-500/15 text-violet-500">
                          {fmt.tag}
                        </span>
                      )}
                      {plannedMinsThisDay > 0 && (
                        <span className="text-[10px] font-mono text-amber-600 dark:text-amber-400">
                          · ⏱ {plannedMinsThisDay}m
                        </span>
                      )}
                    </div>

                    {!applied && existing && (existing.tasks > 0 || existing.exams > 0) && (
                      <span
                        className={`text-[10px] font-mono px-1.5 py-0.5 rounded-md flex items-center gap-1 ${
                          isBusyConflict
                            ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 font-bold'
                            : 'bg-[var(--bg-card)] text-[var(--text-muted)] border border-[var(--border)]'
                        }`}
                      >
                        {isBusyConflict && <AlertTriangle size={10} />}
                        {existing.exams > 0 && `🎓 ${existing.exams} `}
                        {existing.tasks > 0 && (isIt ? `già ${existing.tasks} task` : `${existing.tasks} existing`)}
                      </span>
                    )}
                  </div>

                  {/* Items for this day */}
                  <div className="p-2 space-y-1.5">
                    {/* Exams */}
                    {group.testIndices.map(idx => {
                      const test = tests[idx];
                      return (
                        <label
                          key={`test-${idx}`}
                          className={`flex items-center justify-between gap-2 p-2 rounded-lg border bg-rose-500/8 border-rose-500/25 ${applied ? 'opacity-70' : 'cursor-pointer'}`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              disabled={applied}
                              checked={selectedTests[idx] ?? true}
                              onChange={() => setSelectedTests(prev => prev.map((v, i) => (i === idx ? !v : v)))}
                              className="accent-rose-500 rounded shrink-0"
                            />
                            <GraduationCap size={13} className="text-rose-500 shrink-0" />
                            <span className="text-[var(--text-main)] font-bold truncate">
                              {test.title} {test.subject ? `· ${test.subject}` : ''}
                            </span>
                          </div>
                          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-500 shrink-0">
                            {test.cfu ?? 6} CFU
                          </span>
                        </label>
                      );
                    })}

                    {/* Projects */}
                    {group.projectIndices.map(idx => {
                      const proj = projects[idx];
                      return (
                        <label
                          key={`proj-${idx}`}
                          className={`flex flex-col gap-1 p-2 rounded-lg border bg-violet-500/8 border-violet-500/25 ${applied ? 'opacity-70' : 'cursor-pointer'}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                disabled={applied}
                                checked={selectedProjects[idx] ?? true}
                                onChange={() => setSelectedProjects(prev => prev.map((v, i) => (i === idx ? !v : v)))}
                                className="accent-violet-500 rounded shrink-0"
                              />
                              <FolderKanban size={13} className="text-violet-500 shrink-0" />
                              <span className="text-[var(--text-main)] font-bold truncate">{proj.title}</span>
                            </div>
                          </div>
                          {proj.subtasks && proj.subtasks.length > 0 && (
                            <div className="pl-6 text-[10px] text-[var(--text-muted)]">
                              {proj.subtasks.slice(0, 4).join(' · ')}{proj.subtasks.length > 4 ? ` (+${proj.subtasks.length - 4})` : ''}
                            </div>
                          )}
                        </label>
                      );
                    })}

                    {/* Editable Planned Focus Sessions */}
                    {group.sessionIndices.map(idx => {
                      const sess = editableSessions[idx];
                      const linkedExam = sess.testId ? realExamMap.get(sess.testId) : undefined;
                      return (
                        <div
                          key={`sess-${idx}`}
                          className={`flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 p-2 rounded-lg border bg-amber-500/8 border-amber-500/25 ${applied ? 'opacity-70' : ''}`}
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <input
                              type="checkbox"
                              disabled={applied}
                              checked={selectedSessions[idx] ?? true}
                              onChange={() => setSelectedSessions(prev => prev.map((v, i) => (i === idx ? !v : v)))}
                              className="accent-amber-500 rounded shrink-0"
                            />
                            <Clock size={12} className="text-amber-500 shrink-0" />
                            <input
                              disabled={applied}
                              value={sess.title}
                              onChange={(e) =>
                                setEditableSessions(prev =>
                                  prev.map((item, i) => (i === idx ? { ...item, title: e.target.value } : item))
                                )
                              }
                              className="flex-1 min-w-0 bg-transparent text-[var(--text-main)] font-medium outline-none focus:border-b focus:border-amber-500"
                            />
                            {linkedExam && (
                              <span className="hidden md:inline-flex text-[9px] px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-500 border border-rose-500/20 truncate max-w-[110px] shrink-0">
                                🎓 {linkedExam.title}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <input
                              type="date"
                              disabled={applied}
                              value={sess.date}
                              onChange={(e) =>
                                e.target.value &&
                                setEditableSessions(prev =>
                                  prev.map((item, i) => (i === idx ? { ...item, date: e.target.value } : item))
                                )
                              }
                              className="text-[10px] font-mono bg-transparent text-[var(--text-muted)] outline-none w-[94px]"
                            />
                            <div className="flex items-center bg-[var(--bg-card)] border border-[var(--border)] rounded px-1 py-0.5">
                              <input
                                type="number"
                                min={5}
                                max={180}
                                step={5}
                                disabled={applied}
                                value={sess.durationMinutes}
                                onChange={(e) => {
                                  const v = Math.max(5, Math.min(180, Number(e.target.value) || 25));
                                  setEditableSessions(prev =>
                                    prev.map((item, i) => (i === idx ? { ...item, durationMinutes: v } : item))
                                  );
                                }}
                                className="w-9 text-[10px] font-mono text-right bg-transparent text-amber-600 dark:text-amber-400 font-bold outline-none"
                              />
                              <span className="text-[9px] font-mono text-[var(--text-muted)] ml-0.5">m</span>
                            </div>
                          </div>
                        </div>
                      );
                    })}

                    {/* Editable Tasks */}
                    {group.taskIndices.map(idx => {
                      const task = editableTasks[idx];
                      const linkedExam = task.testId ? realExamMap.get(task.testId) : undefined;
                      const isDuplicate = Boolean(
                        !applied && existing?.taskTitles.has(task.title.trim().toLowerCase())
                      );
                      return (
                        <div
                          key={`task-${idx}`}
                          className={`flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 p-2 rounded-lg border bg-[var(--bg-main)]/40 border-[var(--border)] ${applied ? 'opacity-70' : ''}`}
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <input
                              type="checkbox"
                              disabled={applied}
                              checked={selectedTasks[idx] ?? true}
                              onChange={() => setSelectedTasks(prev => prev.map((v, i) => (i === idx ? !v : v)))}
                              className="accent-violet-500 rounded shrink-0"
                            />
                            <ListTodo size={12} className="text-blue-500 shrink-0" />
                            <input
                              disabled={applied}
                              value={task.title}
                              onChange={(e) =>
                                setEditableTasks(prev =>
                                  prev.map((item, i) => (i === idx ? { ...item, title: e.target.value } : item))
                                )
                              }
                              className="flex-1 min-w-0 bg-transparent text-[var(--text-main)] font-medium outline-none focus:border-b focus:border-violet-500"
                            />
                            {linkedExam && (
                              <span className="hidden md:inline-flex text-[9px] px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-500 border border-rose-500/20 truncate max-w-[110px] shrink-0">
                                🎓 {linkedExam.title}
                              </span>
                            )}
                            {isDuplicate && (
                              <span
                                className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 font-bold shrink-0"
                                title={isIt ? 'Esiste già un task identico in questa data' : 'Identical task already exists on this date'}
                              >
                                {isIt ? 'duplicato' : 'duplicate'}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <input
                              type="date"
                              disabled={applied}
                              value={task.date}
                              onChange={(e) =>
                                e.target.value &&
                                setEditableTasks(prev =>
                                  prev.map((item, i) => (i === idx ? { ...item, date: e.target.value } : item))
                                )
                              }
                              className="text-[10px] font-mono bg-transparent text-[var(--text-muted)] outline-none w-[94px]"
                            />
                            <button
                              type="button"
                              disabled={applied}
                              onClick={() => cycleTaskPriority(idx)}
                              className={`text-[9px] px-1.5 py-0.5 rounded border uppercase font-bold transition-opacity hover:opacity-80 ${priorityBadge(task.priority)}`}
                              title={isIt ? 'Clicca per cambiare priorità' : 'Click to cycle priority'}
                            >
                              {t(`tasks.priority.${task.priority}`)}
                            </button>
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

        {!applied && (
          <button
            onClick={handleApply}
            disabled={totalSelected === 0}
            className="w-full py-2.5 px-4 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-lg shadow-violet-500/20"
          >
            <Check size={14} /> {t('chat.actions.confirmBtn')} ({totalSelected})
          </button>
        )}
      </div>
    </div>
  );
};

export default CoachActionCard;
