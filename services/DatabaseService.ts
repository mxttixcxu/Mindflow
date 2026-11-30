import {
  User, Task, Test, Project, Session, ChatMessage, ChatSession,
  FlashcardDeck, AppSettings, VaultDocument, QuizAttempt,
  CalibrationEntry, SyncTombstone
} from '../types';
import { notifyToast } from '../context/UIContext';
import { UserSyncBundle, sha256Hex } from './SyncService';
import { idbGet, idbSet, idbEstimateUsageMB, idbDeleteVaultBlob } from '../utils/indexedDb';

// DB Schema Definitions
interface DBStructure {
  users: UserRecord[];
  tasks: TaskRecord[];
  tests: TestRecord[];
  projects: ProjectRecord[];
  sessions: SessionRecord[];
  chat_history: ChatRecord[];
  chat_sessions: ChatSessionRecord[];
  flashcard_decks: FlashcardDeckRecord[];
  vault_documents: VaultDocumentRecord[];
  quiz_attempts: QuizAttemptRecord[];
  calibration_log: CalibrationRecord[];
  tombstones: TombstoneRecord[];
  lastSavedAt?: number;
}

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  password: string; // Deprecated: always kept empty ('') after hash migration
  passwordHash?: string;
  xp: number;
  level: number;
  avatar: string;
  badges: string; // JSON string
  created_at: string;
}

interface TaskRecord extends Task { user_id: string; }
interface TestRecord extends Test { user_id: string; }
interface ProjectRecord extends Project { user_id: string; }
interface SessionRecord extends Session { user_id: string; }
interface ChatSessionRecord extends ChatSession { user_id: string; }
interface ChatRecord extends ChatMessage {
  id: string;
  user_id: string;
  session_id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: number;
}
interface FlashcardDeckRecord extends FlashcardDeck { user_id: string; }
interface VaultDocumentRecord extends VaultDocument { user_id: string; }
interface QuizAttemptRecord extends QuizAttempt { user_id: string; }
interface CalibrationRecord extends CalibrationEntry { user_id: string; }
interface TombstoneRecord extends SyncTombstone { user_id: string; }

const DB_KEY = 'mindflow_sql_db_v1';
const IDB_DB_KEY = 'mindflow_db_snapshot_v2';

function createEmptyDB(): DBStructure {
  return {
    users: [],
    tasks: [],
    tests: [],
    projects: [],
    sessions: [],
    chat_history: [],
    chat_sessions: [],
    flashcard_decks: [],
    vault_documents: [],
    quiz_attempts: [],
    calibration_log: [],
    tombstones: [],
  };
}

function sanitizeUserRecord(u: Partial<UserRecord>): UserRecord {
  const email = String(u.email || '').trim();
  const cleanEmail = email.toLowerCase();
  const rawPwd = typeof u.password === 'string' ? u.password : '';
  // Migrate any legacy plaintext password immediately to SHA-256 hash & wipe plaintext
  const isAlreadyHexHash = /^[a-f0-9]{64}$/i.test(rawPwd);
  const passwordHash =
    u.passwordHash ||
    (rawPwd ? (isAlreadyHexHash ? rawPwd.toLowerCase() : sha256Hex(`${cleanEmail}:${rawPwd}`)) : '');
  return {
    id: String(u.id || ''),
    name: String(u.name || 'Student'),
    email,
    password: '',
    passwordHash,
    xp: Number(u.xp) || 0,
    level: Number(u.level) || 1,
    avatar: String(u.avatar || '🎓'),
    badges: typeof u.badges === 'string' ? u.badges : JSON.stringify(u.badges || []),
    created_at: String(u.created_at || new Date().toISOString()),
  };
}

function normalizeDB(parsed: Partial<DBStructure> | null | undefined): DBStructure {
  return {
    users: Array.isArray(parsed?.users) ? parsed!.users.map(sanitizeUserRecord) : [],
    tasks: Array.isArray(parsed?.tasks) ? parsed!.tasks : [],
    tests: Array.isArray(parsed?.tests) ? parsed!.tests : [],
    projects: Array.isArray(parsed?.projects) ? parsed!.projects : [],
    sessions: Array.isArray(parsed?.sessions) ? parsed!.sessions : [],
    chat_history: Array.isArray(parsed?.chat_history) ? parsed!.chat_history : [],
    chat_sessions: Array.isArray(parsed?.chat_sessions) ? parsed!.chat_sessions : [],
    flashcard_decks: Array.isArray(parsed?.flashcard_decks) ? parsed!.flashcard_decks : [],
    vault_documents: Array.isArray(parsed?.vault_documents) ? parsed!.vault_documents : [],
    quiz_attempts: Array.isArray(parsed?.quiz_attempts) ? parsed!.quiz_attempts : [],
    calibration_log: Array.isArray(parsed?.calibration_log) ? parsed!.calibration_log : [],
    tombstones: Array.isArray(parsed?.tombstones) ? parsed!.tombstones : [],
    lastSavedAt: typeof parsed?.lastSavedAt === 'number' ? parsed.lastSavedAt : 0,
  };
}

export class DatabaseService {
  private db: DBStructure;
  private changeListeners = new Set<() => void>();
  private suppressNotify = false;
  private idbHydrated = false;
  private idbWriteTimer: ReturnType<typeof setTimeout> | null = null;
  private lastLocalStorageOverflowWarned = false;

