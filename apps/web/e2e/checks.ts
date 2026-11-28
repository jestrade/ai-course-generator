import { expect, test, type Page } from '@playwright/test';
import { mockApi, type MockOptions } from './fixtures';

export const viewports = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'mobile', width: 375, height: 812 },
];

/** Collects console errors and uncaught page errors; assert the list is empty at the end. */
export function watchProblems(page: Page) {
  const problems: string[] = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on('pageerror', (error) => problems.push(error.message));
  return problems;
}

export async function expectNoOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

/**
 * Defines `define()`'s tests once per viewport. Each test gets the viewport size and a mocked API,
 * and afterwards must have no horizontal overflow and no console or page errors.
 */
export function describeAtViewports(title: string, define: () => void, mock: MockOptions = {}) {
  for (const viewport of viewports) {
    test.describe(`${title} on ${viewport.name}`, () => {
      let problems: string[];
      test.beforeEach(async ({ page }) => {
        problems = watchProblems(page);
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await mockApi(page, mock);
      });
      test.afterEach(async ({ page }) => {
        await expectNoOverflow(page);
        expect(problems).toEqual([]);
      });
      define();
    });
  }
}
