import type { Express, Request, Response } from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

export interface NextGenRouteDeps {
  getClient: (apiVersion?: 'v1' | 'v1beta') => GoogleGenAI;
  generateFastContent: (params: {
    contents: any;
    config?: Record<string, any>;
    preferHighReasoning?: boolean;
  }) => Promise<any>;
  getFilePart: (fileBase64: string, mimeType: string) => any;
  parseJSON: (text: string) => any;
  mapApiError: (err: any) => { status: number; message: string };
  buildUpcomingCalendarReference: (referenceDateStr?: string) => string;
  formatLocalDate: (d: Date) => string;
  primaryModel: string;
  liteModel: string;
}

export function buildMediaParts(
  files: any[] = [],
  fileUris: { uri: string; mimeType: string }[] = [],
  getFilePart: (base64: string, mimeType: string) => any
): any[] {
  const parts: any[] = [];
  if (Array.isArray(fileUris)) {
    for (const f of fileUris) {
      if (f?.uri && f?.mimeType) {
        parts.push({ fileData: { fileUri: f.uri, mimeType: f.mimeType } });
      }
    }
  }
  if (Array.isArray(files)) {
    for (const f of files) {
      if (f?.uri && f?.mimeType) {
        parts.push({ fileData: { fileUri: f.uri, mimeType: f.mimeType } });
      } else if (f?.base64 && f?.mimeType) {
        parts.push(getFilePart(f.base64, f.mimeType));
      }
    }
  }
  return parts;
}

function writeTempFileFromBase64(base64: string, mimeType: string, prefix = 'mindflow'): string {
  const extMap: Record<string, string> = {
    'application/pdf': '.pdf',
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/webp': '.webp',
    'audio/webm': '.webm',
    'audio/mp4': '.m4a',
    'audio/mpeg': '.mp3',
    'audio/wav': '.wav',
    'audio/ogg': '.ogg',
    'text/plain': '.txt',
  };
  const ext = extMap[mimeType] || '.bin';
  const filePath = path.join(os.tmpdir(), `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}${ext}`);
  fs.writeFileSync(filePath, Buffer.from(base64, 'base64'));
  return filePath;
}

