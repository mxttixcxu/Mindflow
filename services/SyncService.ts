import {
  Task, Test, Project, Session, FlashcardDeck, Flashcard,
  ChatSession, ChatMessage, AppSettings, VaultDocument,
  QuizAttempt, CalibrationEntry, SyncTombstone
} from '../types';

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
  vault_documents?: VaultDocument[];
  quiz_attempts?: QuizAttempt[];
  calibration_log?: CalibrationEntry[];
  tombstones?: SyncTombstone[];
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

async function supabasePull(
  cfg: SupabaseCloudConfig,
  email: string,
  passwordHash: string,
  sinceUpdatedAt?: number
): Promise<{ found: boolean; authorized: boolean; unchanged?: boolean; updatedAt?: number; bundle?: UserSyncBundle } | null> {
  if (!cfg.enabled || !cfg.url || !cfg.anonKey) return null;
  try {
    // Lightweight metadata check first when polling with sinceUpdatedAt (avoids re-downloading entire JSONB every 6s!)
    if (typeof sinceUpdatedAt === 'number' && sinceUpdatedAt > 0) {
      const metaEndpoint = `${cfg.url}/rest/v1/mindflow_sync?email=eq.${encodeURIComponent(email.toLowerCase())}&select=email,password_hash,updated_at`;
      const metaRes = await fetch(metaEndpoint, { headers: buildSupabaseHeaders(cfg.anonKey) });
      if (!metaRes.ok) return null;
      const metaRows = await metaRes.json();
      if (!Array.isArray(metaRows) || metaRows.length === 0) return { found: false, authorized: false };
      const metaRow = metaRows[0];
      if (metaRow.password_hash !== passwordHash) return { found: true, authorized: false };
      const remoteUpdatedAt = Number(metaRow.updated_at || 0);
      if (remoteUpdatedAt <= sinceUpdatedAt) {
        return { found: true, authorized: true, unchanged: true, updatedAt: remoteUpdatedAt };
      }
    }

    const endpoint = `${cfg.url}/rest/v1/mindflow_sync?email=eq.${encodeURIComponent(email.toLowerCase())}&select=email,password_hash,payload,updated_at`;
    const res = await fetch(endpoint, { headers: buildSupabaseHeaders(cfg.anonKey) });
    if (!res.ok) return null;
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) return { found: false, authorized: false };
    const row = rows[0];
    if (row.password_hash !== passwordHash) {
      return { found: true, authorized: false };
    }
    const remoteUpdatedAt = Number(row.updated_at || row.payload?.updatedAt || 0);
    return { found: true, authorized: true, unchanged: false, updatedAt: remoteUpdatedAt, bundle: row.payload as UserSyncBundle };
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
    (bundle.chat_history?.length || 0) +
    (bundle.vault_documents?.length || 0) +
    (bundle.quiz_attempts?.length || 0)
  );
}

function mergeTombstones(a: SyncTombstone[] = [], b: SyncTombstone[] = []): SyncTombstone[] {
  const map = new Map<string, SyncTombstone>();
  const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000; // Keep tombstones 90 days
  for (const t of [...a, ...b]) {
    if (!t || !t.id || !t.entity || (t.deletedAt || 0) < cutoff) continue;
    const key = `${t.entity}:${t.id}`;
    const prev = map.get(key);
    if (!prev || t.deletedAt > prev.deletedAt) {
      map.set(key, t);
    }
  }
  return Array.from(map.values());
}

function buildTombstoneLookup(tombstones: SyncTombstone[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const t of tombstones) {
    map.set(`${t.entity}:${t.id}`, t.deletedAt);
  }
  return map;
}

function mergeByIdWithTombstones<T extends { id: string; updatedAt?: number }>(
  newer: T[],
  older: T[],
  entity: SyncTombstone['entity'],
  tombstoneMap: Map<string, number>,
  fallbackNewerTs: number,
  fallbackOlderTs: number
): T[] {
  const map = new Map<string, { item: T; ts: number }>();

  const consider = (list: T[], fallbackTs: number) => {
    for (const item of list || []) {
      if (!item || !item.id) continue;
      const itemTs = item.updatedAt || fallbackTs;
      const deletedAt = tombstoneMap.get(`${entity}:${item.id}`);
      if (deletedAt && deletedAt >= itemTs) continue;
      const existing = map.get(item.id);
      if (!existing || itemTs >= existing.ts) {
        map.set(item.id, { item, ts: itemTs });
      }
    }
  };

  consider(older, fallbackOlderTs);
  consider(newer, fallbackNewerTs);

  return Array.from(map.values()).map((v) => v.item);
}

