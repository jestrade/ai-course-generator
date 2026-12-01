import { expect, test } from '@playwright/test';
import { describeAtViewports } from './checks';

describeAtViewports('app shell', () => {
  test('main navigation sits under the top bar on desktop and at the bottom on mobile', async ({ page }) => {
    await page.goto('/learn');
    const nav = page.getByRole('navigation', { name: 'Main' });
    await expect(nav).toBeVisible();

    const navBox = (await nav.boundingBox())!;
    const mainBox = (await page.locator('main').boundingBox())!;
    const { width, height } = page.viewportSize()!;

    if (width >= 600) {
      // Above the page content, right below the top bar.
      expect(navBox.y + navBox.height).toBeLessThanOrEqual(mainBox.y);
      expect(navBox.y).toBeLessThan(150);
    } else {
      // A bottom bar pinned to the viewport.
      expect(Math.round(navBox.y + navBox.height)).toBe(height);
    }
  });

  test('desktop navigation stays visible after scrolling', async ({ page }) => {
    const { width } = page.viewportSize()!;
    test.skip(width < 600, 'the mobile bottom bar is fixed by design');
    await page.goto('/learn');
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const navBox = (await page.getByRole('navigation', { name: 'Main' }).boundingBox())!;
    expect(navBox.y).toBeGreaterThanOrEqual(0);
    expect(navBox.y).toBeLessThan(150);
  });
});
