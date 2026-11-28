import React, { useState, useEffect } from 'react';
import { CoachActionPlan } from '../utils/coachActions';
import { useStudy, generateId } from '../context/StudyContext';
import { useUI } from '../context/UIContext';
import { normalizeDate } from '../utils/dateUtils';
import { Task, Test, Project } from '../types';
import { Check, CheckCircle2, Calendar, ListTodo, GraduationCap, FolderKanban, Sparkles } from 'lucide-react';

interface CoachActionCardProps {
  plan: CoachActionPlan;
  actionId: string;
}

const APPLIED_KEY = 'mindflow_applied_coach_actions_v1';

function isActionApplied(actionId: string): boolean {
  try {
    const raw = localStorage.getItem(APPLIED_KEY);
    if (!raw) return false;
    const list: string[] = JSON.parse(raw);
    return Array.isArray(list) && list.includes(actionId);
  } catch {
    return false;
  }
}

function markActionApplied(actionId: string) {
  try {
    const raw = localStorage.getItem(APPLIED_KEY);
    const list: string[] = raw ? JSON.parse(raw) : [];
    if (!list.includes(actionId)) {
      localStorage.setItem(APPLIED_KEY, JSON.stringify([...list.slice(-150), actionId]));
    }
  } catch {
    // ignore storage errors
  }
}

const CoachActionCard: React.FC<CoachActionCardProps> = ({ plan, actionId }) => {
  const { addTasks, addTests, addProjects, t } = useStudy();
  const { showToast } = useUI();

  const tasks = plan.tasks || [];
  const tests = plan.tests || [];
  const projects = plan.projects || [];

  const [selectedTasks, setSelectedTasks] = useState<boolean[]>(() => tasks.map(() => true));
  const [selectedTests, setSelectedTests] = useState<boolean[]>(() => tests.map(() => true));
  const [selectedProjects, setSelectedProjects] = useState<boolean[]>(() => projects.map(() => true));
  const [applied, setApplied] = useState<boolean>(() => isActionApplied(actionId));

  useEffect(() => {
    setSelectedTasks(tasks.map(() => true));
    setSelectedTests(tests.map(() => true));
    setSelectedProjects(projects.map(() => true));
    setApplied(isActionApplied(actionId));
  }, [actionId, tasks.length, tests.length, projects.length]);

  const totalSelected =
    selectedTasks.filter(Boolean).length +
    selectedTests.filter(Boolean).length +
    selectedProjects.filter(Boolean).length;

  const handleApply = () => {
    if (applied || totalSelected === 0) return;

    const tasksToAdd: Task[] = [];
    const testsToAdd: Test[] = [];
    const projectsToAdd: Project[] = [];

    tasks.forEach((item, idx) => {
      if (!selectedTasks[idx]) return;
      tasksToAdd.push({
        id: generateId(),
        title: item.title,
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
        cfu: item.cfu || 6,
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
        tasks: subTaskObjs,
      });
      tasksToAdd.push(...subTaskObjs);
    });

    if (tasksToAdd.length > 0) addTasks(tasksToAdd);
    if (testsToAdd.length > 0) addTests(testsToAdd);
    if (projectsToAdd.length > 0) addProjects(projectsToAdd);

    markActionApplied(actionId);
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
        {/* Tasks */}
        {tasks.length > 0 && (
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-blue-400 mb-1.5 flex items-center gap-1.5">
              <ListTodo size={12} /> {t('brainstorm.identifiedTasks')} ({tasks.length})
            </div>
            <div className="space-y-1.5">
              {tasks.map((task, idx) => (
                <label
                  key={idx}
                  className={`flex items-center justify-between gap-2 p-2 rounded-xl border transition-colors ${
                    applied ? 'opacity-70 cursor-default' : 'cursor-pointer hover:bg-[var(--bg-card)]'
                  } bg-[var(--bg-card)]/60 border-[var(--border)]`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      disabled={applied}
                      checked={selectedTasks[idx] ?? true}
                      onChange={() =>
                        setSelectedTasks(prev => prev.map((v, i) => (i === idx ? !v : v)))
                      }
                      className="accent-violet-500 rounded shrink-0"
                    />
                    <span className="text-[var(--text-main)] font-medium truncate">{task.title}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[10px] font-mono text-[var(--text-muted)] flex items-center gap-1">
                      <Calendar size={10} /> {normalizeDate(task.date)}
                    </span>
                    <span className={`text-[9px] px-1.5 py-0.5 rounded border uppercase font-bold ${priorityBadge(task.priority)}`}>
                      {t(`tasks.priority.${task.priority || 'medium'}`)}
                    </span>
                  </div>
                </label>
              ))}
            </div>
          </div>
        )}

        {/* Tests / Exams */}
        {tests.length > 0 && (
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-rose-400 mb-1.5 flex items-center gap-1.5">
              <GraduationCap size={12} /> {t('brainstorm.identifiedTests')} ({tests.length})
            </div>
            <div className="space-y-1.5">
              {tests.map((test, idx) => (
                <label
                  key={idx}
                  className={`flex items-center justify-between gap-2 p-2 rounded-xl border transition-colors ${
                    applied ? 'opacity-70 cursor-default' : 'cursor-pointer hover:bg-[var(--bg-card)]'
                  } bg-[var(--bg-card)]/60 border-[var(--border)]`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      disabled={applied}
                      checked={selectedTests[idx] ?? true}
                      onChange={() =>
                        setSelectedTests(prev => prev.map((v, i) => (i === idx ? !v : v)))
                      }
                      className="accent-violet-500 rounded shrink-0"
                    />
                    <span className="text-[var(--text-main)] font-medium truncate">
                      {test.title} {test.subject ? `· ${test.subject}` : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[10px] font-mono text-[var(--text-muted)]">{normalizeDate(test.date)}</span>
                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-violet-500/10 text-violet-400 border border-violet-500/20">
                      {test.cfu || 6} CFU
                    </span>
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
                <label
                  key={idx}
                  className={`flex flex-col gap-1 p-2 rounded-xl border transition-colors ${
                    applied ? 'opacity-70 cursor-default' : 'cursor-pointer hover:bg-[var(--bg-card)]'
                  } bg-[var(--bg-card)]/60 border-[var(--border)]`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        disabled={applied}
                        checked={selectedProjects[idx] ?? true}
                        onChange={() =>
                          setSelectedProjects(prev => prev.map((v, i) => (i === idx ? !v : v)))
                        }
                        className="accent-violet-500 rounded shrink-0"
                      />
                      <span className="text-[var(--text-main)] font-medium truncate">{proj.title}</span>
                    </div>
                    <span className="text-[10px] font-mono text-[var(--text-muted)] shrink-0">
                      {t('common.due')}: {normalizeDate(proj.deadline)}
                    </span>
                  </div>
                  {proj.subtasks && proj.subtasks.length > 0 && (
                    <div className="pl-6 text-[10px] text-[var(--text-muted)]">
                      {proj.subtasks.slice(0, 4).join(' · ')}
                      {proj.subtasks.length > 4 ? ` (+${proj.subtasks.length - 4})` : ''}
                    </div>
                  )}
                </label>
              ))}
            </div>
          </div>
        )}

        {/* Action Button */}
        {!applied && (
          <button
            onClick={handleApply}
            disabled={totalSelected === 0}
            className="w-full py-2.5 px-4 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-lg shadow-violet-500/20"
          >
            <Check size={14} />
            {t('chat.actions.confirmBtn')} ({totalSelected})
          </button>
        )}
      </div>
    </div>
  );
};

export default CoachActionCard;
