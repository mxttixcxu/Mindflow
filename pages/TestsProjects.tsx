
import React, { useState, useEffect } from 'react';
import { useStudy, generateId, getLocalDate } from '../context/StudyContext';
import { useUI } from '../context/UIContext';
import { parseLocalDate } from '../utils/dateUtils';
import { Calendar, Layers, Activity, Clock, MoreVertical, FolderKanban, Trash2, Edit2, GraduationCap, X, Check, Plus, History, Network, CheckCircle2, Circle, Play, Zap, AlertTriangle, Target, Hash, Award, Sparkles, FileText } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import { Test, Project, Task } from '../types';
import MermaidDiagram from '../components/MermaidDiagram';
import { useNavigate } from 'react-router-dom';

const TestsProjects = () => {
  const { tests, projects, tasks, sessions, t, updateTest, deleteTest, updateProject, deleteProject, addTask, deleteTask, toggleTaskComplete, addTest, addProject, updateTaskPriority } = useStudy();
  const { showToast } = useUI();
  const navigate = useNavigate();
  
  // Local state for menus and editing
  const [activeMenu, setActiveMenu] = useState<{type: 'test'|'project', id: string} | null>(null);
  
  // Expanded editing state with safer types
  const [editingItem, setEditingItem] = useState<{
      type: 'test'|'project', 
      id: string, 
      title: string, 
      date: string, 
      subject?: string, 
      grade?: string | number, 
      maxScore?: string | number, 
      cfu?: string | number
  } | null>(null);

  const [gradingTestId, setGradingTestId] = useState<string | null>(null);
  const [gradeInput, setGradeInput] = useState<string>('');
  
  // State for adding a new task to a project inline
  const [newTaskInput, setNewTaskInput] = useState<{projectId: string, title: string, priority: 'low'|'medium'|'high'} | null>(null);

  // New States for Notes and Diagrams
  const [expandedNotesId, setExpandedNotesId] = useState<string | null>(null);
  const [notesInput, setNotesInput] = useState<string>('');
  
  // Inline Diagram State
  const [inlineDiagramId, setInlineDiagramId] = useState<string | null>(null);

  // --- MANUAL ADDITION STATES ---
  const [isAddingTest, setIsAddingTest] = useState(false);
  const [newTest, setNewTest] = useState<{title: string, subject: string, date: string, maxScore: string, cfu: string, grade: string}>({ 
      title: '', subject: '', date: '', maxScore: '30', cfu: '6', grade: '' 
  });

  const [isAddingProject, setIsAddingProject] = useState(false);
  const [newProject, setNewProject] = useState({ title: '', deadline: '' });

  // Close menus on click outside
  useEffect(() => {
    const handleClick = () => setActiveMenu(null);
    window.addEventListener('click', handleClick);
    return () => window.removeEventListener('click', handleClick);
  }, []);

  const getMemoryHealth = (testId: string) => {
    const testSessions = sessions.filter(s => s.testId === testId && s.completed).sort((a,b) => (b.timestamp || 0) - (a.timestamp || 0));
    if (testSessions.length === 0) return 0;
    const lastStudyTime = testSessions[0].timestamp || new Date(testSessions[0].date).getTime();
    const daysSince = (Date.now() - lastStudyTime) / (1000 * 3600 * 24);
    const health = Math.max(0, 100 - (daysSince * 5));
    return Math.round(health);
  };

  const startTestSession = (test: Test) => {
      const session = {
          id: 'temp-' + generateId(),
          title: `Study: ${test.title}`,
          durationMinutes: 25,
          testId: test.id,
          date: getLocalDate(),
          completed: false
      };
      navigate('/session', { state: { session } });
  };

  // Helper to parse grade strings robustly
  const parseGradeInput = (input: string | number | undefined): { grade?: number, cumLaude: boolean } => {
      if (input === undefined || input === null || input === '') return { grade: undefined, cumLaude: false };
      
      const str = String(input).trim().toUpperCase();
      if (str === '30L' || str === '30 LODE' || str.includes('LODE') || str.includes('30L')) {
          return { grade: 30, cumLaude: true };
      }
      
      // Handle comma as decimal separator (e.g. 24,5 -> 24.5)
      const normalized = str.replace(',', '.');
      const parsed = parseFloat(normalized);
      
      if (!isNaN(parsed)) {
          return { grade: parsed, cumLaude: false };
      }
      
      return { grade: undefined, cumLaude: false };
  };

  const handleSaveEdit = () => {
    if (!editingItem) return;
    
    if (editingItem.type === 'test') {
        const { grade: safeGrade, cumLaude: isCumLaude } = parseGradeInput(editingItem.grade);
        const safeMaxScore = Number(editingItem.maxScore) || 30;
        const safeCfu = Number(editingItem.cfu) || 6;

        updateTest(editingItem.id, { 
            title: editingItem.title,
            date: editingItem.date,
            subject: editingItem.subject,
            grade: safeGrade, 
            cumLaude: isCumLaude, 
            maxScore: safeMaxScore,
            cfu: safeCfu
        });
    } else {
        updateProject(editingItem.id, { 
            title: editingItem.title, 
            deadline: editingItem.date 
        });
    }
    setEditingItem(null);
  };

  const handleGradeSubmit = (maxScore: number = 30) => {
      if (gradingTestId && gradeInput !== '') {
          const { grade, cumLaude } = parseGradeInput(gradeInput);

          if ((grade !== undefined && grade >= 0 && grade <= maxScore) || cumLaude) {
              updateTest(gradingTestId, { grade, cumLaude });
              setGradingTestId(null);
              setGradeInput('');
              showToast(`${t('projects.grade')}: ${cumLaude ? '30L' : grade}`, 'success');
          } else {
              showToast(`Inserisci un voto valido tra 0 e ${maxScore}, oppure '30L'.`, 'error');
          }
      }
  };

  const handleQuickTaskAdd = (e: React.FormEvent, projectId: string) => {
      e.preventDefault();
      if (newTaskInput && newTaskInput.title.trim() && newTaskInput.projectId === projectId) {
          addTask({
              id: generateId(),
              title: newTaskInput.title,
              completed: false,
              date: getLocalDate(),
              projectId: projectId,
              priority: newTaskInput.priority || 'medium'
          });
          setNewTaskInput(null);
      }
  };
  
  const cyclePriority = (projectId: string) => {
    setNewTaskInput(prev => {
        const currentTitle = prev?.projectId === projectId ? prev.title : '';
        const currentPriority = prev?.projectId === projectId ? prev.priority : 'medium';
        const nextPriority = currentPriority === 'medium' ? 'high' : currentPriority === 'high' ? 'low' : 'medium';
        return { projectId, title: currentTitle, priority: nextPriority };
    });
  };

  const cycleTaskPriority = (task: Task) => {
      const current = task.priority || 'medium';
      const next = current === 'low' ? 'medium' : current === 'medium' ? 'high' : 'low';
      updateTaskPriority(task.id, next);
  };

  const handleAddTest = (e: React.FormEvent) => {
    e.preventDefault();
    // Default to today if date is missing to avoid "invalid date" issues
    const dateToUse = newTest.date || getLocalDate();

    if (newTest.title) {
        const { grade: initialGrade, cumLaude: initialCumLaude } = parseGradeInput(newTest.grade);

        addTest({
            id: generateId(),
            title: newTest.title,
            subject: newTest.subject || 'General',
            date: dateToUse,
            maxScore: parseInt(newTest.maxScore) || 30,
            cfu: parseInt(newTest.cfu) || 6,
            grade: initialGrade, 
            cumLaude: initialCumLaude,
            readiness: 1, 
            type: 'real' 
        });
        setNewTest({ title: '', subject: '', date: '', maxScore: '30', cfu: '6', grade: '' });
        setIsAddingTest(false);
    }
  };

  const handleAddProject = (e: React.FormEvent) => {
    e.preventDefault();
    if (newProject.title && newProject.deadline) {
        addProject({
            id: generateId(),
            title: newProject.title,
            deadline: newProject.deadline,
            tasks: []
        });
        setNewProject({ title: '', deadline: '' });
        setIsAddingProject(false);
    }
  };

  const toggleProjectCompletion = (project: Project) => {
      updateProject(project.id, { completed: !project.completed });
      setActiveMenu(null);
  };

  const saveNotes = (projectId: string) => {
      updateProject(projectId, { description: notesInput });
      setExpandedNotesId(null);
  };

  const generateDiagramCode = (project: Project, tasks: any[]) => {
      let code = `%%{
        init: {
          'theme': 'base',
          'themeVariables': {
            'primaryColor': '#1e1e1e',
            'primaryTextColor': '#e1e1e1',
            'primaryBorderColor': '#333',
            'lineColor': '#5b21b6',
            'secondaryColor': '#064e3b',
            'tertiaryColor': '#1e1e1e'
          }
        }
      }%%
      flowchart TD
      
      classDef root fill:#1e1e1e,stroke:#7c3aed,stroke-width:2px,color:#fff,rx:5,ry:5;
      classDef deadline fill:#111,stroke:#e11d48,stroke-width:1px,color:#fda4af,stroke-dasharray: 5 5,rx:20,ry:20;
      classDef task fill:#18181b,stroke:#333,stroke-width:1px,color:#a1a1aa,rx:2,ry:2;
      classDef done fill:#064e3b,stroke:#059669,stroke-width:1px,color:#a7f3d0,rx:2,ry:2;
      classDef empty fill:transparent,stroke:none,color:#666;

      linkStyle default stroke:#6d28d9,stroke-width:2px,fill:none,stroke-opacity:0.5;
      `;

      const safeTitle = project.title.replace(/"/g, "'");
      const safeDeadline = `${t('projects.due')}: ${project.deadline}`.replace(/"/g, "'");

      code += `\n  Root{{"${safeTitle}"}}:::root`;
      code += `\n  Deadline(["${safeDeadline}"]):::deadline`;
      code += `\n  Root -.-> Deadline`;

      if (tasks.length === 0) {
         code += `\n  Empty["${t('projects.diagram.noTasks')}"]:::empty`;
         code += `\n  Root --- Empty`;
      } else {
          const completedTasks = tasks.filter(t => t.completed);
          const pendingTasks = tasks.filter(t => !t.completed);

          if (pendingTasks.length > 0) {
              code += `\n  subgraph ToDo ["${t('projects.diagram.pending')}"]`;
              code += `\n  direction TB`;
              pendingTasks.forEach((t, i) => {
                  const safeTaskTitle = t.title.replace(/"/g, "'").substring(0, 15) + (t.title.length > 15 ? "..." : "");
                  const nodeId = `P${i}`;
                  code += `\n    ${nodeId}["${safeTaskTitle}"]:::task`;
              });
              code += `\n  end`;
              code += `\n  Root --> ToDo`;
          }

          if (completedTasks.length > 0) {
              code += `\n  subgraph Done ["${t('projects.diagram.done')}"]`;
              code += `\n  direction TB`;
              completedTasks.forEach((t, i) => {
                  const safeTaskTitle = t.title.replace(/"/g, "'").substring(0, 15) + (t.title.length > 15 ? "..." : "");
                  const nodeId = `C${i}`;
                  code += `\n    ${nodeId}["${safeTaskTitle}"]:::done`;
              });
              code += `\n  end`;
              code += `\n  Root --> Done`;
          }
      }
      return code;
  };

  const isOverdueDate = (dateStr: string) => {
      const todayStr = getLocalDate();
      return dateStr < todayStr;
  };

  const getPriorityStyle = (p?: string) => {
     switch(p) {
         case 'high': return { bg: 'bg-rose-500/10', text: 'text-rose-500', border: 'border-rose-500/20' };
         case 'low': return { bg: 'bg-blue-500/10', text: 'text-blue-500', border: 'border-blue-500/20' };
         default: return { bg: 'bg-violet-500/10', text: 'text-violet-500', border: 'border-violet-500/20' };
     }
  };

  const getReadinessColor = (val: number) => {
      if (val >= 8) return 'text-emerald-500 accent-emerald-500';
      if (val >= 5) return 'text-amber-500 accent-amber-500';
      return 'text-rose-500 accent-rose-500';
  };

  const sortedProjects = [...projects].sort((a, b) => {
      if (a.completed === b.completed) return new Date(a.deadline).getTime() - new Date(b.deadline).getTime();
      return a.completed ? 1 : -1;
  });

  const todayStr = getLocalDate();
  
  // ROBUST FILTER LOGIC
  // 1. Is Graded: has a valid numeric grade OR is marked as 30L (cumLaude)
  const isGraded = (t: Test) => (t.grade !== undefined && t.grade !== null && !isNaN(t.grade)) || t.cumLaude;
  
  // 2. Is Past: Date is strictly before today
  const isPastDate = (t: Test) => t.date < todayStr;

  // Upcoming: Not graded AND Not in the past (so Today or Future)
  const upcomingTests = tests
      .filter(t => !isGraded(t) && !isPastDate(t))
      .sort((a,b) => a.date.localeCompare(b.date));

  // Past/History: Either it has a grade OR it's a past date (missed/done)
  const pastTests = tests
      .filter(t => isGraded(t) || isPastDate(t))
      .sort((a,b) => {
          // Sort by date descending (newest first). 2026 > 2024.
          const dateDiff = b.date.localeCompare(a.date);
          if (dateDiff !== 0) return dateDiff;
          return a.title.localeCompare(b.title); 
      });

  const renderTestCard = (test: Test, isPast: boolean) => {
      const todayMidnight = parseLocalDate(todayStr).getTime();
      const testMidnight = parseLocalDate(test.date).getTime();
      const daysLeft = Math.round((testMidnight - todayMidnight) / (1000 * 3600 * 24));
      const memHealth = getMemoryHealth(test.id);
      const max = test.maxScore || 30;
      const isSimulation = test.type === 'simulation';
      
      // FIX: Force conversion to number for display check
      const cfu = Number(test.cfu) || 6; 
      const readiness = test.readiness || 1;
      
      const needsReview = !isPast && test.grade === undefined && (memHealth < 60 || (daysLeft <= 5 && readiness < 7));
      const isCritical = memHealth < 45;

      // Handle NaN grades gracefully for display, checking for 30L
      let displayGrade: string | number = '?';
      if (test.cumLaude) {
          displayGrade = '30L';
      } else if (test.grade !== undefined && test.grade !== null && !isNaN(test.grade)) {
          displayGrade = test.grade;
      }

      return (
        <div key={test.id} className={`bg-[var(--bg-card)] p-5 rounded-2xl shadow-sm border transition-all group relative overflow-visible ${isPast ? 'border-[var(--border)] opacity-100' : 'border-[var(--border)] hover:border-rose-500/30 animate-slide-up'}`}>
          {!isPast && <div className="absolute top-0 right-0 w-20 h-20 bg-gradient-to-br from-rose-500/10 to-transparent rounded-bl-full -mr-6 -mt-6 pointer-events-none"></div>}
          <div className="flex justify-between items-start mb-3 relative z-20">
            {editingItem?.id === test.id ? (
                <div className="flex flex-col gap-2 w-full mr-2 z-30 bg-[var(--bg-card)] p-2 rounded-xl shadow-xl border border-[var(--border)]">
                    <h4 className="text-[10px] uppercase font-bold text-[var(--text-muted)] mb-1">{t('projects.editingTest')}</h4>
                    <input 
                       autoFocus
                       value={editingItem.title}
                       onChange={e => setEditingItem({...editingItem, title: e.target.value})}
                       className="w-full bg-[var(--bg-input)] border border-violet-500 rounded px-2 py-1 text-sm outline-none font-bold"
                       placeholder={t('projects.titlePlaceholder')}
                    />
                    <div className="flex gap-2">
                        <input 
                           value={editingItem.subject || ''}
                           onChange={e => setEditingItem({...editingItem, subject: e.target.value})}
                           className="w-1/2 bg-[var(--bg-input)] border border-[var(--border)] rounded px-2 py-1 text-xs outline-none"
                           placeholder={t('projects.subjectPlaceholder')}
                        />
                        <input 
                           type="date"
                           value={editingItem.date}
                           onChange={e => setEditingItem({...editingItem, date: e.target.value})}
                           className="w-1/2 bg-[var(--bg-input)] border border-[var(--border)] rounded px-2 py-1 text-xs outline-none"
                        />
                    </div>
                    <div className="flex gap-2">
                        <div className="flex-[2] flex items-center gap-1 bg-[var(--bg-input)] rounded px-2 py-1 border border-[var(--border)]">
                            <Award size={12} className="text-[var(--text-muted)]"/>
                            <input 
                                type="text"
                                placeholder="Grade (30L)"
                                value={editingItem.grade ?? ''}
                                onChange={e => setEditingItem({...editingItem, grade: e.target.value})}
                                className="w-full bg-transparent text-xs outline-none"
                            />
                            <span className="text-[9px] text-[var(--text-muted)]">/</span>
                            <input 
                                type="number"
                                placeholder="Max"
                                value={editingItem.maxScore ?? 30}
                                onChange={e => setEditingItem({...editingItem, maxScore: e.target.value})}
                                className="w-8 bg-transparent text-xs outline-none text-right"
                            />
                        </div>
                        <div className="flex-1 flex items-center gap-1 bg-[var(--bg-input)] rounded px-2 py-1 border border-[var(--border)]">
                            <Hash size={12} className="text-[var(--text-muted)]"/>
                            <input 
                                type="number"
                                placeholder="CFU"
                                value={editingItem.cfu ?? 6}
                                onChange={e => setEditingItem({...editingItem, cfu: e.target.value})}
                                className="w-full bg-transparent text-xs outline-none"
                            />
                        </div>
                    </div>

                    <div className="flex justify-end gap-2 mt-2">
                         <button onClick={() => setEditingItem(null)} className="text-rose-500 hover:bg-[var(--bg-input)] p-1.5 rounded"><X size={14}/></button>
                         <button onClick={handleSaveEdit} className="text-emerald-500 hover:bg-[var(--bg-input)] p-1.5 rounded"><Check size={14}/></button>
                    </div>
                </div>
            ) : (
               <div className="flex-1">
                   <h3 className="font-bold text-base text-[var(--text-main)] flex items-center gap-2 flex-wrap">
                       {test.title}
                       {isSimulation && <span title="AI Simulation"><Sparkles size={12} className="text-emerald-500"/></span>}
                       {isGraded(test) && (
                           <span className={`text-xs px-1.5 py-0.5 rounded border font-mono ${test.cumLaude ? 'bg-yellow-500/10 text-yellow-500 border-yellow-500/30' : 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20'}`}>
                               {t('projects.grade')}: {displayGrade}{test.cumLaude ? '' : `/${max}`}
                           </span>
                       )}
                       {/* CFU BADGE - Always visible if > 0 */}
                       {cfu > 0 && (
                           <span className="text-[9px] bg-violet-500/10 text-violet-500 px-1.5 py-0.5 rounded border border-violet-500/20 font-mono font-bold">
                               {cfu} CFU
                           </span>
                       )}
                   </h3>
                   <div className="flex items-center gap-2 mt-0.5">
                       <p className="text-[var(--text-muted)] text-xs">{test.subject}</p>
                       {isSimulation && <span className="text-[8px] uppercase tracking-wider font-bold text-emerald-500 bg-emerald-500/5 px-1 rounded border border-emerald-500/10">SIM</span>}
                   </div>
               </div>
            )}
            {!editingItem && (
                <div className="flex items-center gap-2">
                   {/* Days Left Badge - Only for Upcoming */}
                   {!isPast && (
                       <div className={`px-2 py-1 rounded-md text-xs font-bold border flex flex-col items-center min-w-[40px] ${daysLeft < 3 ? 'bg-rose-500/10 text-rose-500 border-rose-500/20' : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border)]'}`}>
                           <span className="text-sm leading-none">{daysLeft > 0 ? daysLeft : 0}</span>
                           <span className="text-[8px] uppercase">{daysLeft > 0 ? t('common.days') : t('projects.due')}</span>
                       </div>
                   )}
                   <button 
                       onClick={(e) => { e.stopPropagation(); setActiveMenu(activeMenu?.id === test.id ? null : {type: 'test', id: test.id}); }}
                       className="p-1 text-[var(--text-muted)] hover:text-[var(--text-main)] rounded hover:bg-[var(--bg-input)] transition-colors relative"
                   >
                       <MoreVertical size={16}/>
                       {activeMenu?.id === test.id && activeMenu.type === 'test' && (
                           <div className="absolute right-0 top-8 bg-[var(--bg-card)] border border-[var(--border)] rounded-lg shadow-xl z-50 w-32 overflow-hidden animate-fade-in">
                               <div onClick={(e) => { e.stopPropagation(); setEditingItem({type: 'test', id: test.id, title: test.title, subject: test.subject, date: test.date, maxScore: test.maxScore, cfu: test.cfu, grade: test.cumLaude ? '30L' : test.grade}); setActiveMenu(null); }} className="w-full text-left px-4 py-2 text-xs text-[var(--text-main)] hover:bg-[var(--bg-hover)] flex items-center gap-2 cursor-pointer">
                                   <Edit2 size={12}/> {t('common.edit')}
                               </div>
                               <div onClick={(e) => { e.stopPropagation(); deleteTest(test.id); }} className="w-full text-left px-4 py-2 text-xs hover:bg-[var(--bg-hover)] text-rose-500 flex items-center gap-2 cursor-pointer">
                                   <Trash2 size={12}/> {t('common.delete')}
                               </div>
                           </div>
                       )}
                   </button>
                </div>
            )}
          </div>
          
          {gradingTestId === test.id ? (
              <div className="mb-3 animate-fade-in bg-[var(--bg-input)] p-3 rounded-xl border border-violet-500/30">
                  <label className="text-[10px] text-[var(--text-muted)] uppercase font-bold block mb-1">{t('projects.enterGrade')} (Max: {max} or 30L)</label>
                  <div className="flex gap-2">
                      <input 
                         type="text" 
                         autoFocus
                         value={gradeInput}
                         onChange={e => setGradeInput(e.target.value)}
                         placeholder="e.g. 28 or 30L"
                         className="w-full bg-[var(--bg-main)] border border-[var(--border)] rounded px-2 py-1 text-sm outline-none focus:border-violet-500"
                      />
                      <button onClick={() => handleGradeSubmit(max)} className="bg-emerald-600 text-white px-3 rounded text-xs font-bold hover:bg-emerald-700">{t('common.save')}</button>
                      <button onClick={() => setGradingTestId(null)} className="text-[var(--text-muted)] hover:text-[var(--text-main)] px-2"><X size={14}/></button>
                  </div>
              </div>
          ) : (
              /* Show "Insert Grade" button if it's ungraded (regardless of being past/upcoming) */
              (!isGraded(test)) && (
                  <button 
                       onClick={() => { setGradingTestId(test.id); setGradeInput(''); }}
                       className="w-full mb-3 py-2 rounded-lg bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 hover:bg-emerald-500/20 flex items-center justify-center gap-2 text-xs font-bold transition-all"
                  >
                      <GraduationCap size={14}/> {t('projects.insertGrade')}
                  </button>
              )
          )}
          
          {/* Readiness & Memory - Only for Upcoming tests that aren't graded yet */}
          {!isGraded(test) && !isPast && (
           <div className="space-y-3">
               
               {/* READINESS SLIDER */}
               <div className="p-2 bg-[var(--bg-input)] rounded-lg border border-[var(--border)]">
                   <div className="flex justify-between items-center mb-2">
                       <span className="text-[10px] text-[var(--text-muted)] uppercase font-bold flex items-center gap-1">
                           <Target size={10}/> {t('projects.readiness')}
                       </span>
                       <span className={`text-[10px] font-bold ${getReadinessColor(readiness)}`}>
                           {readiness}/10
                       </span>
                   </div>
                   <input 
                       type="range" min="1" max="10" 
                       value={readiness}
                       onChange={(e) => updateTest(test.id, { readiness: parseInt(e.target.value) })}
                       className={`w-full h-1.5 bg-[var(--bg-main)] rounded-full appearance-none cursor-pointer ${getReadinessColor(readiness)}`}
                   />
               </div>

               {/* Memory Health */}
               <div className="flex justify-between text-[10px] text-[var(--text-muted)] uppercase tracking-wider font-bold mt-1">
                   <span className="flex items-center gap-1">
                       <Activity size={10}/> {t('projects.memoryStrength')}
                       {isCritical && <AlertTriangle size={10} className="text-amber-500 animate-pulse"/>}
                   </span>
                   <span className={isCritical ? "text-amber-500" : ""}>{memHealth}%</span>
               </div>
               <div className="w-full bg-[var(--bg-input)] h-1.5 rounded-full overflow-hidden">
                   <div 
                       className={`h-full rounded-full transition-all duration-1000 ${memHealth > 70 ? 'bg-emerald-500' : memHealth > 40 ? 'bg-amber-500' : 'bg-rose-500'}`} 
                       style={{width: `${memHealth}%`}}
                   ></div>
               </div>
               
               <button 
                  onClick={() => startTestSession(test)}
                  className={`w-full mt-1 text-xs font-bold py-2 rounded-lg transition-all flex items-center justify-center gap-2 border ${
                      needsReview 
                      ? 'bg-amber-500 text-black border-amber-600 animate-pulse hover:bg-amber-400' 
                      : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border)] hover:bg-violet-500 hover:text-white'
                  }`}
               >
                   {needsReview 
                      ? <><Zap size={14} fill="currentColor"/> {t('projects.revisionNeeded')}</> 
                      : <><Play size={12} fill="currentColor"/> {t('projects.startRevision')}</>
                   }
               </button>
           </div>
          )}
          <div className="mt-3 pt-3 border-t border-[var(--border)] flex items-center justify-between text-[10px] text-[var(--text-muted)]">
             <span className="flex items-center gap-1"><Clock size={10}/> {test.date}</span>
             {isPast && !isGraded(test) && <span className="text-amber-500 font-bold">{t('projects.missingGrade')}</span>}
          </div>
        </div>
      );
  };

  return (
    <div className="px-4 pt-3 pb-10 sm:p-6 md:p-8 max-w-[1600px] mx-auto min-h-[calc(100dvh-5rem)] md:min-h-screen animate-fade-in">
      <PageHeader 
        title={t('projects.title')}
        icon={Layers}
        subtitle={t('projects.subtitle')}
      />

      <div className="grid xl:grid-cols-12 gap-6 sm:gap-8 mb-8 sm:mb-12">
        {/* LEFT COLUMN: TESTS */}
        <section className="xl:col-span-4 flex flex-col gap-6">
          <div>
              <div className="flex items-center justify-between sticky top-0 bg-[var(--bg-main)] z-10 py-2 mb-2">
                 <div className="flex items-center gap-2">
                    <Calendar size={18} className="text-rose-500" />
                    <h2 className="text-lg font-bold text-[var(--text-main)]">{t('projects.tests')}</h2>
                 </div>
                 <div className="flex gap-2">
                     <button onClick={() => setIsAddingTest(!isAddingTest)} className="p-1 hover:bg-[var(--bg-card)] rounded text-[var(--text-main)] border border-transparent hover:border-[var(--border)] transition-all">
                        <Plus size={16} className={isAddingTest ? "rotate-45 transition-transform" : "transition-transform"} />
                     </button>
                 </div>
              </div>
              {isAddingTest && (
                  <form onSubmit={handleAddTest} className="mb-4 bg-[var(--bg-card)] p-4 rounded-2xl border border-[var(--border)] animate-fade-in">
                      <div className="flex justify-between items-center mb-3">
                        <h3 className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider">{t('projects.newTest')}</h3>
                        <button type="button" onClick={() => setIsAddingTest(false)}><X size={14} className="text-[var(--text-muted)]"/></button>
                      </div>
                      <div className="space-y-3">
                          <input 
                              autoFocus
                              placeholder={t('projects.titlePlaceholder')} 
                              value={newTest.title}
                              onChange={e => setNewTest({...newTest, title: e.target.value})}
                              className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded px-3 py-2 text-sm outline-none focus:border-rose-500"
                              required
                          />
                          <input 
                              placeholder={t('projects.subjectPlaceholder')} 
                              value={newTest.subject}
                              onChange={e => setNewTest({...newTest, subject: e.target.value})}
                              className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded px-3 py-2 text-sm outline-none focus:border-rose-500"
                          />
                          <div className="flex gap-2">
                              <input 
                                  type="date"
                                  value={newTest.date}
                                  onChange={e => setNewTest({...newTest, date: e.target.value})}
                                  className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded px-3 py-2 text-sm outline-none focus:border-rose-500"
                                  // Removed required attribute to allow auto-fill
                              />
                          </div>
                          
                          {/* Advanced Inputs: Max Score & CFU */}
                          <div className="flex gap-2">
                              <div className="flex-1">
                                  <label className="text-[9px] uppercase font-bold text-[var(--text-muted)] pl-1 mb-1 block">{t('projects.maxScore')}</label>
                                  <input 
                                      type="number"
                                      placeholder="30"
                                      value={newTest.maxScore}
                                      onChange={e => setNewTest({...newTest, maxScore: e.target.value})}
                                      className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded px-3 py-2 text-sm outline-none focus:border-rose-500"
                                  />
                              </div>
                              <div className="flex-1">
                                  <label className="text-[9px] uppercase font-bold text-[var(--text-muted)] pl-1 mb-1 block">{t('projects.cfu')}</label>
                                  <input 
                                      type="number"
                                      placeholder="6"
                                      value={newTest.cfu}
                                      onChange={e => setNewTest({...newTest, cfu: e.target.value})}
                                      className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded px-3 py-2 text-sm outline-none focus:border-rose-500"
                                  />
                              </div>
                          </div>
                          
                          {/* Added Grade Input for Past Tests */}
                          <div>
                              <label className="text-[9px] uppercase font-bold text-[var(--text-muted)] pl-1 mb-1 block">{t('projects.optionalGrade')}</label>
                              <input 
                                  type="text"
                                  placeholder="e.g. 28 or 30L"
                                  value={newTest.grade}
                                  onChange={e => setNewTest({...newTest, grade: e.target.value})}
                                  className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded px-3 py-2 text-sm outline-none focus:border-rose-500"
                              />
                          </div>

                          <button type="submit" className="w-full bg-rose-500 text-white py-2 rounded text-sm font-bold hover:bg-rose-600 transition-colors">
                              {t('projects.addTest')}
                          </button>
                      </div>
                  </form>
              )}
              <div className="grid gap-4">
                {upcomingTests.length === 0 ? (
                    // Smart Empty State: Only show placeholder if NO tests at all.
                    // If Past Tests exist, don't waste space with a big "No Tests" box here.
                    pastTests.length === 0 ? (
                        <div className="p-8 border border-dashed border-[var(--border)] rounded-2xl text-center text-[var(--text-muted)] flex flex-col items-center gap-2">
                            <Calendar size={24} className="opacity-20"/>
                            <p className="text-sm">{t('projects.noTests')}</p>
                        </div>
                    ) : (
                        <div className="text-xs text-[var(--text-muted)] uppercase tracking-widest text-center py-4 border-b border-[var(--border)] mb-2 opacity-50">
                            {t('projects.noUpcoming')}
                        </div>
                    )
                ) : upcomingTests.map(test => renderTestCard(test, false))}
              </div>
          </div>
          
          {/* Always render pastTests container if there are any, to prevent "missing" items feeling */}
          {pastTests.length > 0 && (
              <div className="mt-6 pt-6 border-t border-[var(--border)]">
                 <div className="flex items-center gap-2 mb-4 text-[var(--text-main)]">
                    <History size={18} />
                    <h3 className="text-base font-bold uppercase tracking-wider">{t('projects.pastExams')}</h3>
                 </div>
                 <div className="grid gap-4">
                    {pastTests.map(test => renderTestCard(test, true))}
                 </div>
              </div>
          )}
        </section>

        {/* RIGHT COLUMN: PROJECTS (COMPACT REDESIGN) */}
        <section className="xl:col-span-8">
           <div className="flex items-center justify-between sticky top-0 bg-[var(--bg-main)] z-10 py-2 mb-2">
               <div className="flex items-center gap-2">
                  <FolderKanban size={18} className="text-violet-500" />
                  <h2 className="text-lg font-bold text-[var(--text-main)]">{t('projects.activeProjects')}</h2>
               </div>
               <button onClick={() => setIsAddingProject(!isAddingProject)} className="p-1 hover:bg-[var(--bg-card)] rounded text-[var(--text-main)] border border-transparent hover:border-[var(--border)] transition-all">
                  <Plus size={16} className={isAddingProject ? "rotate-45 transition-transform" : "transition-transform"} />
               </button>
           </div>

           {isAddingProject && (
              <form onSubmit={handleAddProject} className="mb-4 bg-[var(--bg-card)] p-4 rounded-2xl border border-[var(--border)] animate-fade-in">
                  <div className="flex justify-between items-center mb-3">
                    <h3 className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider">{t('projects.newProject')}</h3>
                    <button type="button" onClick={() => setIsAddingProject(false)}><X size={14} className="text-[var(--text-muted)]"/></button>
                  </div>
                  <div className="space-y-3">
                      <input 
                          autoFocus
                          placeholder={t('projects.titlePlaceholder')} 
                          value={newProject.title}
                          onChange={e => setNewProject({...newProject, title: e.target.value})}
                          className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded px-3 py-2 text-sm outline-none focus:border-violet-500"
                          required
                      />
                      <input 
                          type="date"
                          value={newProject.deadline}
                          onChange={e => setNewProject({...newProject, deadline: e.target.value})}
                          className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded px-3 py-2 text-sm outline-none focus:border-violet-500"
                          required
                      />
                      <button type="submit" className="w-full bg-violet-500 text-white py-2 rounded text-sm font-bold hover:bg-violet-600 transition-colors">
                          {t('projects.createProject')}
                      </button>
                  </div>
              </form>
           )}

           <div className="grid gap-6">
               {sortedProjects.length === 0 ? (
                    <div className="p-12 border border-dashed border-[var(--border)] rounded-2xl text-center text-[var(--text-muted)] flex flex-col items-center gap-2">
                        <FolderKanban size={24} className="opacity-20"/>
                        <p className="text-sm">{t('projects.noProjects')}</p>
                    </div>
               ) : sortedProjects.map(project => {
                   const projectTasks = tasks.filter(t => t.projectId === project.id).sort((a,b) => (a.order||0) - (b.order||0));
                   const completedTasks = projectTasks.filter(t => t.completed).length;
                   const progress = projectTasks.length > 0 ? Math.round((completedTasks / projectTasks.length) * 100) : 0;
                   const isPast = isOverdueDate(project.deadline) && !project.completed;

                   return (
                       <div key={project.id} className={`bg-[var(--bg-card)] rounded-2xl border transition-all ${project.completed ? 'border-[var(--border)] opacity-60' : 'border-[var(--border)] shadow-sm hover:border-violet-500/30'}`}>
                           {/* Project Header */}
                           <div className="p-5 border-b border-[var(--border)] flex justify-between items-start">
                               {editingItem?.id === project.id && editingItem.type === 'project' ? (
                                   <div className="flex flex-col gap-2 w-full mr-4">
                                       <input 
                                           autoFocus
                                           value={editingItem.title}
                                           onChange={e => setEditingItem({...editingItem, title: e.target.value})}
                                           className="w-full bg-[var(--bg-input)] border border-violet-500 rounded px-2 py-1 text-sm outline-none font-bold"
                                       />
                                       <input 
                                           type="date"
                                           value={editingItem.date}
                                           onChange={e => setEditingItem({...editingItem, date: e.target.value})}
                                           className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded px-2 py-1 text-xs outline-none"
                                       />
                                       <div className="flex justify-end gap-2">
                                            <button onClick={() => setEditingItem(null)} className="text-rose-500 hover:bg-[var(--bg-input)] p-1.5 rounded"><X size={14}/></button>
                                            <button onClick={handleSaveEdit} className="text-emerald-500 hover:bg-[var(--bg-input)] p-1.5 rounded"><Check size={14}/></button>
                                       </div>
                                   </div>
                               ) : (
                                   <div className="flex-1">
                                       <h3 className={`font-bold text-lg flex items-center gap-2 ${project.completed ? 'text-[var(--text-muted)] line-through decoration-2' : 'text-[var(--text-main)]'}`}>
                                           {project.title}
                                           {project.completed && <CheckCircle2 size={18} className="text-emerald-500" />}
                                       </h3>
                                       <div className="flex items-center gap-3 mt-1 text-xs text-[var(--text-muted)]">
                                           <span className={`flex items-center gap-1 ${isPast ? 'text-rose-500 font-bold' : ''}`}>
                                               <Clock size={12}/> {isPast ? t('projects.overdue') : t('projects.due')}: {project.deadline}
                                           </span>
                                           <span>•</span>
                                           <span>{projectTasks.length} tasks</span>
                                       </div>
                                   </div>
                               )}

                               {!editingItem && (
                                   <div className="flex items-center gap-1">
                                       <button 
                                          onClick={() => toggleProjectCompletion(project)}
                                          className={`p-2 rounded-lg transition-colors ${project.completed ? 'text-emerald-500 bg-emerald-500/10' : 'text-[var(--text-muted)] hover:bg-[var(--bg-input)] hover:text-emerald-500'}`}
                                          title={project.completed ? t('projects.reopen') : t('projects.complete')}
                                       >
                                           <CheckCircle2 size={18}/>
                                       </button>
                                       <button 
                                           onClick={(e) => { e.stopPropagation(); setActiveMenu(activeMenu?.id === project.id ? null : {type: 'project', id: project.id}); }}
                                           className="p-2 text-[var(--text-muted)] hover:text-[var(--text-main)] rounded-lg hover:bg-[var(--bg-input)] transition-colors relative"
                                       >
                                           <MoreVertical size={18}/>
                                           {activeMenu?.id === project.id && activeMenu.type === 'project' && (
                                               <div className="absolute right-0 top-10 bg-[var(--bg-card)] border border-[var(--border)] rounded-lg shadow-xl z-50 w-40 overflow-hidden animate-fade-in">
                                                   <div onClick={(e) => { e.stopPropagation(); setEditingItem({type: 'project', id: project.id, title: project.title, date: project.deadline}); setActiveMenu(null); }} className="w-full text-left px-4 py-2.5 text-xs text-[var(--text-main)] hover:bg-[var(--bg-hover)] flex items-center gap-2 cursor-pointer">
                                                       <Edit2 size={12}/> {t('common.edit')}
                                                   </div>
                                                   <div onClick={(e) => { e.stopPropagation(); setExpandedNotesId(expandedNotesId === project.id ? null : project.id); setNotesInput(project.description || ''); setActiveMenu(null); }} className="w-full text-left px-4 py-2.5 text-xs text-[var(--text-main)] hover:bg-[var(--bg-hover)] flex items-center gap-2 cursor-pointer">
                                                       <FileText size={12}/> {expandedNotesId === project.id ? t('projects.hideNotes') : t('projects.notes')}
                                                   </div>
                                                   <div onClick={(e) => { e.stopPropagation(); setInlineDiagramId(inlineDiagramId === project.id ? null : project.id); setActiveMenu(null); }} className="w-full text-left px-4 py-2.5 text-xs text-[var(--text-main)] hover:bg-[var(--bg-hover)] flex items-center gap-2 cursor-pointer">
                                                       <Network size={12}/> {inlineDiagramId === project.id ? t('projects.hideStructure') : t('projects.structureView')}
                                                   </div>
                                                   <div className="h-px bg-[var(--border)] mx-2 my-1"></div>
                                                   <div onClick={(e) => { e.stopPropagation(); deleteProject(project.id); setActiveMenu(null); }} className="w-full text-left px-4 py-2.5 text-xs hover:bg-[var(--bg-hover)] text-rose-500 flex items-center gap-2 cursor-pointer">
                                                       <Trash2 size={12}/> {t('common.delete')}
                                                   </div>
                                               </div>
                                           )}
                                       </button>
                                   </div>
                               )}
                           </div>
                           
                           {/* Progress Bar */}
                           <div className="w-full h-1 bg-[var(--bg-input)]">
                               <div className="h-full bg-violet-500 transition-all duration-500" style={{width: `${progress}%`}}></div>
                           </div>

                           {/* Notes Section */}
                           {expandedNotesId === project.id && (
                               <div className="p-4 bg-[var(--bg-input)] border-b border-[var(--border)] animate-slide-down">
                                   <textarea 
                                       value={notesInput}
                                       onChange={(e) => setNotesInput(e.target.value)}
                                       placeholder="Add project notes..."
                                       className="w-full bg-[var(--bg-card)] border border-[var(--border)] rounded-lg p-3 text-sm text-[var(--text-main)] focus:outline-none focus:border-violet-500 min-h-[100px]"
                                   />
                                   <div className="flex justify-end mt-2">
                                       <button onClick={() => saveNotes(project.id)} className="text-xs bg-violet-500 text-white px-3 py-1.5 rounded font-bold hover:bg-violet-600 transition-colors">
                                           {t('projects.saveNotes')}
                                       </button>
                                   </div>
                               </div>
                           )}

                           {/* Diagram Section */}
                           {inlineDiagramId === project.id && (
                               <div className="p-4 border-b border-[var(--border)] bg-[var(--bg-main)]/50 animate-slide-down">
                                   <MermaidDiagram code={generateDiagramCode(project, projectTasks)} onClick={() => {}} className="my-0 bg-transparent border-0" />
                               </div>
                           )}

                           {/* Tasks List */}
                           <div className="p-2 space-y-1">
                               {projectTasks.map(task => {
                                   const pStyle = getPriorityStyle(task.priority);
                                   return (
                                       <div key={task.id} className="group flex items-center gap-3 p-2 rounded-lg hover:bg-[var(--bg-input)] transition-colors text-sm">
                                           <button onClick={() => toggleTaskComplete(task.id)} className="text-[var(--text-muted)] hover:text-emerald-500">
                                               {task.completed ? <CheckCircle2 size={18} className="text-emerald-500"/> : <Circle size={18}/>}
                                           </button>
                                           <span className={`flex-1 truncate ${task.completed ? 'text-[var(--text-muted)] line-through' : 'text-[var(--text-main)]'}`}>
                                               {task.title}
                                           </span>
                                           
                                           <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                                                {!task.completed && (
                                                    <button 
                                                        onClick={() => cycleTaskPriority(task)}
                                                        className={`text-[9px] px-1.5 py-0.5 rounded border uppercase font-bold ${pStyle.bg} ${pStyle.text} ${pStyle.border}`}
                                                    >
                                                        {task.priority || 'medium'}
                                                    </button>
                                                )}
                                                <button onClick={() => deleteTask(task.id)} className="p-1 text-rose-500 hover:bg-rose-500/10 rounded">
                                                    <Trash2 size={14}/>
                                                </button>
                                           </div>
                                       </div>
                                   );
                               })}
                               
                               {/* Add Task Input */}
                               {!project.completed && (
                                   <form 
                                       onSubmit={(e) => handleQuickTaskAdd(e, project.id)}
                                       className="flex items-center gap-2 p-2 mt-1 rounded-lg hover:bg-[var(--bg-input)] transition-colors group"
                                       onClick={() => newTaskInput?.projectId !== project.id && setNewTaskInput({projectId: project.id, title: '', priority: 'medium'})}
                                   >
                                       <Plus size={18} className="text-[var(--text-muted)] group-hover:text-violet-500 shrink-0"/>
                                       {newTaskInput?.projectId === project.id ? (
                                           <div className="flex-1 flex items-center gap-2">
                                               <input 
                                                   autoFocus
                                                   value={newTaskInput.title}
                                                   onChange={e => setNewTaskInput({...newTaskInput, title: e.target.value})}
                                                   placeholder={t('projects.addTask')}
                                                   className="flex-1 bg-transparent border-none outline-none text-sm text-[var(--text-main)] placeholder-[var(--text-muted)]"
                                                   onBlur={() => !newTaskInput.title.trim() && setNewTaskInput(null)}
                                               />
                                               <button 
                                                  type="button" 
                                                  onMouseDown={(e) => { e.preventDefault(); cyclePriority(project.id); }}
                                                  className={`text-[9px] px-1.5 py-0.5 rounded border uppercase font-bold ${getPriorityStyle(newTaskInput.priority).text} ${getPriorityStyle(newTaskInput.priority).bg} ${getPriorityStyle(newTaskInput.priority).border}`}
                                               >
                                                   {t(`tasks.priority.${newTaskInput.priority}`)}
                                               </button>
                                               <button
                                                  type="submit"
                                                  onMouseDown={(e) => e.preventDefault()}
                                                  disabled={!newTaskInput.title.trim()}
                                                  className="p-1 rounded bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white transition-colors"
                                                  title={t('common.save')}
                                               >
                                                   <Check size={12} />
                                               </button>
                                           </div>
                                       ) : (
                                           <span className="text-sm text-[var(--text-muted)] cursor-text flex-1">{t('projects.addTask')}</span>
                                       )}
                                   </form>
                               )}
                           </div>
                       </div>
                   );
               })}
           </div>
        </section>
      </div>
    </div>
  );
};

export default TestsProjects;
