export type MediaKind = 'pdf' | 'image' | 'video' | 'youtube' | 'audio' | 'office' | 'text';

export interface OralAttachmentItem {
  id: string;
  name: string;
  mimeType: string;
  kind: MediaKind;
  sizeBytes?: number;
  uri?: string;
  base64?: string;
  previewUrl?: string; // Object URL or YouTube thumbnail
  vaultDocId?: string;
  rawFile?: File;
  status: 'uploading' | 'ready' | 'error';
  error?: string;
}

export const ORAL_MEDIA_ACCEPT = [
  'application/pdf',
  '.pdf',
  'image/*',
  'video/*',
  '.mp4', '.mov', '.webm', '.mpeg', '.mpg', '.avi', '.wmv', '.flv', '.3gp', '.m4v',
  'audio/*',
  '.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac', '.aiff',
  '.docx', '.doc', '.dotx', '.odt',
  '.pptx', '.ppt', '.odp',
  '.xlsx', '.xls', '.ods',
  'text/*',
  '.txt', '.md', '.csv', '.tsv', '.json', '.html', '.xml', '.css',
  '.js', '.ts', '.tsx', '.jsx', '.py', '.java', '.c', '.cpp', '.cc', '.cxx', '.h', '.hpp', '.hh',
  '.cs', '.go', '.rs', '.sql', '.sh', '.bash', '.zsh', '.s', '.asm', '.kt', '.swift', '.php', '.rb',
  '.yaml', '.yml', '.toml', '.ini', '.conf', '.tex', '.ipynb',
].join(',');

const CLIENT_EXT_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  dotx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.template',
  odt: 'application/vnd.oasis.opendocument.text',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ppt: 'application/vnd.ms-powerpoint',
  odp: 'application/vnd.oasis.opendocument.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/mov',
  webm: 'video/webm',
  mpeg: 'video/mpeg',
  mpg: 'video/mpg',
  avi: 'video/avi',
  wmv: 'video/wmv',
  flv: 'video/x-flv',
  '3gp': 'video/3gpp',
  '3gpp': 'video/3gpp',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
  aiff: 'audio/aiff',
  aif: 'audio/aiff',
  txt: 'text/plain',
  md: 'text/plain',
  markdown: 'text/plain',
  csv: 'text/csv',
  tsv: 'text/plain',
  json: 'text/plain',
  html: 'text/html',
  htm: 'text/html',
  xml: 'text/plain',
  css: 'text/plain',
  js: 'text/plain',
  mjs: 'text/plain',
  jsx: 'text/plain',
  ts: 'text/plain',
  tsx: 'text/plain',
  py: 'text/plain',
  java: 'text/plain',
  c: 'text/plain',
  h: 'text/plain',
  cpp: 'text/plain',
  cc: 'text/plain',
  cxx: 'text/plain',
  hpp: 'text/plain',
  hh: 'text/plain',
  cs: 'text/plain',
  go: 'text/plain',
  rs: 'text/plain',
  sql: 'text/plain',
  sh: 'text/plain',
  bash: 'text/plain',
  zsh: 'text/plain',
  s: 'text/plain',
  asm: 'text/plain',
  kt: 'text/plain',
  swift: 'text/plain',
  php: 'text/plain',
  rb: 'text/plain',
  pl: 'text/plain',
  yaml: 'text/plain',
  yml: 'text/plain',
  toml: 'text/plain',
  ini: 'text/plain',
  conf: 'text/plain',
  cfg: 'text/plain',
  makefile: 'text/plain',
  dockerfile: 'text/plain',
  readme: 'text/plain',
  tex: 'text/plain',
  r: 'text/plain',
  ipynb: 'text/plain',
};

export function inferMediaMimeType(fileName: string, browserMime?: string): string {
  const clean = String(browserMime || '').split(';')[0].trim().toLowerCase();
  const ext = fileName.split('.').pop()?.toLowerCase() || '';

  if (clean === 'video/quicktime') return 'video/mov';
  if (clean === 'video/x-msvideo') return 'video/avi';
  if (clean === 'video/x-ms-wmv') return 'video/wmv';
  if (clean === 'video/x-m4v') return 'video/mp4';
  if (clean === 'audio/x-m4a' || clean === 'audio/m4a') return 'audio/mp4';
  if (clean === 'audio/x-wav' || clean === 'audio/wave') return 'audio/wav';
  if (clean === 'audio/mp3') return 'audio/mpeg';
  if (clean === 'image/jpg') return 'image/jpeg';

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

  if (ext && CLIENT_EXT_MIME[ext]) {
    return CLIENT_EXT_MIME[ext];
  }

  return 'application/pdf';
}

