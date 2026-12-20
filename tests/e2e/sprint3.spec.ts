import { expect, test, type Locator, type Page, type Response } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const MIN_TOUCH_TARGET_PX = 48;
const TOUCH_TARGET_TOLERANCE_PX = 0.5;
const AUTH_STORAGE_KEY = 'accesspulse_auth_v1';

const HOME_PATH = '/';
const REPORT_PATH = '/report/aud_ruby_main';
const TARGET_AUDIT_ID = 'aud_ruby_main';
const TARGET_PLACE_ID = 'place_ruby_hall_pune';
const TARGET_ENTRANCE_ID = 'ent_ruby_main';
const TARGET_FINDING_ID = 'fnd_ruby_main_2';

const REMEDIATION_NOTE = 'Installing 1:12 concrete ramp beside portico steps';
const VISION_ASSIST_ANSWER = 'Step-free smooth entrance ahead with a low kerb to the left.';

const A11Y_VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const;

// Minimal valid 1x1 PNG image (68 bytes)
const TINY_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

/**
 * Generates a minimal valid 16-bit mono PCM WAV buffer (8 kHz, ~10 ms silence)
 * so mocked POST /api/speak calls return playable audio bytes without hitting Gemini TTS.
 */
function createDummyWavBuffer(): Buffer {
  const sampleRate = 8_000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const numSamples = 80;
  const dataSize = numSamples * numChannels * (bitsPerSample / 8);
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20); // PCM format
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * numChannels * (bitsPerSample / 8), 28); // byte rate
  buffer.writeUInt16LE(numChannels * (bitsPerSample / 8), 32); // block align
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);

  return buffer;
}

async function waitForRouteReady(page: Page): Promise<void> {
  const main = page.locator('main#main-content');
  await expect(main).toBeVisible();

  const loadingStatus = page.getByRole('status').filter({ hasText: /loading/i });
  if ((await loadingStatus.count()) > 0) {
    await expect(loadingStatus.first()).toBeHidden({ timeout: 10_000 });
  }

  await page.waitForLoadState('networkidle', { timeout: 2_500 }).catch(() => undefined);
}

async function assertMinTouchTarget(
  locator: Locator,
  label: string,
  options: { requireWidth?: boolean } = {},
): Promise<void> {
  const { requireWidth = true } = options;
  const insideGoogleMaps = await locator.evaluate((el) => el.closest('.gm-style') !== null);
  if (insideGoogleMaps) return;

  const box = await locator.boundingBox();
  expect(box, `Expected visible bounding box for ${label}`).not.toBeNull();
  if (requireWidth) {
    expect(
      box!.width,
      `Expected ${label} width (${box!.width}px) >= ${MIN_TOUCH_TARGET_PX}px`,
    ).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX - TOUCH_TARGET_TOLERANCE_PX);
  }
  expect(
    box!.height,
    `Expected ${label} height (${box!.height}px) >= ${MIN_TOUCH_TARGET_PX}px`,
  ).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX - TOUCH_TARGET_TOLERANCE_PX);
}

function isAfterFramePost(res: Response, remediationId: string): boolean {
  if (res.request().method() !== 'POST') return false;
  try {
    const pathname = new URL(res.url()).pathname;
    return pathname === `/api/remediations/${remediationId}/after-frame`;
  } catch {
    return false;
  }
}

async function waitForImageLoaded(img: Locator, label: string): Promise<void> {
  await expect(img, `Expected ${label} to be visible`).toBeVisible();
  await expect
    .poll(
      async () =>
        img.evaluate((node) => {
          const el = node as HTMLImageElement;
          return el.complete && el.naturalWidth > 0;
        }),
      {
        timeout: 10_000,
        message: `Expected ${label} to finish loading (complete && naturalWidth > 0)`,
      },
    )
    .toBe(true);
}

