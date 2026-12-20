import { expect, test, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const MIN_TOUCH_TARGET_PX = 48;
const TOUCH_TARGET_TOLERANCE_PX = 0.5;
const DEVANAGARI_RE = /[\u0900-\u097F]/;

const RUBY_HALL_PLACE_PATH = '/places/place_ruby_hall_pune';
const RUBY_MAIN_EVIDENCE_PATH = '/evidence/ent_ruby_main';

// Ruby Hall Clinic fixture landmarks (fixtures/places.json)
// Place Detail sorts entrances best-first (Gate 2 OPD ramp may appear before Main Gate).
const RUBY_MAIN_LANDMARK = 'Main Sassoon Road portico next to the covered security booth';
const RUBY_EAST_LANDMARK = 'Opposite East Side OPD ambulance bay and wheelchair ramp';

const MAPS_DIRECTIONS_RE =
  /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?/;

interface DriverRouteCase {
  name: string;
  path: string;
  expectedLandmarkPattern: RegExp;
}

const DRIVER_HANDOFF_ROUTES: DriverRouteCase[] = [
  {
    name: 'Place Detail (Ruby Hall Clinic)',
    path: RUBY_HALL_PLACE_PATH,
    expectedLandmarkPattern: new RegExp(`${RUBY_EAST_LANDMARK}|${RUBY_MAIN_LANDMARK}`, 'i'),
  },
  {
    name: 'Evidence View (Main Gate)',
    path: RUBY_MAIN_EVIDENCE_PATH,
    expectedLandmarkPattern: new RegExp(RUBY_MAIN_LANDMARK, 'i'),
  },
];

const A11Y_VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const;

async function waitForRouteReady(page: Page): Promise<void> {
  const main = page.locator('main#main-content');
  await expect(main).toBeVisible();

  const loadingStatus = page.getByRole('status').filter({ hasText: /loading/i });
  if ((await loadingStatus.count()) > 0) {
    await expect(loadingStatus.first()).toBeHidden({ timeout: 10_000 });
  }

  await page.waitForLoadState('networkidle', { timeout: 2_500 }).catch(() => undefined);
}

async function assertMinTouchTarget(locator: Locator, label: string): Promise<void> {
  const box = await locator.boundingBox();
  expect(box, `Expected visible bounding box for ${label}`).not.toBeNull();
  expect(
    box!.width,
    `Expected ${label} width (${box!.width}px) >= ${MIN_TOUCH_TARGET_PX}px`,
  ).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX - TOUCH_TARGET_TOLERANCE_PX);
  expect(
    box!.height,
    `Expected ${label} height (${box!.height}px) >= ${MIN_TOUCH_TARGET_PX}px`,
  ).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX - TOUCH_TARGET_TOLERANCE_PX);
}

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

