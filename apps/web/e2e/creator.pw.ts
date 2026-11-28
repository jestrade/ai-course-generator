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
}, { role: 'creator' });
