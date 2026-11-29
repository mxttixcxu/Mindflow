
import React, { useState, useEffect } from 'react';
import { parseBrainstormInput } from '../services/geminiService';
import { useStudy, generateId } from '../context/StudyContext';
import { useUI } from '../context/UIContext';
import { ArrowRight, Loader2, Sparkles, CheckCircle, Brain, Calendar, X } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import VoiceMicButton from '../components/VoiceMicButton';
import { Task, Test, Project } from '../types';
import { normalizeDate } from '../utils/dateUtils';

const Brainstorm = () => {
  const { addTasks, addTests, addProjects, t, markBrainstormUsed, drafts, updateDraft } = useStudy();
  const { showToast } = useUI();
  const [input, setInput] = useState(drafts.brainstormInput || '');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [result, setResult] = useState<any>(null);

  useEffect(() => {
    const timer = setTimeout(() => updateDraft('brainstormInput', input), 300);
    return () => clearTimeout(timer);
  }, [input, updateDraft]);

  const handleAnalyze = async () => {
    if (!input.trim()) return;
    setIsAnalyzing(true);
    try {
      const data = await parseBrainstormInput(input);
      setResult(data);
      markBrainstormUsed(); 
    } catch (error: any) {
      console.error(error);
      showToast(error.message || "Failed to analyze.", 'error');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleConfirm = () => {
    if (!result) return;
    
    // Batch Tasks
    if (result.tasks && result.tasks.length > 0) {
      const newTasks: Task[] = result.tasks.map((taskItem: any) => {
        // Enforce STRICT normalization to match Calendar's YYYY-MM-DD format
        const finalDate = normalizeDate(taskItem.date);
        const priority = taskItem.priority?.toLowerCase();
        const safePriority = ['low', 'medium', 'high'].includes(priority) ? priority : 'medium';

        return { 
          id: generateId(), 
          title: taskItem.title, 
          completed: false, 
          date: finalDate,
          priority: safePriority
        };
      });
      addTasks(newTasks);
    }
    
    // Batch Tests
    if (result.tests && result.tests.length > 0) {
      const newTests: Test[] = result.tests.map((testItem: any) => ({
        id: generateId(), 
        title: testItem.title, 
        subject: testItem.subject, 
        date: normalizeDate(testItem.date),
        maxScore: 30, cfu: 6, type: 'real'
      }));
      addTests(newTests);
    }
    
    // Batch Projects (+ convert their subtasks into real Tasks linked via projectId!)
    if (result.projects && result.projects.length > 0) {
      const linkedTasks: Task[] = [];
      const newProjects: Project[] = result.projects.map((projItem: any) => {
        const projId = generateId();
        const deadline = normalizeDate(projItem.deadline);
        const subTaskObjs: Task[] = (projItem.subtasks || []).map((st: string) => ({
          id: generateId(),
          title: st,
          completed: false,
          date: deadline,
          projectId: projId,
          priority: 'medium'
        }));
        linkedTasks.push(...subTaskObjs);
        return {
          id: projId,
          title: projItem.title,
          deadline,
          tasks: subTaskObjs
        };
      });
      addProjects(newProjects);
      if (linkedTasks.length > 0) {
        addTasks(linkedTasks);
      }
    }

    setResult(null);
    setInput('');
    updateDraft('brainstormInput', '');
    showToast(t('brainstorm.planAdded'), 'success');
  };

  const removePreviewItem = (section: 'tasks' | 'tests' | 'projects', index: number) => {
    setResult((prev: any) => ({
      ...prev,
      [section]: prev[section].filter((_: any, idx: number) => idx !== index)
    }));
  };

  const getPriorityColor = (priority: string) => {
      switch(priority?.toLowerCase()) {
          case 'high': return 'bg-rose-500/10 text-rose-500 border-rose-500/20';
          case 'low': return 'bg-blue-500/10 text-blue-500 border-blue-500/20';
          default: return 'bg-violet-500/10 text-violet-500 border-violet-500/20';
      }
  };

  return (
    <div className="px-4 pt-3 pb-6 sm:p-6 md:p-8 max-w-4xl mx-auto min-h-[calc(100dvh-5rem)] md:min-h-screen">
      <PageHeader 
        title={t('brainstorm.title')} 
        icon={Brain}
        subtitle={t('brainstorm.subtitle')}
      />

      <div className="bg-[var(--bg-card)] rounded-2xl border border-[var(--border)] transition-colors shadow-lg relative overflow-hidden group">
        <div className="absolute top-0 left-0 w-1 h-full bg-[var(--accent)] opacity-0 group-focus-within:opacity-100 transition-opacity"/>
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && input.trim() && !isAnalyzing) {
              e.preventDefault();
              handleAnalyze();
            }
          }}
          placeholder={t('brainstorm.placeholder')}
          className="w-full h-48 sm:h-64 p-4 sm:p-6 md:p-8 text-base bg-transparent border-none text-[var(--text-main)] placeholder-[var(--text-muted)] focus:ring-0 resize-none font-sans tracking-wide leading-relaxed outline-none"
        />
        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center p-3 sm:p-4 border-t border-[var(--border)] bg-[var(--bg-input)] gap-3">
          <div className="flex items-center justify-between sm:justify-start gap-2">
            <VoiceMicButton
              onTranscript={(spoken) => setInput(prev => prev ? `${prev.trimEnd()} ${spoken}` : spoken)}
              className="w-10 h-10 sm:w-9 sm:h-9 rounded-xl border border-[var(--border)] bg-[var(--bg-card)]"
              size={17}
            />
            <span className="text-[11px] sm:text-[10px] text-[var(--text-muted)] font-mono uppercase tracking-wider">
              {input.length} chars <span className="hidden sm:inline">• ⌘/Ctrl + Enter</span>
            </span>
          </div>
          <button
            onClick={handleAnalyze}
            disabled={isAnalyzing || !input.trim()}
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
            <button onClick={handleConfirm} className="w-full sm:w-auto justify-center bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2.5 sm:py-2 rounded-xl sm:rounded-lg font-medium flex items-center gap-2 shadow-lg shadow-emerald-500/20 text-sm transition-all">
              {t('brainstorm.confirm')} <ArrowRight size={16} />
            </button>
          </div>
          
          <div className="grid md:grid-cols-3 gap-6">
            {/* Tasks Preview */}
            <div className="bg-[var(--bg-card)] p-5 rounded-xl border border-[var(--border)] shadow-sm">
              <h3 className="font-semibold text-[var(--text-muted)] mb-4 text-xs uppercase tracking-wider">{t('brainstorm.identifiedTasks')}</h3>
              <ul className="space-y-3">
                {result.tasks?.length > 0 ? result.tasks.map((task: any, i: number) => (
                  <li key={i} className="text-sm text-[var(--text-main)] bg-[var(--bg-input)] p-3 rounded border border-[var(--border)] group/item">
                    <div className="flex justify-between mb-1.5 gap-2 items-center">
                        <span className="font-medium truncate flex-1">{task.title}</span>
                        <span className={`text-[9px] px-1.5 py-0.5 rounded border uppercase font-bold ${getPriorityColor(task.priority)}`}>{task.priority || 'MED'}</span>
                        <button onClick={() => removePreviewItem('tasks', i)} className="text-[var(--text-muted)] hover:text-rose-400 transition-colors" title={t('common.delete')}><X size={13} /></button>
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)] flex items-center gap-1.5 font-mono">
                        <Calendar size={10} />
                        <input
                          type="date"
                          value={normalizeDate(task.date)}
                          onChange={(e) => {
                            const updatedDate = e.target.value;
                            if (!updatedDate) return;
                            setResult((prev: any) => ({
                              ...prev,
                              tasks: prev.tasks.map((item: any, idx: number) => idx === i ? { ...item, date: updatedDate } : item)
                            }));
                          }}
                          className="bg-transparent border-b border-[var(--border)] focus:border-violet-500 outline-none text-[10px] text-[var(--text-muted)]"
                        />
                    </div>
                  </li>
                )) : <li className="text-[var(--text-muted)] italic text-sm">{t('brainstorm.noTasks')}</li>}
              </ul>
            </div>

            {/* Tests Preview */}
            <div className="bg-[var(--bg-card)] p-5 rounded-xl border border-[var(--border)] shadow-sm">
              <h3 className="font-semibold text-[var(--text-muted)] mb-4 text-xs uppercase tracking-wider">{t('brainstorm.identifiedTests')}</h3>
               <ul className="space-y-3">
                {result.tests?.length > 0 ? result.tests.map((test: any, i: number) => (
                  <li key={i} className="text-sm bg-[var(--bg-input)] p-3 rounded border border-[var(--border)]">
                    <div className="flex justify-between items-center gap-2 mb-1">
                      <span className="font-medium text-[var(--text-main)] truncate">{test.title}</span>
                      <button onClick={() => removePreviewItem('tests', i)} className="text-[var(--text-muted)] hover:text-rose-400 transition-colors shrink-0" title={t('common.delete')}><X size={13} /></button>
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)] flex items-center gap-1.5 font-mono">
                      <Calendar size={10}/>
                      <input
                        type="date"
                        value={normalizeDate(test.date)}
                        onChange={(e) => {
                          const updatedDate = e.target.value;
                          if (!updatedDate) return;
                          setResult((prev: any) => ({
                            ...prev,
                            tests: prev.tests.map((item: any, idx: number) => idx === i ? { ...item, date: updatedDate } : item)
                          }));
                        }}
                        className="bg-transparent border-b border-[var(--border)] focus:border-violet-500 outline-none text-[10px] text-[var(--text-muted)]"
                      />
                    </div>
                  </li>
                )) : <li className="text-[var(--text-muted)] italic text-sm">{t('brainstorm.noTests')}</li>}
              </ul>
            </div>

            {/* Projects Preview */}
            <div className="bg-[var(--bg-card)] p-5 rounded-xl border border-[var(--border)] shadow-sm">
              <h3 className="font-semibold text-[var(--text-muted)] mb-4 text-xs uppercase tracking-wider">{t('brainstorm.identifiedProjects')}</h3>
               <ul className="space-y-3">
                {result.projects?.length > 0 ? result.projects.map((proj: any, i: number) => (
                  <li key={i} className="text-sm bg-[var(--bg-input)] p-3 rounded border border-[var(--border)]">
                     <div className="flex justify-between items-center gap-2 mb-1">
                       <span className="font-medium text-[var(--text-main)] truncate">{proj.title}</span>
                       <button onClick={() => removePreviewItem('projects', i)} className="text-[var(--text-muted)] hover:text-rose-400 transition-colors shrink-0" title={t('common.delete')}><X size={13} /></button>
                     </div>
                     <div className="text-[10px] text-[var(--text-muted)] flex items-center gap-1.5 font-mono">
                       Due:
                       <input
                         type="date"
                         value={normalizeDate(proj.deadline)}
                         onChange={(e) => {
                           const updatedDate = e.target.value;
                           if (!updatedDate) return;
                           setResult((prev: any) => ({
                             ...prev,
                             projects: prev.projects.map((item: any, idx: number) => idx === i ? { ...item, deadline: updatedDate } : item)
                           }));
                         }}
                         className="bg-transparent border-b border-[var(--border)] focus:border-violet-500 outline-none text-[10px] text-[var(--text-muted)]"
                       />
                     </div>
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
