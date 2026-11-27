
export const extractVideoId = (url: string): string | null => {
  const regExp = /^.*((youtu.be\/)|(v\/)|(\/u\/\w\/)|(embed\/)|(watch\?))\??v?=?([^#&?]*).*/;
  const match = url.match(regExp);
  return (match && match[7].length === 11) ? match[7] : null;
};

// --- CONFIGURATION ---
const TIMEOUT_MS = 12000;

// 1. Invidious Instances (Best for Metadata & Captions)
// Expanded list to prevent rate-limiting
const INVIDIOUS_INSTANCES = [
  'https://inv.tux.pizza',
  'https://invidious.jing.rocks',
  'https://vid.puffyan.us',
  'https://invidious.nerdvpn.de',
  'https://invidious.drgns.space',
  'https://yt.artemislena.eu',
  'https://invidious.projectsegfau.lt',
  'https://invidious.fdn.fr',
  'https://invidious.private.coffee',
  'https://yewtu.be',
  'https://invidious.perennialte.ch',
  'https://invidious.protokolla.fi'
];

// 2. Piped Instances (Backup API)
// Excellent fallback, strictly JSON based
const PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://api.piped.otter.sh',
  'https://pipedapi.drgns.space',
  'https://pa.il.ax',
  'https://pipedapi.smnz.de',
  'https://pipedapi.adminforge.de',
  'https://pipedapi.moomoo.me',
  'https://pipedapi.syncpundit.io'
];

// 3. CORS Proxies
const getProxyUrls = (target: string) => {
  const encoded = encodeURIComponent(target);
  const ts = Date.now();
  return [
    `https://cors-anywhere.com/${target}`, // High priority proxy
    `https://api.allorigins.win/raw?url=${encoded}&t=${ts}`,
    `https://corsproxy.io/?${encoded}`,
    `https://api.codetabs.com/v1/proxy?quest=${encoded}`,
    `https://thingproxy.freeboard.io/fetch/${target}`
  ];
};

// --- UTILS ---
const fetchWithTimeout = async (url: string, timeout = TIMEOUT_MS) => {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, { 
        signal: controller.signal,
        headers: {
            'X-Requested-With': 'XMLHttpRequest' // Helps with some proxies
        }
    });
    clearTimeout(id);
    return response;
  } catch (e) {
    clearTimeout(id);
    throw e;
  }
};

const robustFetch = async (targetUrl: string): Promise<string | null> => {
  // 1. Try Direct (Invidious/Piped typically allow CORS)
  try {
    const res = await fetchWithTimeout(targetUrl, 5000);
    if (res.ok) return await res.text();
  } catch (e) {}

  // 2. Try Proxies
  const proxies = getProxyUrls(targetUrl);
  for (const proxyUrl of proxies) {
    try {
      const res = await fetchWithTimeout(proxyUrl, 8000);
      if (res.ok) {
        const text = await res.text();
        // Validation: Ensure we didn't get a proxy error page
        if (text && text.length > 50 && !text.includes('429 Too Many Requests') && !text.includes('<title>Error</title>') && !text.includes('Too Many Requests')) {
          return text;
        }
      }
    } catch (e) { continue; }
  }
  return null;
};

