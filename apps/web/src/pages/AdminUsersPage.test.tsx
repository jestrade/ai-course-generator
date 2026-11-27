import type { UserDto } from '@coursegen/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AuthProvider } from '../auth/AuthProvider';
import { makeUser, stubApi, type FakeRoutes } from '../test/fakeApi';
import { AdminUsersPage } from './AdminUsersPage';

const ADMIN = makeUser({ id: '00000000-0000-4000-8000-0000000000aa', name: 'Root Admin', email: 'root@x.com', role: 'admin' });
const ZELDA = makeUser({ id: '00000000-0000-4000-8000-0000000000bb', name: 'Zelda', email: 'zelda@x.com', role: 'student' });
const LUIS = makeUser({ id: '00000000-0000-4000-8000-0000000000cc', name: 'Luis', email: 'luis@x.com', role: 'creator' });

function renderPage(routes: FakeRoutes) {
  const api = stubApi({ 'GET /api/me': { status: 200, body: ADMIN }, ...routes });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <AuthProvider>
          <AdminUsersPage />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return api;
}

const row = (name: string) => screen.getByRole('listitem', { name });

describe('AdminUsersPage', () => {
  it('renders a row per user with name and email', async () => {
    renderPage({ 'GET /api/admin/users': { status: 200, body: [ADMIN, ZELDA, LUIS] } });
    expect(await screen.findByRole('heading', { name: 'Users' })).toBeInTheDocument();
    expect(await screen.findAllByRole('listitem')).toHaveLength(3);
    expect(within(row('Zelda')).getByText('zelda@x.com')).toBeInTheDocument();
  });

  it('requests only creators when the Creators chip is clicked', async () => {
    const { calls } = renderPage({
      'GET /api/admin/users': { status: 200, body: [ADMIN, ZELDA, LUIS] },
      'GET /api/admin/users?role=creator': { status: 200, body: [LUIS] },
    });
    await screen.findByText('Zelda');
    await userEvent.click(screen.getByRole('button', { name: 'Creators' }));
    await waitFor(() => expect(screen.queryByText('Zelda')).not.toBeInTheDocument());
    expect(screen.getByText('Luis')).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'GET /api/admin/users?role=creator')).toBe(true);
    expect(screen.getByRole('button', { name: 'Creators' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('sends the search text as q after a short pause', async () => {
    const { calls } = renderPage({
      'GET /api/admin/users': { status: 200, body: [ADMIN, ZELDA] },
      'GET /api/admin/users?q=zel': { status: 200, body: [ZELDA] },
    });
    await screen.findByText('Zelda');
    await userEvent.type(screen.getByRole('searchbox', { name: /search by name or email/i }), 'zel');
    await waitFor(() => expect(screen.queryByText('Root Admin')).not.toBeInTheDocument());
    expect(calls.filter((c) => c.key.includes('q=')).map((c) => c.key)).toEqual([
      'GET /api/admin/users?q=zel',
    ]);
  });

  it('changes a role through PATCH and shows the new value', async () => {
    let zelda: UserDto = ZELDA;
    const { calls } = renderPage({
      'GET /api/admin/users': () => ({ status: 200, body: [ADMIN, zelda] }),
      [`PATCH /api/admin/users/${ZELDA.id}`]: (init) => {
        zelda = { ...zelda, ...JSON.parse(String(init?.body)) };
        return { status: 200, body: zelda };
      },
    });
    await screen.findByText('Zelda');
    await userEvent.selectOptions(within(row('Zelda')).getByLabelText('Role'), 'creator');

    await waitFor(() => expect(within(row('Zelda')).getByLabelText('Role')).toHaveValue('creator'));
    const patch = calls.find((c) => c.key.startsWith('PATCH'));
    expect(JSON.parse(String(patch?.init?.body))).toEqual({ role: 'creator' });
  });

  it('turns an account off with the toggle', async () => {
    const { calls } = renderPage({
      'GET /api/admin/users': { status: 200, body: [ADMIN, ZELDA] },
      [`PATCH /api/admin/users/${ZELDA.id}`]: { status: 200, body: { ...ZELDA, active: false } },
    });
    await screen.findByText('Zelda');
    await userEvent.click(within(row('Zelda')).getByRole('switch', { name: /enabled/i }));
    await waitFor(() => expect(calls.some((c) => c.key.startsWith('PATCH'))).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.key.startsWith('PATCH'))?.init?.body))).toEqual({ active: false });
  });

  it('reverts the control and shows an error when the update fails with 409', async () => {
    renderPage({
      'GET /api/admin/users': { status: 200, body: [ADMIN, ZELDA] },
      [`PATCH /api/admin/users/${ZELDA.id}`]: { status: 409, body: { code: 'SELF_CHANGE' } },
    });
    await screen.findByText('Zelda');
    await userEvent.selectOptions(within(row('Zelda')).getByLabelText('Role'), 'admin');

    expect(await within(row('Zelda')).findByRole('alert')).toHaveTextContent(/could not update/i);
    expect(within(row('Zelda')).getByLabelText('Role')).toHaveValue('student');
  });

  it('disables the signed-in admin\'s own controls', async () => {
    renderPage({ 'GET /api/admin/users': { status: 200, body: [ADMIN, ZELDA] } });
    await screen.findByText('Zelda');
    expect(within(row('Root Admin')).getByLabelText('Role')).toBeDisabled();
    expect(within(row('Root Admin')).getByRole('switch')).toBeDisabled();
    expect(within(row('Zelda')).getByLabelText('Role')).toBeEnabled();
  });

  it('shows "No users found" for an empty list', async () => {
    renderPage({ 'GET /api/admin/users': { status: 200, body: [] } });
    expect(await screen.findByText('No users found')).toBeInTheDocument();
  });

  it('shows an error when the list cannot be loaded', async () => {
    renderPage({ 'GET /api/admin/users': { status: 500, body: {} } });
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not load users/i);
  });
});
