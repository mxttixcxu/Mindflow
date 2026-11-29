
import { User, Task, Test, Project, Session, ChatMessage, ChatSession, FlashcardDeck, AppSettings } from '../types';
import { notifyToast } from '../context/UIContext';
import { UserSyncBundle, sha256Hex } from './SyncService';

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
}

// Flat records for SQL-like storage
interface UserRecord {
  id: string;
  name: string;
  email: string;
  password: string; 
  xp: number;
  level: number;
  avatar: string;
  badges: string; // JSON string
  created_at: string;
}

interface TaskRecord extends Task {
  user_id: string;
}

interface TestRecord extends Test {
  user_id: string;
}

interface ProjectRecord extends Project {
  user_id: string;
}

interface SessionRecord extends Session {
  user_id: string;
}

interface ChatSessionRecord extends ChatSession {
  user_id: string;
}

interface ChatRecord extends ChatMessage {
  id: string;
  user_id: string;
  session_id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: number;
}

interface FlashcardDeckRecord extends FlashcardDeck {
  user_id: string;
}

const DB_KEY = 'mindflow_sql_db_v1';

export class DatabaseService {
  private db: DBStructure;
  private changeListeners = new Set<() => void>();
  private suppressNotify = false;

  constructor() {
    this.db = this.loadDB();
    this.migrateChatData();
  }

  public onChange(listener: () => void): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  private emitChange() {
    if (this.suppressNotify) return;
    this.changeListeners.forEach(fn => {
      try { fn(); } catch {}
    });
  }

