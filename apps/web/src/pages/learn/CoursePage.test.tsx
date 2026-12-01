import type { LearnerCourseDto, LearnerTopicSummaryDto } from '@coursegen/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { makeUser, stubApi } from '../../test/fakeApi';
import { AuthProvider } from '../../auth/AuthProvider';
import { CoursePage } from './CoursePage';

const COURSE_ID = '00000000-0000-4000-8000-000000000001';
const T1 = '00000000-0000-4000-8000-0000000000a1';
const T2 = '00000000-0000-4000-8000-0000000000a2';
const T3 = '00000000-0000-4000-8000-0000000000a3';

function topic(overrides: Partial<LearnerTopicSummaryDto> & { id: string; position: number; title: string }) {
  return {
    summary: 'A summary',
    sectionCount: 3,
    lastSectionIndex: null,
    percent: 0,
    completed: false,
    locked: false,
    hasQuiz: false,
    quizBestScore: null,
    ...overrides,
  } satisfies LearnerTopicSummaryDto;
}

function course(overrides: Partial<LearnerCourseDto> = {}): LearnerCourseDto {
  return {
    id: COURSE_ID,
    title: 'Pasta basics',
    level: 'beginner',
    language: null,
    category: { id: '00000000-0000-4000-8000-0000000000c1', name: 'Design', icon: '🎨' },
    topicCount: 3,
    publishedAt: '2026-11-01T10:00:00.000Z',
    progress: { completedTopics: 1, topicCount: 3, percent: 33, state: 'in_progress' },
    topics: [
      topic({ id: T1, position: 1, title: 'Boiling water', completed: true, percent: 100, lastSectionIndex: 2 }),
      topic({ id: T2, position: 2, title: 'Making sauce', lastSectionIndex: 1, percent: 40 }),
      topic({ id: T3, position: 3, title: 'Plating', locked: true }),
    ],
    ...overrides,
  };
}

function renderPage(response: { status: number; body: unknown }) {
  stubApi({
    'GET /api/me': { status: 200, body: makeUser({ role: 'student' }) },
    [`GET /api/learn/courses/${COURSE_ID}`]: response,
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/learn/courses/${COURSE_ID}`]}>
        <AuthProvider>
          <Routes>
            <Route path="/learn/courses/:id" element={<CoursePage />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('CoursePage', () => {
  it('shows the language badge, or none when language is null', async () => {
    renderPage({ status: 200, body: course({ language: 'es' }) });
    expect(await screen.findByLabelText('Content in Spanish')).toHaveTextContent('ES');
  });

  it('shows no language badge for a course without a language', async () => {
    renderPage({ status: 200, body: course() });
    await screen.findByRole('heading', { name: 'Pasta basics' });
    expect(screen.queryByText('EN')).not.toBeInTheDocument();
    expect(screen.queryByText('ES')).not.toBeInTheDocument();
  });

  it('shows the header, overall progress and the reward banner', async () => {
    renderPage({ status: 200, body: course() });
    expect(await screen.findByRole('heading', { name: 'Pasta basics' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '← Catalog' })).toHaveAttribute('href', '/learn');
    expect(screen.getByText('Design', { exact: false }).closest('p')).toHaveTextContent('🌱 Beginner · Design · 3 topics');
    expect(screen.getByRole('progressbar', { name: 'Course progress' })).toHaveAttribute('aria-valuenow', '33');
    expect(screen.getByText('33%')).toBeInTheDocument();
    expect(screen.getByText('🏆 Finish this course to earn +3 stars')).toBeInTheDocument();
  });

  it('highlights the next topic, marks done topics and locks the rest', async () => {
    renderPage({ status: 200, body: course() });
    await screen.findByRole('heading', { name: 'Pasta basics' });

    expect(screen.getByText('Done')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Boiling water/ })).toHaveAttribute('href', `/learn/topics/${T1}`);

    expect(screen.getByRole('link', { name: /Continue/ })).toHaveAttribute('href', `/learn/topics/${T2}`);

    expect(screen.getByText('🔒')).toBeInTheDocument();
    expect(screen.getByText('Plating')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Plating/ })).not.toBeInTheDocument();
  });

  it('offers Start for a topic that was never opened', async () => {
    renderPage({
      status: 200,
      body: course({
        topics: [
          topic({ id: T1, position: 1, title: 'Boiling water' }),
          topic({ id: T2, position: 2, title: 'Making sauce', locked: true }),
        ],
      }),
    });
    expect(await screen.findByRole('link', { name: /Start/ })).toHaveAttribute('href', `/learn/topics/${T1}`);
  });

  it('shows the completed banner for a completed course', async () => {
    renderPage({
      status: 200,
      body: course({
        progress: { completedTopics: 3, topicCount: 3, percent: 100, state: 'completed' },
        topics: [
          topic({ id: T1, position: 1, title: 'Boiling water', completed: true, percent: 100 }),
          topic({ id: T2, position: 2, title: 'Making sauce', completed: true, percent: 100 }),
          topic({ id: T3, position: 3, title: 'Plating', completed: true, percent: 100 }),
        ],
      }),
    });
    expect(await screen.findByText('✅ You completed this course')).toBeInTheDocument();
    expect(screen.queryByText(/Finish this course/)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Continue/ })).not.toBeInTheDocument();
  });

  it('shows the unavailable message with a catalog link on 404', async () => {
    renderPage({ status: 404, body: { error: { code: 'NOT_FOUND', message: 'Not found' } } });
    expect(await screen.findByText("This course isn't available.")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to the catalog' })).toHaveAttribute('href', '/learn');
  });

  it('completed topics show the best quiz score or Quiz not taken', async () => {
    renderPage({
      status: 200,
      body: course({
        topics: [
          topic({ id: T1, position: 1, title: 'Boiling water', completed: true, hasQuiz: true, quizBestScore: 4 }),
          topic({ id: T2, position: 2, title: 'Making sauce', completed: true, hasQuiz: true }),
          topic({ id: T3, position: 3, title: 'Plating' }),
        ],
      }),
    });
    await screen.findByRole('heading', { name: 'Pasta basics' });
    expect(screen.getByText('Quiz 4/5')).toBeInTheDocument();
    expect(screen.getByText('Quiz not taken')).toBeInTheDocument();
  });

  it('topics without a quiz or not completed show no quiz pill', async () => {
    renderPage({
      status: 200,
      body: course({
        topics: [
          topic({ id: T1, position: 1, title: 'Boiling water', completed: true }),
          topic({ id: T2, position: 2, title: 'Making sauce', hasQuiz: true }),
          topic({ id: T3, position: 3, title: 'Plating', locked: true, hasQuiz: true }),
        ],
      }),
    });
    await screen.findByRole('heading', { name: 'Pasta basics' });
    expect(screen.queryByText(/^Quiz /)).not.toBeInTheDocument();
  });
});
