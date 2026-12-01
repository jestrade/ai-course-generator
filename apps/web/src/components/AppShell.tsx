import type { Role } from '@coursegen/shared';
import { useQuery } from '@tanstack/react-query';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { getRewards } from '../api/endpoints';
import { qk } from '../api/queryKeys';
import { useAuth } from '../auth/AuthProvider';
import './AppShell.css';

interface NavItem {
  to: string;
  icon: string;
  label: string;
}

const LEARNER_NAV: NavItem[] = [
  { to: '/learn', icon: '📚', label: 'Catalog' },
  { to: '/learn/achievements', icon: '🏆', label: 'Achievements' },
];
const PROFILE_NAV: NavItem = { to: '/profile', icon: '👤', label: 'Profile' };

function navFor(role: Role): NavItem[] {
  const extra: NavItem[] =
    role === 'creator'
      ? [{ to: '/create', icon: '🛠️', label: 'Creator' }]
      : role === 'admin'
        ? [{ to: '/admin/users', icon: '👥', label: 'Users' }]
        : [];
  return [...LEARNER_NAV, ...extra, PROFILE_NAV];
}

/** Top bar, role navigation (a bottom bar under 600 px) and the page outlet. */
export function AppShell() {
  const { user } = useAuth();
  const rewards = useQuery({ queryKey: qk.rewards, queryFn: getRewards });
  if (!user) return null;

  return (
    <div className="shell">
      <header className="shell__top">
        <Link to="/" className="shell__brand">
          🚀 Learnly
        </Link>
        {rewards.data && (
          <span className="shell__stars" aria-label={`${rewards.data.stars} stars`}>
            ⭐ {rewards.data.stars}
          </span>
        )}
        <Link to="/profile" className="shell__profile" aria-label="Profile">
          👤
        </Link>
        {/* Inside the header: a second row of the sticky top bar on desktop, a fixed bottom bar on mobile. */}
        <nav className="shell__nav" aria-label="Main">
          {navFor(user.role).map((item) => (
            <NavLink key={item.to} to={item.to} end={item.to === '/learn'} className="shell__link">
              <span aria-hidden="true">{item.icon}</span>
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
      </header>
      <main className="shell__main">
        <Outlet />
      </main>
    </div>
  );
}
