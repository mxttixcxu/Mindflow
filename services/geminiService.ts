import { StudyDNA, Attachment, QuizQuestion, QuizEvaluation, Test, OcclusionMask, WrittenExamMode, ExamDifficulty } from '../types';
import { dbService } from './DatabaseService';
import { syncService } from './SyncService';

const getLocalDate = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// Track Render cold starts (>3.5s waiting for first response byte) so ServerWakeBanner can inform the user
let activeSlowRequests = 0;
function emitWakeStatus(waking: boolean) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('mindflow-server-wake', { detail: { waking } }));
  }
}

let sessionRefreshInFlight: Promise<boolean> | null = null;

/**
 * Quietly refreshes the HttpOnly `mindflow_session` cookie using the logged-in user's
 * local credential hash so authenticated `/api/gemini/*` and `/api/vault/*` calls succeed seamlessly.
 */
export async function ensureServerSessionCookie(): Promise<boolean> {
  if (sessionRefreshInFlight) return sessionRefreshInFlight;
  sessionRefreshInFlight = (async () => {
    try {
      const uid = localStorage.getItem('mindflow_user_id');
      if (!uid) return false;
      const userRec = dbService.getUserById(uid);
      if (!userRec) return false;
      const hash = dbService.getUserPasswordHash(userRec);
      if (!hash) return false;

      const authRes = await syncService.remoteAuth(userRec.email, hash, Date.now(), { isHash: true });
      if (authRes.found && authRes.authorized) return true;
      if (!authRes.found && !authRes.networkError && !authRes.serverOutdated) {
        const bundle = dbService.exportUserBundle(uid);
        if (bundle) {
          const pushRes = await syncService.pushBundle(bundle);
          return Boolean(pushRes.ok);
        }
      }
      return false;
    } catch {
      return false;
    } finally {
      sessionRefreshInFlight = null;
    }
  })();
  return sessionRefreshInFlight;
}

export async function fetchWithWakeTracking(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  let triggeredSlow = false;
  const timer = setTimeout(() => {
    triggeredSlow = true;
    activeSlowRequests++;
    emitWakeStatus(true);
  }, 3500);

  const mergedInit: RequestInit = { credentials: 'same-origin', ...(init || {}) };

  try {
    let res = await fetch(input, mergedInit);
    if (res.status === 401 && !mergedInit.signal?.aborted) {
      const refreshed = await ensureServerSessionCookie();
      if (refreshed && !mergedInit.signal?.aborted) {
        res = await fetch(input, mergedInit);
      }
    }
    return res;
  } finally {
    clearTimeout(timer);
    if (triggeredSlow) {
      activeSlowRequests = Math.max(0, activeSlowRequests - 1);
      if (activeSlowRequests === 0) emitWakeStatus(false);
    }
  }
}

async function postJson<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetchWithWakeTracking(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });

  const rawText = await res.text();
  let data: any = {};
  try {
    data = rawText ? JSON.parse(rawText) : {};
  } catch {
    data = {};
  }

  if (!res.ok) {
    if (res.status === 404 && !data?.error) {
      throw new Error(`Endpoint AI non trovato (404 su ${url}). Riavvia il server o verifica il deploy.`);
    }
    throw new Error(data?.error || `AI request failed (${res.status})`);
  }
  return data as T;
}

