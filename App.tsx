import React, { Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, Outlet } from 'react-router-dom';
import Sidebar from './components/Sidebar';
import MobileNavBar from './components/MobileNavBar';
import GlobalTimer from './components/GlobalTimer';
import DynamicTimerIsland from './components/DynamicTimerIsland';
import SettingsModal from './components/SettingsModal';
import SoundScapes from './components/SoundScapes';
import WelcomeToast from './components/WelcomeToast';
import FocusSessionOverlay from './components/FocusSessionOverlay';
import LoadingScreen from './components/LoadingScreen';
import ServerWakeBanner from './components/ServerWakeBanner';
import CommandPalette from './components/CommandPalette';
import ShortcutsModal from './components/ShortcutsModal';
import { StudyProvider, useStudy } from './context/StudyContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { UIProvider } from './context/UIContext';
import UIOverlay from './components/UIOverlay';

// Code-split heavy route modules with React.lazy for fast initial & mobile load
const CommandCenter = lazy(() => import('./pages/CommandCenter'));
const Brainstorm = lazy(() => import('./pages/Brainstorm'));
const Tasks = lazy(() => import('./pages/Tasks'));
const TestsProjects = lazy(() => import('./pages/TestsProjects'));
const CalendarPage = lazy(() => import('./pages/CalendarPage'));
const KnowledgeVault = lazy(() => import('./pages/KnowledgeVault'));
const Chat = lazy(() => import('./pages/Chat'));
const CardStudy = lazy(() => import('./pages/CardStudy'));
const Stats = lazy(() => import('./pages/Stats'));
const ActiveSession = lazy(() => import('./pages/ActiveSession'));
const Login = lazy(() => import('./pages/Login'));

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class RouteErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Errore imprevisto nel caricamento della pagina.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('[MindFlow ErrorBoundary]', error);
  }

  render() {
    if (this.state.hasError) {
      const isChunkError = /dynamically imported module|Loading chunk|Failed to fetch/i.test(this.state.message);
      return (
        <div className="min-h-[60dvh] flex items-center justify-center p-6 text-center">
          <div className="max-w-md w-full bg-[var(--bg-card)] border border-[var(--border)] rounded-2xl p-6 shadow-xl space-y-4">
            <div className="text-2xl">⚠️</div>
            <h2 className="text-base font-bold text-[var(--text-main)]">
              {isChunkError
                ? 'Connessione interrotta o aggiornamento disponibile'
                : 'Qualcosa è andato storto'}
            </h2>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              {isChunkError
                ? 'Non è stato possibile caricare questa sezione offline o dopo un aggiornamento dell’app. Ricarica per ripristinare.'
                : this.state.message}
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="px-4 py-2 rounded-xl bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] border border-[var(--border)] text-xs font-bold text-[var(--text-main)] transition-colors"
              >
                Riprova
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold transition-colors"
              >
                Ricarica MindFlow
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// Layout Component that Persists Sidebar (Desktop), Bottom Nav (Mobile) and Global Components
const Layout = () => {
  const { user, isLoading } = useAuth();
  const { isFocusSessionActive } = useStudy();

  if (isLoading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;

  return (
    <div className="flex min-h-[100dvh] w-full max-w-full overflow-x-clip bg-[var(--bg-main)] transition-colors duration-300 relative">
      {/* Frosted iOS status-bar / Dynamic Island safe-area shield */}
      <div className="md:hidden fixed top-0 inset-x-0 h-[env(safe-area-inset-top)] bg-[var(--bg-main)]/95 backdrop-blur-xl z-40 pointer-events-none" />
      <Sidebar isCollapsed={isFocusSessionActive} />
      <main className={`flex-1 min-w-0 w-full transition-all duration-300 relative pt-[env(safe-area-inset-top)] md:pt-0 pb-[calc(5.25rem+env(safe-area-inset-bottom))] md:pb-0 ${isFocusSessionActive ? 'ml-0' : 'ml-0 md:ml-64'}`}>
        <FocusSessionOverlay />
        <RouteErrorBoundary>
          <Suspense fallback={<LoadingScreen />}>
            <Outlet />
          </Suspense>
        </RouteErrorBoundary>
        <DynamicTimerIsland />
        <GlobalTimer />
        <SettingsModal />
        <MobileNavBar />
      </main>
    </div>
  );
};

// Mount SoundScapes, CommandPalette, ShortcutsModal, and WelcomeToast once globally when authenticated
const GlobalAuthenticatedChrome = () => {
  const { user } = useAuth();
  const { isFocusSessionActive } = useStudy();
  if (!user) return null;
  return (
    <>
      {!isFocusSessionActive && <WelcomeToast />}
      <CommandPalette />
      <ShortcutsModal />
      <SoundScapes />
    </>
  );
};

const AuthRoute = ({ children }: { children?: React.ReactNode }) => {
  const { user, isLoading } = useAuth();
  if (isLoading) return <LoadingScreen />;
  return user ? <Navigate to="/" replace /> : <>{children}</>;
};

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
            <ServerWakeBanner />
            <RouteErrorBoundary>
              <Suspense fallback={<LoadingScreen />}>
                <Routes>
                  <Route path="/login" element={<AuthRoute><Login /></AuthRoute>} />

                  {/* Main Application Routes wrapped in Persistent Layout */}
                  <Route element={<Layout />}>
                    <Route path="/" element={<CommandCenter />} />
                    <Route path="/brainstorm" element={<Brainstorm />} />
                    <Route path="/tasks" element={<Tasks />} />
                    <Route path="/overview" element={<TestsProjects />} />
                    <Route path="/calendar" element={<CalendarPage />} />
                    <Route path="/vault" element={<KnowledgeVault />} />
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
            </RouteErrorBoundary>
            <GlobalAuthenticatedChrome />
            <UIOverlay />
          </Router>
        </StudyProvider>
      </AuthProvider>
    </UIProvider>
  );
};

export default App;
