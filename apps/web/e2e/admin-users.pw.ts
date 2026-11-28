import { expect, test, type Page } from '@playwright/test';
import { rewards } from './fixtures';

const admin = {
  id: '00000000-0000-4000-8000-0000000000aa',
  email: 'root@example.com',
  name: 'Root Admin',
  avatarUrl: null,
  role: 'admin',
  active: true,
};
const users = [
  admin,
  { ...admin, id: '00000000-0000-4000-8000-0000000000bb', email: 'zelda.with.a.very.long.address@example.com', name: 'Zelda', role: 'student' },
  { ...admin, id: '00000000-0000-4000-8000-0000000000cc', email: 'luis@example.com', name: 'Luis', role: 'creator', active: false },
];

async function mockApi(page: Page) {
  await page.route('**/api/me', (route) => route.fulfill({ json: admin }));
  await page.route('**/api/me/rewards', (route) => route.fulfill({ json: rewards }));
  await page.route('**/api/admin/users**', (route) => route.fulfill({ json: users }));
}

const viewports = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'mobile', width: 375, height: 812 },
];

for (const viewport of viewports) {
  test(`admin users screen renders cleanly on ${viewport.name}`, async ({ page }) => {
    const problems: string[] = [];
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
    page.on('pageerror', (error) => problems.push(error.message));

    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await mockApi(page);
    await page.goto('/admin/users');

    await expect(page.getByRole('heading', { name: 'Users' })).toBeVisible();
    await expect(page.getByRole('listitem')).toHaveCount(3);
    await expect(page.getByRole('searchbox', { name: /search by name or email/i })).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    // The signed-in admin's own row is locked; the others are editable.
    await expect(page.getByRole('listitem', { name: 'Root Admin' }).getByLabel('Role')).toBeDisabled();
    await expect(page.getByRole('listitem', { name: 'Zelda' }).getByLabel('Role')).toBeEnabled();

    expect(problems).toEqual([]);
  });
}
