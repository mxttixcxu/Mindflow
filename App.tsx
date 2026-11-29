import React, { Suspense, lazy } from 'react';
import { HashRouter as Router, Routes, Route, Navigate, Outlet } from 'react-router-dom';
import Sidebar from './components/Sidebar';
import MobileNavBar from './components/MobileNavBar';
import GlobalTimer from './components/GlobalTimer';
import DynamicTimerIsland from './components/DynamicTimerIsland';
import SettingsModal from './components/SettingsModal';
import SoundScapes from './components/SoundScapes';
import WelcomeToast from './components/WelcomeToast';
import FocusSessionOverlay from './components/FocusSessionOverlay';
import LoadingScreen from './components/LoadingScreen';
import { StudyProvider, useStudy } from './context/StudyContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { UIProvider } from './context/UIContext';
import UIOverlay from './components/UIOverlay';

// Code-split heavy route modules with React.lazy for fast initial & mobile load
const Brainstorm = lazy(() => import('./pages/Brainstorm'));
const Tasks = lazy(() => import('./pages/Tasks'));
const TestsProjects = lazy(() => import('./pages/TestsProjects'));
const CalendarPage = lazy(() => import('./pages/CalendarPage'));
const Chat = lazy(() => import('./pages/Chat'));
const CardStudy = lazy(() => import('./pages/CardStudy'));
const Stats = lazy(() => import('./pages/Stats'));
const ActiveSession = lazy(() => import('./pages/ActiveSession'));
const Login = lazy(() => import('./pages/Login'));

// Layout Component that Persists Sidebar (Desktop), Bottom Nav (Mobile) and Global Components
const Layout = () => {
  const { user, isLoading } = useAuth();
  const { isFocusSessionActive } = useStudy();

  if (isLoading) {
      return <LoadingScreen />;
  }

  if (!user) return <Navigate to="/login" replace />;

  return (
    <div className="flex min-h-[100dvh] w-full max-w-full overflow-x-clip bg-[var(--bg-main)] transition-colors duration-300 relative">
      {/* Frosted iOS status-bar / Dynamic Island safe-area shield so scrolled content never bleeds under the clock */}
      <div className="md:hidden fixed top-0 inset-x-0 h-[env(safe-area-inset-top)] bg-[var(--bg-main)]/95 backdrop-blur-xl z-40 pointer-events-none" />
      <Sidebar isCollapsed={isFocusSessionActive} />
      <main className={`flex-1 min-w-0 w-full transition-all duration-300 relative pt-[env(safe-area-inset-top)] md:pt-0 pb-[calc(5.25rem+env(safe-area-inset-bottom))] md:pb-0 ${isFocusSessionActive ? 'ml-0' : 'ml-0 md:ml-64'}`}>
        <FocusSessionOverlay />
        <Suspense fallback={<LoadingScreen />}>
          <Outlet />
        </Suspense>
        {!isFocusSessionActive && <WelcomeToast />}
        <DynamicTimerIsland />
        <GlobalTimer />
        <SettingsModal />
        <MobileNavBar />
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
            <Suspense fallback={<LoadingScreen />}>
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
            </Suspense>
            <GlobalSoundScapes />
            <UIOverlay />
          </Router>
        </StudyProvider>
      </AuthProvider>
    </UIProvider>
  );
};

export default App;
