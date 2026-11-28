import type { CourseDetailDto } from '@coursegen/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { stubApi, type FakeRoutes } from '../../test/fakeApi';
import { CreatorCoursePage } from './CreatorCoursePage';

const COURSE_ID = '00000000-0000-4000-8000-000000000001';
const URL_PATH = `/api/courses/${COURSE_ID}`;
const SCIENCE = { id: '22222222-2222-4222-8222-222222222222', name: 'Science', icon: '🔬' };

function detail(overrides: Partial<CourseDetailDto> = {}): CourseDetailDto {
  return {
    id: COURSE_ID,
    title: 'Volcanoes 101',
    idea: 'Teach me about volcanoes',
    level: 'beginner',
    category: SCIENCE,
    status: 'draft',
    topicCount: 3,
    createdAt: '2026-11-01T10:00:00.000Z',
    publishedAt: null,
    draftTopics: [
      { title: 'What is a volcano', summary: 'The basics' },
      { title: 'Types of eruptions', summary: 'Effusive and explosive' },
      { title: 'Living near one', summary: 'Risk and monitoring' },
    ],
    messages: [
      { id: '44444444-4444-4444-8444-000000000001', role: 'user', content: 'Teach me about volcanoes', createdAt: '2026-11-01T10:00:00.000Z' },
      { id: '44444444-4444-4444-8444-000000000002', role: 'assistant', content: 'Here is a first outline.', createdAt: '2026-11-01T10:00:05.000Z' },
    ],
    topics: [],
    updating: false,
    retriesLeft: 3,
    error: null,
    ...overrides,
  };
}