export const generateChatTitle = async (message: string): Promise<string> => {
  const clean = message.replace(/[*_#]/g, '').trim();
  const words = clean.split(' ').slice(0, 6);
  const title = words.join(' ').replace(/[^\w\s\p{L}]/gu, '');
  if (!title) return 'New Chat';
  return title.charAt(0).toUpperCase() + title.slice(1);
};

export const parseBrainstormInput = async (
  input: string,
  options?: {
    existingProjects?: { id: string; title: string; deadline?: string }[];
    existingTests?: { id: string; title: string; subject?: string; date?: string }[];
    files?: { base64: string; mimeType: string }[];
    fileUris?: { uri: string; mimeType: string }[];
  }
) => {
  return postJson<{ tasks: any[]; tests: any[]; projects: any[] }>('/api/gemini/brainstorm', {
    input,
    localDate: getLocalDate(),
    existingProjects: options?.existingProjects,
    existingTests: options?.existingTests,
    files: options?.files,
    fileUris: options?.fileUris,
  });
};

export type FlashcardCoverageDepth = 'standard' | 'complete' | 'exhaustive';

export interface FlashcardProgressEvent {
  phase: 'analyzing' | 'mapped' | 'generating';
  completedBatches: number;
  totalBatches: number;
  totalConcepts: number;
  currentSection?: string;
  cardsCount: number;
  sections?: string[];
}

export interface FlashcardGenerationOptions {
  coverageDepth?: FlashcardCoverageDepth;
  cardStyle?: 'standard' | 'cloze';
  existingFronts?: string[];
  fileUris?: { uri: string; mimeType: string }[];
  signal?: AbortSignal;
}

export const generateFlashcards = async (
  files: { base64: string; mimeType: string }[],
  language: string = 'en',
  topicOrNotes?: string,
  options?: FlashcardGenerationOptions
) => {
  const result = await postJson<{ front: string; back: string }[]>('/api/gemini/flashcards', {
    files,
    fileUris: options?.fileUris,
    language,
    topicOrNotes,
    coverageDepth: options?.coverageDepth,
    cardStyle: options?.cardStyle,
    existingFronts: options?.existingFronts,
  }, options?.signal);
  return Array.isArray(result) ? result : [];
};

export const generateFlashcardsStream = async (
  files: { base64: string; mimeType: string }[],
  language: string = 'en',
  topicOrNotes: string | undefined,
  options: FlashcardGenerationOptions | undefined,
  onProgress?: (event: FlashcardProgressEvent) => void
): Promise<{
  cards: { front: string; back: string }[];
  meta?: { sectionsCount: number; conceptsCount: number; depth: FlashcardCoverageDepth };
}> => {
  const response = await fetchWithWakeTracking('/api/gemini/flashcards/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: options?.signal,
    body: JSON.stringify({
      files,
      fileUris: options?.fileUris,
      language,
      topicOrNotes,
      coverageDepth: options?.coverageDepth || 'exhaustive',
      cardStyle: options?.cardStyle || 'standard',
      existingFronts: options?.existingFronts,
    }),
  });

  // Only fall back to non-streaming when the stream route is unavailable (404/405/501).
  // Never double-execute a full Gemini generation on 4xx or 500/502/504 timeouts!
  if (!response.ok) {
    if (response.status === 404 || response.status === 405 || response.status === 501) {
      const cards = await generateFlashcards(files, language, topicOrNotes, options);
      return { cards };
    }
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData?.error || `Flashcards error (${response.status})`);
  }

  if (!response.body) {
    const cards = await generateFlashcards(files, language, topicOrNotes, options);
    return { cards };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalCards: { front: string; back: string }[] | null = null;
  let finalMeta: { sectionsCount: number; conceptsCount: number; depth: FlashcardCoverageDepth } | undefined;

  const processEventChunk = (eventChunk: string) => {
    const lines = eventChunk.split('\n');
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      const jsonStr = line.slice(6).trim();
      if (!jsonStr) continue;
      let payload: any;
      try {
        payload = JSON.parse(jsonStr);
      } catch {
        continue;
      }
      if (payload.type === 'error' || payload.error) {
        throw new Error(payload.error || 'Flashcard generation failed.');
      }
      if (payload.type === 'progress' && onProgress) {
        onProgress({
          phase: payload.phase,
          completedBatches: payload.completedBatches || 0,
          totalBatches: payload.totalBatches || 0,
          totalConcepts: payload.totalConcepts || 0,
          currentSection: payload.currentSection,
          cardsCount: payload.cardsCount || 0,
          sections: payload.sections,
        });
      }
      if (payload.type === 'done') {
        finalCards = Array.isArray(payload.cards) ? payload.cards : [];
        finalMeta = payload.meta;
      }
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split('\n\n');
    buffer = events.pop() || '';
    for (const event of events) {
      processEventChunk(event);
    }
  }
  if (buffer.trim()) processEventChunk(buffer);

  if (finalCards !== null) {
    return { cards: finalCards, meta: finalMeta };
  }
  throw new Error('Flashcard stream closed unexpectedly.');
};

export const generateQuiz = async (
  files: { base64: string; mimeType: string }[],
  language: string = 'en',
  context?: {
    pastTests?: Test[];
    topicOrNotes?: string;
    weakTopics?: string[];
    fileUris?: { uri: string; mimeType: string }[];
    examMode?: WrittenExamMode;
    difficulty?: ExamDifficulty;
    signal?: AbortSignal;
  }
): Promise<QuizQuestion[]> => {
  const result = await postJson<QuizQuestion[]>('/api/gemini/quiz', {
    files,
    fileUris: context?.fileUris,
    language,
    topicOrNotes: context?.topicOrNotes,
    weakTopics: context?.weakTopics,
    examMode: context?.examMode || 'standard',
    difficulty: context?.difficulty || 'same',
  }, context?.signal);
  return Array.isArray(result) ? result : [];
};

export const evaluateQuiz = async (
  files: any[],
  questions: QuizQuestion[],
  answers: any,
  language: string = 'en',
  fileUris?: { uri: string; mimeType: string }[],
  examMode: WrittenExamMode = 'standard',
  signal?: AbortSignal
): Promise<QuizEvaluation> => {
  const result = await postJson<QuizEvaluation>('/api/gemini/evaluate-quiz', {
    files,
    fileUris,
    questions,
    answers,
    language,
    examMode,
  }, signal);
  return {
    score: typeof result.score === 'number' ? result.score : 0,
    overallFeedback: result.overallFeedback || 'Evaluation could not be fully generated.',
    corrections: Array.isArray(result.corrections) ? result.corrections : [],
  };
};

export interface CoachContextPayload {
  tasks: any[];
  tests: any[];
  projects: any[];
  sessions?: any[];
  quizAttempts?: any[];
  dna?: StudyDNA;
  decksSummary?: { totalDecks: number; dueToday: number; leechCards: string[] };
}

export const getCoachResponse = async (
  history: { role: string; text: string; attachments?: Attachment[] }[],
  message: string,
  contextData?: CoachContextPayload,
  currentAttachments?: Attachment[],
  language: string = 'en',
  vaultFiles?: { uri?: string; base64?: string; mimeType: string; fileName?: string }[]
): Promise<{ text: string; attachments?: Attachment[]; interactionId?: string }> => {
  try {
    const result = await postJson<{ text: string; interactionId?: string }>('/api/gemini/chat', {
      history,
      message,
      contextData,
      currentAttachments,
      vaultFiles,
      language,
      localDate: getLocalDate(),
    });
    return { text: result.text || '', interactionId: result.interactionId };
  } catch (error: any) {
    return { text: `⚠️ Error: ${error.message}` };
  }
};

export const getCoachResponseStream = async (
  history: { role: string; text: string; attachments?: Attachment[] }[],
  message: string,
  contextData: CoachContextPayload | undefined,
  currentAttachments: Attachment[] | undefined,
  language: string = 'en',
  onChunk: (accumulatedText: string) => void,
  options?: {
    previousInteractionId?: string;
    vaultFiles?: { uri?: string; base64?: string; mimeType: string; fileName?: string }[];
    signal?: AbortSignal;
  }
): Promise<{ text: string; attachments?: Attachment[]; interactionId?: string }> => {
  const response = await fetchWithWakeTracking('/api/gemini/chat/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: options?.signal,
    body: JSON.stringify({
      history,
      message,
      contextData,
      currentAttachments,
      vaultFiles: options?.vaultFiles,
      previousInteractionId: options?.previousInteractionId,
      language,
      localDate: getLocalDate(),
    }),
  });

  if (!response.ok) {
    if (response.status === 404 || response.status === 405 || response.status === 501) {
      return getCoachResponse(history, message, contextData, currentAttachments, language, options?.vaultFiles);
    }
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData?.error || `AI request failed (${response.status})`);
  }

  if (!response.body) {
    return getCoachResponse(history, message, contextData, currentAttachments, language, options?.vaultFiles);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let accumulated = '';
  let interactionId: string | undefined;

  const processEvent = (event: string) => {
    const lines = event.split('\n');
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      const jsonStr = line.slice(6).trim();
      if (!jsonStr) continue;
      let payload: any;
      try {
        payload = JSON.parse(jsonStr);
      } catch {
        continue;
      }
      if (payload.error) {
        throw new Error(payload.error);
      }
      if (payload.interactionId) {
        interactionId = payload.interactionId;
      }
      if (payload.text) {
        accumulated += payload.text;
        onChunk(accumulated);
      }
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split('\n\n');
    buffer = events.pop() || '';
    for (const event of events) {
      processEvent(event);
    }
  }
  if (buffer.trim()) processEvent(buffer);

  return { text: accumulated, interactionId };
};

