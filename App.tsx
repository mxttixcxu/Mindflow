import React from 'react';
import { HashRouter as Router, Routes, Route, Navigate, Outlet } from 'react-router-dom';
import Sidebar from './components/Sidebar';
import Brainstorm from './pages/Brainstorm';
import Tasks from './pages/Tasks';
import TestsProjects from './pages/TestsProjects';
import Chat from './pages/Chat';
import Stats from './pages/Stats';
import CardStudy from './pages/CardStudy';
import ActiveSession from './pages/ActiveSession';
import Login from './pages/Login';
import GlobalTimer from './components/GlobalTimer';
import SettingsModal from './components/SettingsModal';
import SoundScapes from './components/SoundScapes';
import WelcomeToast from './components/WelcomeToast';
import FocusSessionOverlay from './components/FocusSessionOverlay';
import { StudyProvider, useStudy } from './context/StudyContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { UIProvider } from './context/UIContext';
import UIOverlay from './components/UIOverlay';
import CalendarPage from './pages/CalendarPage';
import LoadingScreen from './components/LoadingScreen';

// Layout Component that Persists Sidebar and Global Components
const Layout = () => {
  const { user, isLoading } = useAuth();
  const { isFocusSessionActive } = useStudy();

  if (isLoading) {
      return <LoadingScreen />;
  }

  if (!user) return <Navigate to="/login" replace />;

  return (
    <div className="flex min-h-screen bg-[var(--bg-main)] transition-colors duration-300 relative">
      <Sidebar isCollapsed={isFocusSessionActive} />
      <main className={`flex-1 transition-all duration-300 relative ${isFocusSessionActive ? 'ml-0' : 'ml-20 md:ml-64'}`}>
        <FocusSessionOverlay />
        <Outlet />
        {!isFocusSessionActive && <WelcomeToast />}
        <GlobalTimer />
        <SettingsModal />
      </main>
    </div>
  );
};

// Mount SoundScapes once globally when authenticated so audio UI works across Layout and ActiveSession
const GlobalSoundScapes = () => {
  const { user } = useAuth();
  if (!user) return null;
  return <SoundScapes />;
};

// Route wrapper for authentication check on non-layout pages
const AuthRoute = ({ children }: { children?: React.ReactNode }) => {
  const { user, isLoading } = useAuth();
  
  if (isLoading) return <LoadingScreen />;
  return user ? <Navigate to="/" replace /> : <>{children}</>;
};

// Helper for standalone protected routes
const AuthWrapper = ({ children }: { children?: React.ReactNode }) => {
    const { user, isLoading } = useAuth();
    if (isLoading) return <LoadingScreen />;
    return user ? <>{children}</> : <Navigate to="/login" replace />;
};

const App = () => {
  return (
    <UIProvider>
      <AuthProvider>
        <StudyProvider>
          <Router>
            <Routes>
              <Route path="/login" element={<AuthRoute><Login /></AuthRoute>} />
              
              {/* Main Application Routes wrapped in Persistent Layout */}
              <Route element={<Layout />}>
                  <Route path="/" element={<Brainstorm />} />
                  <Route path="/tasks" element={<Tasks />} />
                  <Route path="/overview" element={<TestsProjects />} />
                  <Route path="/calendar" element={<CalendarPage />} />
                  <Route path="/chat" element={<Chat />} />
                  <Route path="/cards" element={<CardStudy />} />
                  <Route path="/stats" element={<Stats />} />
              </Route>
              
              {/* Active Session is Standalone but needs Auth */}
              <Route path="/session" element={
                  <AuthWrapper>
                      <ActiveSession />
                  </AuthWrapper>
              } />
              
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            <GlobalSoundScapes />
            <UIOverlay />
          </Router>
        </StudyProvider>
      </AuthProvider>
    </UIProvider>
  );
};

export default App;