export function registerNextGenAIRoutes(app: Express, deps: NextGenRouteDeps) {
  const {
    getClient,
    generateFastContent,
    getFilePart,
    parseJSON,
    mapApiError,
    buildUpcomingCalendarReference,
    formatLocalDate,
    primaryModel,
  } = deps;

  // 1. Gemini Files API Upload (Knowledge Vault shared PDF/image caching for 48h)
  app.post('/api/gemini/files/upload', async (req: Request, res: Response) => {
    let tmpPath: string | null = null;
    try {
      const { base64, mimeType = 'application/pdf', displayName = 'study-document' } = req.body || {};
      if (!base64 || typeof base64 !== 'string') {
        return res.status(400).json({ error: 'base64 file payload is required.' });
      }

      const ai = getClient();
      tmpPath = writeTempFileFromBase64(base64, mimeType, 'vault');

      const uploaded = await ai.files.upload({
        file: tmpPath,
        config: { mimeType, displayName: String(displayName).slice(0, 120) },
      });

      const expiresAt = Date.now() + 46 * 60 * 60 * 1000; // ~46h safe margin before 48h TTL
      res.json({
        uri: uploaded.uri,
        name: uploaded.name,
        mimeType: uploaded.mimeType || mimeType,
        expiresAt,
      });
    } catch (err: any) {
      const mapped = mapApiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    } finally {
      if (tmpPath) {
        try { fs.unlinkSync(tmpPath); } catch {}
      }
    }
  });

  // 2. Gemini 3.8 Neural Text-to-Speech (Single-speaker Flashcards/Oral + Multi-speaker Study Podcast)
  app.post('/api/gemini/tts', async (req: Request, res: Response) => {
    try {
      const {
        text = '',
        language = 'it',
        voice = 'Kore',
        style,
        mode = 'single',
        dialogue = [],
      } = req.body || {};

      const betaAi = getClient('v1beta');

      if (mode === 'podcast' && Array.isArray(dialogue) && dialogue.length > 0) {
        const contentItems = dialogue.slice(0, 30).map((turn: any) => ({
          type: 'text',
          text: String(turn.text || '').trim().slice(0, 1200),
          annotations: [
            {
              type: 'speech_metadata',
              speaker: turn.speaker === 'Alex' ? 'Alex' : 'Sofia',
              style: turn.style || (turn.speaker === 'Alex' ? 'curious and engaged student' : 'clear, warm, expert tutor'),
            },
          ],
        })).filter((c: any) => c.text.length > 0);

        if (contentItems.length === 0) {
          return res.status(400).json({ error: 'Dialogue content is empty.' });
        }

        const interaction: any = await (betaAi as any).interactions.create({
          model: 'gemini-3.8-flash-tts',
          input: [{ type: 'user_input', content: contentItems }],
          response_format: { type: 'audio' },
          generation_config: {
            speech_config: {
              speakers: [
                { speaker: 'Sofia', voice: 'Kore' },
                { speaker: 'Alex', voice: 'Puck' },
              ],
            },
          },
        });

        const audio = interaction?.output_audio;
        if (!audio?.data) {
          return res.status(502).json({ error: 'No audio returned by Gemini TTS.' });
        }
        return res.json({ audioBase64: audio.data, mimeType: audio.mime_type || 'audio/wav' });
      }

      const cleanText = String(text || '').trim().slice(0, 3000);
      if (!cleanText) {
        return res.status(400).json({ error: 'Text is required for TTS.' });
      }

      const defaultStyle =
        language === 'it'
          ? 'clear, natural Italian academic tutor voice, calm and articulate'
          : 'clear, natural academic tutor voice, calm and articulate';

      const interaction: any = await (betaAi as any).interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'user_input',
            content: [
              {
                type: 'text',
                text: cleanText,
                annotations: [{ type: 'speech_metadata', style: style || defaultStyle }],
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ voice: String(voice || 'Kore') }],
        },
      });

      const audio = interaction?.output_audio;
      if (!audio?.data) {
        return res.status(502).json({ error: 'No audio returned by Gemini TTS.' });
      }
      res.json({ audioBase64: audio.data, mimeType: audio.mime_type || 'audio/wav' });
    } catch (err: any) {
      const mapped = mapApiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 3. Podcast Script + Audio Generator from Deck / Notes / PDF
  app.post('/api/gemini/podcast', async (req: Request, res: Response) => {
    try {
      const { cards = [], topic = '', files = [], fileUris = [], language = 'it' } = req.body || {};
      const lang = language === 'it' ? 'ITALIANO' : 'ENGLISH';
      const cardText = Array.isArray(cards) && cards.length > 0
        ? cards.slice(0, 35).map((c: any, i: number) => `${i + 1}. Q: ${c.front}\nA: ${c.back}`).join('\n')
        : '';

      const mediaParts = buildMediaParts(files, fileUris, getFilePart);
      const scriptPrompt = `Write a lively, super clear, 2-speaker study podcast dialogue in ${lang} between "Sofia" (expert academic tutor) and "Alex" (curious university student).
Topic: ${topic || 'Study Deck Review'}
${cardText ? `Study Flashcards to cover:\n${cardText}` : ''}

Rules:
- 8 to 14 crisp, natural conversational turns (~2 minutes spoken total).
- Explain key definitions, distinctions, formulas (spoken naturally without raw LaTeX symbols!), and common exam pitfalls.
- Output strictly JSON array of objects: [{ "speaker": "Sofia" | "Alex", "text": "...", "style": "warm and clear" }].`;

      const scriptRes = await generateFastContent({
        contents: [{ role: 'user', parts: [...mediaParts, { text: scriptPrompt }] }],
        preferHighReasoning: true,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                speaker: { type: Type.STRING },
                text: { type: Type.STRING },
                style: { type: Type.STRING },
              },
              required: ['speaker', 'text'],
            },
          },
        },
      });

      const dialogue = parseJSON(scriptRes.text || '[]');
      if (!Array.isArray(dialogue) || dialogue.length === 0) {
        return res.status(502).json({ error: 'Could not generate podcast script.' });
      }

      // Synthesize multi-speaker audio with Gemini 3.8 Flash TTS (if supported, otherwise return script cleanly)
      let audioBase64: string | null = null;
      let mimeType = 'audio/wav';
      try {
        const betaAi = getClient('v1beta');
        const contentItems = dialogue.slice(0, 18).map((turn: any) => ({
          type: 'text',
          text: String(turn.text || '').trim().slice(0, 900),
          annotations: [
            {
              type: 'speech_metadata',
              speaker: turn.speaker === 'Alex' ? 'Alex' : 'Sofia',
              style: turn.style || (turn.speaker === 'Alex' ? 'curious and enthusiastic' : 'warm expert professor'),
            },
          ],
        }));

        const audioRes: any = await (betaAi as any).interactions.create({
          model: 'gemini-3.8-flash-tts',
          input: [{ type: 'user_input', content: contentItems }],
          response_format: { type: 'audio' },
          generation_config: {
            speech_config: {
              speakers: [
                { speaker: 'Sofia', voice: 'Kore' },
                { speaker: 'Alex', voice: 'Puck' },
              ],
            },
          },
        });

        if (audioRes?.output_audio?.data) {
          audioBase64 = audioRes.output_audio.data;
          mimeType = audioRes.output_audio.mime_type || 'audio/wav';
        }
      } catch (ttsErr) {
        console.warn('[Podcast] Gemini 3.8 TTS failed, returning script for client speech fallback:', ttsErr);
      }

      res.json({ dialogue, audioBase64, mimeType });
    } catch (err: any) {
      const mapped = mapApiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 4. Gemini 3.5 Transcribe (Smart Academic Voice Dictation)
  app.post('/api/gemini/transcribe', async (req: Request, res: Response) => {
    let tmpPath: string | null = null;
    try {
      const { audioBase64, mimeType = 'audio/webm', language = 'it' } = req.body || {};
      if (!audioBase64 || typeof audioBase64 !== 'string') {
        return res.status(400).json({ error: 'audioBase64 is required.' });
      }

      // Try native gemini-3.5-transcribe first
      try {
        const betaAi = getClient('v1beta');
        tmpPath = writeTempFileFromBase64(audioBase64, mimeType, 'dictation');
        const uploaded = await betaAi.files.upload({
          file: tmpPath,
          config: { mimeType },
        });
        const result: any = await (betaAi as any).interactions.create({
          model: 'gemini-3.5-transcribe',
          input: [{ type: 'audio', uri: uploaded.uri, mime_type: uploaded.mimeType || mimeType }],
        });
        const text = String(result?.output_text || '').trim();
        if (text) {
          return res.json({ text, model: 'gemini-3.5-transcribe' });
        }
      } catch (transcribeErr) {
        console.warn('[Transcribe] gemini-3.5-transcribe fallback to multimodal model:', transcribeErr);
      }

      // Reliable fallback using multimodal Gemini 4 Hydrogen
      const prompt = language === 'it'
        ? 'Trascrivi fedelmente questo audio in italiano pulito (rimuovi esitazioni come "ehm", mantieni la terminologia accademica esatta). Restituisci SOLO il testo trascritto.'
        : 'Accurately transcribe this audio into clean text (remove filler disfluencies, preserve exact academic terminology). Return ONLY the transcript.';
      const fallback = await generateFastContent({
        contents: [
          {
            role: 'user',
            parts: [{ inlineData: { mimeType, data: audioBase64 } }, { text: prompt }],
          },
        ],
        preferHighReasoning: true,
      });
      res.json({ text: String(fallback?.text || '').trim(), model: primaryModel });
    } catch (err: any) {
      const mapped = mapApiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    } finally {
      if (tmpPath) {
        try { fs.unlinkSync(tmpPath); } catch {}
      }
    }
  });

  // 5. Real-Time Oral Exam Simulator ("Simulazione Orale AI")
  app.post('/api/gemini/oral-exam', async (req: Request, res: Response) => {
    try {
      const {
        action = 'turn', // 'start' | 'turn' | 'finish'
        persona = 'socratic', // 'socratic' | 'strict' | 'supportive'
        topic = '',
        files = [],
        fileUris = [],
        transcript = [], // [{ role: 'professor' | 'student', text: string }]
        studentAnswer = '',
        language = 'it',
      } = req.body || {};

      const lang = language === 'it' ? 'ITALIANO' : 'ENGLISH';
      const mediaParts = buildMediaParts(files, fileUris, getFilePart);

      const personaRules: Record<string, string> = {
        strict: 'You are a rigorous, demanding Italian university professor. Press for exact definitions, theorem hypotheses, formulas, and counterexamples. Point out imprecision directly.',
        supportive: 'You are a warm, encouraging university examiner who guides the student step by step, gives subtle hints if stuck, and builds confidence while verifying genuine understanding.',
        socratic: 'You are a sharp Socratic university examiner. Ask probing follow-up "why?" and "what if?" questions to test deep conceptual understanding rather than rote memorization.',
      };

      const historyText = Array.isArray(transcript) && transcript.length > 0
        ? transcript
            .map((m: any) => `${m.role === 'professor' ? 'PROFESSOR' : 'STUDENT'}: ${m.text}`)
            .join('\n')
        : '';

      if (action === 'finish') {
        const evalPrompt = `${personaRules[persona] || personaRules.socratic}
Language: ${lang}.
Topic: ${topic || 'Study Material'}

Evaluate the completed ORAL UNIVERSITY EXAM below objectively on the Italian 0-30 scale (30+ means 30 e Lode worthy).
Provide detailed rubric scores (0-100 each) for: clarity, rigor, connections, completeness.
Identify exact weak concepts/missed topics, and generate targeted high-yield active-recall flashcards ONLY for the gaps/hesitations shown by the student.

ORAL EXAM TRANSCRIPT:
${historyText || '(No answers given)'}`;

        const response = await generateFastContent({
          contents: [{ role: 'user', parts: [...mediaParts, { text: evalPrompt }] }],
          preferHighReasoning: true,
          config: {
            maxOutputTokens: 16384,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                score: { type: Type.NUMBER },
                overallFeedback: { type: Type.STRING },
                rubric: {
                  type: Type.OBJECT,
                  properties: {
                    clarity: { type: Type.INTEGER },
                    rigor: { type: Type.INTEGER },
                    connections: { type: Type.INTEGER },
                    completeness: { type: Type.INTEGER },
                  },
                  required: ['clarity', 'rigor', 'connections', 'completeness'],
                },
                missedTopics: { type: Type.ARRAY, items: { type: Type.STRING } },
                gapFlashcards: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      front: { type: Type.STRING },
                      back: { type: Type.STRING },
                    },
                    required: ['front', 'back'],
                  },
                },
              },
              required: ['score', 'overallFeedback', 'rubric', 'missedTopics', 'gapFlashcards'],
            },
          },
        });

        const parsed = parseJSON(response.text || '{}') || {};
        return res.json({
          score: typeof parsed.score === 'number' ? parsed.score : 18,
          overallFeedback: parsed.overallFeedback || '',
          rubric: parsed.rubric || { clarity: 70, rigor: 70, connections: 70, completeness: 70 },
          missedTopics: Array.isArray(parsed.missedTopics) ? parsed.missedTopics : [],
          gapFlashcards: Array.isArray(parsed.gapFlashcards) ? parsed.gapFlashcards : [],
        });
      }

      // 'start' or 'turn'
      const turnCount = Array.isArray(transcript)
        ? transcript.filter((m: any) => m.role === 'student').length + (studentAnswer ? 1 : 0)
        : 0;

      const turnPrompt = `${personaRules[persona] || personaRules.socratic}
Language: ${lang}.
Topic: ${topic || 'Attached study material'}
Current student responses so far: ${turnCount}.

${historyText ? `CONVERSATION SO FAR:\n${historyText}\n` : ''}
${studentAnswer ? `LATEST STUDENT ANSWER:\n${studentAnswer}\n` : ''}

INSTRUCTIONS:
${action === 'start'
  ? '- Greet the student briefly (1 sentence) and ask the FIRST focused, clear oral exam question grounded in the material.'
  : `- Briefly assess the student's latest answer in 1-2 crisp sentences (note what was right and what was missing/vague).
