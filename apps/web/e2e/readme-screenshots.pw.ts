import { expect, test, type Page } from '@playwright/test';
import { watchProblems } from './checks';
import {
  COURSE_ID,
  TOPIC_2,
  categories,
  catalog,
  creatorCourses,
  draftDetail,
  learnerCourse,
  learnerQuiz,
  learnerTopic,
  mockApi,
  quizQuestions,
  quizResultFor,
  readyDetail,
  uuid,
  type MockOptions,
} from './fixtures';

/**
 * Captures the README screenshots into docs/screenshots/. It only runs when asked for by name,
 * so a normal `npm run check:browser` does not rewrite the images:
 *
 *   npm run check:browser -- readme-screenshots
 */
test.skip(!process.env.README_SCREENSHOTS, 'Run with: npm run check:browser -- readme-screenshots');

const OUT = '../../docs/screenshots';
const desktop = { width: 1280, height: 800 };
const mobile = { width: 375, height: 812 };

// Tidy demo data: the shared fixtures are tuned to stress layouts (very long titles and words).
const [science, history, programming] = categories as [(typeof categories)[0], (typeof categories)[0], (typeof categories)[0]];
const demoCatalog = [
  { ...catalog[0]!, progress: { completedTopics: 1, topicCount: 3, percent: 33, state: 'in_progress' } },
  { ...catalog[1]!, title: 'The Industrial Revolution', category: history, progress: { completedTopics: 2, topicCount: 3, percent: 67, state: 'in_progress' } },
  { ...catalog[2]!, category: history },
  { ...catalog[0]!, id: uuid(103), title: 'Your first Python program', category: programming, level: 'beginner' },
  { ...catalog[0]!, id: uuid(104), title: 'The water cycle', category: science, level: 'intermediate' },
  { ...catalog[0]!, id: uuid(105), title: 'Git without fear', category: programming, level: 'advanced' },
];

const topicNames = [
  ['What is photosynthesis', 'The big picture of how plants turn light into food.'],
  ['Light reactions', 'How chlorophyll captures sunlight and splits water.'],
  ['The Calvin cycle', 'How carbon dioxide becomes sugar.'],
] as const;
const demoCourse = {
  ...learnerCourse,
  topics: learnerCourse.topics.map((topic, i) => ({ ...topic, title: topicNames[i]![0], summary: topicNames[i]![1] })),
};
const demoTopic = {
  ...learnerTopic,
  title: 'Light reactions',
  hasQuiz: true,
  sections: [
    { type: 'text', text: 'Plants capture light energy with chlorophyll, a green pigment inside the chloroplasts of their leaves.' },
    { type: 'key_idea', text: 'Light energy becomes chemical energy that the plant stores and uses later.' },
    { type: 'text', text: 'To get the electrons it needs, the plant splits water molecules. Oxygen is released as a by-product, which is the oxygen we breathe.' },
  ],
};

const COURSE_TITLE = 'How plants make food';
const demoCreatorCourses = [
  { ...creatorCourses[0]!, title: 'The solar system' },
  { ...creatorCourses[1]!, title: 'Introduction to statistics' },
  { ...creatorCourses[2]!, title: COURSE_TITLE },
  { ...creatorCourses[3]!, title: 'Ancient Rome in a day' },
];
const message = (n: number, role: 'user' | 'assistant', content: string) => ({
  id: uuid(n),
  role,
  content,
  createdAt: `2026-11-02T10:0${n - 400}:00.000Z`,
});
const demoDraft = {
  ...draftDetail,
  title: COURSE_TITLE,
  idea: 'Teach kids how plants turn sunlight into food',
  messages: [
    message(401, 'assistant', 'Here is a first outline with three topics. What would you like to change?'),
    message(402, 'user', 'Make the second topic about light reactions and keep it short.'),
    message(403, 'assistant', 'Done: topic 2 now covers the light reactions. Anything else?'),
  ],
};
const demoReady = {
  ...readyDetail,
  title: COURSE_TITLE,
  topics: (readyDetail.topics as Record<string, unknown>[]).map((topic, i) => ({
    ...topic,
    sections: [
      { type: 'text', text: `${topicNames[i]![1]} This lesson explains it step by step with everyday examples.` },
      { type: 'key_idea', text: 'Plants make their own food from light, water and carbon dioxide.' },
    ],
  })),
};

