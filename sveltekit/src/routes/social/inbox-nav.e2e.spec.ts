import { test, expect } from '@playwright/test';

test.describe('Social tab inbox subtab navigation', () => {
  test('should navigate to inbox subtab via URL', async ({ page }) => {
    await page.goto('http://localhost:4000/social?subtab=inbox');
    await page.waitForLoadState('networkidle');
    // Check that the inbox subtab is active/visible
    const inboxTab = await page.locator('[data-subtab="inbox"], [data-testid="social-inbox-tab"]');
    await expect(inboxTab).toHaveClass(/active|selected|current/);
    // Check for inbox content (e.g. a known heading or element)
    await expect(page.locator('h2, h3, [data-testid="inbox-content"]')).toContainText(/inbox/i);
  });

  test('should navigate to inbox subtab via click', async ({ page }) => {
    await page.goto('http://localhost:4000/social');
    await page.waitForLoadState('networkidle');
    // Click the inbox subtab button/tab
    const inboxTab = await page.locator('[data-subtab="inbox"], [data-testid="social-inbox-tab"]');
    await inboxTab.click();
    // Should update URL and show inbox content
    await expect(page).toHaveURL(/subtab=inbox/);
    await expect(page.locator('h2, h3, [data-testid="inbox-content"]')).toContainText(/inbox/i);
  });
});
