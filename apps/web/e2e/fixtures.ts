import type { Page } from '@playwright/test';

/** A v4-shaped UUID: the shared zod schemas reject anything else. */
export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const user = (role: 'student' | 'creator' | 'admin') => ({
  id: uuid(role === 'student' ? 1 : role === 'creator' ? 2 : 3),
  email: `${role}@example.com`,
  name: `Test ${role}`,
  avatarUrl: null,
  role,
  active: true,
});
export const users = { student: user('student'), creator: user('creator'), admin: user('admin') };

export const categories = [
  { id: uuid(10), name: 'Science', icon: '🔬' },
  { id: uuid(11), name: 'History', icon: '🏛️' },
  { id: uuid(12), name: 'Programming', icon: '💻' },
];

const LONG_TITLE =
  'An extraordinarily long course title about Photosynthesis, Cellular Respiration and the Calvin-Benson-Bassham Cycle for Curious Learners';

const progress = (percent: number, state: 'new' | 'in_progress' | 'completed', topicCount = 3) => ({
  completedTopics: Math.round((percent / 100) * topicCount),
  topicCount,
  percent,
  state,
});

const catalogCourse = (n: number, title: string, level: 'beginner' | 'intermediate' | 'advanced', state: 'new' | 'in_progress' | 'completed', percent: number) => ({
  id: uuid(100 + n),
  title,
  level,
  language: null,
  category: categories[n % categories.length],
  topicCount: 3,
  publishedAt: '2026-11-01T10:00:00.000Z',
  progress: progress(percent, state),
});

export const catalog = [
  catalogCourse(0, 'How plants make food', 'beginner', 'new', 0),
  catalogCourse(1, LONG_TITLE, 'intermediate', 'in_progress', 33),
  catalogCourse(2, 'Ancient Rome in a day', 'advanced', 'completed', 100),
];

export const COURSE_ID = catalog[0]!.id;
export const TOPIC_1 = uuid(201);
export const TOPIC_2 = uuid(202);
export const TOPIC_3 = uuid(203);

const topicSummary = (id: string, position: number, over: Record<string, unknown> = {}) => ({
  id,
  position,
  title: `Topic ${position}: ${position === 2 ? 'Light reactions' : 'Chlorophyll basics'}`,
  summary: 'A short summary of what this topic covers, long enough to wrap on a phone.',
  sectionCount: 3,
  lastSectionIndex: null,
  percent: 0,
  completed: false,
  locked: false,
  hasQuiz: false,
  quizBestScore: null,
  ...over,
});

export const learnerCourse = {
  ...catalog[0],
  progress: progress(33, 'in_progress'),
  topics: [
    topicSummary(TOPIC_1, 1, { completed: true, percent: 100, lastSectionIndex: 2 }),
    topicSummary(TOPIC_2, 2),
    topicSummary(TOPIC_3, 3, { locked: true }),
  ],
};

/** A heading and a 240-char single-line code section: it must scroll inside its block, never the page. */
export const codeSections = [
  { type: 'heading', text: 'Install the tools' },
  { type: 'code', language: 'bash', code: `npm install ${'some-very-long-package-name-'.repeat(8)}`.slice(0, 240) },
];

export const learnerTopic = {
  ...topicSummary(TOPIC_2, 2),
  courseId: COURSE_ID,
  courseTitle: catalog[0]!.title,
  nextTopicId: TOPIC_3,
  sections: [
    { type: 'text', text: 'Plants capture light energy with chlorophyll inside the chloroplasts.' },
    { type: 'key_idea', text: 'Light energy becomes chemical energy stored in sugar.' },
    { type: 'text', text: 'Oxygen is released as a by-product of splitting water.' },
  ],
};

export const rewards = {
  stars: 12,
  completedCourses: 1,
  badges: [
    { id: 'first-steps', name: 'First Steps', icon: '🌱', threshold: 1, earned: true },
    { id: 'explorer', name: 'Explorer', icon: '🏅', threshold: 5, earned: false },
    { id: 'scholar', name: 'Scholar', icon: '🎓', threshold: 10, earned: false },
  ],
  nextBadge: { id: 'explorer', name: 'Explorer', icon: '🏅', threshold: 5, earned: false, remaining: 4 },
};

