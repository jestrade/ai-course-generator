import { expect, test, type Page } from '@playwright/test';
import { COURSE_ID, TOPIC_2, completion, mockApi, viewports } from './fixtures';

function watchProblems(page: Page) {
  const problems: string[] = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on('pageerror', (error) => problems.push(error.message));
  return problems;
}

async function expectNoOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

for (const viewport of viewports) {
  test.describe(`learner screens on ${viewport.name}`, () => {
    let problems: string[];
    test.beforeEach(async ({ page }) => {
      problems = watchProblems(page);
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await mockApi(page);
    });
    test.afterEach(async ({ page }) => {
      await expectNoOverflow(page);
      expect(problems).toEqual([]);
    });

    test('catalog shows cards and filter chips', async ({ page }) => {
      await page.goto('/learn');
      await expect(page.getByRole('heading', { name: 'Courses', exact: true })).toBeVisible();
      await expect(page.getByRole('group', { name: 'Level' }).getByRole('button')).toHaveCount(4);
      await expect(page.getByRole('group', { name: 'Category' }).getByRole('button')).toHaveCount(4);
      await expect(page.getByRole('link', { name: /How plants make food/ })).toBeVisible();
      await expect(page.getByRole('link', { name: /Ancient Rome/ })).toContainText('Completed');
    });

    test('course page shows a locked topic', async ({ page }) => {
      await page.goto(`/learn/courses/${COURSE_ID}`);
      await expect(page.getByRole('heading', { level: 1, name: 'How plants make food' })).toBeVisible();
      await expect(page.getByText('🔒')).toBeVisible();
      // The locked topic is not a link; the other two are.
      await expect(page.locator('.course__topics a')).toHaveCount(2);
    });

    test('reader shows the callout and Continue reveals a section', async ({ page }) => {
      await page.goto(`/learn/topics/${TOPIC_2}`);
      await expect(page.getByRole('heading', { level: 1, name: /Light reactions/ })).toBeVisible();
      await expect(page.locator('.reader__text')).toHaveCount(1);
      await page.getByRole('button', { name: 'Continue' }).click();
      await expect(page.locator('.reader__idea')).toContainText('💡');
      await expect(page.locator('.reader__idea')).toContainText('chemical energy');
      await page.getByRole('button', { name: 'Continue' }).click();
      await expect(page.locator('.reader__text')).toHaveCount(2);
      await expect(page.getByRole('button', { name: /Mark as complete/ })).toBeVisible();
    });

    test('celebration page shows the badge', async ({ page }) => {
      await page.goto(`/learn/topics/${TOPIC_2}`);
      await page.getByRole('button', { name: 'Continue' }).click();
      await page.getByRole('button', { name: 'Continue' }).click();
      await page.getByRole('button', { name: /Mark as complete/ }).click();
      await expect(page.getByRole('heading', { name: 'Course completed!' })).toBeVisible();
      await expect(page.getByRole('list', { name: 'New badges' })).toContainText(completion.newBadges[0]!.name);
    });

    test('achievements shows totals and badges', async ({ page }) => {
      await page.goto('/learn/achievements');
      await expect(page.getByRole('heading', { name: 'Achievements' })).toBeVisible();
      await expect(page.getByRole('listitem', { name: 'First Steps, earned' })).toBeVisible();
      await expect(page.getByRole('listitem', { name: 'Explorer, not earned yet' })).toBeVisible();
    });
  });
}
