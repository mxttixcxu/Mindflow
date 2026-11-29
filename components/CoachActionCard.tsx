import React, { useState, useEffect } from 'react';
import { CoachActionPlan } from '../utils/coachActions';
import { useStudy, generateId } from '../context/StudyContext';
import { useAuth } from '../context/AuthContext';
import { useUI } from '../context/UIContext';
import { normalizeDate } from '../utils/dateUtils';
import { Task, Test, Project, Session } from '../types';
import { Check, CheckCircle2, Calendar, ListTodo, GraduationCap, FolderKanban, Sparkles, Clock } from 'lucide-react';

interface CoachActionCardProps {
  plan: CoachActionPlan;
  actionId: string;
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

const CoachActionCard: React.FC<CoachActionCardProps> = ({ plan, actionId }) => {
  const { user } = useAuth();
  const { addTasks, addTests, addProjects, addSession, t } = useStudy();
  const { showToast } = useUI();

  const [editableTasks, setEditableTasks] = useState(() => (plan.tasks || []).map(item => ({ ...item, date: normalizeDate(item.date) })));
  const tests = plan.tests || [];
  const projects = plan.projects || [];
  const sessionsPlan = plan.sessions || [];

  const [selectedTasks, setSelectedTasks] = useState<boolean[]>(() => editableTasks.map(() => true));
  const [selectedTests, setSelectedTests] = useState<boolean[]>(() => tests.map(() => true));
  const [selectedProjects, setSelectedProjects] = useState<boolean[]>(() => projects.map(() => true));
  const [selectedSessions, setSelectedSessions] = useState<boolean[]>(() => sessionsPlan.map(() => true));
  const [applied, setApplied] = useState<boolean>(() => isActionApplied(actionId, user?.id));

  useEffect(() => {
    const nextTasks = (plan.tasks || []).map(item => ({ ...item, date: normalizeDate(item.date) }));
    setEditableTasks(nextTasks);
    setSelectedTasks(nextTasks.map(() => true));
    setSelectedTests((plan.tests || []).map(() => true));
    setSelectedProjects((plan.projects || []).map(() => true));
    setSelectedSessions((plan.sessions || []).map(() => true));
    setApplied(isActionApplied(actionId, user?.id));
  }, [actionId, user?.id, plan]);

  const totalSelected =
    selectedTasks.filter(Boolean).length +
    selectedTests.filter(Boolean).length +
    selectedProjects.filter(Boolean).length +
    selectedSessions.filter(Boolean).length;

  const handleApply = () => {
    if (applied || totalSelected === 0) return;

    const tasksToAdd: Task[] = [];
    const testsToAdd: Test[] = [];
    const projectsToAdd: Project[] = [];

    editableTasks.forEach((item, idx) => {
      if (!selectedTasks[idx] || !item.title.trim()) return;
      tasksToAdd.push({
        id: generateId(),
        title: item.title.trim(),
        completed: false,
        date: normalizeDate(item.date),
        priority: item.priority || 'medium',
      });
    });

    tests.forEach((item, idx) => {
      if (!selectedTests[idx]) return;
      testsToAdd.push({
        id: generateId(),
        title: item.title,
        subject: item.subject || 'General',
        date: normalizeDate(item.date),
        maxScore: 30,
        cfu: item.cfu ?? 6,
        type: 'real',
      });
    });

    projects.forEach((item, idx) => {
      if (!selectedProjects[idx]) return;
      const projId = generateId();
      const deadline = normalizeDate(item.deadline);
      const subTaskObjs: Task[] = (item.subtasks || []).map(st => ({
        id: generateId(),
        title: st,
        completed: false,
        date: deadline,
        projectId: projId,
        priority: 'medium',
      }));
      projectsToAdd.push({
        id: projId,
        title: item.title,
        deadline,
        tasks: [], // Tasks stored canonically in tasks table linked by projectId (no duplication!)
      });
      tasksToAdd.push(...subTaskObjs);
    });

    sessionsPlan.forEach((item, idx) => {
      if (!selectedSessions[idx]) return;
      const sessionObj: Session = {
        id: generateId(),
        title: item.title,
        date: normalizeDate(item.date),
        durationMinutes: item.durationMinutes || 35,
        completed: false,
      };
      addSession(sessionObj);
    });

    if (tasksToAdd.length > 0) addTasks(tasksToAdd);
    if (testsToAdd.length > 0) addTests(testsToAdd);
    if (projectsToAdd.length > 0) addProjects(projectsToAdd);

    markActionApplied(actionId, user?.id);
    setApplied(true);
    showToast(`${t('chat.actions.appliedToast')} (${totalSelected})`, 'success');
  };

  const priorityBadge = (p?: string) => {
    if (p === 'high') return 'bg-rose-500/10 text-rose-400 border-rose-500/20';
    if (p === 'low') return 'bg-blue-500/10 text-blue-400 border-blue-500/20';
    return 'bg-violet-500/10 text-violet-400 border-violet-500/20';
  };

  return (
    <div className="mt-3 rounded-2xl border border-violet-500/30 bg-[var(--bg-input)]/90 overflow-hidden shadow-lg animate-slide-up">
      <div className="px-4 py-3 bg-violet-500/10 border-b border-violet-500/20 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles size={15} className="text-violet-400 shrink-0" />
          <span className="text-xs font-bold text-[var(--text-main)] truncate">
            {plan.summary || t('chat.actions.cardTitle')}
          </span>
        </div>
        {applied && (
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 flex items-center gap-1 shrink-0">
            <CheckCircle2 size={11} /> {t('chat.actions.applied')}
          </span>
        )}
      </div>

      <div className="p-3.5 space-y-3 text-xs">
        {/* Editable Tasks */}
        {editableTasks.length > 0 && (
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-blue-400 mb-1.5 flex items-center gap-1.5">
              <ListTodo size={12} /> {t('brainstorm.identifiedTasks')} ({editableTasks.length})
            </div>
            <div className="space-y-1.5">
              {editableTasks.map((task, idx) => (
                <div
                  key={idx}
                  className={`flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 p-2 rounded-xl border bg-[var(--bg-card)]/60 border-[var(--border)] ${applied ? 'opacity-70' : ''}`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <input
                      type="checkbox"
                      disabled={applied}
                      checked={selectedTasks[idx] ?? true}
                      onChange={() => setSelectedTasks(prev => prev.map((v, i) => (i === idx ? !v : v)))}
                      className="accent-violet-500 rounded shrink-0"
                    />
                    <input
                      disabled={applied}
                      value={task.title}
                      onChange={(e) => setEditableTasks(prev => prev.map((item, i) => (i === idx ? { ...item, title: e.target.value } : item)))}
                      className="flex-1 min-w-0 bg-transparent text-[var(--text-main)] font-medium outline-none focus:border-b focus:border-violet-500"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <input
                      type="date"
                      disabled={applied}
                      value={task.date}
                      onChange={(e) => e.target.value && setEditableTasks(prev => prev.map((item, i) => (i === idx ? { ...item, date: e.target.value } : item)))}
                      className="text-[10px] font-mono bg-transparent text-[var(--text-muted)] outline-none"
                    />
                    <span className={`text-[9px] px-1.5 py-0.5 rounded border uppercase font-bold ${priorityBadge(task.priority)}`}>
                      {t(`tasks.priority.${task.priority || 'medium'}`)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Scheduled Sessions */}
        {sessionsPlan.length > 0 && (
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-amber-400 mb-1.5 flex items-center gap-1.5">
              <Clock size={12} /> Sessioni ({sessionsPlan.length})
            </div>
            <div className="space-y-1.5">
              {sessionsPlan.map((sess, idx) => (
                <label key={idx} className={`flex items-center justify-between gap-2 p-2 rounded-xl border bg-[var(--bg-card)]/60 border-[var(--border)] ${applied ? 'opacity-70' : 'cursor-pointer'}`}>
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      disabled={applied}
                      checked={selectedSessions[idx] ?? true}
                      onChange={() => setSelectedSessions(prev => prev.map((v, i) => (i === idx ? !v : v)))}
                      className="accent-amber-500 rounded shrink-0"
                    />
                    <span className="text-[var(--text-main)] font-medium truncate">{sess.title}</span>
                  </div>
                  <span className="text-[10px] font-mono text-[var(--text-muted)] shrink-0">
                    <Calendar size={10} className="inline mr-1" />{normalizeDate(sess.date)} · {sess.durationMinutes || 35}m
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}

        {/* Tests */}
        {tests.length > 0 && (
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-rose-400 mb-1.5 flex items-center gap-1.5">
              <GraduationCap size={12} /> {t('brainstorm.identifiedTests')} ({tests.length})
            </div>
            <div className="space-y-1.5">
              {tests.map((test, idx) => (
                <label key={idx} className={`flex items-center justify-between gap-2 p-2 rounded-xl border bg-[var(--bg-card)]/60 border-[var(--border)] ${applied ? 'opacity-70' : 'cursor-pointer'}`}>
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input type="checkbox" disabled={applied} checked={selectedTests[idx] ?? true} onChange={() => setSelectedTests(prev => prev.map((v, i) => (i === idx ? !v : v)))} className="accent-violet-500 rounded shrink-0" />
                    <span className="text-[var(--text-main)] font-medium truncate">{test.title} {test.subject ? `· ${test.subject}` : ''}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[10px] font-mono text-[var(--text-muted)]">{normalizeDate(test.date)}</span>
                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-violet-500/10 text-violet-400 border border-violet-500/20">{test.cfu ?? 6} CFU</span>
                  </div>
                </label>
              ))}
            </div>
          </div>
        )}

        {/* Projects */}
        {projects.length > 0 && (
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-violet-400 mb-1.5 flex items-center gap-1.5">
              <FolderKanban size={12} /> {t('brainstorm.identifiedProjects')} ({projects.length})
            </div>
            <div className="space-y-1.5">
              {projects.map((proj, idx) => (
                <label key={idx} className={`flex flex-col gap-1 p-2 rounded-xl border bg-[var(--bg-card)]/60 border-[var(--border)] ${applied ? 'opacity-70' : 'cursor-pointer'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input type="checkbox" disabled={applied} checked={selectedProjects[idx] ?? true} onChange={() => setSelectedProjects(prev => prev.map((v, i) => (i === idx ? !v : v)))} className="accent-violet-500 rounded shrink-0" />
                      <span className="text-[var(--text-main)] font-medium truncate">{proj.title}</span>
                    </div>
                    <span className="text-[10px] font-mono text-[var(--text-muted)] shrink-0">{t('common.due')}: {normalizeDate(proj.deadline)}</span>
                  </div>
                  {proj.subtasks && proj.subtasks.length > 0 && (
                    <div className="pl-6 text-[10px] text-[var(--text-muted)]">
                      {proj.subtasks.slice(0, 4).join(' · ')}{proj.subtasks.length > 4 ? ` (+${proj.subtasks.length - 4})` : ''}
                    </div>
                  )}
                </label>
              ))}
            </div>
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
