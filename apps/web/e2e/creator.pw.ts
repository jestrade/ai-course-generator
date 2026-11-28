import { expect, test, type Page } from '@playwright/test';
import { draftDetail, generatingDetail, mockApi, readyDetail, viewports } from './fixtures';

function watchProblems(page: Page) {
  const problems: string[] = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on('pageerror', (error) => problems.push(error.message));
  return problems;
}

for (const viewport of viewports) {
  test.describe(`creator screens on ${viewport.name}`, () => {
    let problems: string[];
    test.beforeEach(async ({ page }) => {
      problems = watchProblems(page);
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await mockApi(page, { role: 'creator' });
    });
    test.afterEach(async ({ page }) => {
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
      expect(problems).toEqual([]);
    });

    test('dashboard switches between its tabs', async ({ page }) => {
      await page.goto('/create');
      await expect(page.getByRole('heading', { name: 'My workspace' })).toBeVisible();
      await expect(page.getByRole('tab', { name: /Creation inbox \(3\)/ })).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByRole('tabpanel').getByRole('listitem')).toHaveCount(3);
      await page.getByRole('tab', { name: /My courses \(1\)/ }).click();
      await expect(page.getByRole('tabpanel').getByRole('listitem')).toHaveCount(1);
    });

    test('new course form is usable', async ({ page }) => {
      await page.goto('/create/new');
      await expect(page.getByRole('heading', { name: 'New course' })).toBeVisible();
      await expect(page.getByRole('group').getByRole('button')).toHaveCount(3);
      await expect(page.getByRole('button', { name: 'Suggest an outline' })).toBeEnabled();
    });

    test('chat keeps a very long message and title inside the page', async ({ page }) => {
      await page.goto(`/create/courses/${draftDetail.id}`);
      await expect(page.getByRole('heading', { name: /Suggested outline/ })).toBeVisible();
      await expect(page.getByTestId('chat-bubble')).toHaveCount(2);
      await expect(page.getByRole('button', { name: /Confirm & generate/ })).toBeEnabled();
    });

    test('generation panel shows 2 of 3 topics', async ({ page }) => {
      await page.goto(`/create/courses/${generatingDetail.id}`);
      await expect(page.getByRole('heading', { name: /Generating your course/ })).toBeVisible();
      await expect(page.getByText('2 / 3 topics ready')).toBeVisible();
    });

    test('ready preview offers Publish', async ({ page }) => {
      await page.goto(`/create/courses/${readyDetail.id}`);
      await expect(page.getByRole('heading', { name: /Ready to publish/ })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Publish' })).toBeEnabled();
    });
  });
}
