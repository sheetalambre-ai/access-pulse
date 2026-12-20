import { expect, test, type Locator, type Page, type Response } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const MIN_TOUCH_TARGET_PX = 48;
const TOUCH_TARGET_TOLERANCE_PX = 0.5;

const HOME_PATH = '/';
const RUBY_HALL_PLACE_PATH = '/places/place_ruby_hall_pune';
const RUBY_EAST_EVIDENCE_PATH = '/evidence/ent_ruby_east';
const METRO_GATE1_EVIDENCE_PATH = '/evidence/ent_metro_gate1';

const PULSE_BUTTON_TEST_IDS = [
  'pulse-btn-clear',
  'pulse-btn-blocked_temporarily',
  'pulse-btn-hazard_new',
  'pulse-btn-lift_out',
] as const;

interface EvidenceMediaCase {
  name: string;
  path: string;
  expectedVideoPath: string;
}

const EVIDENCE_MEDIA_ROUTES: EvidenceMediaCase[] = [
  {
    name: 'Ruby Hall Gate 2 (East Side OPD Ramp)',
    path: RUBY_EAST_EVIDENCE_PATH,
    expectedVideoPath: '/media/videos/ruby-east-route.mp4',
  },
  {
    name: 'Shivajinagar Metro Gate 1',
    path: METRO_GATE1_EVIDENCE_PATH,
    expectedVideoPath: '/media/videos/metro-gate1-route.mp4',
  },
];

const A11Y_VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const;

const A11Y_ROUTES = [RUBY_HALL_PLACE_PATH, RUBY_EAST_EVIDENCE_PATH] as const;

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

function isPulsePostForEntrance(res: Response, placeId: string, entranceIdPattern: string): boolean {
  if (res.request().method() !== 'POST') return false;
  try {
    const pathname = new URL(res.url()).pathname;
    const re = new RegExp(`^/api/places/${placeId}/entrances/${entranceIdPattern}/pulses$`);
    return re.test(pathname);
  } catch {
    return false;
  }
}