  private loadDB(): DBStructure {
    const stored = localStorage.getItem(DB_KEY);
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        // Ensure new tables exist if loading from old DB version
        if (!parsed.chat_sessions) parsed.chat_sessions = [];
        if (!parsed.flashcard_decks) parsed.flashcard_decks = [];
        return parsed;
      } catch (e) {
        console.error("Failed to parse DB", e);
      }
    }
    return {
      users: [],
      tasks: [],
      tests: [],
      projects: [],
      sessions: [],
      chat_history: [],
      chat_sessions: [],
      flashcard_decks: []
    };
  }

  // --- CRITICAL OPTIMIZATION: SANITIZE BEFORE SAVE ---
  // This prevents Base64 images/PDFs from clogging LocalStorage.
  // We keep them in 'this.db' (RAM) for the active session, but strip them from disk.
  private saveDB() {
    // 1. Create a Lightweight Copy
    const storageDB = {
        ...this.db,
        chat_history: this.db.chat_history.map(msg => {
            // Check if message has attachments
            if (msg.attachments && msg.attachments.length > 0) {
                return {
                    ...msg,
                    attachments: msg.attachments.map(att => ({
                        mimeType: att.mimeType,
                        fileName: att.fileName,
                        // REMOVE DATA: Do not save Base64 to disk
                        data: '' 
                    }))
                };
            }
            return msg;
        })
    };

    try {
      localStorage.setItem(DB_KEY, JSON.stringify(storageDB));
      this.emitChange();
    } catch (e: any) {
      if (e.name === 'QuotaExceededError' || e.message?.includes('exceeded')) {
        console.warn("Storage Full. Triggering Emergency Cleanup.");
        
        // Emergency: If even stripped text is too big, cut old chat history
        storageDB.chat_history = storageDB.chat_history.slice(-50); // Keep only last 50 messages total
        
        try {
            localStorage.setItem(DB_KEY, JSON.stringify(storageDB));
            notifyToast("Storage ottimizzato automaticamente: la cronologia chat meno recente è stata archiviata.", "warning");
        } catch (retryError) {
             console.error("Critical Storage Failure", retryError);
        }
      }
    }
  }

  // Public method to force compression manually
  public compressDatabase() {
      this.saveDB();
      return true;
  }

  public getStorageUsage(): number {
      let total = 0;
      for (const x in localStorage) {
          if (localStorage.hasOwnProperty(x)) {
              total += ((localStorage[x].length + x.length) * 2);
          }
      }
      return parseFloat((total / 1024 / 1024).toFixed(2));
  }

  public generateId(): string {
    return Date.now().toString(36) + Math.random().toString(36).substring(2, 9);
  }

  private migrateChatData() {
    let changed = false;
    const usersWithMessages = new Set(this.db.chat_history.map(c => c.user_id));
    
    usersWithMessages.forEach(userId => {
        const userMessages = this.db.chat_history.filter(c => c.user_id === userId && !c.session_id);
        
        if (userMessages.length > 0) {
            const defaultSessionId = this.generateId();
            const defaultSession: ChatSessionRecord = {
                id: defaultSessionId,
                user_id: userId,
                title: "General Chat (Restored)",
                createdAt: userMessages[0].timestamp,
                updatedAt: userMessages[userMessages.length - 1].timestamp
            };
            
            this.db.chat_sessions.push(defaultSession);

            this.db.chat_history.forEach(c => {
                if (c.user_id === userId && !c.session_id) {
                    c.session_id = defaultSessionId;
                }
            });
            changed = true;
        }
    });

    if (changed) this.saveDB();
  }

  public exportToSQL(): string {
    let sql = `-- MindFlow Database Export\n-- Generated at: ${new Date().toISOString()}\n\n`;

    // 1. USERS
    sql += `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT, email TEXT, password TEXT, xp INTEGER, level INTEGER, avatar TEXT, badges TEXT, created_at TEXT);\n`;
    if (this.db.users.length > 0) {
      sql += `INSERT INTO users (id, name, email, password, xp, level, avatar, badges, created_at) VALUES\n`;
      sql += this.db.users.map(u => 
        `('${u.id}', '${this.escape(u.name)}', '${this.escape(u.email)}', '${this.escape(u.password)}', ${u.xp}, ${u.level}, '${u.avatar || ''}', '${this.escape(u.badges)}', '${u.created_at}')`
      ).join(',\n') + ';\n\n';
    }

    // 2. TASKS
    sql += `CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, user_id TEXT, title TEXT, completed BOOLEAN, date TEXT, project_id TEXT, priority TEXT, task_order INTEGER, FOREIGN KEY(user_id) REFERENCES users(id));\n`;
    if (this.db.tasks.length > 0) {
      sql += `INSERT INTO tasks (id, user_id, title, completed, date, project_id, priority, task_order) VALUES\n`;
      sql += this.db.tasks.map(t => 
        `('${t.id}', '${t.user_id}', '${this.escape(t.title)}', ${t.completed ? 1 : 0}, '${t.date || ''}', '${t.projectId || ''}', '${t.priority || 'medium'}', ${t.order || 0})`
      ).join(',\n') + ';\n\n';
    }

    // 3. TESTS
    // Updated Schema to include cum_laude and test_type
    sql += `CREATE TABLE IF NOT EXISTS tests (id TEXT PRIMARY KEY, user_id TEXT, title TEXT, date TEXT, subject TEXT, grade INTEGER, readiness INTEGER, max_score INTEGER, cfu INTEGER, cum_laude BOOLEAN, test_type TEXT, FOREIGN KEY(user_id) REFERENCES users(id));\n`;
    if (this.db.tests.length > 0) {
      sql += `INSERT INTO tests (id, user_id, title, date, subject, grade, readiness, max_score, cfu, cum_laude, test_type) VALUES\n`;
      sql += this.db.tests.map(t => 
        `('${t.id}', '${t.user_id}', '${this.escape(t.title)}', '${t.date}', '${this.escape(t.subject || '')}', ${t.grade !== undefined ? t.grade : 'NULL'}, ${t.readiness !== undefined ? t.readiness : 'NULL'}, ${t.maxScore || 30}, ${t.cfu || 6}, ${t.cumLaude ? 1 : 0}, '${t.type || 'real'}')`
      ).join(',\n') + ';\n\n';
    }

    // 4. PROJECTS
    sql += `CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, user_id TEXT, title TEXT, deadline TEXT, completed BOOLEAN, description TEXT, FOREIGN KEY(user_id) REFERENCES users(id));\n`;
    if (this.db.projects.length > 0) {
        sql += `INSERT INTO projects (id, user_id, title, deadline, completed, description) VALUES\n`;
        sql += this.db.projects.map(p => 
            `('${p.id}', '${p.user_id}', '${this.escape(p.title)}', '${p.deadline}', ${p.completed ? 1 : 0}, '${this.escape(p.description || '')}')`
        ).join(',\n') + ';\n\n';
    }

    // 5. SESSIONS
    // Updated Schema to include learning_outcome
    sql += `CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, user_id TEXT, title TEXT, date TEXT, duration_minutes INTEGER, completed BOOLEAN, test_id TEXT, task_id TEXT, timestamp INTEGER, pre_method TEXT, post_efficiency INTEGER, distractions TEXT, learning_outcome TEXT, FOREIGN KEY(user_id) REFERENCES users(id));\n`;
    if (this.db.sessions.length > 0) {
        sql += `INSERT INTO sessions (id, user_id, title, date, duration_minutes, completed, test_id, task_id, timestamp, pre_method, post_efficiency, distractions, learning_outcome) VALUES\n`;
        sql += this.db.sessions.map(s => 
            `('${s.id}', '${s.user_id}', '${this.escape(s.title)}', '${s.date}', ${s.durationMinutes}, ${s.completed ? 1 : 0}, '${s.testId || ''}', '${s.taskId || ''}', ${s.timestamp || 0}, '${s.preSession?.method || ''}', ${s.postSession?.efficiencyRating || 0}, '${this.escape(JSON.stringify(s.distractions || []))}', '${this.escape(s.learningOutcome || '')}')`
        ).join(',\n') + ';\n\n';
    }

    // 6. CHAT SESSIONS
    sql += `CREATE TABLE IF NOT EXISTS chat_sessions (id TEXT PRIMARY KEY, user_id TEXT, title TEXT, created_at INTEGER, updated_at INTEGER, FOREIGN KEY(user_id) REFERENCES users(id));\n`;
    if (this.db.chat_sessions.length > 0) {
        sql += `INSERT INTO chat_sessions (id, user_id, title, created_at, updated_at) VALUES\n`;
        sql += this.db.chat_sessions.map(s => 
            `('${s.id}', '${s.user_id}', '${this.escape(s.title)}', ${s.createdAt}, ${s.updatedAt})`
        ).join(',\n') + ';\n\n';
    }

    // 7. CHAT HISTORY
    sql += `CREATE TABLE IF NOT EXISTS chat_history (id TEXT PRIMARY KEY, user_id TEXT, session_id TEXT, role TEXT, text TEXT, timestamp INTEGER, FOREIGN KEY(user_id) REFERENCES users(id), FOREIGN KEY(session_id) REFERENCES chat_sessions(id));\n`;
    if (this.db.chat_history.length > 0) {
        sql += `INSERT INTO chat_history (id, user_id, session_id, role, text, timestamp) VALUES\n`;
        sql += this.db.chat_history.map(c => 
            `('${c.id}', '${c.user_id}', '${c.session_id || ''}', '${c.role}', '${this.escape(c.text)}', ${c.timestamp})`
        ).join(',\n') + ';\n\n';
    }

    // 8. FLASHCARD DECKS
    sql += `CREATE TABLE IF NOT EXISTS flashcard_decks (id TEXT PRIMARY KEY, user_id TEXT, title TEXT, subject TEXT, test_id TEXT, cards TEXT, created_at INTEGER, updated_at INTEGER, FOREIGN KEY(user_id) REFERENCES users(id));\n`;
    if ((this.db.flashcard_decks || []).length > 0) {
        sql += `INSERT INTO flashcard_decks (id, user_id, title, subject, test_id, cards, created_at, updated_at) VALUES\n`;
        sql += this.db.flashcard_decks.map(d =>
            `('${d.id}', '${d.user_id}', '${this.escape(d.title)}', '${this.escape(d.subject || '')}', '${d.testId || ''}', '${this.escape(JSON.stringify(d.cards || []))}', ${d.createdAt}, ${d.updatedAt})`
        ).join(',\n') + ';\n\n';
    }

    return sql;
  }

  // --- IMPORT FUNCTIONALITY ---
  public importFromSQL(sqlContent: string): boolean {
    try {
        const lines = sqlContent.split('\n');
        let currentTable = '';
        
        // Temporary storage for imported data
        const imported: Partial<DBStructure> = {
            users: [], tasks: [], tests: [], projects: [], sessions: [], chat_history: [], chat_sessions: [], flashcard_decks: []
        };

        lines.forEach(line => {
            if (line.startsWith('INSERT INTO')) {
                const match = line.match(/INSERT INTO (\w+) \((.*?)\) VALUES/);
                if (match) {
                    currentTable = match[1];
                }
            } else if (line.trim().startsWith('(') && currentTable) {
                const cleanLine = line.trim().replace(/;$/, '').replace(/,$/, '');
                const values = this.parseSQLValues(cleanLine);
                
                if (currentTable === 'tasks') {
                    imported.tasks?.push({
                        id: values[0], user_id: values[1], title: values[2], completed: values[3] === '1', date: values[4], projectId: values[5], priority: values[6] as any, order: parseInt(values[7])
                    });
                } else if (currentTable === 'users') {
                    imported.users?.push({
                        id: values[0], name: values[1], email: values[2], password: values[3], xp: parseInt(values[4]), level: parseInt(values[5]), avatar: values[6], badges: values[7], created_at: values[8]
                    });
                } else if (currentTable === 'tests') {
                    imported.tests?.push({
                        id: values[0], user_id: values[1], title: values[2], date: values[3], subject: values[4], 
                        grade: values[5] === 'NULL' ? undefined : parseFloat(values[5]), 
                        readiness: values[6] === 'NULL' ? undefined : parseInt(values[6]), 
                        maxScore: parseInt(values[7]) || 30, 
                        cfu: parseInt(values[8]) || 6,
                        cumLaude: values[9] === '1',
                        type: (values[10] === 'simulation' ? 'simulation' : 'real')
                    });
                } else if (currentTable === 'projects') {
                    imported.projects?.push({
                        id: values[0], user_id: values[1], title: values[2], deadline: values[3], completed: values[4] === '1', description: values[5], tasks: []
                    });
                } else if (currentTable === 'sessions') {
                    imported.sessions?.push({
                        id: values[0], user_id: values[1], title: values[2], date: values[3], durationMinutes: parseInt(values[4]), completed: values[5] === '1', testId: values[6], taskId: values[7], timestamp: parseInt(values[8]),
                        preSession: { method: values[9], when: '', why: '' }, 
                        postSession: { efficiencyRating: parseInt(values[10]), certainty: 'Maybe' },
                        distractions: JSON.parse(values[11] || '[]'),
                        learningOutcome: values[12] // Import new field
                    });
                } else if (currentTable === 'chat_sessions') {
                    imported.chat_sessions?.push({
                        id: values[0], user_id: values[1], title: values[2], createdAt: parseInt(values[3]), updatedAt: parseInt(values[4])
                    });
                } else if (currentTable === 'chat_history') {
                    imported.chat_history?.push({
                        id: values[0], user_id: values[1], session_id: values[2], role: values[3] as any, text: values[4], timestamp: parseInt(values[5])
                    });
                } else if (currentTable === 'flashcard_decks') {
                    imported.flashcard_decks?.push({
                        id: values[0],
                        user_id: values[1],
                        title: values[2],
                        subject: values[3] || undefined,
                        testId: values[4] || undefined,
                        cards: JSON.parse(values[5] || '[]'),
                        createdAt: parseInt(values[6]) || Date.now(),
                        updatedAt: parseInt(values[7]) || Date.now()
                    });
                }
            }
        });

        this.mergeData(imported);
        this.saveDB();
        notifyToast("Database importato con successo! Ricaricamento in corso...", "success");
        setTimeout(() => window.location.reload(), 900);
        return true;
    } catch (e) {
        console.error("Import Error", e);
        notifyToast("Impossibile importare il database. Controlla il formato del file .sql.", "error");
        return false;
    }
  }

  private parseSQLValues(line: string): string[] {
      const inner = line.substring(1, line.length - 1);
      const result = [];
      let current = '';
      let inQuote = false;
      
      for (let i = 0; i < inner.length; i++) {
          const char = inner[i];
          if (char === "'" && inner[i+1] === "'") {
              current += "'"; 
              i++;
          } else if (char === "'") {
              inQuote = !inQuote;
          } else if (char === ',' && !inQuote) {
              result.push(current.trim());
              current = '';
          } else {
              current += char;
          }
      }
      result.push(current.trim());
      
      return result.map(v => {
          if (v.startsWith("'") && v.endsWith("'")) return v.substring(1, v.length - 1).replace(/''/g, "'").replace(/\\n/g, '\n');
          return v;
      });
  }

  private mergeData(imported: Partial<DBStructure>) {
      const merge = <T extends { id: string }>(current: T[], incoming: T[]) => {
          const ids = new Set(current.map(c => c.id));
          incoming.forEach(item => {
              if (!ids.has(item.id)) current.push(item);
          });
      };

      if (imported.users) merge(this.db.users, imported.users);
      if (imported.tasks) merge(this.db.tasks, imported.tasks);
      if (imported.tests) merge(this.db.tests, imported.tests);
      if (imported.projects) merge(this.db.projects, imported.projects);
      if (imported.sessions) merge(this.db.sessions, imported.sessions);
      if (imported.chat_sessions) merge(this.db.chat_sessions, imported.chat_sessions);
      if (imported.chat_history) merge(this.db.chat_history, imported.chat_history);
      if (imported.flashcard_decks) {
          if (!this.db.flashcard_decks) this.db.flashcard_decks = [];
          merge(this.db.flashcard_decks, imported.flashcard_decks);
      }
  }

  private escape(str: string): string {
    if (!str) return '';
    return str.replace(/'/g, "''").replace(/\n/g, "\\n");
  }

  // USER
  public createUser(email: string, password: string, name: string): UserRecord {
    const newUser: UserRecord = {
        id: this.generateId(),
        email,
        password,
        name,
        xp: 0,
        level: 1,
        avatar: '🎓',
        badges: '[]',
        created_at: new Date().toISOString()
    };
    this.db.users.push(newUser);
    this.saveDB();
    return newUser;
  }
  public getUserByEmail(email: string) { return this.db.users.find(u => u.email.toLowerCase() === email.toLowerCase()); }
  public getUserById(id: string) { return this.db.users.find(u => u.id === id); }
  public updateUser(user: User) {
      const idx = this.db.users.findIndex(u => u.id === user.id);
      if (idx !== -1) {
          this.db.users[idx] = { ...this.db.users[idx], name: user.name, xp: user.xp, level: user.level, avatar: user.avatar || '', badges: JSON.stringify(user.badges) };
          this.saveDB();
      }
  }

  // CHAT SESSIONS
  public getChatSessions(userId: string): ChatSession[] {
      return this.db.chat_sessions
          .filter(s => s.user_id === userId)
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .map(({ id, title, createdAt, updatedAt }) => ({ id, title, createdAt, updatedAt }));
  }

  public createChatSession(userId: string, title: string): ChatSession {
      const newSession: ChatSessionRecord = {
          id: this.generateId(),
          user_id: userId,
          title,
          createdAt: Date.now(),
          updatedAt: Date.now()
      };
      this.db.chat_sessions.unshift(newSession); 
      this.saveDB();
      return newSession;
  }

  public updateChatSession(userId: string, sessionId: string, updates: Partial<ChatSession>) {
      const idx = this.db.chat_sessions.findIndex(s => s.id === sessionId && s.user_id === userId);
      if (idx !== -1) {
          this.db.chat_sessions[idx] = { ...this.db.chat_sessions[idx], ...updates, updatedAt: Date.now() };
          this.saveDB();
      }
  }

  public deleteChatSession(userId: string, sessionId: string) {
      this.db.chat_sessions = this.db.chat_sessions.filter(s => !(s.id === sessionId && s.user_id === userId));
      this.db.chat_history = this.db.chat_history.filter(c => !(c.session_id === sessionId && c.user_id === userId));
      this.saveDB();
  }

  // CHAT MESSAGES
  public getChatHistory(userId: string, sessionId: string): ChatMessage[] {
      return this.db.chat_history
          .filter(c => c.user_id === userId && c.session_id === sessionId)
          .sort((a, b) => a.timestamp - b.timestamp)
          .map(c => ({
              role: c.role,
              text: c.text,
              timestamp: c.timestamp,
              attachments: c.attachments,
              sessionId: c.session_id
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
          attachments: msg.attachments
      });
      
      if (msg.sessionId) {
          const sessionIdx = this.db.chat_sessions.findIndex(s => s.id === msg.sessionId);
          if (sessionIdx !== -1) {
              this.db.chat_sessions[sessionIdx].updatedAt = Date.now();
          }
      }
      this.saveDB();
  }

  public clearSessionMessages(userId: string, sessionId: string) {
      this.db.chat_history = this.db.chat_history.filter(c => !(c.user_id === userId && c.session_id === sessionId));
      this.saveDB();
  }

  public clearChatHistory(userId: string) {
      this.db.chat_history = this.db.chat_history.filter(c => c.user_id !== userId);
      this.saveDB();
  }

  // GETTERS & SETTERS
  public getTasks(userId: string) { return this.db.tasks.filter(t => t.user_id === userId); }
  public setTasks(userId: string, tasks: Task[]) {
      this.db.tasks = this.db.tasks.filter(t => t.user_id !== userId);
      tasks.forEach(t => this.db.tasks.push({ ...t, user_id: userId }));
      this.saveDB();
  }
  public getTests(userId: string) { return this.db.tests.filter(t => t.user_id === userId); }
  public setTests(userId: string, tests: Test[]) {
      this.db.tests = this.db.tests.filter(t => t.user_id !== userId);
      tests.forEach(t => this.db.tests.push({ ...t, user_id: userId }));
      this.saveDB();
  }
  public getProjects(userId: string) { return this.db.projects.filter(p => p.user_id === userId); }
  public setProjects(userId: string, projects: Project[]) {
      this.db.projects = this.db.projects.filter(p => p.user_id !== userId);
      projects.forEach(p => this.db.projects.push({ ...p, user_id: userId }));
      this.saveDB();
  }
  public getSessions(userId: string) { return this.db.sessions.filter(s => s.user_id === userId); }
  public setSessions(userId: string, sessions: Session[]) {
      this.db.sessions = this.db.sessions.filter(s => s.user_id !== userId);
      sessions.forEach(s => this.db.sessions.push({ ...s, user_id: userId }));
      this.saveDB();
  }

  public getFlashcardDecks(userId: string): FlashcardDeck[] {
      return (this.db.flashcard_decks || [])
          .filter(d => d.user_id === userId)
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .map(({ user_id, ...deck }) => deck);
  }
  public setFlashcardDecks(userId: string, decks: FlashcardDeck[]) {
      if (!this.db.flashcard_decks) this.db.flashcard_decks = [];
      this.db.flashcard_decks = this.db.flashcard_decks.filter(d => d.user_id !== userId);
      decks.forEach(d => this.db.flashcard_decks.push({ ...d, user_id: userId }));
      this.saveDB();
  }

  // --- MULTI-DEVICE & CLOUD SYNC EXPORT/IMPORT ---
  public exportUserBundle(userId: string, settings?: Partial<AppSettings>): UserSyncBundle | null {
      const userRec = this.getUserById(userId);
      if (!userRec) return null;
      const email = userRec.email.trim().toLowerCase();
      const passwordHash = sha256Hex(`${email}:${userRec.password}`);

      const userChatHistory = this.db.chat_history
          .filter(c => c.user_id === userId)
          .slice(-200)
          .map(c => ({
              id: c.id,
              role: c.role,
              text: c.text,
              timestamp: c.timestamp,
              sessionId: c.session_id,
              session_id: c.session_id,
              attachments: c.attachments?.map(att => ({
                  mimeType: att.mimeType,
                  fileName: att.fileName,
                  data: ''
              }))
          }));

      return {
          email,
          passwordHash,
          updatedAt: Date.now(),
          user: { ...userRec },
          tasks: this.getTasks(userId).map(({ user_id, ...rest }) => rest),
          tests: this.getTests(userId).map(({ user_id, ...rest }) => rest),
          projects: this.getProjects(userId).map(({ user_id, ...rest }) => rest),
          sessions: this.getSessions(userId).map(({ user_id, ...rest }) => rest),
          flashcard_decks: this.getFlashcardDecks(userId),
          chat_sessions: this.getChatSessions(userId),
          chat_history: userChatHistory,
          settings
      };
  }

  public importUserBundle(bundle: UserSyncBundle): UserRecord {
      this.suppressNotify = true;
      try {
          const incomingUser = bundle.user;
          const userId = incomingUser.id;
          const existingIdx = this.db.users.findIndex(
              u => u.id === userId || u.email.toLowerCase() === incomingUser.email.toLowerCase()
          );

          // If local already had a different ID for same email, unify on incoming userId
          const oldId = existingIdx !== -1 ? this.db.users[existingIdx].id : null;
          if (existingIdx !== -1) {
              this.db.users[existingIdx] = { ...incomingUser };
          } else {
              this.db.users.push({ ...incomingUser });
          }

          const matchesOldOrNew = (uid: string) => uid === userId || (oldId !== null && uid === oldId);

          this.db.tasks = this.db.tasks.filter(t => !matchesOldOrNew(t.user_id));
          (bundle.tasks || []).forEach(t => this.db.tasks.push({ ...t, user_id: userId }));

          this.db.tests = this.db.tests.filter(t => !matchesOldOrNew(t.user_id));
          (bundle.tests || []).forEach(t => this.db.tests.push({ ...t, user_id: userId }));

          this.db.projects = this.db.projects.filter(p => !matchesOldOrNew(p.user_id));
          (bundle.projects || []).forEach(p => this.db.projects.push({ ...p, user_id: userId }));

          this.db.sessions = this.db.sessions.filter(s => !matchesOldOrNew(s.user_id));
          (bundle.sessions || []).forEach(s => this.db.sessions.push({ ...s, user_id: userId }));

          if (!this.db.flashcard_decks) this.db.flashcard_decks = [];
          this.db.flashcard_decks = this.db.flashcard_decks.filter(d => !matchesOldOrNew(d.user_id));
          (bundle.flashcard_decks || []).forEach(d => this.db.flashcard_decks.push({ ...d, user_id: userId }));

          this.db.chat_sessions = this.db.chat_sessions.filter(s => !matchesOldOrNew(s.user_id));
          (bundle.chat_sessions || []).forEach(s => this.db.chat_sessions.push({ ...s, user_id: userId }));

          this.db.chat_history = this.db.chat_history.filter(c => !matchesOldOrNew(c.user_id));
          (bundle.chat_history || []).forEach(c => {
              this.db.chat_history.push({
                  id: c.id || this.generateId(),
                  user_id: userId,
                  session_id: c.sessionId || c.session_id || '',
                  role: c.role,
                  text: c.text,
                  timestamp: c.timestamp,
                  attachments: c.attachments
              });
          });

          if (bundle.settings) {
              try {
                  localStorage.setItem(`settings_${userId}`, JSON.stringify(bundle.settings));
              } catch {}
          }

          this.saveDB();
          return incomingUser;
      } finally {
          this.suppressNotify = false;
      }
  }
}

export const dbService = new DatabaseService();