export const completion = {
  topicId: TOPIC_3,
  starsEarned: 4,
  courseCompleted: true,
  totalStars: 16,
  newBadges: [{ id: 'first-steps', name: 'First Steps', icon: '🌱', threshold: 1, earned: true }],
};

const creatorCourse = (n: number, status: 'draft' | 'generating' | 'failed' | 'ready' | 'published', over: Record<string, unknown> = {}) => ({
  id: uuid(300 + n),
  title: `Creator course ${n}`,
  idea: `Idea number ${n}`,
  level: 'beginner',
  language: null,
  category: categories[0],
  status,
  topicCount: 3,
  createdAt: '2026-11-02T10:00:00.000Z',
  publishedAt: status === 'published' ? '2026-11-03T10:00:00.000Z' : null,
  ...over,
});

export const creatorCourses = [
  creatorCourse(1, 'draft'),
  creatorCourse(2, 'generating'),
  creatorCourse(3, 'ready', { title: LONG_TITLE }),
  creatorCourse(4, 'published'),
];

const detail = (summary: ReturnType<typeof creatorCourse>, over: Record<string, unknown> = {}) => ({
  ...summary,
  draftTopics: [],
  messages: [],
  topics: [],
  updating: false,
  retriesLeft: 2,
  error: null,
  ...over,
});

const outline = [
  { title: 'What is photosynthesis', summary: 'The big picture of how plants turn light into food.' },
  { title: 'Light reactions', summary: 'How chlorophyll captures photons.' },
  { title: 'The Calvin cycle', summary: 'How carbon dioxide becomes sugar.' },
];

const unbroken = 'Supercalifragilisticexpialidocious'.repeat(8);

export const draftDetail = detail(creatorCourse(1, 'draft', { title: LONG_TITLE }), {
  draftTopics: outline,
  messages: [
    { id: uuid(401), role: 'assistant', content: 'Here is a first outline. What would you like to change?', createdAt: '2026-11-02T10:01:00.000Z' },
    { id: uuid(402), role: 'user', content: `${unbroken} ${'please add more depth to every topic and '.repeat(12)}`, createdAt: '2026-11-02T10:02:00.000Z' },
  ],
});

export const quizQuestions = [
  { kind: 'true_false', prompt: 'Plants release oxygen during photosynthesis.', options: ['True', 'False'], correctIndex: 0, explanation: 'Splitting water releases oxygen.' },
  { kind: 'multiple_choice', prompt: 'Which pigment captures light?', options: ['Chlorophyll', 'Keratin', 'Melanin', 'Insulin'], correctIndex: 0, explanation: 'Chlorophyll absorbs light energy.' },
  { kind: 'true_false', prompt: 'Photosynthesis happens in the roots.', options: ['True', 'False'], correctIndex: 1, explanation: 'It happens in the chloroplasts of leaves.' },
  { kind: 'multiple_choice', prompt: 'What does the Calvin cycle produce?', options: ['Sugar', 'Salt', 'Wax', 'Rubber'], correctIndex: 0, explanation: 'Carbon dioxide becomes sugar.' },
  { kind: 'multiple_choice', prompt: 'Where is chlorophyll found?', options: ['Chloroplasts', 'Nuclei', 'Ribosomes', 'Vacuoles'], correctIndex: 0, explanation: 'Chloroplasts hold the chlorophyll.' },
];

const readyTopic = (n: number, status: 'ready' | 'pending' | 'failed', quiz: 'ready' | 'pending' | 'failed' | null = 'ready') => ({
  id: uuid(500 + n),
  position: n,
  title: outline[n - 1]!.title,
  summary: outline[n - 1]!.summary,
  status,
  sections:
    status === 'ready'
      ? [
          { type: 'text', text: 'Some generated explanation text.' },
          { type: 'key_idea', text: 'A key idea worth remembering.' },
          ...codeSections,
        ]
      : [],
  lessonParts: null,
  quiz: quiz && { status: quiz, questions: quiz === 'ready' ? quizQuestions : [] },
});