// --- PARSERS ---
const parseXMLTranscript = (xmlString: string): string => {
  try {
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(xmlString, "text/xml");
    const textNodes = xmlDoc.getElementsByTagName("text");
    let transcript = "";

    for (let i = 0; i < textNodes.length; i++) {
      const node = textNodes[i];
      const text = node.textContent;
      const start = parseFloat(node.getAttribute("start") || "0");

      if (text) {
        const cleanText = text
          .replace(/&#39;/g, "'")
          .replace(/&quot;/g, '"')
          .replace(/&amp;/g, '&')
          .replace(/\n/g, ' ')
          .trim();

        const minutes = Math.floor(start / 60).toString().padStart(2, '0');
        const seconds = Math.floor(start % 60).toString().padStart(2, '0');

        if (cleanText.length > 0) {
          transcript += `[${minutes}:${seconds}] ${cleanText}\n`;
        }
      }
    }
    return transcript;
  } catch (e) {
    console.warn("XML Parse Error", e);
    return "";
  }
};

const parseVTTTranscript = (vttText: string): string => {
  try {
    const lines = vttText.split('\n');
    let transcript = "";
    let currentTimestamp = "";
    let bufferText = "";
    // Regex for VTT timestamps 00:00:00.000 or 00:00.000
    const timeRegex = /^(?:(\d{2}:)?\d{2}:\d{2}[.,]\d{3}) -->/;

    for (const line of lines) {
      const trimmed = line.trim();
      
      if (!trimmed || trimmed === 'WEBVTT' || trimmed.startsWith('NOTE') || trimmed.startsWith('Kind:') || trimmed.startsWith('Language:')) continue;

      if (timeRegex.test(trimmed)) {
        if (bufferText && currentTimestamp) {
          transcript += `${currentTimestamp} ${bufferText.trim()}\n`;
          bufferText = "";
        }

        const startTime = trimmed.split(' --> ')[0];
        const parts = startTime.split(':');
        if (parts.length >= 2) {
            // Handles MM:SS.ms or HH:MM:SS.ms
            const secParts = parts[parts.length - 1].split(/[.,]/);
            const ss = secParts[0];
            let mm = 0;
            
            if (parts.length === 2) {
                mm = parseInt(parts[0]);
            } else if (parts.length === 3) {
                mm = parseInt(parts[0]) * 60 + parseInt(parts[1]);
            }
            
            currentTimestamp = `[${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}]`;
        }
      } else if (!trimmed.includes('-->')) {
        const clean = trimmed.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ');
        if (clean && !bufferText.endsWith(clean)) bufferText += clean + " ";
      }
    }

    if (bufferText && currentTimestamp) transcript += `${currentTimestamp} ${bufferText.trim()}\n`;
    return transcript;
  } catch (e) {
    console.warn("VTT Parse Error", e);
    return "";
  }
};

// --- STRATEGIES ---
const strategyInvidious = async (videoId: string): Promise<string> => {
  const instances = [...INVIDIOUS_INSTANCES].sort(() => 0.5 - Math.random());

  for (const instance of instances) {
    try {
      const apiUrl = `${instance}/api/v1/videos/${videoId}`;
      let jsonText = await robustFetch(apiUrl);
      if (!jsonText) continue;

      const data = JSON.parse(jsonText);
      const captions = data.captions || [];
      if (captions.length === 0) continue;

      // Priority: English Manual -> English Auto -> Any English -> First Available
      const track = captions.find((c: any) => c.label.includes('English') && !c.label.toLowerCase().includes('auto'))
        || captions.find((c: any) => c.label.includes('English'))
        || captions.find((c: any) => c.lang === 'en')
        || captions[0];

      if (track) {
        // Handle relative URLs
        const trackUrl = track.url.startsWith('http') ? track.url : `${instance}${track.url}`;
        const subText = await robustFetch(trackUrl);
        if (subText) {
          return parseVTTTranscript(subText);
        }
      }
    } catch (e) { continue; }
  }
  throw new Error("Invidious strategy exhausted");
};

const strategyPiped = async (videoId: string): Promise<string> => {
  const instances = [...PIPED_INSTANCES].sort(() => 0.5 - Math.random());

  for (const instance of instances) {
    try {
      const url = `${instance}/streams/${videoId}`;
      const jsonText = await robustFetch(url);
      if (!jsonText) continue;

      const data = JSON.parse(jsonText);
      const subtitles = data.subtitles || [];

      // Piped separates autoGenerated
      const track = subtitles.find((s: any) => s.code.startsWith('en') && !s.autoGenerated)
        || subtitles.find((s: any) => s.code.startsWith('en'))
        || subtitles[0];

      if (track) {
        const subText = await robustFetch(track.url);
        if (subText) {
          if (track.mimeType === 'text/vtt' || subText.includes('WEBVTT')) {
            return parseVTTTranscript(subText);
          }
          return parseXMLTranscript(subText);
        }
      }
    } catch (e) { continue; }
  }
  throw new Error("Piped strategy exhausted");
};

const strategyDeepScrape = async (videoId: string): Promise<string> => {
  const videoUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const html = await robustFetch(videoUrl);
  if (!html) throw new Error("Failed to fetch YouTube page HTML");

  if (html.includes('consent.google.com') || html.includes('before you continue')) {
    throw new Error("Scraping blocked by GDPR Consent Screen");
  }

  let tracks = [];

  // Try Method A: Regex for captionTracks inside window['ytInitialPlayerResponse'] or direct JSON
  const regex = /"captionTracks":\s*(\[.*?\])/;
  const match = html.match(regex);
  
  if (match && match[1]) {
    tracks = JSON.parse(match[1]);
  } else {
    // Try Method B: Parse ytInitialPlayerResponse variable
    const playerResponseRegex = /var ytInitialPlayerResponse = ({.+?});/;
    const playerMatch = html.match(playerResponseRegex);
    if (playerMatch && playerMatch[1]) {
        try {
            const playerResponse = JSON.parse(playerMatch[1]);
            tracks = playerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
        } catch(e) {}
    }
  }

  if (!tracks || tracks.length === 0) throw new Error("No captionTracks found in HTML");

  const track = tracks.find((t: any) => t.languageCode === 'en' && !t.kind)
    || tracks.find((t: any) => t.languageCode === 'en')
    || tracks[0];

  if (!track || !track.baseUrl) throw new Error("No valid track URL found");

  const xml = await robustFetch(track.baseUrl);
  if (!xml) throw new Error("Failed to download XML");

  return parseXMLTranscript(xml);
};

// --- MAIN EXPORT ---
export const getYoutubeTranscript = async (videoId: string): Promise<string> => {
  console.log(`[Transcript] Fetching for ${videoId}...`);

  // 1. Try Invidious
  try {
    console.log("Attempting Strategy: Invidious API");
    const text = await strategyInvidious(videoId);
    if (text && text.length > 50) return text;
  } catch (e) { console.warn("Invidious failed:", e); }

  // 2. Try Piped
  try {
    console.log("Attempting Strategy: Piped API");
    const text = await strategyPiped(videoId);
    if (text && text.length > 50) return text;
  } catch (e) { console.warn("Piped failed:", e); }

  // 3. Try Deep Scrape
  try {
    console.log("Attempting Strategy: Deep Scrape");
    const text = await strategyDeepScrape(videoId);
    if (text && text.length > 50) return text;
  } catch (e) { console.warn("Deep Scrape failed:", e); }

  throw new Error("Unable to retrieve subtitles. The video might be private, deleted, or all public instances are currently rate-limited.");
};

// --- HELPER FUNCTION (Request Example 2) ---
export const getTranscriptFromUrl = async (url: string): Promise<string> => {
  const videoId = extractVideoId(url);
  if (!videoId) {
    throw new Error("Invalid YouTube URL");
  }
  return getYoutubeTranscript(videoId);
};
