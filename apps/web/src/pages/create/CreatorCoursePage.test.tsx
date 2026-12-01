import type { CourseDetailDto } from '@coursegen/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubApi } from '../../test/fakeApi';
import { CreatorCoursePage } from './CreatorCoursePage';

const COURSE_ID = '00000000-0000-4000-8000-000000000001';
const URL_PATH = `/api/courses/${COURSE_ID}`;
const SCIENCE = { id: '22222222-2222-4222-8222-222222222222', name: 'Science', icon: '🔬' };

function topic(position: number, status: 'pending' | 'ready' | 'failed') {
  return {
    id: `33333333-3333-4333-8333-00000000000${position}`,
    position,
    title: `Topic ${position}`,
    summary: `Summary ${position}`,
    status,
    sections: status === 'ready' ? [{ type: 'text' as const, text: `Body ${position}` }] : [],
    quiz: null,
    lessonParts: null,
  };
}

function detail(overrides: Partial<CourseDetailDto> = {}): CourseDetailDto {
  return {
    id: COURSE_ID,
    title: 'Volcanoes 101',
    idea: 'Teach me about volcanoes',
    level: 'beginner',
    language: null,
    category: SCIENCE,
    status: 'generating',
    topicCount: 3,
    createdAt: '2026-11-01T10:00:00.000Z',
    publishedAt: null,
    draftTopics: [],
    messages: [],
    topics: [topic(1, 'ready'), topic(2, 'ready'), topic(3, 'pending')],
    updating: false,
    retriesLeft: 3,
    error: null,
    ...overrides,
  };
}

function renderPage(routes: Parameters<typeof stubApi>[0]) {
  const api = stubApi(routes);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/create/courses/${COURSE_ID}`]}>
        <Routes>
          <Route path="/create/courses/:id" element={<CreatorCoursePage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...api, ...view };
}

const gets = (calls: { key: string }[]) => calls.filter((call) => call.key === `GET ${URL_PATH}`);
const posts = (calls: { key: string }[], suffix: string) =>
  calls.filter((call) => call.key === `POST ${URL_PATH}/${suffix}`);

describe('CreatorCoursePage polling', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('refetches every 2 s while generating and shows the progress', async () => {
    let n = 0;
    const { calls } = renderPage({
      [`GET ${URL_PATH}`]: () => ({
        status: 200,
        body: n++ === 0 ? detail() : detail({ topics: [topic(1, 'ready'), topic(2, 'ready'), topic(3, 'pending')] }),
      }),
    });
    expect(await screen.findByText('⏳ Generating your course…')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: '2 of 3 parts ready' })).toBeInTheDocument();
    expect(gets(calls)).toHaveLength(1);
    await act(() => vi.advanceTimersByTimeAsync(2100));
    expect(gets(calls)).toHaveLength(2);
  });

  it('stops polling once the course turns ready', async () => {
    let n = 0;
    const { calls } = renderPage({
      [`GET ${URL_PATH}`]: () => ({
        status: 200,
        body:
          n++ === 0
            ? detail()
            : detail({ status: 'ready', topics: [topic(1, 'ready'), topic(2, 'ready'), topic(3, 'ready')] }),
      }),
    });
    await screen.findByText('⏳ Generating your course…');
    await act(() => vi.advanceTimersByTimeAsync(2100));
    expect(await screen.findByText('✅ Ready to publish')).toBeInTheDocument();
    const before = gets(calls).length;
    await act(() => vi.advanceTimersByTimeAsync(4100));
    expect(gets(calls)).toHaveLength(before);
  });

  it('stops polling when the page unmounts', async () => {
    const { calls, unmount } = renderPage({ [`GET ${URL_PATH}`]: { status: 200, body: detail() } });
    await screen.findByText('⏳ Generating your course…');
    unmount();
    const before = gets(calls).length;
    await act(() => vi.advanceTimersByTimeAsync(6100));
    expect(gets(calls)).toHaveLength(before);
  });
});
