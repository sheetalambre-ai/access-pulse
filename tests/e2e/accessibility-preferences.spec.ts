import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const MIN_TOUCH_TARGET_PX = 48;
const TOUCH_TARGET_TOLERANCE_PX = 0.5;

async function waitForSettledAnimations(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const anims = document
      .getAnimations({ subtree: true })
      .filter((a) => a.effect?.getTiming().iterations !== Infinity);
    await Promise.all(anims.map((a) => a.finished.catch(() => undefined)));
  });
}

async function assertNoHorizontalOverflow(page: Page, contextLabel: string): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow, `${contextLabel} horizontal overflow`).toBeLessThanOrEqual(1);
}

async function assertDialogTouchTargets(page: Page): Promise<void> {
  const violations = await page.evaluate(
    ({ minPx, tolerance }) => {
      const dialog = document.querySelector('[data-testid="a11y-prefs-dialog"]');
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
    { minPx: MIN_TOUCH_TARGET_PX, tolerance: TOUCH_TARGET_TOLERANCE_PX },
  );
  expect(violations, `Small touch targets in a11y dialog: ${JSON.stringify(violations)}`).toEqual([]);
}

test.describe('Accessibility & Display Preferences System', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('accesspulse_tour_seen_v1', 'true'));
  });

  test('1. Discoverable from header & onboarding; quick 1-tap Low Vision Mode is reversible', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    // Header trigger opens dialog, Escape closes & restores focus
    const headerBtn = page.getByTestId('open-a11y-prefs-btn');
    await headerBtn.click();
    const dialog = page.getByTestId('a11y-prefs-dialog');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(headerBtn).toBeFocused();

    // Quick 1-tap Low Vision Mode on Home
    const homeLvBtn = page.getByTestId('home-quick-low-vision-btn');
    await homeLvBtn.click();
    await expect(homeLvBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('html')).toHaveAttribute('data-contrast', 'high');
    await expect(page.locator('html')).toHaveAttribute('data-text-scale', 'xlarge');
    await expect(page.locator('html')).toHaveAttribute('data-strong-focus', 'true');
    await expect(page.locator('html')).toHaveAttribute('data-larger-controls', 'true');
    await expect(page.locator('html')).toHaveAttribute('data-simplified', 'true');

    // Revert cleanly
    await homeLvBtn.click();
    await expect(homeLvBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('html')).toHaveAttribute('data-contrast', 'normal');
    await expect(page.locator('html')).toHaveAttribute('data-text-scale', 'default');

    // Onboarding quick Low Vision card works too
    await page.goto('/onboarding');
    const onboardingCard = page.getByTestId('onboarding-a11y-card');
    await expect(onboardingCard).toBeVisible();
    const onboardingLv = page.getByTestId('onboarding-low-vision-switch');
    await onboardingLv.click();
    await expect(onboardingLv).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('html')).toHaveAttribute('data-contrast', 'high');
  });

  test('2. All 6 preference groups combine independently, persist on reload, and reset cleanly', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByTestId('open-a11y-prefs-btn').click();
    const dialog = page.getByTestId('a11y-prefs-dialog');
    await expect(dialog).toBeVisible();

    await page.getByTestId('a11y-text-scale-xlarge').click();
    await page.getByTestId('a11y-high-contrast-switch').click();
    await page.getByTestId('a11y-strong-focus-switch').click();
    await page.getByTestId('a11y-larger-controls-switch').click();
    await page.getByTestId('a11y-voice-first-switch').click();
    await page.getByTestId('a11y-screen-reader-switch').click();
    await page.getByTestId('a11y-motion-reduce').click();
    await page.getByTestId('a11y-simplified-switch').click();
    await page.getByTestId('a11y-speed-0.85').click();
    await page.getByTestId('a11y-transcript-switch').click();
    await page.getByTestId('a11y-visual-alerts-switch').click();

    // Visual audio alert should appear on announcement
    await expect(page.getByTestId('visual-audio-alert')).toBeVisible();

    await page.keyboard.press('Escape');
    await page.reload();

    // Verify all attributes persisted across session reload
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-text-scale', 'xlarge');
    await expect(html).toHaveAttribute('data-contrast', 'high');
    await expect(html).toHaveAttribute('data-strong-focus', 'true');
    await expect(html).toHaveAttribute('data-larger-controls', 'true');
    await expect(html).toHaveAttribute('data-voice-first', 'true');
    await expect(html).toHaveAttribute('data-screen-reader', 'true');
    await expect(html).toHaveAttribute('data-motion', 'reduced');
    await expect(html).toHaveAttribute('data-simplified', 'true');

    // Reset all to defaults
    await page.getByTestId('open-a11y-prefs-btn').click();
    await expect(page.getByTestId('a11y-speed-0.85')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('a11y-reset-btn').click();
    await expect(html).toHaveAttribute('data-text-scale', 'default');
    await expect(html).toHaveAttribute('data-contrast', 'normal');
    await expect(html).toHaveAttribute('data-voice-first', 'false');
    await expect(html).toHaveAttribute('data-screen-reader', 'false');
    await expect(html).toHaveAttribute('data-simplified', 'false');
  });

  test('3. Combined preferences work across Ask, Maps, Pulse, Driver Handoff, Evidence, Capture, and Reports', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    // Enable combined preferences
    await page.getByTestId('open-a11y-prefs-btn').click();
    await page.getByTestId('a11y-low-vision-switch').click();
    await page.getByTestId('a11y-voice-first-switch').click();
    await page.getByTestId('a11y-screen-reader-switch').click();
    await page.getByTestId('a11y-motion-reduce').click();
    await page.getByTestId('a11y-transcript-switch').click();
    await page.getByTestId('a11y-visual-alerts-switch').click();
    await page.keyboard.press('Escape');

    // Ask (/)
    await expect(page.getByTestId('voice-first-bar')).toBeVisible();
    await expect(page.getByTestId('voice-pause-btn')).toBeVisible();
    await expect(page.getByTestId('voice-replay-btn')).toBeVisible();
    await expect(page.getByTestId('voice-stop-btn')).toBeVisible();
    await expect(page.getByTestId('voice-transcript-panel')).toBeVisible();
    await assertNoHorizontalOverflow(page, 'Ask desktop combined');

    // Maps + Pulse + Driver Handoff (/places/place_ruby_hall_pune)
    await page.goto('/places/place_ruby_hall_pune');
    await expect(page.locator('main#main-content h1').first()).toBeVisible();
    await expect(page.getByTestId('entrance-map-container')).toHaveAttribute(
      'data-map-mode',
      'schematic',
    );
    await expect(page.getByTestId('sr-entrance-list')).toBeVisible();
    await expect(page.getByTestId('driver-handoff-card')).toBeVisible();
    await expect(page.getByTestId('access-pulse-panel')).toBeVisible();
    await assertNoHorizontalOverflow(page, 'Place detail desktop combined');

    // Evidence, Capture, Reports
    for (const path of ['/evidence/ent_ruby_east', '/capture', '/report/aud_ruby_main']) {
      await page.goto(path);
      await expect(page.locator('main#main-content h1').first()).toBeVisible();
      await assertNoHorizontalOverflow(page, `${path} desktop combined`);
    }

    // Mobile 390px overflow verification across core routes with Low Vision + xlarge + larger controls
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of ['/', '/places/place_ruby_hall_pune', '/evidence/ent_ruby_east', '/capture', '/report/aud_ruby_main']) {
      await page.goto(path);
      await expect(page.locator('main#main-content h1').first()).toBeVisible();
      await assertNoHorizontalOverflow(page, `${path} mobile combined`);
      if (path === '/') {
        const headerOverflow = await page.evaluate(() => {
          const header = document.querySelector('header');
          if (!header) return 999;
          const hRight = header.getBoundingClientRect().right;
          return Array.from(header.querySelectorAll('button, a'))
            .filter((el) => {
              const s = getComputedStyle(el);
              return s.display !== 'none' && s.visibility !== 'hidden' && el.getBoundingClientRect().width > 0;
            })
            .reduce((max, el) => Math.max(max, el.getBoundingClientRect().right - hRight), 0);
        });
        expect(headerOverflow, 'mobile Low Vision header right-edge clip').toBeLessThanOrEqual(1);
      }
    }

    expect(pageErrors).toEqual([]);
  });

  test('4. WCAG 2.2 AA axe-core & 48px touch targets on dialog and High-Contrast Light & Dark', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    for (const vp of [
      { name: 'desktop', width: 1440, height: 900 },
      { name: 'mobile', width: 390, height: 844 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/');
      await waitForSettledAnimations(page);

      // Audit Preferences Dialog itself
      await page.getByTestId('open-a11y-prefs-btn').click();
      await expect(page.getByTestId('a11y-prefs-dialog')).toBeVisible();
      await waitForSettledAnimations(page);
      await assertDialogTouchTargets(page);
      const dialogAxe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      const seriousDialog = dialogAxe.violations.filter(
        (v) => v.impact === 'serious' || v.impact === 'critical',
      );
      expect(
        seriousDialog,
        `${vp.name} a11y dialog violations: ${JSON.stringify(seriousDialog.map((v) => v.id))}`,
      ).toEqual([]);

      // Enable Low Vision High-Contrast Light and audit /
      await page.getByTestId('a11y-low-vision-switch').click();
      await page.keyboard.press('Escape');
      await waitForSettledAnimations(page);
      await assertNoHorizontalOverflow(page, `${vp.name} HC light`);

      const hcLightAxe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      const seriousHcLight = hcLightAxe.violations.filter(
        (v) => v.impact === 'serious' || v.impact === 'critical',
      );
      expect(
        seriousHcLight,
        `${vp.name} HC light violations: ${JSON.stringify(seriousHcLight.map((v) => v.id))}`,
      ).toEqual([]);

      // Toggle Dark Theme -> High-Contrast Dark and audit /
      await page.evaluate(() => {
        document.documentElement.setAttribute('data-theme', 'dark');
      });
      await waitForSettledAnimations(page);
      const hcDarkAxe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      const seriousHcDark = hcDarkAxe.violations.filter(
        (v) => v.impact === 'serious' || v.impact === 'critical',
      );
      expect(
        seriousHcDark,
        `${vp.name} HC dark violations: ${JSON.stringify(seriousHcDark.map((v) => v.id))}`,
      ).toEqual([]);

      // Restore light theme and reset
      await page.evaluate(() => {
        document.documentElement.setAttribute('data-theme', 'light');
        localStorage.removeItem('accesspulse_a11y_prefs_v1');
      });
    }
  });
});