function mergeCardsPerCard(newerCards: Flashcard[] = [], olderCards: Flashcard[] = []): Flashcard[] {
  const map = new Map<string, Flashcard>();
  for (const c of olderCards) {
    if (c && c.id) map.set(c.id, c);
  }
  for (const c of newerCards) {
    if (!c || !c.id) continue;
    const prev = map.get(c.id);
    if (!prev) {
      map.set(c.id, c);
      continue;
    }
    const cTs = c.lastReviewedAt || 0;
    const pTs = prev.lastReviewedAt || 0;
    const winner = cTs >= pTs ? c : prev;
    const loser = cTs >= pTs ? prev : c;

    // Combine reviewDates & reviewLog without losing reviews done on either device
    const mergedDates = Array.from(new Set([...(loser.reviewDates || []), ...(winner.reviewDates || [])])).sort();
    const logMap = new Map<number, NonNullable<Flashcard['reviewLog']>[number]>();
    for (const entry of [...(loser.reviewLog || []), ...(winner.reviewLog || [])]) {
      if (entry && entry.ts) logMap.set(entry.ts, entry);
    }
    const mergedLog = Array.from(logMap.values()).sort((a, b) => a.ts - b.ts).slice(-200);

    map.set(c.id, {
      ...winner,
      reviewDates: mergedDates.length > 0 ? mergedDates.slice(-500) : winner.reviewDates,
      reviewLog: mergedLog.length > 0 ? mergedLog : winner.reviewLog,
    });
  }
  return Array.from(map.values());
}

export function mergeUserBundles(local: UserSyncBundle, remote: UserSyncBundle): UserSyncBundle {
  const localTs = local.updatedAt || 0;
  const remoteTs = remote.updatedAt || 0;
  const localIsNewer = localTs >= remoteTs;
  const primary = localIsNewer ? local : remote;
  const secondary = localIsNewer ? remote : local;
  const primaryTs = localIsNewer ? localTs : remoteTs;
  const secondaryTs = localIsNewer ? remoteTs : localTs;

  const tombstones = mergeTombstones(local.tombstones || [], remote.tombstones || []);
  const tombstoneMap = buildTombstoneLookup(tombstones);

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

  // Merge Flashcard Decks with per-card FSRS progress preservation & tombstone filtering
  const deckMap = new Map<string, FlashcardDeck>();
  for (const d of secondary.flashcard_decks || []) {
    if (!d?.id) continue;
    const del = tombstoneMap.get(`deck:${d.id}`);
    if (del && del >= (d.updatedAt || secondaryTs)) continue;
    deckMap.set(d.id, d);
  }
  for (const d of primary.flashcard_decks || []) {
    if (!d?.id) continue;
    const del = tombstoneMap.get(`deck:${d.id}`);
    if (del && del >= (d.updatedAt || primaryTs)) continue;
    const prev = deckMap.get(d.id);
    if (!prev) {
      deckMap.set(d.id, d);
    } else {
      const winner = (d.updatedAt || 0) >= (prev.updatedAt || 0) ? d : prev;
      const loser = winner === d ? prev : d;
      deckMap.set(d.id, {
        ...winner,
        cards: mergeCardsPerCard(winner.cards, loser.cards),
        updatedAt: Math.max(d.updatedAt || 0, prev.updatedAt || 0),
      });
    }
  }

  // Merge Chat Sessions respecting tombstones
  const mergedChatSessions = mergeByIdWithTombstones(
    primary.chat_sessions || [],
    secondary.chat_sessions || [],
    'chat_session',
    tombstoneMap,
    primaryTs,
    secondaryTs
  );
  const validSessionIds = new Set(mergedChatSessions.map((s) => s.id));

  // Merge Chat History
  const chatMap = new Map<string, ChatMessage & { id?: string; session_id?: string }>();
  for (const m of [...(secondary.chat_history || []), ...(primary.chat_history || [])]) {
    if (!m) continue;
    const sid = m.sessionId || m.session_id || '';
    if (sid && !validSessionIds.has(sid) && tombstoneMap.has(`chat_session:${sid}`)) continue;
    const key = m.id || `${sid}_${m.timestamp}_${m.role}`;
    chatMap.set(key, m);
  }
  const mergedChatHistory = Array.from(chatMap.values())
    .sort((a, b) => a.timestamp - b.timestamp)
    .slice(-400);

  // Merge Calibration Log
  const calMap = new Map<string, CalibrationEntry>();
  for (const entry of [...(secondary.calibration_log || []), ...(primary.calibration_log || [])]) {
    if (entry?.id) calMap.set(entry.id, entry);
  }
  const mergedCalibration = Array.from(calMap.values()).sort((a, b) => a.ts - b.ts).slice(-500);

  return {
    email: primary.email.toLowerCase(),
    passwordHash: primary.passwordHash || secondary.passwordHash,
    updatedAt: Math.max(localTs, remoteTs, Date.now()),
    user: {
      ...baseUser,
      name: primary.user.name || baseUser.name,
      avatar: primary.user.avatar || baseUser.avatar,
      xp: Math.max(local.user.xp || 0, remote.user.xp || 0),
      level: Math.max(local.user.level || 1, remote.user.level || 1),
      badges: JSON.stringify(mergedBadges),
    },
    tasks: mergeByIdWithTombstones(primary.tasks || [], secondary.tasks || [], 'task', tombstoneMap, primaryTs, secondaryTs),
    tests: mergeByIdWithTombstones(primary.tests || [], secondary.tests || [], 'test', tombstoneMap, primaryTs, secondaryTs),
    projects: mergeByIdWithTombstones(primary.projects || [], secondary.projects || [], 'project', tombstoneMap, primaryTs, secondaryTs),
    sessions: mergeByIdWithTombstones(primary.sessions || [], secondary.sessions || [], 'session', tombstoneMap, primaryTs, secondaryTs),
    flashcard_decks: Array.from(deckMap.values()),
    chat_sessions: mergedChatSessions,
    chat_history: mergedChatHistory,
    vault_documents: mergeByIdWithTombstones(
      primary.vault_documents || [],
      secondary.vault_documents || [],
      'vault_doc',
      tombstoneMap,
      primaryTs,
      secondaryTs
    ),
    quiz_attempts: mergeByIdWithTombstones(
      primary.quiz_attempts || [],
      secondary.quiz_attempts || [],
      'quiz_attempt',
      tombstoneMap,
      primaryTs,
      secondaryTs
    ).slice(-100),
    calibration_log: mergedCalibration,
    tombstones,
    settings: { ...(secondary.settings || {}), ...(primary.settings || {}) },
  };
}

