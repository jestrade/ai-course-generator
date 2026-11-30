import type { LearnerQuizDto, QuizResultDto } from '@coursegen/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { makeUser, stubApi, type FakeRoutes } from '../../test/fakeApi';
import { QuizPage } from './QuizPage';

const COURSE_ID = '00000000-0000-4000-8000-000000000001';
const T2 = '00000000-0000-4000-8000-0000000000a2';
const T3 = '00000000-0000-4000-8000-0000000000a3';

function quiz(overrides: Partial<LearnerQuizDto> = {}): LearnerQuizDto {
  return {
    topicId: T2,
    courseId: COURSE_ID,
    courseTitle: 'Pasta basics',
    topicTitle: 'Making sauce',
    nextTopicId: T3,
    questions: [
      { kind: 'true_false', prompt: 'Salt goes in the water.', options: ['True', 'False'] },
      { kind: 'multiple_choice', prompt: 'Which pot is best?', options: ['Tall', 'Wide', 'Tiny', 'Flat'] },
      { kind: 'true_false', prompt: 'Q3?', options: ['True', 'False'] },
      { kind: 'true_false', prompt: 'Q4?', options: ['True', 'False'] },
      { kind: 'true_false', prompt: 'Q5?', options: ['True', 'False'] },
    ],
    bestScore: null,
    total: 5,
    ...overrides,
  };
}

function resultBody(overrides: Partial<QuizResultDto> = {}): QuizResultDto {
  return {
    score: 4,
    total: 5,
    bestScore: 4,
    results: [
      { yourAnswer: 0, correctIndex: 0, correct: true, explanation: 'Because.' },
      { yourAnswer: 0, correctIndex: 1, correct: false, explanation: 'Wide pots boil faster.' },
      { yourAnswer: 0, correctIndex: 0, correct: true, explanation: 'x' },
      { yourAnswer: 0, correctIndex: 0, correct: true, explanation: 'x' },
      { yourAnswer: 0, correctIndex: 0, correct: true, explanation: 'x' },
    ],
    ...overrides,
  };
}

const QUIZ_URL = `GET /api/learn/topics/${T2}/quiz`;
const POST_URL = `POST /api/learn/topics/${T2}/quiz/attempts`;