// --- NEXT-GEN AI CLIENT HELPERS ---

export const uploadToGeminiFiles = async (base64: string, mimeType: string, displayName: string) => {
  return postJson<{ uri: string; name: string; mimeType: string; state?: string; expiresAt: number }>('/api/gemini/files/upload', {
    base64,
    mimeType,
    displayName,
  });
};

export const uploadFileRawToGemini = async (
  file: File,
  options?: { mimeType?: string; signal?: AbortSignal }
): Promise<{ uri: string; name: string; mimeType: string; state?: string; sizeBytes?: number; expiresAt: number }> => {
  const mimeType = options?.mimeType || file.type || 'application/octet-stream';
  const res = await fetchWithWakeTracking('/api/gemini/files/upload-raw', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-File-Mime': mimeType,
      'X-File-Name': encodeURIComponent(file.name || 'study-media'),
    },
    body: file,
    signal: options?.signal,
  });

  const rawText = await res.text();
  let data: any = {};
  try {
    data = rawText ? JSON.parse(rawText) : {};
  } catch {
    data = {};
  }

  if (!res.ok) {
    throw new Error(data?.error || `Upload failed (${res.status})`);
  }
  return data;
};

export const generateGeminiTTS = async (params: {
  text?: string;
  language?: 'it' | 'en';
  voice?: string;
  style?: string;
  mode?: 'single' | 'podcast';
  dialogue?: { speaker: string; text: string; style?: string }[];
}) => {
  return postJson<{ audioBase64: string; mimeType: string }>('/api/gemini/tts', params);
};