- Then ask ONE follow-up probing question (if the answer was incomplete/vague) OR move to a new important concept from the material.
- Keep your spoken response concise and natural (max ~70-90 words) so it sounds like a real live oral exam!`}
- Also rate the latest answer quality ('none' on start, or 'strong' | 'partial' | 'weak') and note if the exam has covered enough ground (suggestFinish: true after 5+ substantive turns).`;

      const response = await generateFastContent({
        contents: [{ role: 'user', parts: [...mediaParts, { text: turnPrompt }] }],
        preferHighReasoning: true,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              professorMessage: { type: Type.STRING },
              answerQuality: { type: Type.STRING },
              currentTopic: { type: Type.STRING },
              suggestFinish: { type: Type.BOOLEAN },
            },
            required: ['professorMessage', 'answerQuality', 'currentTopic', 'suggestFinish'],
          },
        },
      });

      const parsed = parseJSON(response.text || '{}') || {};
      res.json({
        professorMessage: parsed.professorMessage || response.text || '',
        answerQuality: parsed.answerQuality || 'none',
        currentTopic: parsed.currentTopic || topic || '',
        suggestFinish: Boolean(parsed.suggestFinish),
      });
    } catch (err: any) {
      const mapped = mapApiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 6. Semantic Grading (Type-Answer Flashcards + ActiveSession Feynman/Blurting Gap Check)
  app.post('/api/gemini/semantic-grade', async (req: Request, res: Response) => {
    try {
      const {
        mode = 'flashcard', // 'flashcard' | 'feynman'
        question = '',
        expectedAnswer = '',
        userAnswer = '',
        topic = '',
        language = 'it',
      } = req.body || {};

      const lang = language === 'it' ? 'ITALIANO' : 'ENGLISH';

      if (mode === 'feynman') {
        const prompt = `You are a master academic coach evaluating a student's Feynman / Blurting / Active Recall notes written from memory.
Language: ${lang}.
Topic / Priming Goal: ${topic || question}
Student's Recalled Notes:
${userAnswer}

Evaluate conceptual accuracy, identify misconceptions or missing key links/nuances, and generate 3 to 8 crisp atomic flashcards targeting ONLY the knowledge gaps or misconceptions.`;

        const response = await generateFastContent({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          preferHighReasoning: true,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                scorePct: { type: Type.INTEGER },
                feedback: { type: Type.STRING },
                missingPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
                suggestedFlashcards: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      front: { type: Type.STRING },
                      back: { type: Type.STRING },
                    },
                    required: ['front', 'back'],
                  },
                },
              },
              required: ['scorePct', 'feedback', 'missingPoints', 'suggestedFlashcards'],
            },
          },
        });
        const parsed = parseJSON(response.text || '{}') || {};
        return res.json({
          isCorrect: (parsed.scorePct || 0) >= 65,
          scorePct: typeof parsed.scorePct === 'number' ? parsed.scorePct : 70,
          feedback: parsed.feedback || '',
          missingPoints: Array.isArray(parsed.missingPoints) ? parsed.missingPoints : [],
          suggestedFlashcards: Array.isArray(parsed.suggestedFlashcards) ? parsed.suggestedFlashcards : [],
        });
      }

      const prompt = `Grade this student's active-recall flashcard answer semantically (focus on conceptual correctness, not exact wording).
Language: ${lang}.
Question: ${question}
Expected Answer: ${expectedAnswer}
Student Answer: ${userAnswer}

Return JSON with isCorrect (boolean), scorePct (0-100), suggestedRating ("again" | "hard" | "good" | "easy"), and concise 1-2 sentence feedback highlighting any missing nuance.`;

      const response = await generateFastContent({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              isCorrect: { type: Type.BOOLEAN },
              scorePct: { type: Type.INTEGER },
              suggestedRating: { type: Type.STRING },
              feedback: { type: Type.STRING },
            },
            required: ['isCorrect', 'scorePct', 'suggestedRating', 'feedback'],
          },
        },
      });
      const parsed = parseJSON(response.text || '{}') || {};
      res.json({
        isCorrect: Boolean(parsed.isCorrect),
        scorePct: typeof parsed.scorePct === 'number' ? parsed.scorePct : 0,
        suggestedRating: ['again', 'hard', 'good', 'easy'].includes(parsed.suggestedRating)
          ? parsed.suggestedRating
          : parsed.isCorrect
            ? 'good'
            : 'again',
        feedback: parsed.feedback || '',
      });
    } catch (err: any) {
      const mapped = mapApiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 7. Image Occlusion Auto-Detection (Gemini Vision bounding boxes for diagrams/slides)
  app.post('/api/gemini/occlusion-detect', async (req: Request, res: Response) => {
    try {
      const { imageBase64, mimeType = 'image/png', language = 'it' } = req.body || {};
      if (!imageBase64) {
        return res.status(400).json({ error: 'imageBase64 is required.' });
      }
      const lang = language === 'it' ? 'ITALIANO' : 'ENGLISH';
      const prompt = `Analyze this study diagram, chart, anatomy illustration, or slide image.
Detect the 3 to 12 most important text labels or key structural terms suitable for Image Occlusion active-recall flashcards.
Return bounding boxes as percentages of image width/height (0 to 100):
- x: left percentage (0..95)
- y: top percentage (0..95)
- w: width percentage (4..50)
- h: height percentage (3..25)
- label: the exact text inside that box (language: ${lang}).`;

      const response = await generateFastContent({
        contents: [
          {
            role: 'user',
            parts: [{ inlineData: { mimeType, data: imageBase64 } }, { text: prompt }],
          },
        ],
        preferHighReasoning: true,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                x: { type: Type.NUMBER },
                y: { type: Type.NUMBER },
                w: { type: Type.NUMBER },
                h: { type: Type.NUMBER },
                label: { type: Type.STRING },
              },
              required: ['x', 'y', 'w', 'h', 'label'],
            },
          },
        },
      });

      const parsed = parseJSON(response.text || '[]');
      const masks = (Array.isArray(parsed) ? parsed : [])
        .slice(0, 14)
        .map((m: any, idx: number) => ({
          id: `occ_${Date.now()}_${idx}`,
          x: Math.max(0, Math.min(92, Number(m.x) || 10)),
          y: Math.max(0, Math.min(92, Number(m.y) || 10)),
          w: Math.max(5, Math.min(60, Number(m.w) || 16)),
          h: Math.max(4, Math.min(30, Number(m.h) || 8)),
          label: String(m.label || `Label ${idx + 1}`).trim(),
        }));
      res.json({ masks });
    } catch (err: any) {
      const mapped = mapApiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 8. Exam Syllabus Extraction & Backward-Planned Retrospective Study Schedule
  app.post('/api/gemini/syllabus-plan', async (req: Request, res: Response) => {
    try {
      const {
        action = 'extract', // 'extract' | 'schedule'
        examTitle = '',
        subject = '',
        examDate = '',
        syllabus = [],
        files = [],
        fileUris = [],
        existingBusyDates = {},
        chronotype = 'Flexible',
        burnoutRisk = 'Low',
        language = 'it',
        localDate,
      } = req.body || {};

      const lang = language === 'it' ? 'ITALIANO' : 'ENGLISH';
      const todayStr = typeof localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(localDate)
        ? localDate
        : formatLocalDate(new Date());

      if (action === 'extract') {
        const mediaParts = buildMediaParts(files, fileUris, getFilePart);
        const prompt = `Extract an ordered, granular university exam syllabus (chapters / core topics) for "${examTitle}" (${subject || 'Academic Course'}).
Language: ${lang}.
Return 6 to 20 clear, actionable study topic titles covering the full program from the attached material (or canonical university syllabus if no file attached).`;

        const response = await generateFastContent({
          contents: [{ role: 'user', parts: [...mediaParts, { text: prompt }] }],
          preferHighReasoning: true,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  notes: { type: Type.STRING },
                },
                required: ['title'],
              },
            },
          },
        });
        const parsed = parseJSON(response.text || '[]');
        return res.json({
          topics: (Array.isArray(parsed) ? parsed : [])
            .filter((x: any) => x?.title)
            .map((x: any) => ({ title: String(x.title).trim(), notes: x.notes ? String(x.notes).trim() : undefined })),
        });
      }

      // action === 'schedule': backward-plan spaced revision tasks & sessions from examDate
      const calendarRef = buildUpcomingCalendarReference(todayStr);
      const syllabusText = Array.isArray(syllabus)
        ? syllabus.map((t: any, i: number) => `${i + 1}. [${t.confidence || 'red'}] ${t.title}`).join('\n')
        : '';

      const prompt = `Create a realistic, backward-planned Retrospective Revision Study Plan from today (${todayStr}) up to the day before the exam (${examDate}) for "${examTitle}".
Language: ${lang}.
Student Profile: Chronotype=${chronotype}, Current Burnout Risk=${burnoutRisk}.
Busy calendar dates (task count per date): ${JSON.stringify(existingBusyDates || {})}.
Upcoming dates reference:
${calendarRef}

Syllabus Topics with confidence ([red] = weakest, priority #1; [amber] = medium; [green] = quick final review):
${syllabusText || `Full revision of ${examTitle}`}

RULES:
- Prioritize [red] topics early with 2 spaced passes (+1/+3/+6 days), [amber] mid-way, [green] light review near exam.
- Leave the day right before the exam light (mock review only).
- If Burnout Risk is High/Critical, keep sessions shorter (25-35 min) and avoid cramming.
- Dates MUST be YYYY-MM-DD between ${todayStr} and ${examDate}.
- Output JSON with "summary", "tasks" (actionable chapter tasks), and "sessions" (scheduled focus sessions with method Pomodoro/Feynman/Active Recall/Blurting and durationMinutes).`;

      const response = await generateFastContent({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        preferHighReasoning: true,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              tasks: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    date: { type: Type.STRING },
                    priority: { type: Type.STRING },
                  },
                  required: ['title', 'date', 'priority'],
                },
              },
              sessions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    date: { type: Type.STRING },
                    durationMinutes: { type: Type.INTEGER },
                    method: { type: Type.STRING },
                  },
                  required: ['title', 'date', 'durationMinutes', 'method'],
                },
              },
            },
            required: ['summary', 'tasks', 'sessions'],
          },
        },
      });

      const parsed = parseJSON(response.text || '{}') || {};
      res.json({
        summary: parsed.summary || '',
        tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      });
    } catch (err: any) {
      const mapped = mapApiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // 9. Deep Research Study Brief (deep-research-preview-04-2026 with synchronous fallback)
  app.post('/api/gemini/deep-research/start', async (req: Request, res: Response) => {
    try {
      const { topic = '', language = 'it' } = req.body || {};
      if (!String(topic).trim()) {
        return res.status(400).json({ error: 'Topic is required for Deep Research.' });
      }
      const lang = language === 'it' ? 'Italian' : 'English';
      const prompt = `Conduct an authoritative, university-level Deep Research Study Brief in ${lang} on: "${topic.trim()}".
Include:
1. Executive Overview & Intuition
2. Core Definitions, Theorems & Formal Formulas (LaTeX)
3. Key Mechanisms, Comparisons & Edge Cases (Markdown tables)
4. Visual Concept Map (valid Mermaid flowchart with quoted node labels)
5. Likely University Exam Questions & Common Pitfalls.`;

      try {
        const betaAi = getClient('v1beta');
        const init: any = await (betaAi as any).interactions.create({
          agent: 'deep-research-preview-04-2026',
          input: prompt,
          background: true,
        });
        if (init?.id) {
          return res.json({ mode: 'agent', interactionId: init.id, status: init.status || 'in_progress' });
        }
      } catch (agentErr) {
        console.warn('[DeepResearch] Agent unavailable, using high-reasoning Gemini 4 Hydrogen synthesis:', agentErr);
      }

      // Graceful high-reasoning fallback on Gemini 4 Hydrogen
      const response = await generateFastContent({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        preferHighReasoning: true,
        config: {
          maxOutputTokens: 32768,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        },
      });
      res.json({ mode: 'direct', status: 'completed', text: response?.text || '' });
    } catch (err: any) {
      const mapped = mapApiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.get('/api/gemini/deep-research/:id', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!id) return res.status(400).json({ error: 'Interaction ID required.' });
      const betaAi = getClient('v1beta');
      const interaction: any = await (betaAi as any).interactions.get(id);
      res.json({
        id,
        status: interaction?.status || 'in_progress',
        text: interaction?.output_text || '',
        error: interaction?.error ? String(interaction.error) : undefined,
      });
    } catch (err: any) {
      const mapped = mapApiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });
}
