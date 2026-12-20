import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const MIN_TOUCH_TARGET_PX = 48;
const TOUCH_TARGET_TOLERANCE_PX = 0.5;

/** Minimal valid 0.1s PCM WAV buffer for deterministic headless audio tests. */
function makeSilentWavBuffer(): Buffer {
  const sampleRate = 8000;
  const numSamples = 800; // 0.1s
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  return buf;
}

async function assertDialogTouchTargets(page: Page): Promise<void> {
  const violations = await page.evaluate(
    ({ minPx, tolerance }) => {
      const dialog = document.querySelector('[data-testid="audio-tutorial-dialog"]');
      if (!dialog) return [{ label: 'dialog missing', width: 0, height: 0 }];
      const found: Array<{ label: string; width: number; height: number }> = [];
      const controls = dialog.querySelectorAll<HTMLElement>('button, a[href]');
      for (const el of controls) {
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
  expect(violations, `Small touch targets in tutorial dialog: ${JSON.stringify(violations)}`).toEqual([]);
}

async function waitForSettledAnimations(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const anims = document
      .getAnimations({ subtree: true })
      .filter((a) => a.effect?.getTiming().iterations !== Infinity);
    await Promise.all(anims.map((a) => a.finished.catch(() => undefined)));
  });
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

test.describe('Access & Pulse Explainer + Multilingual Audio Tutorial Guide', () => {
  test('1. First-time Access & Pulse explainer is visible, collapsible, and responsive', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    const explainer = page.getByTestId('access-pulse-explainer');
    await expect(explainer).toBeVisible();
    await expect(explainer).toContainText(/What is Access \+ Pulse\?/i);
    await expect(explainer).toContainText(/Verified entrance proof/i);
    await expect(explainer).toContainText(/Live 6-hour heartbeat/i);
    await assertNoHorizontalOverflow(page);

    // Collapse & confirm persistence
    const toggleBtn = page.getByTestId('explainer-toggle-btn');
    await toggleBtn.click();
    await expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('home-audio-guide-btn')).toBeVisible();

    await page.reload();
    await expect(page.getByTestId('explainer-toggle-btn')).toHaveAttribute('aria-expanded', 'false');

    // Re-expand
    await page.getByTestId('explainer-toggle-btn').click();
    await expect(page.getByTestId('explainer-toggle-btn')).toHaveAttribute('aria-expanded', 'true');

    // Mobile 390px overflow check (including header Guide button fit)
    await page.setViewportSize({ width: 390, height: 844 });
    await assertNoHorizontalOverflow(page);
  });

  test('2. Guide opens from home & header, steps 1..5, switches language EN/HI/MR, closes on Escape', async ({
    page,
  }) => {
    await page.goto('/');

    // Open from home CTA
    const homeBtn = page.getByTestId('home-audio-guide-btn');
    await homeBtn.click();
    const dialog = page.getByTestId('audio-tutorial-dialog');
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId('tutorial-step-counter')).toHaveText('Step 1 of 5');
    await expect(page.getByTestId('tutorial-step-title')).toContainText(/What is Access/i);

    // Step through 1 -> 5
    await page.getByTestId('tutorial-next-btn').click();
    await expect(page.getByTestId('tutorial-step-counter')).toHaveText('Step 2 of 5');
    await expect(page.getByTestId('tutorial-step-title')).toContainText(/Mobility Profile/i);

    await page.getByTestId('tutorial-next-btn').click();
    await expect(page.getByTestId('tutorial-step-counter')).toHaveText('Step 3 of 5');

    await page.getByTestId('tutorial-next-btn').click();
    await expect(page.getByTestId('tutorial-step-counter')).toHaveText('Step 4 of 5');

    await page.getByTestId('tutorial-next-btn').click();
    await expect(page.getByTestId('tutorial-step-counter')).toHaveText('Step 5 of 5');
    await expect(page.getByTestId('tutorial-done-btn')).toBeVisible();

    // Switch language to Hindi & Marathi
    await page.getByTestId('tutorial-lang-hi').click();
    await expect(page.getByTestId('tutorial-step-counter')).toHaveText('चरण 5 / 5');
    await expect(page.getByTestId('tutorial-play-step')).toContainText('यह चरण सुनें');

    await page.getByTestId('tutorial-lang-mr').click();
    await expect(page.getByTestId('tutorial-step-counter')).toHaveText('टप्पा 5 / 5');
    await expect(page.getByTestId('tutorial-play-step')).toContainText('हा टप्पा ऐका');

    // Escape closes dialog and restores focus to trigger
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(homeBtn).toBeFocused();

    // Open from header button
    await page.getByTestId('open-audio-guide-btn').click();
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId('tutorial-step-counter')).toHaveText('Step 1 of 5');
    await page.getByTestId('tutorial-close-btn').click();
    await expect(dialog).toBeHidden();
  });

  test('3. Audio narration sends clean script without preamble/timestamps and supports Stop', async ({
    page,
  }) => {
    const speakPayloads: Array<{ text?: string; language?: string }> = [];
    const wav = makeSilentWavBuffer();

    await page.route('**/api/speak', async (route) => {
      const postData = route.request().postDataJSON() as { text?: string; language?: string };
      speakPayloads.push(postData);
      await route.fulfill({
        status: 200,
        contentType: 'audio/wav',
        body: wav,
      });
    });

    await page.goto('/');
    await page.getByTestId('home-audio-guide-btn').click();
    await expect(page.getByTestId('audio-tutorial-dialog')).toBeVisible();

    // Play single step
    await page.getByTestId('tutorial-play-step').click();
    await expect(page.getByTestId('tutorial-audio-caption')).toBeVisible();
    await expect(page.getByTestId('tutorial-audio-caption')).toContainText(/Access/i);

    await expect.poll(() => speakPayloads.length).toBeGreaterThanOrEqual(1);
    const firstText = speakPayloads[0]?.text ?? '';
    expect(firstText.toLowerCase()).not.toContain('speak calmly');
    expect(firstText.toLowerCase()).not.toContain('read the following');
    expect(firstText).not.toMatch(/\(\d{2}:\d{2}\)/);
    expect(speakPayloads[0]?.language).toBe('en');

    // Trigger Play full audio tour and stop cleanly
    await page.getByTestId('tutorial-play-all').click();
    await expect(page.getByTestId('tutorial-play-all')).toContainText(/Stop/i);
    await page.getByTestId('tutorial-play-all').click();
    await expect(page.getByTestId('tutorial-play-all')).toContainText(/Play full audio tour/i);
  });

  test('4. WCAG 2.2 AA axe-core & 48px touch targets on home & open guide (desktop + mobile)', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    for (const vp of [
      { name: 'desktop', width: 1440, height: 900 },
      { name: 'mobile', width: 390, height: 844 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/');
      await expect(page.getByTestId('access-pulse-explainer')).toBeVisible();
      await waitForSettledAnimations(page);
      await assertNoHorizontalOverflow(page);

      const homeAxe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      const seriousHome = homeAxe.violations.filter(
        (v) => v.impact === 'serious' || v.impact === 'critical',
      );
      expect(
        seriousHome,
        `${vp.name} home axe violations: ${JSON.stringify(seriousHome.map((v) => v.id))}`,
      ).toEqual([]);

      await page.getByTestId('open-audio-guide-btn').click();
      await expect(page.getByTestId('audio-tutorial-dialog')).toBeVisible();
      await waitForSettledAnimations(page);
      await assertDialogTouchTargets(page);
      await assertNoHorizontalOverflow(page);

      const modalAxe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      const seriousModal = modalAxe.violations.filter(
        (v) => v.impact === 'serious' || v.impact === 'critical',
      );
      expect(
        seriousModal,
        `${vp.name} modal axe violations: ${JSON.stringify(seriousModal.map((v) => v.id))}`,
      ).toEqual([]);

      await page.keyboard.press('Escape');
      await expect(page.getByTestId('audio-tutorial-dialog')).toBeHidden();
    }
  });
});
