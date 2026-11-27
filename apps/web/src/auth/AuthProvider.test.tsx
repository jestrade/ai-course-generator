import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { makeUser, stubApi } from '../test/fakeApi';
import { AuthProvider, useAuth } from './AuthProvider';

function Probe() {
  const { user, loading, logout } = useAuth();
  if (loading) return <p>loading</p>;
  return (
    <div>
      <p>{user ? `signed in as ${user.email}` : 'signed out'}</p>
      <button onClick={() => void logout()}>logout</button>
    </div>
  );
}

const renderProbe = () =>
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );

describe('AuthProvider', () => {
  it('shows loading first, then no user after a 401', async () => {
    stubApi({ 'GET /api/me': { status: 401, body: { code: 'UNAUTHENTICATED' } } });
    renderProbe();
    expect(screen.getByText('loading')).toBeInTheDocument();
    expect(await screen.findByText('signed out')).toBeInTheDocument();
  });

  it('exposes the user after a 200', async () => {
    stubApi({ 'GET /api/me': { status: 200, body: makeUser() } });
    renderProbe();
    expect(await screen.findByText('signed in as ana@example.com')).toBeInTheDocument();
  });

  it('calls /api/me only once', async () => {
    const { calls } = stubApi({ 'GET /api/me': { status: 200, body: makeUser() } });
    renderProbe();
    await screen.findByText(/signed in/);
    expect(calls.filter((c) => c.key === 'GET /api/me')).toHaveLength(1);
  });

  it('clears the user after logout', async () => {
    const { calls } = stubApi({
      'GET /api/me': { status: 200, body: makeUser() },
      'POST /auth/logout': { status: 204 },
    });
    renderProbe();
    await userEvent.click(await screen.findByText('logout'));
    await waitFor(() => expect(screen.getByText('signed out')).toBeInTheDocument());
    expect(calls.some((c) => c.key === 'POST /auth/logout')).toBe(true);
  });
});
