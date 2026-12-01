import type { CatalogCourseDto, CategoryDto } from '@coursegen/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { makeUser, stubApi, type FakeRoutes } from '../../test/fakeApi';
import { AuthProvider } from '../../auth/AuthProvider';
import { CatalogPage } from './CatalogPage';

const COOKING: CategoryDto = { id: '00000000-0000-4000-8000-0000000000c1', name: 'Cooking', icon: '🍳' };
const MUSIC: CategoryDto = { id: '00000000-0000-4000-8000-0000000000c2', name: 'Music', icon: '🎵' };

function course(overrides: Partial<CatalogCourseDto> & { id: string; title: string }): CatalogCourseDto {
  return {
    level: 'beginner',
    language: null,
    category: COOKING,
    topicCount: 4,
    publishedAt: '2026-11-01T10:00:00.000Z',
    progress: { completedTopics: 0, topicCount: 4, percent: 0, state: 'new' },
    ...overrides,
  };
}

const NEW = course({ id: '00000000-0000-4000-8000-000000000001', title: 'Pasta basics' });
const STARTED = course({
  id: '00000000-0000-4000-8000-000000000002',
  title: 'Guitar chords',
  category: MUSIC,
  progress: { completedTopics: 1, topicCount: 4, percent: 25, state: 'in_progress' },
});
const DONE = course({
  id: '00000000-0000-4000-8000-000000000003',
  title: 'Bread',
  progress: { completedTopics: 4, topicCount: 4, percent: 100, state: 'completed' },
});

function renderPage(routes: FakeRoutes, initialEntry = '/learn') {
  const api = stubApi({
    'GET /api/me': { status: 200, body: makeUser({ role: 'student' }) },
    'GET /api/categories': { status: 200, body: [COOKING, MUSIC] },
    ...routes,
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <AuthProvider>
          <CatalogPage />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return api;
}

const levels = () => within(screen.getByRole('group', { name: 'Level' }));
const categories = () => within(screen.getByRole('group', { name: 'Category' }));

describe('CatalogPage', () => {
  it('renders a card per course with its state line', async () => {
    renderPage({ 'GET /api/learn/courses': { status: 200, body: [NEW, STARTED, DONE] } });
    expect(await screen.findByRole('heading', { name: 'Courses' })).toBeInTheDocument();
    expect(await screen.findByText('New · 4 topics')).toBeInTheDocument();
    expect(screen.getByText('In progress')).toBeInTheDocument();
    expect(screen.getByText('✅ Completed')).toBeInTheDocument();
    expect(screen.getAllByRole('progressbar')).toHaveLength(3);
  });

  it('shows a language badge per course and none for null', async () => {
    const ES = course({ id: '00000000-0000-4000-8000-000000000011', title: 'Cocina', language: 'es' });
    const EN = course({ id: '00000000-0000-4000-8000-000000000012', title: 'Cooking', language: 'en' });
    renderPage({ 'GET /api/learn/courses': { status: 200, body: [ES, EN, NEW] } });
    expect(await screen.findByLabelText('Content in Spanish')).toHaveTextContent('ES');
    expect(screen.getByLabelText('Content in English')).toHaveTextContent('EN');
    expect(screen.getAllByText(/^(EN|ES)$/)).toHaveLength(2);
  });

  it('requests the beginner level and marks the chip pressed', async () => {
    const { calls } = renderPage({
      'GET /api/learn/courses': { status: 200, body: [NEW, STARTED] },
      'GET /api/learn/courses?level=beginner': { status: 200, body: [NEW] },
    });
    await screen.findByText('Guitar chords');
    await userEvent.click(levels().getByRole('button', { name: '🌱 Beginner' }));
    await waitFor(() => expect(screen.queryByText('Guitar chords')).not.toBeInTheDocument());
    expect(calls.some((c) => c.key === 'GET /api/learn/courses?level=beginner')).toBe(true);
    expect(levels().getByRole('button', { name: '🌱 Beginner' })).toHaveAttribute('aria-pressed', 'true');
    expect(levels().getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('combines level and category, and All clears one filter', async () => {
    const { calls } = renderPage({
      'GET /api/learn/courses': { status: 200, body: [NEW, STARTED] },
      'GET /api/learn/courses?level=beginner': { status: 200, body: [NEW] },
      [`GET /api/learn/courses?level=beginner&categoryId=${COOKING.id}`]: { status: 200, body: [NEW] },
      [`GET /api/learn/courses?categoryId=${COOKING.id}`]: { status: 200, body: [NEW, DONE] },
    });
    await screen.findByText('Guitar chords');
    await userEvent.click(levels().getByRole('button', { name: '🌱 Beginner' }));
    await userEvent.click(await categories().findByRole('button', { name: '🍳 Cooking' }));
    await waitFor(() =>
      expect(calls.some((c) => c.key === `GET /api/learn/courses?level=beginner&categoryId=${COOKING.id}`)).toBe(true),
    );
    await userEvent.click(levels().getByRole('button', { name: 'All' }));
    expect(await screen.findByText('Bread')).toBeInTheDocument();
    expect(calls.some((c) => c.key === `GET /api/learn/courses?categoryId=${COOKING.id}`)).toBe(true);
    expect(categories().getByRole('button', { name: '🍳 Cooking' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('reads the filters from the URL', async () => {
    const { calls } = renderPage(
      { 'GET /api/learn/courses?level=advanced': { status: 200, body: [NEW] } },
      '/learn?level=advanced',
    );
    await screen.findByText('Pasta basics');
    expect(calls.some((c) => c.key === 'GET /api/learn/courses?level=advanced')).toBe(true);
    expect(levels().getByRole('button', { name: '🌳 Advanced' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows a title with markup literally', async () => {
    renderPage({
      'GET /api/learn/courses': { status: 200, body: [course({ id: NEW.id, title: '<b>Bold</b>' })] },
    });
    expect(await screen.findByText('<b>Bold</b>')).toBeInTheDocument();
  });

  it('shows the empty message for no courses', async () => {
    renderPage({ 'GET /api/learn/courses': { status: 200, body: [] } });
    expect(await screen.findByText('No courses match these filters yet.')).toBeInTheDocument();
  });

  it('links a card to the course page', async () => {
    renderPage({ 'GET /api/learn/courses': { status: 200, body: [NEW] } });
    const link = await screen.findByRole('link', { name: /Pasta basics/ });
    expect(link).toHaveAttribute('href', `/learn/courses/${NEW.id}`);
  });

  it('shows an error message when the catalog fails', async () => {
    renderPage({ 'GET /api/learn/courses': { status: 500, body: { error: 'x' } } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.');
  });
});
