import { Task, Test, Project, Session, FlashcardDeck, ChatSession, ChatMessage, AppSettings } from '../types';

export interface SyncUserRecord {
  id: string;
  name: string;
  email: string;
  password: string;
  xp: number;
  level: number;
  avatar: string;
  badges: string;
  created_at: string;
}

export interface UserSyncBundle {
  email: string;
  passwordHash: string;
  updatedAt: number;
  user: SyncUserRecord;
  tasks: Task[];
  tests: Test[];
  projects: Project[];
  sessions: Session[];
  flashcard_decks: FlashcardDeck[];
  chat_sessions: ChatSession[];
  chat_history: (ChatMessage & { id?: string; session_id?: string })[];
  settings?: Partial<AppSettings>;
}

export interface SupabaseCloudConfig {
  url: string;
  anonKey: string;
  enabled: boolean;
}

const CLOUD_CONFIG_KEY = 'mindflow_supabase_cloud_v1';

export const SUPABASE_SETUP_SQL = `-- Esegui questo script una sola volta nell'SQL Editor del tuo progetto Supabase:
create table if not exists public.mindflow_sync (
  email text primary key,
  password_hash text not null,
  payload jsonb not null,
  updated_at bigint not null
);

alter table public.mindflow_sync enable row level security;

create policy "Allow anon sync access" on public.mindflow_sync
  for all
  using (true)
  with check (true);`;

/**
 * Pure-JS SHA-256 (works identically on HTTP LAN e.g. http://192.168.x.x:3000 AND HTTPS,
 * where window.crypto.subtle is unavailable on non-HTTPS phone connections).
 */
export function sha256Hex(message: string): string {
  const utf8 = new TextEncoder().encode(message);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);

  const bitLen = utf8.length * 8;
  const paddedLen = Math.ceil((utf8.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(utf8);
  buf[utf8.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const W = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) W[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }

  return Array.from(H).map(x => x.toString(16).padStart(8, '0')).join('');
}

export function getCloudConfig(): SupabaseCloudConfig {
  try {
    const raw = localStorage.getItem(CLOUD_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        url: String(parsed.url || '').trim().replace(/\/$/, ''),
        anonKey: String(parsed.anonKey || '').trim(),
        enabled: Boolean(parsed.enabled && parsed.url && parsed.anonKey),
      };
    }
  } catch {
    // ignore
  }
  return { url: '', anonKey: '', enabled: false };
}

export function saveCloudConfig(config: SupabaseCloudConfig) {
  const clean: SupabaseCloudConfig = {
    url: config.url.trim().replace(/\/$/, ''),
    anonKey: config.anonKey.trim(),
    enabled: Boolean(config.enabled && config.url.trim() && config.anonKey.trim()),
  };
  try {
    localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify(clean));
  } catch {
    // ignore
  }
  return clean;
}

// --- Direct Supabase REST API helpers (supports both new sb_publishable_ keys & legacy JWT anon keys) ---
function buildSupabaseHeaders(apiKey: string, extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { apikey: apiKey, ...(extra || {}) };
  if (apiKey.startsWith('eyJ')) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  return headers;
}

async function supabasePull(cfg: SupabaseCloudConfig, email: string, passwordHash: string): Promise<{ found: boolean; authorized: boolean; bundle?: UserSyncBundle } | null> {
  if (!cfg.enabled || !cfg.url || !cfg.anonKey) return null;
  try {
    const endpoint = `${cfg.url}/rest/v1/mindflow_sync?email=eq.${encodeURIComponent(email.toLowerCase())}&select=email,password_hash,payload,updated_at`;
    const res = await fetch(endpoint, {
      headers: buildSupabaseHeaders(cfg.anonKey),
    });
    if (!res.ok) return null;
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) return { found: false, authorized: false };
    const row = rows[0];
    if (row.password_hash !== passwordHash) {
      return { found: true, authorized: false };
    }
    return { found: true, authorized: true, bundle: row.payload as UserSyncBundle };
  } catch {
    return null;
  }
}

