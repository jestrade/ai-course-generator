import type { LearnerCourseDto, LearnerTopicDto, RewardsDto } from '@coursegen/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AuthProvider } from '../../auth/AuthProvider';
import { ToastProvider } from '../../components/Toast';
import { makeUser, stubApi, type FakeRoutes } from '../../test/fakeApi';
import { CelebrationPage } from './CelebrationPage';
import { TopicReaderPage } from './TopicReaderPage';

const COURSE_ID = '00000000-0000-4000-8000-000000000001';
const T1 = '00000000-0000-4000-8000-0000000000a1';
const T2 = '00000000-0000-4000-8000-0000000000a2';
const T3 = '00000000-0000-4000-8000-0000000000a3';

const SECTIONS: LearnerTopicDto['sections'] = [
  { type: 'text', text: 'First paragraph' },
  { type: 'key_idea', text: 'Salt the water' },
  { type: 'text', text: 'Last paragraph' },
];

function topic(overrides: Partial<LearnerTopicDto> = {}): LearnerTopicDto {
  return {
    id: T2,
    position: 2,
    title: 'Making sauce',
    summary: 'Sauce summary',
    sectionCount: 3,
    lastSectionIndex: 1,
    percent: 66,
    completed: false,
    locked: false,
    hasQuiz: false,
    quizBestScore: null,
    courseId: COURSE_ID,
    courseTitle: 'Pasta basics',
    sections: SECTIONS,
    nextTopicId: T3,
    ...overrides,
  };
}

function summary(id: string, position: number, title: string) {
  return {
    id,
    position,
    title,
    summary: 's',
    sectionCount: 3,
    lastSectionIndex: null,
    percent: 0,
    completed: false,
    locked: false,
    hasQuiz: false,
    quizBestScore: null,
  };
}

const COURSE: LearnerCourseDto = {
  id: COURSE_ID,
  title: 'Pasta basics',
  level: 'beginner',
  language: null,
  category: { id: '00000000-0000-4000-8000-0000000000c1', name: 'Cooking', icon: '🍳' },
  topicCount: 3,
  publishedAt: '2026-11-01T10:00:00.000Z',
  progress: { completedTopics: 1, topicCount: 3, percent: 33, state: 'in_progress' },
  topics: [summary(T1, 1, 'Boiling water'), summary(T2, 2, 'Making sauce'), summary(T3, 3, 'Plating')],
};

const REWARDS: RewardsDto = { stars: 4, completedCourses: 0, badges: [], nextBadge: null };

function LocationProbe() {
  const location = useLocation();
  return <p data-testid="location">{location.pathname}</p>;
}

