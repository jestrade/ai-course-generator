import { useAuth } from '../auth/AuthProvider';

const ROLE_LABEL = { student: 'Student', creator: 'Creator', admin: 'Admin' } as const;

export function ProfilePage() {
  const { user, logout } = useAuth();
  if (!user) return null;

  return (
    <section className="card">
      <h1 style={{ marginTop: 0 }}>Profile</h1>
      <dl style={{ margin: '0 0 16px' }}>
        <dt>Name</dt>
        <dd>{user.name}</dd>
        <dt>Email</dt>
        <dd>{user.email}</dd>
        <dt>Role</dt>
        <dd>{ROLE_LABEL[user.role]}</dd>
      </dl>
      <button type="button" className="btn btn-secondary" onClick={() => void logout()}>
        Sign out
      </button>
    </section>
  );
}
