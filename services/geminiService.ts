import { StudyDNA, Attachment, QuizQuestion, QuizEvaluation, Test } from "../types";

const getLocalDate = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const decodeUnicode = (str: string) =>
    str.replace(/\\u[\dA-F]{4}/gi, match => String.fromCharCode(parseInt(match.replace(/\\u/g, ''), 16)));

async function postJson<T>(url: string, body: unknown): Promise<T> {
    const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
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
            const respType = res.headers.get('content-type') || 'unknown';
            console.error('[AI API 404]', {
                origin: window.location.origin,
                requestedUrl: url,
                resolvedUrl: res.url,
                status: res.status,
                contentType: respType,
                bodyPreview: rawText.slice(0, 200),
            });

            let healthOk = false;
            let healthInfo = 'unreachable';
            try {
                const healthRes = await fetch('/api/health', { cache: 'no-store' });
                const healthType = healthRes.headers.get('content-type') || 'unknown';
                const healthText = await healthRes.text();
                healthInfo = `${healthRes.status} ${healthType}`;
                if (healthRes.ok && healthType.includes('application/json')) {
                    const healthJson = JSON.parse(healthText);
                    healthOk = healthJson?.ok === true;
                }
            } catch {
                healthOk = false;
            }

            if (!healthOk) {
                const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
                const hint = isLocalhost
                    ? `Su ${window.location.origin} sta rispondendo solo il frontend Vite/statico (health: ${healthInfo}) senza il backend server.ts. Ferma il vecchio processo sulla porta 3000, esegui "npm install && npm run dev" (che avvia tsx server.ts), oppure usa direttamente l'anteprima URL di sviluppo.`
                    : `Il server backend non è attivo su questo host (${window.location.origin}, health: ${healthInfo}). Apri l'app dall'URL di sviluppo (ais-dev) oppure ripubblica l'app condivisa.`;
                throw new Error(`Endpoint AI non trovato (404 su ${url}). ${hint}`);
            }
            throw new Error(`Endpoint AI non trovato (404 su ${url}, content-type: ${respType}).`);
        }
        throw new Error(data?.error || `AI request failed (${res.status})`);
    }
    return data as T;
}

export const generateChatTitle = async (message: string): Promise<string> => {
    const clean = message.replace(/[*_#]/g, '').trim();
    const words = clean.split(' ').slice(0, 6);
    const title = words.join(' ').replace(/[^\w\s\p{L}]/gu, '');
    if (!title) return "New Chat";
    return title.charAt(0).toUpperCase() + title.slice(1);
};

export const parseBrainstormInput = async (input: string) => {
    return postJson<{ tasks: any[]; tests: any[]; projects: any[] }>('/api/gemini/brainstorm', {
        input,
        localDate: getLocalDate(),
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
    existingFronts?: string[];
}

export const generateFlashcards = async (
    files: { base64: string; mimeType: string }[],
    language: string = 'en',
    topicOrNotes?: string,
    options?: FlashcardGenerationOptions
) => {
    const result = await postJson<{ front: string; back: string }[]>('/api/gemini/flashcards', {
        files,
        language,
        topicOrNotes,
        coverageDepth: options?.coverageDepth,
        existingFronts: options?.existingFronts,
    });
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
    const response = await fetch('/api/gemini/flashcards/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            files,
            language,
            topicOrNotes,
            coverageDepth: options?.coverageDepth || 'exhaustive',
            existingFronts: options?.existingFronts,
        }),
    });

    if (!response.ok || !response.body) {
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

    if (buffer.trim()) {
        processEventChunk(buffer);
    }

    if (finalCards !== null) {
        return { cards: finalCards, meta: finalMeta };
    }

    const fallbackCards = await generateFlashcards(files, language, topicOrNotes, options);
    return { cards: fallbackCards };
};

export const generateQuiz = async (
    files: { base64: string; mimeType: string }[],
    language: string = 'en',
    context?: { pastTests?: Test[]; topicOrNotes?: string }
): Promise<QuizQuestion[]> => {
    const result = await postJson<QuizQuestion[]>('/api/gemini/quiz', {
        files,
        language,
        topicOrNotes: context?.topicOrNotes,
    });
    return Array.isArray(result) ? result : [];
};

export const evaluateQuiz = async (
    files: any[],
    questions: QuizQuestion[],
    answers: any,
    language: string = 'en'
): Promise<QuizEvaluation> => {
    const result = await postJson<QuizEvaluation>('/api/gemini/evaluate-quiz', {
        files,
        questions,
        answers,
        language,
    });
    return {
        score: typeof result.score === 'number' ? result.score : 0,
        overallFeedback: result.overallFeedback || "Evaluation could not be fully generated.",
        corrections: Array.isArray(result.corrections) ? result.corrections : [],
    };
};

export const getCoachResponse = async (
    history: { role: string; text: string; attachments?: Attachment[] }[],
    message: string,
    contextData?: { tasks: any[]; tests: any[]; projects: any[]; dna?: StudyDNA },
    currentAttachments?: Attachment[],
    language: string = 'en'
): Promise<{ text: string; attachments?: Attachment[] }> => {
    try {
        const result = await postJson<{ text: string }>('/api/gemini/chat', {
            history,
            message,
            contextData,
            currentAttachments,
            language,
            localDate: getLocalDate(),
        });
        return { text: decodeUnicode(result.text || '') };
    } catch (error: any) {
        return { text: `⚠️ Error: ${error.message}` };
    }
};

export const getCoachResponseStream = async (
    history: { role: string; text: string; attachments?: Attachment[] }[],
    message: string,
    contextData: { tasks: any[]; tests: any[]; projects: any[]; dna?: StudyDNA } | undefined,
    currentAttachments: Attachment[] | undefined,
    language: string = 'en',
    onChunk: (accumulatedText: string) => void
): Promise<{ text: string; attachments?: Attachment[] }> => {
    const response = await fetch('/api/gemini/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            history,
            message,
            contextData,
            currentAttachments,
            language,
            localDate: getLocalDate(),
        }),
    });

    if (!response.ok || !response.body) {
        return getCoachResponse(history, message, contextData, currentAttachments, language);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let accumulated = '';

    while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';

        for (const event of events) {
            const lines = event.split('\n');
            for (const line of lines) {
                if (!line.startsWith('data: ')) continue;
                const jsonStr = line.slice(6).trim();
                if (!jsonStr) continue;
                try {
                    const payload = JSON.parse(jsonStr);
                    if (payload.error) {
                        throw new Error(payload.error);
                    }
                    if (payload.text) {
                        accumulated += decodeUnicode(payload.text);
                        onChunk(accumulated);
                    }
                } catch (err: any) {
                    if (err?.message && !err.message.includes('JSON')) {
                        throw err;
                    }
                }
            }
        }
    }

    return { text: accumulated };
};
