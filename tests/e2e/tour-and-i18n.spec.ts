import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const MIN_TOUCH_TARGET_PX = 48;
const TOUCH_TARGET_TOLERANCE_PX = 0.5;

async function assertDialogTouchTargets(page: Page, testId: string): Promise<void> {
  const violations = await page.evaluate(
    ({ minPx, tolerance, tid }) => {
      const dialog = document.querySelector(`[data-testid="${tid}"]`);
      if (!dialog) return [{ label: 'dialog missing', width: 0, height: 0 }];
      const found: Array<{ label: string; width: number; height: number }> = [];
      for (const el of dialog.querySelectorAll<HTMLElement>('button, a[href]')) {
        if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        if (rect.width < minPx - tolerance || rect.height < minPx - tolerance) {
          found.push({
            label: (el.getAttribute('aria-label') || el.textContent || el.tagName).trim(),
            width: Math.round(rect.width * 10) / 10,
            height: Math.round(rect.height * 10) / 10,
          });
        }
      }
      return found;
    },
    { minPx: MIN_TOUCH_TARGET_PX, tolerance: TOUCH_TARGET_TOLERANCE_PX, tid: testId },
  );
  expect(violations, `Small touch targets in ${testId}: ${JSON.stringify(violations)}`).toEqual([]);
}

