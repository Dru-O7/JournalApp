import { Navigate, NavLink, Route, Routes } from 'react-router-dom';
import { useSession } from './session';
import { LoginPage, RecoverPage, SignupPage } from './pages/AuthPages';
import { UnlockPage } from './pages/UnlockPage';
import { JournalPage } from './pages/JournalPage';
import { TodayPage } from './pages/TodayPage';
import { BookIcon, ChartIcon, ExitIcon, GearIcon, PenIcon, ShieldIcon } from './components/Icons';
import { SettingsPage } from './pages/SettingsPage';
import { InsightsPage } from './pages/InsightsPage';
import { AdminPage } from './pages/AdminPage';
import { LockIcon } from './components/ui';
import { ConfirmDialogHost } from './components/ConfirmDialog';
import { ReauthDialog } from './components/ReauthDialog';
import { RecoveryCodeDialog } from './components/RecoveryCodeDialog';
import { confirmDiscard } from './unsaved';

export default function App() {
  const { status, me, logout, expired } = useSession();

  if (status === 'loading') return <div className="center">Loading…</div>;

  if (status === 'signed-out') {
    return (
      <Routes>
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/recover" element={<RecoverPage />} />
        <Route path="*" element={<LoginPage />} />
      </Routes>
    );
  }

  if (status === 'locked') return <UnlockPage />;

  const isAdmin = me?.roles.includes('ADMIN') ?? false;
  return (
    <div className="shell">
      <nav className="rail" aria-label="Main">
        <span className="rail-mark" aria-hidden>
          <LockIcon />
        </span>
        <NavLink to="/" end>
          <PenIcon />
          Today
        </NavLink>
        <NavLink to="/journal">
          <BookIcon />
          Journal
        </NavLink>
        <NavLink to="/insights">
          <ChartIcon />
          Insights
        </NavLink>
        {isAdmin && (
          <NavLink to="/admin">
            <ShieldIcon />
            Admin
          </NavLink>
        )}
        <NavLink to="/settings" className="rail-bottom">
          <GearIcon />
          Settings
        </NavLink>
        <button type="button" onClick={async () => (await confirmDiscard()) && logout()}>
          <ExitIcon />
          Sign out
        </button>
      </nav>
      <main className="main">
        <Routes>
          <Route path="/" element={<TodayPage />} />
          <Route path="/journal" element={<JournalPage />} />
          <Route path="/insights" element={<InsightsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/admin" element={isAdmin ? <AdminPage /> : <Navigate to="/" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <ConfirmDialogHost />
      <RecoveryCodeDialog />
      {expired && <ReauthDialog />}
    </div>
  );
}