async function supabasePush(cfg: SupabaseCloudConfig, bundle: UserSyncBundle): Promise<boolean> {
  if (!cfg.enabled || !cfg.url || !cfg.anonKey) return false;
  try {
    const endpoint = `${cfg.url}/rest/v1/mindflow_sync?on_conflict=email`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: buildSupabaseHeaders(cfg.anonKey, {
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates',
      }),
      body: JSON.stringify({
        email: bundle.email.toLowerCase(),
        password_hash: bundle.passwordHash,
        payload: bundle,
        updated_at: bundle.updatedAt,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export interface ServerSyncInfo {
  backend: 'supabase' | 'local-server' | 'offline';
  serverOutdated: boolean;
  lanUrls: string[];
  syncedAccounts: number;
}

export interface RemoteAuthResult {
  found: boolean;
  authorized: boolean;
  unchanged?: boolean;
  updatedAt?: number;
  bundle?: UserSyncBundle;
  serverOutdated?: boolean;
}

export function countBundleItems(bundle: UserSyncBundle | null | undefined): number {
  if (!bundle) return 0;
  return (
    (bundle.tasks?.length || 0) +
    (bundle.tests?.length || 0) +
    (bundle.projects?.length || 0) +
    (bundle.sessions?.length || 0) +
    (bundle.flashcard_decks?.length || 0) +
    (bundle.chat_sessions?.length || 0) +
    (bundle.chat_history?.length || 0)
  );
}

function mergeById<T extends { id: string }>(newer: T[], older: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of older || []) {
    if (item && item.id) map.set(item.id, item);
  }
  for (const item of newer || []) {
    if (item && item.id) map.set(item.id, item);
  }
  return Array.from(map.values());
}

export function mergeUserBundles(local: UserSyncBundle, remote: UserSyncBundle): UserSyncBundle {
  const localIsNewer = (local.updatedAt || 0) >= (remote.updatedAt || 0);
  const primary = localIsNewer ? local : remote;
  const secondary = localIsNewer ? remote : local;

  // Prefer remote's canonical user ID if remote has items or was created earlier
  const preferRemoteUser =
    countBundleItems(remote) > countBundleItems(local) ||
    (countBundleItems(remote) > 0 && (remote.user.created_at || '') <= (local.user.created_at || ''));
  const baseUser = preferRemoteUser ? remote.user : local.user;

  let mergedBadges: any[] = [];
  try {
    const b1 = JSON.parse(secondary.user.badges || '[]');
    const b2 = JSON.parse(primary.user.badges || '[]');
    const badgeMap = new Map<string, any>();
    for (const b of [...(Array.isArray(b1) ? b1 : []), ...(Array.isArray(b2) ? b2 : [])]) {
      if (b && b.id) badgeMap.set(b.id, b);
    }
    mergedBadges = Array.from(badgeMap.values());
  } catch {
    mergedBadges = [];
  }

  const mergedUser: SyncUserRecord = {
    ...baseUser,
    name: primary.user.name || secondary.user.name || baseUser.name,
    avatar: primary.user.avatar || secondary.user.avatar || baseUser.avatar,
    xp: Math.max(Number(local.user.xp) || 0, Number(remote.user.xp) || 0),
    level: Math.max(Number(local.user.level) || 1, Number(remote.user.level) || 1),
    badges: JSON.stringify(mergedBadges),
  };

  // Merge decks keeping the more recently updated version of each deck
  const deckMap = new Map<string, FlashcardDeck>();
  for (const d of [...(secondary.flashcard_decks || []), ...(primary.flashcard_decks || [])]) {
    if (!d || !d.id) continue;
    const prev = deckMap.get(d.id);
    if (!prev || (d.updatedAt || 0) >= (prev.updatedAt || 0)) {
      deckMap.set(d.id, d);
    }
  }

  // Merge chat history deduplicating by id or (sessionId, timestamp, role)
  const chatMap = new Map<string, ChatMessage & { id?: string; session_id?: string }>();
  for (const m of [...(secondary.chat_history || []), ...(primary.chat_history || [])]) {
    if (!m) continue;
    const key = m.id || `${m.sessionId || m.session_id || ''}:${m.timestamp}:${m.role}`;
    chatMap.set(key, m);
  }
  const mergedChatHistory = Array.from(chatMap.values()).sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));

  const mergedChatSessions = mergeById(primary.chat_sessions || [], secondary.chat_sessions || []).sort(
    (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)
  );

  return {
    email: mergedUser.email.trim().toLowerCase(),
    passwordHash: sha256Hex(`${mergedUser.email.trim().toLowerCase()}:${mergedUser.password}`),
    updatedAt: Math.max(local.updatedAt || 0, remote.updatedAt || 0, Date.now()),
    user: mergedUser,
    tasks: mergeById(primary.tasks || [], secondary.tasks || []),
    tests: mergeById(primary.tests || [], secondary.tests || []),
    projects: mergeById(primary.projects || [], secondary.projects || []),
    sessions: mergeById(primary.sessions || [], secondary.sessions || []),
    flashcard_decks: Array.from(deckMap.values()),
    chat_sessions: mergedChatSessions,
    chat_history: mergedChatHistory,
    settings: { ...(secondary.settings || {}), ...(primary.settings || {}) },
  };
}

class SyncService {
  public async getServerSyncInfo(): Promise<ServerSyncInfo> {
    const cfg = getCloudConfig();
    try {
      const res = await fetch('/api/sync/status', { cache: 'no-store' });
      if (res.status === 404) {
        return {
          backend: cfg.enabled ? 'supabase' : 'offline',
          serverOutdated: true,
          lanUrls: [],
          syncedAccounts: 0,
        };
      }
      if (!res.ok) {
        return {
          backend: cfg.enabled ? 'supabase' : 'offline',
          serverOutdated: false,
          lanUrls: [],
          syncedAccounts: 0,
        };
      }
      const data = await res.json();
      return {
        backend: cfg.enabled ? 'supabase' : data.backend === 'supabase' ? 'supabase' : 'local-server',
        serverOutdated: false,
        lanUrls: Array.isArray(data.lanUrls) ? data.lanUrls : [],
        syncedAccounts: Number(data.syncedAccounts) || 0,
      };
    } catch {
      return {
        backend: cfg.enabled ? 'supabase' : 'offline',
        serverOutdated: false,
        lanUrls: [],
        syncedAccounts: 0,
      };
    }
  }

  public async getServerSyncBackend(): Promise<'supabase' | 'local-server' | 'offline'> {
    const info = await this.getServerSyncInfo();
    return info.backend;
  }

  public async remoteAuth(email: string, password: string, sinceUpdatedAt?: number): Promise<RemoteAuthResult> {
    const normalizedEmail = email.trim().toLowerCase();
    const passwordHash = sha256Hex(`${normalizedEmail}:${password}`);

    // 1. Try client-configured Supabase Cloud first if enabled
    const cfg = getCloudConfig();
    if (cfg.enabled) {
      const cloudRes = await supabasePull(cfg, normalizedEmail, passwordHash);
      if (cloudRes && cloudRes.found) {
        const remoteTs = Number(cloudRes.bundle?.updatedAt || 0);
        if (sinceUpdatedAt && remoteTs > 0 && remoteTs <= sinceUpdatedAt) {
          return { found: true, authorized: cloudRes.authorized, unchanged: true, updatedAt: remoteTs };
        }
        return { ...cloudRes, unchanged: false, updatedAt: remoteTs };
      }
    }

    // 2. Primary / Fallback: MindFlow Express server (/api/sync/auth)
    try {
      const res = await fetch('/api/sync/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({
          email: normalizedEmail,
          passwordHash,
          rawPassword: password,
          ...(typeof sinceUpdatedAt === 'number' && sinceUpdatedAt > 0 ? { sinceUpdatedAt } : {}),
        }),
      });
      if (res.status === 404) {
        return { found: false, authorized: false, serverOutdated: true };
      }
      if (res.status === 401) {
        return { found: true, authorized: false };
      }
      if (!res.ok) return { found: false, authorized: false };
      const data = await res.json();
      return {
        found: Boolean(data.found),
        authorized: Boolean(data.authorized),
        unchanged: Boolean(data.unchanged),
        updatedAt: Number(data.updatedAt || data.bundle?.updatedAt || 0),
        bundle: data.bundle,
      };
    } catch {
      return { found: false, authorized: false };
    }
  }

  public async pushBundle(bundle: UserSyncBundle): Promise<{ ok: boolean; target: 'supabase' | 'local-server' | 'offline'; serverOutdated?: boolean }> {
    const normalized: UserSyncBundle = {
      ...bundle,
      email: bundle.email.trim().toLowerCase(),
      updatedAt: bundle.updatedAt || Date.now(),
    };

    let serverOk = false;
    let serverOutdated = false;
    let serverBackend: 'supabase' | 'local-server' = 'local-server';
    try {
      const res = await fetch('/api/sync/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({
          email: normalized.email,
          passwordHash: normalized.passwordHash,
          bundle: normalized,
        }),
      });
      if (res.status === 404) {
        serverOutdated = true;
      } else if (res.ok) {
        serverOk = true;
        const data = await res.json().catch(() => ({}));
        if (data.backend === 'supabase') serverBackend = 'supabase';
      }
    } catch {
      // ignore offline
    }

    const cfg = getCloudConfig();
    let cloudOk = false;
    if (cfg.enabled) {
      cloudOk = await supabasePush(cfg, normalized);
    }

    if (cloudOk) return { ok: true, target: 'supabase' };
    if (serverOk) return { ok: true, target: serverBackend };
    return { ok: false, target: 'offline', serverOutdated };
  }

  public async pullBundle(email: string, password: string): Promise<UserSyncBundle | null> {
    const res = await this.remoteAuth(email, password);
    if (res.found && res.authorized && res.bundle) {
      return res.bundle;
    }
    return null;
  }

  public async testSupabaseConnection(url: string, anonKey: string): Promise<{ ok: boolean; error?: string }> {
    const cleanUrl = url.trim().replace(/\/$/, '');
    const cleanKey = anonKey.trim();
    if (!cleanUrl || !cleanKey) return { ok: false, error: 'URL o Key mancanti' };
    try {
      const res = await fetch(`${cleanUrl}/rest/v1/mindflow_sync?select=email&limit=1`, {
        headers: buildSupabaseHeaders(cleanKey),
      });
      if (res.ok) return { ok: true };
      const text = await res.text();
      return { ok: false, error: `HTTP ${res.status}: ${text.slice(0, 120)}` };
    } catch (e: any) {
      return { ok: false, error: e?.message || 'Errore di rete' };
    }
  }
}

export const syncService = new SyncService();
