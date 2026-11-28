import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { App } from './App';
import { AuthProvider } from './auth/AuthProvider';
import { makeUser, stubApi } from './test/fakeApi';

const renderAt = (url: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[url]}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );

const signedOut = { 'GET /api/me': { status: 401, body: { code: 'UNAUTHENTICATED' } } };
const signedInAs = (role: 'student' | 'creator' | 'admin') => ({
  'GET /api/me': { status: 200, body: makeUser({ role }) },
  'GET /api/me/rewards': {
    status: 200,
    body: { stars: 0, completedCourses: 0, badges: [], nextBadge: null },
  },
  'GET /api/admin/users': { status: 200, body: [] },
});

describe('routing', () => {
  it('redirects an unsigned visit to / to the login page', async () => {
    stubApi(signedOut);
    renderAt('/');
    expect(await screen.findByRole('link', { name: /continue with google/i })).toBeInTheDocument();
  });

  it('sends a student from / to /learn', async () => {
    stubApi(signedInAs('student'));
    renderAt('/');
    expect(await screen.findByRole('heading', { name: 'Courses' })).toBeInTheDocument();
  });

  it('sends a creator from / to /create', async () => {
    stubApi(signedInAs('creator'));
    renderAt('/');
    expect(await screen.findByRole('heading', { name: 'My workspace' })).toBeInTheDocument();
  });

  it('sends an admin from / to /admin/users', async () => {
    stubApi(signedInAs('admin'));
    renderAt('/');
    expect(await screen.findByRole('heading', { name: 'Users' })).toBeInTheDocument();
  });

  it('sends a student from /create to /learn', async () => {
    stubApi(signedInAs('student'));
    renderAt('/create');
    expect(await screen.findByRole('heading', { name: 'Courses' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'My workspace' })).not.toBeInTheDocument();
  });

  it('sends a student from /admin/users to /learn', async () => {
    stubApi(signedInAs('student'));
    renderAt('/admin/users');
    expect(await screen.findByRole('heading', { name: 'Courses' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Users' })).not.toBeInTheDocument();
  });

  it('lets any role open /learn', async () => {
    stubApi(signedInAs('admin'));
    renderAt('/learn');
    expect(await screen.findByRole('heading', { name: 'Courses' })).toBeInTheDocument();
  });

  it('sends a signed-in user from /login to their home', async () => {
    stubApi(signedInAs('creator'));
    renderAt('/login');
    expect(await screen.findByRole('heading', { name: 'My workspace' })).toBeInTheDocument();
  });
});
