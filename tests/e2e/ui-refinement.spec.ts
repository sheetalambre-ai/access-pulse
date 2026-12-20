import { expect, test } from '@playwright/test';

const VIEWPORTS = [
  { name: 'mobile', width: 390, height: 844, isDesktop: false },
  { name: 'tablet', width: 768, height: 1024, isDesktop: false },
  { name: 'desktop', width: 1440, height: 900, isDesktop: true },
];

const ROUTES = ['/', '/discover', '/map', '/pulse', '/assistance', '/capture', '/onboarding'];

test.describe('UI Refinement — Responsive Viewports, Navigation & Reduced Motion', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('accesspulse_tour_seen_v1', 'true'));
  });

  for (const vp of VIEWPORTS) {
    test(`${vp.name} (${vp.width}x${vp.height}): all key routes render with zero overflow and zero page errors`, async ({
      page,
    }) => {
      test.setTimeout(60_000);
      await page.setViewportSize({ width: vp.width, height: vp.height });

      const errors: string[] = [];
      page.on('pageerror', (err) => errors.push(err.message));

      for (const path of ROUTES) {
        await page.goto(path);
        await expect(page.locator('main#main-content')).toBeVisible();
        await expect(page.locator('main#main-content h1').first()).toBeVisible();

        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(overflow, `${vp.name} ${path} horizontal overflow=${overflow}px`).toBeLessThanOrEqual(1);

        if (vp.isDesktop) {
          await expect(page.locator('aside nav[aria-label="Desktop navigation"]')).toBeVisible();
          await expect(page.locator('nav[aria-label="Primary navigation"]')).toBeHidden();
        } else {
          await expect(page.locator('nav[aria-label="Primary navigation"]')).toBeVisible();
        }
      }

      // Check More drawer keyboard open + Escape close on mobile/tablet
      if (!vp.isDesktop) {
        const moreBtn = page.getByTestId('mobile-more-nav-btn');
        await moreBtn.click();
        const drawer = page.locator('#mobile-more-drawer');
        await expect(drawer).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(drawer).toBeHidden();
        await expect(moreBtn).toBeFocused();
      }

      // Check reduced motion stops transitions/animations cleanly
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/pulse');
      const reducedAttr = await page.locator('html').getAttribute('data-motion');
      expect(reducedAttr).toBe('reduced');

      expect(errors, `Page errors on ${vp.name}: ${errors.join(' | ')}`).toEqual([]);
    });
  }
});
