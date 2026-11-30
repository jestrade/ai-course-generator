import type { CourseDetailDto } from '@coursegen/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { stubApi } from '../../test/fakeApi';
import { CreatorCoursePage } from './CreatorCoursePage';

const COURSE_ID = '00000000-0000-4000-8000-000000000001';
const URL_PATH = `/api/courses/${COURSE_ID}`;
const SCIENCE = { id: '22222222-2222-4222-8222-222222222222', name: 'Science', icon: '🔬' };

function topic(position: number, status: 'pending' | 'ready' | 'failed', text = `Body ${position}`) {
  return {
    id: `33333333-3333-4333-8333-00000000000${position}`,
    position,
    title: `Topic ${position}`,
    summary: `Summary ${position}`,
    status,
    sections:
      status === 'ready'
        ? [
            { type: 'text' as const, text },
            { type: 'key_idea' as const, text: `Idea ${position}` },
          ]
        : [],
    quiz: null,
  };
}

function detail(overrides: Partial<CourseDetailDto> = {}): CourseDetailDto {
  return {
    id: COURSE_ID,
    title: 'Volcanoes 101',
    idea: 'Teach me about volcanoes',
    level: 'beginner',
    category: SCIENCE,
    status: 'ready',
    topicCount: 3,
    createdAt: '2026-11-01T10:00:00.000Z',
    publishedAt: null,
    draftTopics: [],
    messages: [],
    topics: [topic(1, 'ready'), topic(2, 'ready'), topic(3, 'ready')],
    updating: false,
    retriesLeft: 3,
    error: null,
    ...overrides,
  };
}

function renderPage(routes: Parameters<typeof stubApi>[0]) {
  const api = stubApi(routes);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/create/courses/${COURSE_ID}`]}>
        <Routes>
          <Route path="/create/courses/:id" element={<CreatorCoursePage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return api;
}

/** Holds every POST until `release()` is called. */
function gatePosts(fetchMock: ReturnType<typeof stubApi>['fetchMock']) {
  const original = fetchMock.getMockImplementation()!;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  fetchMock.mockImplementation(async (input, init) => {
    if (init?.method === 'POST') await gate;
    return original(input, init);
  });
  return release;
}

const posts = (calls: { key: string }[], suffix: string) =>
  calls.filter((call) => call.key === `POST ${URL_PATH}/${suffix}`);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('GenerationPanel', () => {
  it('marks each topic by status while generating', async () => {
    renderPage({
      [`GET ${URL_PATH}`]: {
        status: 200,
        body: detail({ status: 'generating', topics: [topic(1, 'ready'), topic(2, 'failed'), topic(3, 'pending')] }),
      },
    });
    const items = await screen.findAllByRole('listitem');
    expect(items[0]).toHaveTextContent('✅ Topic 1');
    expect(items[1]).toHaveTextContent('⚠️ Topic 2');
    expect(items[2]).toHaveTextContent('⏳ Topic 3');
  });

  it('shows the error and retries once with a double click', async () => {
    const failed = detail({
      status: 'failed',
      error: 'Topic 2 could not be generated.',
      retriesLeft: 2,
      topics: [topic(1, 'ready'), topic(2, 'failed'), topic(3, 'ready')],
    });
    const { calls, fetchMock } = renderPage({
      [`GET ${URL_PATH}`]: { status: 200, body: failed },
      [`POST ${URL_PATH}/retry`]: { status: 202, body: detail({ status: 'generating', retriesLeft: 1 }) },
    });
    expect(await screen.findByText('Topic 2 could not be generated.')).toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Retry failed topics (2 left)' });
    const release = gatePosts(fetchMock);
    await userEvent.dblClick(button);
    release();
    expect(await screen.findByText('⏳ Generating your course…')).toBeInTheDocument();
    expect(posts(calls, 'retry')).toHaveLength(1);
  });

  it('disables retry when no retries are left', async () => {
    renderPage({
      [`GET ${URL_PATH}`]: {
        status: 200,
        body: detail({ status: 'failed', error: 'Boom', retriesLeft: 0, topics: [topic(1, 'failed')] }),
      },
    });
    expect(await screen.findByRole('button', { name: 'Retry failed topics (0 left)' })).toBeDisabled();
    expect(screen.getByText('This course has used all its retries.')).toBeInTheDocument();
  });

  it('shows a friendly message when a retry is refused', async () => {
    renderPage({
      [`GET ${URL_PATH}`]: { status: 200, body: detail({ status: 'failed', error: 'Boom', retriesLeft: 1 }) },
      [`POST ${URL_PATH}/retry`]: { status: 409, body: { code: 'INVALID_STATUS' } },
    });
    await userEvent.click(await screen.findByRole('button', { name: /Retry failed topics/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent("That action isn't available right now.");
    expect(screen.getByRole('button', { name: /Retry failed topics/ })).toBeEnabled();
  });

  it('previews the topics as literal text and publishes once', async () => {
    const { calls, fetchMock } = renderPage({
      [`GET ${URL_PATH}`]: {
        status: 200,
        body: detail({
          topics: [topic(1, 'ready', '<script>x</script> **bold**\nsecond line'), topic(2, 'ready'), topic(3, 'ready')],
        }),
      },
      [`POST ${URL_PATH}/publish`]: { status: 200, body: detail({ status: 'published', publishedAt: '2026-11-02T10:00:00.000Z' }) },
    });
    expect(await screen.findByText('✅ Ready to publish')).toBeInTheDocument();
    const summary = screen.getByText('Topic 1');
    await userEvent.click(summary);
    expect(screen.getByText(/<script>x<\/script> \*\*bold\*\*/)).toBeInTheDocument();
    expect(screen.getByText('Idea 1')).toBeInTheDocument();
    const release = gatePosts(fetchMock);
    await userEvent.dblClick(screen.getByRole('button', { name: 'Publish' }));
    release();
    expect(await screen.findByText('📢 Published')).toBeInTheDocument();
    expect(posts(calls, 'publish')).toHaveLength(1);
  });

  it('links to the catalog and unpublishes only after confirmation', async () => {
    const published = detail({ status: 'published', publishedAt: '2026-11-02T10:00:00.000Z' });
    const { calls } = renderPage({
      [`GET ${URL_PATH}`]: { status: 200, body: published },
      [`POST ${URL_PATH}/unpublish`]: { status: 200, body: detail() },
    });
    expect(await screen.findByRole('link', { name: 'View in catalog' })).toHaveAttribute(
      'href',
      `/learn/courses/${COURSE_ID}`,
    );
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await userEvent.click(screen.getByRole('button', { name: 'Unpublish' }));
    expect(confirm).toHaveBeenCalledWith('Unpublish this course? Learners will no longer see it.');
    expect(posts(calls, 'unpublish')).toHaveLength(0);
    confirm.mockReturnValue(true);
    await userEvent.click(screen.getByRole('button', { name: 'Unpublish' }));
    expect(await screen.findByText('✅ Ready to publish')).toBeInTheDocument();
    await waitFor(() => expect(posts(calls, 'unpublish')).toHaveLength(1));
  });
});