test.describe('Interactive Guided Product Tour, Provenance Filter & Marathi/Hindi Flow', () => {
  test('1. Interactive spotlight tour steps through live elements, plays clean audio, passes WCAG 2.2 AA', async ({
    page,
  }) => {
    const speakPayloads: Array<{ text?: string; language?: string }> = [];
    await page.route('**/api/speak', async (route) => {
      speakPayloads.push(route.request().postDataJSON() as { text?: string; language?: string });
      await route.fulfill({
        status: 200,
        contentType: 'audio/wav',
        body: Buffer.alloc(1644),
      });
    });

    for (const vp of [
      { name: 'desktop', width: 1440, height: 900 },
      { name: 'mobile', width: 390, height: 844 },
    ]) {
      speakPayloads.length = 0;
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.addInitScript(() => localStorage.setItem('accesspulse_tour_seen_v1', 'true'));
      await page.goto('/');

      const trigger = page.getByTestId('start-interactive-tour-btn');
      await expect(trigger).toBeVisible();
      await trigger.click();

      const dialog = page.getByTestId('interactive-tour-dialog');
      await expect(dialog).toBeVisible();
      await expect(page.getByTestId('interactive-tour-auto-card')).toHaveCount(0);
      await page.evaluate(async () => {
        const anims = document
          .getAnimations({ subtree: true })
          .filter((a) => a.effect?.getTiming().iterations !== Infinity);
        await Promise.all(anims.map((a) => a.finished.catch(() => undefined)));
      });
      await expect(page.getByTestId('tour-spotlight')).toBeVisible();
      await expect(page.getByTestId('tour-step-counter')).toContainText(/1 of/i);
      // Audio starts immediately as soon as the interactive tour opens
      await expect.poll(() => speakPayloads.length).toBeGreaterThanOrEqual(1);
      await assertDialogTouchTargets(page, 'interactive-tour-dialog');

      const axe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      const serious = axe.violations.filter(
        (v) => v.impact === 'serious' || v.impact === 'critical',
      );
      expect(
        serious,
        `${vp.name} tour axe violations: ${JSON.stringify(serious.map((v) => v.id))}`,
      ).toEqual([]);

      // Moving to Next immediately triggers Step 2 audio
      const countBeforeNext = speakPayloads.length;
      await page.getByTestId('tour-next-btn').click();
      await expect(page.getByTestId('tour-step-counter')).toContainText(/2 of/i);
      await expect.poll(() => speakPayloads.length).toBeGreaterThan(countBeforeNext);

      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);
    }
  });

  test('2. Video verified filter and provenance badges render clearly on Home', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('accesspulse_tour_seen_v1', 'true'));
    await page.goto('/');
    await expect(page.getByTestId('badge-video-verified').first()).toBeVisible();

    const filterBtn = page.getByTestId('places-verified-filter');
    await expect(filterBtn).toBeVisible();
    await filterBtn.click();
    await expect(filterBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('badge-video-verified').first()).toBeVisible();
    await expect(page.getByTestId('badge-needs-video')).toHaveCount(0);
    await expect(page.getByTestId('badge-maps-baseline')).toHaveCount(0);
  });

  test('3. Ask in Marathi sends includeAudio: false for fast response and renders pure Devanagari text', async ({
    page,
  }) => {
    let seenIncludeAudio: boolean | undefined;
    await page.route('**/api/ask-fallback', async (route) => {
      const body = route.request().postDataJSON() as { includeAudio?: boolean; language?: string };
      seenIncludeAudio = body.includeAudio;
      route.continue();
    });

    await page.goto('/');
    await page.evaluate(() => {
      localStorage.setItem('accesspulse_language', 'mr');
    });
    await page.reload();

    const input = page.locator('#ask-input-home');
    await input.fill('मी रुबी हॉल क्लिनिकमध्ये जाऊ शकतो का?');
    await input.press('Enter');

    await expect.poll(() => seenIncludeAudio).toBe(false);
    await expect(page.getByText(/रुबी हॉल क्लिनिक/).first()).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('main#main-content')).not.toContainText(
      'Partially uncovered storm drain',
    );
  });

  test('4. Ask is the main page (/ and /ask) and interactive tour appears automatically on first visit', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const speakPayloads: Array<{ text?: string; language?: string }> = [];
    await page.route('**/api/speak', async (route) => {
      speakPayloads.push(route.request().postDataJSON() as { text?: string; language?: string });
      await route.fulfill({
        status: 200,
        contentType: 'audio/wav',
        body: Buffer.alloc(1644),
      });
    });

    // /ask redirects cleanly to / (Ask main page)
    await page.goto('/ask');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Hey traveller, where are you headed/i);
    await expect(page.getByTestId('tour-voice-orb')).toBeVisible();
    await expect(page.getByTestId('tour-ask-omnibar')).toBeVisible();

    for (const vp of [
      { name: 'desktop', width: 1440, height: 900 },
      { name: 'mobile', width: 390, height: 844 },
    ]) {
      speakPayloads.length = 0;
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.evaluate(() => localStorage.removeItem('accesspulse_tour_seen_v1'));
      await page.goto('/');

      // Interactive spotlight tour opens automatically on first visit (inline card removed)
      const dialog = page.getByTestId('interactive-tour-dialog');
      await expect(dialog).toBeVisible({ timeout: 5_000 });
      await expect(page.getByTestId('interactive-tour-auto-card')).toHaveCount(0);
      await page.evaluate(async () => {
        const anims = document
          .getAnimations({ subtree: true })
          .filter((a) => a.effect?.getTiming().iterations !== Infinity);
        await Promise.all(anims.map((a) => a.finished.catch(() => undefined)));
      });
      await expect(page.getByTestId('tour-spotlight')).toBeVisible();
      await expect(dialog.getByTestId('tour-step-counter')).toContainText(/1 of/i);
      await expect.poll(() => speakPayloads.length).toBeGreaterThanOrEqual(1);
      await assertDialogTouchTargets(page, 'interactive-tour-dialog');

      const axe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      const serious = axe.violations.filter(
        (v) => v.impact === 'serious' || v.impact === 'critical',
      );
      expect(
        serious,
        `${vp.name} tour axe violations: ${JSON.stringify(serious.map((v) => v.id))}`,
      ).toEqual([]);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);

      // Step forward immediately triggers next step audio
      const beforeNext = speakPayloads.length;
      await dialog.getByTestId('tour-next-btn').click();
      await expect(dialog.getByTestId('tour-step-counter')).toContainText(/2 of/i);
      await expect.poll(() => speakPayloads.length).toBeGreaterThan(beforeNext);

      // Dismiss and confirm it stays hidden after reload
      await dialog.getByTestId('tour-close-btn').click();
      await expect(dialog).toBeHidden();
      await page.reload();
      await page.waitForTimeout(600);
      await expect(page.getByTestId('interactive-tour-dialog')).toBeHidden();

      // Relaunch anytime via prominent hero button
      await page.getByTestId('hero-interactive-tour-btn').click();
      await expect(page.getByTestId('interactive-tour-dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('interactive-tour-dialog')).toBeHidden();
    }
  });
});
