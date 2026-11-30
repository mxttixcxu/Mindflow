export interface CoachActionTask {
  title: string;
  date?: string;
  priority?: 'low' | 'medium' | 'high';
  testId?: string;
}

export interface CoachActionTest {
  title: string;
  subject?: string;
  date?: string;
  cfu?: number;
}

export interface CoachActionProject {
  title: string;
  deadline?: string;
  subtasks?: string[];
}

export interface CoachActionSession {
  title: string;
  date?: string;
  durationMinutes?: number;
  method?: string;
  testId?: string;
}

export interface CoachActionRescheduleTask {
  taskId: string;
  newDate?: string;
  newTitle?: string;
  newPriority?: 'low' | 'medium' | 'high';
  reason?: string;
}

export interface CoachActionRescheduleSession {
  sessionId: string;
  newDate?: string;
  newDurationMinutes?: number;
  reason?: string;
}

export interface CoachActionDeleteTask {
  taskId: string;
  reason?: string;
}

export interface CoachActionPlan {
  summary?: string;
  tasks?: CoachActionTask[];
  tests?: CoachActionTest[];
  projects?: CoachActionProject[];
  sessions?: CoachActionSession[];
  rescheduleTasks?: CoachActionRescheduleTask[];
  rescheduleSessions?: CoachActionRescheduleSession[];
  deleteTasks?: CoachActionDeleteTask[];
}

export interface ParsedCoachMessage {
  cleanText: string;
  actionPlan: CoachActionPlan | null;
  isStreamingActions: boolean;
}

