import type { CourseSummaryDto } from '@coursegen/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AuthProvider } from '../../auth/AuthProvider';
import { makeUser, stubApi } from '../../test/fakeApi';
import { CreatorDashboardPage } from './CreatorDashboardPage';

const CATEGORY = { id: '22222222-2222-4222-8222-222222222222', name: 'Science', icon: '🔬' };

function course(n: number, overrides: Partial<CourseSummaryDto> = {}): CourseSummaryDto {
  return {
    id: `00000000-0000-4000-8000-00000000000${n}`,
    title: `Course ${n}`,
    idea: `Idea ${n}`,
    level: 'beginner',
    language: null,
    category: CATEGORY,
    status: 'draft',
    topicCount: 4,
    createdAt: '2026-11-01T10:00:00.000Z',
    publishedAt: null,
    ...overrides,
  };
}

const COURSES = [
  course(1, { title: null, idea: 'Teach me about volcanoes', status: 'draft' }),
  course(2, { status: 'generating' }),
  course(3, { status: 'failed' }),
  course(4, { status: 'ready' }),
  course(5, { status: 'published', publishedAt: '2026-11-02T10:00:00.000Z' }),
];

function renderPage(courses: CourseSummaryDto[] = COURSES, aiAvailable = true, url = '/create') {
  stubApi({
    'GET /api/me': { status: 200, body: makeUser({ role: 'creator' }) },
    'GET /api/creator/courses': { status: 200, body: courses },
    'GET /api/config': { status: 200, body: { aiAvailable } },
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[url]}>
        <AuthProvider>
          <CreatorDashboardPage />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('CreatorDashboardPage', () => {
  it('splits courses into the two tabs with counts', async () => {
    renderPage();
    expect(await screen.findByRole('tab', { name: 'Creation inbox (4)' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'My courses (1)' })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Course|volcanoes/ })).toHaveLength(4);
    expect(screen.queryByText('Course 5')).not.toBeInTheDocument();
  });

  it('shows published courses only under My courses', async () => {
    renderPage(COURSES, true, '/create?tab=courses');
    const row = await screen.findByRole('link', { name: /Course 5/ });
    expect(row).toHaveTextContent('Published');
    expect(row).toHaveTextContent('📢');
    expect(screen.queryByText('Course 4')).not.toBeInTheDocument();
  });

  it('switches tabs and keeps the choice in the URL', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('tab', { name: 'My courses (1)' }));
    expect(screen.getByRole('tab', { name: 'My courses (1)' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Course 5')).toBeInTheDocument();
  });

  it('shows the idea while a draft has no title, with status line and tag', async () => {
    renderPage();
    const row = await screen.findByRole('link', { name: /Teach me about volcanoes/ });
    expect(row).toHaveTextContent('✍️');
    expect(row).toHaveTextContent('Topics drafted');
    expect(row).toHaveTextContent('🔬 Science');
  });

  it('shows a status line per status', async () => {
    renderPage();
    expect(await screen.findByRole('link', { name: /Course 2/ })).toHaveTextContent('Generating content…');
    expect(screen.getByRole('link', { name: /Course 3/ })).toHaveTextContent('Generation failed · retry');
    expect(screen.getByRole('link', { name: /Course 4/ })).toHaveTextContent('Ready to publish');
  });

  it('links rows to the course', async () => {
    renderPage();
    const row = await screen.findByRole('link', { name: /Course 2/ });
    expect(row).toHaveAttribute('href', `/create/courses/${COURSES[1]!.id}`);
  });

  it('links + New course to the wizard when AI is available', async () => {
    renderPage();
    const link = await screen.findByRole('link', { name: '+ New course' });
    expect(link).toHaveAttribute('href', '/create/new');
  });

  it('disables + New course and shows the notice when AI is not available', async () => {
    renderPage(COURSES, false);
    expect(await screen.findByText("AI isn't set up on this server yet.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+ New course' })).toBeDisabled();
    expect(screen.queryByRole('link', { name: '+ New course' })).not.toBeInTheDocument();
  });

  it('shows the empty states', async () => {
    renderPage([]);
    expect(await screen.findByText('No courses in progress. Start one with + New course.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'My courses (0)' }));
    const panel = screen.getByRole('tabpanel');
    expect(within(panel).getByText('Nothing published yet.')).toBeInTheDocument();
  });

  it('shows an error message when the list fails', async () => {
    stubApi({
      'GET /api/me': { status: 200, body: makeUser({ role: 'creator' }) },
      'GET /api/creator/courses': { status: 500, body: { error: { code: 'INTERNAL' } } },
      'GET /api/config': { status: 200, body: { aiAvailable: true } },
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <AuthProvider>
            <CreatorDashboardPage />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.');
  });
});