export function normalizeYouTubeUrl(raw: string): { url: string; videoId: string; thumbnail: string } | null {
  try {
    const trimmed = raw.trim();
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const u = new URL(withProto);
    const host = u.hostname.replace(/^www\./i, '').toLowerCase();
    let videoId: string | null = null;
    if (host === 'youtu.be') {
      videoId = u.pathname.replace(/^\/+/, '').split('/')[0] || null;
    } else if (host === 'youtube.com' || host === 'm.youtube.com') {
      videoId = u.searchParams.get('v');
      if (!videoId) {
        const m = u.pathname.match(/^\/(shorts|live|embed)\/([^/?#]+)/i);
        if (m?.[2]) videoId = m[2];
      }
    }
    if (!videoId || !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) return null;
    return {
      url: `https://www.youtube.com/watch?v=${videoId}`,
      videoId,
      thumbnail: `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`,
    };
  } catch {
    return null;
  }
}

export function categorizeMedia(mimeType: string, uri?: string): MediaKind {
  if (uri && normalizeYouTubeUrl(uri)) return 'youtube';
  const m = (mimeType || '').toLowerCase();
  if (m === 'application/pdf') return 'pdf';
  if (m.startsWith('image/')) return 'image';
  if (m.startsWith('video/')) return 'video';
  if (m.startsWith('audio/')) return 'audio';
  if (
    m.includes('wordprocessingml') ||
    m.includes('presentationml') ||
    m.includes('spreadsheetml') ||
    m.includes('msword') ||
    m.includes('ms-powerpoint') ||
    m.includes('ms-excel') ||
    m.includes('opendocument')
  ) {
    return 'office';
  }
  return 'text';
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const str = String(reader.result || '');
      resolve(str.includes(',') ? str.split(',')[1] : str);
    };
    reader.onerror = () => reject(new Error(`Impossibile leggere ${file.name}`));
    reader.readAsDataURL(file);
  });
}

/**
 * Extracts dropped files from a DataTransfer, recursively traversing dropped
 * folders (via webkitGetAsEntry when supported) and skipping OS junk files.
 */
export async function extractDroppedFiles(dataTransfer: DataTransfer): Promise<File[]> {
  const isJunkFile = (name: string) =>
    !name || name.startsWith('.') || name === 'Thumbs.db' || name === 'desktop.ini' || name === '__MACOSX';

  const items = dataTransfer.items ? Array.from(dataTransfer.items) : [];
  const entries = items
    .map(item => (typeof (item as any).webkitGetAsEntry === 'function' ? (item as any).webkitGetAsEntry() : null))
    .filter(Boolean);

  if (entries.length === 0) {
    return Array.from(dataTransfer.files || []).filter(f => !isJunkFile(f.name));
  }

  const files: File[] = [];
  const readEntry = async (entry: any, depth = 0): Promise<void> => {
    if (!entry || depth > 5) return;
    if (entry.isFile) {
      await new Promise<void>(resolve => {
        entry.file(
          (f: File) => {
            if (!isJunkFile(f.name)) files.push(f);
            resolve();
          },
          () => resolve()
        );
      });
    } else if (entry.isDirectory) {
      if (isJunkFile(entry.name) || entry.name === 'node_modules') return;
      const reader = entry.createReader();
      const readAll = async (): Promise<any[]> => {
        const batch: any[] = await new Promise(resolve =>
          reader.readEntries((res: any[]) => resolve(res || []), () => resolve([]))
        );
        if (batch.length === 0) return [];
        const more = await readAll();
        return [...batch, ...more];
      };
      const children = await readAll();
      for (const child of children) {
        await readEntry(child, depth + 1);
      }
    }
  };

  for (const entry of entries) {
    await readEntry(entry, 0);
  }
  return files;
}
