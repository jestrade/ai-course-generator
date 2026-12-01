import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { App } from './App';
import { ApiProvider } from './api/ApiProvider';
import { AuthProvider } from './auth/AuthProvider';
import { makeUser, stubApi } from './test/fakeApi';

const renderAt = (url: string) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <AuthProvider>
        <ApiProvider>
          <App />
        </ApiProvider>
      </AuthProvider>
    </MemoryRouter>,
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

  it('shows the login screen when a request answers 401 after sign-in', async () => {
    stubApi({
      ...signedInAs('student'),
      'GET /api/learn/courses': { status: 401, body: { code: 'UNAUTHENTICATED' } },
    });
    renderAt('/learn');
    expect(await screen.findByRole('link', { name: /continue with google/i })).toBeInTheDocument();
  });

  it('stops polling a generating course once the session is lost', async () => {
    const courseKey = 'GET /api/courses/00000000-0000-4000-8000-000000000001';
    let answered = 0;
    const { calls } = stubApi({
      ...signedInAs('creator'),
      [courseKey]: () => {
        answered += 1;
        if (answered > 1) return { status: 401, body: { code: 'UNAUTHENTICATED' } };
        return {
          status: 200,
          body: {
            id: '00000000-0000-4000-8000-000000000001',
            title: 'Volcanoes 101',
            idea: 'Teach me about volcanoes',
            level: 'beginner',
            language: null,
            category: { id: '00000000-0000-4000-8000-0000000000c1', name: 'Science', icon: '🔬' },
            status: 'generating',
            topicCount: 3,
            createdAt: '2026-11-01T10:00:00.000Z',
            publishedAt: null,
            draftTopics: [],
            messages: [],
            topics: [],
            updating: false,
            retriesLeft: 3,
            error: null,
          },
        };
      },
    });
    renderAt('/create/courses/00000000-0000-4000-8000-000000000001');
    expect(await screen.findByRole('link', { name: /continue with google/i }, { timeout: 4000 })).toBeInTheDocument();
    const seen = calls.filter((call) => call.key === courseKey).length;
    await new Promise((resolve) => setTimeout(resolve, 2300));
    expect(calls.filter((call) => call.key === courseKey)).toHaveLength(seen);
  }, 12000);
});