  constructor() {
    this.db = this.loadDBFromLocalStorage();
    this.migrateChatData();
    if (typeof window !== 'undefined') {
      const flushOnUnload = () => { this.flushIndexedDB().catch(() => {}); };
      window.addEventListener('pagehide', flushOnUnload);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flushOnUnload();
      });
    }
  }

  public async flushIndexedDB(): Promise<boolean> {
    if (this.idbWriteTimer) {
      clearTimeout(this.idbWriteTimer);
      this.idbWriteTimer = null;
    }
    return idbSet(IDB_DB_KEY, this.buildLightweightSnapshot()).catch(() => false);
  }

  public onChange(listener: () => void): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  private emitChange() {
    if (this.suppressNotify) return;
    this.changeListeners.forEach((fn) => {
      try { fn(); } catch {}
    });
  }

  /**
   * Hydrate asynchronously from IndexedDB (primary durable store beyond 4.2 MB localStorage cap).
   * Compares lastSavedAt timestamps first so edits/reviews/deletions saved in IndexedDB are NEVER
   * overwritten by a frozen/stale localStorage mirror!
   */
  public async initFromIndexedDB(): Promise<boolean> {
    if (this.idbHydrated) return false;
    this.idbHydrated = true;
    try {
      const idbSnap = await idbGet<Partial<DBStructure>>(IDB_DB_KEY);
      if (idbSnap) {
        const normalized = normalizeDB(idbSnap);
        const count = (d: DBStructure) =>
          d.users.length + d.tasks.length + d.tests.length + d.projects.length +
          d.sessions.length + d.flashcard_decks.length +
          d.flashcard_decks.reduce((acc, dk) => acc + (dk.cards?.length || 0), 0) +
          d.chat_sessions.length + d.chat_history.length +
          d.vault_documents.length + d.quiz_attempts.length + d.calibration_log.length;

        const idbTs = normalized.lastSavedAt || 0;
        const lsTs = this.db.lastSavedAt || 0;
        const idbIsNewer =
          idbTs > lsTs ||
          (this.db.users.length === 0 && normalized.users.length > 0) ||
          (idbTs === lsTs && count(normalized) >= count(this.db) && count(normalized) > 0);

        if (idbIsNewer) {
          this.db = normalized;
          this.migrateChatData();
          return true;
        }
      }
      // Only seed IndexedDB from localStorage when IDB is empty or strictly older
      await idbSet(IDB_DB_KEY, this.buildLightweightSnapshot());
    } catch {
      // Fallback gracefully to localStorage
    }
    return false;
  }

  private loadDBFromLocalStorage(): DBStructure {
    try {
      const stored = localStorage.getItem(DB_KEY);
      if (stored) {
        return normalizeDB(JSON.parse(stored));
      }
    } catch (e) {
      console.error('Failed to parse DB', e);
    }
    return createEmptyDB();
  }

  private buildLightweightSnapshot(): DBStructure {
    return {
      ...this.db,
      chat_history: this.db.chat_history.map((msg) => {
        if (msg.attachments && msg.attachments.length > 0) {
          return {
            ...msg,
            attachments: msg.attachments.map((att) => ({
              mimeType: att.mimeType,
              fileName: att.fileName,
              vaultDocId: att.vaultDocId,
              geminiFileUri: att.geminiFileUri,
              data: '', // Keep heavy Base64 out of main DB snapshot (stored in IDB vault_blobs)
            })),
          };
        }
        return msg;
      }),
    };
  }

  private scheduleIndexedDBSave() {
    if (this.idbWriteTimer) clearTimeout(this.idbWriteTimer);
    this.idbWriteTimer = setTimeout(() => {
      this.idbWriteTimer = null;
      idbSet(IDB_DB_KEY, this.buildLightweightSnapshot()).catch(() => {});
    }, 150);
  }

  private saveDB() {
    this.db.lastSavedAt = Date.now();
    const storageDB = this.buildLightweightSnapshot();

    // 1. Primary durable persistence: IndexedDB (hundreds of MB, non-blocking)
    this.scheduleIndexedDBSave();

    // 2. Fast synchronous mirror in localStorage while under ~4.2 MB
    try {
      const serialized = JSON.stringify(storageDB);
      if (serialized.length * 2 < 4.2 * 1024 * 1024) {
        localStorage.setItem(DB_KEY, serialized);
      } else if (!this.lastLocalStorageOverflowWarned) {
        this.lastLocalStorageOverflowWarned = true;
        console.info('[DB] Dataset exceeds localStorage mirror cap — persisting full state in IndexedDB.');
      }
      this.emitChange();
    } catch (e: any) {
      if (e?.name === 'QuotaExceededError' || e?.code === 22) {
        // Trim ONLY oversized old chat history on live DB if extreme, while relying on IndexedDB!
        if (this.db.chat_history.length > 120) {
          this.db.chat_history = this.db.chat_history.slice(-120);
        }
        this.db.lastSavedAt = Date.now();
        idbSet(IDB_DB_KEY, this.buildLightweightSnapshot()).then((ok) => {
          if (!ok && !this.lastLocalStorageOverflowWarned) {
            this.lastLocalStorageOverflowWarned = true;
            notifyToast('Memoria locale quasi piena. Esporta un backup JSON nelle Impostazioni.', 'warning');
          }
        });
        this.emitChange();
      } else {
        console.error('Failed to save DB:', e);
        this.emitChange();
      }
    }
  }

  // Real compression & hygiene: prunes stale tombstones (>90d), orphaned chat messages, and duplicate logs
  public compressDatabase(): { ok: boolean; removedItems: number } {
    let removedItems = 0;
    const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;

    const beforeTomb = this.db.tombstones.length;
    this.db.tombstones = this.db.tombstones.filter((t) => (t.deletedAt || 0) >= cutoff);
    removedItems += beforeTomb - this.db.tombstones.length;

    const sessionIds = new Set(this.db.chat_sessions.map((s) => s.id));
    const beforeChat = this.db.chat_history.length;
    this.db.chat_history = this.db.chat_history.filter((c) => !c.session_id || sessionIds.has(c.session_id));
    removedItems += beforeChat - this.db.chat_history.length;

    // Strip any stray inline base64 attachments from chat history in RAM
    this.db.chat_history = this.db.chat_history.map((msg) =>
      msg.attachments?.some((a) => a.data && a.data.length > 0)
        ? { ...msg, attachments: msg.attachments.map((a) => ({ ...a, data: '' })) }
        : msg
    );

    // Compact long reviewLogs on cards
    this.db.flashcard_decks = this.db.flashcard_decks.map((d) => ({
      ...d,
      cards: (d.cards || []).map((c) => ({
        ...c,
        reviewDates: c.reviewDates ? c.reviewDates.slice(-365) : c.reviewDates,
        reviewLog: c.reviewLog ? c.reviewLog.slice(-150) : c.reviewLog,
      })),
    }));

    this.saveDB();
    idbSet(IDB_DB_KEY, this.buildLightweightSnapshot()).catch(() => {});
    return { ok: true, removedItems };
  }

  public getStorageUsage(): number {
    try {
      const snap = JSON.stringify(this.buildLightweightSnapshot());
      return parseFloat(((snap.length * 2) / 1024 / 1024).toFixed(2));
    } catch {
      return 0;
    }
  }

  public async getFullStorageQuota(): Promise<{ usedMB: number; quotaMB: number }> {
    const est = await idbEstimateUsageMB();
    const dbSize = this.getStorageUsage();
    return { usedMB: Math.max(est.usedMB, dbSize), quotaMB: Math.max(est.quotaMB, 50) };
  }

  public generateId(): string {
    return Date.now().toString(36) + Math.random().toString(36).substring(2, 9);
  }

  private migrateChatData() {
    let changed = false;
    const usersWithMessages = new Set(this.db.chat_history.map((c) => c.user_id));

    usersWithMessages.forEach((userId) => {
      const userMessages = this.db.chat_history.filter((c) => c.user_id === userId && !c.session_id);
      if (userMessages.length > 0) {
        const defaultSessionId = this.generateId();
        this.db.chat_sessions.push({
          id: defaultSessionId,
          user_id: userId,
          title: 'General Chat (Restored)',
          createdAt: userMessages[0].timestamp,
          updatedAt: userMessages[userMessages.length - 1].timestamp,
        });
        this.db.chat_history.forEach((c) => {
          if (c.user_id === userId && !c.session_id) c.session_id = defaultSessionId;
        });
        changed = true;
      }
    });

    if (changed) this.saveDB();
  }

  // --- TOMBSTONES ---
  public recordTombstone(userId: string, entity: SyncTombstone['entity'], id: string) {
    if (!id) return;
    const now = Date.now();
    this.db.tombstones = this.db.tombstones.filter(
      (t) => !(t.user_id === userId && t.entity === entity && t.id === id)
    );
    this.db.tombstones.push({ user_id: userId, entity, id, deletedAt: now });
  }

  public getTombstones(userId: string): SyncTombstone[] {
    return this.db.tombstones
      .filter((t) => t.user_id === userId)
      .map(({ user_id, ...rest }) => rest);
  }

  // --- LOSSLESS JSON EXPORT / IMPORT ---
  public exportToJSON(userId?: string): string {
    const snap = this.buildLightweightSnapshot();
    const settingsByUser: Record<string, Partial<AppSettings>> = {};
    snap.users.forEach((u) => {
      if (userId && u.id !== userId) return;
      try {
        const raw = localStorage.getItem(`settings_${u.id}`);
        if (raw) settingsByUser[u.id] = JSON.parse(raw);
      } catch {}
    });

    return JSON.stringify(
      {
        format: 'mindflow-backup-json',
        version: 2,
        exportedAt: new Date().toISOString(),
        data: snap,
        settingsByUser,
      },
      null,
      2
    );
  }

  public importFromJSON(jsonText: string): boolean {
    try {
      const parsed = JSON.parse(jsonText);
      const data: Partial<DBStructure> = parsed?.data || parsed;
      if (!data || typeof data !== 'object') {
        throw new Error('Invalid JSON structure');
      }
      this.mergeData(normalizeDB(data));
      if (parsed?.settingsByUser && typeof parsed.settingsByUser === 'object') {
        Object.entries(parsed.settingsByUser).forEach(([uid, st]) => {
          try { localStorage.setItem(`settings_${uid}`, JSON.stringify(st)); } catch {}
        });
      }
      this.saveDB();
      notifyToast('Backup JSON importato con successo! Ricaricamento...', 'success');
      this.flushIndexedDB().finally(() => {
        setTimeout(() => window.location.reload(), 650);
      });
      return true;
    } catch (e) {
      console.error('JSON Import Error', e);
      notifyToast('File backup JSON non valido.', 'error');
      return false;
    }
  }

  // --- FIXED LOSSLESS SQL EXPORT / IMPORT (multiline-safe & complete schema) ---
  public exportToSQL(): string {
    const snap = this.buildLightweightSnapshot();
    let sql = `-- MindFlow Database Export v2\n-- Generated at: ${new Date().toISOString()}\n\n`;

    // 1. USERS (never export plaintext passwords — only salted/hashed token!)
    sql += `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT, email TEXT, password TEXT, xp INTEGER, level INTEGER, avatar TEXT, badges TEXT, created_at TEXT);\n`;
    if (snap.users.length > 0) {
      sql += `INSERT INTO users (id, name, email, password, xp, level, avatar, badges, created_at) VALUES\n`;
      sql += snap.users
        .map(
          (u) =>
            `('${this.escape(u.id)}', '${this.escape(u.name)}', '${this.escape(u.email)}', '${this.escape(u.passwordHash || '')}', ${u.xp}, ${u.level}, '${this.escape(u.avatar || '')}', '${this.escape(u.badges)}', '${this.escape(u.created_at)}')`
        )
        .join(',\n') + ';\n\n';
    }

    // 2. TASKS (includes completed_date, test_id, updated_at)
    sql += `CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, user_id TEXT, title TEXT, completed BOOLEAN, date TEXT, project_id TEXT, priority TEXT, task_order INTEGER, completed_date TEXT, test_id TEXT, updated_at INTEGER);\n`;
    if (snap.tasks.length > 0) {
      sql += `INSERT INTO tasks (id, user_id, title, completed, date, project_id, priority, task_order, completed_date, test_id, updated_at) VALUES\n`;
      sql += snap.tasks
        .map(
          (t) =>
            `('${this.escape(t.id)}', '${this.escape(t.user_id)}', '${this.escape(t.title)}', ${t.completed ? 1 : 0}, '${this.escape(t.date || '')}', '${this.escape(t.projectId || '')}', '${this.escape(t.priority || 'medium')}', ${t.order || 0}, '${this.escape(t.completedDate || '')}', '${this.escape(t.testId || '')}', ${t.updatedAt || 0})`
        )
        .join(',\n') + ';\n\n';
    }

    // 3. TESTS (includes duration_minutes, completed_at, syllabus_json, updated_at)
    sql += `CREATE TABLE IF NOT EXISTS tests (id TEXT PRIMARY KEY, user_id TEXT, title TEXT, date TEXT, subject TEXT, grade REAL, readiness INTEGER, max_score INTEGER, cfu INTEGER, cum_laude BOOLEAN, test_type TEXT, duration_minutes INTEGER, completed_at INTEGER, syllabus TEXT, updated_at INTEGER);\n`;
    if (snap.tests.length > 0) {
      sql += `INSERT INTO tests (id, user_id, title, date, subject, grade, readiness, max_score, cfu, cum_laude, test_type, duration_minutes, completed_at, syllabus, updated_at) VALUES\n`;
      sql += snap.tests
        .map(
          (t) =>
            `('${this.escape(t.id)}', '${this.escape(t.user_id)}', '${this.escape(t.title)}', '${this.escape(t.date || '')}', '${this.escape(t.subject || '')}', ${t.grade !== undefined ? t.grade : 'NULL'}, ${t.readiness !== undefined ? t.readiness : 'NULL'}, ${t.maxScore || 30}, ${t.cfu ?? 6}, ${t.cumLaude ? 1 : 0}, '${this.escape(t.type || 'real')}', ${t.durationMinutes || 0}, ${t.completedAt || 0}, '${this.escape(JSON.stringify(t.syllabus || []))}', ${t.updatedAt || 0})`
        )
        .join(',\n') + ';\n\n';
    }

    // 4. PROJECTS (includes updated_at)
    sql += `CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, user_id TEXT, title TEXT, deadline TEXT, completed BOOLEAN, description TEXT, updated_at INTEGER);\n`;
    if (snap.projects.length > 0) {
      sql += `INSERT INTO projects (id, user_id, title, deadline, completed, description, updated_at) VALUES\n`;
      sql += snap.projects
        .map(
          (p) =>
            `('${this.escape(p.id)}', '${this.escape(p.user_id)}', '${this.escape(p.title)}', '${this.escape(p.deadline || '')}', ${p.completed ? 1 : 0}, '${this.escape(p.description || '')}', ${p.updatedAt || 0})`
        )
        .join(',\n') + ';\n\n';
    }

    // 5. SESSIONS (includes pre_json, post_json, priming_questions, updated_at)
    sql += `CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, user_id TEXT, title TEXT, date TEXT, duration_minutes INTEGER, completed BOOLEAN, test_id TEXT, task_id TEXT, timestamp INTEGER, pre_method TEXT, post_efficiency INTEGER, distractions TEXT, learning_outcome TEXT, pre_json TEXT, post_json TEXT, priming_questions TEXT, updated_at INTEGER);\n`;
    if (snap.sessions.length > 0) {
      sql += `INSERT INTO sessions (id, user_id, title, date, duration_minutes, completed, test_id, task_id, timestamp, pre_method, post_efficiency, distractions, learning_outcome, pre_json, post_json, priming_questions, updated_at) VALUES\n`;
      sql += snap.sessions
        .map(
          (s) =>
            `('${this.escape(s.id)}', '${this.escape(s.user_id)}', '${this.escape(s.title)}', '${this.escape(s.date)}', ${s.durationMinutes}, ${s.completed ? 1 : 0}, '${this.escape(s.testId || '')}', '${this.escape(s.taskId || '')}', ${s.timestamp || 0}, '${this.escape(s.preSession?.method || '')}', ${s.postSession?.efficiencyRating || 0}, '${this.escape(JSON.stringify(s.distractions || []))}', '${this.escape(s.learningOutcome || '')}', '${this.escape(JSON.stringify(s.preSession || null))}', '${this.escape(JSON.stringify(s.postSession || null))}', '${this.escape(s.primingQuestions || '')}', ${s.updatedAt || 0})`
        )
        .join(',\n') + ';\n\n';
    }

    // 6. CHAT SESSIONS
    sql += `CREATE TABLE IF NOT EXISTS chat_sessions (id TEXT PRIMARY KEY, user_id TEXT, title TEXT, created_at INTEGER, updated_at INTEGER, meta TEXT);\n`;
    if (snap.chat_sessions.length > 0) {
      sql += `INSERT INTO chat_sessions (id, user_id, title, created_at, updated_at, meta) VALUES\n`;
      sql += snap.chat_sessions
        .map(
          (s) =>
            `('${this.escape(s.id)}', '${this.escape(s.user_id)}', '${this.escape(s.title)}', ${s.createdAt}, ${s.updatedAt}, '${this.escape(JSON.stringify({ lastInteractionId: s.lastInteractionId, linkedVaultIds: s.linkedVaultIds, clearedAt: s.clearedAt }))}')`
        )
        .join(',\n') + ';\n\n';
    }

    // 7. CHAT HISTORY (includes lightweight attachment metadata)
    sql += `CREATE TABLE IF NOT EXISTS chat_history (id TEXT PRIMARY KEY, user_id TEXT, session_id TEXT, role TEXT, text TEXT, timestamp INTEGER, attachments TEXT);\n`;
    if (snap.chat_history.length > 0) {
      sql += `INSERT INTO chat_history (id, user_id, session_id, role, text, timestamp, attachments) VALUES\n`;
      sql += snap.chat_history
        .map(
          (c) =>
            `('${this.escape(c.id)}', '${this.escape(c.user_id)}', '${this.escape(c.session_id || '')}', '${this.escape(c.role)}', '${this.escape(c.text)}', ${c.timestamp}, '${this.escape(JSON.stringify(c.attachments || []))}')`
        )
        .join(',\n') + ';\n\n';
    }

    // 8. FLASHCARD DECKS (includes vault_doc_ids)
    sql += `CREATE TABLE IF NOT EXISTS flashcard_decks (id TEXT PRIMARY KEY, user_id TEXT, title TEXT, subject TEXT, test_id TEXT, cards TEXT, created_at INTEGER, updated_at INTEGER, vault_doc_ids TEXT);\n`;
    if (snap.flashcard_decks.length > 0) {
      sql += `INSERT INTO flashcard_decks (id, user_id, title, subject, test_id, cards, created_at, updated_at, vault_doc_ids) VALUES\n`;
      sql += snap.flashcard_decks
        .map(
          (d) =>
            `('${this.escape(d.id)}', '${this.escape(d.user_id)}', '${this.escape(d.title)}', '${this.escape(d.subject || '')}', '${this.escape(d.testId || '')}', '${this.escape(JSON.stringify(d.cards || []))}', ${d.createdAt}, ${d.updatedAt}, '${this.escape(JSON.stringify(d.vaultDocIds || []))}')`
        )
        .join(',\n') + ';\n\n';
    }

    // 9. EXTRA TABLES (Vault metadata, Quiz Attempts, Calibration, Settings)
    sql += `CREATE TABLE IF NOT EXISTS mindflow_meta (key TEXT PRIMARY KEY, payload TEXT);\n`;
    const settingsByUser: Record<string, Partial<AppSettings>> = {};
    snap.users.forEach((u) => {
      try {
        const raw = localStorage.getItem(`settings_${u.id}`);
        if (raw) settingsByUser[u.id] = JSON.parse(raw);
      } catch {}
    });
    const metaPayload = JSON.stringify({
      vault_documents: snap.vault_documents,
      quiz_attempts: snap.quiz_attempts,
      calibration_log: snap.calibration_log,
      tombstones: snap.tombstones,
      settingsByUser,
    });
    sql += `INSERT INTO mindflow_meta (key, payload) VALUES\n('v2_extra', '${this.escape(metaPayload)}');\n\n`;

    return sql;
  }

  public importFromSQL(sqlContent: string): boolean {
    const trimmed = sqlContent.trim();
    if (trimmed.startsWith('{')) {
      return this.importFromJSON(trimmed);
    }

    try {
      const normalizedContent = sqlContent.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
      const lines = normalizedContent.split('\n');
      let currentTable = '';
      const imported: DBStructure = createEmptyDB();
      let importedSettings: Record<string, Partial<AppSettings>> | null = null;

      lines.forEach((line) => {
        if (line.startsWith('INSERT INTO')) {
          const match = line.match(/INSERT INTO (\w+) \((.*?)\) VALUES/);
          if (match) currentTable = match[1];
        } else if (line.trim().startsWith('(') && currentTable) {
          const cleanLine = line.trim().replace(/;$/, '').replace(/,$/, '');
          const values = this.parseSQLValues(cleanLine);

          if (currentTable === 'tasks') {
            imported.tasks.push({
              id: values[0],
              user_id: values[1],
              title: values[2],
              completed: values[3] === '1',
              date: values[4] || undefined,
              projectId: values[5] || undefined,
              priority: (values[6] as any) || 'medium',
              order: parseInt(values[7]) || 0,
              completedDate: values[8] || undefined,
              testId: values[9] || undefined,
              updatedAt: parseInt(values[10]) || undefined,
            });
          } else if (currentTable === 'users') {
            imported.users.push(sanitizeUserRecord({
              id: values[0],
              name: values[1],
              email: values[2],
              password: values[3],
              xp: parseInt(values[4]) || 0,
              level: parseInt(values[5]) || 1,
              avatar: values[6],
              badges: values[7] || '[]',
              created_at: values[8],
            }));
          } else if (currentTable === 'tests') {
            let syllabus = undefined;
            if (values[13]) {
              try { syllabus = JSON.parse(values[13]); } catch {}
            }
            imported.tests.push({
              id: values[0],
              user_id: values[1],
              title: values[2],
              date: values[3] || undefined,
              subject: values[4] || undefined,
              grade: values[5] === 'NULL' || values[5] === '' ? undefined : parseFloat(values[5]),
              readiness: values[6] === 'NULL' || values[6] === '' ? undefined : parseInt(values[6]),
              maxScore: parseInt(values[7]) || 30,
              cfu: values[8] !== undefined && values[8] !== '' ? parseInt(values[8]) : 6,
              cumLaude: values[9] === '1',
              type: values[10] === 'simulation' ? 'simulation' : 'real',
              durationMinutes: parseInt(values[11]) || undefined,
              completedAt: parseInt(values[12]) || undefined,
              syllabus: Array.isArray(syllabus) && syllabus.length > 0 ? syllabus : undefined,
              updatedAt: parseInt(values[14]) || undefined,
            });
          } else if (currentTable === 'projects') {
            imported.projects.push({
              id: values[0],
              user_id: values[1],
              title: values[2],
              deadline: values[3] || undefined,
              completed: values[4] === '1',
              description: values[5] || undefined,
              tasks: [],
              updatedAt: parseInt(values[6]) || undefined,
            });
          } else if (currentTable === 'sessions') {
            let preSession = { method: values[9] || '', when: '', why: '' };
            let postSession: Session['postSession'] = { efficiencyRating: parseInt(values[10]) || 0, certainty: 'Maybe' };
            if (values[13]) {
              try {
                const p = JSON.parse(values[13]);
                if (p) preSession = p;
              } catch {}
            }
            if (values[14]) {
              try {
                const p = JSON.parse(values[14]);
                if (p) postSession = p;
              } catch {}
            }
            imported.sessions.push({
              id: values[0],
              user_id: values[1],
              title: values[2],
              date: values[3],
              durationMinutes: parseInt(values[4]) || 0,
              completed: values[5] === '1',
              testId: values[6] || undefined,
              taskId: values[7] || undefined,
              timestamp: parseInt(values[8]) || 0,
              preSession,
              postSession,
              distractions: (() => { try { return JSON.parse(values[11] || '[]'); } catch { return []; } })(),
              learningOutcome: values[12] || undefined,
              primingQuestions: values[15] || undefined,
              updatedAt: parseInt(values[16]) || undefined,
            });
          } else if (currentTable === 'chat_sessions') {
            let meta: any = {};
            if (values[5]) {
              try { meta = JSON.parse(values[5]); } catch {}
            }
            imported.chat_sessions.push({
              id: values[0],
              user_id: values[1],
              title: values[2],
              createdAt: parseInt(values[3]) || Date.now(),
              updatedAt: parseInt(values[4]) || Date.now(),
              lastInteractionId: meta?.lastInteractionId,
              linkedVaultIds: meta?.linkedVaultIds,
              clearedAt: typeof meta?.clearedAt === 'number' ? meta.clearedAt : undefined,
            });
          } else if (currentTable === 'chat_history') {
            const parsedAttachments = (() => {
              if (!values[6]) return undefined;
              try {
                const arr = JSON.parse(values[6]);
                return Array.isArray(arr) && arr.length > 0 ? arr : undefined;
              } catch {
                return undefined;
              }
            })();
            imported.chat_history.push({
              id: values[0],
              user_id: values[1],
              session_id: values[2],
              role: values[3] as any,
              text: values[4],
              timestamp: parseInt(values[5]) || Date.now(),
              ...(parsedAttachments ? { attachments: parsedAttachments } : {}),
            });
          } else if (currentTable === 'flashcard_decks') {
            const parsedVaultIds = (() => {
              if (!values[8]) return undefined;
              try {
                const arr = JSON.parse(values[8]);
                return Array.isArray(arr) && arr.length > 0 ? arr : undefined;
              } catch {
                return undefined;
              }
            })();
            imported.flashcard_decks.push({
              id: values[0],
              user_id: values[1],
              title: values[2],
              subject: values[3] || undefined,
              testId: values[4] || undefined,
              cards: (() => { try { return JSON.parse(values[5] || '[]'); } catch { return []; } })(),
              createdAt: parseInt(values[6]) || Date.now(),
              updatedAt: parseInt(values[7]) || Date.now(),
              ...(parsedVaultIds ? { vaultDocIds: parsedVaultIds } : {}),
            });
          } else if (currentTable === 'mindflow_meta' && values[0] === 'v2_extra' && values[1]) {
            try {
              const meta = JSON.parse(values[1]);
              if (Array.isArray(meta.vault_documents)) imported.vault_documents = meta.vault_documents;
              if (Array.isArray(meta.quiz_attempts)) imported.quiz_attempts = meta.quiz_attempts;
              if (Array.isArray(meta.calibration_log)) imported.calibration_log = meta.calibration_log;
              if (Array.isArray(meta.tombstones)) imported.tombstones = meta.tombstones;
              if (meta.settingsByUser) importedSettings = meta.settingsByUser;
            } catch {}
          }
        }
      });

      this.mergeData(imported);
      if (importedSettings) {
        Object.entries(importedSettings).forEach(([uid, st]) => {
          try { localStorage.setItem(`settings_${uid}`, JSON.stringify(st)); } catch {}
        });
      }
      this.saveDB();
      notifyToast('Database importato con successo! Ricaricamento in corso...', 'success');
      this.flushIndexedDB().finally(() => {
        if (typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
          setTimeout(() => window.location.reload(), 700);
        }
      });
      return true;
    } catch (e) {
      console.error('Import Error', e);
      notifyToast('Impossibile importare il database. Controlla il formato del file.', 'error');
      return false;
    }
  }

  private parseSQLValues(line: string): string[] {
    const inner = line.substring(1, line.length - 1);
    const result: { raw: string; wasQuoted: boolean }[] = [];
    let current = '';
    let inQuote = false;
    let wasQuoted = false;

    for (let i = 0; i < inner.length; i++) {
      const char = inner[i];
      if (inQuote) {
        if (char === "'" && inner[i + 1] === "'") {
          current += "'";
          i++;
        } else if (char === "'") {
          inQuote = false;
        } else {
          current += char;
        }
      } else {
        if (char === "'") {
          inQuote = true;
          wasQuoted = true;
        } else if (char === ',') {
          result.push({ raw: wasQuoted ? current : current.trim(), wasQuoted });
          current = '';
          wasQuoted = false;
        } else {
          current += char;
        }
      }
    }
    result.push({ raw: wasQuoted ? current : current.trim(), wasQuoted });

    // Single-pass unescape: prevents \\n (JSON newline or LaTeX \neq) from being corrupted into \ + raw LF!
    return result.map(({ raw, wasQuoted: q }) =>
      q ? raw.replace(/\\([\\rn])/g, (_m, ch) => (ch === 'r' ? '\r' : ch === 'n' ? '\n' : '\\')) : raw
    );
  }

  private mergeData(imported: Partial<DBStructure>) {
    const merge = <T extends { id: string; updatedAt?: number }>(current: T[], incoming?: T[]) => {
      if (!Array.isArray(incoming)) return;
      const idxById = new Map(current.map((c, idx) => [c.id, idx]));
      incoming.forEach((item) => {
        if (!item || !item.id) return;
        const existingIdx = idxById.get(item.id);
        if (existingIdx === undefined) {
          idxById.set(item.id, current.length);
          current.push(item);
        } else {
          const prevTs = current[existingIdx].updatedAt || 0;
          const nextTs = item.updatedAt || 0;
          if (nextTs > prevTs) {
            current[existingIdx] = item;
          }
        }
      });
    };

    // Deduplicate users by both id and email
    if (Array.isArray(imported.users)) {
      for (const rawU of imported.users) {
        if (!rawU?.id) continue;
        const u = sanitizeUserRecord(rawU);
        const idx = this.db.users.findIndex(
          (ex) => ex.id === u.id || ex.email.toLowerCase() === u.email.toLowerCase()
        );
        if (idx === -1) this.db.users.push(u);
      }
    }

    merge(this.db.tasks, imported.tasks);
    merge(this.db.tests, imported.tests);
    merge(this.db.projects, imported.projects);
    merge(this.db.sessions, imported.sessions);
    merge(this.db.chat_sessions, imported.chat_sessions);
    merge(this.db.chat_history, imported.chat_history);
    merge(this.db.flashcard_decks, imported.flashcard_decks);
    merge(this.db.vault_documents, imported.vault_documents);
    merge(this.db.quiz_attempts, imported.quiz_attempts);
    merge(this.db.calibration_log, imported.calibration_log);

    if (Array.isArray(imported.tombstones)) {
      const tombMap = new Map(this.db.tombstones.map((tb) => [`${tb.user_id}:${tb.entity}:${tb.id}`, tb]));
      for (const tb of imported.tombstones) {
        if (!tb?.id || !tb.entity) continue;
        const key = `${tb.user_id}:${tb.entity}:${tb.id}`;
        const prev = tombMap.get(key);
        if (!prev || tb.deletedAt > prev.deletedAt) tombMap.set(key, tb);
      }
      this.db.tombstones = Array.from(tombMap.values());
    }
  }

  private escape(str: string): string {
    if (!str) return '';
    return String(str)
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "''")
      .replace(/\r/g, '\\r')
      .replace(/\n/g, '\\n');
  }

  // USER (stores only SHA-256 passwordHash locally — zero plaintext passwords!)
  public createUser(email: string, password: string, name: string): UserRecord {
    const cleanEmail = email.trim().toLowerCase();
    const newUser: UserRecord = {
      id: this.generateId(),
      email: email.trim(),
      password: '',
      passwordHash: sha256Hex(`${cleanEmail}:${password}`),
      name,
      xp: 0,
      level: 1,
      avatar: '🎓',
      badges: '[]',
      created_at: new Date().toISOString(),
    };
    this.db.users.push(newUser);
    this.saveDB();
    return newUser;
  }
  public verifyUserPassword(user: UserRecord, rawPassword: string): boolean {
    const cleanEmail = user.email.trim().toLowerCase();
    const candidate = sha256Hex(`${cleanEmail}:${rawPassword}`);
    if (user.passwordHash) return user.passwordHash === candidate;
    return Boolean(user.password && user.password === rawPassword);
  }
  public getUserPasswordHash(user: UserRecord): string {
    if (user.passwordHash) return user.passwordHash;
    const cleanEmail = user.email.trim().toLowerCase();
    return user.password ? sha256Hex(`${cleanEmail}:${user.password}`) : '';
  }
  public getUserByEmail(email: string) {
    return this.db.users.find((u) => u.email.toLowerCase() === email.toLowerCase());
  }
  public getUserById(id: string) {
    return this.db.users.find((u) => u.id === id);
  }
  public updateUser(user: User) {
    const idx = this.db.users.findIndex((u) => u.id === user.id);
    if (idx !== -1) {
      this.db.users[idx] = {
        ...this.db.users[idx],
        name: user.name,
        xp: user.xp,
        level: user.level,
        avatar: user.avatar || '',
        badges: JSON.stringify(user.badges),
      };
      this.saveDB();
    }
  }

  // CHAT SESSIONS
  public getChatSessions(userId: string): ChatSession[] {
    return this.db.chat_sessions
      .filter((s) => s.user_id === userId)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(({ id, title, createdAt, updatedAt, lastInteractionId, linkedVaultIds }) => ({
        id,
        title,
        createdAt,
        updatedAt,
        lastInteractionId,
        linkedVaultIds,
      }));
  }

  public createChatSession(userId: string, title: string): ChatSession {
    const newSession: ChatSessionRecord = {
      id: this.generateId(),
      user_id: userId,
      title,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.db.chat_sessions.unshift(newSession);
    this.saveDB();
    return newSession;
  }

  public updateChatSession(userId: string, sessionId: string, updates: Partial<ChatSession>) {
    const idx = this.db.chat_sessions.findIndex((s) => s.id === sessionId && s.user_id === userId);
    if (idx !== -1) {
      this.db.chat_sessions[idx] = { ...this.db.chat_sessions[idx], ...updates, updatedAt: Date.now() };
      this.saveDB();
    }
  }

  public deleteChatSession(userId: string, sessionId: string) {
    this.db.chat_sessions = this.db.chat_sessions.filter((s) => !(s.id === sessionId && s.user_id === userId));
    this.db.chat_history = this.db.chat_history.filter((c) => !(c.session_id === sessionId && c.user_id === userId));
    this.recordTombstone(userId, 'chat_session', sessionId);
    this.saveDB();
  }

  // CHAT MESSAGES
  public getChatHistory(userId: string, sessionId: string): ChatMessage[] {
    return this.db.chat_history
      .filter((c) => c.user_id === userId && c.session_id === sessionId)
      .sort((a, b) => a.timestamp - b.timestamp)
      .map((c) => ({
        role: c.role,
        text: c.text,
        timestamp: c.timestamp,
        attachments: c.attachments,
        sessionId: c.session_id,
      }));
  }

  public addChatMessage(userId: string, msg: ChatMessage) {
    this.db.chat_history.push({
      id: this.generateId(),
      user_id: userId,
      session_id: msg.sessionId || '',
      role: msg.role,
      text: msg.text,
      timestamp: msg.timestamp,
      attachments: msg.attachments,
    });

    if (msg.sessionId) {
      const sessionIdx = this.db.chat_sessions.findIndex((s) => s.id === msg.sessionId);
      if (sessionIdx !== -1) {
        this.db.chat_sessions[sessionIdx].updatedAt = Date.now();
      }
    }
    this.saveDB();
  }

  public clearSessionMessages(userId: string, sessionId: string) {
    this.db.chat_history = this.db.chat_history.filter((c) => !(c.user_id === userId && c.session_id === sessionId));
    const idx = this.db.chat_sessions.findIndex((s) => s.id === sessionId && s.user_id === userId);
    if (idx !== -1) {
      const now = Date.now();
      this.db.chat_sessions[idx].lastInteractionId = undefined;
      this.db.chat_sessions[idx].clearedAt = now;
      this.db.chat_sessions[idx].updatedAt = now;
    }
    this.saveDB();
  }

  // CORE GETTERS & SETTERS (with automatic deletion tombstones)
  private recordRemovedIds(
    userId: string,
    entity: SyncTombstone['entity'],
    prevItems: { id: string }[],
    nextItems: { id: string }[]
  ) {
    const nextIds = new Set(nextItems.map((i) => i.id));
    for (const prev of prevItems) {
      if (!nextIds.has(prev.id)) {
        this.recordTombstone(userId, entity, prev.id);
      }
    }
  }

  public getTasks(userId: string) {
    return this.db.tasks.filter((t) => t.user_id === userId);
  }
  public setTasks(userId: string, tasks: Task[]) {
    const prev = this.db.tasks.filter((t) => t.user_id === userId);
    this.recordRemovedIds(userId, 'task', prev, tasks);
    this.db.tasks = this.db.tasks.filter((t) => t.user_id !== userId);
    const now = Date.now();
    tasks.forEach((t) => this.db.tasks.push({ ...t, updatedAt: t.updatedAt || now, user_id: userId }));
    this.saveDB();
  }

  public getTests(userId: string) {
    return this.db.tests.filter((t) => t.user_id === userId);
  }
  public setTests(userId: string, tests: Test[]) {
    const prev = this.db.tests.filter((t) => t.user_id === userId);
    this.recordRemovedIds(userId, 'test', prev, tests);
    this.db.tests = this.db.tests.filter((t) => t.user_id !== userId);
    const now = Date.now();
    tests.forEach((t) => this.db.tests.push({ ...t, updatedAt: t.updatedAt || now, user_id: userId }));
    this.saveDB();
  }

  public getProjects(userId: string) {
    return this.db.projects.filter((p) => p.user_id === userId);
  }
  public setProjects(userId: string, projects: Project[]) {
    const prev = this.db.projects.filter((p) => p.user_id === userId);
    this.recordRemovedIds(userId, 'project', prev, projects);
    this.db.projects = this.db.projects.filter((p) => p.user_id !== userId);
    const now = Date.now();
    projects.forEach((p) => this.db.projects.push({ ...p, updatedAt: p.updatedAt || now, user_id: userId }));
    this.saveDB();
  }

  public getSessions(userId: string) {
    return this.db.sessions.filter((s) => s.user_id === userId);
  }
  public setSessions(userId: string, sessions: Session[]) {
    const prev = this.db.sessions.filter((s) => s.user_id === userId);
    this.recordRemovedIds(userId, 'session', prev, sessions);
    this.db.sessions = this.db.sessions.filter((s) => s.user_id !== userId);
    const now = Date.now();
    sessions.forEach((s) => this.db.sessions.push({ ...s, updatedAt: s.updatedAt || now, user_id: userId }));
    this.saveDB();
  }

  public getFlashcardDecks(userId: string): FlashcardDeck[] {
    return (this.db.flashcard_decks || [])
      .filter((d) => d.user_id === userId)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(({ user_id, ...deck }) => deck);
  }
  public setFlashcardDecks(userId: string, decks: FlashcardDeck[]) {
    const prev = (this.db.flashcard_decks || []).filter((d) => d.user_id === userId);
    this.recordRemovedIds(userId, 'deck', prev, decks);
    // Record per-card tombstones for any cards removed from decks that still exist
    const nextDeckById = new Map(decks.map((d) => [d.id, d]));
    for (const oldDeck of prev) {
      const nextDeck = nextDeckById.get(oldDeck.id);
      if (nextDeck) {
        const nextCardIds = new Set((nextDeck.cards || []).map((c) => c.id));
        for (const oldCard of oldDeck.cards || []) {
          if (oldCard?.id && !nextCardIds.has(oldCard.id)) {
            this.recordTombstone(userId, 'card', `${oldDeck.id}:${oldCard.id}`);
          }
        }
      }
    }
    this.db.flashcard_decks = (this.db.flashcard_decks || []).filter((d) => d.user_id !== userId);
    decks.forEach((d) => this.db.flashcard_decks.push({ ...d, user_id: userId }));
    this.saveDB();
  }

  // KNOWLEDGE VAULT DOCUMENTS
  public getVaultDocuments(userId: string): VaultDocument[] {
    return (this.db.vault_documents || [])
      .filter((v) => v.user_id === userId)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(({ user_id, ...doc }) => doc);
  }
  public setVaultDocuments(userId: string, docs: VaultDocument[]) {
    const prev = (this.db.vault_documents || []).filter((v) => v.user_id === userId);
    const nextIds = new Set(docs.map((d) => d.id));
    prev.forEach((p) => {
      if (!nextIds.has(p.id)) {
        this.recordTombstone(userId, 'vault_doc', p.id);
        idbDeleteVaultBlob(p.id).catch(() => {});
      }
    });
    this.db.vault_documents = (this.db.vault_documents || []).filter((v) => v.user_id !== userId);
    docs.forEach((d) => this.db.vault_documents.push({ ...d, user_id: userId }));
    this.saveDB();
  }

  // QUIZ ATTEMPTS HISTORY (Weak-Spot Flywheel)
  public getQuizAttempts(userId: string): QuizAttempt[] {
    return (this.db.quiz_attempts || [])
      .filter((q) => q.user_id === userId)
      .sort((a, b) => b.timestamp - a.timestamp)
      .map(({ user_id, ...attempt }) => attempt);
  }
  public setQuizAttempts(userId: string, attempts: QuizAttempt[]) {
    const prev = (this.db.quiz_attempts || []).filter((q) => q.user_id === userId);
    this.recordRemovedIds(userId, 'quiz_attempt', prev, attempts);
    this.db.quiz_attempts = (this.db.quiz_attempts || []).filter((q) => q.user_id !== userId);
    attempts.slice(0, 100).forEach((q) => this.db.quiz_attempts.push({ ...q, user_id: userId }));
    this.saveDB();
  }

  // METACOGNITIVE CALIBRATION LOG
  public getCalibrationLog(userId: string): CalibrationEntry[] {
    return (this.db.calibration_log || [])
      .filter((c) => c.user_id === userId)
      .sort((a, b) => a.ts - b.ts)
      .map(({ user_id, ...entry }) => entry);
  }
  public setCalibrationLog(userId: string, entries: CalibrationEntry[]) {
    this.db.calibration_log = (this.db.calibration_log || []).filter((c) => c.user_id !== userId);
    entries.slice(-500).forEach((c) => this.db.calibration_log.push({ ...c, user_id: userId }));
    this.saveDB();
  }

  // --- MULTI-DEVICE & CLOUD SYNC EXPORT/IMPORT ---
  public exportUserBundle(userId: string, settings?: Partial<AppSettings>): UserSyncBundle | null {
    const userRec = this.getUserById(userId);
    if (!userRec) return null;
    const email = userRec.email.trim().toLowerCase();
    const passwordHash = this.getUserPasswordHash(userRec);

    const userChatHistory = this.db.chat_history
      .filter((c) => c.user_id === userId)
      .slice(-300)
      .map((c) => ({
        id: c.id,
        role: c.role,
        text: c.text,
        timestamp: c.timestamp,
        sessionId: c.session_id,
        session_id: c.session_id,
        attachments: c.attachments?.map((att) => ({
          mimeType: att.mimeType,
          fileName: att.fileName,
          vaultDocId: att.vaultDocId,
          geminiFileUri: att.geminiFileUri,
          data: '',
        })),
      }));

    return {
      email,
      passwordHash,
      updatedAt: Date.now(),
      user: { ...userRec, password: '', passwordHash },
      tasks: this.getTasks(userId).map(({ user_id, ...rest }) => rest),
      tests: this.getTests(userId).map(({ user_id, ...rest }) => rest),
      projects: this.getProjects(userId).map(({ user_id, ...rest }) => rest),
      sessions: this.getSessions(userId).map(({ user_id, ...rest }) => rest),
      flashcard_decks: this.getFlashcardDecks(userId),
      chat_sessions: this.getChatSessions(userId),
      chat_history: userChatHistory,
      vault_documents: this.getVaultDocuments(userId),
      quiz_attempts: this.getQuizAttempts(userId),
      calibration_log: this.getCalibrationLog(userId),
      tombstones: this.getTombstones(userId),
      settings,
    };
  }

  public importUserBundle(bundle: UserSyncBundle): UserRecord {
    this.suppressNotify = true;
    try {
      const incomingUser = sanitizeUserRecord({
        ...bundle.user,
        passwordHash: bundle.user.passwordHash || bundle.passwordHash,
      });
      const userId = incomingUser.id;
      const existingIdx = this.db.users.findIndex(
        (u) => u.id === userId || u.email.toLowerCase() === incomingUser.email.toLowerCase()
      );

      const oldId = existingIdx !== -1 ? this.db.users[existingIdx].id : null;
      if (existingIdx !== -1) {
        this.db.users[existingIdx] = { ...incomingUser };
      } else {
        this.db.users.push({ ...incomingUser });
      }

      const matchesOldOrNew = (uid: string) => uid === userId || (oldId !== null && uid === oldId);

      this.db.tasks = this.db.tasks.filter((t) => !matchesOldOrNew(t.user_id));
      (bundle.tasks || []).forEach((t) => this.db.tasks.push({ ...t, user_id: userId }));

      this.db.tests = this.db.tests.filter((t) => !matchesOldOrNew(t.user_id));
      (bundle.tests || []).forEach((t) => this.db.tests.push({ ...t, user_id: userId }));

      this.db.projects = this.db.projects.filter((p) => !matchesOldOrNew(p.user_id));
      (bundle.projects || []).forEach((p) => this.db.projects.push({ ...p, user_id: userId }));

      this.db.sessions = this.db.sessions.filter((s) => !matchesOldOrNew(s.user_id));
      (bundle.sessions || []).forEach((s) => this.db.sessions.push({ ...s, user_id: userId }));

      this.db.flashcard_decks = (this.db.flashcard_decks || []).filter((d) => !matchesOldOrNew(d.user_id));
      (bundle.flashcard_decks || []).forEach((d) => this.db.flashcard_decks.push({ ...d, user_id: userId }));

      this.db.chat_sessions = this.db.chat_sessions.filter((s) => !matchesOldOrNew(s.user_id));
      (bundle.chat_sessions || []).forEach((s) => this.db.chat_sessions.push({ ...s, user_id: userId }));

      this.db.chat_history = this.db.chat_history.filter((c) => !matchesOldOrNew(c.user_id));
      (bundle.chat_history || []).forEach((c) => {
        this.db.chat_history.push({
          id: c.id || this.generateId(),
          user_id: userId,
          session_id: c.sessionId || c.session_id || '',
          role: c.role,
          text: c.text,
          timestamp: c.timestamp,
          attachments: c.attachments,
        });
      });

      this.db.vault_documents = (this.db.vault_documents || []).filter((v) => !matchesOldOrNew(v.user_id));
      (bundle.vault_documents || []).forEach((v) => this.db.vault_documents.push({ ...v, user_id: userId }));

      this.db.quiz_attempts = (this.db.quiz_attempts || []).filter((q) => !matchesOldOrNew(q.user_id));
      (bundle.quiz_attempts || []).forEach((q) => this.db.quiz_attempts.push({ ...q, user_id: userId }));

      this.db.calibration_log = (this.db.calibration_log || []).filter((c) => !matchesOldOrNew(c.user_id));
      (bundle.calibration_log || []).forEach((c) => this.db.calibration_log.push({ ...c, user_id: userId }));

      this.db.tombstones = (this.db.tombstones || []).filter((t) => !matchesOldOrNew(t.user_id));
      (bundle.tombstones || []).forEach((t) => this.db.tombstones.push({ ...t, user_id: userId }));

      if (bundle.settings) {
        try { localStorage.setItem(`settings_${userId}`, JSON.stringify(bundle.settings)); } catch {}
      }

      this.saveDB();
      return incomingUser;
    } finally {
      this.suppressNotify = false;
    }
  }
}

export const dbService = new DatabaseService();
