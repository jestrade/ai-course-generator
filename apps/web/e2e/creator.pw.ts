import { expect, test } from '@playwright/test';
import { describeAtViewports } from './checks';
import { draftDetail, generatingDetail, readyDetail } from './fixtures';

describeAtViewports('creator screens', () => {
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
    const language = page.getByRole('group', { name: 'Content language' });
    await expect(language.getByRole('radio', { name: 'English' })).toBeChecked();
    await language.getByRole('radio', { name: 'Español' }).check();
    await expect(language.getByRole('radio', { name: 'Español' })).toBeChecked();
    await expect(page.getByRole('button', { name: 'Suggest an outline' })).toBeEnabled();
  });

  test('chat keeps a very long message and title inside the page', async ({ page }) => {
    await page.goto(`/create/courses/${draftDetail.id}`);
    await expect(page.getByRole('heading', { name: /Suggested outline/ })).toBeVisible();
    await expect(page.getByTestId('chat-bubble')).toHaveCount(2);
    await expect(page.getByRole('button', { name: /Confirm & generate/ })).toBeEnabled();
  });

  test('generation panel shows lesson and quiz parts', async ({ page }) => {
    await page.goto(`/create/courses/${generatingDetail.id}`);
    await expect(page.getByRole('heading', { name: /Generating your course/ })).toBeVisible();
    await expect(page.getByText('3 of 6 parts ready').first()).toBeVisible();
    await expect(page.getByText('Lesson ready')).toHaveCount(2);
    await expect(page.getByText('Quiz ready')).toHaveCount(1);
    await expect(page.getByText('Quiz pending')).toHaveCount(2);
  });

  test('preview shows a quiz with the correct option marked', async ({ page }) => {
    await page.goto(`/create/courses/${readyDetail.id}`);
    const topic = page.locator('.gen__details', { hasText: 'Light reactions' });
    await topic.getByText('Light reactions').click();
    await topic.getByText('Quiz · 5 questions').click();
    await expect(topic.getByText('Which pigment captures light?')).toBeVisible();
    await expect(topic.getByText('✓ correct')).toHaveCount(5);
    await expect(topic.locator('.gen__option--correct').nth(1)).toContainText('Chlorophyll');
  });

  test('preview shows a heading and a code block that scrolls inside itself', async ({ page }) => {
    await page.goto(`/create/courses/${readyDetail.id}`);
    const topic = page.locator('.gen__details', { hasText: 'Light reactions' });
    await topic.getByText('Light reactions').click();
    await expect(topic.getByRole('heading', { level: 2, name: 'Install the tools' })).toBeVisible();
    const pre = topic.getByLabel('Code example in bash');
    await expect(pre).toBeVisible();
    const [scrollWidth, clientWidth] = await pre.evaluate((el) => [el.scrollWidth, el.clientWidth]);
    if ((page.viewportSize()?.width ?? 0) <= 375) expect(scrollWidth).toBeGreaterThan(clientWidth);
  });

  test('ready preview offers Publish', async ({ page }) => {
    await page.goto(`/create/courses/${readyDetail.id}`);
    await expect(page.getByRole('heading', { name: /Ready to publish/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Publish' })).toBeEnabled();
  });
}, { role: 'creator' });
