
import React, { createContext, useContext, useState, useEffect } from 'react';
import { User } from '../types';
import { dbService } from '../services/DatabaseService';
import { Loader2 } from 'lucide-react';

interface AuthContextType {
  user: User | null;
  authenticate: (email: string, password: string, isRegister: boolean, name?: string) => Promise<string | null>;
  logout: () => void;
  updateUserStats: (xp: number, newBadges?: string[]) => void;
  updateUserAvatar: (avatar: string) => void;
  updateUserName: (name: string) => void;
  isAuthenticated: boolean;
  isLoading: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const SESSION_KEY = 'mindflow_active_session_id_sql';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Load initial user on mount
  useEffect(() => {
    const loadUser = async () => {
      try {
        const activeId = localStorage.getItem(SESSION_KEY);
        if (activeId) {
          const userRecord = dbService.getUserById(activeId);
          if (userRecord) {
            setUser({
                id: userRecord.id,
                name: userRecord.name,
                email: userRecord.email,
                xp: userRecord.xp,
                level: userRecord.level,
                avatar: userRecord.avatar,
                badges: JSON.parse(userRecord.badges)
            });
          }
        }
      } catch (e) {
        console.error("Auth Load Error", e);
      } finally {
        setIsLoading(false);
      }
    };
    
    loadUser();
  }, []);

  const authenticate = async (email: string, password: string, isRegister: boolean, name?: string): Promise<string | null> => {
    // Simulate API delay
    await new Promise(resolve => setTimeout(resolve, 500));
    
    const existingUser = dbService.getUserByEmail(email);

    if (isRegister) {
      if (existingUser) {
        // IMPROVEMENT: If credentials match existing account, just log them in
        if (existingUser.password === password) {
             const userObj: User = {
                 id: existingUser.id,
                 name: existingUser.name,
                 email: existingUser.email,
                 xp: existingUser.xp,
                 level: existingUser.level,
                 avatar: existingUser.avatar,
                 badges: JSON.parse(existingUser.badges)
             };
             setUser(userObj);
             localStorage.setItem(SESSION_KEY, existingUser.id);
             return null;
        }
        return "Account already exists. Please login.";
      }
      
      const newRecord = dbService.createUser(email, password, name || 'Student');
      
      const newUser: User = {
        id: newRecord.id,
        name: newRecord.name,
        email: newRecord.email,
        xp: newRecord.xp,
        level: newRecord.level,
        badges: JSON.parse(newRecord.badges)
      };

      setUser(newUser);
      localStorage.setItem(SESSION_KEY, newUser.id);
      return null;
    } else {
      // Login
      if (!existingUser) {
        return "Account not found.";
      }
      
      // Password check - Plain text comparison as requested
      if (existingUser.password !== password) {
        return "Incorrect password.";
      }
      
      const userObj: User = {
        id: existingUser.id,
        name: existingUser.name,
        email: existingUser.email,
        xp: existingUser.xp,
        level: existingUser.level,
        avatar: existingUser.avatar,
        badges: JSON.parse(existingUser.badges)
      };
      
      setUser(userObj);
      localStorage.setItem(SESSION_KEY, existingUser.id);
      return null;
    }
  };

  const logout = () => {
    setUser(null);
    localStorage.removeItem(SESSION_KEY);
  };

  const updateUserStats = (addedXp: number, newBadgeIds: string[] = []) => {
    if (!user) return;

    setUser(prev => {
      if (!prev) return null;
      const newXp = prev.xp + addedXp;
      const newLevel = Math.floor(newXp / 1000) + 1;
      
      const currentBadgeIds = new Set(prev.badges.map(b => b.id));
      const badgesToAdd = newBadgeIds.filter(id => !currentBadgeIds.has(id)).map(id => ({
        id,
        name: 'Achievement Unlocked', 
        description: 'New badge earned', 
        icon: '🏆',
        unlockedAt: new Date().toISOString()
      }));

      const updatedUser = {
        ...prev,
        xp: newXp,
        level: newLevel,
        badges: [...prev.badges, ...badgesToAdd]
      };

      // Sync to DB
      dbService.updateUser(updatedUser);

      return updatedUser;
    });
  };

  const updateUserAvatar = (avatar: string) => {
      setUser(prev => {
          if (!prev) return null;
          const updated = { ...prev, avatar };
          dbService.updateUser(updated);
          return updated;
      });
  };

  const updateUserName = (name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      setUser(prev => {
          if (!prev) return null;
          const updated = { ...prev, name: trimmed };
          dbService.updateUser(updated);
          return updated;
      });
  };

  if (isLoading) {
      return (
          <div className="min-h-screen bg-[#0b0b0b] flex items-center justify-center">
              <Loader2 className="animate-spin text-violet-500" size={32} />
          </div>
      );
  }

  return (
    <AuthContext.Provider value={{ user, authenticate, logout, updateUserStats, updateUserAvatar, updateUserName, isAuthenticated: !!user, isLoading }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within an AuthProvider");
  return context;
};