export const generateStudyPodcast = async (params: {
  cards?: { front: string; back: string }[];
  topic?: string;
  files?: { base64: string; mimeType: string }[];
  fileUris?: { uri: string; mimeType: string }[];
  language?: 'it' | 'en';
}) => {
  return postJson<{
    dialogue: { speaker: string; text: string; style?: string }[];
    audioBase64: string | null;
    mimeType: string;
  }>('/api/gemini/podcast', params);
};

export const transcribeAudioGemini = async (audioBase64: string, mimeType: string, language: 'it' | 'en') => {
  return postJson<{ text: string; model: string }>('/api/gemini/transcribe', {
    audioBase64,
    mimeType,
    language,
  });
};

export interface OralExamTurnResult {
  professorMessage: string;
  answerQuality: 'none' | 'strong' | 'partial' | 'weak';
  currentTopic: string;
  suggestFinish: boolean;
}

export interface OralExamFinalResult {
  score: number;
  overallFeedback: string;
  rubric: { clarity: number; rigor: number; connections: number; completeness: number };
  missedTopics: string[];
  gapFlashcards: { front: string; back: string }[];
}

export const runOralExamTurn = async (params: {
  action: 'start' | 'turn';
  persona: 'socratic' | 'strict' | 'supportive';
  topic: string;
  files?: { base64: string; mimeType: string }[];
  fileUris?: { uri: string; mimeType?: string }[];
  turnFiles?: { base64: string; mimeType: string }[];
  turnFileUris?: { uri: string; mimeType?: string }[];
  transcript: { role: 'professor' | 'student'; text: string }[];
  studentAnswer?: string;
  language: 'it' | 'en';
}) => postJson<OralExamTurnResult>('/api/gemini/oral-exam', params);

