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
});

describe('routing', () => {
  it('redirects an unsigned visit to / to the login page', async () => {
    stubApi(signedOut);
    renderAt('/');
    expect(await screen.findByRole('link', { name: /continue with google/i })).toBeInTheDocument();
  });

  it('shows the home placeholder to a signed-in student', async () => {
    stubApi(signedInAs('student'));
    renderAt('/');
    expect(await screen.findByText(/hi, ana/i)).toBeInTheDocument();
  });

  it('redirects a student away from /admin/users to /', async () => {
    stubApi(signedInAs('student'));
    renderAt('/admin/users');
    expect(await screen.findByText(/hi, ana/i)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Users' })).not.toBeInTheDocument();
  });

  it('lets an admin open /admin/users', async () => {
    stubApi(signedInAs('admin'));
    renderAt('/admin/users');
    expect(await screen.findByRole('heading', { name: 'Users' })).toBeInTheDocument();
  });

  it('sends a signed-in user from /login to /', async () => {
    stubApi(signedInAs('creator'));
    renderAt('/login');
    expect(await screen.findByText(/hi, ana/i)).toBeInTheDocument();
  });
});
