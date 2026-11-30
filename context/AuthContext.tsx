import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { User } from '../types';
import { dbService } from '../services/DatabaseService';
import { syncService, SyncUserRecord, countBundleItems, mergeUserBundles } from '../services/SyncService';
import { Loader2 } from 'lucide-react';

interface AuthContextType {
  user: User | null;
  authenticate: (email: string, password: string, isRegister: boolean, name?: string) => Promise<string | null>;
  logout: () => void;
  updateUserStats: (xp: number, newBadges?: string[]) => void;
  updateUserAvatar: (avatar: string) => void;
  updateUserName: (name: string) => void;
  refreshUserFromDb: () => void;
  applySyncedUser: (record: SyncUserRecord) => void;
  isAuthenticated: boolean;
  isLoading: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const SESSION_KEY = 'mindflow_active_session_id_sql';

function recordToUser(userRecord: { id: string; name: string; email: string; xp: number; level: number; avatar?: string; badges: string }): User {
  let parsedBadges = [];
  try {
    parsedBadges = JSON.parse(userRecord.badges || '[]');
  } catch {
    parsedBadges = [];
  }
  return {
    id: userRecord.id,
    name: userRecord.name,
    email: userRecord.email,
    xp: userRecord.xp,
    level: userRecord.level,
    avatar: userRecord.avatar,
    badges: parsedBadges,
  };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const userRef = useRef<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const refreshUserFromDb = useCallback(() => {
    const activeId = localStorage.getItem(SESSION_KEY);
    if (!activeId) return;
    const rec = dbService.getUserById(activeId);
    if (rec) {
      const next = recordToUser(rec);
      userRef.current = next;
      setUser(next);
    }
  }, []);

  const applySyncedUser = useCallback((record: SyncUserRecord) => {
    localStorage.setItem(SESSION_KEY, record.id);
    const next = recordToUser(record);
    userRef.current = next;
    setUser(next);
  }, []);

  // Hydrate IndexedDB first (breaks 5 MB localStorage cap), then load active user
  useEffect(() => {
    let cancelled = false;
    const loadUser = async () => {
      try {
        await dbService.initFromIndexedDB();
        if (cancelled) return;
        const activeId = localStorage.getItem(SESSION_KEY);
        if (activeId) {
          const userRecord = dbService.getUserById(activeId);
          if (userRecord) {
            const loaded = recordToUser(userRecord);
            userRef.current = loaded;
            setUser(loaded);
            // Quietly establish/refresh server HttpOnly session cookie for AI & Vault endpoints
            const hash = dbService.getUserPasswordHash(userRecord);
            if (hash) {
              const lastTs = Number(localStorage.getItem(`mindflow_sync_ts_${userRecord.id}`) || '0');
              syncService.remoteAuth(userRecord.email, hash, lastTs > 0 ? lastTs : undefined, { isHash: true }).catch(() => {});
            }
          }
        }
      } catch (e) {
        console.error('Auth Load Error', e);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    loadUser();
    return () => { cancelled = true; };
  }, []);

  const authenticate = async (
    email: string,
    password: string,
    isRegister: boolean,
    name?: string
  ): Promise<string | null> => {
    const cleanEmail = email.trim();
    const existingLocal = dbService.getUserByEmail(cleanEmail);

    if (isRegister) {
      if (existingLocal) {
        if (dbService.verifyUserPassword(existingLocal, password)) {
          const hash = dbService.getUserPasswordHash(existingLocal);
          if (hash) syncService.remoteAuth(cleanEmail, hash, undefined, { isHash: true }).catch(() => {});
          const u = recordToUser(existingLocal);
          userRef.current = u;
          setUser(u);
          localStorage.setItem(SESSION_KEY, existingLocal.id);
          return null;
        }
        return 'Account already exists. Please login.';
      }

      const remoteCheck = await syncService.remoteAuth(cleanEmail, password);
      if (remoteCheck.found) {
        if (remoteCheck.authorized && remoteCheck.bundle) {
          const imported = dbService.importUserBundle(remoteCheck.bundle);
          const ts = remoteCheck.bundle.updatedAt || Date.now();
          localStorage.setItem(`mindflow_sync_ts_${imported.id}`, String(ts));
          localStorage.setItem(`mindflow_local_edit_${imported.id}`, String(ts));
          const u = recordToUser(imported);
          userRef.current = u;
          setUser(u);
          localStorage.setItem(SESSION_KEY, imported.id);
          return null;
        }
        return 'Account already exists on synced device. Please login.';
      }

      const newRecord = dbService.createUser(cleanEmail, password, name?.trim() || 'Student');
      const u = recordToUser(newRecord);
      userRef.current = u;
      setUser(u);
      localStorage.setItem(SESSION_KEY, newRecord.id);

      const bundle = dbService.exportUserBundle(newRecord.id);
      if (bundle) {
        const pushRes = await syncService.pushBundle(bundle).catch(() => null);
        if (pushRes?.ok && pushRes.updatedAt) {
          localStorage.setItem(`mindflow_sync_ts_${newRecord.id}`, String(pushRes.updatedAt));
          localStorage.setItem(`mindflow_local_edit_${newRecord.id}`, String(pushRes.updatedAt));
        }
      }
      return null;
    } else {
      if (existingLocal) {
        if (!dbService.verifyUserPassword(existingLocal, password)) {
          const remoteCheck = await syncService.remoteAuth(cleanEmail, password);
          if (remoteCheck.found && remoteCheck.authorized && remoteCheck.bundle) {
            const localBundle = dbService.exportUserBundle(existingLocal.id);
            const finalBundle =
              localBundle && countBundleItems(localBundle) > 0
                ? mergeUserBundles(localBundle, remoteCheck.bundle)
                : remoteCheck.bundle;
            const imported = dbService.importUserBundle(finalBundle);
            const ts = finalBundle.updatedAt || Date.now();
            localStorage.setItem(`mindflow_sync_ts_${imported.id}`, String(ts));
            localStorage.setItem(`mindflow_local_edit_${imported.id}`, String(ts));
            if (finalBundle !== remoteCheck.bundle) {
              syncService.pushBundle(finalBundle, remoteCheck.bundle.updatedAt).catch(() => {});
            }
            const u = recordToUser(imported);
            userRef.current = u;
            setUser(u);
            localStorage.setItem(SESSION_KEY, imported.id);
            return null;
          }
          return 'Incorrect password.';
        }

        // Pull / merge remote data safely without overwriting offline local edits
        const remoteBundle = await syncService.pullBundle(cleanEmail, password);
        if (remoteBundle) {
          const localBundle = dbService.exportUserBundle(existingLocal.id);
          const localTs = Number(localStorage.getItem(`mindflow_sync_ts_${existingLocal.id}`) || '0');
          const localEditAt = Number(localStorage.getItem(`mindflow_local_edit_${existingLocal.id}`) || '0');
          const hasOfflineEdits = localEditAt > localTs;

          if (localBundle && ((localTs === 0 && countBundleItems(localBundle) > 0 && countBundleItems(remoteBundle) > 0) || hasOfflineEdits)) {
            const merged = mergeUserBundles(localBundle, remoteBundle);
            const imported = dbService.importUserBundle(merged);
            localStorage.setItem(`mindflow_sync_ts_${imported.id}`, String(merged.updatedAt));
            localStorage.setItem(`mindflow_local_edit_${imported.id}`, String(merged.updatedAt));
            syncService.pushBundle(merged, remoteBundle.updatedAt).catch(() => {});
            const u = recordToUser(imported);
            userRef.current = u;
            setUser(u);
            localStorage.setItem(SESSION_KEY, imported.id);
            return null;
          } else if (remoteBundle.updatedAt > localTs && (countBundleItems(remoteBundle) > 0 || !localBundle || countBundleItems(localBundle) === 0)) {
            const imported = dbService.importUserBundle(remoteBundle);
            localStorage.setItem(`mindflow_sync_ts_${imported.id}`, String(remoteBundle.updatedAt));
            localStorage.setItem(`mindflow_local_edit_${imported.id}`, String(remoteBundle.updatedAt));
            const u = recordToUser(imported);
            userRef.current = u;
            setUser(u);
            localStorage.setItem(SESSION_KEY, imported.id);
            return null;
          }
        }

        const u = recordToUser(existingLocal);
        userRef.current = u;
        setUser(u);
        localStorage.setItem(SESSION_KEY, existingLocal.id);
        return null;
      }

      const remoteCheck = await syncService.remoteAuth(cleanEmail, password);
      if (remoteCheck.serverOutdated) {
        return 'Il server MindFlow va riavviato per attivare la sincronizzazione. Riavvia il server e riprova.';
      }
      if (remoteCheck.found) {
        if (!remoteCheck.authorized) {
          return 'Incorrect password.';
        }
        if (remoteCheck.bundle) {
          const imported = dbService.importUserBundle(remoteCheck.bundle);
          const ts = remoteCheck.bundle.updatedAt || Date.now();
          localStorage.setItem(`mindflow_sync_ts_${imported.id}`, String(ts));
          localStorage.setItem(`mindflow_local_edit_${imported.id}`, String(ts));
          const u = recordToUser(imported);
          userRef.current = u;
          setUser(u);
          localStorage.setItem(SESSION_KEY, imported.id);
          return null;
        }
      }

      return 'Account non trovato sul server. Assicurati di aver sincronizzato prima dal dispositivo principale o registrati qui.';
    }
  };

  const logout = () => {
    userRef.current = null;
    setUser(null);
    localStorage.removeItem(SESSION_KEY);
    syncService.logoutServerSession().catch(() => {});
  };

  // Pure state updates + side-effects outside setUser updater (React StrictMode safe)
  const updateUserStats = useCallback((addedXp: number, newBadgeIds: string[] = []) => {
    const prev = userRef.current;
    if (!prev) return;
    const newXp = prev.xp + addedXp;
    const newLevel = Math.floor(newXp / 1000) + 1;

    const currentBadgeIds = new Set(prev.badges.map(b => b.id));
    const badgesToAdd = newBadgeIds
      .filter(id => !currentBadgeIds.has(id))
      .map(id => ({
        id,
        name: 'Achievement Unlocked',
        description: 'New badge earned',
        icon: '🏆',
        unlockedAt: new Date().toISOString(),
      }));

    if (addedXp === 0 && badgesToAdd.length === 0) return;

    const updatedUser: User = {
      ...prev,
      xp: newXp,
      level: newLevel,
      badges: [...prev.badges, ...badgesToAdd],
    };

    userRef.current = updatedUser;
    setUser(updatedUser);
    dbService.updateUser(updatedUser);
  }, []);

  const updateUserAvatar = useCallback((avatar: string) => {
    const prev = userRef.current;
    if (!prev) return;
    const updated: User = { ...prev, avatar };
    userRef.current = updated;
    setUser(updated);
    dbService.updateUser(updated);
  }, []);

  const updateUserName = useCallback((name: string) => {
    const trimmed = name.trim();
    const prev = userRef.current;
    if (!trimmed || !prev) return;
    const updated: User = { ...prev, name: trimmed };
    userRef.current = updated;
    setUser(updated);
    dbService.updateUser(updated);
  }, []);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[var(--bg-main)] flex items-center justify-center">
        <Loader2 className="animate-spin text-violet-500" size={32} />
      </div>
    );
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        authenticate,
        logout,
        updateUserStats,
        updateUserAvatar,
        updateUserName,
        refreshUserFromDb,
        applySyncedUser,
        isAuthenticated: !!user,
        isLoading,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