export const finishOralExam = async (params: {
  persona: 'socratic' | 'strict' | 'supportive';
  topic: string;
  files?: { base64: string; mimeType: string }[];
  fileUris?: { uri: string; mimeType?: string }[];
  turnFiles?: { base64: string; mimeType: string }[];
  turnFileUris?: { uri: string; mimeType?: string }[];
  transcript: { role: 'professor' | 'student'; text: string }[];
  language: 'it' | 'en';
}) => postJson<OralExamFinalResult>('/api/gemini/oral-exam', { ...params, action: 'finish' });

export const semanticGradeAnswer = async (params: {
  mode: 'flashcard' | 'feynman';
  question?: string;
  expectedAnswer?: string;
  userAnswer: string;
  topic?: string;
  language: 'it' | 'en';
}) =>
  postJson<{
    isCorrect: boolean;
    scorePct: number;
    suggestedRating?: 'again' | 'hard' | 'good' | 'easy';
    feedback: string;
    missingPoints?: string[];
    suggestedFlashcards?: { front: string; back: string }[];
  }>('/api/gemini/semantic-grade', params);

export const detectImageOcclusionMasks = async (imageBase64: string, mimeType: string, language: 'it' | 'en') => {
  return postJson<{ masks: OcclusionMask[] }>('/api/gemini/occlusion-detect', {
    imageBase64,
    mimeType,
    language,
  });
};

export const extractExamSyllabus = async (params: {
  examTitle: string;
  subject?: string;
  files?: { base64: string; mimeType: string }[];
  fileUris?: { uri: string; mimeType: string }[];
  language: 'it' | 'en';
}) => postJson<{ topics: { title: string; notes?: string }[] }>('/api/gemini/syllabus-plan', { ...params, action: 'extract' });

export const generateRetrospectivePlan = async (params: {
  examTitle: string;
  subject?: string;
  examDate: string;
  syllabus: { title: string; confidence: string }[];
  existingBusyDates?: Record<string, number>;
  chronotype?: string;
  burnoutRisk?: string;
  language: 'it' | 'en';
}) =>
  postJson<{
    summary: string;
    tasks: { title: string; date: string; priority: 'low' | 'medium' | 'high' }[];
    sessions: { title: string; date: string; durationMinutes: number; method: string }[];
  }>('/api/gemini/syllabus-plan', { ...params, action: 'schedule', localDate: getLocalDate() });

export const startDeepResearch = async (topic: string, language: 'it' | 'en') =>
  postJson<{ mode: 'agent' | 'direct'; interactionId?: string; status: string; text?: string }>(
    '/api/gemini/deep-research/start',
    { topic, language }
  );

export const pollDeepResearch = async (id: string) => {
  const res = await fetchWithWakeTracking(`/api/gemini/deep-research/${encodeURIComponent(id)}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Deep Research poll failed (${res.status})`);
  return (await res.json()) as { id: string; status: string; text?: string; error?: string };
};
