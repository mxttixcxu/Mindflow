import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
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
  const [isLoading, setIsLoading] = useState(true);

  const refreshUserFromDb = useCallback(() => {
    const activeId = localStorage.getItem(SESSION_KEY);
    if (!activeId) return;
    const rec = dbService.getUserById(activeId);
    if (rec) setUser(recordToUser(rec));
  }, []);

  const applySyncedUser = useCallback((record: SyncUserRecord) => {
    localStorage.setItem(SESSION_KEY, record.id);
    setUser(recordToUser(record));
  }, []);

  // Load initial user on mount
  useEffect(() => {
    const loadUser = async () => {
      try {
        const activeId = localStorage.getItem(SESSION_KEY);
        if (activeId) {
          const userRecord = dbService.getUserById(activeId);
          if (userRecord) {
            setUser(recordToUser(userRecord));
          }
        }
      } catch (e) {
        console.error('Auth Load Error', e);
      } finally {
        setIsLoading(false);
      }
    };

    loadUser();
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
        if (existingLocal.password === password) {
          setUser(recordToUser(existingLocal));
          localStorage.setItem(SESSION_KEY, existingLocal.id);
          return null;
        }
        return 'Account already exists. Please login.';
      }

      // Check remote server / Supabase before creating duplicate account on a second device!
      const remoteCheck = await syncService.remoteAuth(cleanEmail, password);
      if (remoteCheck.found) {
        if (remoteCheck.authorized && remoteCheck.bundle) {
          const imported = dbService.importUserBundle(remoteCheck.bundle);
          setUser(recordToUser(imported));
          localStorage.setItem(SESSION_KEY, imported.id);
          return null;
        }
        return 'Account already exists on synced device. Please login.';
      }

      const newRecord = dbService.createUser(cleanEmail, password, name?.trim() || 'Student');
      setUser(recordToUser(newRecord));
      localStorage.setItem(SESSION_KEY, newRecord.id);

      // Push new account immediately to sync server / cloud
      const bundle = dbService.exportUserBundle(newRecord.id);
      if (bundle) {
        syncService.pushBundle(bundle).catch(() => {});
      }
      return null;
    } else {
      // Login: try local first, then check remote server / Supabase (fixes phone login!)
      if (existingLocal) {
        if (existingLocal.password !== password) {
          // Verify if password was updated on another synced device
          const remoteCheck = await syncService.remoteAuth(cleanEmail, password);
          if (remoteCheck.found && remoteCheck.authorized && remoteCheck.bundle) {
            const imported = dbService.importUserBundle(remoteCheck.bundle);
            setUser(recordToUser(imported));
            localStorage.setItem(SESSION_KEY, imported.id);
            return null;
          }
          return 'Incorrect password.';
        }

        // Pull / merge remote data safely before finishing login
        const remoteBundle = await syncService.pullBundle(cleanEmail, password);
        if (remoteBundle) {
          const localBundle = dbService.exportUserBundle(existingLocal.id);
          const localTs = Number(localStorage.getItem(`mindflow_sync_ts_${existingLocal.id}`) || '0');
          if (localTs === 0 && localBundle && countBundleItems(localBundle) > 0 && countBundleItems(remoteBundle) > 0) {
            const merged = mergeUserBundles(localBundle, remoteBundle);
            const imported = dbService.importUserBundle(merged);
            localStorage.setItem(`mindflow_sync_ts_${imported.id}`, String(merged.updatedAt));
            syncService.pushBundle(merged).catch(() => {});
            setUser(recordToUser(imported));
            localStorage.setItem(SESSION_KEY, imported.id);
            return null;
          } else if (remoteBundle.updatedAt > localTs && (countBundleItems(remoteBundle) > 0 || countBundleItems(localBundle) === 0)) {
            const imported = dbService.importUserBundle(remoteBundle);
            localStorage.setItem(`mindflow_sync_ts_${imported.id}`, String(remoteBundle.updatedAt));
            setUser(recordToUser(imported));
            localStorage.setItem(SESSION_KEY, imported.id);
            return null;
          }
        }

        setUser(recordToUser(existingLocal));
        localStorage.setItem(SESSION_KEY, existingLocal.id);
        return null;
      }

      // Not in this device's localStorage (e.g., logging in from phone!) -> check server / Supabase!
      const remoteCheck = await syncService.remoteAuth(cleanEmail, password);
      if (remoteCheck.serverOutdated) {
        return 'Il server MindFlow sul Mac va riavviato per attivare la sincronizzazione. Riavvia mindflow.sh (o npm run dev) sul Mac e riprova.';
      }
      if (remoteCheck.found) {
        if (!remoteCheck.authorized) {
          return 'Incorrect password.';
        }
        if (remoteCheck.bundle) {
          const imported = dbService.importUserBundle(remoteCheck.bundle);
          localStorage.setItem(`mindflow_sync_ts_${imported.id}`, String(remoteCheck.bundle.updatedAt || Date.now()));
          setUser(recordToUser(imported));
          localStorage.setItem(SESSION_KEY, imported.id);
          return null;
        }
      }

      return 'Account non trovato sul server. Apri prima MindFlow sul Mac (dove sei già loggato) e ricarica la pagina per caricare l’account, poi riprova qui.';
    }
  };

  const logout = () => {
    setUser(null);
    localStorage.removeItem(SESSION_KEY);
  };

  const updateUserStats = useCallback((addedXp: number, newBadgeIds: string[] = []) => {
    setUser(prev => {
      if (!prev) return null;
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

      const updatedUser = {
        ...prev,
        xp: newXp,
        level: newLevel,
        badges: [...prev.badges, ...badgesToAdd],
      };

      dbService.updateUser(updatedUser);
      return updatedUser;
    });
  }, []);

  const updateUserAvatar = useCallback((avatar: string) => {
    setUser(prev => {
      if (!prev) return null;
      const updated = { ...prev, avatar };
      dbService.updateUser(updated);
      return updated;
    });
  }, []);

  const updateUserName = useCallback((name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setUser(prev => {
      if (!prev) return null;
      const updated = { ...prev, name: trimmed };
      dbService.updateUser(updated);
      return updated;
    });
  }, []);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#0b0b0b] flex items-center justify-center">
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
