import React, { useState, useMemo, useEffect } from 'react';
import { useStudy, getLocalDate } from '../context/StudyContext';
import { useAuth } from '../context/AuthContext';
import { getAccentPalette } from '../utils/themeConfig';
import { addDaysToLocalDate, parseLocalDate } from '../utils/dateUtils';
import { aggregateDailyStudyActivity, DailyStudyActivity } from '../utils/studyActivity';
import { isCardDue, computeTrueRetention } from '../utils/sm2';
import { SavedHypotheticalExam } from '../types';
import {
  Tooltip, ResponsiveContainer, Radar, RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis,
  BarChart, Bar, XAxis, YAxis, CartesianGrid
} from 'recharts';
import {
  Target, Clock, Zap, Award, Activity, Battery, Brain, Moon, Sun, Lock, X, Hexagon,
  GraduationCap, Dna, Microscope, BookOpen, Timer, Repeat, Layers, AlertTriangle, Flame,
  TrendingUp, Calendar, BarChart3, Calculator, Plus, Trash2, RotateCcw, Gauge, Sparkles
} from 'lucide-react';
import PageHeader from '../components/PageHeader';

const Stats = () => {
  const { stats, t, getAllBadges, triggerEasterEgg, sessions, tests, decks, tasks, calibrationLog, setIsSoundMenuOpen, settings, updateSettings } = useStudy();
  const { user } = useAuth();
  const accentPal = getAccentPalette(settings.accentColor);
  const locale = settings.language === 'it' ? 'it-IT' : 'en-US';
  const isIt = settings.language === 'it';
  const gradingScale = settings.gradingScale || '30';

  const { dna } = stats;

  const [showBadgesModal, setShowBadgesModal] = useState(false);
  const [clickCount, setClickCount] = useState(0);
  const [currentTip, setCurrentTip] = useState('');
  const [includeTasksInHeatmap, setIncludeTasksInHeatmap] = useState<boolean>(() => {
    try {
      return localStorage.getItem('mindflow_heatmap_include_tasks') !== 'false';
    } catch {
      return true;
    }
  });
  const [selectedHeatmapDate, setSelectedHeatmapDate] = useState<string | null>(null);

  const toggleIncludeTasks = () => {
    setIncludeTasksInHeatmap(prev => {
      const next = !prev;
      try { localStorage.setItem('mindflow_heatmap_include_tasks', String(next)); } catch {}
      return next;
    });
  };

  // Persisted What-If Graduation Simulator State
  const simExams: SavedHypotheticalExam[] = settings.savedSimExams || [];
  const thesisBonus = settings.thesisBonus ?? 4;
  const setSimExams = (updater: SavedHypotheticalExam[] | ((prev: SavedHypotheticalExam[]) => SavedHypotheticalExam[])) => {
    const next = typeof updater === 'function' ? updater(simExams) : updater;
    updateSettings({ savedSimExams: next });
  };
  const [simLabel, setSimLabel] = useState('');
  const [simGrade, setSimGrade] = useState<number>(28);
  const [simCumLaude, setSimCumLaude] = useState(false);
  const [simCfu, setSimCfu] = useState<number>(6);
  const targetCfu = settings.targetCfu || 180;

  const formatGradeByScale = (score30: number) => {
    if (gradingScale === '100') return `${((score30 / 30) * 100).toFixed(1)}`;
    if (gradingScale === '4') return `${((score30 / 30) * 4).toFixed(2)}`;
    return formatStat(score30);
  };
  const scaleSuffix = gradingScale === '100' ? '/100' : gradingScale === '4' ? '/4.0' : '/30';

  const completedSessions = useMemo(() => sessions.filter(s => s.completed), [sessions]);
  const simulatedExams = useMemo(() => tests.filter(item => item.type === 'simulation'), [tests]);
  const flashcardStats = useMemo(() => {
    const todayStr = getLocalDate();
    let totalReviews = 0;
    let reviewedCards = 0;
    let masteredCards = 0;
    let dueCards = 0;
    let easeSum = 0;

    decks.forEach(deck => {
      (deck.cards || []).forEach(card => {
        if (isCardDue(card, todayStr)) dueCards++;
        const revCount = Array.isArray(card.reviewDates) && card.reviewDates.length > 0
          ? card.reviewDates.length
          : card.lastReviewedAt ? 1 : 0;
        if (revCount > 0) {
          totalReviews += revCount;
          reviewedCards++;
          easeSum += Number(card.easeFactor) || 2.5;
          if ((card.repetitions || 0) >= 2) masteredCards++;
        }
      });
    });

    const avgEase = reviewedCards > 0 ? easeSum / reviewedCards : 2.5;
    const easeNorm = Math.max(0, Math.min(1, (avgEase - 1.3) / 1.4));
    const masteredRatio = reviewedCards > 0 ? masteredCards / reviewedCards : 0;
    const retentionPct = reviewedCards > 0 ? Math.round(Math.min(100, easeNorm * 65 + masteredRatio * 35)) : 0;

    return { totalReviews, reviewedCards, masteredCards, dueCards, retentionPct };
  }, [decks]);

  const hasData = completedSessions.length > 0 || flashcardStats.totalReviews > 0 || simulatedExams.length > 0;

  const handleOpenBadges = () => {
    setIsSoundMenuOpen(false);
    setShowBadgesModal(true);
  };

  const formatStat = (value: number) => {
    const val = Math.round(value * 100) / 100;
    if (Math.abs(val % 1) < Number.EPSILON) return val.toFixed(0);
    const remainder = Math.abs(val % 1);
    if (
      Math.abs(remainder - 0.25) < 0.001 ||
      Math.abs(remainder - 0.50) < 0.001 ||
      Math.abs(remainder - 0.75) < 0.001
    ) {
      return val.toFixed(2);
    }
    return val.toFixed(1);
  };

  const radarData = useMemo(() => [
    { subject: t('stats.radar.attention'), A: Number(formatStat(dna.metrics.attention)), fullMark: 100 },
    { subject: t('stats.radar.memory'), A: Number(formatStat(dna.metrics.memory)), fullMark: 100 },
    { subject: t('stats.radar.energy'), A: Number(formatStat(dna.metrics.energy)), fullMark: 100 },
    { subject: t('stats.radar.consistency'), A: Number(formatStat(dna.metrics.consistency)), fullMark: 100 },
    { subject: t('stats.radar.efficiency'), A: Number(formatStat(dna.metrics.efficiency)), fullMark: 100 },
  ], [dna, t]);

  const allBadges = getAllBadges();
  const userBadgeIds = new Set(user?.badges.map(b => b.id));
  const unlockedCount = userBadgeIds.size;
  const totalBadges = allBadges.length;

  const totalHoursDisplay = stats.totalStudyMinutes > 0 ? (stats.totalStudyMinutes / 60).toFixed(1) + 'h' : '-';

  // --- GITHUB-STYLE STUDY HEATMAP (LAST 20 WEEKS = 140 DAYS) ---
  // Combines Focus Timer sessions, Flashcards SM-2 reviews, Simulated Exams, and (optionally, capped) Completed Tasks
  const heatmapData = useMemo(() => {
    const todayStr = getLocalDate();
    const todayDate = parseLocalDate(todayStr);
    // Find Monday of current week, then go back 19 weeks -> 20 full weeks
    const dayOfWeek = todayDate.getDay(); // 0=Sun..6=Sat
    const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const currentWeekMonday = addDaysToLocalDate(todayStr, mondayOffset);
    const startDateStr = addDaysToLocalDate(currentWeekMonday, -19 * 7);

    const activityByDate = aggregateDailyStudyActivity({
      sessions,
      decks,
      tests,
      tasks,
      includeTasks: includeTasksInHeatmap
    });

    type HeatmapCell = DailyStudyActivity & { isFuture: boolean };

    const weeks: {
      weekIndex: number;
      monthLabel?: string;
      days: HeatmapCell[];
    }[] = [];

    const cellsByDate = new Map<string, HeatmapCell>();
    let activeDays = 0;
    let bestDayScore = 0;
    let bestDayCell: HeatmapCell | null = null;
    let totalPeriodMins = 0;
    let totalFlashcards = 0;
    let lastMonth = -1;

    for (let w = 0; w < 20; w++) {
      const days: HeatmapCell[] = [];
      let monthLabel: string | undefined;
      for (let d = 0; d < 7; d++) {
        const dateStr = addDaysToLocalDate(startDateStr, w * 7 + d);
        const dt = parseLocalDate(dateStr);
        if (d === 0 && dt.getMonth() !== lastMonth) {
          monthLabel = dt.toLocaleDateString(locale, { month: 'short' });
          lastMonth = dt.getMonth();
        }
        const isFuture = dateStr > todayStr;
        const entry = activityByDate.get(dateStr) || {
          date: dateStr,
          focusMins: 0,
          focusSessions: 0,
          flashcardsReviewed: 0,
          simulatedExams: 0,
          examMins: 0,
          tasksCompleted: 0,
          score: 0,
          realStudyMins: 0,
          level: 0 as const
        };

        const cell: HeatmapCell = { ...entry, isFuture };
        if (!isFuture) {
          if (entry.score > 0) activeDays++;
          totalPeriodMins += entry.realStudyMins;
          totalFlashcards += entry.flashcardsReviewed;
          if (entry.score > bestDayScore) {
            bestDayScore = entry.score;
            bestDayCell = cell;
          }
        }

        cellsByDate.set(dateStr, cell);
        days.push(cell);
      }
      weeks.push({ weekIndex: w, monthLabel, days });
    }

    return {
      weeks,
      cellsByDate,
      activeDays,
      bestDayCell,
      totalPeriodHours: (totalPeriodMins / 60).toFixed(1),
      totalFlashcards
    };
  }, [sessions, decks, tests, tasks, includeTasksInHeatmap, locale]);

  const formatHeatmapDayParts = (day: DailyStudyActivity) => {
    const parts: string[] = [];
    if (day.focusMins > 0) parts.push(`${day.focusMins} min focus`);
    if (day.flashcardsReviewed > 0) parts.push(`${day.flashcardsReviewed} ${t('stats.heatmap.flashcardsShort')}`);
    if (day.simulatedExams > 0) {
      parts.push(`${day.simulatedExams} ${day.simulatedExams === 1 ? t('stats.heatmap.examShort') : t('stats.heatmap.examsShort')}`);
    }
    if (includeTasksInHeatmap && day.tasksCompleted > 0) {
      parts.push(`${day.tasksCompleted} ${day.tasksCompleted === 1 ? t('stats.heatmap.taskShort') : t('stats.heatmap.tasksShort')}`);
    }
    return parts;
  };

  // --- WEEKLY HOURS BAR CHART (LAST 8 WEEKS: FOCUS + SIMULATED EXAMS + FLASHCARDS) ---
  const weeklyHoursData = useMemo(() => {
    const todayStr = getLocalDate();
    const todayDate = parseLocalDate(todayStr);
    const dayOfWeek = todayDate.getDay();
    const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const currentWeekMonday = addDaysToLocalDate(todayStr, mondayOffset);

    const activeByDate = aggregateDailyStudyActivity({
      sessions,
      decks,
      tests,
      tasks,
      includeTasks: false
    });

    const bars = [];
    for (let i = 7; i >= 0; i--) {
      const wStart = addDaysToLocalDate(currentWeekMonday, -i * 7);
      let mins = 0;
      let sessionsCount = 0;
      for (let d = 0; d < 7; d++) {
        const dStr = addDaysToLocalDate(wStart, d);
        const act = activeByDate.get(dStr);
        if (act) {
          mins += act.realStudyMins;
          sessionsCount += act.focusSessions + act.simulatedExams;
        }
      }
      const dt = parseLocalDate(wStart);
      const label = dt.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
      bars.push({
        label,
        hours: Number((mins / 60).toFixed(2)),
        sessions: sessionsCount
      });
    }

    const totalLast8 = bars.reduce((acc, b) => acc + b.hours, 0);
    const avgWeekly = Number((totalLast8 / 8).toFixed(1));
    const thisWeekHours = bars[bars.length - 1]?.hours || 0;
    return { bars, avgWeekly, thisWeekHours };
  }, [sessions, decks, tests, tasks, locale]);

  // --- REAL GRADUATION STATS & WHAT-IF SIMULATOR (EXCLUDING SIMULATIONS) ---
  const graduationMetrics = useMemo(() => {
    const realGraded = tests.filter(
      item =>
        item.type !== 'simulation' &&
        ((item.grade !== undefined && item.grade !== null && !isNaN(Number(item.grade)) && Number(item.grade) > 0) ||
          Boolean(item.cumLaude))
    );

    let realWeightedSum = 0;
    let realCfu = 0;

    realGraded.forEach(item => {
      const max = Number(item.maxScore) && Number(item.maxScore) > 0 ? Number(item.maxScore) : 30;
      const rawVal = item.cumLaude ? max : Number(item.grade);
      const norm30 = (rawVal / max) * 30;
      const cfu = Number(item.cfu) > 0 ? Number(item.cfu) : 6;
      realWeightedSum += norm30 * cfu;
      realCfu += cfu;
    });

    const currentAvg = realCfu > 0 ? realWeightedSum / realCfu : 0;
    const currentBase110 = currentAvg > 0 ? (currentAvg * 110) / 30 : 0;

    // Combine with What-If hypothetical exams
    let simWeightedSum = realWeightedSum;
    let simTotalCfu = realCfu;

    simExams.forEach(ex => {
      const gradeVal = ex.cumLaude ? 30 : ex.grade;
      simWeightedSum += gradeVal * ex.cfu;
      simTotalCfu += ex.cfu;
    });

    const projectedAvg = simTotalCfu > 0 ? simWeightedSum / simTotalCfu : 0;
    const projectedBase110 = projectedAvg > 0 ? (projectedAvg * 110) / 30 : 0;

    return {
      realCount: realGraded.length,
      realCfu,
      currentAvg,
      currentBase110,
      projectedAvg,
      projectedBase110,
      currentFinal110: currentBase110 > 0 ? currentBase110 + thesisBonus : 0,
      projectedFinal110: projectedBase110 > 0 ? projectedBase110 + thesisBonus : 0,
      simTotalCfu,
      avgDelta: simExams.length > 0 && realCfu > 0 ? projectedAvg - currentAvg : 0,
      baseDelta: simExams.length > 0 && realCfu > 0 ? projectedBase110 - currentBase110 : 0,
      cfuProgressPct: Math.min(100, Math.round((realCfu / Math.max(1, targetCfu)) * 100)),
      simCfuProgressPct: Math.min(100, Math.round((simTotalCfu / Math.max(1, targetCfu)) * 100)),
    };
  }, [tests, simExams, targetCfu, thesisBonus]);

  // --- FSRS-5 TRUE RETENTION & METACOGNITIVE CALIBRATION ("DUNNING-KRUGER DETECTOR") ---
  const trueRetention = useMemo(
    () => computeTrueRetention(decks.flatMap(d => d.cards || [])),
    [decks]
  );

  const calibrationMetrics = useMemo(() => {
    const buckets: Record<'low' | 'medium' | 'high', { total: number; correct: number; expected: number }> = {
      low: { total: 0, correct: 0, expected: 35 },
      medium: { total: 0, correct: 0, expected: 70 },
      high: { total: 0, correct: 0, expected: 92 },
    };
    (calibrationLog || []).forEach(entry => {
      const b = buckets[entry.confidence];
      if (!b) return;
      b.total += 1;
      if (entry.wasCorrect) b.correct += 1;
    });

    const total = buckets.low.total + buckets.medium.total + buckets.high.total;
    const rows = (['low', 'medium', 'high'] as const).map(level => {
      const b = buckets[level];
      const actual = b.total > 0 ? Math.round((b.correct / b.total) * 100) : null;
      return { level, total: b.total, expected: b.expected, actual };
    });

    let diagnosis: 'insufficient' | 'calibrated' | 'overconfident' | 'underconfident' = 'insufficient';
    let gap = 0;
    if (total >= 5) {
      let weightedExpected = 0;
      let weightedActual = 0;
      rows.forEach(r => {
        if (r.actual !== null) {
          weightedExpected += r.expected * r.total;
          weightedActual += r.actual * r.total;
        }
      });
      gap = Math.round((weightedExpected - weightedActual) / total);
      if (gap >= 12) diagnosis = 'overconfident';
      else if (gap <= -12) diagnosis = 'underconfident';
      else diagnosis = 'calibrated';
    }

    return { total, rows, diagnosis, gap };
  }, [calibrationLog]);

  const handleAddSimExam = (e: React.FormEvent) => {
    e.preventDefault();
    const validGrade = simCumLaude ? 30 : Math.max(18, Math.min(30, Number(simGrade) || 28));
    const validCfu = Math.max(1, Math.min(30, Number(simCfu) || 6));
    setSimExams(prev => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: simLabel.trim() || `${t('stats.simulator.examDefault')} #${prev.length + 1}`,
        grade: validGrade,
        cumLaude: simCumLaude,
        cfu: validCfu
      }
    ]);
    setSimLabel('');
  };

  // --- AI GRADE PREDICTION ---
  const gradePrediction = useMemo(() => {
    const gradedTests = tests.filter(item =>
      item.type !== 'simulation' &&
      ((item.grade !== undefined && item.grade !== null && !isNaN(Number(item.grade)) && Number(item.grade) > 0) ||
        Boolean(item.cumLaude))
    );

    if (gradedTests.length === 0) {
      return { score: 0, currentActual: 0, confidence: 'none', base: 0, hasGrades: false };
    }

    const sortedTests = [...gradedTests].sort((a, b) => {
      if (!a.date) return -1;
      if (!b.date) return 1;
      return a.date.localeCompare(b.date);
    });

    let weightedSum = 0;
    let totalWeights = 0;
    const normalizedValues: { val: number; weight: number }[] = [];

    sortedTests.forEach(item => {
      const max = Number(item.maxScore) && Number(item.maxScore) > 0 ? Number(item.maxScore) : 30;
      const gradeVal = item.cumLaude ? max : Number(item.grade);
      const normalized = item.cumLaude ? 30.5 : Math.min(30, (gradeVal / max) * 30);
      const weight = Number(item.cfu) && Number(item.cfu) > 0 ? Number(item.cfu) : 6;
      normalizedValues.push({ val: normalized, weight });
      weightedSum += normalized * weight;
      totalWeights += weight;
    });

    const weightedAverage = totalWeights > 0 ? weightedSum / totalWeights : 0;
    let prediction = weightedAverage;
    let confidence: 'High' | 'Medium' | 'Low' = 'Low';

    if (normalizedValues.length === 1) {
      prediction = normalizedValues[0].val;
      confidence = 'Low';
    } else if (normalizedValues.length >= 2) {
      const half = Math.floor(normalizedValues.length / 2);
      const firstHalf = normalizedValues.slice(0, half);
      const secondHalf = normalizedValues.slice(half);

      const sumFirst = firstHalf.reduce((acc, item) => acc + item.val * item.weight, 0);
      const wFirst = firstHalf.reduce((acc, item) => acc + item.weight, 0);
      const avgFirst = wFirst > 0 ? sumFirst / wFirst : weightedAverage;

      const sumSecond = secondHalf.reduce((acc, item) => acc + item.val * item.weight, 0);
      const wSecond = secondHalf.reduce((acc, item) => acc + item.weight, 0);
      const avgSecond = wSecond > 0 ? sumSecond / wSecond : weightedAverage;

      const momentum = Math.max(-0.6, Math.min(0.6, (avgSecond - avgFirst) * 0.35));
      prediction = (weightedAverage * 0.7) + (avgSecond * 0.3) + momentum;
      confidence = normalizedValues.length >= 4 ? 'High' : 'Medium';
    }

    const clampedPrediction = Math.min(30.5, Math.max(0, Math.round(prediction * 10) / 10));

    return {
      score: clampedPrediction,
      currentActual: Math.round(weightedAverage * 10) / 10,
      confidence,
      base: normalizedValues.length,
      hasGrades: true
    };
  }, [tests]);

  const getChronotypeLabel = (chronotype: string) => {
    switch (chronotype) {
      case 'Morning Lark': return t('stats.chronotypes.morningLark');
      case 'Afternoon Power': return t('stats.chronotypes.afternoonPower');
      case 'Night Owl': return t('stats.chronotypes.nightOwl');
      default: return t('stats.chronotypes.flexible');
    }
  };

  const getLearningStyleLabel = (style: string) => {
    switch (style) {
      case 'Active Recall': return t('stats.learningStyles.activeRecall');
      case 'Exam Strategist': return t('stats.learningStyles.examStrategist');
      case 'Deep Focus': return t('stats.learningStyles.deepFocus');
      case 'Multimodal': return t('stats.learningStyles.multimodal');
      default: return t('stats.learningStyles.mixed');
    }
  };

  const getBurnoutLabel = (risk: string) => {
    switch (risk) {
      case 'Critical': return t('stats.burnoutLevels.critical');
      case 'High': return t('stats.burnoutLevels.high');
      case 'Moderate': return t('stats.burnoutLevels.moderate');
      default: return t('stats.burnoutLevels.low');
    }
  };

  const getBurnoutAdvice = (risk: string) => {
    switch (risk) {
      case 'Critical': return t('stats.burnoutAdvice.critical');
      case 'High': return t('stats.burnoutAdvice.high');
      case 'Moderate': return t('stats.burnoutAdvice.moderate');
      default: return t('stats.burnoutAdvice.low');
    }
  };

  const getConfidenceBadge = (confidence: string) => {
    if (confidence === 'High') return { label: t('stats.confidenceLevels.high'), color: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20' };
    if (confidence === 'Medium') return { label: t('stats.confidenceLevels.medium'), color: 'bg-blue-500/10 text-blue-500 border-blue-500/20' };
    if (confidence === 'Low') return { label: t('stats.confidenceLevels.low'), color: 'bg-amber-500/10 text-amber-500 border-amber-500/20' };
    return { label: t('stats.confidenceLevels.none'), color: 'bg-zinc-500/10 text-zinc-400 border-zinc-500/20' };
  };

  const getChronotypeIcon = () => {
    if (dna.chronotype === 'Morning Lark') return <Sun size={20} className="text-amber-400" />;
    if (dna.chronotype === 'Night Owl') return <Moon size={20} className="text-indigo-400" />;
    if (dna.chronotype === 'Afternoon Power') return <Zap size={20} className="text-orange-400" />;
    return <Activity size={20} className="text-violet-400" />;
  };

  const getBurnoutColor = () => {
    if (dna.burnoutRisk === 'Critical') return 'text-red-600';
    if (dna.burnoutRisk === 'High') return 'text-rose-500';
    if (dna.burnoutRisk === 'Moderate') return 'text-amber-500';
    return 'text-emerald-500';
  };

  const getBurnoutWidth = () => {
    const score = typeof dna.burnoutScore === 'number' ? dna.burnoutScore : (
      dna.burnoutRisk === 'Critical' ? 95 :
      dna.burnoutRisk === 'High' ? 72 :
      dna.burnoutRisk === 'Moderate' ? 48 : 14
    );
    return `${Math.max(8, Math.min(100, score))}%`;
  };

  const handleLogoClick = () => {
    const newCount = clickCount + 1;
    setClickCount(newCount);
    if (newCount === 10) triggerEasterEgg('click_spammer');
  };

  const methodStats = useMemo(() => {
    type MethodRow = {
      key: string;
      name: string;
      countLabel: string;
      metricLabel: string;
      valueLabel: string;
      barPct: number;
      sortWeight: number;
    };

    const rows: MethodRow[] = [];
    const counts: Record<string, { count: number; totalEff: number; ratedCount: number }> = {};
    completedSessions.forEach(s => {
      const method = s.preSession?.method || 'Pomodoro';
      if (!counts[method]) counts[method] = { count: 0, totalEff: 0, ratedCount: 0 };
      counts[method].count += 1;
      if ((s.postSession?.efficiencyRating || 0) > 0) {
        counts[method].totalEff += s.postSession!.efficiencyRating;
        counts[method].ratedCount += 1;
      }
    });

    Object.entries(counts).forEach(([name, data]) => {
      const avgEffNum = data.ratedCount > 0 ? data.totalEff / data.ratedCount : 7.5;
      rows.push({
        key: name,
        name,
        countLabel: `${data.count} ${t('stats.sessions')}`,
        metricLabel: `${t('stats.efficiency')} ${t('stats.rating')}`,
        valueLabel: `${avgEffNum.toFixed(1)}/10`,
        barPct: Math.min(100, (avgEffNum / 10) * 100),
        sortWeight: data.count * 10,
      });
    });

    if (flashcardStats.totalReviews > 0) {
      rows.push({
        key: 'Flashcards',
        name: t('stats.flashcardsMethod'),
        countLabel: `${flashcardStats.totalReviews} ${t('stats.reviewsUnit')}`,
        metricLabel: t('stats.retentionLabel'),
        valueLabel: `${flashcardStats.retentionPct}%`,
        barPct: flashcardStats.retentionPct,
        sortWeight: Math.max(12, Math.round(flashcardStats.totalReviews * 1.5)),
      });
    }

    if (simulatedExams.length > 0) {
      const gradedSims = simulatedExams.filter(s => s.grade !== undefined && s.grade !== null && !isNaN(Number(s.grade)));
      const avgSim = gradedSims.length > 0
        ? gradedSims.reduce((acc, s) => acc + ((Number(s.grade) / (Number(s.maxScore) || 30)) * 30), 0) / gradedSims.length
        : 0;
      rows.push({
        key: 'SimulatedExams',
        name: t('stats.simExamMethod'),
        countLabel: `${simulatedExams.length} ${t('stats.examsUnit')}`,
        metricLabel: t('stats.avgScoreLabel'),
        valueLabel: gradedSims.length > 0 ? `${avgSim.toFixed(1)}/30` : `${simulatedExams.length}`,
        barPct: gradedSims.length > 0 ? Math.min(100, (avgSim / 30) * 100) : 70,
        sortWeight: simulatedExams.length * 14,
      });
    }

    return rows.sort((a, b) => b.sortWeight - a.sortWeight);
  }, [completedSessions, flashcardStats, simulatedExams, t]);

  useEffect(() => {
    if (dna.burnoutRisk === 'Critical' || dna.burnoutRisk === 'High') {
      setCurrentTip(t('stats.dynamicTips.burnout'));
      return;
    }
    if (flashcardStats.dueCards >= 8) {
      setCurrentTip(t('stats.dynamicTips.dueCards').replace('{count}', String(flashcardStats.dueCards)));
      return;
    }

    const axisPairs: { key: 'attention' | 'memory' | 'consistency'; val: number }[] = [
      { key: 'attention', val: dna.metrics.attention },
      { key: 'memory', val: dna.metrics.memory },
      { key: 'consistency', val: dna.metrics.consistency },
    ];
    const weakest = axisPairs.sort((a, b) => a.val - b.val)[0];

    if (hasData && weakest.val < 65) {
      if (weakest.key === 'memory') {
        setCurrentTip(t('stats.dynamicTips.lowMemory'));
        return;
      }
      if (weakest.key === 'consistency') {
        setCurrentTip(t('stats.dynamicTips.lowConsistency'));
        return;
      }
      if (weakest.key === 'attention') {
        setCurrentTip(t('stats.dynamicTips.lowAttention'));
        return;
      }
    }

    const tips = [
      t('stats.tips.0'), t('stats.tips.1'), t('stats.tips.2'), t('stats.tips.3'),
      t('stats.tips.4'), t('stats.tips.5'), t('stats.tips.6'), t('stats.tips.7')
    ];
    const hour = new Date().getHours();
    const index = hour % tips.length;
    const finalTip = tips[index].startsWith('stats.tips') ? tips[0] : tips[index];
    setCurrentTip(finalTip);
  }, [dna, flashcardStats.dueCards, hasData, t]);

  const getMethodIcon = (key: string) => {
    switch (key) {
      case 'Pomodoro': return <Timer size={16} className="text-violet-500" />;
      case 'Feynman': return <BookOpen size={16} className="text-emerald-500" />;
      case 'Active Recall': return <Repeat size={16} className="text-blue-500" />;
      case 'Blurting': return <Zap size={16} className="text-amber-500" />;
      case 'Flashcards': return <Layers size={16} className="text-violet-400" />;
      case 'SimulatedExams': return <GraduationCap size={16} className="text-emerald-400" />;
      default: return <Layers size={16} className="text-[var(--text-muted)]" />;
    }
  };

  const getFocusColor = (minutes: number) => {
    if (minutes >= 45) return 'text-emerald-500';
    if (minutes >= 25) return 'text-[var(--text-main)]';
    return 'text-amber-500';
  };

  useEffect(() => {
    if (!showBadgesModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        setShowBadgesModal(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [showBadgesModal]);

  const dayRowLabels = settings.language === 'it' ? ['L', '', 'M', '', 'V', '', 'D'] : ['M', '', 'W', '', 'F', '', 'S'];

  return (
    <div className="px-4 pt-3 pb-10 sm:p-6 md:p-8 max-w-6xl mx-auto min-h-[calc(100dvh-5rem)] md:min-h-screen">
      {/* Badges Modal */}
      {showBadgesModal && (
        <div
          onClick={() => setShowBadgesModal(false)}
          className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[var(--bg-card)] w-full max-w-4xl rounded-t-3xl sm:rounded-2xl border-t sm:border border-[var(--border)] shadow-2xl overflow-hidden max-h-[88dvh] flex flex-col"
          >
            <div className="w-10 h-1 rounded-full bg-[var(--border)] mx-auto mt-2.5 sm:hidden" />
            <div className="p-4 sm:p-5 border-b border-[var(--border)] flex justify-between items-center bg-[var(--bg-card)] shrink-0">
              <div>
                <h2 className="text-xl font-bold text-[var(--text-main)] flex items-center gap-2">
                  <Award className="text-amber-500" /> {t('stats.badges')}
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-1">{unlockedCount} / {totalBadges}</p>
              </div>
              <button onClick={() => setShowBadgesModal(false)} className="bg-[var(--bg-input)] p-2 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors">
                <X size={20} />
              </button>
            </div>

            <div className="p-6 overflow-y-auto bg-[var(--bg-main)] custom-scrollbar">
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 pb-4">
                {allBadges.map(badge => {
                  const isUnlocked = userBadgeIds.has(badge.id);
                  if (badge.secret && !isUnlocked) return null;

                  return (
                    <div key={badge.id} className={`relative p-4 rounded-xl border flex flex-col items-center text-center transition-all duration-300 ${isUnlocked ? 'bg-[var(--bg-card)] border-violet-500/30 shadow-md transform hover:-translate-y-1' : 'bg-[var(--bg-input)] border-[var(--border)] opacity-60'}`}>
                      <div className={`text-4xl mb-3 ${isUnlocked ? 'animate-bounce-short' : 'grayscale blur-[1px]'}`}>
                        {badge.icon}
                      </div>
                      {!isUnlocked && (
                        <div className="absolute inset-0 flex items-center justify-center bg-[var(--bg-main)]/10 backdrop-blur-[1px] rounded-xl">
                          <Lock size={20} className="text-[var(--text-muted)]" />
                        </div>
                      )}
                      <div className="font-bold text-[var(--text-main)] text-sm">{badge.name}</div>
                      <div className="text-[10px] text-[var(--text-muted)] mt-1 leading-tight">{badge.description}</div>
                    </div>
                  );
                })}

                {allBadges.filter(b => b.secret && !userBadgeIds.has(b.id)).map((_, i) => (
                  <div key={'secret-' + i} className="p-4 rounded-xl border border-[var(--border)] border-dashed flex flex-col items-center justify-center opacity-40 bg-[var(--bg-input)]">
                    <div className="text-2xl mb-2">❓</div>
                    <div className="text-xs font-mono">{t('stats.secret')}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      <PageHeader
        title={t('stats.dashboard')}
        subtitle={`${t('stats.level')} ${user?.level} ${t('stats.scholar')} • ${user?.xp} XP`}
        extra={
          <button type="button" onClick={handleLogoClick} aria-label="MindFlow" className="ml-2 cursor-pointer opacity-20 hover:opacity-100 transition-opacity p-1">
            <Hexagon size={16} />
          </button>
        }
      />

      {!hasData && (
        <div className="mb-6 bg-blue-500/10 border border-blue-500/20 p-4 rounded-xl flex items-center gap-3 animate-slide-up">
          <AlertTriangle className="text-blue-500 shrink-0" size={20} />
          <div className="text-sm">
            <span className="font-bold text-[var(--text-main)]">{t('stats.initializing')}</span>
            <p className="text-[var(--text-muted)]">{t('stats.initMessage')}</p>
          </div>
        </div>
      )}

      {/* DNA & BURNOUT SECTION */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5 mb-6 sm:mb-8">
        <div className="bg-[var(--bg-card)] p-4 sm:p-6 rounded-xl border border-[var(--border)] relative overflow-hidden group shadow-sm transition-colors flex flex-col justify-between">
          <div className="absolute top-0 right-0 p-3 opacity-10 group-hover:opacity-20 transition-opacity text-[var(--text-main)]">
            <Activity size={48} className="sm:w-16 sm:h-16" />
          </div>
          <div>
            <div className="flex items-center gap-1.5 sm:gap-2 mb-1.5 sm:mb-2 font-medium text-[var(--text-muted)] text-[10px] sm:text-xs uppercase tracking-wider">
              <Brain size={13} /> {t('stats.dna')}
            </div>
            <div className="flex items-center gap-2 sm:gap-3 mb-2">
              {hasData ? getChronotypeIcon() : <div className="w-4 h-4 sm:w-5 sm:h-5 rounded-full bg-[var(--bg-input)] animate-pulse" />}
              <span className="text-base sm:text-xl font-bold text-[var(--text-main)] leading-tight">
                {hasData ? getChronotypeLabel(dna.chronotype) : t('stats.calibrating')}
              </span>
            </div>
          </div>
          {hasData ? (
            <div className="flex flex-wrap items-center gap-1.5 mt-1">
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-violet-500/12 text-violet-400 border border-violet-500/25">
                {getLearningStyleLabel(dna.learningStyle)}
              </span>
              <span className="text-[10px] font-mono text-[var(--text-muted)]">
                {t('stats.memoryHealthShort')} {dna.memoryHealth}%
              </span>
            </div>
          ) : (
            <p className="text-[11px] sm:text-xs text-[var(--text-muted)]">{t('stats.pending')}</p>
          )}
        </div>

        <div className="bg-[var(--bg-card)] p-4 sm:p-6 rounded-xl border border-[var(--border)] shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5 sm:mb-2">
              <span className="flex items-center gap-1.5 sm:gap-2 font-medium text-[var(--text-muted)] text-[10px] sm:text-xs uppercase tracking-wider">
                <Battery size={13} /> {t('stats.burnout')}
              </span>
              {hasData && (
                <span className="text-[10px] font-mono text-[var(--text-muted)]">
                  {t('stats.energyShort')} <strong className="text-[var(--text-main)]">{dna.metrics.energy}%</strong>
                </span>
              )}
            </div>
            <div className="flex items-baseline justify-between gap-2 mb-1">
              <div className={`text-base sm:text-xl font-bold ${hasData ? getBurnoutColor() : 'text-[var(--text-muted)]'}`}>
                {hasData ? getBurnoutLabel(dna.burnoutRisk) : t('stats.stable')}
              </div>
              {hasData && typeof dna.burnoutScore === 'number' && (
                <span className="text-xs font-mono font-bold text-[var(--text-muted)]">
                  {dna.burnoutScore}%
                </span>
              )}
            </div>
          </div>
          <div className="mt-2 space-y-1.5">
            <div className="w-full bg-[var(--bg-input)] h-1.5 rounded-full overflow-hidden">
              <div
                className={`h-1.5 rounded-full transition-all duration-700 ${hasData ? getBurnoutColor().replace('text-', 'bg-') : 'bg-emerald-500'}`}
                style={{ width: hasData ? getBurnoutWidth() : '6%' }}
              />
            </div>
            {hasData && (
              <div className="flex items-center justify-between gap-1 text-[10px] text-[var(--text-muted)] leading-tight">
                <span className="truncate">{getBurnoutAdvice(dna.burnoutRisk)}</span>
                {(dna.fatigueDays || 0) >= 3 && (
                  <span className="shrink-0 font-mono text-amber-400">
                    {dna.fatigueDays} {t('stats.heavyDaysLabel')}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="bg-[var(--bg-card)] p-4 sm:p-6 rounded-xl border border-[var(--border)] shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-1.5 sm:gap-2 mb-1.5 sm:mb-2 font-medium text-[var(--text-muted)] text-[10px] sm:text-xs uppercase tracking-wider">
              <Target size={13} /> {dna.averageSessionDuration > 0 ? t('stats.focusSpan') : t('stats.activeRecallVolume')}
            </div>
            <div className={`text-base sm:text-xl font-bold ${dna.averageSessionDuration > 0 ? getFocusColor(dna.averageSessionDuration) : 'text-[var(--text-main)]'}`}>
              {dna.averageSessionDuration > 0
                ? `${dna.averageSessionDuration} ${t('settings.minutes')}`
                : flashcardStats.totalReviews > 0
                  ? `${flashcardStats.totalReviews} ${t('stats.heatmap.flashcardsShort')}`
                  : simulatedExams.length > 0
                    ? `${simulatedExams.length} ${t('stats.examsUnit')}`
                    : '--'}
            </div>
          </div>
          {hasData && (
            <div className="text-[10px] text-[var(--text-muted)] font-mono mt-2 truncate">
              {[
                completedSessions.length > 0 ? `${completedSessions.length} ${t('stats.sessions').toLowerCase()}` : null,
                flashcardStats.totalReviews > 0 ? `${flashcardStats.totalReviews} ${t('stats.heatmap.flashcardsShort')}` : null,
                simulatedExams.length > 0 ? `${simulatedExams.length} ${t('stats.examsUnit')}` : null
              ].filter(Boolean).join(' · ')}
            </div>
          )}
        </div>

        <div className="bg-[var(--bg-card)] p-4 sm:p-6 rounded-xl border border-[var(--border)] shadow-sm flex flex-col justify-between relative overflow-hidden">
          <div className="absolute right-0 top-0 p-3 opacity-5 text-emerald-500">
            <TrendingUp size={48} className="sm:w-16 sm:h-16" />
          </div>
          <div>
            <div className="flex items-center gap-1.5 sm:gap-2 mb-1.5 sm:mb-2 font-medium text-[var(--text-muted)] text-[10px] sm:text-xs uppercase tracking-wider">
              <GraduationCap size={13} /> {t('stats.aiPredicted')}
            </div>
            <div className="flex items-end gap-1.5 sm:gap-2">
              <div className={`text-2xl sm:text-3xl font-bold ${gradePrediction.hasGrades && gradePrediction.score >= 24 ? 'text-emerald-500' : gradePrediction.hasGrades && gradePrediction.score >= 18 ? 'text-[var(--text-main)]' : 'text-amber-500'}`}>
                {gradePrediction.hasGrades ? formatGradeByScale(gradePrediction.score) : '-'}
              </div>
              {gradePrediction.hasGrades && <span className="text-xs sm:text-sm text-[var(--text-muted)] mb-0.5 sm:mb-1">{scaleSuffix}</span>}
            </div>
          </div>
          <div className="flex flex-col gap-1 mt-1">
            <div className="flex items-center gap-2">
              {(() => {
                const badge = getConfidenceBadge(gradePrediction.confidence);
                return (
                  <span className={`text-[9px] px-1.5 py-0.5 rounded border ${badge.color}`}>
                    {badge.label} {t('stats.confidence')}
                  </span>
                );
              })()}
              <span className="text-[10px] text-[var(--text-muted)] truncate">
                {gradePrediction.hasGrades
                  ? `${gradePrediction.base} ${gradePrediction.base === 1 ? t('stats.examCountSingular') : t('stats.examCountPlural')}`
                  : t('stats.noGradesEntered')}
              </span>
            </div>
            {gradePrediction.hasGrades ? (
              <div className="text-[9px] text-[var(--text-muted)] font-mono opacity-80">
                {t('stats.currentAvg')}: <span className="text-[var(--text-main)]">{formatGradeByScale(gradePrediction.currentActual)}{scaleSuffix}</span>
              </div>
            ) : (
              <p className="text-[9px] text-[var(--text-muted)] leading-tight opacity-75">{t('stats.noGradesHint')}</p>
            )}
          </div>
        </div>
      </div>

      {/* METRICS GRID */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4 mb-6 sm:mb-8">
        {[
          { icon: Target, label: t('stats.focus'), val: hasData ? `${stats.focusScore}%` : '-', sub: t('stats.distractionFree'), color: 'text-blue-500' },
          { icon: Clock, label: t('stats.discipline'), val: hasData ? `${stats.disciplineScore}%` : '-', sub: t('stats.tasksAndConsistency'), color: 'text-violet-500' },
          { icon: Zap, label: t('stats.efficiency'), val: hasData ? `${(stats.efficiencyScore / 10).toFixed(1)}/10` : '-', sub: t('stats.avgRating'), color: 'text-emerald-500' },
          { icon: GraduationCap, label: t('stats.avgGrade'), val: stats.averageGrade > 0 ? formatGradeByScale(stats.averageGrade) : 'N/A', sub: gradingScale === '30' ? t('stats.weightedOutOf30') : (isIt ? `Media pesata ${scaleSuffix}` : `Weighted avg ${scaleSuffix}`), color: 'text-rose-500' },
          { icon: Flame, label: t('stats.streak'), val: `${stats.streak} ${t('stats.days')}`, sub: t('stats.dailyHabit'), color: 'text-orange-500' },
          { icon: Award, label: t('stats.dedication'), val: totalHoursDisplay, sub: t('stats.totalStudyTime'), color: 'text-amber-500' }
        ].map((item, idx) => (
          <div key={idx} className="bg-[var(--bg-card)] p-4 sm:p-5 rounded-xl border border-[var(--border)] shadow-sm">
            <div className={`flex items-center gap-1.5 sm:gap-2 mb-1.5 sm:mb-2 font-medium text-[11px] sm:text-xs ${item.color}`}>
              <item.icon size={15} className="shrink-0" /> <span className="leading-tight">{item.label}</span>
            </div>
            <div className="text-lg sm:text-2xl font-bold text-[var(--text-main)]">{item.val}</div>
            <p className="text-[10px] sm:text-[11px] text-[var(--text-muted)] mt-1 leading-snug">{item.sub}</p>
          </div>
        ))}
      </div>

      {/* NEW: STUDY HEATMAP (GITHUB-STYLE) + WEEKLY HOURS BAR CHART */}
      <div className="grid lg:grid-cols-12 gap-5 sm:gap-6 mb-6 sm:mb-8">
        {/* Heatmap (7 cols) */}
        <div className="lg:col-span-7 bg-[var(--bg-card)] p-4 sm:p-6 rounded-2xl border border-[var(--border)] shadow-sm flex flex-col justify-between min-w-0">
          <div className="mb-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[var(--text-main)] flex items-center gap-2">
                <Calendar size={18} className="text-violet-500" />
                {t('stats.heatmap.title')}
              </h2>
              <div className="flex items-center gap-2.5 text-[11px] font-mono text-[var(--text-muted)]">
                <span><strong className="text-[var(--text-main)]">{heatmapData.activeDays}</strong> {t('stats.heatmap.activeDays')}</span>
                <span>•</span>
                <span><strong className="text-violet-400">{heatmapData.totalPeriodHours}h</strong></span>
                {heatmapData.totalFlashcards > 0 && (
                  <>
                    <span>•</span>
                    <span><strong className="text-emerald-400">{heatmapData.totalFlashcards}</strong> {t('stats.heatmap.flashcardsShort')}</span>
                  </>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] text-[var(--text-muted)]">
                {includeTasksInHeatmap ? t('stats.heatmap.sourcesWithTasks') : t('stats.heatmap.sourcesActive')}
              </span>
              <button
                type="button"
                onClick={toggleIncludeTasks}
                className={`text-[10px] font-semibold px-2.5 py-1 rounded-full border transition-colors ${
                  includeTasksInHeatmap
                    ? 'bg-violet-500/12 border-violet-500/35 text-violet-400'
                    : 'bg-[var(--bg-input)] border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                {includeTasksInHeatmap ? '✓ ' : ''}{t('stats.heatmap.includeTasks')}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto custom-scrollbar pb-2">
            <div className="inline-flex flex-col gap-1 min-w-max">
              {/* Month labels row */}
              <div className="flex gap-1 pl-5 mb-0.5">
                {heatmapData.weeks.map(w => (
                  <div key={w.weekIndex} className="w-3.5 text-[9px] font-mono text-[var(--text-muted)] capitalize">
                    {w.monthLabel || ''}
                  </div>
                ))}
              </div>

              {/* 7 day rows x 20 week columns */}
              <div className="flex gap-1">
                <div className="flex flex-col gap-1 pr-1 justify-between">
                  {dayRowLabels.map((lbl, idx) => (
                    <span key={idx} className="h-3.5 text-[9px] font-mono text-[var(--text-muted)] flex items-center">
                      {lbl}
                    </span>
                  ))}
                </div>

                {heatmapData.weeks.map(week => (
                  <div key={week.weekIndex} className="flex flex-col gap-1">
                    {week.days.map(day => {
                      const bg = day.isFuture
                        ? 'transparent'
                        : day.level === 0
                        ? 'var(--bg-input)'
                        : accentPal.heatmap[day.level];
                      const parts = formatHeatmapDayParts(day);
                      const tooltip = day.isFuture
                        ? day.date
                        : `${day.date}: ${parts.length > 0 ? parts.join(' · ') : t('stats.heatmap.noActivity')}`;
                      const isSelected = selectedHeatmapDate === day.date;
                      return (
                        <button
                          key={day.date}
                          type="button"
                          disabled={day.isFuture}
                          onClick={() => setSelectedHeatmapDate(prev => (prev === day.date ? null : day.date))}
                          title={tooltip}
                          aria-label={tooltip}
                          className={`w-3.5 h-3.5 rounded-[3px] transition-transform hover:scale-125 ${
                            day.isFuture
                              ? 'opacity-10 border border-dashed border-[var(--border)] cursor-default'
                              : isSelected
                              ? 'ring-2 ring-[var(--text-main)] scale-110 cursor-pointer'
                              : 'border border-black/10 cursor-pointer'
                          }`}
                          style={{ backgroundColor: bg }}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {selectedHeatmapDate && (() => {
            const sel = heatmapData.cellsByDate.get(selectedHeatmapDate);
            if (!sel || sel.isFuture) return null;
            const parts = formatHeatmapDayParts(sel);
            const prettyDate = parseLocalDate(sel.date).toLocaleDateString(locale, {
              weekday: 'short',
              day: 'numeric',
              month: 'short'
            });
            return (
              <div className="mt-2 px-3 py-1.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border)] flex items-center justify-between gap-2 text-[11px]">
                <div className="min-w-0 truncate">
                  <span className="font-bold text-[var(--text-main)] capitalize mr-1.5">{prettyDate}:</span>
                  <span className="text-[var(--text-muted)]">
                    {parts.length > 0 ? parts.join(' · ') : t('stats.heatmap.noActivity')}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedHeatmapDate(null)}
                  className="text-[var(--text-muted)] hover:text-[var(--text-main)] shrink-0"
                >
                  <X size={12} />
                </button>
              </div>
            );
          })()}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 mt-2 border-t border-[var(--border)] text-[10px] text-[var(--text-muted)]">
            <span>
              {t('stats.heatmap.bestDay')}:{' '}
              <strong className="text-[var(--text-main)] font-mono">
                {heatmapData.bestDayCell
                  ? (formatHeatmapDayParts(heatmapData.bestDayCell).join(' · ') || '0 min')
                  : '0 min'}
              </strong>
            </span>
            <div className="flex items-center gap-1.5">
              <span>{t('stats.heatmap.less')}</span>
              <span className="w-3 h-3 rounded-[2px] bg-[var(--bg-input)] border border-[var(--border)]" />
              {[1, 2, 3, 4].map(lvl => (
                <span key={lvl} className="w-3 h-3 rounded-[2px]" style={{ backgroundColor: accentPal.heatmap[lvl] }} />
              ))}
              <span>{t('stats.heatmap.more')}</span>
            </div>
          </div>
        </div>

        {/* Weekly Hours BarChart (5 cols) */}
        <div className="lg:col-span-5 bg-[var(--bg-card)] p-4 sm:p-6 rounded-2xl border border-[var(--border)] shadow-sm flex flex-col justify-between min-w-0">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-base font-bold text-[var(--text-main)] flex items-center gap-2">
              <BarChart3 size={18} className="text-violet-500" />
              {t('stats.weeklyChart.title')}
            </h2>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded-lg bg-violet-500/10 text-violet-400 border border-violet-500/20">
              {t('stats.weeklyChart.avg')}: {weeklyHoursData.avgWeekly}h
            </span>
          </div>

          <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
              <BarChart data={weeklyHoursData.bars} margin={{ top: 6, right: 6, left: -24, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="label" tick={{ fill: 'var(--text-muted)', fontSize: 10 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: 'var(--text-muted)', fontSize: 10 }} axisLine={false} tickLine={false} unit="h" />
                <Tooltip
                  cursor={{ fill: 'var(--bg-hover)', opacity: 0.4 }}
                  formatter={(value: any) => [`${value}h`, t('stats.weeklyChart.hours')]}
                  contentStyle={{ backgroundColor: 'var(--bg-card)', borderRadius: '10px', border: '1px solid var(--border)', color: 'var(--text-main)', fontSize: '12px' }}
                />
                <Bar dataKey="hours" fill={accentPal.primary} radius={[6, 6, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 mt-2 border-t border-[var(--border)] text-[10px] text-[var(--text-muted)]">
            <span>{t('stats.weeklyChart.subtitle')}</span>
            <span className="font-mono text-[var(--text-main)] font-bold">
              {t('stats.weeklyChart.thisWeek')}: {weeklyHoursData.thisWeekHours}h
            </span>
          </div>
        </div>
      </div>

      {/* METACOGNITIVE CALIBRATION ("DUNNING-KRUGER DETECTOR") & FSRS-5 TRUE RETENTION */}
      <div className="grid lg:grid-cols-12 gap-5 sm:gap-6 mb-6 sm:mb-8">
        <div className="lg:col-span-8 bg-[var(--bg-card)] p-4 sm:p-6 rounded-2xl border border-[var(--border)] shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-bold text-[var(--text-main)] flex items-center gap-2">
                <Gauge size={18} className="text-violet-500" />
                {isIt ? 'Calibrazione Metacognitiva (Dunning-Kruger Detector)' : 'Metacognitive Calibration (Dunning-Kruger Detector)'}
              </h2>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                {isIt
                  ? 'Confronta la sicurezza dichiarata prima di girare la flashcard con il ricordo effettivo'
                  : 'Compares your declared confidence before flipping a flashcard against actual recall'}
              </p>
            </div>
            <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full border ${
              calibrationMetrics.diagnosis === 'calibrated'
                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
                : calibrationMetrics.diagnosis === 'overconfident'
                ? 'bg-rose-500/10 text-rose-400 border-rose-500/25'
                : calibrationMetrics.diagnosis === 'underconfident'
                ? 'bg-blue-500/10 text-blue-400 border-blue-500/25'
                : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border)]'
            }`}>
              {calibrationMetrics.diagnosis === 'calibrated'
                ? (isIt ? '✓ Ben Calibrato' : '✓ Well Calibrated')
                : calibrationMetrics.diagnosis === 'overconfident'
                ? (isIt ? `⚠ Overconfident (+${calibrationMetrics.gap}%)` : `⚠ Overconfident (+${calibrationMetrics.gap}%)`)
                : calibrationMetrics.diagnosis === 'underconfident'
                ? (isIt ? `↑ Underconfident (${calibrationMetrics.gap}%)` : `↑ Underconfident (${calibrationMetrics.gap}%)`)
                : (isIt ? `${calibrationMetrics.total}/5 valutazioni` : `${calibrationMetrics.total}/5 ratings`)}
            </span>
          </div>

          {calibrationMetrics.total === 0 ? (
            <div className="p-4 rounded-xl bg-[var(--bg-input)]/60 border border-dashed border-[var(--border)] text-xs text-[var(--text-muted)]">
              {isIt
                ? 'Usa i pulsanti di sicurezza (Bassa / Media / Alta) durante il ripasso delle Flashcard per rilevare l’illusione di competenza prima dell’esame.'
                : 'Tap the confidence strip (Low / Medium / High) while reviewing Flashcards to detect illusions of competence before exam day.'}
            </div>
          ) : (
            <div className="space-y-3">
              {calibrationMetrics.rows.map(row => {
                const label = row.level === 'low'
                  ? (isIt ? 'Sicurezza Bassa' : 'Low Confidence')
                  : row.level === 'medium'
                  ? (isIt ? 'Sicurezza Media' : 'Medium Confidence')
                  : (isIt ? 'Sicurezza Alta' : 'High Confidence');
                const barColor = row.actual === null
                  ? 'bg-zinc-500/30'
                  : Math.abs(row.actual - row.expected) <= 12
                  ? 'bg-emerald-500'
                  : row.actual < row.expected
                  ? 'bg-rose-500'
                  : 'bg-blue-500';
                return (
                  <div key={row.level} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[var(--text-main)]">
                        {label} <span className="text-[10px] font-mono text-[var(--text-muted)]">(n={row.total})</span>
                      </span>
                      <span className="font-mono text-[11px] text-[var(--text-muted)]">
                        {isIt ? 'Atteso' : 'Expected'} {row.expected}% ·{' '}
                        <strong className="text-[var(--text-main)]">
                          {row.actual !== null ? `${row.actual}% ${isIt ? 'reale' : 'actual'}` : '—'}
                        </strong>
                      </span>
                    </div>
                    <div className="relative h-2.5 rounded-full bg-[var(--bg-input)] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-700 ${barColor}`}
                        style={{ width: `${row.actual ?? 0}%` }}
                      />
                      <div
                        className="absolute top-0 bottom-0 w-0.5 bg-[var(--text-main)]/70"
                        style={{ left: `${row.expected}%` }}
                        title={`${isIt ? 'Target ideale' : 'Ideal calibration'}: ${row.expected}%`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-4 bg-[var(--bg-card)] p-4 sm:p-6 rounded-2xl border border-[var(--border)] shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
                <Sparkles size={14} className="text-emerald-400" /> FSRS-5 True Retention
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-violet-500/10 text-violet-400 border border-violet-500/20">
                Target {Math.round((settings.targetRetention ?? 0.90) * 100)}%
              </span>
            </div>
            <div className="flex items-baseline gap-2 mt-2">
              <span className={`text-3xl font-bold font-mono ${
                trueRetention.totalLogged === 0
                  ? 'text-[var(--text-muted)]'
                  : trueRetention.pct >= Math.round((settings.targetRetention ?? 0.90) * 100) - 5
                  ? 'text-emerald-500'
                  : 'text-amber-500'
              }`}>
                {trueRetention.totalLogged > 0 ? `${trueRetention.pct}%` : '—'}
              </span>
              <span className="text-xs text-[var(--text-muted)] font-mono">
                / {trueRetention.totalLogged} {isIt ? 'ripassi FSRS' : 'FSRS reviews'}
              </span>
            </div>
          </div>
          <p className="text-[11px] text-[var(--text-muted)] mt-3 pt-3 border-t border-[var(--border)] leading-relaxed">
            {isIt
              ? 'Percentuale reale di carte ricordate (Bene / Facile) su tutte le revisioni registrate con FSRS-5. Puoi regolare il target (80%–95%) nelle Impostazioni.'
              : 'Actual percentage of recalled cards (Good / Easy) across FSRS-5 reviews. Adjust your retention target (80%–95%) in Settings.'}
          </p>
        </div>
      </div>

      {/* NEW: GRADUATION BASE (/110), CFU TRACKER & WHAT-IF SIMULATOR */}
      <div className="bg-[var(--bg-card)] p-4 sm:p-6 rounded-2xl border border-[var(--border)] shadow-sm mb-6 sm:mb-8">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div>
            <h2 className="text-lg font-bold text-[var(--text-main)] flex items-center gap-2">
              <Calculator size={20} className="text-violet-500" />
              {t('stats.simulator.title')}
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">{t('stats.simulator.subtitle')}</p>
          </div>

          {/* Target CFU preset switcher */}
          <div className="flex items-center gap-1.5 bg-[var(--bg-input)] p-1 rounded-xl border border-[var(--border)]">
            <span className="text-[10px] font-mono text-[var(--text-muted)] px-2 uppercase">{t('stats.simulator.targetCfu')}:</span>
            {[120, 180, 300].map(preset => (
              <button
                key={preset}
                onClick={() => updateSettings({ targetCfu: preset })}
                className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold transition-colors ${
                  targetCfu === preset
                    ? 'bg-violet-600 text-white'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        {/* 3 Summary KPIs: Weighted Avg /30, Graduation Base /110, CFU Progress */}
        <div className="grid md:grid-cols-3 gap-4 mb-6">
          <div className="p-4 rounded-xl bg-[var(--bg-input)] border border-[var(--border)]">
            <span className="text-[10px] uppercase font-bold tracking-wider text-[var(--text-muted)] block mb-1">
              {t('stats.avgGrade')} (/30)
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold font-mono text-[var(--text-main)]">
                {graduationMetrics.realCfu > 0 ? graduationMetrics.currentAvg.toFixed(2) : '—'}
              </span>
              {simExams.length > 0 && (
                <span className="text-sm font-mono font-bold text-violet-400">
                  → {graduationMetrics.projectedAvg.toFixed(2)}
                </span>
              )}
              {simExams.length > 0 && graduationMetrics.realCfu > 0 && (
                <span className={`text-xs font-mono font-bold ${graduationMetrics.avgDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  ({graduationMetrics.avgDelta >= 0 ? '+' : ''}{graduationMetrics.avgDelta.toFixed(2)})
                </span>
              )}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[var(--bg-input)] border border-violet-500/25">
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="text-[10px] uppercase font-bold tracking-wider text-violet-400">
                {t('stats.simulator.graduationBase')} (/110)
              </span>
              <label className="inline-flex items-center gap-1 text-[10px] font-mono text-[var(--text-muted)]">
                {isIt ? 'Tesi +' : 'Thesis +'}
                <input
                  type="number"
                  min={0}
                  max={11}
                  value={thesisBonus}
                  onChange={e => updateSettings({ thesisBonus: Math.max(0, Math.min(11, Number(e.target.value) || 0)) })}
                  className="w-10 bg-[var(--bg-main)] border border-[var(--border)] rounded px-1 py-0.5 text-center text-[var(--text-main)] font-bold outline-none focus:border-violet-500"
                />
              </label>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold font-mono text-[var(--text-main)]">
                {graduationMetrics.realCfu > 0 ? graduationMetrics.currentBase110.toFixed(2) : '—'}
              </span>
              {simExams.length > 0 && (
                <span className="text-sm font-mono font-bold text-violet-400">
                  → {graduationMetrics.projectedBase110.toFixed(2)}
                </span>
              )}
              {simExams.length > 0 && graduationMetrics.realCfu > 0 && (
                <span className={`text-xs font-mono font-bold ${graduationMetrics.baseDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  ({graduationMetrics.baseDelta >= 0 ? '+' : ''}{graduationMetrics.baseDelta.toFixed(2)})
                </span>
              )}
            </div>
            {graduationMetrics.realCfu > 0 && (
              <div className="text-[10px] font-mono text-[var(--text-muted)] mt-1">
                {isIt ? 'Voto finale stimato:' : 'Est. final grade:'}{' '}
                <strong className="text-emerald-400">
                  {(() => {
                    const finalScore = simExams.length > 0 ? graduationMetrics.projectedFinal110 : graduationMetrics.currentFinal110;
                    return finalScore >= 110.5 ? '110L' : `${Math.min(110, Math.round(finalScore))}/110`;
                  })()}
                </strong>
              </div>
            )}
          </div>

          <div className="p-4 rounded-xl bg-[var(--bg-input)] border border-[var(--border)]">
            <div className="flex justify-between items-center mb-1">
              <span className="text-[10px] uppercase font-bold tracking-wider text-[var(--text-muted)]">
                {t('stats.simulator.cfuProgress')}
              </span>
              <span className="text-xs font-mono font-bold text-violet-400">
                {graduationMetrics.cfuProgressPct}%
                {simExams.length > 0 && graduationMetrics.simCfuProgressPct !== graduationMetrics.cfuProgressPct && (
                  <span> → {graduationMetrics.simCfuProgressPct}%</span>
                )}
              </span>
            </div>
            <div className="text-lg font-bold font-mono text-[var(--text-main)] mb-2">
              {graduationMetrics.realCfu}
              {simExams.length > 0 && <span className="text-violet-400"> → {graduationMetrics.simTotalCfu}</span>}
              <span className="text-xs text-[var(--text-muted)]"> / {targetCfu} CFU</span>
            </div>
            <div className="h-1.5 w-full bg-[var(--bg-main)] rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-violet-600 to-indigo-500 rounded-full transition-all duration-500"
                style={{ width: `${graduationMetrics.simCfuProgressPct}%` }}
              />
            </div>
          </div>
        </div>

        {/* What-If Hypothetical Exam Builder */}
        <form onSubmit={handleAddSimExam} className="grid sm:grid-cols-12 gap-2.5 items-end p-4 rounded-xl bg-[var(--bg-main)]/50 border border-[var(--border)]">
          <div className="sm:col-span-4">
            <label className="text-[10px] uppercase font-bold text-[var(--text-muted)] block mb-1">{t('stats.simulator.hypotheticalExam')}</label>
            <input
              value={simLabel}
              onChange={e => setSimLabel(e.target.value)}
              placeholder={t('stats.simulator.examPlaceholder')}
              className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-lg px-3 py-2 text-xs text-[var(--text-main)] focus:border-violet-500 outline-none"
            />
          </div>

          <div className="sm:col-span-3">
            <label className="text-[10px] uppercase font-bold text-[var(--text-muted)] block mb-1">{t('projects.grade')} (18–30L)</label>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={18}
                max={30}
                disabled={simCumLaude}
                value={simCumLaude ? 30 : simGrade}
                onChange={e => setSimGrade(Number(e.target.value))}
                className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-lg px-2.5 py-2 text-xs font-mono font-bold text-[var(--text-main)] focus:border-violet-500 outline-none disabled:opacity-50"
              />
              <button
                type="button"
                onClick={() => setSimCumLaude(!simCumLaude)}
                className={`px-2.5 py-2 rounded-lg text-xs font-mono font-bold border transition-colors shrink-0 ${
                  simCumLaude
                    ? 'bg-amber-500/20 text-amber-400 border-amber-500/40'
                    : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border)] hover:text-[var(--text-main)]'
                }`}
              >
                30L
              </button>
            </div>
          </div>

          <div className="sm:col-span-2">
            <label className="text-[10px] uppercase font-bold text-[var(--text-muted)] block mb-1">CFU</label>
            <input
              type="number"
              min={1}
              max={30}
              value={simCfu}
              onChange={e => setSimCfu(Number(e.target.value))}
              className="w-full bg-[var(--bg-input)] border border-[var(--border)] rounded-lg px-2.5 py-2 text-xs font-mono font-bold text-[var(--text-main)] focus:border-violet-500 outline-none"
            />
          </div>

          <div className="sm:col-span-3 flex gap-1.5">
            <button
              type="submit"
              className="flex-1 py-2 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold flex items-center justify-center gap-1 transition-colors"
            >
              <Plus size={14} /> {t('stats.simulator.addSim')}
            </button>
            {simExams.length > 0 && (
              <button
                type="button"
                onClick={() => setSimExams([])}
                className="p-2 rounded-lg bg-[var(--bg-input)] border border-[var(--border)] text-[var(--text-muted)] hover:text-rose-400 transition-colors"
                title={t('focus.reset')}
              >
                <RotateCcw size={14} />
              </button>
            )}
          </div>
        </form>

        {/* Simulated Exams Pills */}
        {simExams.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-3">
            {simExams.map(ex => (
              <span
                key={ex.id}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-violet-500/10 border border-violet-500/25 text-xs text-[var(--text-main)]"
              >
                <span className="font-medium">{ex.label}</span>
                <span className="font-mono font-bold text-violet-400">{ex.cumLaude ? '30L' : ex.grade}</span>
                <span className="font-mono text-[10px] text-[var(--text-muted)]">{ex.cfu} CFU</span>
                <button
                  onClick={() => setSimExams(prev => prev.filter(item => item.id !== ex.id))}
                  className="text-[var(--text-muted)] hover:text-rose-400 transition-colors"
                >
                  <Trash2 size={12} />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* RADAR + METHODOLOGY */}
      <div className="grid lg:grid-cols-3 gap-6 sm:gap-8">
        <div className="lg:col-span-2 min-w-0">
          <div className="bg-[var(--bg-card)] p-4 sm:p-8 rounded-xl border border-[var(--border)] shadow-sm h-full min-h-[340px] sm:min-h-[400px] relative overflow-hidden">
            <h2 className="text-lg font-bold mb-6 text-[var(--text-main)] flex items-center gap-2">
              <Dna className="text-violet-500" size={20} /> {t('stats.dnaVisual')}
            </h2>

            {!hasData && (
              <div className="absolute inset-0 flex items-center justify-center bg-[var(--bg-card)]/50 backdrop-blur-sm z-10 rounded-xl">
                <div className="text-center">
                  <Lock size={32} className="mx-auto mb-2 text-[var(--text-muted)]" />
                  <p className="text-sm font-bold text-[var(--text-muted)]">{t('stats.lockedDNA')}</p>
                </div>
              </div>
            )}

            <div className="h-72 sm:h-80 w-full outline-none focus:outline-none overflow-hidden" style={{ minHeight: '288px' }}>
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} className="outline-none focus:outline-none">
                <RadarChart cx="50%" cy="50%" outerRadius="64%" data={radarData}>
                  <PolarGrid stroke="var(--border)" />
                  <PolarAngleAxis dataKey="subject" tick={{ fill: 'var(--text-muted)', fontSize: 10 }} />
                  <PolarRadiusAxis angle={30} domain={[0, 100]} tick={false} axisLine={false} />
                  <Radar
                    name="DNA"
                    dataKey="A"
                    stroke={accentPal.primary}
                    strokeWidth={2}
                    fill={accentPal.primary}
                    fillOpacity={0.3}
                  />
                  <Tooltip
                    formatter={(value: number) => formatStat(value)}
                    contentStyle={{ backgroundColor: 'var(--bg-card)', borderRadius: '8px', border: '1px solid var(--border)', color: 'var(--text-main)' }}
                  />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        <div className="bg-[var(--bg-card)] p-6 rounded-xl border border-[var(--border)] shadow-sm h-fit">
          <h2 className="text-lg font-bold mb-6 text-[var(--text-main)] flex items-center gap-2">
            <Microscope className="text-emerald-500" size={20} /> {t('stats.methodology')}
          </h2>

          <div className="space-y-4">
            {methodStats.length === 0 ? (
              <div className="text-center p-6 text-[var(--text-muted)] italic text-sm border border-dashed border-[var(--border)] rounded-lg">
                {t('stats.noData')}
              </div>
            ) : (
              methodStats.slice(0, 6).map((m) => (
                <div key={m.key} className="group">
                  <div className="flex justify-between items-center mb-1">
                    <div className="flex items-center gap-2 min-w-0">
                      {getMethodIcon(m.key)}
                      <span className="font-bold text-sm text-[var(--text-main)] truncate">{m.name}</span>
                    </div>
                    <span className="text-xs font-mono text-[var(--text-muted)] shrink-0">{m.countLabel}</span>
                  </div>

                  <div className="relative h-8 bg-[var(--bg-input)] rounded-lg overflow-hidden border border-[var(--border)] flex items-center px-3">
                    <div
                      className="absolute left-0 top-0 h-full bg-gradient-to-r from-violet-500/10 to-violet-500/20 transition-all duration-1000"
                      style={{ width: `${Math.max(4, Math.min(100, m.barPct))}%` }}
                    />
                    <div className="relative z-10 flex justify-between w-full text-xs">
                      <span className="text-[var(--text-muted)] font-medium">{m.metricLabel}</span>
                      <span className="font-bold text-violet-500">{m.valueLabel}</span>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="mt-6 pt-4 border-t border-[var(--border)]">
            <p className="text-[10px] text-[var(--text-muted)] leading-relaxed">
              <span className="font-bold text-emerald-500">{t('stats.tip')}:</span> {currentTip}
            </p>
          </div>
        </div>
      </div>

      {/* Badges Section */}
      <div className="mt-8">
        <div className="flex justify-between items-center mb-6">
          <h2 className="text-xl font-bold text-[var(--text-main)]">{t('stats.badges')}</h2>
          <button onClick={handleOpenBadges} className="text-xs text-violet-500 hover:underline">{t('stats.viewAll')}</button>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4 cursor-pointer" onClick={handleOpenBadges}>
          {allBadges.slice(0, 6).map((badge) => {
            const isUnlocked = userBadgeIds.has(badge.id);
            return (
              <div key={badge.id} className={`p-4 rounded-xl border flex flex-col items-center text-center transition-all shadow-sm relative ${isUnlocked ? 'bg-[var(--bg-card)] border-[var(--border)] hover:border-violet-500/30' : 'bg-[var(--bg-input)] border-[var(--border)] border-dashed opacity-70'}`}>
                <div className={`text-3xl mb-2 ${isUnlocked ? '' : 'grayscale blur-[1px]'}`}>{badge.icon}</div>
                {!isUnlocked && <div className="absolute inset-0 flex items-center justify-center"><Lock size={16} className="text-[var(--text-muted)]" /></div>}
                <div className="font-bold text-[var(--text-main)] text-sm">{badge.name}</div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default Stats;