test.describe('Sprint 1 E2E & Accessibility Gates', () => {
  test('1. Map integration & accessible schematic fallback on Place Detail', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(RUBY_HALL_PLACE_PATH);
    await waitForRouteReady(page);

    const mapContainer = page.getByTestId('entrance-map-container');
    await expect(mapContainer).toBeVisible();

    const initialMode = await mapContainer.getAttribute('data-map-mode');
    expect(
      initialMode === 'google' || initialMode === 'schematic',
      `Expected data-map-mode to be "google" or "schematic", received "${String(initialMode)}"`,
    ).toBe(true);

    const modeToggle = page.getByTestId('map-mode-toggle');
    await expect(modeToggle).toBeVisible();
    await assertMinTouchTarget(modeToggle, '[data-testid="map-mode-toggle"]');

    const fallbackNotice = page.getByTestId('map-fallback-notice');

    // Toggle map mode and verify clean switching or graceful fallback notice when Google Maps fails/is unconfigured.
    await modeToggle.click();

    await expect
      .poll(async () => {
        const mode = await mapContainer.getAttribute('data-map-mode');
        const noticeVisible = await fallbackNotice.isVisible().catch(() => false);
        if (mode !== initialMode && (mode === 'google' || mode === 'schematic')) {
          return true;
        }
        // If Google Maps key is missing or fails auth and falls back to schematic, notice must explain it.
        return mode === 'schematic' && noticeVisible;
      })
      .toBe(true);

    const modeAfterToggle = await mapContainer.getAttribute('data-map-mode');
    if (modeAfterToggle === 'google') {
      // Wait briefly in case async Google Maps auth failure triggers schematic fallback
      const settledNoticeVisible = await fallbackNotice.isVisible().catch(() => false);
      if (!settledNoticeVisible) {
        await modeToggle.click();
        await expect(mapContainer).toHaveAttribute('data-map-mode', 'schematic');
      }
    }

    // Ensure schematic mode is active to verify keyboard-interactive schematic pins.
    if ((await mapContainer.getAttribute('data-map-mode')) !== 'schematic') {
      await modeToggle.click();
      await expect(mapContainer).toHaveAttribute('data-map-mode', 'schematic');
    }

    const schematicPins = mapContainer.locator(
      'button:not([data-testid="map-mode-toggle"]), [role="button"]:not([data-testid="map-mode-toggle"])',
    );
    const pinCount = await schematicPins.count();
    expect(pinCount, 'Expected at least one keyboard-interactive pin in schematic map mode').toBeGreaterThan(0);

    const firstPin = schematicPins.first();
    await firstPin.focus();
    await expect(firstPin).toBeFocused();
    await firstPin.press('Enter');

    // Confirm map remains usable after keyboard activation (either active state or no crash)
    await expect(mapContainer).toBeVisible();
    expect(
      pageErrors,
      `Uncaught pageerror(s) during map interaction on ${RUBY_HALL_PLACE_PATH}: ${pageErrors.join(' | ')}`,
    ).toEqual([]);
  });

  for (const route of DRIVER_HANDOFF_ROUTES) {
    test(`2. Driver Handoff Card on ${route.name} (${route.path})`, async ({ page }) => {
      const pageErrors: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));

      const speakRequests: Array<{ method: string; postData: string | null }> = [];
      const dummyWav = createDummyWavBuffer();

      await page.route('**/api/speak', async (interceptedRoute) => {
        const req = interceptedRoute.request();
        speakRequests.push({ method: req.method(), postData: req.postData() });
        await interceptedRoute.fulfill({
          status: 200,
          contentType: 'audio/wav',
          body: dummyWav,
        });
      });

      await page.goto(route.path);
      await waitForRouteReady(page);

      // Exactly ONE driver handoff card visible per route
      const driverCards = page.getByTestId('driver-handoff-card');
      await expect(driverCards).toHaveCount(1);
      const driverCard = driverCards.first();
      await expect(driverCard).toBeVisible();

      // Drop-off landmark from Ruby Hall Clinic fixtures renders cleanly
      await expect(driverCard).toContainText(route.expectedLandmarkPattern);

      // Driver language switcher: English -> हिन्दी -> मराठी
      const enBtn = driverCard.getByRole('button', { name: /English/i });
      const hiBtn = driverCard.getByRole('button', { name: /हिन्दी|Hindi/i });
      const mrBtn = driverCard.getByRole('button', { name: /मराठी|Marathi/i });

      await expect(enBtn).toBeVisible();
      await expect(hiBtn).toBeVisible();
      await expect(mrBtn).toBeVisible();

      await enBtn.click();
      await expect(enBtn).toHaveAttribute('aria-pressed', 'true');
      await expect(hiBtn).toHaveAttribute('aria-pressed', 'false');
      await expect(mrBtn).toHaveAttribute('aria-pressed', 'false');

      await hiBtn.click();
      await expect(hiBtn).toHaveAttribute('aria-pressed', 'true');
      await expect(enBtn).toHaveAttribute('aria-pressed', 'false');
      await expect(mrBtn).toHaveAttribute('aria-pressed', 'false');
      const hiText = (await driverCard.textContent()) ?? '';
      expect(
        DEVANAGARI_RE.test(hiText),
        `Expected Devanagari Hindi text in driver card on ${route.path}`,
      ).toBe(true);

      await mrBtn.click();
      await expect(mrBtn).toHaveAttribute('aria-pressed', 'true');
      await expect(enBtn).toHaveAttribute('aria-pressed', 'false');
      await expect(hiBtn).toHaveAttribute('aria-pressed', 'false');
      const mrText = (await driverCard.textContent()) ?? '';
      expect(
        DEVANAGARI_RE.test(mrText),
        `Expected Devanagari Marathi text in driver card on ${route.path}`,
      ).toBe(true);

      // Google Maps directions link includes destination coordinates
      const mapsLink = driverCard.getByTestId('driver-maps-link');
      await expect(mapsLink).toBeVisible();
      const href = (await mapsLink.getAttribute('href')) ?? '';
      expect(
        href,
        `Expected driver-maps-link href to match Google Maps directions URL with coordinates, got "${href}"`,
      ).toMatch(MAPS_DIRECTIONS_RE);

      // Play audio button meets >= 48px touch target and fires POST /api/speak
      const playAudioBtn = driverCard.getByTestId('driver-play-audio');
      await expect(playAudioBtn).toBeVisible();
      await assertMinTouchTarget(playAudioBtn, '[data-testid="driver-play-audio"]');

      await playAudioBtn.click();
      await expect
        .poll(() => speakRequests.length, {
          message: `Expected POST /api/speak request when clicking driver-play-audio on ${route.path}`,
        })
        .toBeGreaterThan(0);
      expect(speakRequests[0]?.method).toBe('POST');

      // Fullscreen dialog opens and closes cleanly via Escape
      const fullscreenOpenBtn = driverCard.getByTestId('driver-fullscreen-open');
      await expect(fullscreenOpenBtn).toBeVisible();
      await fullscreenOpenBtn.click();

      const fullscreenDialog = page.getByTestId('driver-fullscreen-dialog');
      await expect(fullscreenDialog).toBeVisible();
      await expect(fullscreenDialog).toHaveAttribute('role', 'dialog');

      await page.keyboard.press('Escape');
      await expect(fullscreenDialog).toBeHidden();

      expect(
        pageErrors,
        `Uncaught pageerror(s) during driver handoff interactions on ${route.path}: ${pageErrors.join(' | ')}`,
      ).toEqual([]);
    });
  }

  test('3. Capture drop-off landmark input is labeled, >= 48px tall, and accepts text', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/capture');
    await waitForRouteReady(page);

    const landmarkInput = page.locator('#capture-dropoff-landmark');
    await expect(landmarkInput).toBeVisible();

    const labeledInput = page.getByLabel('Drop-off landmark (optional)');
    await expect(labeledInput).toBeVisible();
    await expect(labeledInput).toHaveId('capture-dropoff-landmark');

    const box = await landmarkInput.boundingBox();
    expect(box, 'Expected visible bounding box for #capture-dropoff-landmark').not.toBeNull();
    expect(
      box!.height,
      `Expected #capture-dropoff-landmark height (${box!.height}px) >= ${MIN_TOUCH_TARGET_PX}px`,
    ).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX - TOUCH_TARGET_TOLERANCE_PX);

    const sampleLandmark = 'Beside Gate 2 ambulance bay awning';
    await landmarkInput.fill(sampleLandmark);
    await expect(landmarkInput).toHaveValue(sampleLandmark);

    expect(
      pageErrors,
      `Uncaught pageerror(s) on /capture: ${pageErrors.join(' | ')}`,
    ).toEqual([]);
  });

  for (const vp of A11Y_VIEWPORTS) {
    for (const path of [RUBY_HALL_PLACE_PATH, RUBY_MAIN_EVIDENCE_PATH]) {
      test(`4. WCAG 2.2 AA & responsive gate on ${path} (${vp.name} ${vp.width}x${vp.height})`, async ({
        page,
      }) => {
        const pageErrors: string[] = [];
        page.on('pageerror', (err) => pageErrors.push(err.message));

        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto(path);
        await waitForRouteReady(page);

        if (vp.width === 390) {
          const overflow = await page.evaluate(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
          }));
          expect(
            overflow.scrollWidth,
            `Horizontal overflow on ${path} at 390px: scrollWidth=${overflow.scrollWidth}px > clientWidth=${overflow.clientWidth}px`,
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
          `Blocking axe-core violations on ${path} (${vp.name} ${vp.width}x${vp.height}):\n${formattedViolations}`,
        ).toEqual([]);

        expect(
          pageErrors,
          `Uncaught pageerror(s) on ${path} (${vp.name}): ${pageErrors.join(' | ')}`,
        ).toEqual([]);
      });
    }
  }
});