test.describe('Sprint 3 E2E, Vision Assist & Accessibility Gates', () => {
  test('1. Remediation auth gate blocks anonymous edits and full before/after lifecycle persists', async ({
    page,
    request,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // Anonymous POST /api/remediations must be rejected with 401
    const anonRes = await request.post('/api/remediations', {
      data: {
        auditId: TARGET_AUDIT_ID,
        findingId: TARGET_FINDING_ID,
        placeId: TARGET_PLACE_ID,
        entranceId: TARGET_ENTRANCE_ID,
      },
    });
    expect(
      anonRes.status(),
      `Expected anonymous POST /api/remediations to return 401, got ${anonRes.status()}`,
    ).toBe(401);

    await page.goto(REPORT_PATH);
    await waitForRouteReady(page);

    const signInBtn = page
      .getByTestId('remediation-card-fnd_ruby_main_2')
      .getByTestId('remediation-signin-btn');
    await expect(signInBtn).toBeVisible();
    await assertMinTouchTarget(signInBtn, '[data-testid="remediation-signin-btn"]');

    // Register a fresh contributor via API and inject session using auth-context.tsx storage key
    const registerRes = await request.post('/api/auth/register', {
      data: {
        displayName: 'Rohan Deshmukh',
        email: `rohan.${Date.now()}@example.com`,
        password: 'SafePass12345!',
      },
    });
    expect(
      registerRes.status(),
      `Expected POST /api/auth/register to return 201, got ${registerRes.status()}`,
    ).toBe(201);
    const session = (await registerRes.json()) as {
      user: { uid: string; email: string; displayName: string };
      token: string;
      expiresAt: string;
    };

    await page.evaluate(
      ({ key, value }) => {
        localStorage.setItem(key, JSON.stringify(value));
      },
      { key: AUTH_STORAGE_KEY, value: session },
    );

    await page.reload();
    await waitForRouteReady(page);

    const summaryBar = page.getByTestId('remediation-summary-bar');
    await expect(summaryBar).toBeVisible();
    const initialSummaryText = ((await summaryBar.textContent()) ?? '').trim();

    const startBtn = page.getByTestId(`remediation-start-${TARGET_FINDING_ID}`);
    await expect(startBtn).toBeVisible();
    await startBtn.click();

    const card = page.getByTestId(`remediation-card-${TARGET_FINDING_ID}`);
    await expect(card).toBeVisible();

    const cardStatusPill = card.locator('[data-testid^="remediation-status-"]').first();
    await expect(cardStatusPill).toBeVisible();
    await expect(cardStatusPill).toContainText(/Open/i);

    await expect
      .poll(async () => ((await summaryBar.textContent()) ?? '').trim(), {
        message: 'Expected remediation-summary-bar to update after starting remediation tracking',
      })
      .not.toBe(initialSummaryText);

    const statusTestId = (await cardStatusPill.getAttribute('data-testid')) ?? '';
    const remediationId = statusTestId.replace(/^remediation-status-/, '');
    expect(
      remediationId.length,
      `Expected valid remediationId from data-testid="${statusTestId}"`,
    ).toBeGreaterThan(0);

    const statusPill = page.getByTestId(`remediation-status-${remediationId}`);

    // Mark In Progress with remediation note
    const noteInput = page.getByTestId(`remediation-note-${remediationId}`);
    await expect(noteInput).toBeVisible();
    await noteInput.fill(REMEDIATION_NOTE);

    const progressBtn = page.getByTestId(`remediation-progress-${remediationId}`);
    await expect(progressBtn).toBeVisible();
    await progressBtn.click();
    await expect(statusPill).toContainText(/In progress/i);

    // Upload after-fix photo and verify before/after proof loads
    const photoInput = page.getByTestId(`remediation-photo-input-${remediationId}`);
    await expect(photoInput).toBeAttached();

    const afterFrameResponsePromise = page.waitForResponse((res) =>
      isAfterFramePost(res, remediationId),
    );
    await photoInput.setInputFiles({
      name: 'after-fix-ramp.png',
      mimeType: 'image/png',
      buffer: TINY_PNG_BUFFER,
    });
    const afterFrameResponse = await afterFrameResponsePromise;
    expect(
      afterFrameResponse.status(),
      `Expected POST /api/remediations/${remediationId}/after-frame to return 200, got ${afterFrameResponse.status()}`,
    ).toBe(200);

    const beforeAfterContainer = page.getByTestId(`remediation-before-after-${remediationId}`);
    await expect(beforeAfterContainer).toBeVisible();

    await waitForImageLoaded(
      beforeAfterContainer.getByTestId('remediation-before-img'),
      '[data-testid="remediation-before-img"]',
    );
    await waitForImageLoaded(
      beforeAfterContainer.getByTestId('remediation-after-img'),
      '[data-testid="remediation-after-img"]',
    );
    await expect(statusPill).toContainText(/Verification submitted/i);

    // Verify Fixed and confirm persistence across reload
    const verifyBtn = page.getByTestId(`remediation-verify-${remediationId}`);
    await expect(verifyBtn).toBeVisible();
    await verifyBtn.click();
    await expect(statusPill).toContainText(/Verified fixed/i);

    await page.reload();
    await waitForRouteReady(page);

    await expect(page.getByTestId(`remediation-status-${remediationId}`)).toContainText(
      /Verified fixed/i,
    );

    expect(
      pageErrors,
      `Uncaught pageerror(s) during remediation lifecycle on ${REPORT_PATH}: ${pageErrors.join(' | ')}`,
    ).toEqual([]);
  });

  test('2. Camera Assist button in VoiceAskPanel sends snapshot and displays accessibility guidance', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const dummyWav = createDummyWavBuffer();

    await page.route('**/api/vision-assist', async (interceptedRoute) => {
      if (interceptedRoute.request().method() !== 'POST') {
        await interceptedRoute.continue();
        return;
      }
      await interceptedRoute.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          answerText: VISION_ASSIST_ANSWER,
          detectedHazards: ['kerb'],
          modelId: 'gemini-3.8-flash',
        }),
      });
    });

    await page.route('**/api/speak', async (interceptedRoute) => {
      if (interceptedRoute.request().method() !== 'POST') {
        await interceptedRoute.continue();
        return;
      }
      await interceptedRoute.fulfill({
        status: 200,
        contentType: 'audio/wav',
        body: dummyWav,
      });
    });

    await page.goto(HOME_PATH);
    await waitForRouteReady(page);

    const cameraAssistBtn = page.getByTestId('camera-assist-btn');
    await expect(cameraAssistBtn).toBeVisible();
    await assertMinTouchTarget(cameraAssistBtn, '[data-testid="camera-assist-btn"]');

    const cameraAssistInput = page.getByTestId('camera-assist-input');
    await expect(cameraAssistInput).toBeAttached();

    const visionAssistRequestPromise = page.waitForRequest((req) => {
      if (req.method() !== 'POST') return false;
      try {
        return new URL(req.url()).pathname === '/api/vision-assist';
      } catch {
        return false;
      }
    });

    await cameraAssistInput.setInputFiles({
      name: 'entrance-snapshot.png',
      mimeType: 'image/png',
      buffer: TINY_PNG_BUFFER,
    });
    await visionAssistRequestPromise;

    await expect(page.getByText(VISION_ASSIST_ANSWER)).toBeVisible();

    expect(
      pageErrors,
      `Uncaught pageerror(s) during Camera Assist flow on ${HOME_PATH}: ${pageErrors.join(' | ')}`,
    ).toEqual([]);
  });

  test('2b. VoiceAskPanel shows thinking animation while awaiting delayed answer', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const dummyWav = createDummyWavBuffer();
    await page.route('**/api/ask-fallback', async (route) => {
      await new Promise((r) => setTimeout(r, 450));
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          transcript: 'Is Ruby Hall accessible?',
          answerText: 'Gate 2 East Side OPD Ramp is usable with help. Want the details?',
          audioBase64: dummyWav.toString('base64'),
          citedPlaceId: 'place_ruby_hall_pune',
          citedEntranceId: 'ent_ruby_east',
        }),
      });
    });

    await page.goto(HOME_PATH);
    await waitForRouteReady(page);

    const input = page.locator('#ask-input-home');
    await input.fill('Is Ruby Hall accessible?');
    await page.getByRole('button', { name: 'Ask', exact: true }).click();

    const indicator = page.getByTestId('voice-thinking-indicator');
    await expect(indicator).toBeVisible();

    await expect(
      page.getByText('Gate 2 East Side OPD Ramp is usable with help. Want the details?'),
    ).toBeVisible();
    await expect(indicator).toBeHidden();
    expect(pageErrors).toEqual([]);
  });

  for (const vp of A11Y_VIEWPORTS) {
    test(`3. WCAG 2.2 AA & responsive gates on ${REPORT_PATH} (${vp.name} ${vp.width}x${vp.height})`, async ({
      page,
    }) => {
      const pageErrors: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));

      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(REPORT_PATH);
      await waitForRouteReady(page);

      if (vp.width === 390) {
        const overflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }));
        expect(
          overflow.scrollWidth,
          `Horizontal overflow on ${REPORT_PATH} at 390px: scrollWidth=${overflow.scrollWidth}px > clientWidth=${overflow.clientWidth}px`,
        ).toBeLessThanOrEqual(overflow.clientWidth + 1);
      }

      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      const blockingViolations = results.violations.filter(
        (v) => v.impact === 'serious' || v.impact === 'critical',
      );

      const formattedViolations = blockingViolations
        .map((v) => {
          const nodes = v.nodes
            .map(
              (n) =>
                `      target: ${n.target.join(', ')}\n      html: ${n.html}\n      summary: ${(n.failureSummary ?? '').replace(/\n/g, ' ')}`,
            )
            .join('\n');
          return `  [${v.impact?.toUpperCase()}] ${v.id}: ${v.help}\n    helpUrl: ${v.helpUrl}\n${nodes}`;
        })
        .join('\n');

      expect(
        blockingViolations,
        `Blocking axe-core violations on ${REPORT_PATH} (${vp.name} ${vp.width}x${vp.height}):\n${formattedViolations}`,
      ).toEqual([]);

      expect(
        pageErrors,
        `Uncaught pageerror(s) on ${REPORT_PATH} (${vp.name}): ${pageErrors.join(' | ')}`,
      ).toEqual([]);
    });
  }
});