class SyncService {
  public async getServerSyncInfo(): Promise<ServerSyncInfo> {
    try {
      const res = await fetch('/api/sync/status', { cache: 'no-store' });
      if (res.status === 404) {
        return { backend: 'offline', serverOutdated: true, lanUrls: [], syncedAccounts: 0 };
      }
      if (!res.ok) return { backend: 'offline', serverOutdated: false, lanUrls: [], syncedAccounts: 0 };
      const data = await res.json();
      return {
        backend: data.backend === 'supabase' ? 'supabase' : 'local-server',
        serverOutdated: false,
        lanUrls: Array.isArray(data.lanUrls) ? data.lanUrls : [],
        syncedAccounts: Number(data.syncedAccounts || 0),
      };
    } catch {
      return { backend: 'offline', serverOutdated: false, lanUrls: [], syncedAccounts: 0 };
    }
  }

  public async remoteAuth(email: string, password: string, sinceUpdatedAt?: number): Promise<RemoteAuthResult> {
    const cleanEmail = email.trim().toLowerCase();
    const passwordHash = sha256Hex(`${cleanEmail}:${password}`);

    // 1. Try client-configured Supabase Cloud first if enabled
    const cfg = getCloudConfig();
    if (cfg.enabled) {
      const cloudRes = await supabasePull(cfg, cleanEmail, passwordHash, sinceUpdatedAt);
      if (cloudRes && cloudRes.found) {
        return cloudRes;
      }
    }

    // 2. Try local / hosted MindFlow backend
    try {
      const res = await fetch('/api/sync/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({
          email: cleanEmail,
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

  public async pushBundle(
    bundle: UserSyncBundle,
    baseServerUpdatedAt?: number
  ): Promise<{
    ok: boolean;
    target: 'supabase' | 'local-server' | 'offline';
    serverOutdated?: boolean;
    conflict?: boolean;
    remoteBundle?: UserSyncBundle;
    updatedAt?: number;
    error?: string;
  }> {
    const normalized: UserSyncBundle = {
      ...bundle,
      email: bundle.email.trim().toLowerCase(),
      updatedAt: bundle.updatedAt || Date.now(),
    };

    let serverOk = false;
    let serverOutdated = false;
    let serverBackend: 'supabase' | 'local-server' = 'local-server';
    let serverError: string | undefined;
    let serverUpdatedAt = normalized.updatedAt;

    try {
      const res = await fetch('/api/sync/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({
          email: normalized.email,
          passwordHash: normalized.passwordHash,
          bundle: normalized,
          ...(typeof baseServerUpdatedAt === 'number' && baseServerUpdatedAt > 0
            ? { baseServerUpdatedAt }
            : {}),
        }),
      });

      if (res.status === 404) {
        serverOutdated = true;
      } else if (res.status === 409) {
        const conflictData = await res.json().catch(() => ({}));
        return {
          ok: false,
          target: conflictData.backend === 'supabase' ? 'supabase' : 'local-server',
          conflict: true,
          remoteBundle: conflictData.bundle,
          updatedAt: Number(conflictData.updatedAt || 0),
        };
      } else if (res.ok) {
        serverOk = true;
        const data = await res.json().catch(() => ({}));
        if (data.backend === 'supabase') serverBackend = 'supabase';
        if (typeof data.updatedAt === 'number') serverUpdatedAt = data.updatedAt;
      } else {
        const errData = await res.json().catch(() => ({}));
        serverError = errData.error || `HTTP ${res.status}`;
      }
    } catch {
      // ignore offline
    }

    const cfg = getCloudConfig();
    let cloudOk = false;
    if (cfg.enabled) {
      cloudOk = await supabasePush(cfg, normalized);
    }

    if (cloudOk) return { ok: true, target: 'supabase', updatedAt: serverUpdatedAt };
    if (serverOk) return { ok: true, target: serverBackend, updatedAt: serverUpdatedAt };
    return { ok: false, target: 'offline', serverOutdated, error: serverError };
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
