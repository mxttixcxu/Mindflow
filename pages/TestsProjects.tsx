import React, { useState, useEffect, Suspense, lazy, useRef } from 'react';
import { useStudy, generateId, getLocalDate } from '../context/StudyContext';
import { useUI } from '../context/UIContext';
import { parseLocalDate, normalizeDate, addDaysToLocalDate } from '../utils/dateUtils';
import { isCardDue, getCardRetrievability } from '../utils/sm2';
import { extractExamSyllabus, generateRetrospectivePlan } from '../services/geminiService';
import {
  Calendar, Layers, Activity, Clock, MoreVertical, FolderKanban, Trash2, Edit2,
  GraduationCap, X, Check, Plus, History, Network, CheckCircle2, Circle, Play,
  Zap, AlertTriangle, Target, Hash, Award, Sparkles, FileText, BookOpen, ListChecks,
  Upload, Loader2, CalendarRange, NotebookPen, ChevronDown
} from 'lucide-react';
import PageHeader from '../components/PageHeader';
import RichText from '../components/RichText';
import { Test, Project, Task, SyllabusTopic } from '../types';
import { useNavigate } from 'react-router-dom';

const MermaidDiagram = lazy(() => import('../components/MermaidDiagram'));

const TestsProjects = () => {
  const {
    tests, projects, tasks, sessions, decks, stats, settings, t,
    updateTest, deleteTest, updateProject, deleteProject,
    addTask, addTasks, deleteTask, toggleTaskComplete, addTest, addProject,
    updateTaskPriority, updateTaskDate, batchUpdateTasks, addSession
  } = useStudy();
  const { showToast, confirmDialog } = useUI();
  const navigate = useNavigate();
  const isIt = settings.language === 'it';
  const prefersDark = typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const isLight = settings.theme === 'light' || settings.theme === 'sepia' || (settings.theme === 'system' && !prefersDark);

  const [activeMenu, setActiveMenu] = useState<{ type: 'test' | 'project'; id: string } | null>(null);
  const [editingItem, setEditingItem] = useState<{
    type: 'test' | 'project';
    id: string;
    title: string;
    date: string;
    subject?: string;
    grade?: string | number;
    maxScore?: string | number;
    cfu?: string | number;
  } | null>(null);

  const [gradingTestId, setGradingTestId] = useState<string | null>(null);
  const [gradeInput, setGradeInput] = useState<string>('');
  const [newTaskInput, setNewTaskInput] = useState<{
    projectId: string;
    title: string;
    date: string;
    priority: 'low' | 'medium' | 'high';
    testId: string;
  } | null>(null);

  // Project Notes & Diagram states
  const [expandedNotesId, setExpandedNotesId] = useState<string | null>(null);
  const [editingNotesId, setEditingNotesId] = useState<string | null>(null);
  const [notesInput, setNotesInput] = useState<string>('');
  const [inlineDiagramId, setInlineDiagramId] = useState<string | null>(null);

  // Exam Syllabus & Session Journal states
  const [openSyllabusTestId, setOpenSyllabusTestId] = useState<string | null>(null);
  const [openJournalTestId, setOpenJournalTestId] = useState<string | null>(null);
  const [newTopicTitle, setNewTopicTitle] = useState('');
  const [extractingSyllabusFor, setExtractingSyllabusFor] = useState<string | null>(null);
  const [planningRetroFor, setPlanningRetroFor] = useState<string | null>(null);
  const syllabusPdfRef = useRef<HTMLInputElement>(null);
  const syllabusUploadTargetRef = useRef<Test | null>(null);

  // Manual Addition states
  const [isAddingTest, setIsAddingTest] = useState(false);
  const [newTest, setNewTest] = useState({ title: '', subject: '', date: '', maxScore: '30', cfu: '6', grade: '' });
  const [isAddingProject, setIsAddingProject] = useState(false);
  const [newProject, setNewProject] = useState({ title: '', deadline: '' });

  useEffect(() => {
    const handleClick = () => setActiveMenu(null);
    window.addEventListener('click', handleClick);
    return () => window.removeEventListener('click', handleClick);
  }, []);

  // Upgraded Multimodal Memory Health: Focus Sessions + Linked FSRS Decks + Simulated Exams
  const getMemoryHealth = (test: Test) => {
    const signals: number[] = [];
    const testSessions = sessions
      .filter(s => s.testId === test.id && s.completed)
      .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

    if (testSessions.length > 0) {
      const lastStudyTime = testSessions[0].timestamp || new Date(testSessions[0].date).getTime();
      const daysSince = Math.max(0, (Date.now() - lastStudyTime) / (1000 * 3600 * 24));
      signals.push(Math.max(0, 100 - daysSince * 5));
    }

    const linkedDecks = decks.filter(d => d.testId === test.id);
    const linkedCards = linkedDecks.flatMap(d => d.cards || []);
    const reviewedCards = linkedCards.filter(c => Boolean(c.lastReviewedAt));
    if (reviewedCards.length > 0) {
      const avgRet = reviewedCards.reduce((acc, c) => acc + getCardRetrievability(c), 0) / reviewedCards.length;
      signals.push(Math.round(avgRet * 100));
    }

    const matchingSims = tests.filter(
      ex => ex.type === 'simulation' && ex.grade !== undefined &&
        ((ex.subject && test.subject && ex.subject.toLowerCase() === test.subject.toLowerCase()) ||
          ex.title.toLowerCase().includes(test.title.toLowerCase()))
    );
    if (matchingSims.length > 0) {
      const latestSim = matchingSims.sort((a, b) => (b.completedAt || 0) - (a.completedAt || 0))[0];
      const pct = Math.min(100, Math.round(((Number(latestSim.grade) || 0) / (Number(latestSim.maxScore) || 30)) * 100));
      signals.push(pct);
    }

    if (signals.length === 0) return 0;
    return Math.round(signals.reduce((a, b) => a + b, 0) / signals.length);
  };

  const startTestSession = (test: Test) => {
    navigate('/session', {
      state: {
        session: {
          id: 'temp-' + generateId(),
          title: `Study: ${test.title}`,
          durationMinutes: settings.focusDuration || 25,
          testId: test.id,
          date: getLocalDate(),
          completed: false
        }
      }
    });
  };

  const parseGradeInput = (input: string | number | undefined): { grade?: number; cumLaude: boolean } => {
    if (input === undefined || input === null || input === '') return { grade: undefined, cumLaude: false };
    const str = String(input).trim().toUpperCase();
    if (str === '30L' || str === '30 LODE' || str.includes('LODE') || str.includes('30L')) {
      return { grade: 30, cumLaude: true };
    }
    const parsed = parseFloat(str.replace(',', '.'));
    if (!isNaN(parsed)) return { grade: parsed, cumLaude: false };
    return { grade: undefined, cumLaude: false };
  };

  const parseSafeCfu = (val: string | number | undefined, fallback = 6): number => {
    if (val === undefined || val === null || val === '') return fallback;
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };

  const handleSaveEdit = () => {
    if (!editingItem) return;
    if (editingItem.type === 'test') {
      const { grade: safeGrade, cumLaude: isCumLaude } = parseGradeInput(editingItem.grade);
      const safeMaxScore = Math.max(1, Number(editingItem.maxScore) || 30);
      if (safeGrade !== undefined && (safeGrade < 0 || safeGrade > safeMaxScore) && !isCumLaude) {
        showToast(isIt ? `Voto non valido (0–${safeMaxScore} o 30L).` : `Invalid grade (0–${safeMaxScore} or 30L).`, 'error');
        return;
      }
      const safeCfu = parseSafeCfu(editingItem.cfu, 6);
      updateTest(editingItem.id, {
        title: editingItem.title,
        date: editingItem.date ? normalizeDate(editingItem.date) : undefined,
        subject: editingItem.subject,
        grade: safeGrade,
        cumLaude: isCumLaude,
        maxScore: safeMaxScore,
        cfu: safeCfu
      });
    } else {
      updateProject(editingItem.id, {
        title: editingItem.title,
        deadline: editingItem.date ? normalizeDate(editingItem.date) : undefined
      });
    }
    setEditingItem(null);
  };

  const handleGradeSubmit = (maxScore = 30) => {
    if (gradingTestId && gradeInput !== '') {
      const { grade, cumLaude } = parseGradeInput(gradeInput);
      if ((grade !== undefined && grade >= 0 && grade <= maxScore) || cumLaude) {
        updateTest(gradingTestId, { grade, cumLaude });
        setGradingTestId(null);
        setGradeInput('');
        showToast(`${t('projects.grade')}: ${cumLaude ? '30L' : grade}`, 'success');
      } else {
        showToast(isIt ? `Inserisci un voto valido tra 0 e ${maxScore}, oppure '30L'.` : `Enter a valid grade between 0 and ${maxScore}, or '30L'.`, 'error');
      }
    }
  };

  const handleDeleteTestConfirm = async (test: Test) => {
    setActiveMenu(null);
    const ok = await confirmDialog({
      title: isIt ? 'Elimina Esame' : 'Delete Exam',
      message: isIt ? `Eliminare definitivamente "${test.title}"?` : `Permanently delete "${test.title}"?`,
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      variant: 'danger'
    });
    if (ok) deleteTest(test.id);
  };

  const handleDeleteProjectConfirm = async (project: Project) => {
    setActiveMenu(null);
    const ok = await confirmDialog({
      title: isIt ? 'Elimina Progetto' : 'Delete Project',
      message: isIt ? `Eliminare "${project.title}" e tutte le sue attività collegate?` : `Delete "${project.title}" and all linked tasks?`,
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      variant: 'danger'
    });
    if (ok) deleteProject(project.id);
  };

  // --- SYLLABUS & RETROSPECTIVE PLANNER HANDLERS ---
  const addSyllabusTopic = (test: Test) => {
    const title = newTopicTitle.trim();
    if (!title) return;
    const topic: SyllabusTopic = { id: generateId(), title, confidence: 'red' };
    updateTest(test.id, { syllabus: [...(test.syllabus || []), topic] });
    setNewTopicTitle('');
  };

  const cycleTopicConfidence = (test: Test, topicId: string) => {
    const order: SyllabusTopic['confidence'][] = ['red', 'amber', 'green'];
    const next = (test.syllabus || []).map(tp => {
      if (tp.id !== topicId) return tp;
      const nextConf = order[(order.indexOf(tp.confidence) + 1) % 3];
      return { ...tp, confidence: nextConf, lastReviewed: getLocalDate() };
    });
    updateTest(test.id, { syllabus: next });
  };

  const removeSyllabusTopic = (test: Test, topicId: string) => {
    updateTest(test.id, { syllabus: (test.syllabus || []).filter(tp => tp.id !== topicId) });
  };

  const handleExtractSyllabusFromAI = async (test: Test, file?: { mimeType: string; base64: string }) => {
    setExtractingSyllabusFor(test.id);
    try {
      const res = await extractExamSyllabus({
        examTitle: test.title,
        subject: test.subject,
        files: file ? [file] : undefined,
        language: settings.language,
      });
      const topics = res.topics || [];
      if (topics.length === 0) {
        showToast(isIt ? 'Nessun argomento estratto.' : 'No topics extracted.', 'warning');
        return;
      }
      const existingTitles = new Set((test.syllabus || []).map(s => s.title.toLowerCase()));
      const fresh: SyllabusTopic[] = topics
        .filter(tp => !existingTitles.has(tp.title.toLowerCase()))
        .map(tp => ({ id: generateId(), title: tp.title, confidence: 'red', notes: tp.notes }));
      updateTest(test.id, { syllabus: [...(test.syllabus || []), ...fresh] });
      showToast(isIt ? `${fresh.length} argomenti aggiunti al syllabus!` : `${fresh.length} topics added to syllabus!`, 'success');
    } catch (e: any) {
      showToast(e?.message || 'Errore estrazione syllabus', 'error');
    } finally {
      setExtractingSyllabusFor(null);
    }
  };

  const handleSyllabusPdfSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetTest = syllabusUploadTargetRef.current;
    e.target.value = '';
    if (!file || !targetTest) return;
    if (file.size > 15 * 1024 * 1024) {
      showToast(isIt ? 'PDF troppo grande (max 15 MB).' : 'PDF too large (max 15 MB).', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const base64 = res.includes(',') ? res.split(',')[1] : res;
      handleExtractSyllabusFromAI(targetTest, { mimeType: file.type || 'application/pdf', base64 });
    };
    reader.readAsDataURL(file);
  };

  const handleGenerateRetrospectivePlan = async (test: Test) => {
    if (!test.date) {
      showToast(
        isIt ? 'Imposta prima una data per questo esame per generare il piano a ritroso!' : 'Set an exam date first to generate a backward study plan!',
        'warning'
      );
      return;
    }
    const topics = (test.syllabus || []).filter(tp => tp.confidence !== 'green');
    if (topics.length === 0) {
      showToast(
        isIt ? 'Aggiungi almeno un argomento rosso o giallo al syllabus prima di generare il piano!' : 'Add at least one red or amber syllabus topic first!',
        'warning'
      );
      return;
    }
    setPlanningRetroFor(test.id);
    try {
      const todayIso = getLocalDate();
      const existingBusyDates: Record<string, number> = {};
      tasks.forEach(tk => {
        if (!tk.completed && tk.date && tk.date >= todayIso) {
          const d = normalizeDate(tk.date);
          existingBusyDates[d] = (existingBusyDates[d] || 0) + 1;
        }
      });
      const plan = await generateRetrospectivePlan({
        examTitle: test.title,
        subject: test.subject,
        examDate: test.date,
        syllabus: topics.map(tp => ({ title: tp.title, confidence: tp.confidence })),
        existingBusyDates,
        chronotype: stats.dna.chronotype,
        burnoutRisk: stats.dna.burnoutRisk,
        language: settings.language,
      });

      const createdTasks: Task[] = (plan.tasks || []).map(tk => ({
        id: generateId(),
        title: `[${test.title}] ${tk.title}`,
        completed: false,
        date: normalizeDate(tk.date),
        priority: (['low', 'medium', 'high'].includes(tk.priority) ? tk.priority : 'medium') as 'low' | 'medium' | 'high',
        testId: test.id,
      }));
      if (createdTasks.length > 0) addTasks(createdTasks);

      (plan.sessions || []).forEach(s => {
        addSession({
          id: generateId(),
          title: `${test.title}: ${s.title}`,
          date: normalizeDate(s.date),
          durationMinutes: Math.max(15, Math.min(90, Number(s.durationMinutes) || 35)),
          testId: test.id,
          completed: false,
          ...(s.method ? { preSession: { when: '', method: s.method, why: s.title } } : {}),
        });
      });

      showToast(
        isIt
          ? `Piano creato: ${createdTasks.length} attività e ${plan.sessions?.length || 0} sessioni fino al ${test.date}!`
          : `Plan generated: ${createdTasks.length} tasks and ${plan.sessions?.length || 0} sessions before ${test.date}!`,
        'success',
        isIt ? 'Piano di Studio a Ritroso' : 'Retrospective Study Plan',
        7000,
        { label: isIt ? 'Vedi Calendario' : 'Open Calendar', onClick: () => navigate('/calendar') }
      );
    } catch (e: any) {
      showToast(e?.message || 'Errore generazione piano', 'error');
    } finally {
      setPlanningRetroFor(null);
    }
  };

  // --- PROJECT TASKS ---
  const handleQuickTaskAdd = (e: React.FormEvent, projectId: string) => {
    e.preventDefault();
    if (newTaskInput && newTaskInput.title.trim() && newTaskInput.projectId === projectId) {
      addTask({
        id: generateId(),
        title: newTaskInput.title.trim(),
        completed: false,
        date: newTaskInput.date ? normalizeDate(newTaskInput.date) : getLocalDate(),
        projectId,
        priority: newTaskInput.priority || 'medium',
        ...(newTaskInput.testId ? { testId: newTaskInput.testId } : {}),
      });
      setNewTaskInput(null);
    }
  };

  const handleDeleteProjectTaskWithUndo = (task: Task) => {
    deleteTask(task.id);
    showToast(
      isIt ? `Attività "${task.title}" eliminata.` : `Task "${task.title}" deleted.`,
      'info',
      undefined,
      6000,
      { label: isIt ? 'Annulla' : 'Undo', onClick: () => addTask(task) }
    );
  };

  const cycleTaskPriority = (task: Task) => {
    const current = task.priority || 'medium';
    updateTaskPriority(task.id, current === 'low' ? 'medium' : current === 'medium' ? 'high' : 'low');
  };

  const updateProjectTaskSubject = (taskId: string, testId: string) => {
    batchUpdateTasks([{ id: taskId, changes: { testId: testId || undefined } }]);
  };

  const handleAddTest = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTest.title.trim()) return;
    const { grade: initialGrade, cumLaude: initialCumLaude } = parseGradeInput(newTest.grade);
    const maxScore = Math.max(1, parseInt(newTest.maxScore) || 30);
    if (initialGrade !== undefined && (initialGrade < 0 || initialGrade > maxScore) && !initialCumLaude) {
      showToast(isIt ? `Voto non valido (0–${maxScore} o 30L).` : `Invalid grade (0–${maxScore} or 30L).`, 'error');
      return;
    }

    addTest({
      id: generateId(),
      title: newTest.title.trim(),
      subject: newTest.subject || 'General',
      date: newTest.date ? normalizeDate(newTest.date) : undefined,
      maxScore,
      cfu: parseSafeCfu(newTest.cfu, 6),
      grade: initialGrade,
      cumLaude: initialCumLaude,
      readiness: 1,
      type: 'real'
    });
    setNewTest({ title: '', subject: '', date: '', maxScore: '30', cfu: '6', grade: '' });
    setIsAddingTest(false);
  };

  const handleAddProject = (e: React.FormEvent) => {
    e.preventDefault();
    if (newProject.title.trim()) {
      addProject({
        id: generateId(),
        title: newProject.title.trim(),
        deadline: newProject.deadline ? normalizeDate(newProject.deadline) : undefined,
        tasks: []
      });
      setNewProject({ title: '', deadline: '' });
      setIsAddingProject(false);
    }
  };

  const saveNotes = (projectId: string) => {
    updateProject(projectId, { description: notesInput });
    setEditingNotesId(null);
  };

  // Light/Dark theme-aware Mermaid code
  const generateDiagramCode = (project: Project, projectTasks: Task[]) => {
    const rootBg = isLight ? '#ffffff' : '#1e1e1e';
    const rootText = isLight ? '#18181b' : '#ffffff';
    const taskBg = isLight ? '#f4f4f5' : '#18181b';
    const taskBorder = isLight ? '#d4d4d8' : '#3f3f46';
    const taskText = isLight ? '#27272a' : '#d4d4d8';
    const doneBg = isLight ? '#ecfdf5' : '#064e3b';
    const doneText = isLight ? '#065f46' : '#a7f3d0';
    const dlBg = isLight ? '#fff1f2' : '#1f1215';
    const dlText = isLight ? '#be123c' : '#fda4af';

    let code = `flowchart TD
    classDef root fill:${rootBg},stroke:#7c3aed,stroke-width:2px,color:${rootText},rx:6,ry:6;
    classDef deadline fill:${dlBg},stroke:#e11d48,stroke-width:1px,color:${dlText},stroke-dasharray: 5 5,rx:20,ry:20;
    classDef task fill:${taskBg},stroke:${taskBorder},stroke-width:1px,color:${taskText},rx:4,ry:4;
    classDef done fill:${doneBg},stroke:#059669,stroke-width:1px,color:${doneText},rx:4,ry:4;
    classDef empty fill:transparent,stroke:none,color:#71717a;
    linkStyle default stroke:#7c3aed,stroke-width:2px,fill:none,stroke-opacity:0.6;
    `;

    const safeTitle = project.title.replace(/"/g, "'");
    const safeDeadline = (project.deadline
      ? `${t('projects.due')}: ${project.deadline}`
      : (isIt ? 'Scadenza: Da definire' : 'Due: TBD')).replace(/"/g, "'");

    code += `\n  Root{{"${safeTitle}"}}:::root`;
    code += `\n  Deadline(["${safeDeadline}"]):::deadline`;
    code += `\n  Root -.-> Deadline`;

    if (projectTasks.length === 0) {
      code += `\n  Empty["${t('projects.diagram.noTasks')}"]:::empty`;
      code += `\n  Root --- Empty`;
    } else {
      const completedTasks = projectTasks.filter(tk => tk.completed);
      const pendingTasks = projectTasks.filter(tk => !tk.completed);
      if (pendingTasks.length > 0) {
        code += `\n  subgraph ToDo ["${t('projects.diagram.pending')}"]\n  direction TB`;
        pendingTasks.forEach((tk, i) => {
          const safe = tk.title.replace(/"/g, "'").substring(0, 22) + (tk.title.length > 22 ? '...' : '');
          code += `\n    P${i}["${safe}"]:::task`;
        });
        code += `\n  end\n  Root --> ToDo`;
      }
      if (completedTasks.length > 0) {
        code += `\n  subgraph Done ["${t('projects.diagram.done')}"]\n  direction TB`;
        completedTasks.forEach((tk, i) => {
          const safe = tk.title.replace(/"/g, "'").substring(0, 22) + (tk.title.length > 22 ? '...' : '');
          code += `\n    C${i}["${safe}"]:::done`;
        });
        code += `\n  end\n  Root --> Done`;
      }
    }
    return code;
  };

  const todayStr = getLocalDate();
  const tomorrowStr = addDaysToLocalDate(todayStr, 1);
  const isGraded = (test: Test) => (test.grade !== undefined && test.grade !== null && !isNaN(test.grade)) || Boolean(test.cumLaude);
  const isPastDate = (test: Test) => Boolean(test.date && normalizeDate(test.date) < todayStr);
  const realTests = tests.filter(ex => ex.type !== 'simulation');
  const activeTests = realTests.filter(ex => !isGraded(ex) && !isPastDate(ex));
  const activeTestIds = new Set(activeTests.map(ex => ex.id));
  const formatExamLabel = (ex: Test) => {
    const subj = ex.subject?.trim();
    if (subj && subj.toLowerCase() !== 'general' && subj.toLowerCase() !== ex.title.trim().toLowerCase()) {
      return `${ex.title} · ${subj}`;
    }
    return ex.title;
  };
  const isOverdueDate = (dateStr?: string) => Boolean(dateStr && normalizeDate(dateStr) < todayStr);
  const getPriorityStyle = (p?: string) =>
    p === 'high' ? { bg: 'bg-rose-500/10', text: 'text-rose-600 dark:text-rose-400', border: 'border-rose-500/25' }
      : p === 'low' ? { bg: 'bg-blue-500/10', text: 'text-blue-600 dark:text-blue-400', border: 'border-blue-500/25' }
      : { bg: 'bg-amber-500/10', text: 'text-amber-600 dark:text-amber-400', border: 'border-amber-500/25' };
  const getReadinessColor = (val: number) =>
    val >= 8 ? 'text-emerald-500 accent-emerald-500' : val >= 5 ? 'text-amber-500 accent-amber-500' : 'text-rose-500 accent-rose-500';

  const sortedProjects = [...projects].sort((a, b) => {
    if (Boolean(a.completed) !== Boolean(b.completed)) return a.completed ? 1 : -1;
    const dA = a.deadline ? normalizeDate(a.deadline) : '9999-99-99';
    const dB = b.deadline ? normalizeDate(b.deadline) : '9999-99-99';
    if (dA !== dB) return dA.localeCompare(dB);
    return a.title.localeCompare(b.title);
  });

  const upcomingTests = tests
    .filter(ex => !isGraded(ex) && !isPastDate(ex))
    .sort((a, b) => (a.date ? normalizeDate(a.date) : '9999-99-99').localeCompare(b.date ? normalizeDate(b.date) : '9999-99-99') || a.title.localeCompare(b.title));
  const pastTests = tests
    .filter(ex => isGraded(ex) || isPastDate(ex))
    .sort((a, b) => (b.date ? normalizeDate(b.date) : '').localeCompare(a.date ? normalizeDate(a.date) : '') || a.title.localeCompare(b.title));

  const renderTestCard = (test: Test, isPast: boolean) => {
    const todayMidnight = parseLocalDate(todayStr).getTime();
    const hasDate = Boolean(test.date);
    const daysLeft = hasDate
      ? Math.round((parseLocalDate(test.date!).getTime() - todayMidnight) / (1000 * 3600 * 24))
      : null;
    const memHealth = getMemoryHealth(test);
    const max = test.maxScore || 30;
    const isSimulation = test.type === 'simulation';
    const cfu = test.cfu !== undefined && test.cfu !== null ? Number(test.cfu) : 6;
    const readiness = test.readiness || 1;

    const needsReview = !isPast && test.grade === undefined && (memHealth < 60 || (daysLeft !== null && daysLeft <= 5 && readiness < 7));
    const isCritical = memHealth < 45;

    let displayGrade: string | number = '?';
    if (test.cumLaude) displayGrade = '30L';
    else if (test.grade !== undefined && test.grade !== null && !isNaN(test.grade)) displayGrade = test.grade;

    const linkedDecks = decks.filter(d => d.testId === test.id);
    const linkedDueCards = linkedDecks.reduce((acc, d) => acc + d.cards.filter(c => isCardDue(c, todayStr)).length, 0);
    const testJournalSessions = sessions
      .filter(s => s.testId === test.id && s.completed && (s.learningOutcome || s.primingQuestions))
      .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

    const syllabus = test.syllabus || [];
    const greenCount = syllabus.filter(s => s.confidence === 'green').length;
    const isSyllabusOpen = openSyllabusTestId === test.id;
    const isJournalOpen = openJournalTestId === test.id;

    return (
      <div key={test.id} className={`bg-[var(--bg-card)] p-5 rounded-2xl shadow-sm border transition-all group relative overflow-visible ${isPast ? 'border-[var(--border)]' : 'border-[var(--border)] hover:border-rose-500/30 animate-slide-up'}`}>
        {!isPast && <div className="absolute top-0 right-0 w-20 h-20 bg-gradient-to-br from-rose-500/10 to-transparent rounded-bl-full -mr-6 -mt-6 pointer-events-none"></div>}

        <div className="flex justify-between items-start mb-3 relative z-20">
          {editingItem?.id === test.id ? (
            <div className="flex flex-col gap-2 w-full mr-2 z-30 bg-[var(--bg-card)] p-2 rounded-xl shadow-xl border border-[var(--border)]">
              <h4 className="text-[10px] uppercase font-bold text-[var(--text-muted)] mb-1">{t('projects.editingTest')}</h4>
              <input autoFocus value={editingItem.title} onChange={e => setEditingItem({ ...editingItem, title: e.target.value })} className="w-full bg-[var(--bg-input)] border border-violet-500 rounded px-2 py-1 text-sm outline-none font-bold" />
              <div className="flex gap-2">
                <input value={editingItem.subject || ''} onChange={e => setEditingItem({ ...editingItem, subject: e.target.value })} className="w-1/2 bg-[var(--bg-input)] border border-[var(--border)] rounded px-2 py-1 text-xs outline-none" placeholder={t('projects.subjectPlaceholder')} />
                <div className="w-1/2 flex items-center gap-1">
                  <input type="date" value={editingItem.date} onChange={e => setEditingItem({ ...editingItem, date: e.target.value })} className="flex-1 min-w-0 bg-[var(--bg-input)] border border-[var(--border)] rounded px-2 py-1 text-xs outline-none" />
                  {editingItem.date && (
                    <button type="button" onClick={() => setEditingItem({ ...editingItem, date: '' })} className="p-1 text-[var(--text-muted)] hover:text-rose-500 rounded" title={isIt ? 'Rimuovi data (non in calendario)' : 'Clear date (remove from calendar)'}>
                      <X size={12} />
                    </button>
                  )}
                </div>
              </div>
              <div className="flex gap-2">
                <div className="flex-[2] flex items-center gap-1 bg-[var(--bg-input)] rounded px-2 py-1 border border-[var(--border)]">
                  <Award size={12} className="text-[var(--text-muted)]" />
                  <input type="text" placeholder="Grade (30L)" value={editingItem.grade ?? ''} onChange={e => setEditingItem({ ...editingItem, grade: e.target.value })} className="w-full bg-transparent text-xs outline-none" />
                  <span className="text-[9px] text-[var(--text-muted)]">/</span>
                  <input type="number" placeholder="Max" value={editingItem.maxScore ?? 30} onChange={e => setEditingItem({ ...editingItem, maxScore: e.target.value })} className="w-10 bg-transparent text-xs outline-none text-right" />
                </div>
                <div className="flex-1 flex items-center gap-1 bg-[var(--bg-input)] rounded px-2 py-1 border border-[var(--border)]">
                  <Hash size={12} className="text-[var(--text-muted)]" />
                  <input type="number" min={0} placeholder="CFU" value={editingItem.cfu ?? 6} onChange={e => setEditingItem({ ...editingItem, cfu: e.target.value })} className="w-full bg-transparent text-xs outline-none" />
                </div>
              </div>
              <div className="flex justify-end gap-2 mt-2">
                <button onClick={() => setEditingItem(null)} className="text-rose-500 hover:bg-[var(--bg-input)] p-1.5 rounded"><X size={14} /></button>
                <button onClick={handleSaveEdit} className="text-emerald-500 hover:bg-[var(--bg-input)] p-1.5 rounded"><Check size={14} /></button>
              </div>
            </div>
          ) : (
            <div className="flex-1 min-w-0">
              <h3 className="font-bold text-base text-[var(--text-main)] flex items-center gap-2 flex-wrap">
                {test.title}
                {isSimulation && <span title="AI Simulation"><Sparkles size={12} className="text-emerald-500" /></span>}
                {isGraded(test) && (
                  <span className={`text-xs px-1.5 py-0.5 rounded border font-mono ${test.cumLaude ? 'bg-yellow-500/10 text-yellow-500 border-yellow-500/30' : 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20'}`}>
                    {t('projects.grade')}: {displayGrade}{test.cumLaude ? '' : `/${max}`}
                  </span>
                )}
                <span className="text-[9px] bg-violet-500/10 text-violet-500 px-1.5 py-0.5 rounded border border-violet-500/20 font-mono font-bold">
                  {cfu === 0 ? (isIt ? 'Idoneità' : 'Pass/Fail') : `${cfu} CFU`}
                </span>
              </h3>
              <div className="flex items-center gap-2 mt-0.5">
                <p className="text-[var(--text-muted)] text-xs">{test.subject}</p>
                {isSimulation && <span className="text-[8px] uppercase tracking-wider font-bold text-emerald-500 bg-emerald-500/5 px-1 rounded border border-emerald-500/10">SIM</span>}
              </div>
            </div>
          )}

          {!editingItem && (
            <div className="flex items-center gap-2 shrink-0">
              {!isPast && (
                daysLeft !== null ? (
                  <div className={`px-2 py-1 rounded-md text-xs font-bold border flex flex-col items-center min-w-[40px] ${daysLeft < 3 ? 'bg-rose-500/10 text-rose-500 border-rose-500/20' : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border)]'}`}>
                    <span className="text-sm leading-none">{daysLeft > 0 ? daysLeft : 0}</span>
                    <span className="text-[8px] uppercase">{daysLeft > 0 ? t('common.days') : t('projects.due')}</span>
                  </div>
                ) : (
                  <div className="px-2 py-1 rounded-md text-[9px] font-mono uppercase font-bold border bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border)]" title={isIt ? 'Data non impostata (non appare nel calendario)' : 'No date set (hidden from calendar)'}>
                    {isIt ? 'Senza data' : 'No date'}
                  </div>
                )
              )}
              <button
                onClick={(e) => { e.stopPropagation(); setActiveMenu(activeMenu?.id === test.id ? null : { type: 'test', id: test.id }); }}
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-main)] rounded hover:bg-[var(--bg-input)] relative"
              >
                <MoreVertical size={16} />
                {activeMenu?.id === test.id && activeMenu.type === 'test' && (
                  <div className="absolute right-0 top-8 bg-[var(--bg-card)] border border-[var(--border)] rounded-lg shadow-xl z-50 w-36 overflow-hidden animate-fade-in">
                    <button onClick={(e) => { e.stopPropagation(); setEditingItem({ type: 'test', id: test.id, title: test.title, subject: test.subject, date: test.date || '', maxScore: test.maxScore, cfu: test.cfu, grade: test.cumLaude ? '30L' : test.grade }); setActiveMenu(null); }} className="w-full text-left px-3.5 py-2 text-xs text-[var(--text-main)] hover:bg-[var(--bg-hover)] flex items-center gap-2">
                      <Edit2 size={12} /> {t('common.edit')}
                    </button>
                    <button onClick={(e) => { e.stopPropagation(); handleDeleteTestConfirm(test); }} className="w-full text-left px-3.5 py-2 text-xs hover:bg-[var(--bg-hover)] text-rose-500 flex items-center gap-2">
                      <Trash2 size={12} /> {t('common.delete')}
                    </button>
                  </div>
                )}
              </button>
            </div>
          )}
        </div>

        {/* Linked Flashcard Decks Strip */}
        {!isSimulation && linkedDecks.length > 0 && (
          <div className="mb-3 flex flex-wrap gap-1.5">
            {linkedDecks.map(d => (
              <button
                key={d.id}
                onClick={() => navigate('/cards', { state: { openDeckId: d.id } })}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-violet-500/10 hover:bg-violet-500/20 border border-violet-500/25 text-[11px] text-violet-700 dark:text-violet-300 font-medium transition-colors"
              >
                <BookOpen size={11} />
                <span className="truncate max-w-[140px]">{d.title}</span>
                <span className="text-[10px] font-mono text-emerald-400">({d.cards.filter(c => isCardDue(c, todayStr)).length})</span>
              </button>
            ))}
          </div>
        )}

        {/* Grade Input */}
        {gradingTestId === test.id ? (
          <div className="mb-3 animate-fade-in bg-[var(--bg-input)] p-3 rounded-xl border border-violet-500/30">
            <label className="text-[10px] text-[var(--text-muted)] uppercase font-bold block mb-1">{t('projects.enterGrade')} (Max: {max} / 30L)</label>
            <div className="flex gap-2">
              <input type="text" autoFocus value={gradeInput} onChange={e => setGradeInput(e.target.value)} placeholder="e.g. 28 or 30L" className="w-full bg-[var(--bg-main)] border border-[var(--border)] rounded px-2 py-1 text-sm outline-none focus:border-violet-500" />
              <button onClick={() => handleGradeSubmit(max)} className="bg-emerald-600 text-white px-3 rounded text-xs font-bold hover:bg-emerald-700">{t('common.save')}</button>
              <button onClick={() => setGradingTestId(null)} className="text-[var(--text-muted)] hover:text-[var(--text-main)] px-2"><X size={14} /></button>
            </div>
          </div>
        ) : (!isGraded(test)) && (
          <button onClick={() => { setGradingTestId(test.id); setGradeInput(''); }} className="w-full mb-3 py-2 rounded-lg bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 hover:bg-emerald-500/20 flex items-center justify-center gap-2 text-xs font-bold transition-all">
            <GraduationCap size={14} /> {t('projects.insertGrade')}
          </button>
        )}

        {/* Readiness, Memory Health & Quick Actions */}
        {!isGraded(test) && !isPast && (
          <div className="space-y-3">
            <div className="p-2 bg-[var(--bg-input)] rounded-lg border border-[var(--border)]">
              <div className="flex justify-between items-center mb-1.5">
                <span className="text-[10px] text-[var(--text-muted)] uppercase font-bold flex items-center gap-1"><Target size={10} /> {t('projects.readiness')}</span>
                <span className={`text-[10px] font-bold ${getReadinessColor(readiness)}`}>{readiness}/10</span>
              </div>
              <input type="range" min="1" max="10" value={readiness} onChange={(e) => updateTest(test.id, { readiness: parseInt(e.target.value) })} className={`w-full h-1.5 bg-[var(--bg-main)] rounded-full appearance-none cursor-pointer ${getReadinessColor(readiness)}`} />
            </div>

            <div>
              <div className="flex justify-between text-[10px] text-[var(--text-muted)] uppercase tracking-wider font-bold mb-1">
                <span className="flex items-center gap-1">
                  <Activity size={10} /> {t('projects.memoryStrength')}
                  {isCritical && <AlertTriangle size={10} className="text-amber-500 animate-pulse" />}
                </span>
                <span className={isCritical ? 'text-amber-500' : ''}>{memHealth}%</span>
              </div>
              <div className="w-full bg-[var(--bg-input)] h-1.5 rounded-full overflow-hidden">
                <div className={`h-full rounded-full transition-all duration-700 ${memHealth > 70 ? 'bg-emerald-500' : memHealth > 40 ? 'bg-amber-500' : 'bg-rose-500'}`} style={{ width: `${memHealth}%` }}></div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => startTestSession(test)}
                className={`text-xs font-bold py-2 rounded-lg transition-all flex items-center justify-center gap-1.5 border ${
                  needsReview
                    ? 'bg-amber-500 text-black border-amber-600 hover:bg-amber-400'
                    : 'bg-[var(--bg-input)] text-[var(--text-main)] border-[var(--border)] hover:bg-violet-500 hover:text-white'
                }`}
              >
                {needsReview ? <><Zap size={13} fill="currentColor" /> {t('projects.revisionNeeded')}</> : <><Play size={12} fill="currentColor" /> Focus</>}
              </button>
              <button
                onClick={() => navigate('/cards', { state: { testId: test.id, testTitle: test.title, openOral: true } })}
                className="text-xs font-bold py-2 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 text-violet-700 dark:text-violet-300 border border-violet-500/30 flex items-center justify-center gap-1.5 transition-colors"
              >
                🎙️ {isIt ? 'Orale AI' : 'Oral AI'}
              </button>
            </div>
          </div>
        )}

        {/* Syllabus & Session Journal Quick Toggles (Real Exams) */}
        {!isSimulation && (
          <div className="mt-3 pt-2.5 border-t border-[var(--border)] flex flex-wrap items-center gap-2">
            <button
              onClick={() => setOpenSyllabusTestId(isSyllabusOpen ? null : test.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1.5 border transition-colors ${
                isSyllabusOpen ? 'bg-violet-500/20 text-violet-700 dark:text-violet-300 border-violet-500/40' : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border)] hover:text-[var(--text-main)]'
              }`}
            >
              <ListChecks size={12} />
              Syllabus {syllabus.length > 0 ? `(${greenCount}/${syllabus.length})` : ''}
            </button>

            <button
              onClick={() => setOpenJournalTestId(isJournalOpen ? null : test.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1.5 border transition-colors ${
                isJournalOpen ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40' : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border)] hover:text-[var(--text-main)]'
              }`}
            >
              <NotebookPen size={12} />
              {isIt ? 'Diario' : 'Journal'} ({testJournalSessions.length})
            </button>

            {linkedDueCards > 0 && (
              <span className="ml-auto text-[10px] font-mono text-emerald-400">🃏 {linkedDueCards} {isIt ? 'oggi' : 'due'}</span>
            )}
          </div>
        )}

        {/* Expandable Syllabus & Retrospective Planner Drawer */}
        {isSyllabusOpen && !isSimulation && (
          <div className="mt-3 p-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border)] space-y-3 animate-fade-in">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] font-mono uppercase tracking-wider font-bold text-[var(--text-muted)]">
                {isIt ? 'Checklist Capitoli (Rosso/Giallo/Verde)' : 'Syllabus Checklist (Red/Amber/Green)'}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={extractingSyllabusFor === test.id}
                  onClick={() => { syllabusUploadTargetRef.current = test; syllabusPdfRef.current?.click(); }}
                  className="px-2 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border)] hover:border-violet-500/40 text-[10px] font-bold text-[var(--text-main)] flex items-center gap-1"
                >
                  {extractingSyllabusFor === test.id ? <Loader2 size={11} className="animate-spin" /> : <Upload size={11} />}
                  PDF
                </button>
                <button
                  type="button"
                  disabled={extractingSyllabusFor === test.id}
                  onClick={() => handleExtractSyllabusFromAI(test)}
                  className="px-2 py-1 rounded-lg bg-violet-500/15 border border-violet-500/30 text-[10px] font-bold text-violet-700 dark:text-violet-300 flex items-center gap-1"
                >
                  <Sparkles size={11} /> AI
                </button>
              </div>
            </div>

            {syllabus.length > 0 && (
              <div className="space-y-1.5 max-h-44 overflow-y-auto custom-scrollbar">
                {syllabus.map(tp => {
                  const dotCls = tp.confidence === 'green' ? 'bg-emerald-500' : tp.confidence === 'amber' ? 'bg-amber-400' : 'bg-rose-500';
                  return (
                    <div key={tp.id} className="flex items-start gap-2 px-2 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border)] text-xs">
                      <button
                        type="button"
                        onClick={() => cycleTopicConfidence(test, tp.id)}
                        className={`w-3 h-3 mt-0.5 rounded-full shrink-0 ${dotCls} hover:scale-125 transition-transform`}
                        title={isIt ? 'Tocca per cambiare stato (Rosso → Giallo → Verde)' : 'Tap to cycle status (Red → Amber → Green)'}
                      />
                      <div className="flex-1 min-w-0">
                        <div className={`truncate ${tp.confidence === 'green' ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-main)]'}`}>{tp.title}</div>
                        {tp.notes && (
                          <div className="text-[10px] text-[var(--text-muted)] leading-snug mt-0.5 line-clamp-2">{tp.notes}</div>
                        )}
                      </div>
                      <button type="button" onClick={() => removeSyllabusTopic(test, tp.id)} className="text-[var(--text-muted)] hover:text-rose-400 shrink-0"><X size={12} /></button>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <input
                value={newTopicTitle}
                onChange={e => setNewTopicTitle(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addSyllabusTopic(test); } }}
                placeholder={isIt ? 'Aggiungi capitolo / argomento...' : 'Add chapter / topic...'}
                className="flex-1 bg-[var(--bg-card)] border border-[var(--border)] rounded-lg px-2.5 py-1.5 text-xs outline-none focus:border-violet-500"
              />
              <button type="button" onClick={() => addSyllabusTopic(test)} className="p-1.5 rounded-lg bg-violet-600 text-white"><Plus size={14} /></button>
            </div>

            {!isPast && syllabus.some(s => s.confidence !== 'green') && (
              <button
                type="button"
                disabled={planningRetroFor === test.id}
                onClick={() => handleGenerateRetrospectivePlan(test)}
                className="w-full py-2 rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
              >
                {planningRetroFor === test.id ? <Loader2 size={13} className="animate-spin" /> : <CalendarRange size={13} />}
                {isIt ? 'Genera Piano Automatico a Ritroso (AI)' : 'Auto-Generate Backward Study Plan (AI)'}
              </button>
            )}
          </div>
        )}

        {/* Expandable Session Journal Drawer */}
        {isJournalOpen && !isSimulation && (
          <div className="mt-3 p-3 rounded-xl bg-[var(--bg-input)] border border-[var(--border)] space-y-2.5 max-h-56 overflow-y-auto custom-scrollbar animate-fade-in">
            {testJournalSessions.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] italic text-center py-2">
                {isIt ? 'Nessun output Feynman/Blurting registrato per questo esame.' : 'No Feynman/Blurting notes logged for this exam yet.'}
              </p>
            ) : (
              testJournalSessions.map(s => (
                <div key={s.id} className="p-2.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border)] space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-mono text-[var(--text-muted)]">
                    <span>{s.date} · {s.preSession?.method || 'Focus'} · {s.durationMinutes}m</span>
                    {s.postSession?.certainty && <span className="text-violet-400 font-bold">{s.postSession.certainty}</span>}
                  </div>
                  {s.primingQuestions && (
                    <div className="text-[11px] text-blue-400/90 whitespace-pre-wrap"><strong className="font-mono">Priming:</strong> {s.primingQuestions}</div>
                  )}
                  {s.learningOutcome && (
                    <div className="text-xs text-[var(--text-main)] whitespace-pre-wrap leading-relaxed">{s.learningOutcome}</div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        <div className="mt-3 pt-2.5 border-t border-[var(--border)] flex items-center justify-between text-[10px] text-[var(--text-muted)]">
          <span className="flex items-center gap-1">
            <Clock size={10} /> {test.date || (isIt ? 'Data da definire' : 'Date TBD')}
          </span>
          {isPast && !isGraded(test) && <span className="text-amber-500 font-bold">{t('projects.missingGrade')}</span>}
        </div>
      </div>
    );
  };

  return (
    <div className="px-4 pt-3 pb-10 sm:p-6 md:p-8 max-w-[1600px] mx-auto min-h-[calc(100dvh-5rem)] md:min-h-screen animate-fade-in">
      <input ref={syllabusPdfRef} type="file" accept=".pdf,image/*" onChange={handleSyllabusPdfSelected} className="hidden" />

      <PageHeader title={t('projects.title')} icon={Layers} subtitle={t('projects.subtitle')} />

      <div className="grid xl:grid-cols-12 gap-6 sm:gap-8 mb-8 sm:mb-12">
        {/* LEFT COLUMN: EXAMS */}
        <section className="xl:col-span-4 flex flex-col gap-6">
          <div>
            <div className="flex items-center justify-between sticky top-0 bg-[var(--bg-main)] z-10 py-2 mb-2">
              <div className="flex items-center gap-2">
                <Calendar size={18} className="text-rose-500" />
                <h2 className="text-lg font-bold text-[var(--text-main)]">{t('projects.tests')}</h2>
              </div>
              <button onClick={() => setIsAddingTest(!isAddingTest)} className="p-1.5 hover:bg-[var(--bg-card)] rounded-lg text-[var(--text-main)] border border-transparent hover:border-[var(--border)] transition-all">
                <Plus size={16} className={isAddingTest ? 'rotate-45 transition-transform' : 'transition-transform'} />
              </button>
            </div>

            {isAddingTest && (
              <form onSubmit={handleAddTest} className="mb-4 bg-[var(--bg-card)] p-4 rounded-2xl border border-[var(--border)] animate-fade-in">
                <div className="flex justify-between items-center mb-3">
                  <h3 className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider">{t('projects.newTest')}</h3>
                  <button type="button" onClick={() => setIsAddingTest(false)}><X size={14} className="text-[var(--text-muted)]" /></button>
                </div>
                <div className="space-y-3">
                  <input autoFocus placeholder={t('projects.titlePlaceholder')} value={newTest.title} onChange={e => setNewTest({ ...newTest, title: e.target.value })} className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded px-3 py-2 text-sm outline-none focus:border-rose-500" required />
                  <input placeholder={t('projects.subjectPlaceholder')} value={newTest.subject} onChange={e => setNewTest({ ...newTest, subject: e.target.value })} className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded px-3 py-2 text-sm outline-none focus:border-rose-500" />
                  <div>
                    <label className="text-[9px] uppercase font-bold text-[var(--text-muted)] pl-1 mb-1 block">
                      {isIt ? 'Data esame (opzionale — se vuota non va in calendario)' : 'Exam date (optional — omitted from calendar if empty)'}
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input type="date" value={newTest.date} onChange={e => setNewTest({ ...newTest, date: e.target.value })} className="flex-1 bg-[var(--bg-input)] border border-[var(--border)] rounded px-3 py-2 text-sm outline-none focus:border-rose-500" />
                      {newTest.date && (
                        <button type="button" onClick={() => setNewTest({ ...newTest, date: '' })} className="p-2 text-[var(--text-muted)] hover:text-rose-500 rounded bg-[var(--bg-input)] border border-[var(--border)]" title={isIt ? 'Rimuovi data' : 'Clear date'}>
                          <X size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <div className="flex-1">
                      <label className="text-[9px] uppercase font-bold text-[var(--text-muted)] pl-1 mb-1 block">{t('projects.maxScore')}</label>
                      <input type="number" min={1} placeholder="30" value={newTest.maxScore} onChange={e => setNewTest({ ...newTest, maxScore: e.target.value })} className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded px-3 py-2 text-sm outline-none focus:border-rose-500" />
                    </div>
                    <div className="flex-1">
                      <label className="text-[9px] uppercase font-bold text-[var(--text-muted)] pl-1 mb-1 block">{t('projects.cfu')} (0={isIt ? 'Idoneità' : 'P/F'})</label>
                      <input type="number" min={0} placeholder="6" value={newTest.cfu} onChange={e => setNewTest({ ...newTest, cfu: e.target.value })} className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded px-3 py-2 text-sm outline-none focus:border-rose-500" />
                    </div>
                  </div>
                  <div>
                    <label className="text-[9px] uppercase font-bold text-[var(--text-muted)] pl-1 mb-1 block">{t('projects.optionalGrade')}</label>
                    <input type="text" placeholder="e.g. 28 or 30L" value={newTest.grade} onChange={e => setNewTest({ ...newTest, grade: e.target.value })} className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded px-3 py-2 text-sm outline-none focus:border-rose-500" />
                  </div>
                  <button type="submit" className="w-full bg-rose-500 text-white py-2 rounded-lg text-sm font-bold hover:bg-rose-600 transition-colors">{t('projects.addTest')}</button>
                </div>
              </form>
            )}

            <div className="grid gap-4">
              {upcomingTests.length === 0 ? (
                pastTests.length === 0 ? (
                  <div className="p-8 border border-dashed border-[var(--border)] rounded-2xl text-center text-[var(--text-muted)] flex flex-col items-center gap-2">
                    <Calendar size={24} className="opacity-20" />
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

        {/* RIGHT COLUMN: PROJECTS */}
        <section className="xl:col-span-8">
          <div className="flex items-center justify-between sticky top-0 bg-[var(--bg-main)] z-10 py-2 mb-2">
            <div className="flex items-center gap-2">
              <FolderKanban size={18} className="text-violet-500" />
              <h2 className="text-lg font-bold text-[var(--text-main)]">{t('projects.activeProjects')}</h2>
            </div>
            <button onClick={() => setIsAddingProject(!isAddingProject)} className="p-1.5 hover:bg-[var(--bg-card)] rounded-lg text-[var(--text-main)] border border-transparent hover:border-[var(--border)] transition-all">
              <Plus size={16} className={isAddingProject ? 'rotate-45 transition-transform' : 'transition-transform'} />
            </button>
          </div>

          {isAddingProject && (
            <form onSubmit={handleAddProject} className="mb-4 bg-[var(--bg-card)] p-4 rounded-2xl border border-[var(--border)] animate-fade-in">
              <div className="flex justify-between items-center mb-3">
                <h3 className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider">{t('projects.newProject')}</h3>
                <button type="button" onClick={() => setIsAddingProject(false)}><X size={14} className="text-[var(--text-muted)]" /></button>
              </div>
              <div className="space-y-3">
                <input autoFocus placeholder={t('projects.titlePlaceholder')} value={newProject.title} onChange={e => setNewProject({ ...newProject, title: e.target.value })} className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded px-3 py-2 text-sm outline-none focus:border-violet-500" required />
                <div>
                  <label className="text-[9px] uppercase font-bold text-[var(--text-muted)] pl-1 mb-1 block">
                    {isIt ? 'Scadenza (opzionale — se vuota non va in calendario)' : 'Deadline (optional — omitted from calendar if empty)'}
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input type="date" value={newProject.deadline} onChange={e => setNewProject({ ...newProject, deadline: e.target.value })} className="flex-1 bg-[var(--bg-input)] border border-[var(--border)] rounded px-3 py-2 text-sm outline-none focus:border-violet-500" />
                    {newProject.deadline && (
                      <button type="button" onClick={() => setNewProject({ ...newProject, deadline: '' })} className="p-2 text-[var(--text-muted)] hover:text-rose-500 rounded bg-[var(--bg-input)] border border-[var(--border)]" title={isIt ? 'Rimuovi scadenza' : 'Clear deadline'}>
                        <X size={14} />
                      </button>
                    )}
                  </div>
                </div>
                <button type="submit" className="w-full bg-violet-500 text-white py-2 rounded-lg text-sm font-bold hover:bg-violet-600 transition-colors">{t('projects.createProject')}</button>
              </div>
            </form>
          )}

          <div className="grid gap-6">
            {sortedProjects.length === 0 ? (
              <div className="p-12 border border-dashed border-[var(--border)] rounded-2xl text-center text-[var(--text-muted)] flex flex-col items-center gap-2">
                <FolderKanban size={24} className="opacity-20" />
                <p className="text-sm">{t('projects.noProjects')}</p>
              </div>
            ) : sortedProjects.map(project => {
              const projectTasks = tasks
                .filter(tk => tk.projectId === project.id)
                .sort((a, b) => {
                  if (a.completed !== b.completed) return a.completed ? 1 : -1;
                  const dA = a.date && a.date !== 'null' ? normalizeDate(a.date) : '9999-99-99';
                  const dB = b.date && b.date !== 'null' ? normalizeDate(b.date) : '9999-99-99';
                  if (dA !== dB) return dA.localeCompare(dB);
                  return (a.order || 0) - (b.order || 0);
                });
              const completedTasks = projectTasks.filter(tk => tk.completed).length;
              const progress = projectTasks.length > 0 ? Math.round((completedTasks / projectTasks.length) * 100) : 0;
              const isPast = isOverdueDate(project.deadline) && !project.completed;

              return (
                <div key={project.id} className={`bg-[var(--bg-card)] rounded-2xl border transition-all ${project.completed ? 'border-[var(--border)] opacity-60' : 'border-[var(--border)] shadow-sm hover:border-violet-500/30'}`}>
                  <div className="p-5 border-b border-[var(--border)] flex justify-between items-start gap-2">
                    {editingItem?.id === project.id && editingItem.type === 'project' ? (
                      <div className="flex flex-col gap-2 w-full mr-4">
                        <input autoFocus value={editingItem.title} onChange={e => setEditingItem({ ...editingItem, title: e.target.value })} className="w-full bg-[var(--bg-input)] border border-violet-500 rounded px-2 py-1 text-sm outline-none font-bold" />
                        <div className="flex items-center gap-1.5">
                          <input type="date" value={editingItem.date} onChange={e => setEditingItem({ ...editingItem, date: e.target.value })} className="flex-1 bg-[var(--bg-input)] border border-[var(--border)] rounded px-2 py-1 text-xs outline-none" />
                          {editingItem.date && (
                            <button type="button" onClick={() => setEditingItem({ ...editingItem, date: '' })} className="p-1 text-[var(--text-muted)] hover:text-rose-500 rounded" title={isIt ? 'Rimuovi scadenza' : 'Clear deadline'}>
                              <X size={12} />
                            </button>
                          )}
                        </div>
                        <div className="flex justify-end gap-2">
                          <button onClick={() => setEditingItem(null)} className="text-rose-500 hover:bg-[var(--bg-input)] p-1.5 rounded"><X size={14} /></button>
                          <button onClick={handleSaveEdit} className="text-emerald-500 hover:bg-[var(--bg-input)] p-1.5 rounded"><Check size={14} /></button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex-1 min-w-0">
                          <h3 className={`font-bold text-lg flex items-center gap-2 flex-wrap ${project.completed ? 'text-[var(--text-muted)] line-through decoration-2' : 'text-[var(--text-main)]'}`}>
                            {project.title}
                            {isPast && <span className="text-[10px] font-mono bg-rose-500/15 text-rose-400 px-2 py-0.5 rounded-full">OVERDUE</span>}
                          </h3>
                          <div className="flex items-center gap-3 text-xs text-[var(--text-muted)] mt-1 font-mono">
                            <span>{project.deadline ? `${t('projects.due')}: ${project.deadline}` : (isIt ? 'Nessuna scadenza' : 'No deadline')}</span>
                            <span>•</span>
                            <span>{completedTasks}/{projectTasks.length} ({progress}%)</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => { setExpandedNotesId(expandedNotesId === project.id ? null : project.id); setNotesInput(project.description || ''); setEditingNotesId(null); }}
                            className={`p-1.5 rounded-lg transition-colors ${expandedNotesId === project.id ? 'bg-violet-500/15 text-violet-400' : 'text-[var(--text-muted)] hover:bg-[var(--bg-input)]'}`}
                            title={t('projects.notes')}
                          >
                            <FileText size={15} />
                          </button>
                          <button
                            onClick={() => setInlineDiagramId(inlineDiagramId === project.id ? null : project.id)}
                            className={`p-1.5 rounded-lg transition-colors ${inlineDiagramId === project.id ? 'bg-violet-500/15 text-violet-400' : 'text-[var(--text-muted)] hover:bg-[var(--bg-input)]'}`}
                            title={t('projects.structureView')}
                          >
                            <Network size={15} />
                          </button>
                          <button
                            onClick={(e) => { e.stopPropagation(); setActiveMenu(activeMenu?.id === project.id ? null : { type: 'project', id: project.id }); }}
                            className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-main)] rounded-lg hover:bg-[var(--bg-input)] relative"
                          >
                            <MoreVertical size={16} />
                            {activeMenu?.id === project.id && activeMenu.type === 'project' && (
                              <div className="absolute right-0 top-9 bg-[var(--bg-card)] border border-[var(--border)] rounded-xl shadow-2xl z-50 w-44 overflow-hidden animate-fade-in">
                                <button onClick={(e) => { e.stopPropagation(); setEditingItem({ type: 'project', id: project.id, title: project.title, date: project.deadline || '' }); setActiveMenu(null); }} className="w-full text-left px-4 py-2.5 text-xs text-[var(--text-main)] hover:bg-[var(--bg-hover)] flex items-center gap-2">
                                  <Edit2 size={12} /> {t('common.edit')}
                                </button>
                                <button onClick={(e) => { e.stopPropagation(); updateProject(project.id, { completed: !project.completed }); setActiveMenu(null); }} className="w-full text-left px-4 py-2.5 text-xs text-[var(--text-main)] hover:bg-[var(--bg-hover)] flex items-center gap-2">
                                  <CheckCircle2 size={12} /> {project.completed ? (isIt ? 'Riapri' : 'Reopen') : (isIt ? 'Segna Completato' : 'Mark Complete')}
                                </button>
                                <div className="h-px bg-[var(--border)] mx-2 my-1" />
                                <button onClick={(e) => { e.stopPropagation(); handleDeleteProjectConfirm(project); }} className="w-full text-left px-4 py-2.5 text-xs hover:bg-[var(--bg-hover)] text-rose-500 flex items-center gap-2">
                                  <Trash2 size={12} /> {t('common.delete')}
                                </button>
                              </div>
                            )}
                          </button>
                        </div>
                      </>
                    )}
                  </div>

                  <div className="w-full h-1 bg-[var(--bg-input)]">
                    <div className="h-full bg-violet-500 transition-all duration-500" style={{ width: `${progress}%` }}></div>
                  </div>

                  {/* Notes Section (with RichText Markdown Preview) */}
                  {expandedNotesId === project.id && (
                    <div className="p-4 bg-[var(--bg-input)] border-b border-[var(--border)] animate-fade-in space-y-2">
                      {editingNotesId === project.id || !project.description ? (
                        <>
                          <textarea
                            value={notesInput}
                            onChange={(e) => setNotesInput(e.target.value)}
                            placeholder={isIt ? 'Note progetto (supporta Markdown e LaTeX)...' : 'Project notes (supports Markdown & LaTeX)...'}
                            className="w-full bg-[var(--bg-card)] border border-[var(--border)] rounded-lg p-3 text-sm text-[var(--text-main)] focus:outline-none focus:border-violet-500 min-h-[100px]"
                          />
                          <div className="flex justify-end gap-2">
                            {project.description && (
                              <button onClick={() => setEditingNotesId(null)} className="text-xs px-3 py-1.5 rounded text-[var(--text-muted)]">{t('common.cancel')}</button>
                            )}
                            <button onClick={() => saveNotes(project.id)} className="text-xs bg-violet-600 text-white px-3 py-1.5 rounded-lg font-bold hover:bg-violet-500">{t('projects.saveNotes')}</button>
                          </div>
                        </>
                      ) : (
                        <div>
                          <RichText content={project.description} />
                          <div className="flex justify-end mt-2">
                            <button onClick={() => { setNotesInput(project.description || ''); setEditingNotesId(project.id); }} className="text-xs text-violet-400 hover:underline flex items-center gap-1">
                              <Edit2 size={11} /> {t('common.edit')}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Lazy-loaded Diagram Section */}
                  {inlineDiagramId === project.id && (
                    <div className="p-4 border-b border-[var(--border)] bg-[var(--bg-main)]/50 animate-fade-in">
                      <Suspense fallback={<div className="py-8 text-center text-xs text-[var(--text-muted)]"><Loader2 className="animate-spin inline mr-2" size={14} />Rendering diagram...</div>}>
                        <MermaidDiagram code={generateDiagramCode(project, projectTasks)} onClick={() => {}} className="my-0 bg-transparent border-0" />
                      </Suspense>
                    </div>
                  )}

                  {/* Project Tasks (Day, Priority & optional Subject editable!) */}
                  <div className="p-2 space-y-1">
                    {projectTasks.map(task => {
                      const pStyle = getPriorityStyle(task.priority);
                      const taskDate = task.date && task.date !== 'null' ? normalizeDate(task.date) : '';
                      const isTaskOverdue = !task.completed && Boolean(taskDate) && taskDate < todayStr;
                      const isTaskToday = !task.completed && taskDate === todayStr;
                      const linkedExam = task.testId ? realTests.find(ex => ex.id === task.testId) : undefined;
                      const isLegacyLinkedExam = Boolean(linkedExam && !activeTestIds.has(linkedExam.id));

                      return (
                        <div key={task.id} className="group flex flex-wrap sm:flex-nowrap items-center gap-2 p-2 rounded-lg hover:bg-[var(--bg-input)] transition-colors text-sm">
                          <div className="flex items-start sm:items-center gap-2.5 flex-1 min-w-[160px]">
                            <button onClick={() => toggleTaskComplete(task.id)} className="text-[var(--text-muted)] hover:text-emerald-500 shrink-0 mt-0.5 sm:mt-0">
                              {task.completed ? <CheckCircle2 size={18} className="text-emerald-500" /> : <Circle size={18} />}
                            </button>
                            <div className="flex-1 min-w-0">
                              <span className={`block break-words sm:truncate ${task.completed ? 'text-[var(--text-muted)] line-through' : 'text-[var(--text-main)]'}`}>
                                {task.title}
                              </span>
                              {(activeTests.length > 0 || linkedExam) && (linkedExam || !task.completed) && (
                                <div className="mt-0.5">
                                  <div className="relative inline-flex items-center">
                                    <GraduationCap
                                      size={10}
                                      className={`pointer-events-none absolute left-1.5 ${linkedExam ? 'text-rose-500' : 'text-[var(--text-muted)]'}`}
                                    />
                                    <select
                                      value={task.testId || ''}
                                      onChange={(e) => updateProjectTaskSubject(task.id, e.target.value)}
                                      onClick={(e) => e.stopPropagation()}
                                      aria-label={isIt ? 'Materia associata' : 'Linked subject'}
                                      title={isIt ? 'Associa o cambia materia/esame' : 'Assign or change subject/exam'}
                                      className={`appearance-none cursor-pointer text-[10px] pl-5 pr-4 py-0.5 rounded-md outline-none max-w-[175px] truncate transition-colors ${
                                        linkedExam
                                          ? 'font-medium bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/25 hover:bg-rose-500/20'
                                          : 'border border-dashed border-[var(--border)] text-[var(--text-muted)] hover:text-rose-500 hover:border-rose-500/40 bg-transparent hover:bg-rose-500/5 opacity-70 md:opacity-50 md:group-hover:opacity-100 md:group-focus-within:opacity-100'
                                      }`}
                                    >
                                      <option value="">
                                        {linkedExam
                                          ? (isIt ? '— Nessuna materia' : '— No subject')
                                          : (isIt ? '+ Materia' : '+ Subject')}
                                      </option>
                                      {isLegacyLinkedExam && linkedExam && (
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
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 pl-7 sm:pl-0 shrink-0">
                            {!task.completed ? (
                              <>
                                <input
                                  type="date"
                                  value={taskDate}
                                  onChange={(e) => {
                                    if (e.target.value) updateTaskDate(task.id, e.target.value);
                                  }}
                                  onClick={(e) => e.stopPropagation()}
                                  title={isIt ? 'Giorno pianificato' : 'Scheduled day'}
                                  className={`text-[10px] font-mono rounded-md px-1.5 py-0.5 border outline-none focus:border-violet-500 max-w-[122px] transition-colors ${
                                    isTaskOverdue
                                      ? 'bg-amber-500/10 border-amber-500/35 text-amber-600 dark:text-amber-400 font-semibold'
                                      : isTaskToday
                                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400 font-semibold'
                                        : 'bg-[var(--bg-input)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                                  }`}
                                />
                                <button
                                  type="button"
                                  onClick={() => cycleTaskPriority(task)}
                                  title={isIt ? 'Clicca per cambiare priorità' : 'Click to cycle priority'}
                                  className={`text-[9px] px-1.5 py-0.5 rounded border uppercase font-bold cursor-pointer transition-colors ${pStyle.bg} ${pStyle.text} ${pStyle.border}`}
                                >
                                  {t(`tasks.priority.${task.priority || 'medium'}`)}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => navigate('/session', { state: { taskId: task.id, taskTitle: task.title, testId: task.testId } })}
                                  className="p-1 text-violet-500 hover:bg-violet-500/10 rounded opacity-100 md:opacity-60 md:group-hover:opacity-100 md:group-focus-within:opacity-100 transition-opacity"
                                  title={isIt ? 'Avvia Focus' : 'Start Focus'}
                                >
                                  <Play size={13} />
                                </button>
                              </>
                            ) : (
                              taskDate && (
                                <span className="text-[10px] font-mono text-[var(--text-muted)] opacity-75">{taskDate}</span>
                              )
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteProjectTaskWithUndo(task)}
                              className="p-1 text-rose-500 hover:bg-rose-500/10 rounded opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 transition-opacity"
                              title={t('common.delete')}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      );
                    })}

                    {!project.completed && (
                      newTaskInput?.projectId === project.id ? (
                        <form
                          onSubmit={(e) => handleQuickTaskAdd(e, project.id)}
                          className="p-2.5 mt-1.5 rounded-xl bg-[var(--bg-input)] border border-violet-500/40 space-y-2 animate-fade-in"
                        >
                          <div className="flex items-center gap-2">
                            <Plus size={16} className="text-violet-500 shrink-0" />
                            <input
                              autoFocus
                              value={newTaskInput.title}
                              onChange={e => setNewTaskInput({ ...newTaskInput, title: e.target.value })}
                              onKeyDown={e => { if (e.key === 'Escape') setNewTaskInput(null); }}
                              placeholder={t('projects.addTask')}
                              className="flex-1 min-w-0 bg-transparent border-none outline-none text-sm text-[var(--text-main)] placeholder-[var(--text-muted)]"
                            />
                            <button
                              type="submit"
                              disabled={!newTaskInput.title.trim()}
                              className="px-2 py-1 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1 shrink-0"
                            >
                              <Check size={12} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setNewTaskInput(null)}
                              className="p-1 rounded-lg text-[var(--text-muted)] hover:text-rose-500 hover:bg-[var(--bg-card)] shrink-0"
                              title={t('common.cancel')}
                            >
                              <X size={13} />
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[var(--border)]/60">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setNewTaskInput({ ...newTaskInput, date: todayStr })}
                                className={`text-[10px] font-mono px-2 py-0.5 rounded border transition-colors ${
                                  newTaskInput.date === todayStr
                                    ? 'bg-violet-500/15 text-violet-500 border-violet-500/40 font-bold'
                                    : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border)]'
                                }`}
                              >
                                {t('tasks.today')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setNewTaskInput({ ...newTaskInput, date: tomorrowStr })}
                                className={`text-[10px] font-mono px-2 py-0.5 rounded border transition-colors ${
                                  newTaskInput.date === tomorrowStr
                                    ? 'bg-violet-500/15 text-violet-500 border-violet-500/40 font-bold'
                                    : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border)]'
                                }`}
                              >
                                {t('tasks.tomorrow')}
                              </button>
                              <input
                                type="date"
                                value={newTaskInput.date}
                                onChange={e => e.target.value && setNewTaskInput({ ...newTaskInput, date: e.target.value })}
                                className="text-[10px] font-mono bg-[var(--bg-card)] border border-[var(--border)] rounded-md px-1.5 py-0.5 text-[var(--text-main)] focus:border-violet-500 outline-none max-w-[125px]"
                              />
                              {activeTests.length > 0 && (
                                <select
                                  value={newTaskInput.testId}
                                  onChange={e => setNewTaskInput({ ...newTaskInput, testId: e.target.value })}
                                  className="text-[10px] bg-[var(--bg-card)] border border-[var(--border)] rounded-md px-1.5 py-0.5 text-[var(--text-muted)] focus:border-violet-500 outline-none max-w-[135px]"
                                >
                                  <option value="">🎓 {isIt ? 'Materia...' : 'Subject...'}</option>
                                  {activeTests.map(ex => (
                                    <option key={ex.id} value={ex.id}>{formatExamLabel(ex)}</option>
                                  ))}
                                </select>
                              )}
                            </div>

                            <div className="flex items-center gap-1 bg-[var(--bg-card)] p-0.5 rounded-lg border border-[var(--border)]">
                              {(['low', 'medium', 'high'] as const).map(p => {
                                const style = getPriorityStyle(p);
                                const active = newTaskInput.priority === p;
                                return (
                                  <button
                                    key={p}
                                    type="button"
                                    onClick={() => setNewTaskInput({ ...newTaskInput, priority: p })}
                                    className={`text-[9px] px-2 py-0.5 rounded uppercase font-bold transition-all ${
                                      active
                                        ? `${style.bg} ${style.text} border ${style.border}`
                                        : 'text-[var(--text-muted)] hover:text-[var(--text-main)] border border-transparent'
                                    }`}
                                  >
                                    {t(`tasks.priority.${p}`)}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setNewTaskInput({ projectId: project.id, title: '', date: todayStr, priority: 'medium', testId: '' })}
                          className="w-full flex items-center gap-2 p-2 mt-1 rounded-lg hover:bg-[var(--bg-input)] transition-colors group text-left"
                        >
                          <Plus size={18} className="text-[var(--text-muted)] group-hover:text-violet-500 shrink-0" />
                          <span className="text-sm text-[var(--text-muted)] flex-1">{t('projects.addTask')}</span>
                        </button>
                      )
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
