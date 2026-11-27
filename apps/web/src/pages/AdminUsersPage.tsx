import { userDtoSchema, type Role } from '@coursegen/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import { apiFetch } from '../api/client';
import { useAuth } from '../auth/AuthProvider';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import './AdminUsersPage.css';
import { UserRow } from './UserRow';

type RoleFilter = Role | 'all';

const FILTERS: { value: RoleFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'student', label: 'Students' },
  { value: 'creator', label: 'Creators' },
  { value: 'admin', label: 'Admins' },
];

function usersPath(role: RoleFilter, q: string): string {
  const params = new URLSearchParams();
  if (role !== 'all') params.set('role', role);
  if (q) params.set('q', q);
  const query = params.toString();
  return `/api/admin/users${query ? `?${query}` : ''}`;
}

export function AdminUsersPage() {
  const { user: me } = useAuth();
  const [role, setRole] = useState<RoleFilter>('all');
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search.trim(), 300);

  const users = useQuery({
    queryKey: ['admin-users', { role, q }],
    queryFn: () => apiFetch(usersPath(role, q), z.array(userDtoSchema)),
    placeholderData: keepPreviousData,
  });

  return (
    <main className="page admin-users">
      <Link to="/" className="admin-users__back">
        ← Home
      </Link>
      <h1>Users</h1>

      <input
        type="search"
        className="admin-users__search"
        aria-label="Search by name or email"
        placeholder="🔍 Search by name or email"
        value={search}
        maxLength={100}
        onChange={(event) => setSearch(event.target.value)}
      />

      <div className="admin-users__chips">
        {FILTERS.map((filter) => (
          <button
            key={filter.value}
            type="button"
            className={`chip${role === filter.value ? ' chip--on' : ''}`}
            aria-pressed={role === filter.value}
            onClick={() => setRole(filter.value)}
          >
            {filter.label}
          </button>
        ))}
      </div>

      {users.isLoading && <p>Loading users…</p>}
      {users.isError && (
        <p role="alert" className="alert">
          Could not load users. Please try again.
        </p>
      )}
      {users.data && users.data.length === 0 && <p>No users found</p>}
      {users.data && users.data.length > 0 && (
        <ul className="admin-users__list">
          {users.data.map((user) => (
            <UserRow key={user.id} user={user} isSelf={user.id === me?.id} />
          ))}
        </ul>
      )}
    </main>
  );
}
