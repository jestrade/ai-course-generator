import { Link } from 'react-router-dom';
import type { Role } from '@coursegen/shared';
import { useAuth } from '../auth/AuthProvider';

const MESSAGE: Record<Role, string> = {
  student: 'Courses are coming soon.',
  creator: 'Course creation is coming soon.',
  admin: 'Course features are coming soon. You can manage users now.',
};

export function HomePlaceholder() {
  const { user, logout } = useAuth();
  if (!user) return null;

  return (
    <main className="page">
      <div className="card">
        <h1 style={{ marginTop: 0 }}>Hi, {user.name}! 👋</h1>
        <p>{MESSAGE[user.role]}</p>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          {user.role === 'admin' && (
            <Link className="btn" to="/admin/users">
              Manage users
            </Link>
          )}
          <button className="btn btn-secondary" onClick={() => void logout()}>
            Sign out
          </button>
        </div>
      </div>
    </main>
  );
}