export const generatingDetail = detail(creatorCourse(2, 'generating'), {
  topics: [readyTopic(1, 'ready'), readyTopic(2, 'ready', 'pending'), readyTopic(3, 'pending', 'pending')],
});
export const readyDetail = detail(creatorCourse(3, 'ready', { title: LONG_TITLE }), {
  topics: [readyTopic(1, 'ready'), readyTopic(2, 'ready'), readyTopic(3, 'ready')],
});

const SENTENCE = 'a very long sentence that keeps going and going so it has to wrap on a phone ';
const longQuestion = (kind: 'true_false' | 'multiple_choice') => ({
  kind,
  prompt: `Q: ${SENTENCE.repeat(4)}`.slice(0, 300),
  options: kind === 'true_false' ? ['True', 'False'] : ['A'.repeat(120), `B ${SENTENCE.repeat(2)}`.slice(0, 120), 'C'.repeat(120), 'D option'],
  correctIndex: 1,
  explanation: `E: ${SENTENCE.repeat(4)}`.slice(0, 200),
});
export const longQuestions = [longQuestion('true_false'), ...[1, 2, 3, 4].map(() => longQuestion('multiple_choice'))];

const learnerQuestions = (questions: { kind: string; prompt: string; options: string[] }[]) =>
  questions.map(({ kind, prompt, options }) => ({ kind, prompt, options }));

const quizDto = (questions: typeof quizQuestions) => ({
  topicId: TOPIC_2,
  courseId: COURSE_ID,
  courseTitle: catalog[0]!.title,
  topicTitle: learnerTopic.title,
  nextTopicId: TOPIC_3,
  questions: learnerQuestions(questions),
  bestScore: null,
  total: 5,
});
export const learnerQuiz = quizDto(quizQuestions);
export const longLearnerQuiz = quizDto(longQuestions);

const quizResult = (questions: typeof quizQuestions, answers: number[]) => ({
  score: answers.filter((answer, i) => answer === questions[i]!.correctIndex).length,
  total: 5,
  bestScore: 3,
  results: questions.map((question, i) => ({
    yourAnswer: answers[i]!,
    correctIndex: question.correctIndex,
    correct: answers[i] === question.correctIndex,
    explanation: question.explanation,
  })),
});
/** The first option picked for every question: some right, some wrong. */
export const quizResultFor = (questions: typeof quizQuestions) => quizResult(questions, questions.map(() => 0));

export interface MockOptions {
  role?: 'student' | 'creator' | 'admin';
  /** Response bodies by exact URL path (no query string); they replace the defaults. */
  overrides?: Record<string, unknown>;
}

/**
 * Answers every `/api/**` request from the browser. Paths are matched exactly (so `/api/me` and
 * `/api/me/rewards` never shadow each other); an unmocked path gets a 404, which also shows up as a
 * console error and fails the check.
 */
export async function mockApi(page: Page, { role = 'student', overrides = {} }: MockOptions = {}) {
  const routes: Record<string, unknown> = {
    '/api/me': users[role],
    '/api/me/rewards': rewards,
    '/api/config': { aiAvailable: true },
    '/api/categories': categories,
    '/api/learn/courses': catalog,
    [`/api/learn/courses/${COURSE_ID}`]: learnerCourse,
    [`/api/learn/topics/${TOPIC_2}`]: learnerTopic,
    [`/api/learn/topics/${TOPIC_2}/progress`]: { ...learnerTopic, lastSectionIndex: 0 },
    [`/api/learn/topics/${TOPIC_2}/complete`]: completion,
    '/api/creator/courses': creatorCourses,
    [`/api/courses/${draftDetail.id}`]: draftDetail,
    [`/api/courses/${generatingDetail.id}`]: generatingDetail,
    [`/api/courses/${readyDetail.id}`]: readyDetail,
    ...overrides,
  };
  // A predicate, not a glob: Vite also serves source files under /src/api/.
  await page.route((url) => url.pathname.startsWith('/api/'), (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname in routes) return route.fulfill({ json: routes[pathname] });
    return route.fulfill({ status: 404, json: { error: 'NOT_MOCKED', path: pathname } });
  });
}