function renderPage(routes: FakeRoutes) {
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

describe('ChatPanel', () => {
  it('shows the title, numbered topics and the bubbles in order', async () => {
    renderPage({ [`GET ${URL_PATH}`]: { status: 200, body: detail() } });
    const card = await screen.findByRole('region', { name: '✨ Suggested outline' });
    expect(within(card).getByText('Volcanoes 101')).toBeInTheDocument();
    const topics = within(card).getAllByRole('listitem');
    expect(topics).toHaveLength(3);
    expect(topics[0]).toHaveTextContent('What is a volcano');
    expect(topics[1]).toHaveTextContent('Types of eruptions');
    const bubbles = screen.getAllByTestId('chat-bubble');
    expect(bubbles.map((bubble) => bubble.textContent)).toEqual(['Teach me about volcanoes', 'Here is a first outline.']);
    expect(bubbles[0]).toHaveClass('chat__bubble--user');
    expect(bubbles[1]).toHaveClass('chat__bubble--assistant');
  });

  it('shows the updating state, disables Send and Confirm, then the new outline', async () => {
    const updated = detail({
      title: 'Volcanoes deep dive',
      messages: [...detail().messages, { id: '44444444-4444-4444-8444-000000000003', role: 'user', content: 'Add a topic', createdAt: '2026-11-01T10:01:00.000Z' }],
    });
    const { fetchMock, calls } = renderPage({
      [`GET ${URL_PATH}`]: { status: 200, body: detail() },
      [`POST ${URL_PATH}/messages`]: { status: 200, body: updated },
    });
    const release = gatePosts(fetchMock);
    await userEvent.type(await screen.findByLabelText('Ask for changes…'), 'Add a topic');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));

    const status = await screen.findByText('⏳ Updating the outline…');
    expect(status.closest('[aria-live]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Confirm & generate full course/ })).toBeDisabled();

    release();
    expect(await screen.findByText('Volcanoes deep dive')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('⏳ Updating the outline…')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Ask for changes…')).toHaveValue('');
    expect(posts(calls, 'messages')).toHaveLength(1);
  });

  it('posts once on a double click of Send', async () => {
    const { calls } = renderPage({
      [`GET ${URL_PATH}`]: { status: 200, body: detail() },
      [`POST ${URL_PATH}/messages`]: { status: 200, body: detail() },
    });
    await userEvent.type(await screen.findByLabelText('Ask for changes…'), 'Add a topic');
    await userEvent.dblClick(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(posts(calls, 'messages').length).toBeGreaterThan(0));
    expect(posts(calls, 'messages')).toHaveLength(1);
  });

  it('shows the rate-limit message, keeps the text and re-enables Send', async () => {
    renderPage({
      [`GET ${URL_PATH}`]: { status: 200, body: detail() },
      [`POST ${URL_PATH}/messages`]: { status: 429, body: { code: 'AI_RATE_LIMITED' } },
    });
    await userEvent.type(await screen.findByLabelText('Ask for changes…'), 'Add a topic');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("You've reached the hourly limit");
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
    expect(screen.getByLabelText('Ask for changes…')).toHaveValue('Add a topic');
  });

  it('refetches and shows the message on 409 UPDATE_IN_PROGRESS', async () => {
    const { calls } = renderPage({
      [`GET ${URL_PATH}`]: { status: 200, body: detail() },
      [`POST ${URL_PATH}/messages`]: { status: 409, body: { code: 'UPDATE_IN_PROGRESS' } },
    });
    await userEvent.type(await screen.findByLabelText('Ask for changes…'), 'Add a topic');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The outline is still updating.');
    await waitFor(() => expect(calls.filter((call) => call.key === `GET ${URL_PATH}`).length).toBeGreaterThan(1));
  });

  it('does not send an empty or over-long message', async () => {
    renderPage({ [`GET ${URL_PATH}`]: { status: 200, body: detail() } });
    await screen.findByLabelText('Ask for changes…');
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    expect(screen.getByLabelText('Ask for changes…')).toHaveAttribute('maxlength', '1000');
  });

  it('confirms once and switches to the generation placeholder', async () => {
    const { calls } = renderPage({
      [`GET ${URL_PATH}`]: { status: 200, body: detail() },
      [`POST ${URL_PATH}/confirm`]: { status: 202, body: detail({ status: 'generating' }) },
    });
    await userEvent.dblClick(await screen.findByRole('button', { name: /Confirm & generate full course/ }));
    expect(await screen.findByRole('heading', { name: 'Generating your course…' })).toBeInTheDocument();
    expect(posts(calls, 'confirm')).toHaveLength(1);
  });

  it('disables Send and Confirm while the server reports an update', async () => {
    renderPage({ [`GET ${URL_PATH}`]: { status: 200, body: detail({ updating: true }) } });
    expect(await screen.findByText('⏳ Updating the outline…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Confirm & generate full course/ })).toBeDisabled();
  });

  it('shows AI text literally', async () => {
    const reply = '**bold** <i>x</i>';
    renderPage({
      [`GET ${URL_PATH}`]: {
        status: 200,
        body: detail({
          messages: [{ id: '44444444-4444-4444-8444-000000000009', role: 'assistant', content: reply, createdAt: '2026-11-01T10:00:05.000Z' }],
        }),
      },
    });
    expect(await screen.findByText(reply)).toBeInTheDocument();
    expect(document.querySelector('i')).toBeNull();
  });
});

describe('CreatorCoursePage polling', () => {
  it('refetches every 2 seconds while generating', async () => {
    const { calls } = renderPage({ [`GET ${URL_PATH}`]: { status: 200, body: detail({ status: 'generating' }) } });
    expect(await screen.findByRole('heading', { name: 'Generating your course…' })).toBeInTheDocument();
    await waitFor(() => expect(calls.filter((call) => call.key === `GET ${URL_PATH}`).length).toBeGreaterThan(1), {
      timeout: 4000,
    });
  }, 8000);

  it('does not poll a draft', async () => {
    const { calls } = renderPage({ [`GET ${URL_PATH}`]: { status: 200, body: detail() } });
    await screen.findByRole('region', { name: '✨ Suggested outline' });
    await new Promise((resolve) => setTimeout(resolve, 2500));
    expect(calls.filter((call) => call.key === `GET ${URL_PATH}`)).toHaveLength(1);
  }, 8000);
});
