import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AuthProvider } from '../auth/AuthProvider';
import { makeUser, stubApi } from '../test/fakeApi';
import { ProfilePage } from './ProfilePage';

describe('ProfilePage', () => {
  it('shows the account and signs out', async () => {
    const { calls } = stubApi({
      'GET /api/me': { status: 200, body: makeUser({ role: 'creator' }) },
      'POST /auth/logout': { status: 204 },
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <AuthProvider>
            <ProfilePage />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText('ana@example.com')).toBeInTheDocument();
    expect(screen.getByText('Ana')).toBeInTheDocument();
    expect(screen.getByText('Creator')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /auth/logout')).toBe(true));
  });
});