const demoUsers = [
  { id: uuid(901), email: 'ana@example.com', name: 'Ana García', avatarUrl: null, role: 'admin', active: true },
  { id: uuid(902), email: 'ben@example.com', name: 'Ben Carter', avatarUrl: null, role: 'creator', active: true },
  { id: uuid(903), email: 'chloe@example.com', name: 'Chloe Martin', avatarUrl: null, role: 'student', active: true },
  { id: uuid(904), email: 'dev@example.com', name: 'Dev Patel', avatarUrl: null, role: 'student', active: false },
];

const overrides: MockOptions['overrides'] = {
  '/api/learn/courses': demoCatalog,
  [`/api/learn/courses/${COURSE_ID}`]: demoCourse,
  [`/api/learn/topics/${TOPIC_2}`]: demoTopic,
  [`/api/learn/topics/${TOPIC_2}/quiz`]: { ...learnerQuiz, topicTitle: 'Light reactions' },
  [`/api/learn/topics/${TOPIC_2}/quiz/attempts`]: quizResultFor(quizQuestions),
  '/api/creator/courses': demoCreatorCourses,
  [`/api/courses/${draftDetail.id}`]: demoDraft,
  [`/api/courses/${readyDetail.id}`]: demoReady,
  '/api/admin/users': demoUsers,
};

async function open(page: Page, path: string, viewport = desktop, role: MockOptions['role'] = 'student') {
  await page.setViewportSize(viewport);
  await mockApi(page, { role, overrides });
  await page.goto(path);
}

async function shot(page: Page, name: string) {
  // Let fonts and the last transition settle so the images are stable between runs.
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${name}.png` });
}

let problems: string[];
test.beforeEach(({ page }) => {
  problems = watchProblems(page);
});
test.afterEach(() => {
  expect(problems).toEqual([]);
});

test('catalog', async ({ page }) => {
  await open(page, '/learn');
  await expect(page.getByRole('link', { name: /Git without fear/ })).toBeVisible();
  await shot(page, 'catalog');
});

test('course', async ({ page }) => {
  await open(page, `/learn/courses/${COURSE_ID}`);
  await expect(page.getByText('🔒')).toBeVisible();
  await shot(page, 'course');
});

test('reader', async ({ page }) => {
  await open(page, `/learn/topics/${TOPIC_2}`);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('button', { name: /Mark as complete/ })).toBeVisible();
  await shot(page, 'reader');
});

test('reader on mobile', async ({ page }) => {
  await open(page, `/learn/topics/${TOPIC_2}`, mobile);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('.reader__idea')).toBeVisible();
  await shot(page, 'reader-mobile');
});

test('quiz results', async ({ page }) => {
  await open(page, `/learn/topics/${TOPIC_2}/quiz`);
  for (let step = 1; step <= 5; step++) {
    await page.locator('.quiz__option').first().click();
    await page.getByRole('button', { name: step === 5 ? 'See my score' : 'Next question →' }).click();
  }
  await expect(page.getByRole('heading', { level: 1, name: /You got/ })).toBeVisible();
  await shot(page, 'quiz-results');
});

test('achievements', async ({ page }) => {
  await open(page, '/learn/achievements');
  await expect(page.getByRole('listitem', { name: 'First Steps, earned' })).toBeVisible();
  await shot(page, 'achievements');
});

test('creator outline chat', async ({ page }) => {
  await open(page, `/create/courses/${draftDetail.id}`, desktop, 'creator');
  await expect(page.getByTestId('chat-bubble')).toHaveCount(3);
  await shot(page, 'creator-outline');
});

test('creator preview', async ({ page }) => {
  await open(page, `/create/courses/${readyDetail.id}`, desktop, 'creator');
  await expect(page.getByRole('button', { name: /Publish/ })).toBeVisible();
  await page.getByText('Light reactions', { exact: true }).click();
  await shot(page, 'creator-preview');
});

test('admin users', async ({ page }) => {
  await open(page, '/admin/users', desktop, 'admin');
  await expect(page.getByRole('listitem')).toHaveCount(4);
  await shot(page, 'admin-users');
});
