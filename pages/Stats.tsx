import React, { useState, useMemo, useEffect } from 'react';
import { useStudy } from '../context/StudyContext';
import { useAuth } from '../context/AuthContext';
import { Tooltip, ResponsiveContainer, Radar, RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis } from 'recharts';
import { Target, Clock, Zap, Award, Activity, Battery, Brain, Moon, Sun, Lock, X, Hexagon, GraduationCap, Dna, Microscope, BookOpen, Timer, Repeat, Layers, AlertTriangle, Flame, TrendingUp } from 'lucide-react';
import PageHeader from '../components/PageHeader';

const Stats = () => {
  const { stats, t, getAllBadges, triggerEasterEgg, sessions, tests, setIsSoundMenuOpen } = useStudy();
  const { user } = useAuth();
  
  const { dna } = stats;
  
  const [showBadgesModal, setShowBadgesModal] = useState(false);
  const [clickCount, setClickCount] = useState(0);
  const [currentTip, setCurrentTip] = useState("");

  const completedSessions = sessions.filter(s => s.completed);
  const hasData = completedSessions.length > 0;

  const handleOpenBadges = () => {
      setIsSoundMenuOpen(false); // Close sound menu to prevent overlap bugs
      setShowBadgesModal(true);
  };

  // --- HELPER: SMART FORMATTING ---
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
      return val.toFixed(1); // Default to 1 decimal for cleanliness
  };

  const radarData = useMemo(() => [
    { subject: t('stats.radar.attention'), A: Number(formatStat(dna.metrics.attention)), fullMark: 100 },
    { subject: t('stats.radar.memory'), A: Number(formatStat(dna.metrics.memory)), fullMark: 100 },
    { subject: t('stats.radar.energy'), A: Number(formatStat(dna.metrics.energy)), fullMark: 100 },
    { subject: t('stats.radar.consistency'), A: Number(formatStat(dna.metrics.consistency)), fullMark: 100 },
    { subject: t('stats.radar.efficiency'), A: Number(formatStat(dna.metrics.efficiency)), fullMark: 100 },
  ], [dna, formatStat, t]);

  const allBadges = getAllBadges();
  const userBadgeIds = new Set(user?.badges.map(b => b.id));
  const unlockedCount = userBadgeIds.size;
  const totalBadges = allBadges.length;

  // Formatting Total Hours for Dedication Card
  const totalHoursDisplay = stats.totalStudyMinutes > 0 ? (stats.totalStudyMinutes / 60).toFixed(1) + 'h' : '-';

  // --- AI GRADE PREDICTION: STRICTLY BASED ONLY ON ENTERED GRADES ---
  const gradePrediction = useMemo(() => {
      // Filter exclusively tests that have an actual entered grade or cum laude
      const gradedTests = tests.filter(t => 
          (t.grade !== undefined && t.grade !== null && !isNaN(Number(t.grade)) && Number(t.grade) > 0) || 
          Boolean(t.cumLaude)
      );

      // If no grades have been entered yet, strictly return 0 / none
      if (gradedTests.length === 0) {
          return {
              score: 0,
              currentActual: 0,
              confidence: 'none',
              base: 0,
              hasGrades: false
          };
      }

      // Sort chronologically by date if available, to analyze grade trajectory
      const sortedTests = [...gradedTests].sort((a, b) => {
          if (!a.date) return -1;
          if (!b.date) return 1;
          return new Date(a.date).getTime() - new Date(b.date).getTime();
      });

      // Extract normalized values (0 to 30) and weights (CFU)
      let weightedSum = 0;
      let totalWeights = 0;
      const normalizedValues: { val: number; weight: number }[] = [];

      sortedTests.forEach(t => {
          const max = Number(t.maxScore) && Number(t.maxScore) > 0 ? Number(t.maxScore) : 30;
          let gradeVal = 0;
          if (t.cumLaude) {
              gradeVal = 30.5; // Represent 30 e Lode
          } else {
              gradeVal = Number(t.grade);
          }
          const normalized = Math.min(30.5, (gradeVal / max) * 30);
          const weight = Number(t.cfu) && Number(t.cfu) > 0 ? Number(t.cfu) : 6;
          
          normalizedValues.push({ val: normalized, weight });
          weightedSum += normalized * weight;
          totalWeights += weight;
      });

      const weightedAverage = totalWeights > 0 ? weightedSum / totalWeights : 0;

      let prediction = weightedAverage;
      let confidence: 'High' | 'Medium' | 'Low' = 'Low';

      if (normalizedValues.length === 1) {
          // Exactly 1 grade entered: the prediction is that grade
          prediction = normalizedValues[0].val;
          confidence = 'Low';
      } else if (normalizedValues.length >= 2) {
          // Trend analysis strictly based on the sequence of entered grades
          const half = Math.floor(normalizedValues.length / 2);
          const firstHalf = normalizedValues.slice(0, half);
          const secondHalf = normalizedValues.slice(half);

          const sumFirst = firstHalf.reduce((acc, item) => acc + item.val * item.weight, 0);
          const wFirst = firstHalf.reduce((acc, item) => acc + item.weight, 0);
          const avgFirst = wFirst > 0 ? sumFirst / wFirst : weightedAverage;

          const sumSecond = secondHalf.reduce((acc, item) => acc + item.val * item.weight, 0);
          const wSecond = secondHalf.reduce((acc, item) => acc + item.weight, 0);
          const avgSecond = wSecond > 0 ? sumSecond / wSecond : weightedAverage;

          // Momentum delta derived strictly from entered grades (bounded to +/- 0.6 max)
          const momentum = Math.max(-0.6, Math.min(0.6, (avgSecond - avgFirst) * 0.35));
          
          // Weighted prediction: 70% weighted average + 30% recent performance + momentum
          prediction = (weightedAverage * 0.7) + (avgSecond * 0.3) + momentum;
          
          // Confidence based strictly on sample size of entered grades
          confidence = normalizedValues.length >= 4 ? 'High' : (normalizedValues.length >= 2 ? 'Medium' : 'Low');
      }

      // Hard clamp to valid academic grade bounds [18, 30.5]
      const clampedPrediction = Math.min(30.5, Math.max(18, Math.round(prediction * 10) / 10));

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
      case 'Night Owl': return t('stats.chronotypes.nightOwl');
      default: return t('stats.chronotypes.flexible');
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

  const getConfidenceBadge = (confidence: string) => {
    if (confidence === 'High') {
      return { label: t('stats.confidenceLevels.high'), color: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20' };
    }
    if (confidence === 'Medium') {
      return { label: t('stats.confidenceLevels.medium'), color: 'bg-blue-500/10 text-blue-500 border-blue-500/20' };
    }
    if (confidence === 'Low') {
      return { label: t('stats.confidenceLevels.low'), color: 'bg-amber-500/10 text-amber-500 border-amber-500/20' };
    }
    return { label: t('stats.confidenceLevels.none'), color: 'bg-zinc-500/10 text-zinc-400 border-zinc-500/20' };
  };

  const getChronotypeIcon = () => {
    if (dna.chronotype === 'Morning Lark') return <Sun size={20} className="text-amber-400" />;
    if (dna.chronotype === 'Night Owl') return <Moon size={20} className="text-indigo-400" />;
    return <Zap size={20} className="text-orange-400" />;
  };

  const getBurnoutColor = () => {
    if (dna.burnoutRisk === 'Critical') return 'text-violet-500';
    if (dna.burnoutRisk === 'High') return 'text-rose-500';
    if (dna.burnoutRisk === 'Moderate') return 'text-amber-500';
    return 'text-emerald-500';
  };

  const getBurnoutWidth = () => {
      switch (dna.burnoutRisk) {
          case 'Critical': return '100%';
          case 'High': return '75%';
          case 'Moderate': return '50%';
          default: return '25%';
      }
  };

  const handleLogoClick = () => {
      const newCount = clickCount + 1;
      setClickCount(newCount);
      if (newCount === 10) {
          triggerEasterEgg('click_spammer');
      }
  };

  // --- METHODOLOGY INSIGHTS LOGIC ---
  const methodStats = useMemo(() => {
      const counts: Record<string, { count: number, totalEff: number }> = {};
      
      completedSessions.forEach(s => {
          const method = s.preSession?.method || 'Pomodoro';
          if (!counts[method]) counts[method] = { count: 0, totalEff: 0 };
          counts[method].count += 1;
          counts[method].totalEff += (s.postSession?.efficiencyRating || 0);
      });

      return Object.entries(counts)
          .map(([name, data]) => ({
              name,
              count: data.count,
              avgEff: data.count > 0 ? (data.totalEff / data.count).toFixed(1) : '0'
          }))
          .sort((a, b) => b.count - a.count); 
  }, [sessions]);

  useEffect(() => {
    const tips = [
        t('stats.tips.0'), t('stats.tips.1'), t('stats.tips.2'), t('stats.tips.3'),
        t('stats.tips.4'), t('stats.tips.5'), t('stats.tips.6'), t('stats.tips.7')
    ];
    const metrics = [dna.metrics.attention, dna.metrics.memory, dna.metrics.consistency];
    const minMetricIdx = metrics.indexOf(Math.min(...metrics));
    const hour = new Date().getHours();
    const index = (hour + minMetricIdx) % tips.length;
    const finalTip = tips[index].startsWith('stats.tips') ? tips[0] : tips[index];
    setCurrentTip(finalTip);
  }, [dna, t]);

  const getMethodIcon = (name: string) => {
      switch(name) {
          case 'Pomodoro': return <Timer size={16} className="text-violet-500"/>;
          case 'Feynman': return <BookOpen size={16} className="text-emerald-500"/>;
          case 'Active Recall': return <Repeat size={16} className="text-blue-500"/>;
          case 'Blurting': return <Zap size={16} className="text-amber-500"/>;
          default: return <Layers size={16} className="text-[var(--text-muted)]"/>;
      }
  };

  // Focus Color Logic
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

  return (
    <div className="p-8 max-w-6xl mx-auto min-h-screen">
      {showBadgesModal && (
        <div
          onClick={() => setShowBadgesModal(false)}
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-fade-in"
        >
           <div
             onClick={(e) => e.stopPropagation()}
             className="bg-[var(--bg-card)] w-full max-w-4xl rounded-2xl border border-[var(--border)] shadow-2xl overflow-hidden max-h-[85vh] flex flex-col"
           >
              <div className="p-5 border-b border-[var(--border)] flex justify-between items-center bg-[var(--bg-card)] shrink-0">
                 <div>
                     <h2 className="text-xl font-bold text-[var(--text-main)] flex items-center gap-2">
                       <Award className="text-amber-500"/> {t('stats.badges')}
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
                     
                     {allBadges.filter(b => b.secret && !userBadgeIds.has(b.id)).map((b, i) => (
                         <div key={'secret-'+i} className="p-4 rounded-xl border border-[var(--border)] border-dashed flex flex-col items-center justify-center opacity-40 bg-[var(--bg-input)]">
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
            <div onClick={handleLogoClick} className="ml-2 cursor-pointer opacity-20 hover:opacity-100 transition-opacity">
                <Hexagon size={16} />
            </div>
        }
      />

      {!hasData && (
          <div className="mb-6 bg-blue-500/10 border border-blue-500/20 p-4 rounded-xl flex items-center gap-3 animate-slide-up">
              <AlertTriangle className="text-blue-500" size={20} />
              <div className="text-sm">
                  <span className="font-bold text-[var(--text-main)]">{t('stats.initializing')}</span>
                  <p className="text-[var(--text-muted)]">{t('stats.initMessage')}</p>
              </div>
          </div>
      )}

      {/* DNA & BURNOUT SECTION */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-8">
         <div className="bg-[var(--bg-card)] p-6 rounded-xl border border-[var(--border)] relative overflow-hidden group shadow-sm transition-colors flex flex-col justify-between">
            <div className="absolute top-0 right-0 p-3 opacity-10 group-hover:opacity-20 transition-opacity text-[var(--text-main)]">
               <Activity size={64} />
            </div>
            <div>
                <div className="flex items-center gap-2 mb-2 font-medium text-[var(--text-muted)] text-xs uppercase tracking-wider">
                    <Brain size={14} /> {t('stats.dna')}
                </div>
                <div className="flex items-center gap-3 mb-2">
                    {hasData ? getChronotypeIcon() : <div className="w-5 h-5 rounded-full bg-[var(--bg-input)] animate-pulse"></div>}
                    <span className="text-xl font-bold text-[var(--text-main)]">
                        {hasData ? getChronotypeLabel(dna.chronotype) : t('stats.calibrating')}
                    </span>
                </div>
            </div>
            <p className="text-xs text-[var(--text-muted)]">{hasData ? t('stats.peak') : t('stats.pending')}</p>
         </div>

         <div className="bg-[var(--bg-card)] p-6 rounded-xl border border-[var(--border)] shadow-sm flex flex-col justify-between">
            <div>
                <div className="flex items-center gap-2 mb-2 font-medium text-[var(--text-muted)] text-xs uppercase tracking-wider">
                    <Battery size={14} /> {t('stats.burnout')}
                </div>
                <div className={`text-xl font-bold mb-1 ${hasData ? getBurnoutColor() : 'text-[var(--text-muted)]'}`}>
                    {hasData ? getBurnoutLabel(dna.burnoutRisk) : t('stats.stable')}
                </div>
            </div>
            <div className="w-full bg-[var(--bg-input)] h-1.5 rounded-full mt-2 overflow-hidden">
               <div className={`h-1.5 rounded-full transition-all duration-700 ${hasData ? getBurnoutColor().replace('text-', 'bg-') : 'bg-emerald-500'}`} style={{width: hasData ? getBurnoutWidth() : '5%'}}></div>
            </div>
         </div>

         <div className="bg-[var(--bg-card)] p-6 rounded-xl border border-[var(--border)] shadow-sm flex flex-col justify-between">
            <div className="flex items-center gap-2 mb-2 font-medium text-[var(--text-muted)] text-xs uppercase tracking-wider">
               <Target size={14} /> {t('stats.focusSpan')}
            </div>
            <div className={`text-xl font-bold ${hasData ? getFocusColor(dna.averageSessionDuration) : 'text-[var(--text-main)]'}`}>
                {hasData ? `${dna.averageSessionDuration} ${t('settings.minutes')}` : "--"}
            </div>
         </div>

         {/* AI GRADE PREDICTOR */}
         <div className="bg-[var(--bg-card)] p-6 rounded-xl border border-[var(--border)] shadow-sm flex flex-col justify-between relative overflow-hidden">
            <div className="absolute right-0 top-0 p-3 opacity-5 text-emerald-500">
                <TrendingUp size={64} />
            </div>
            <div>
                <div className="flex items-center gap-2 mb-2 font-medium text-[var(--text-muted)] text-xs uppercase tracking-wider">
                    <GraduationCap size={14} /> {t('stats.aiPredicted')}
                </div>
                <div className="flex items-end gap-2">
                    <div className={`text-3xl font-bold ${gradePrediction.hasGrades && gradePrediction.score >= 24 ? 'text-emerald-500' : gradePrediction.hasGrades && gradePrediction.score >= 18 ? 'text-[var(--text-main)]' : 'text-amber-500'}`}>
                        {gradePrediction.hasGrades ? formatStat(gradePrediction.score) : "-"}
                    </div>
                    {gradePrediction.hasGrades && <span className="text-sm text-[var(--text-muted)] mb-1">/30</span>}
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
                        {t('stats.currentAvg')}: <span className="text-[var(--text-main)]">{formatStat(gradePrediction.currentActual)}</span>
                    </div>
                ) : (
                    <p className="text-[9px] text-[var(--text-muted)] leading-tight opacity-75">
                        {t('stats.noGradesHint')}
                    </p>
                )}
            </div>
         </div>
      </div>

      {/* METRICS GRID */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4 mb-8">
        {[
          { icon: Target, label: t('stats.focus'), val: hasData ? `${stats.focusScore}%` : '-', sub: t('stats.distractionFree'), color: 'text-blue-500' },
          { icon: Clock, label: t('stats.discipline'), val: hasData ? `${stats.disciplineScore}%` : '-', sub: t('stats.tasksAndConsistency'), color: 'text-violet-500' },
          { icon: Zap, label: t('stats.efficiency'), val: hasData ? `${(stats.efficiencyScore / 10).toFixed(1)}/10` : '-', sub: t('stats.avgRating'), color: 'text-emerald-500' },
          { icon: GraduationCap, label: t('stats.avgGrade'), val: stats.averageGrade > 0 ? formatStat(stats.averageGrade) : 'N/A', sub: t('stats.weightedOutOf30'), color: 'text-rose-500' },
          { icon: Flame, label: t('stats.streak'), val: `${stats.streak} ${t('stats.days')}`, sub: t('stats.dailyHabit'), color: 'text-orange-500' },
          { icon: Award, label: t('stats.dedication'), val: totalHoursDisplay, sub: t('stats.totalStudyTime'), color: 'text-amber-500' }
        ].map((item, idx) => (
          <div key={idx} className="bg-[var(--bg-card)] p-6 rounded-xl border border-[var(--border)] shadow-sm">
            <div className={`flex items-center gap-2 mb-2 font-medium ${item.color}`}>
              <item.icon size={18} /> {item.label}
            </div>
            <div className="text-2xl font-bold text-[var(--text-main)]">{item.val}</div>
            <p className="text-xs text-[var(--text-muted)] mt-1">{item.sub}</p>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-3 gap-8">
        
        {/* Main Chart Column - Radar */}
        <div className="lg:col-span-2">
             {/* Study DNA Radar Chart */}
             <div className="bg-[var(--bg-card)] p-8 rounded-xl border border-[var(--border)] shadow-sm h-full min-h-[400px] relative">
                <h2 className="text-lg font-bold mb-6 text-[var(--text-main)] flex items-center gap-2">
                    <Dna className="text-violet-500" size={20}/> {t('stats.dnaVisual')}
                </h2>
                
                {!hasData && (
                    <div className="absolute inset-0 flex items-center justify-center bg-[var(--bg-card)]/50 backdrop-blur-sm z-10">
                        <div className="text-center">
                            <Lock size={32} className="mx-auto mb-2 text-[var(--text-muted)]"/>
                            <p className="text-sm font-bold text-[var(--text-muted)]">{t('stats.lockedDNA')}</p>
                        </div>
                    </div>
                )}

                <div className="h-80 w-full outline-none focus:outline-none" style={{ minHeight: '320px', height: '320px' }}>
                    <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} className="outline-none focus:outline-none">
                        <RadarChart cx="50%" cy="50%" outerRadius="80%" data={radarData}>
                            <PolarGrid stroke="var(--border)" />
                            <PolarAngleAxis dataKey="subject" tick={{ fill: 'var(--text-muted)', fontSize: 12 }} />
                            <PolarRadiusAxis angle={30} domain={[0, 100]} tick={false} axisLine={false} />
                            <Radar
                                name="DNA"
                                dataKey="A"
                                stroke="#8b5cf6"
                                strokeWidth={2}
                                fill="#8b5cf6"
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

        {/* Methodology Insights */}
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
                 methodStats.slice(0, 5).map((m, i) => (
                    <div key={i} className="group">
                        <div className="flex justify-between items-center mb-1">
                            <div className="flex items-center gap-2">
                                {getMethodIcon(m.name)}
                                <span className="font-bold text-sm text-[var(--text-main)]">{m.name}</span>
                            </div>
                            <span className="text-xs font-mono text-[var(--text-muted)]">{m.count} {t('stats.sessions')}</span>
                        </div>
                        
                        <div className="relative h-8 bg-[var(--bg-input)] rounded-lg overflow-hidden border border-[var(--border)] flex items-center px-3">
                             <div 
                                className="absolute left-0 top-0 h-full bg-gradient-to-r from-violet-500/10 to-violet-500/20 transition-all duration-1000" 
                                style={{width: `${(parseFloat(m.avgEff) / 10) * 100}%`}}
                             ></div>
                             <div className="relative z-10 flex justify-between w-full text-xs">
                                 <span className="text-[var(--text-muted)] font-medium">{t('stats.efficiency')} {t('stats.rating')}</span>
                                 <span className="font-bold text-violet-500">{m.avgEff}/10</span>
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
        
        {/* Logic: Show ALL badges. If unlocked, full color. If locked, grayscale + lock icon */}
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4 cursor-pointer" onClick={handleOpenBadges}>
          {allBadges.slice(0, 6).map((badge) => {
             const isUnlocked = userBadgeIds.has(badge.id);
             return (
               <div key={badge.id} className={`p-4 rounded-xl border flex flex-col items-center text-center transition-all shadow-sm relative ${isUnlocked ? 'bg-[var(--bg-card)] border-[var(--border)] hover:border-violet-500/30' : 'bg-[var(--bg-input)] border-[var(--border)] border-dashed opacity-70'}`}>
                  <div className={`text-3xl mb-2 ${isUnlocked ? '' : 'grayscale blur-[1px]'}`}>{badge.icon}</div>
                  {!isUnlocked && <div className="absolute inset-0 flex items-center justify-center"><Lock size={16} className="text-[var(--text-muted)]"/></div>}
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