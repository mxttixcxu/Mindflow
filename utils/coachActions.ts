export interface CoachActionTask {
  title: string;
  date?: string;
  priority?: 'low' | 'medium' | 'high';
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

export interface CoachActionPlan {
  summary?: string;
  tasks?: CoachActionTask[];
  tests?: CoachActionTest[];
  projects?: CoachActionProject[];
}

export interface ParsedCoachMessage {
  cleanText: string;
  actionPlan: CoachActionPlan | null;
  isStreamingActions: boolean;
}

const COMPLETE_BLOCK_REGEX = /```mindflow-actions\s*([\s\S]*?)```/i;
const OPEN_BLOCK_REGEX = /```mindflow-actions[\s\S]*$/i;

export function extractCoachActions(text: string): ParsedCoachMessage {
  if (!text) return { cleanText: '', actionPlan: null, isStreamingActions: false };

  const match = text.match(COMPLETE_BLOCK_REGEX);
  if (match) {
    const rawJson = match[1].trim();
    const cleanText = text.replace(COMPLETE_BLOCK_REGEX, '').trim();
    try {
      const parsed = JSON.parse(rawJson);
      const tasks: CoachActionTask[] = Array.isArray(parsed.tasks)
        ? parsed.tasks
            .filter((t: any) => t && typeof t.title === 'string' && t.title.trim())
            .map((t: any) => ({
              title: t.title.trim(),
              date: typeof t.date === 'string' ? t.date : undefined,
              priority: ['low', 'medium', 'high'].includes(String(t.priority).toLowerCase())
                ? (String(t.priority).toLowerCase() as 'low' | 'medium' | 'high')
                : 'medium',
            }))
        : [];
      const tests: CoachActionTest[] = Array.isArray(parsed.tests)
        ? parsed.tests
            .filter((t: any) => t && typeof t.title === 'string' && t.title.trim())
            .map((t: any) => ({
              title: t.title.trim(),
              subject: typeof t.subject === 'string' ? t.subject.trim() : undefined,
              date: typeof t.date === 'string' ? t.date : undefined,
              cfu: Number(t.cfu) > 0 ? Number(t.cfu) : 6,
            }))
        : [];
      const projects: CoachActionProject[] = Array.isArray(parsed.projects)
        ? parsed.projects
            .filter((p: any) => p && typeof p.title === 'string' && p.title.trim())
            .map((p: any) => ({
              title: p.title.trim(),
              deadline: typeof p.deadline === 'string' ? p.deadline : undefined,
              subtasks: Array.isArray(p.subtasks)
                ? p.subtasks.filter((s: any) => typeof s === 'string' && s.trim()).map((s: string) => s.trim())
                : [],
            }))
        : [];

      const hasItems = tasks.length > 0 || tests.length > 0 || projects.length > 0;
      return {
        cleanText,
        actionPlan: hasItems
          ? {
              summary: typeof parsed.summary === 'string' ? parsed.summary.trim() : undefined,
              tasks,
              tests,
              projects,
            }
          : null,
        isStreamingActions: false,
      };
    } catch {
      return { cleanText, actionPlan: null, isStreamingActions: false };
    }
  }

  // While streaming: hide partial ```mindflow-actions block cleanly
  if (OPEN_BLOCK_REGEX.test(text)) {
    return {
      cleanText: text.replace(OPEN_BLOCK_REGEX, '').trim(),
      actionPlan: null,
      isStreamingActions: true,
    };
  }

  return { cleanText: text, actionPlan: null, isStreamingActions: false };
}
