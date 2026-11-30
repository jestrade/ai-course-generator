import { expect, test, type Page } from '@playwright/test';
import { describeAtViewports, expectNoOverflow } from './checks';
import {
  COURSE_ID,
  TOPIC_2,
  completion,
  learnerCourse,
  learnerQuiz,
  learnerTopic,
  longLearnerQuiz,
  longQuestions,
  quizQuestions,
  quizResultFor,
} from './fixtures';

const QUIZ_URL = `/learn/topics/${TOPIC_2}/quiz`;

async function answerAll(page: Page, count: number) {
  for (let step = 1; step <= count; step++) {
    await expect(page.getByText(`Question ${step} of ${count}`)).toBeVisible();
    await page.locator('.quiz__option').first().click();
    await page.getByRole('button', { name: step === count ? 'See my score' : 'Next question →' }).click();
  }
}

describeAtViewports(
  'quiz screens',
  () => {
    test('answering a quiz one question at a time reaches the results', async ({ page }) => {
      await page.goto(QUIZ_URL);
      await expect(page.getByRole('heading', { level: 1, name: quizQuestions[0]!.prompt })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Next question →' })).toBeDisabled();
      await answerAll(page, 5);
      const result = quizResultFor(quizQuestions);
      await expect(page.getByRole('heading', { level: 1, name: `You got ${result.score} of 5 right` })).toBeVisible();
      await expect(page.getByText('Best so far: 3 of 5')).toBeVisible();
      await expect(page.locator('.quiz__card')).toHaveCount(5);
      await expect(page.getByRole('link', { name: 'Next topic →' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
    });

    test('reader shows the quiz offer after completing a topic', async ({ page }) => {
      await page.goto(`/learn/topics/${TOPIC_2}`);
      await page.getByRole('button', { name: 'Continue' }).click();
      await page.getByRole('button', { name: 'Continue' }).click();
      await page.getByRole('button', { name: /Mark as complete/ }).click();
      await expect(page.getByRole('heading', { name: 'Topic complete!' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Check what you learned' })).toHaveAttribute('href', QUIZ_URL);
      await expect(page.getByRole('button', { name: 'Continue →' })).toBeVisible();
    });
  },
  {
    overrides: {
      [`/api/learn/topics/${TOPIC_2}/quiz`]: learnerQuiz,
      [`/api/learn/topics/${TOPIC_2}/quiz/attempts`]: quizResultFor(quizQuestions),
      [`/api/learn/topics/${TOPIC_2}`]: { ...learnerTopic, hasQuiz: true },
      [`/api/learn/topics/${TOPIC_2}/complete`]: completion,
    },
  },
);

describeAtViewports(
  'long quiz text',
  () => {
    test('results keep long question, option and explanation text inside the page', async ({ page }) => {
      await page.goto(QUIZ_URL);
      await expect(page.getByRole('heading', { level: 1 })).toContainText(longQuestions[0]!.prompt.slice(0, 40));
      await expectNoOverflow(page);
      // Question 2 is multiple choice with a 120-char unbroken option: measure while it is on screen.
      await page.locator('.quiz__option').first().click();
      await page.getByRole('button', { name: 'Next question →' }).click();
      await expect(page.getByText('Question 2 of 5')).toBeVisible();
      await expect(page.locator('.quiz__option').first()).toContainText('A'.repeat(120));
      await page.locator('.quiz__option').first().click();
      await expectNoOverflow(page);
      await page.getByRole('button', { name: 'Back' }).click();
      await answerAll(page, 5);
      await expect(page.getByRole('heading', { level: 1, name: /You got \d of 5 right/ })).toBeVisible();
      await expect(page.locator('.quiz__explanation')).toHaveCount(5);
      await expect(page.locator('.quiz__explanation').first()).toContainText('E:');
    });
  },
  {
    overrides: {
      [`/api/learn/topics/${TOPIC_2}/quiz`]: longLearnerQuiz,
      [`/api/learn/topics/${TOPIC_2}/quiz/attempts`]: quizResultFor(longQuestions),
    },
  },
);

describeAtViewports(
  'course quiz pills',
  () => {
    test('course page shows quiz score pills', async ({ page }) => {
      await page.goto(`/learn/courses/${COURSE_ID}`);
      await expect(page.getByText('Quiz 4/5')).toBeVisible();
      await expect(page.getByText('Quiz not taken')).toBeVisible();
    });
  },
  {
    overrides: {
      [`/api/learn/courses/${COURSE_ID}`]: {
        ...learnerCourse,
        topics: [
          { ...learnerCourse.topics[0]!, hasQuiz: true, quizBestScore: 4 },
          { ...learnerCourse.topics[1]!, completed: true, percent: 100, hasQuiz: true, quizBestScore: null },
          learnerCourse.topics[2],
        ],
      },
    },
  },
);
