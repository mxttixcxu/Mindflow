import { fetchWithWakeTracking } from './geminiService';

export const extractVideoId = (url: string): string | null => {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;

  const patterns = [
    /(?:youtube\.com\/watch\?[^#]*v=)([a-zA-Z0-9_-]{11})/,
    /(?:youtu\.be\/)([a-zA-Z0-9_-]{11})/,
    /(?:youtube\.com\/shorts\/)([a-zA-Z0-9_-]{11})/,
    /(?:youtube\.com\/live\/)([a-zA-Z0-9_-]{11})/,
    /(?:youtube\.com\/embed\/)([a-zA-Z0-9_-]{11})/,
    /(?:youtube\.com\/v\/)([a-zA-Z0-9_-]{11})/,
  ];

  for (const pattern of patterns) {
    const match = trimmed.match(pattern);
    if (match && match[1]) return match[1];
  }
  return null;
};

export interface YoutubeAnalysisResult {
  text: string;
  videoId: string;
  title?: string;
  method?: string;
}

export const analyzeYoutubeVideo = async (
  url: string,
  language: string = 'it'
): Promise<YoutubeAnalysisResult> => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 65000);

  let res: Response;
  try {
    res = await fetchWithWakeTracking('/api/gemini/youtube', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, language }),
      signal: controller.signal,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error(
        language === 'it'
          ? 'Tempo scaduto (65s). Verifica di aver riavviato il server o riprova con un video più breve.'
          : 'Request timed out (65s). Make sure the server is running or try a shorter video.'
      );
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }

  const rawText = await res.text();
  let data: any = {};
  try {
    data = rawText ? JSON.parse(rawText) : {};
  } catch {
    data = {};
  }

  if (!res.ok) {
    throw new Error(data?.error || `YouTube analysis failed (${res.status})`);
  }

  if (!data?.text) {
    throw new Error(
      language === 'it'
        ? 'Nessuna analisi generata per questo video.'
        : 'No analysis generated for this video.'
    );
  }

  return data as YoutubeAnalysisResult;
};
