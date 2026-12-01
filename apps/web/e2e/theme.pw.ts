import { expect, test, type Locator } from '@playwright/test';
import { describeAtViewports } from './checks';
import { TOPIC_2 } from './fixtures';

const styleOf = (locator: Locator) =>
  locator.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      boxShadow: style.boxShadow,
      radius: parseFloat(style.borderTopLeftRadius),
      height: element.getBoundingClientRect().height,
      borderWidth: parseFloat(style.borderTopWidth),
      background: style.backgroundColor,
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
    };
  });

async function openReaderAtEnd(page: import('@playwright/test').Page) {
  await page.goto(`/learn/topics/${TOPIC_2}`);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('button', { name: /Mark as complete/ })).toBeVisible();
}

describeAtViewports('theme', () => {
  test('page background is the soft cream', async ({ page }) => {
    await page.goto(`/learn/topics/${TOPIC_2}`);
    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(background).toBe('rgb(255, 251, 234)');
  });

  test('primary buttons are flat steel-blue pills', async ({ page }) => {
    await openReaderAtEnd(page);
    const confirm = await styleOf(page.getByRole('button', { name: /Mark as complete/ }));
    expect(confirm.boxShadow).toBe('none');
    expect(confirm.radius).toBeGreaterThanOrEqual(confirm.height / 2);

    await page.goto(`/learn/topics/${TOPIC_2}`);
    const primary = await styleOf(page.getByRole('button', { name: 'Continue' }));
    expect(primary.boxShadow).toBe('none');
    expect(primary.radius).toBeGreaterThanOrEqual(primary.height / 2);
    expect(primary.background).toBe('rgb(76, 115, 137)');
  });

  test('secondary buttons are flat and outlined', async ({ page }) => {
    await openReaderAtEnd(page);
    const secondary = await styleOf(page.getByRole('link', { name: '← Previous topic' }));
    expect(secondary.boxShadow).toBe('none');
    expect(secondary.borderWidth).toBeGreaterThan(0);
  });

  test('cards have no solid 3D offset', async ({ page }) => {
    await page.goto('/learn');
    const card = await styleOf(page.locator('.card').first());
    expect(card.boxShadow).not.toMatch(/0px 3px 0px/);
  });

  test('focus ring stays visible', async ({ page }) => {
    await page.goto(`/learn/topics/${TOPIC_2}`);
    const button = page.getByRole('button', { name: 'Continue' });
    await button.focus();
    const focused = await styleOf(button);
    expect(focused.outlineStyle).toBe('solid');
    expect(focused.outlineWidth).toBe('3px');
  });
});
