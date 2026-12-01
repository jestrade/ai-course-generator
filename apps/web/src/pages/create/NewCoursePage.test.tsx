import type { CourseDetailDto } from '@coursegen/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { makeUser, stubApi, type FakeRoutes } from '../../test/fakeApi';
import { NewCoursePage } from './NewCoursePage';

const SCIENCE = { id: '22222222-2222-4222-8222-222222222222', name: 'Science', icon: '🔬' };
const ART = { id: '33333333-3333-4333-8333-333333333333', name: 'Art', icon: '🎨' };
const COURSE_ID = '00000000-0000-4000-8000-000000000001';

const DETAIL: CourseDetailDto = {
  id: COURSE_ID,
  title: 'Volcanoes 101',
  idea: 'Teach me about volcanoes',
  level: 'intermediate',
  language: null,
  category: SCIENCE,
  status: 'draft',
  topicCount: 3,
  createdAt: '2026-11-01T10:00:00.000Z',
  publishedAt: null,
  draftTopics: [],
  messages: [],
  topics: [],
  updating: false,
  retriesLeft: 3,
  error: null,
};

function renderPage(extra: FakeRoutes = {}, aiAvailable = true) {
  const api = stubApi({
    'GET /api/me': { status: 200, body: makeUser({ role: 'creator' }) },
    'GET /api/config': { status: 200, body: { aiAvailable } },
    'GET /api/categories': { status: 200, body: [SCIENCE, ART] },
    ...extra,
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/create/new']}>
        <Routes>
          <Route path="/create/new" element={<NewCoursePage />} />
          <Route path="/create/courses/:id" element={<p>Course page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...api, queryClient };
}

const postCalls = (calls: { key: string; init?: RequestInit }[]) => calls.filter((call) => call.key === 'POST /api/courses');

describe('NewCoursePage', () => {
  it('rejects a 2-character idea without sending a request', async () => {
    const { calls } = renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /Science/ }));
    await userEvent.type(screen.getByLabelText('What do you want to teach?'), 'ab');
    await userEvent.click(screen.getByRole('button', { name: 'Suggest an outline' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Describe your course in at least 3 characters.');
    expect(postCalls(calls)).toHaveLength(0);
  });

  it('requires a category', async () => {
    const { calls } = renderPage();
    await userEvent.type(await screen.findByLabelText('What do you want to teach?'), 'Volcanoes');
    await userEvent.click(screen.getByRole('button', { name: 'Suggest an outline' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Pick a category.');
    expect(postCalls(calls)).toHaveLength(0);
  });

  it('shows a character counter', async () => {
    renderPage();
    await userEvent.type(await screen.findByLabelText('What do you want to teach?'), 'Volcanoes');
    expect(screen.getByText('9/500')).toBeInTheDocument();
  });

  it('sends the idea, level and category, caches the draft and navigates', async () => {
    const { calls, queryClient } = renderPage({
      'POST /api/courses': { status: 201, body: DETAIL },
    });
    await userEvent.type(await screen.findByLabelText('What do you want to teach?'), '  Teach me about volcanoes ');
    await userEvent.selectOptions(screen.getByLabelText('Level'), 'intermediate');
    await userEvent.click(await screen.findByRole('button', { name: /Science/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Suggest an outline' }));

    expect(await screen.findByText('Course page')).toBeInTheDocument();
    const [post] = postCalls(calls);
    expect(JSON.parse(String(post!.init?.body))).toEqual({
      idea: 'Teach me about volcanoes',
      level: 'intermediate',
      language: 'en',
      categoryId: SCIENCE.id,
    });
    expect(queryClient.getQueryData(['creator', 'course', COURSE_ID])).toEqual(DETAIL);
  });

  it('offers a content language radio group defaulting to English', async () => {
    renderPage();
    const group = await screen.findByRole('group', { name: 'Content language' });
    expect(within(group).getByRole('radio', { name: 'English' })).toBeChecked();
    expect(within(group).getByRole('radio', { name: 'Español' })).not.toBeChecked();
  });

  it('sends language es after choosing Español', async () => {
    const { calls } = renderPage({ 'POST /api/courses': { status: 201, body: DETAIL } });
    await userEvent.type(await screen.findByLabelText('What do you want to teach?'), 'Volcanoes');
    await userEvent.click(screen.getByRole('radio', { name: 'Español' }));
    await userEvent.click(await screen.findByRole('button', { name: /Science/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Suggest an outline' }));
    await screen.findByText('Course page');
    expect(JSON.parse(String(postCalls(calls)[0]!.init?.body)).language).toBe('es');
  });

  it('shows the drafting state and disables the button while waiting', async () => {
    const { fetchMock } = renderPage();
    const original = fetchMock.getMockImplementation()!;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    fetchMock.mockImplementation(async (input, init) => {
      if (init?.method === 'POST') await gate;
      return original(input, init);
    });
    await userEvent.type(await screen.findByLabelText('What do you want to teach?'), 'Volcanoes');
    await userEvent.click(await screen.findByRole('button', { name: /Science/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Suggest an outline' }));
    expect(await screen.findByText('✨ Drafting your outline…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Suggest an outline' })).toBeDisabled();
    release();
  });

  it('shows a friendly message when the request fails', async () => {
    renderPage({ 'POST /api/courses': { status: 429, body: { code: 'AI_RATE_LIMITED' } } });
    await userEvent.type(await screen.findByLabelText('What do you want to teach?'), 'Volcanoes');
    await userEvent.click(await screen.findByRole('button', { name: /Science/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Suggest an outline' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("You've reached the hourly limit");
    await waitFor(() => expect(screen.getByRole('button', { name: 'Suggest an outline' })).toBeEnabled());
  });

  it('disables submit and explains when AI is not available', async () => {
    renderPage({}, false);
    expect(await screen.findByText("AI isn't set up on this server yet.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Suggest an outline' })).toBeDisabled();
  });
});
