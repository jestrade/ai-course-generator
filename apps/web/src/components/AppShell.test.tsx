import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AuthProvider } from '../auth/AuthProvider';
import { makeUser, stubApi } from '../test/fakeApi';
import { AppShell } from './AppShell';

const REWARDS = { stars: 6, completedCourses: 1, badges: [], nextBadge: null };

function renderShell(role: 'student' | 'creator' | 'admin') {
  stubApi({
    'GET /api/me': { status: 200, body: makeUser({ role }) },
    'GET /api/me/rewards': { status: 200, body: REWARDS },
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/learn']}>
        <AuthProvider>
          <Routes>
            <Route element={<AppShell />}>
              <Route path="/learn" element={<h1>Courses</h1>} />
            </Route>
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('AppShell', () => {
  it('shows the star counter from the rewards call and the page outlet', async () => {
    renderShell('student');
    expect(await screen.findByText('⭐ 6')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Courses' })).toBeInTheDocument();
  });

  it('shows Catalog, Achievements and Profile to a student', async () => {
    renderShell('student');
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(nav).toHaveTextContent('Catalog');
    expect(nav).toHaveTextContent('Achievements');
    expect(nav).toHaveTextContent('Profile');
    expect(nav).not.toHaveTextContent('Creator');
    expect(nav).not.toHaveTextContent('Users');
  });

  it('adds Creator for creators only', async () => {
    renderShell('creator');
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(nav).toHaveTextContent('Creator');
    expect(nav).not.toHaveTextContent('Users');
  });

  it('adds Users for admins only', async () => {
    renderShell('admin');
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(nav).toHaveTextContent('Users');
    expect(nav).not.toHaveTextContent('Creator');
  });
});
