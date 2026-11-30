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

const YOUTUBE_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

export function normalizeYouTubeUri(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    const host = u.hostname.replace(/^www\./i, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = u.pathname.replace(/^\/+/, '').split('/')[0];
      return id && YOUTUBE_ID_RE.test(id) ? `https://www.youtube.com/watch?v=${id}` : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com') {
      const v = u.searchParams.get('v');
      if (v && YOUTUBE_ID_RE.test(v)) return `https://www.youtube.com/watch?v=${v}`;
      const match = u.pathname.match(/^\/(shorts|live|embed)\/([^/?#]+)/i);
      if (match?.[2] && YOUTUBE_ID_RE.test(match[2])) return `https://www.youtube.com/watch?v=${match[2]}`;
    }
  } catch {
    // not a valid URL
  }
  return null;
}

function isAllowedGeminiFileUri(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'https:' && u.hostname === 'generativelanguage.googleapis.com';
  } catch {
    return false;
  }
}

const EXT_TO_MIME: Record<string, string> = {
  // Documents & Office
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.doc': 'application/msword',
  '.dotx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.template',
  '.odt': 'application/vnd.oasis.opendocument.text',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.odp': 'application/vnd.oasis.opendocument.presentation',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xls': 'application/vnd.ms-excel',
  '.ods': 'application/vnd.oasis.opendocument.spreadsheet',
  // Images
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  // Video
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/mov',
  '.webm': 'video/webm',
  '.mpeg': 'video/mpeg',
  '.mpg': 'video/mpg',
  '.avi': 'video/avi',
  '.wmv': 'video/wmv',
  '.flv': 'video/x-flv',
  '.3gp': 'video/3gpp',
  '.3gpp': 'video/3gpp',
  // Audio
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.aiff': 'audio/aiff',
  '.aif': 'audio/aiff',
  // Text, data & source code
  '.txt': 'text/plain',
  '.md': 'text/plain',
  '.markdown': 'text/plain',
  '.csv': 'text/csv',
  '.tsv': 'text/plain',
  '.json': 'text/plain',
  '.html': 'text/html',
  '.htm': 'text/html',
  '.xml': 'text/plain',
  '.css': 'text/plain',
  '.js': 'text/plain',
  '.mjs': 'text/plain',
  '.jsx': 'text/plain',
  '.ts': 'text/plain',
  '.tsx': 'text/plain',
  '.py': 'text/plain',
  '.java': 'text/plain',
  '.c': 'text/plain',
  '.h': 'text/plain',
  '.cpp': 'text/plain',
  '.hpp': 'text/plain',
  '.cs': 'text/plain',
  '.go': 'text/plain',
  '.rs': 'text/plain',
  '.sql': 'text/plain',
  '.sh': 'text/plain',
  '.yaml': 'text/plain',
  '.yml': 'text/plain',
  '.tex': 'text/plain',
  '.r': 'text/plain',
  '.ipynb': 'text/plain',
};

const MIME_TO_EXT: Record<string, string> = {
  'application/pdf': '.pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.template': '.dotx',
  'application/vnd.oasis.opendocument.text': '.odt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
  'application/vnd.ms-powerpoint': '.ppt',
  'application/vnd.oasis.opendocument.presentation': '.odp',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.oasis.opendocument.spreadsheet': '.ods',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/heic': '.heic',
  'image/heif': '.heif',
  'video/mp4': '.mp4',
  'video/mov': '.mov',
  'video/webm': '.webm',
  'video/mpeg': '.mpeg',
  'video/mpg': '.mpg',
  'video/avi': '.avi',
  'video/wmv': '.wmv',
  'video/x-flv': '.flv',
  'video/3gpp': '.3gp',
  'audio/webm': '.webm',
  'audio/mp4': '.m4a',
  'audio/mpeg': '.mp3',
  'audio/wav': '.wav',
  'audio/aac': '.aac',
  'audio/ogg': '.ogg',
  'audio/flac': '.flac',
  'audio/aiff': '.aiff',
  'text/plain': '.txt',
  'text/csv': '.csv',
  'text/html': '.html',
};

export function normalizeMediaMimeType(rawMime?: string, fileName?: string): string {
  const clean = String(rawMime || '').split(';')[0].trim().toLowerCase();
  const ext = fileName ? path.extname(fileName).toLowerCase() : '';

  // Normalize browser quirks to Gemini-supported MIME types
  if (clean === 'video/quicktime') return 'video/mov';
  if (clean === 'video/x-msvideo') return 'video/avi';
  if (clean === 'video/x-ms-wmv') return 'video/wmv';
  if (clean === 'video/x-m4v') return 'video/mp4';
  if (clean === 'audio/x-m4a' || clean === 'audio/m4a') return 'audio/mp4';
  if (clean === 'audio/x-wav' || clean === 'audio/wave') return 'audio/wav';
  if (clean === 'audio/mp3') return 'audio/mpeg';
  if (clean === 'image/jpg') return 'image/jpeg';

  // Code/markdown/json text formats are most reliably accepted as text/plain by Gemini Files API
  if (
    clean === 'text/markdown' ||
    clean === 'application/json' ||
    clean === 'application/javascript' ||
    clean === 'text/javascript' ||
    clean === 'application/xml' ||
    clean === 'text/xml' ||
    clean.startsWith('text/x-')
  ) {
    return 'text/plain';
  }

  if (clean && clean !== 'application/octet-stream' && clean !== 'binary/octet-stream') {
    return clean;
  }

  if (ext && EXT_TO_MIME[ext]) {
    return EXT_TO_MIME[ext];
  }

  return 'application/pdf';
}

export function buildMediaParts(
  files: any[] = [],
  fileUris: { uri: string; mimeType?: string }[] = [],
  getFilePart: (base64: string, mimeType: string) => any
): any[] {
  const parts: any[] = [];
  if (Array.isArray(fileUris)) {
    for (const f of fileUris) {
      if (!f?.uri) continue;
      const ytUrl = normalizeYouTubeUri(f.uri);
      if (ytUrl) {
        parts.push({ fileData: { fileUri: ytUrl } });
      } else if (f.mimeType && isAllowedGeminiFileUri(f.uri)) {
        parts.push({ fileData: { fileUri: f.uri, mimeType: normalizeMediaMimeType(f.mimeType) } });
      }
    }
  }
  if (Array.isArray(files)) {
    for (const f of files) {
      if (f?.uri) {
        const ytUrl = normalizeYouTubeUri(f.uri);
        if (ytUrl) {
          parts.push({ fileData: { fileUri: ytUrl } });
        } else if (f.mimeType && isAllowedGeminiFileUri(f.uri)) {
          parts.push({ fileData: { fileUri: f.uri, mimeType: normalizeMediaMimeType(f.mimeType) } });
        }
      } else if (f?.base64 && f?.mimeType) {
        parts.push(getFilePart(f.base64, normalizeMediaMimeType(f.mimeType)));
      }
    }
  }
  return parts;
}

function makeTempFilePath(mimeType: string, prefix = 'mindflow', fileName?: string): string {
  const fromMime = MIME_TO_EXT[mimeType];
  const rawExt = fileName ? path.extname(fileName).toLowerCase().replace(/[^a-z0-9.]/g, '') : '';
  const ext = fromMime || (rawExt && rawExt.length <= 8 ? rawExt : '.bin');
  return path.join(os.tmpdir(), `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}${ext}`);
}

function writeTempFileFromBase64(base64: string, mimeType: string, prefix = 'mindflow', fileName?: string): string {
  const filePath = makeTempFilePath(mimeType, prefix, fileName);
  fs.writeFileSync(filePath, Buffer.from(base64, 'base64'));
  return filePath;
}

async function waitForGeminiFileActive(ai: GoogleGenAI, uploaded: any, maxWaitMs = 120_000): Promise<any> {
  let current = uploaded;
  const startedAt = Date.now();
  while (current?.name && String(current.state || '').toUpperCase() === 'PROCESSING') {
    if (Date.now() - startedAt > maxWaitMs) {
      throw new Error('File processing on Gemini timed out. Try a shorter video or smaller file.');
    }
    await new Promise(resolve => setTimeout(resolve, 2500));
    current = await ai.files.get({ name: current.name });
  }
  if (String(current?.state || '').toUpperCase() === 'FAILED') {
    throw new Error('Gemini could not process this file format. Please check that the file is not corrupted.');
  }
  return current;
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

  // 1a. Gemini Files API Upload via JSON base64 (Knowledge Vault / small-medium files, 48h cache)
  app.post('/api/gemini/files/upload', async (req: Request, res: Response) => {
    let tmpPath: string | null = null;
    try {
      const { base64, mimeType = 'application/pdf', displayName = 'study-document' } = req.body || {};
      if (!base64 || typeof base64 !== 'string') {
        return res.status(400).json({ error: 'base64 file payload is required.' });
      }

      const normalizedMime = normalizeMediaMimeType(mimeType, displayName);
      const ai = getClient();
      tmpPath = writeTempFileFromBase64(base64, normalizedMime, 'vault', displayName);

      const uploaded = await ai.files.upload({
        file: tmpPath,
        config: { mimeType: normalizedMime, displayName: String(displayName).slice(0, 120) },
      });
      const ready = await waitForGeminiFileActive(ai, uploaded);

      const expiresAt = Date.now() + 46 * 60 * 60 * 1000; // ~46h safe margin before 48h TTL
      res.json({
        uri: ready.uri,
        name: ready.name,
        mimeType: ready.mimeType || normalizedMime,
        state: ready.state || 'ACTIVE',
        expiresAt,
      });
    } catch (err: any) {
      if (!res.headersSent) {
        const mapped = mapApiError(err);
        res.status(mapped.status).json({ error: mapped.message });
      }
    } finally {
      if (tmpPath) {
        try { fs.unlinkSync(tmpPath); } catch {}
      }
    }
  });

  // 1b. Streaming Raw Binary Upload to Gemini Files API (supports videos, audio, large PDFs/Office up to 200 MB with ~0 RAM overhead)
  app.post('/api/gemini/files/upload-raw', async (req: Request, res: Response) => {
    const MAX_RAW_BYTES = 200 * 1024 * 1024; // 200 MB
    let tmpPath: string | null = null;
    try {
      const rawNameHeader = String(req.headers['x-file-name'] || 'study-media');
      let displayName = 'study-media';
      try {
        displayName = decodeURIComponent(rawNameHeader).slice(0, 140) || 'study-media';
      } catch {
        displayName = rawNameHeader.slice(0, 140) || 'study-media';
      }

      const rawMimeHeader = String(req.headers['x-file-mime'] || '');
      const normalizedMime = normalizeMediaMimeType(rawMimeHeader, displayName);

      const declaredLen = Number(req.headers['content-length'] || 0);
      if (declaredLen > MAX_RAW_BYTES) {
        return res.status(413).json({ error: 'File troppo grande (massimo 200 MB).' });
      }

      tmpPath = makeTempFilePath(normalizedMime, 'media_raw', displayName);

      // Stream request body directly to temp file on disk
      const bytesWritten = await new Promise<number>((resolve, reject) => {
        const ws = fs.createWriteStream(tmpPath!);
        let total = 0;
        let settled = false;
        const fail = (err: Error) => {
          if (settled) return;
          settled = true;
          try { ws.destroy(); } catch {}
          reject(err);
        };

        req.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total > MAX_RAW_BYTES) {
            req.pause();
            fail(Object.assign(new Error('File troppo grande (massimo 200 MB).'), { status: 413 }));
            return;
          }
          if (!ws.write(chunk)) {
            req.pause();
            ws.once('drain', () => req.resume());
          }
        });
        req.on('end', () => {
          if (!settled) ws.end();
        });
        req.on('aborted', () => fail(new Error('Upload interrotto dal client.')));
        req.on('error', (err) => fail(err));
        ws.on('error', (err) => fail(err));
        ws.on('finish', () => {
          if (!settled) {
            settled = true;
            resolve(total);
          }
        });
      });

      if (bytesWritten === 0) {
        return res.status(400).json({ error: 'Empty file body.' });
      }

      const ai = getClient();
      const uploaded = await ai.files.upload({
        file: tmpPath,
        config: { mimeType: normalizedMime, displayName },
      });
      const ready = await waitForGeminiFileActive(ai, uploaded);

      const expiresAt = Date.now() + 46 * 60 * 60 * 1000;
      res.json({
        uri: ready.uri,
        name: ready.name,
        mimeType: ready.mimeType || normalizedMime,
        state: ready.state || 'ACTIVE',
        sizeBytes: bytesWritten,
        expiresAt,
      });
    } catch (err: any) {
      if (!res.headersSent) {
        const mapped = mapApiError(err);
        res.status(mapped.status).json({ error: mapped.message });
      }
    } finally {
      if (tmpPath) {
        try { fs.unlinkSync(tmpPath); } catch {}
      }
    }
  });

  const createAudioInteraction = async (betaAi: GoogleGenAI, payload: Record<string, any>) => {
    // Prefer compressed MP3 (saves ~85% bandwidth & Render RAM vs raw WAV), falling back to default format if rejected
    try {
      return await (betaAi as any).interactions.create(
        { ...payload, response_format: { type: 'audio', mime_type: 'audio/mp3' } },
        { signal: AbortSignal.timeout(75_000) }
      );
    } catch {
      return await (betaAi as any).interactions.create(
        { ...payload, response_format: { type: 'audio' } },
        { signal: AbortSignal.timeout(75_000) }
      );
    }
  };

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

        const interaction: any = await createAudioInteraction(betaAi, {
          model: 'gemini-3.8-flash-tts',
          input: [{ type: 'user_input', content: contentItems }],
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

      const interaction: any = await createAudioInteraction(betaAi, {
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

        const audioRes: any = await createAudioInteraction(betaAi, {
          model: 'gemini-3.8-flash-tts',
          input: [{ type: 'user_input', content: contentItems }],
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
    let uploadedFileName: string | null = null;
    let betaClient: GoogleGenAI | null = null;
    try {
      const { audioBase64, mimeType = 'audio/webm', language = 'it' } = req.body || {};
      if (!audioBase64 || typeof audioBase64 !== 'string') {
        return res.status(400).json({ error: 'audioBase64 is required.' });
      }
      const cleanMime = normalizeMediaMimeType(mimeType);

      // Try native gemini-3.5-transcribe first
      try {
        betaClient = getClient('v1beta');
        tmpPath = writeTempFileFromBase64(audioBase64, cleanMime, 'dictation');
        const uploaded = await betaClient.files.upload({
          file: tmpPath,
          config: { mimeType: cleanMime },
        });
        uploadedFileName = uploaded?.name || null;
        const ready = await waitForGeminiFileActive(betaClient, uploaded, 45_000);
        const result: any = await (betaClient as any).interactions.create(
          {
            model: 'gemini-3.5-transcribe',
            input: [{ type: 'audio', uri: ready.uri, mime_type: ready.mimeType || cleanMime }],
          },
          { signal: AbortSignal.timeout(45_000) }
        );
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
            parts: [{ inlineData: { mimeType: cleanMime, data: audioBase64 } }, { text: prompt }],
          },
        ],
        preferHighReasoning: true,
      });
      res.json({ text: String(fallback?.text || '').trim(), model: primaryModel });
    } catch (err: any) {
      if (!res.headersSent) {
        const mapped = mapApiError(err);
        res.status(mapped.status).json({ error: mapped.message });
      }
    } finally {
      if (tmpPath) {
        try { fs.unlinkSync(tmpPath); } catch {}
      }
      if (betaClient && uploadedFileName) {
        void betaClient.files.delete({ name: uploadedFileName }).catch(() => {});
      }
    }
  });

  // 5. Real-Time Multimodal Oral Exam Simulator ("Simulazione Orale AI")
  app.post('/api/gemini/oral-exam', async (req: Request, res: Response) => {
    try {
      const {
        action = 'turn', // 'start' | 'turn' | 'finish'
        persona = 'socratic', // 'socratic' | 'strict' | 'supportive'
        topic = '',
        files = [],
        fileUris = [],
        turnFiles = [],
        turnFileUris = [],
        transcript = [], // [{ role: 'professor' | 'student', text: string }]
        studentAnswer = '',
        language = 'it',
      } = req.body || {};

      const lang = language === 'it' ? 'ITALIANO' : 'ENGLISH';
      const mediaParts = buildMediaParts(files, fileUris, getFilePart);
      const turnMediaParts = buildMediaParts(turnFiles, turnFileUris, getFilePart);
      const hasStudyMedia = mediaParts.length > 0;
      const hasTurnMedia = turnMediaParts.length > 0;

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

      const normalizeRubricScore = (v: unknown, fallback = 7): number => {
        const n = Number(v);
        if (!Number.isFinite(n)) return fallback;
        if (n > 10) return Math.max(0, Math.min(10, Math.round(n / 10)));
        return Math.max(0, Math.min(10, Math.round(n)));
      };

      if (action === 'finish') {
        const evalPrompt = `${personaRules[persona] || personaRules.socratic}
Language: ${lang}.
Topic: ${topic || 'Attached Study Material'}
${hasStudyMedia ? 'Reference materials (PDFs, images, slides, videos, audio, and/or notes) are attached above. Evaluate accuracy strictly against them.' : ''}

Evaluate the completed ORAL UNIVERSITY EXAM below objectively on the Italian 0-30 scale (30 means 30/30 or 30 e Lode worthy).
Provide detailed rubric scores on a 0-10 integer scale (0 = absent, 10 = mastery) for: clarity, rigor, connections, completeness.
Identify exact weak concepts/missed topics, and generate targeted high-yield active-recall flashcards ONLY for the gaps/hesitations shown by the student.

ORAL EXAM TRANSCRIPT:
${historyText || '(No answers given)'}`;

        const response = await generateFastContent({
          contents: [{ role: 'user', parts: [...mediaParts, ...turnMediaParts, { text: evalPrompt }] }],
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
          score: typeof parsed.score === 'number' ? Math.max(0, Math.min(30, Math.round(parsed.score))) : 18,
          overallFeedback: parsed.overallFeedback || '',
          rubric: {
            clarity: normalizeRubricScore(parsed.rubric?.clarity, 7),
            rigor: normalizeRubricScore(parsed.rubric?.rigor, 7),
            connections: normalizeRubricScore(parsed.rubric?.connections, 7),
            completeness: normalizeRubricScore(parsed.rubric?.completeness, 7),
          },
          missedTopics: Array.isArray(parsed.missedTopics) ? parsed.missedTopics : [],
          gapFlashcards: Array.isArray(parsed.gapFlashcards) ? parsed.gapFlashcards : [],
        });
      }

      // 'start' or 'turn' — avoid double-counting if caller already appended studentAnswer to transcript
      const lastTranscriptMsg = Array.isArray(transcript) && transcript.length > 0 ? transcript[transcript.length - 1] : null;
      const alreadyIncluded = Boolean(
        studentAnswer &&
        lastTranscriptMsg?.role === 'student' &&
        String(lastTranscriptMsg.text || '').trim() === String(studentAnswer).trim()
      );
      const effectiveHistory = alreadyIncluded ? transcript.slice(0, -1) : transcript;
      const effectiveHistoryText = Array.isArray(effectiveHistory) && effectiveHistory.length > 0
        ? effectiveHistory
            .map((m: any) => `${m.role === 'professor' ? 'PROFESSOR' : 'STUDENT'}: ${m.text}`)
            .join('\n')
        : '';
      const turnCount = Array.isArray(effectiveHistory)
        ? effectiveHistory.filter((m: any) => m.role === 'student').length + (studentAnswer || hasTurnMedia ? 1 : 0)
        : 0;

      const mediaGuidance = hasStudyMedia
        ? '\nMULTIMODAL EXAM MATERIAL: The student attached study materials above (PDFs, Office slides/docs, images, diagrams, video/YouTube lectures, audio recordings, or code/notes). Ground EVERY question directly in these materials—reference specific diagrams, slides, formulas, or key explanations/moments from any attached video or audio.'
        : '';

      const turnAttachmentNote = hasTurnMedia
        ? '\nSTUDENT TURN ATTACHMENT: The student also attached file(s)/image(s)/media with their latest answer (included right after the reference materials). Carefully inspect their visual work, derivation, diagram, or file and grade it explicitly!'
        : '';

      const turnPrompt = `${personaRules[persona] || personaRules.socratic}
Language: ${lang}.
Topic: ${topic || 'Attached study material'}
Current student responses so far: ${turnCount}.${mediaGuidance}${turnAttachmentNote}

${effectiveHistoryText ? `CONVERSATION SO FAR:\n${effectiveHistoryText}\n` : ''}
${studentAnswer ? `LATEST STUDENT ANSWER:\n${studentAnswer}\n` : hasTurnMedia ? 'LATEST STUDENT ANSWER: [Student submitted attached image/file/media without extra text]\n' : ''}

INSTRUCTIONS:
${action === 'start'
  ? '- Greet the student briefly (1 sentence) and ask the FIRST focused, clear oral exam question grounded directly in the attached material (or topic).'
  : `- Briefly assess the student's latest answer (and any attached image/file they showed) in 1-2 crisp sentences (note what was right and what was missing/vague).
- Then ask ONE follow-up probing question (if the answer was incomplete/vague) OR move to a new important concept from the attached material.
- Keep your spoken response concise and natural (max ~75-95 words) so it sounds like a real live oral exam!`}
- Also rate the latest answer quality ('none' on start, or 'strong' | 'partial' | 'weak') and note if the exam has covered enough ground (suggestFinish: true after 5+ substantive turns).`;

      const response = await generateFastContent({
        contents: [{ role: 'user', parts: [...mediaParts, ...turnMediaParts, { text: turnPrompt }] }],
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
      if (!examDate || typeof examDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(examDate)) {
        return res.status(400).json({ error: 'A valid examDate (YYYY-MM-DD) is required to build a backward study plan.' });
      }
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

  // 9. Deep Research Study Brief (deep-research-preview-04-2026 with per-user ownership isolation & sync fallback)
  const researchOwners = new Map<string, { email: string; createdAt: number }>();

  app.post('/api/gemini/deep-research/start', async (req: Request, res: Response) => {
    try {
      const { topic = '', language = 'it' } = req.body || {};
      if (!String(topic).trim()) {
        return res.status(400).json({ error: 'Topic is required for Deep Research.' });
      }
      const ownerEmail = String((req as any).mindflowUserEmail || '').toLowerCase();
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
        const init: any = await (betaAi as any).interactions.create(
          {
            agent: 'deep-research-preview-04-2026',
            input: prompt,
            background: true,
          },
          { signal: AbortSignal.timeout(45_000) }
        );
        if (init?.id) {
          // Prune entries > 2h old and record owner for access control
          const cutoff = Date.now() - 2 * 60 * 60 * 1000;
          for (const [k, v] of researchOwners.entries()) {
            if (v.createdAt < cutoff) researchOwners.delete(k);
          }
          if (ownerEmail) researchOwners.set(String(init.id), { email: ownerEmail, createdAt: Date.now() });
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
      const requesterEmail = String((req as any).mindflowUserEmail || '').toLowerCase();
      const owner = researchOwners.get(id);
      if (owner && requesterEmail && owner.email !== requesterEmail) {
        return res.status(403).json({ error: 'Forbidden: research job belongs to another account.' });
      }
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
