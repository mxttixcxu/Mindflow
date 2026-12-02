import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { parseBrainstormInput } from '../services/geminiService';
import { useStudy, generateId, getLocalDate } from '../context/StudyContext';
import { useUI } from '../context/UIContext';
import { ArrowRight, Loader2, Sparkles, CheckCircle, Brain, Calendar, X, Paperclip, Plus } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import VoiceMicButton from '../components/VoiceMicButton';
import { Task, Test, Project } from '../types';
import { addDaysToLocalDate, normalizeDate, parseLocalDate } from '../utils/dateUtils';

const PREVIEW_STORAGE_KEY = 'mindflow_brainstorm_preview';

function distributeSubtaskDate(todayStr: string, deadlineStr: string, idx: number, total: number): string {
  if (total <= 1) return deadlineStr;
  const startMs = parseLocalDate(todayStr).getTime();
  const endMs = parseLocalDate(deadlineStr).getTime();
  const spanDays = Math.max(0, Math.round((endMs - startMs) / (1000 * 60 * 60 * 24)));
  if (spanDays <= 1) return deadlineStr;
  const offset = Math.round(((idx + 1) / total) * spanDays);
  return addDaysToLocalDate(todayStr, Math.min(spanDays, Math.max(1, offset)));
}

const Brainstorm = () => {
  const {
    addTasks, addTests, addProjects, tests, projects, settings,
    t, markBrainstormUsed, drafts, updateDraft
  } = useStudy();
  const { showToast } = useUI();
  const navigate = useNavigate();
  const isIt = settings.language === 'it';

  const [input, setInput] = useState(drafts.brainstormInput || '');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [attachedFile, setAttachedFile] = useState<{ mimeType: string; data: string; name: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [result, setResult] = useState<any>(() => {
    try {
      const saved = sessionStorage.getItem(PREVIEW_STORAGE_KEY);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    const timer = setTimeout(() => updateDraft('brainstormInput', input), 300);
    return () => clearTimeout(timer);
  }, [input, updateDraft]);

  useEffect(() => {
    try {
      if (result) sessionStorage.setItem(PREVIEW_STORAGE_KEY, JSON.stringify(result));
      else sessionStorage.removeItem(PREVIEW_STORAGE_KEY);
    } catch {}
  }, [result]);

  const handleFileAttach = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      showToast(isIt ? 'File troppo grande (max 15 MB).' : 'File too large (max 15 MB).', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const base64 = res.includes(',') ? res.split(',')[1] : res;
      setAttachedFile({ mimeType: file.type || 'application/pdf', data: base64, name: file.name });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleAnalyze = async () => {
    if (!input.trim() && !attachedFile) return;
    setIsAnalyzing(true);
    try {
      const data = await parseBrainstormInput(
        input.trim() || (isIt ? 'Analizza questo calendario/syllabus allegato ed estrai esami, progetti e attività.' : 'Analyze this attached schedule/syllabus and extract exams, projects, and tasks.'),
        {
          existingProjects: projects.filter(p => !p.completed).map(p => ({ id: p.id, title: p.title, deadline: p.deadline })),
          existingTests: tests.filter(ex => ex.type !== 'simulation').map(ex => ({ id: ex.id, title: ex.title, date: ex.date })),
          files: attachedFile ? [{ mimeType: attachedFile.mimeType, base64: attachedFile.data }] : undefined,
        }
      );

      // Normalize subtasks into { title, date } with distributed dates (preserving optional exam/project dates!)
      const today = getLocalDate();
      const validProjectIds = new Set(projects.map(p => p.id));
      const validTestIds = new Set(tests.filter(ex => ex.type !== 'simulation').map(ex => ex.id));

      const normalizedProjects = (data.projects || []).map((proj: any) => {
        const dl = typeof proj.deadline === 'string' && proj.deadline.trim() ? normalizeDate(proj.deadline) : '';
        const rawSubs = Array.isArray(proj.subtasks) ? proj.subtasks : [];
        const subtasks = rawSubs.map((st: any, idx: number) => {
          if (typeof st === 'string') {
            return { title: st, date: dl ? distributeSubtaskDate(today, dl, idx, rawSubs.length) : today };
          }
          return {
            title: String(st?.title || '').trim(),
            date: st?.date ? normalizeDate(st.date) : (dl ? distributeSubtaskDate(today, dl, idx, rawSubs.length) : today),
          };
        }).filter((s: any) => s.title);
        return { ...proj, deadline: dl, subtasks };
      });

      setResult({
        tasks: (data.tasks || []).map((tk: any) => ({
          ...tk,
          date: normalizeDate(tk.date),
          priority: (tk.priority || 'medium').toLowerCase(),
          projectId: tk.projectId && validProjectIds.has(tk.projectId) ? tk.projectId : undefined,
          testId: tk.testId && validTestIds.has(tk.testId) ? tk.testId : undefined,
        })),
        tests: (data.tests || []).map((ex: any) => ({
          ...ex,
          date: typeof ex.date === 'string' && ex.date.trim() ? normalizeDate(ex.date) : '',
          cfu: Number(ex.cfu) || 6,
        })),
        projects: normalizedProjects,
      });
      markBrainstormUsed();
    } catch (error: any) {
      console.error(error);
      showToast(error.message || 'Failed to analyze.', 'error');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleConfirm = () => {
    if (!result) return;
    let tasksCount = 0;
    let testsCount = 0;
    let projectsCount = 0;

    if (result.tasks?.length > 0) {
      const newTasks: Task[] = result.tasks.filter((tk: any) => tk.title?.trim()).map((taskItem: any) => {
        const priority = taskItem.priority?.toLowerCase();
        const safePriority = (['low', 'medium', 'high'].includes(priority) ? priority : 'medium') as 'low' | 'medium' | 'high';
        return {
          id: generateId(),
          title: taskItem.title.trim(),
          completed: false,
          date: normalizeDate(taskItem.date),
          priority: safePriority,
          projectId: taskItem.projectId || undefined,
          testId: taskItem.testId || undefined,
        };
      });
      if (newTasks.length > 0) { addTasks(newTasks); tasksCount += newTasks.length; }
    }

    if (result.tests?.length > 0) {
      const newTests: Test[] = result.tests.filter((ex: any) => ex.title?.trim()).map((testItem: any) => ({
        id: generateId(),
        title: testItem.title.trim(),
        subject: testItem.subject || undefined,
        date: typeof testItem.date === 'string' && testItem.date.trim() ? normalizeDate(testItem.date) : undefined,
        maxScore: 30,
        cfu: Math.max(0, Number(testItem.cfu) || 6),
        type: 'real'
      }));
      if (newTests.length > 0) { addTests(newTests); testsCount += newTests.length; }
    }

    if (result.projects?.length > 0) {
      const linkedTasks: Task[] = [];
      const newProjects: Project[] = result.projects.filter((p: any) => p.title?.trim()).map((projItem: any) => {
        const projId = generateId();
        const deadline = typeof projItem.deadline === 'string' && projItem.deadline.trim() ? normalizeDate(projItem.deadline) : undefined;
        const fallbackDate = deadline || getLocalDate();
        const subTaskObjs: Task[] = (projItem.subtasks || [])
          .filter((st: any) => (typeof st === 'string' ? st : st?.title)?.trim())
          .map((st: any) => ({
            id: generateId(),
            title: (typeof st === 'string' ? st : st.title).trim(),
            completed: false,
            date: typeof st === 'string' ? fallbackDate : normalizeDate(st.date || fallbackDate),
            projectId: projId,
            priority: 'medium'
          }));
        linkedTasks.push(...subTaskObjs);
        // Never duplicate subtasks inside `project.tasks` — they live canonically in `tasks` linked by `projectId`
        return { id: projId, title: projItem.title.trim(), deadline, tasks: [] };
      });
      if (newProjects.length > 0) { addProjects(newProjects); projectsCount += newProjects.length; }
      if (linkedTasks.length > 0) { addTasks(linkedTasks); tasksCount += linkedTasks.length; }
    }

    setResult(null);
    setInput('');
    setAttachedFile(null);
    updateDraft('brainstormInput', '');

    const targetRoute = testsCount > 0 || projectsCount > 0 ? '/overview' : '/tasks';
    showToast(
      t('brainstorm.planAdded'),
      'success',
      undefined,
      6500,
      {
        label: targetRoute === '/overview' ? (isIt ? 'Apri Esami & Progetti' : 'Open Overview') : (isIt ? 'Apri Attività' : 'Open Tasks'),
        onClick: () => navigate(targetRoute),
      }
    );
  };

  const removePreviewItem = (section: 'tasks' | 'tests' | 'projects', index: number) => {
    setResult((prev: any) => ({
      ...prev,
      [section]: prev[section].filter((_: any, idx: number) => idx !== index)
    }));
  };

  const getPriorityColor = (priority: string) => {
    switch (priority?.toLowerCase()) {
      case 'high': return 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/25';
      case 'low': return 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/25';
      default: return 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25';
    }
  };

  return (
    <div className="px-4 pt-3 pb-6 sm:p-6 md:p-8 max-w-5xl mx-auto min-h-[calc(100dvh-5rem)] md:min-h-screen">
      <PageHeader title={t('brainstorm.title')} icon={Brain} subtitle={t('brainstorm.subtitle')} />

      <div className="bg-[var(--bg-card)] rounded-2xl border border-[var(--border)] transition-colors shadow-lg relative overflow-hidden group">
        <div className="absolute top-0 left-0 w-1 h-full bg-[var(--accent)] opacity-0 group-focus-within:opacity-100 transition-opacity" />
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && (input.trim() || attachedFile) && !isAnalyzing) {
              e.preventDefault();
              handleAnalyze();
            }
          }}
          placeholder={t('brainstorm.placeholder')}
          className="w-full h-48 sm:h-60 p-4 sm:p-6 md:p-8 text-base bg-transparent border-none text-[var(--text-main)] placeholder-[var(--text-muted)] focus:ring-0 resize-none font-sans tracking-wide leading-relaxed outline-none"
        />

        {attachedFile && (
          <div className="mx-4 sm:mx-6 mb-3 inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-violet-500/10 border border-violet-500/30 text-xs text-violet-700 dark:text-violet-300 max-w-[calc(100%-2rem)]">
            <Paperclip size={13} />
            <span className="truncate max-w-[240px]">{attachedFile.name}</span>
            <button type="button" onClick={() => setAttachedFile(null)} className="hover:text-rose-400"><X size={13} /></button>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center p-3 sm:p-4 border-t border-[var(--border)] bg-[var(--bg-input)] gap-3">
          <div className="flex items-center justify-between sm:justify-start gap-2">
            <VoiceMicButton
              onTranscript={(spoken) => setInput(prev => prev ? `${prev.trimEnd()} ${spoken}` : spoken)}
              className="w-10 h-10 sm:w-9 sm:h-9 rounded-xl border border-[var(--border)] bg-[var(--bg-card)]"
              size={17}
            />
            <input ref={fileInputRef} type="file" accept=".pdf,image/*" onChange={handleFileAttach} className="hidden" />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-3 h-10 sm:h-9 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] text-xs text-[var(--text-muted)] hover:text-[var(--text-main)] flex items-center gap-1.5 transition-colors"
              title={isIt ? 'Allega PDF calendario/programma o foto' : 'Attach syllabus PDF or screenshot'}
            >
              <Paperclip size={14} />
              <span className="hidden sm:inline">{isIt ? 'PDF / Foto' : 'PDF / Photo'}</span>
            </button>
            <span className="text-[11px] sm:text-[10px] text-[var(--text-muted)] font-mono uppercase tracking-wider">
              {input.length} chars <span className="hidden sm:inline">• ⌘/Ctrl + Enter</span>
            </span>
          </div>
          <button
            onClick={handleAnalyze}
            disabled={isAnalyzing || (!input.trim() && !attachedFile)}
            className="w-full sm:w-auto flex items-center justify-center gap-2 bg-[var(--text-main)] text-[var(--bg-main)] hover:opacity-90 px-6 py-3 sm:py-2.5 rounded-xl sm:rounded-lg text-sm font-bold disabled:opacity-50 disabled:cursor-not-allowed sm:min-w-[180px]"
          >
            {isAnalyzing ? <><Loader2 className="animate-spin" size={16} /><span>{t('brainstorm.buttonProcessing')}</span></> : <><Sparkles size={16} /><span>{t('brainstorm.buttonAnalyze')}</span></>}
          </button>
        </div>
      </div>

      {result && (
        <div className="mt-8 sm:mt-10 animate-fade-in pb-10 sm:pb-20">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5 sm:mb-6">
            <h2 className="text-base sm:text-lg font-semibold text-[var(--text-main)] flex items-center gap-2">
              <CheckCircle className="text-emerald-500 shrink-0" size={20} /> {t('brainstorm.preview')}
            </h2>
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button onClick={() => setResult(null)} className="px-3 py-2 rounded-lg border border-[var(--border)] text-xs text-[var(--text-muted)] hover:text-[var(--text-main)]">
                {t('common.cancel')}
              </button>
              <button onClick={handleConfirm} className="flex-1 sm:flex-initial justify-center bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2.5 sm:py-2 rounded-xl sm:rounded-lg font-medium flex items-center gap-2 shadow-lg shadow-emerald-500/20 text-sm transition-all">
                {t('brainstorm.confirm')} <ArrowRight size={16} />
              </button>
            </div>
          </div>

          <div className="grid md:grid-cols-3 gap-6">
            {/* Editable Tasks Preview */}
            <div className="bg-[var(--bg-card)] p-5 rounded-xl border border-[var(--border)] shadow-sm">
              <h3 className="font-semibold text-[var(--text-muted)] mb-4 text-xs uppercase tracking-wider">{t('brainstorm.identifiedTasks')} ({result.tasks?.length || 0})</h3>
              <ul className="space-y-3">
                {result.tasks?.length > 0 ? result.tasks.map((task: any, i: number) => (
                  <li key={i} className="text-sm text-[var(--text-main)] bg-[var(--bg-input)] p-3 rounded-lg border border-[var(--border)] space-y-2">
                    <div className="flex gap-2 items-center">
                      <input
                        value={task.title}
                        onChange={(e) => setResult((prev: any) => ({ ...prev, tasks: prev.tasks.map((item: any, idx: number) => idx === i ? { ...item, title: e.target.value } : item) }))}
                        className="flex-1 min-w-0 bg-transparent text-sm font-medium outline-none border-b border-transparent focus:border-violet-500"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const order = ['low', 'medium', 'high'];
                          const nextP = order[(order.indexOf(task.priority || 'medium') + 1) % 3];
                          setResult((prev: any) => ({ ...prev, tasks: prev.tasks.map((item: any, idx: number) => idx === i ? { ...item, priority: nextP } : item) }));
                        }}
                        className={`text-[9px] px-1.5 py-0.5 rounded border uppercase font-bold shrink-0 ${getPriorityColor(task.priority)}`}
                      >
                        {task.priority || 'med'}
                      </button>
                      <button onClick={() => removePreviewItem('tasks', i)} className="text-[var(--text-muted)] hover:text-rose-400 shrink-0"><X size={13} /></button>
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)] flex items-center gap-1.5 font-mono">
                      <Calendar size={10} />
                      <input
                        type="date"
                        value={normalizeDate(task.date)}
                        onChange={(e) => e.target.value && setResult((prev: any) => ({ ...prev, tasks: prev.tasks.map((item: any, idx: number) => idx === i ? { ...item, date: e.target.value } : item) }))}
                        className="bg-transparent border-b border-[var(--border)] focus:border-violet-500 outline-none text-[10px] text-[var(--text-muted)]"
                      />
                    </div>
                  </li>
                )) : <li className="text-[var(--text-muted)] italic text-sm">{t('brainstorm.noTasks')}</li>}
              </ul>
            </div>

            {/* Editable Tests Preview */}
            <div className="bg-[var(--bg-card)] p-5 rounded-xl border border-[var(--border)] shadow-sm">
              <h3 className="font-semibold text-[var(--text-muted)] mb-4 text-xs uppercase tracking-wider">{t('brainstorm.identifiedTests')} ({result.tests?.length || 0})</h3>
              <ul className="space-y-3">
                {result.tests?.length > 0 ? result.tests.map((test: any, i: number) => (
                  <li key={i} className="text-sm bg-[var(--bg-input)] p-3 rounded-lg border border-[var(--border)] space-y-2">
                    <div className="flex items-center gap-2">
                      <input
                        value={test.title}
                        onChange={(e) => setResult((prev: any) => ({ ...prev, tests: prev.tests.map((item: any, idx: number) => idx === i ? { ...item, title: e.target.value } : item) }))}
                        className="flex-1 min-w-0 bg-transparent font-medium text-[var(--text-main)] outline-none border-b border-transparent focus:border-violet-500"
                      />
                      <button onClick={() => removePreviewItem('tests', i)} className="text-[var(--text-muted)] hover:text-rose-400 shrink-0"><X size={13} /></button>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--text-muted)] font-mono">
                      <span className="flex items-center gap-1">
                        <Calendar size={10} />
                        <input
                          type="date"
                          value={normalizeDate(test.date)}
                          onChange={(e) => e.target.value && setResult((prev: any) => ({ ...prev, tests: prev.tests.map((item: any, idx: number) => idx === i ? { ...item, date: e.target.value } : item) }))}
                          className="bg-transparent border-b border-[var(--border)] focus:border-violet-500 outline-none text-[10px]"
                        />
                      </span>
                      <span className="flex items-center gap-1">
                        CFU:
                        <input
                          type="number"
                          min={0}
                          max={30}
                          value={test.cfu ?? 6}
                          onChange={(e) => setResult((prev: any) => ({ ...prev, tests: prev.tests.map((item: any, idx: number) => idx === i ? { ...item, cfu: Number(e.target.value) } : item) }))}
                          className="w-10 bg-transparent border-b border-[var(--border)] text-center outline-none"
                        />
                      </span>
                    </div>
                  </li>
                )) : <li className="text-[var(--text-muted)] italic text-sm">{t('brainstorm.noTests')}</li>}
              </ul>
            </div>

            {/* Editable Projects + Distributed Subtasks Preview */}
            <div className="bg-[var(--bg-card)] p-5 rounded-xl border border-[var(--border)] shadow-sm">
              <h3 className="font-semibold text-[var(--text-muted)] mb-4 text-xs uppercase tracking-wider">{t('brainstorm.identifiedProjects')} ({result.projects?.length || 0})</h3>
              <ul className="space-y-3">
                {result.projects?.length > 0 ? result.projects.map((proj: any, i: number) => (
                  <li key={i} className="text-sm bg-[var(--bg-input)] p-3 rounded-lg border border-[var(--border)] space-y-2">
                    <div className="flex items-center gap-2">
                      <input
                        value={proj.title}
                        onChange={(e) => setResult((prev: any) => ({ ...prev, projects: prev.projects.map((item: any, idx: number) => idx === i ? { ...item, title: e.target.value } : item) }))}
                        className="flex-1 min-w-0 bg-transparent font-medium text-[var(--text-main)] outline-none border-b border-transparent focus:border-violet-500"
                      />
                      <button onClick={() => removePreviewItem('projects', i)} className="text-[var(--text-muted)] hover:text-rose-400 shrink-0"><X size={13} /></button>
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)] flex items-center gap-1.5 font-mono">
                      Due:
                      <input
                        type="date"
                        value={normalizeDate(proj.deadline)}
                        onChange={(e) => e.target.value && setResult((prev: any) => ({ ...prev, projects: prev.projects.map((item: any, idx: number) => idx === i ? { ...item, deadline: e.target.value } : item) }))}
                        className="bg-transparent border-b border-[var(--border)] focus:border-violet-500 outline-none text-[10px]"
                      />
                    </div>
                    {proj.subtasks?.length > 0 && (
                      <div className="pt-2 border-t border-[var(--border)]/60 space-y-1.5">
                        <div className="text-[10px] font-mono uppercase text-[var(--text-muted)]">Subtasks ({proj.subtasks.length})</div>
                        {proj.subtasks.map((st: any, si: number) => (
                          <div key={si} className="flex items-center gap-1.5 text-xs">
                            <input
                              value={st.title}
                              onChange={(e) => setResult((prev: any) => ({
                                ...prev,
                                projects: prev.projects.map((item: any, pIdx: number) => pIdx === i ? {
                                  ...item,
                                  subtasks: item.subtasks.map((sub: any, sIdx: number) => sIdx === si ? { ...sub, title: e.target.value } : sub)
                                } : item)
                              }))}
                              className="flex-1 min-w-0 bg-[var(--bg-card)] px-2 py-1 rounded border border-[var(--border)] text-[11px] outline-none"
                            />
                            <input
                              type="date"
                              value={normalizeDate(st.date)}
                              onChange={(e) => e.target.value && setResult((prev: any) => ({
                                ...prev,
                                projects: prev.projects.map((item: any, pIdx: number) => pIdx === i ? {
                                  ...item,
                                  subtasks: item.subtasks.map((sub: any, sIdx: number) => sIdx === si ? { ...sub, date: e.target.value } : sub)
                                } : item)
                              }))}
                              className="bg-transparent text-[10px] font-mono text-[var(--text-muted)] w-[94px]"
                            />
                            <button
                              type="button"
                              onClick={() => setResult((prev: any) => ({
                                ...prev,
                                projects: prev.projects.map((item: any, pIdx: number) => pIdx === i ? {
                                  ...item,
                                  subtasks: item.subtasks.filter((_: any, sIdx: number) => sIdx !== si)
                                } : item)
                              }))}
                              className="text-[var(--text-muted)] hover:text-rose-400"
                            >
                              <X size={11} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => setResult((prev: any) => ({
                        ...prev,
                        projects: prev.projects.map((item: any, pIdx: number) => pIdx === i ? {
                          ...item,
                          subtasks: [...(item.subtasks || []), { title: isIt ? 'Nuovo step' : 'New step', date: item.deadline }]
                        } : item)
                      }))}
                      className="text-[10px] text-violet-400 hover:underline flex items-center gap-1"
                    >
                      <Plus size={11} /> {isIt ? 'Aggiungi subtask' : 'Add subtask'}
                    </button>
                  </li>
                )) : <li className="text-[var(--text-muted)] italic text-sm">{t('brainstorm.noProjects')}</li>}
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Brainstorm;