test.describe('Sprint 2 E2E, Media & Accessibility Gates', () => {
  test('1. Zero unauthenticated 401 network errors on Home Ask and Place Detail', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const unauthorizedResponses: Array<{ url: string; method: string; status: number }> = [];

    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() === 401) {
        unauthorizedResponses.push({
          url: res.url(),
          method: res.request().method(),
          status: res.status(),
        });
      }
    });

    await page.goto(HOME_PATH);
    await waitForRouteReady(page);

    await page.goto(RUBY_HALL_PLACE_PATH);
    await waitForRouteReady(page);

    expect(
      unauthorizedResponses,
      `Expected zero unauthenticated 401 responses on ${HOME_PATH} and ${RUBY_HALL_PLACE_PATH}, got: ${JSON.stringify(unauthorizedResponses)}`,
    ).toEqual([]);

    expect(
      pageErrors,
      `Uncaught pageerror(s) on ${HOME_PATH} / ${RUBY_HALL_PLACE_PATH}: ${pageErrors.join(' | ')}`,
    ).toEqual([]);
  });

  test('2. Dynamic Access Pulse check-in updates live badge immediately, preserves structural verdict, and persists across reload', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(RUBY_HALL_PLACE_PATH);
    await waitForRouteReady(page);

    // Record durable structural verdict on Gate 2 before submitting a live pulse check-in
    const gate2VerdictBanner = page
      .locator('main#main-content article section[aria-label^="Gate 2"]')
      .first();
    await expect(gate2VerdictBanner).toBeVisible();
    const initialStructuralVerdict = ((await gate2VerdictBanner.textContent()) ?? '').trim();
    expect(
      initialStructuralVerdict.length,
      'Expected non-empty durable structural verdict text on Gate 2',
    ).toBeGreaterThan(0);

    const pulsePanel = page.getByTestId('access-pulse-panel');
    await expect(pulsePanel).toBeVisible();

    // Verify all 4 status buttons + note input + submit button meet >= 48px touch target height
    for (const testId of PULSE_BUTTON_TEST_IDS) {
      const btn = pulsePanel.getByTestId(testId);
      await expect(btn).toBeVisible();
      await assertMinTouchTarget(btn, `[data-testid="${testId}"]`);
    }

    const noteInput = pulsePanel.getByTestId('pulse-note-input');
    await expect(noteInput).toBeVisible();
    await assertMinTouchTarget(noteInput, '[data-testid="pulse-note-input"]');

    const submitBtn = pulsePanel.getByTestId('pulse-submit-btn');
    await expect(submitBtn).toBeVisible();
    await assertMinTouchTarget(submitBtn, '[data-testid="pulse-submit-btn"]');

    // Submit temporary block pulse
    const pulseNote = 'Scooters blocking ramp right now';
    await pulsePanel.getByTestId('pulse-btn-blocked_temporarily').click();
    await noteInput.fill(pulseNote);

    const pulseResponsePromise = page.waitForResponse((res) =>
      isPulsePostForEntrance(res, 'place_ruby_hall_pune', '[^/]+'),
    );
    await submitBtn.click();
    const pulseResponse = await pulseResponsePromise;
    expect(
      pulseResponse.status(),
      `Expected POST /api/places/place_ruby_hall_pune/entrances/*/pulses to return 201, got ${pulseResponse.status()}`,
    ).toBe(201);

    const pulseSummary = page.getByTestId('access-pulse-summary');
    await expect(pulseSummary).toContainText(/Temporarily blocked/i);
    await expect(pulseSummary).toContainText(new RegExp(pulseNote, 'i'));

    const livePulseBadge = page.getByTestId('entrance-live-pulse-badge').first();
    await expect(livePulseBadge).toBeVisible();

    // Durable structural verdict must remain completely unchanged
    const afterSubmitStructuralVerdict = ((await gate2VerdictBanner.textContent()) ?? '').trim();
    expect(
      afterSubmitStructuralVerdict,
      'Expected durable structural verdict banner text on Gate 2 to remain unchanged after live pulse',
    ).toBe(initialStructuralVerdict);

    // Reload and verify persistence
    await page.reload();
    await waitForRouteReady(page);

    const persistedSummary = page.getByTestId('access-pulse-summary');
    await expect(persistedSummary).toContainText(/Temporarily blocked/i);
    await expect(persistedSummary).toContainText(new RegExp(pulseNote, 'i'));

    expect(
      pageErrors,
      `Uncaught pageerror(s) during Access Pulse flow on ${RUBY_HALL_PLACE_PATH}: ${pageErrors.join(' | ')}`,
    ).toEqual([]);
  });

  test('3. Access Pulse panel works on Evidence view and allows updating status', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(RUBY_EAST_EVIDENCE_PATH);
    await waitForRouteReady(page);

    const pulsePanel = page.getByTestId('access-pulse-panel');
    await expect(pulsePanel).toBeVisible();

    const clearBtn = pulsePanel.getByTestId('pulse-btn-clear');
    await expect(clearBtn).toBeVisible();
    await clearBtn.click();

    const noteInput = pulsePanel.getByTestId('pulse-note-input');
    await expect(noteInput).toBeVisible();
    await noteInput.fill('Ramp is clear now');

    const submitBtn = pulsePanel.getByTestId('pulse-submit-btn');
    await expect(submitBtn).toBeVisible();

    const pulseResponsePromise = page.waitForResponse((res) =>
      isPulsePostForEntrance(res, 'place_ruby_hall_pune', 'ent_ruby_east'),
    );
    await submitBtn.click();
    const pulseResponse = await pulseResponsePromise;
    expect(
      pulseResponse.status(),
      `Expected POST /api/places/place_ruby_hall_pune/entrances/ent_ruby_east/pulses to return 201, got ${pulseResponse.status()}`,
    ).toBe(201);

    const pulseSummary = page.getByTestId('access-pulse-summary');
    await expect(pulseSummary).toContainText(/Clear right now/i);

    expect(
      pageErrors,
      `Uncaught pageerror(s) during Access Pulse update on ${RUBY_EAST_EVIDENCE_PATH}: ${pageErrors.join(' | ')}`,
    ).toEqual([]);
  });

  for (const mediaCase of EVIDENCE_MEDIA_ROUTES) {
    test(`4. Real Gemini-processed route video playback and photographic JPG frames load on ${mediaCase.name} (${mediaCase.path})`, async ({
      page,
    }) => {
      const pageErrors: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));

      await page.goto(mediaCase.path);
      await waitForRouteReady(page);

      const video = page.locator('video').first();
      await expect(video).toBeVisible();

      const videoSrc = (await video.getAttribute('src')) ?? '';
      expect(
        videoSrc,
        `Expected <video> src on ${mediaCase.path} to match /media/videos/*.mp4, got "${videoSrc}"`,
      ).toMatch(/\/media\/videos\/.*\.mp4/);
      expect(
        videoSrc,
        `Expected <video> src on ${mediaCase.path} to include ${mediaCase.expectedVideoPath}`,
      ).toContain(mediaCase.expectedVideoPath);

      // Poll until video metadata finishes loading and duration is valid
      await expect
        .poll(
          async () =>
            video.evaluate((el) => {
              const v = el as HTMLVideoElement;
              return v.readyState >= 1 && Number.isFinite(v.duration) && v.duration > 0;
            }),
          {
            timeout: 10_000,
            message: `Expected <video> (${videoSrc}) on ${mediaCase.path} to load metadata (readyState >= 1 and duration > 0)`,
          },
        )
        .toBe(true);

      // Verify any thumbnail images inside the Findings section load cleanly and include real .jpg frames
      const findingsImages = page.locator('section[aria-labelledby="findings-heading"] img');
      const imgCount = await findingsImages.count();
      if (imgCount > 0) {
        const imageStates = await findingsImages.evaluateAll((imgs) =>
          imgs.map((img) => {
            const el = img as HTMLImageElement;
            return {
              src: el.getAttribute('src') ?? '',
              complete: el.complete,
              naturalWidth: el.naturalWidth,
            };
          }),
        );

        for (const state of imageStates) {
          expect(
            state.complete && state.naturalWidth > 0,
            `Broken thumbnail image in Findings section on ${mediaCase.path}: src="${state.src}", complete=${state.complete}, naturalWidth=${state.naturalWidth}`,
          ).toBe(true);
        }

        const hasJpgFrame = imageStates.some((state) => /\.jpg(?:[?#]|$)/i.test(state.src));
        expect(
          hasJpgFrame,
          `Expected Findings section thumbnails on ${mediaCase.path} to include real .jpg frame paths, got: ${JSON.stringify(imageStates.map((s) => s.src))}`,
        ).toBe(true);
      }

      expect(
        pageErrors,
        `Uncaught pageerror(s) during media verification on ${mediaCase.path}: ${pageErrors.join(' | ')}`,
      ).toEqual([]);
    });
  }

  for (const vp of A11Y_VIEWPORTS) {
    for (const routePath of A11Y_ROUTES) {
      test(`5. WCAG 2.2 AA & responsive gates on ${routePath} (${vp.name} ${vp.width}x${vp.height})`, async ({
        page,
      }) => {
        const pageErrors: string[] = [];
        page.on('pageerror', (err) => pageErrors.push(err.message));

        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto(routePath);
        await waitForRouteReady(page);

        if (vp.width === 390) {
          const overflow = await page.evaluate(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
          }));
          expect(
            overflow.scrollWidth,
            `Horizontal overflow on ${routePath} at 390px: scrollWidth=${overflow.scrollWidth}px > clientWidth=${overflow.clientWidth}px`,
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
          `Blocking axe-core violations on ${routePath} (${vp.name} ${vp.width}x${vp.height}):\n${formattedViolations}`,
        ).toEqual([]);

        expect(
          pageErrors,
          `Uncaught pageerror(s) on ${routePath} (${vp.name}): ${pageErrors.join(' | ')}`,
        ).toEqual([]);
      });
    }
  }
});