function renderPage(routes: FakeRoutes, topicId = T2) {
  const api = stubApi({
    'GET /api/me': { status: 200, body: makeUser({ role: 'student' }) },
    [`GET /api/learn/courses/${COURSE_ID}`]: { status: 200, body: COURSE },
    'GET /api/me/rewards': { status: 200, body: REWARDS },
    ...routes,
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter initialEntries={[`/learn/topics/${topicId}`]}>
          <AuthProvider>
            <Routes>
              <Route path="/learn/topics/:id" element={<TopicReaderPage />} />
              <Route path="/learn/courses/:id/celebrate" element={<CelebrationPage />} />
              <Route path="*" element={<LocationProbe />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
  return api;
}

const topicRoute = (body: LearnerTopicDto, id = T2): FakeRoutes => ({
  [`GET /api/learn/topics/${id}`]: { status: 200, body },
});
const completeRoute = (response: { status: number; body: unknown }): FakeRoutes => ({
  [`POST /api/learn/topics/${T2}/complete`]: response,
});

const result = (overrides = {}) => ({
  topicId: T2,
  starsEarned: 1,
  courseCompleted: false,
  totalStars: 5,
  newBadges: [],
  ...overrides,
});

describe('TopicReaderPage', () => {
  it('shows the header, the progress bar and sections up to the saved one', async () => {
    renderPage(topicRoute(topic()));
    expect(await screen.findByRole('heading', { name: 'Making sauce' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Pasta basics/ })).toHaveAttribute('href', `/learn/courses/${COURSE_ID}`);
    expect(await screen.findByText('Topic 2 of 3')).toBeInTheDocument();
    expect(await screen.findByText('⭐ 4')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '← Previous topic' })).toHaveAttribute('href', `/learn/topics/${T1}`);
    expect(screen.getByText('First paragraph')).toBeInTheDocument();
    expect(screen.getByText('Salt the water')).toBeInTheDocument();
    expect(screen.queryByText('Last paragraph')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeInTheDocument();
  });

  it('puts key ideas in a 💡 callout', async () => {
    renderPage(topicRoute(topic()));
    const idea = await screen.findByText('Salt the water');
    expect(idea.closest('.reader__idea')).toHaveTextContent('💡');
  });

  it('reveals the next section, saves progress and turns Continue into Mark as complete', async () => {
    const api = renderPage({
      ...topicRoute(topic()),
      [`PUT /api/learn/topics/${T2}/progress`]: { status: 200, body: summary(T2, 2, 'Making sauce') },
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Continue' }));

    expect(await screen.findByText('Last paragraph')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mark as complete ✓' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument();
    const put = api.calls.find((call) => call.key === `PUT /api/learn/topics/${T2}/progress`);
    expect(JSON.parse(String(put?.init?.body))).toEqual({ lastSectionIndex: 2 });
  });

  it('double clicking Continue on the second-to-last section sends no completion request', async () => {
    const api = renderPage({
      ...topicRoute(topic()),
      [`PUT /api/learn/topics/${T2}/progress`]: { status: 200, body: summary(T2, 2, 'Making sauce') },
      ...completeRoute({ status: 409, body: { code: 'NOT_FINISHED' } }),
    });
    await userEvent.dblClick(await screen.findByRole('button', { name: 'Continue' }));

    expect(await screen.findByText('Last paragraph')).toBeInTheDocument();
    await waitFor(() => expect(api.calls.some((call) => call.key.startsWith('PUT'))).toBe(true));
    expect(api.calls.some((call) => call.key.startsWith('POST'))).toBe(false);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('a failed progress save brings Continue back so the learner can retry', async () => {
    let puts = 0;
    const api = renderPage({
      ...topicRoute(topic({ nextTopicId: null })),
      [`PUT /api/learn/topics/${T2}/progress`]: () => {
        puts += 1;
        return puts === 1
          ? { status: 500, body: { code: 'BOOM' } }
          : { status: 200, body: summary(T2, 2, 'Making sauce') };
      },
      ...completeRoute({ status: 200, body: result({ starsEarned: 0 }) }),
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Continue' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.');
    expect(screen.queryByText('Last paragraph')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark as complete ✓' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('Last paragraph')).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Mark as complete ✓' }));
    expect(await screen.findByText('Topic already completed')).toBeInTheDocument();
    expect(api.calls.filter((call) => call.key.startsWith('PUT'))).toHaveLength(2);
  });

  it('saves progress 0 once when a topic is opened for the first time', async () => {
    const api = renderPage({
      ...topicRoute(topic({ lastSectionIndex: null, percent: 0 })),
      [`PUT /api/learn/topics/${T2}/progress`]: { status: 200, body: summary(T2, 2, 'Making sauce') },
    });
    expect(await screen.findByText('First paragraph')).toBeInTheDocument();
    expect(screen.queryByText('Salt the water')).not.toBeInTheDocument();
    await waitFor(() => expect(api.calls.some((call) => call.key.startsWith('PUT'))).toBe(true));
    const puts = api.calls.filter((call) => call.key.startsWith('PUT'));
    expect(puts).toHaveLength(1);
    expect(JSON.parse(String(puts[0]?.init?.body))).toEqual({ lastSectionIndex: 0 });
  });

  it('sends one completion request on a double click, then toasts and opens the next topic', async () => {
    const api = renderPage({
      ...topicRoute(topic({ lastSectionIndex: 2 })),
      ...completeRoute({ status: 200, body: result() }),
      ...topicRoute(topic({ id: T3, position: 3, title: 'Plating', lastSectionIndex: null }), T3),
      [`PUT /api/learn/topics/${T3}/progress`]: { status: 200, body: summary(T3, 3, 'Plating') },
    });
    await userEvent.dblClick(await screen.findByRole('button', { name: 'Mark as complete ✓' }));

    expect(await screen.findByText('+1 ⭐ Topic done!')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Plating' })).toBeInTheDocument();
    expect(api.calls.filter((call) => call.key.startsWith('POST'))).toHaveLength(1);
  });

  it('goes back to the course when there is no next topic', async () => {
    renderPage({
      ...topicRoute(topic({ lastSectionIndex: 2, nextTopicId: null })),
      ...completeRoute({ status: 200, body: result({ starsEarned: 0 }) }),
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Mark as complete ✓' }));
    expect(await screen.findByText('Topic already completed')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent(`/learn/courses/${COURSE_ID}`);
  });

  it('opens the celebration with the result when the course is completed', async () => {
    renderPage({
      ...topicRoute(topic({ lastSectionIndex: 2, nextTopicId: null })),
      ...completeRoute({
        status: 200,
        body: result({
          starsEarned: 4,
          courseCompleted: true,
          totalStars: 8,
          newBadges: [{ id: 'first-steps', name: 'First Steps', icon: '🌱', threshold: 1, earned: true }],
        }),
      }),
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Mark as complete ✓' }));

    expect(await screen.findByRole('heading', { name: 'Course completed!' })).toBeInTheDocument();
    expect(screen.getByText('Pasta basics')).toBeInTheDocument();
    expect(screen.getByText('+4 ⭐')).toBeInTheDocument();
    expect(screen.getByText('Total: 8 stars')).toBeInTheDocument();
    expect(screen.getByText('🌱 First Steps')).toBeInTheDocument();
  });

  it('shows section text literally', async () => {
    renderPage(
      topicRoute(topic({ lastSectionIndex: 0, sections: [{ type: 'text', text: '<script>alert(1)</script>' }] })),
    );
    expect(await screen.findByText('<script>alert(1)</script>')).toBeInTheDocument();
  });

  it('shows a friendly message for a locked topic with a link back to the catalog', async () => {
    renderPage({
      [`GET /api/learn/topics/${T2}`]: {
        status: 403,
        body: { code: 'TOPIC_LOCKED' },
      },
    });
    expect(await screen.findByText('Finish the previous topic first.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to the catalog' })).toHaveAttribute('href', '/learn');
  });

  it('shows the API message on NOT_FINISHED and keeps the button usable', async () => {
    renderPage({
      ...topicRoute(topic({ lastSectionIndex: 2 })),
      ...completeRoute({ status: 409, body: { code: 'NOT_FINISHED' } }),
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Mark as complete ✓' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Read to the end of the topic first.');
    expect(screen.getByRole('button', { name: 'Mark as complete ✓' })).toBeEnabled();
  });

  it('shows every section of a completed topic with a link to the next topic', async () => {
    const api = renderPage(topicRoute(topic({ completed: true, percent: 100, lastSectionIndex: 2 })));
    expect(await screen.findByText('Last paragraph')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark as complete ✓' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Next topic →' })).toHaveAttribute('href', `/learn/topics/${T3}`);
    expect(api.calls.some((call) => call.key.startsWith('PUT') || call.key.startsWith('POST'))).toBe(false);
  });

  it('offers Back to course for a completed last topic', async () => {
    renderPage(topicRoute(topic({ completed: true, lastSectionIndex: 2, nextTopicId: null })));
    expect(await screen.findByRole('link', { name: 'Back to course' })).toHaveAttribute(
      'href',
      `/learn/courses/${COURSE_ID}`,
    );
  });

  describe('quiz offer', () => {
    it('completing a topic with a quiz shows the offer instead of navigating', async () => {
      let completed = false;
      const api = renderPage({
        [`GET /api/learn/topics/${T2}`]: () => ({
          status: 200,
          body: topic({ lastSectionIndex: 2, hasQuiz: true, completed }),
        }),
        [`POST /api/learn/topics/${T2}/complete`]: () => {
          completed = true;
          return { status: 200, body: result() };
        },
      });
      await userEvent.click(await screen.findByRole('button', { name: 'Mark as complete ✓' }));

      expect(await screen.findByText('Topic complete!')).toBeInTheDocument();
      expect(screen.getByText('Want to check what you understood? 5 quick questions, no pressure.')).toBeInTheDocument();
      expect(screen.getByText('+1 ⭐ Topic done!')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Next topic →' })).toHaveAttribute('href', `/learn/topics/${T3}`);
      // The refetch after completion (topic now completed) must not hide the card.
      await waitFor(() =>
        expect(api.calls.filter((call) => call.key === `GET /api/learn/topics/${T2}`).length).toBeGreaterThan(1),
      );
      expect(screen.getByText('Topic complete!')).toBeInTheDocument();
      expect(screen.queryByTestId('location')).not.toBeInTheDocument();
    });

    it('Check what you learned links to the quiz', async () => {
      renderPage({
        ...topicRoute(topic({ lastSectionIndex: 2, hasQuiz: true })),
        ...completeRoute({ status: 200, body: result() }),
      });
      await userEvent.click(await screen.findByRole('button', { name: 'Mark as complete ✓' }));
      const link = await screen.findByRole('link', { name: 'Check what you learned' });
      expect(link).toHaveAttribute('href', `/learn/topics/${T2}/quiz`);
      await userEvent.click(link);
      expect(await screen.findByTestId('location')).toHaveTextContent(`/learn/topics/${T2}/quiz`);
    });

    it('offers Back to course when the topic with a quiz is the last one', async () => {
      renderPage({
        ...topicRoute(topic({ lastSectionIndex: 2, hasQuiz: true, nextTopicId: null })),
        ...completeRoute({ status: 200, body: result() }),
      });
      await userEvent.click(await screen.findByRole('button', { name: 'Mark as complete ✓' }));
      expect(await screen.findByRole('link', { name: 'Back to course' })).toHaveAttribute(
        'href',
        `/learn/courses/${COURSE_ID}`,
      );
    });

    it('completing the last topic with a quiz offers Continue to the celebration with the result', async () => {
      renderPage({
        ...topicRoute(topic({ lastSectionIndex: 2, hasQuiz: true, nextTopicId: null })),
        ...completeRoute({ status: 200, body: result({ starsEarned: 4, courseCompleted: true, totalStars: 8 }) }),
      });
      await userEvent.click(await screen.findByRole('button', { name: 'Mark as complete ✓' }));

      expect(await screen.findByText('Topic complete!')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Check what you learned' })).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Continue →' }));

      expect(await screen.findByRole('heading', { name: 'Course completed!' })).toBeInTheDocument();
      expect(screen.getByText('Pasta basics')).toBeInTheDocument();
      expect(screen.getByText('+4 ⭐')).toBeInTheDocument();
      expect(screen.getByText('Total: 8 stars')).toBeInTheDocument();
    });

    it('a topic opened already completed with a quiz shows a Check what you learned link', async () => {
      renderPage(topicRoute(topic({ completed: true, hasQuiz: true, lastSectionIndex: 2 })));
      expect(await screen.findByRole('link', { name: 'Check what you learned' })).toHaveAttribute(
        'href',
        `/learn/topics/${T2}/quiz`,
      );
      expect(screen.getByRole('link', { name: 'Next topic →' })).toBeInTheDocument();
      expect(screen.queryByText('Topic complete!')).not.toBeInTheDocument();
    });

    it('a completed topic without a quiz has no quiz link', async () => {
      renderPage(topicRoute(topic({ completed: true, lastSectionIndex: 2 })));
      await screen.findByRole('link', { name: 'Next topic →' });
      expect(screen.queryByRole('link', { name: 'Check what you learned' })).not.toBeInTheDocument();
    });
  });
  describe('lesson parts', () => {
    const PARTS: LearnerTopicDto['sections'] = [
      { type: 'heading', text: 'Why sauce matters' },
      { type: 'text', text: 'Sauce intro' },
      { type: 'key_idea', text: 'Taste as you go' },
      { type: 'heading', text: 'Making the base' },
      { type: 'text', text: 'Base paragraph' },
      { type: 'code', language: 'text', code: 'simmer(10)' },
    ];
    const partsTopic = (overrides: Partial<LearnerTopicDto> = {}) =>
      topic({ sections: PARTS, sectionCount: 6, lastSectionIndex: null, percent: 0, ...overrides });
    const putBodies = (api: ReturnType<typeof renderPage>) =>
      api.calls
        .filter((call) => call.key === `PUT /api/learn/topics/${T2}/progress`)
        .map((call) => JSON.parse(String(call.init?.body)) as unknown);

    it('opens on the first part, saves its end, then reveals and saves the next part on Continue', async () => {
      const api = renderPage({
        ...topicRoute(partsTopic()),
        [`PUT /api/learn/topics/${T2}/progress`]: { status: 200, body: summary(T2, 2, 'Making sauce') },
      });
      expect(await screen.findByRole('heading', { name: 'Why sauce matters' })).toBeInTheDocument();
      expect(screen.getByText('Sauce intro')).toBeInTheDocument();
      expect(screen.getByText('Taste as you go')).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Making the base' })).not.toBeInTheDocument();
      await waitFor(() => expect(putBodies(api)).toEqual([{ lastSectionIndex: 2 }]));

      await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
      expect(await screen.findByRole('heading', { name: 'Making the base' })).toBeInTheDocument();
      expect(screen.getByText('Base paragraph')).toBeInTheDocument();
      expect(screen.getByText('simmer(10)')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Mark as complete ✓' })).toBeInTheDocument();
      await waitFor(() => expect(putBodies(api)).toEqual([{ lastSectionIndex: 2 }, { lastSectionIndex: 5 }]));
    });

    it('shows through the end of the part that holds the saved section and saves that end once', async () => {
      let saved = 3;
      const api = renderPage({
        ...topicRoute(partsTopic({ lastSectionIndex: 3, nextTopicId: null })),
        [`PUT /api/learn/topics/${T2}/progress`]: (init) => {
          saved = (JSON.parse(String(init?.body)) as { lastSectionIndex: number }).lastSectionIndex;
          return { status: 200, body: summary(T2, 2, 'Making sauce') };
        },
        [`POST /api/learn/topics/${T2}/complete`]: () =>
          saved >= 5
            ? { status: 200, body: result({ starsEarned: 0 }) }
            : { status: 409, body: { code: 'NOT_FINISHED' } },
      });
      expect(await screen.findByText('simmer(10)')).toBeInTheDocument();
      await waitFor(() => expect(putBodies(api)).toEqual([{ lastSectionIndex: 5 }]));

      await userEvent.click(screen.getByRole('button', { name: 'Mark as complete ✓' }));
      expect(await screen.findByText('Topic already completed')).toBeInTheDocument();
      expect(putBodies(api)).toHaveLength(1);
    });

    it('sends no save when the saved section already ends its part', async () => {
      const api = renderPage(topicRoute(partsTopic({ lastSectionIndex: 2 })));
      expect(await screen.findByText('Taste as you go')).toBeInTheDocument();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(putBodies(api)).toEqual([]);
    });

    it('a failed save hides the new part again', async () => {
      let puts = 0;
      renderPage({
        ...topicRoute(partsTopic({ lastSectionIndex: 2 })),
        [`PUT /api/learn/topics/${T2}/progress`]: () => {
          puts += 1;
          return puts === 1
            ? { status: 500, body: { code: 'BOOM' } }
            : { status: 200, body: summary(T2, 2, 'Making sauce') };
        },
      });
      await userEvent.click(await screen.findByRole('button', { name: 'Continue' }));
      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(screen.queryByText('Base paragraph')).not.toBeInTheDocument();
      expect(screen.getByText('Taste as you go')).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
      expect(await screen.findByText('Base paragraph')).toBeInTheDocument();
    });

    it('a lesson without headings still reveals one section per Continue', async () => {
      const api = renderPage({
        ...topicRoute(topic({ lastSectionIndex: null, percent: 0 })),
        [`PUT /api/learn/topics/${T2}/progress`]: { status: 200, body: summary(T2, 2, 'Making sauce') },
      });
      expect(await screen.findByText('First paragraph')).toBeInTheDocument();
      expect(screen.queryByText('Salt the water')).not.toBeInTheDocument();
      await waitFor(() => expect(putBodies(api)).toHaveLength(1));

      await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
      expect(await screen.findByText('Salt the water')).toBeInTheDocument();
      expect(screen.queryByText('Last paragraph')).not.toBeInTheDocument();
      await waitFor(() => expect(putBodies(api)).toHaveLength(2));

      await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
      expect(await screen.findByText('Last paragraph')).toBeInTheDocument();
      await waitFor(() =>
        expect(putBodies(api)).toEqual([{ lastSectionIndex: 0 }, { lastSectionIndex: 1 }, { lastSectionIndex: 2 }]),
      );
      expect(screen.getByRole('button', { name: 'Mark as complete ✓' })).toBeInTheDocument();
    });
  });
});