const COMPLETE_BLOCK_REGEX = /```mindflow-actions\s*([\s\S]*?)```/gi;
const OPEN_BLOCK_REGEX = /```mindflow-actions[\s\S]*$/i;

function safeParseActionJSON(raw: string): any {
  const cleaned = raw.trim().replace(/,\s*([}\]])/g, '$1'); // Tolerate trailing commas from LLM
  try {
    return JSON.parse(cleaned);
  } catch {
    const first = cleaned.indexOf('{');
    const last = cleaned.lastIndexOf('}');
    if (first !== -1 && last > first) {
      return JSON.parse(cleaned.slice(first, last + 1).replace(/,\s*([}\]])/g, '$1'));
    }
    throw new Error('Invalid JSON');
  }
}

export function extractCoachActions(text: string): ParsedCoachMessage {
  if (!text) return { cleanText: '', actionPlan: null, isStreamingActions: false };

  const allMatches = Array.from(text.matchAll(COMPLETE_BLOCK_REGEX));
  if (allMatches.length > 0) {
    const cleanText = text.replace(COMPLETE_BLOCK_REGEX, '').trim();
    const tasks: CoachActionTask[] = [];
    const tests: CoachActionTest[] = [];
    const projects: CoachActionProject[] = [];
    const sessions: CoachActionSession[] = [];
    const rescheduleTasks: CoachActionRescheduleTask[] = [];
    const rescheduleSessions: CoachActionRescheduleSession[] = [];
    const deleteTasks: CoachActionDeleteTask[] = [];
    let summary: string | undefined;

    for (const match of allMatches) {
      const rawJson = match[1].trim();
      try {
        const parsed = safeParseActionJSON(rawJson);
        if (!summary && typeof parsed.summary === 'string' && parsed.summary.trim()) {
          summary = parsed.summary.trim();
        }
        if (Array.isArray(parsed.tasks)) {
          parsed.tasks
            .filter((t: any) => t && typeof t.title === 'string' && t.title.trim())
            .forEach((t: any) => tasks.push({
              title: t.title.trim(),
              date: typeof t.date === 'string' ? t.date : undefined,
              priority: ['low', 'medium', 'high'].includes(String(t.priority).toLowerCase())
                ? (String(t.priority).toLowerCase() as 'low' | 'medium' | 'high')
                : 'medium',
              testId: typeof t.testId === 'string' && t.testId.trim() ? t.testId.trim() : undefined,
            }));
        }
        if (Array.isArray(parsed.tests)) {
          parsed.tests
            .filter((t: any) => t && typeof t.title === 'string' && t.title.trim())
            .forEach((t: any) => tests.push({
              title: t.title.trim(),
              subject: typeof t.subject === 'string' ? t.subject.trim() : undefined,
              date: typeof t.date === 'string' && t.date.trim() ? t.date.trim() : undefined,
              cfu: Number(t.cfu) > 0 ? Number(t.cfu) : 6,
            }));
        }
        if (Array.isArray(parsed.projects)) {
          parsed.projects
            .filter((p: any) => p && typeof p.title === 'string' && p.title.trim())
            .forEach((p: any) => projects.push({
              title: p.title.trim(),
              deadline: typeof p.deadline === 'string' && p.deadline.trim() ? p.deadline.trim() : undefined,
              subtasks: Array.isArray(p.subtasks)
                ? p.subtasks
                    .map((s: any) => (typeof s === 'string' ? s.trim() : typeof s?.title === 'string' ? s.title.trim() : ''))
                    .filter(Boolean)
                : [],
            }));
        }
        if (Array.isArray(parsed.sessions)) {
          parsed.sessions
            .filter((s: any) => s && typeof s.title === 'string' && s.title.trim())
            .forEach((s: any) => sessions.push({
              title: s.title.trim(),
              date: typeof s.date === 'string' ? s.date : undefined,
              durationMinutes: Number(s.durationMinutes) > 0 ? Math.min(180, Number(s.durationMinutes)) : 25,
              method: typeof s.method === 'string' && s.method.trim() ? s.method.trim() : 'Pomodoro',
              testId: typeof s.testId === 'string' && s.testId.trim() ? s.testId.trim() : undefined,
            }));
        }
        if (Array.isArray(parsed.rescheduleTasks)) {
          parsed.rescheduleTasks
            .map((r: any) => {
              const taskId = String(r?.taskId || r?.id || '').trim();
              const newDate = typeof (r?.newDate || r?.date) === 'string' ? String(r.newDate || r.date).trim() : undefined;
              const newTitle = typeof (r?.newTitle || r?.title) === 'string' ? String(r.newTitle || r.title).trim() : undefined;
              const rawPrio = String(r?.newPriority || r?.priority || '').toLowerCase();
              const newPriority = ['low', 'medium', 'high'].includes(rawPrio)
                ? (rawPrio as 'low' | 'medium' | 'high')
                : undefined;
              const reason = typeof r?.reason === 'string' && r.reason.trim() ? r.reason.trim() : undefined;
              return { taskId, newDate, newTitle, newPriority, reason };
            })
            .filter((r: CoachActionRescheduleTask) => Boolean(r.taskId && (r.newDate || r.newTitle || r.newPriority)))
            .forEach((r: CoachActionRescheduleTask) => rescheduleTasks.push(r));
        }
        if (Array.isArray(parsed.rescheduleSessions)) {
          parsed.rescheduleSessions
            .map((r: any) => {
              const sessionId = String(r?.sessionId || r?.id || '').trim();
              const newDate = typeof (r?.newDate || r?.date) === 'string' ? String(r.newDate || r.date).trim() : undefined;
              const rawDur = Number(r?.newDurationMinutes ?? r?.durationMinutes);
              const newDurationMinutes = rawDur > 0 ? Math.min(180, Math.round(rawDur)) : undefined;
              const reason = typeof r?.reason === 'string' && r.reason.trim() ? r.reason.trim() : undefined;
              return { sessionId, newDate, newDurationMinutes, reason };
            })
            .filter((r: CoachActionRescheduleSession) => Boolean(r.sessionId && (r.newDate || r.newDurationMinutes)))
            .forEach((r: CoachActionRescheduleSession) => rescheduleSessions.push(r));
        }
        if (Array.isArray(parsed.deleteTasks)) {
          parsed.deleteTasks
            .map((d: any) => ({
              taskId: String(typeof d === 'string' ? d : (d?.taskId || d?.id || '')).trim(),
              reason: typeof d?.reason === 'string' && d.reason.trim() ? d.reason.trim() : undefined,
            }))
            .filter((d: CoachActionDeleteTask) => Boolean(d.taskId))
            .forEach((d: CoachActionDeleteTask) => deleteTasks.push(d));
        }
      } catch {
        // Ignore malformed block and keep parsing remaining blocks
      }
    }

    const hasItems =
      tasks.length > 0 ||
      tests.length > 0 ||
      projects.length > 0 ||
      sessions.length > 0 ||
      rescheduleTasks.length > 0 ||
      rescheduleSessions.length > 0 ||
      deleteTasks.length > 0;
    return {
      cleanText,
      actionPlan: hasItems
        ? { summary, tasks, tests, projects, sessions, rescheduleTasks, rescheduleSessions, deleteTasks }
        : null,
      isStreamingActions: false,
    };
  }

  if (OPEN_BLOCK_REGEX.test(text)) {
    return {
      cleanText: text.replace(OPEN_BLOCK_REGEX, '').trim(),
      actionPlan: null,
      isStreamingActions: true,
    };
  }

  return { cleanText: text, actionPlan: null, isStreamingActions: false };
}