function renderPage(routes: FakeRoutes) {
  const api = stubApi({
    'GET /api/me': { status: 200, body: makeUser({ role: 'student' }) },
    ...routes,
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/learn/topics/${T2}/quiz`]}>
        <Routes>
          <Route path="/learn/topics/:id/quiz" element={<QuizPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return api;
}

const user = () => userEvent.setup();

async function answerAll(u: ReturnType<typeof user>, picks = [0, 0, 0, 0, 0]) {
  for (let i = 0; i < picks.length; i++) {
    const options = screen.getAllByRole('button', { pressed: false });
    await u.click(options[picks[i]!]!);
    await u.click(screen.getByRole('button', { name: i === picks.length - 1 ? 'See my score' : 'Next question →' }));
  }
}

describe('QuizPage', () => {
  it('shows question 1 of 5 with its type pill and disables Next until an option is picked', async () => {
    const u = user();
    renderPage({ [QUIZ_URL]: { status: 200, body: quiz() } });
    expect(await screen.findByText('Question 1 of 5')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Salt goes in the water.' })).toBeInTheDocument();
    expect(screen.getByText('True or false')).toBeInTheDocument();
    const next = screen.getByRole('button', { name: 'Next question →' });
    expect(next).toBeDisabled();
    await u.click(screen.getByRole('button', { name: 'True' }));
    expect(screen.getByRole('button', { name: 'True' })).toHaveAttribute('aria-pressed', 'true');
    expect(next).toBeEnabled();
  });

  it('Back returns to the previous question with its answer still selected', async () => {
    const u = user();
    renderPage({ [QUIZ_URL]: { status: 200, body: quiz() } });
    await screen.findByText('Question 1 of 5');
    await u.click(screen.getByRole('button', { name: 'False' }));
    await u.click(screen.getByRole('button', { name: 'Next question →' }));
    expect(await screen.findByText('Question 2 of 5')).toBeInTheDocument();
    expect(screen.getByText('Multiple choice')).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: '← Back' }));
    expect(screen.getByText('Question 1 of 5')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'False' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('See my score sends all answers once and shows the results', async () => {
    const u = user();
    const api = renderPage({
      [QUIZ_URL]: { status: 200, body: quiz() },
      [POST_URL]: { status: 200, body: resultBody() },
    });
    await screen.findByText('Question 1 of 5');
    await answerAll(u, [1, 2, 0, 1, 0]);
    expect(await screen.findByRole('heading', { name: 'You got 4 of 5 right' })).toBeInTheDocument();
    expect(screen.getByText('Best so far: 4 of 5')).toBeInTheDocument();
    const posts = api.calls.filter((c) => c.key === POST_URL);
    expect(posts).toHaveLength(1);
    expect(JSON.parse(String(posts[0]!.init?.body))).toEqual({ answers: [1, 2, 0, 1, 0] });
    expect(screen.getByRole('link', { name: 'Next topic →' })).toHaveAttribute('href', `/learn/topics/${T3}`);
  });

  describe('double submit', () => {
    /** Holds the attempt POST open until `release`, so the results cannot replace the button first. */
    function holdPost(api: ReturnType<typeof renderPage>) {
      const original = api.fetchMock.getMockImplementation()!;
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      let sent = 0;
      api.fetchMock.mockImplementation(async (input, init) => {
        if (init?.method === 'POST') {
          sent += 1;
          await gate;
        }
        return original(input, init);
      });
      return { release, sent: () => sent };
    }

    async function reachLastQuestion(u: ReturnType<typeof user>) {
      await screen.findByText('Question 1 of 5');
      for (let i = 0; i < 4; i++) {
        await u.click(screen.getAllByRole('button', { pressed: false })[0]!);
        await u.click(screen.getByRole('button', { name: 'Next question →' }));
      }
      await u.click(screen.getAllByRole('button', { pressed: false })[0]!);
    }

    it('two clicks while the first attempt is pending send one attempt', async () => {
      const u = user();
      const api = renderPage({
        [QUIZ_URL]: { status: 200, body: quiz() },
        [POST_URL]: { status: 200, body: resultBody() },
      });
      const post = holdPost(api);
      await reachLastQuestion(u);
      const button = screen.getByRole('button', { name: 'See my score' });
      await u.click(button);
      await u.click(button);
      expect(post.sent()).toBe(1);
      post.release();
      await screen.findByRole('heading', { name: 'You got 4 of 5 right' });
      expect(post.sent()).toBe(1);
    });

    it('two clicks in the same tick send one attempt', async () => {
      const u = user();
      const api = renderPage({
        [QUIZ_URL]: { status: 200, body: quiz() },
        [POST_URL]: { status: 200, body: resultBody() },
      });
      const post = holdPost(api);
      await reachLastQuestion(u);
      const button = screen.getByRole('button', { name: 'See my score' });
      await act(async () => {
        fireEvent.click(button);
        fireEvent.click(button);
      });
      expect(post.sent()).toBe(1);
      post.release();
      await screen.findByRole('heading', { name: 'You got 4 of 5 right' });
    });

    it('pressing Enter twice on the focused button sends one attempt', async () => {
      const u = user();
      const api = renderPage({
        [QUIZ_URL]: { status: 200, body: quiz() },
        [POST_URL]: { status: 200, body: resultBody() },
      });
      const post = holdPost(api);
      await reachLastQuestion(u);
      screen.getByRole('button', { name: 'See my score' }).focus();
      await u.keyboard('{Enter}{Enter}');
      expect(post.sent()).toBe(1);
      post.release();
      await screen.findByRole('heading', { name: 'You got 4 of 5 right' });
    });
  });

  it('keeps the results when the background quiz refetch after submitting fails', async () => {
    const u = user();
    let quizGets = 0;
    renderPage({
      [QUIZ_URL]: () => (++quizGets === 1 ? { status: 200, body: quiz() } : { status: 500 }),
      [POST_URL]: { status: 200, body: resultBody() },
    });
    await screen.findByText('Question 1 of 5');
    await answerAll(u);
    await screen.findByRole('heading', { name: 'You got 4 of 5 right' });
    await waitFor(() => expect(quizGets).toBeGreaterThan(1));
    expect(screen.getByRole('heading', { name: 'You got 4 of 5 right' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a missed question shows the correct answer and the explanation', async () => {
    const u = user();
    renderPage({
      [QUIZ_URL]: { status: 200, body: quiz() },
      [POST_URL]: { status: 200, body: resultBody() },
    });
    await screen.findByText('Question 1 of 5');
    await answerAll(u);
    await screen.findByRole('heading', { name: 'You got 4 of 5 right' });
    expect(screen.getAllByText('✓ Right')).toHaveLength(4);
    expect(screen.getAllByText('✗ Not quite')).toHaveLength(1);
    expect(screen.getByText('Wide pots boil faster.')).toBeInTheDocument();
    expect(screen.getByText(/Correct answer:/)).toHaveTextContent('Correct answer: Wide');
    expect(screen.getAllByText(/Your answer:/).length).toBe(5);
  });

  it('Try again starts over at question 1 with no answer selected', async () => {
    const u = user();
    const api = renderPage({
      [QUIZ_URL]: { status: 200, body: quiz() },
      [POST_URL]: { status: 200, body: resultBody() },
    });
    await screen.findByText('Question 1 of 5');
    await answerAll(u);
    await screen.findByRole('heading', { name: 'You got 4 of 5 right' });
    const before = api.calls.filter((c) => c.key === QUIZ_URL).length;
    await u.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Question 1 of 5')).toBeInTheDocument();
    expect(screen.queryAllByRole('button', { pressed: true })).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Next question →' })).toBeDisabled();
    expect(api.calls.filter((c) => c.key === QUIZ_URL).length).toBeGreaterThan(before);
  });

  it('shows Back to the course on the last topic', async () => {
    const u = user();
    renderPage({
      [QUIZ_URL]: { status: 200, body: quiz({ nextTopicId: null }) },
      [POST_URL]: { status: 200, body: resultBody() },
    });
    await screen.findByText('Question 1 of 5');
    await answerAll(u);
    expect(await screen.findByRole('link', { name: 'Back to the course' })).toHaveAttribute(
      'href',
      `/learn/courses/${COURSE_ID}`,
    );
  });

  it('renders question, option and explanation text literally', async () => {
    const u = user();
    const questions = quiz().questions.map((q, i) =>
      i === 0 ? { ...q, prompt: 'Is <b>x</b> bold?', kind: 'multiple_choice' as const, options: ['<i>a</i>', 'b', 'c', 'd'] } : q,
    );
    renderPage({
      [QUIZ_URL]: { status: 200, body: quiz({ questions }) },
      [POST_URL]: {
        status: 200,
        body: resultBody({
          results: resultBody().results.map((r, i) => (i === 0 ? { ...r, correct: false, correctIndex: 1, explanation: '<b>why</b>' } : r)),
        }),
      },
    });
    expect(await screen.findByText('Is <b>x</b> bold?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '<i>a</i>' })).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: '<i>a</i>' }));
    await u.click(screen.getByRole('button', { name: 'Next question →' }));
    for (let i = 0; i < 4; i++) {
      await u.click(screen.getAllByRole('button', { pressed: false })[0]!);
      await u.click(screen.getByRole('button', { name: i === 3 ? 'See my score' : 'Next question →' }));
    }
    expect(await screen.findByText('<b>why</b>')).toBeInTheDocument();
    expect(document.querySelector('b')).toBeNull();
  });

  it('shows the TOPIC_NOT_COMPLETED message with a link back to the topic', async () => {
    renderPage({ [QUIZ_URL]: { status: 403, body: { code: 'TOPIC_NOT_COMPLETED' } } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Finish the topic first, then check what you learned.');
    expect(screen.getByRole('link', { name: 'Back to the topic' })).toHaveAttribute('href', `/learn/topics/${T2}`);
  });

  it('shows other load errors with a link to the catalog', async () => {
    renderPage({ [QUIZ_URL]: { status: 404, body: { code: 'QUIZ_NOT_AVAILABLE' } } });
    expect(await screen.findByRole('alert')).toHaveTextContent('This topic has no quiz.');
    expect(screen.getByRole('link', { name: 'Back to the catalog' })).toHaveAttribute('href', '/learn');
  });

  it('keeps the answers and shows the error when submitting fails', async () => {
    const u = user();
    renderPage({
      [QUIZ_URL]: { status: 200, body: quiz() },
      [POST_URL]: { status: 500 },
    });
    await screen.findByText('Question 1 of 5');
    await answerAll(u);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'See my score' })).toBeEnabled());
  });
});
