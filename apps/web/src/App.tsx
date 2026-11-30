import type { Role } from '@coursegen/shared';
import type { ReactNode } from 'react';
import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth/AuthProvider';
import { AppShell } from './components/AppShell';
import { AdminUsersPage } from './pages/AdminUsersPage';
import { LoginPage } from './pages/LoginPage';
import { CreatorCoursePage } from './pages/create/CreatorCoursePage';
import { CreatorDashboardPage } from './pages/create/CreatorDashboardPage';
import { NewCoursePage } from './pages/create/NewCoursePage';
import { AchievementsPage } from './pages/learn/AchievementsPage';
import { CatalogPage } from './pages/learn/CatalogPage';
import { CelebrationPage } from './pages/learn/CelebrationPage';
import { CoursePage } from './pages/learn/CoursePage';
import { QuizPage } from './pages/learn/QuizPage';
import { TopicReaderPage } from './pages/learn/TopicReaderPage';
import { ProfilePage } from './pages/ProfilePage';

const HOME: Record<Role, string> = {
  student: '/learn',
  creator: '/create',
  admin: '/admin/users',
};

function RequireAuth({ roles, children }: { roles?: Role[]; children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <p className="page">Loading…</p>;
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/learn" replace />;
  return children;
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <p className="page">Loading…</p>;
  if (user) return <Navigate to="/" replace />;
  return children;
}

function RoleHome() {
  const { user } = useAuth();
  return <Navigate to={user ? HOME[user.role] : '/login'} replace />;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<PublicOnly><LoginPage /></PublicOnly>} />
      <Route
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route path="/" element={<RoleHome />} />
        <Route path="/learn" element={<CatalogPage />} />
        <Route path="/learn/courses/:id" element={<CoursePage />} />
        <Route path="/learn/courses/:id/celebrate" element={<CelebrationPage />} />
        <Route path="/learn/topics/:id" element={<TopicReaderPage />} />
        <Route path="/learn/topics/:id/quiz" element={<QuizPage />} />
        <Route path="/learn/achievements" element={<AchievementsPage />} />
        <Route element={<RequireAuth roles={['creator']}><Outlet /></RequireAuth>}>
          <Route path="/create" element={<CreatorDashboardPage />} />
          <Route path="/create/new" element={<NewCoursePage />} />
          <Route path="/create/courses/:id" element={<CreatorCoursePage />} />
        </Route>
        <Route
          path="/admin/users"
          element={
            <RequireAuth roles={['admin']}>
              <AdminUsersPage />
            </RequireAuth>
          }
        />
        <Route path="/profile" element={<ProfilePage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
