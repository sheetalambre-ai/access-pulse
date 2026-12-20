import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const MIN_TOUCH_TARGET_PX = 48;
const TOUCH_TARGET_TOLERANCE_PX = 0.5;

const UNAUDITED_PLACE_ID = 'ChIJ_visual_discovery_demo';

const UNAUDITED_SUMMARY = {
  place: {
    placeId: UNAUDITED_PLACE_ID,
    name: 'Magarpatta Dawakhana',
    formattedAddress: 'Magarpatta Road, Hadapsar, Pune',
    location: { lat: 18.515, lng: 73.927 },
    category: 'Medical Clinic',
    googleAccessibilityOptions: { wheelchairAccessibleEntrance: true },
    updatedAt: '2026-12-20T06:00:00.000Z',
  },
  profile: {
    preset: 'manual_wheelchair',
    language: 'en',
    thresholds: {
      maxStepCount: 0,
      maxStepHeightCm: 2,
      canUseSteepRampAlone: false,
      needsHandrails: false,
      needsTactilePaving: false,
      needsGoodLighting: false,
      minWidthCm: 85,
      maxWalkingDistanceM: 300,
    },
  },
  overallVerdict: {
    status: 'unknown',
    oneLineReason: 'No entrances checked yet for this place.',
    decidingFindings: [],
    isStale: false,
    daysSinceChecked: null,
    checkedAt: null,
  },
  bestEntranceId: null,
  entrances: [],
  googleMapsBaseline: { wheelchairAccessibleEntrance: true },
  latestInfo: {
    hasVerifiedAudit: false,
    hasRecentPulse: false,
    primarySourceType: 'google_places',
    headline: 'No verified entrance audit is available yet.',
    safetyNotice: 'Google Places attributes do not prove a step-free route.',
    freshnessSummary: 'Retrieved just now from Google Places.',
    items: [],
    retrievedAt: '2026-12-20T06:00:00.000Z',
  },
};

const POPULATED_DISCOVERY = {
  placeId: UNAUDITED_PLACE_ID,
  placeName: 'Magarpatta Dawakhana',
  hasVerifiedAudit: false,
  retrievedAt: '2026-12-20T06:00:00.000Z',
  safetyDisclaimer:
    'External imagery, public videos, and single-photo camera checks are for self-inspection only. They cannot verify a complete route or generate a positive accessibility verdict.',
  streetView: {
    status: 'available',
    note: 'Street View coverage is available, but some imagery is over 24 months old.',
    allowClientMapsFallback: false,
    points: [
      {
        label: 'Main road approach',
        requestedLocation: { lat: 18.515, lng: 73.927 },
        status: 'available',
        panoId: 'pano_demo_outdated',
        location: { lat: 18.5151, lng: 73.9271 },
        imageryDate: '2021-04',
        isOutdated: true,
        monthsOld: 68,
        copyright: '© Google',
        provenance: {
          sourceType: 'google_street_view',
          sourceName: 'Google Street View',
          sourceUrl: 'https://www.google.com/maps/@?api=1&map_action=pano&pano=pano_demo_outdated',
          externalId: 'pano_demo_outdated',
          capturedAt: '2021-04',
          retrievedAt: '2026-12-20T06:00:00.000Z',
          attributions: [{ displayName: '© Google' }],
          verificationStatus: 'external_unverified',
          limitations: ['Imagery is more than 24 months old.'],
        },
      },
    ],
  },
  photos: {
    status: 'available',
    note: 'External place photos from Google Maps contributors. Check author attributions.',
    items: [
      {
        photoId: 'photo_01',
        photoName: 'places/ChIJ_visual_discovery_demo/photos/photo_01',
        proxyUrl: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="%23e9eaf4"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="%23202a44" font-family="sans-serif" font-size="18">Exterior Photo</text></svg>',
        widthPx: 800,
        heightPx: 600,
        googleMapsUri: 'https://maps.google.com/?cid=123',
        provenance: {
          sourceType: 'google_places_photo',
          sourceName: 'Google Places API (New)',
          sourceUrl: 'https://maps.google.com/?cid=123',
          externalId: 'places/ChIJ_visual_discovery_demo/photos/photo_01',
          retrievedAt: '2026-12-20T06:00:00.000Z',
          attributions: [
            { displayName: 'Asha Kulkarni', uri: 'https://maps.google.com/maps/contrib/101' },
          ],
          verificationStatus: 'external_unverified',
          limitations: ['May not depict the accessible entrance.'],
        },
      },
    ],
  },
  publicVideos: {
    status: 'available',
    note: 'Public embeddable walkthrough videos from YouTube.',
    items: [
      {
        videoId: 'dQw4w9WgXcQ',
        title: 'Clinic Exterior Walkthrough (Public)',
        channelTitle: 'Pune Civic Tours',
        channelId: 'UC123456',
        embedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
        watchUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        publishedAt: '2026-09-10T12:00:00Z',
        provenance: {
          sourceType: 'youtube_public_video',
          sourceName: 'YouTube Data API v3',
          sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
          externalId: 'dQw4w9WgXcQ',
          publishedAt: '2026-09-10T12:00:00Z',
          retrievedAt: '2026-12-20T06:00:00.000Z',
          attributions: [{ displayName: 'Pune Civic Tours', uri: 'https://www.youtube.com/channel/UC123456' }],
          verificationStatus: 'external_unverified',
          limitations: ['Third-party public YouTube video — unverified.'],
        },
      },
    ],
  },
  cameraAssist: {
    available: true,
    recommended: true,
    note: 'No verified audit exists yet — inspect a live photo or upload to spot visible features.',
    limitations: [
      'Single-photo visual observation only — not a physical measurement and cannot verify a complete entrance route.',
    ],
  },
};

const EMPTY_DISCOVERY = {
  ...POPULATED_DISCOVERY,
  streetView: {
    status: 'no_coverage',
    note: 'No outdoor Street View panorama was found near this destination.',
    allowClientMapsFallback: false,
    points: [],
  },
  photos: {
    status: 'no_coverage',
    note: 'Google Places returned no public photos for this destination.',
    items: [],
  },
  publicVideos: {
    status: 'unavailable',
    note: 'Public YouTube walkthrough discovery requires enabling YouTube Data API v3 and setting YOUTUBE_API_KEY.',
    items: [],
  },
};

async function assertSectionTouchTargets(page: Page): Promise<void> {
  const small = await page.evaluate(
    ({ minPx, tolerance }) => {
      const root = document.querySelector('[data-testid="visual-access-discovery"]');
      if (!root) return [{ label: 'section missing', width: 0, height: 0 }];
      const found: Array<{ label: string; width: number; height: number }> = [];
      for (const el of root.querySelectorAll<HTMLElement>('button[role="tab"], button, a[href]')) {
        if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') continue;
        // Skip inline text attribution links inside captions/prose; verify buttons & tab/action pills
        if (el.tagName === 'A' && !el.className.includes('min-h-')) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        if (rect.height < minPx - tolerance) {
          found.push({
            label: (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 40),
            width: Math.round(rect.width * 10) / 10,
            height: Math.round(rect.height * 10) / 10,
          });
        }
      }
      return found;
    },
    { minPx: MIN_TOUCH_TARGET_PX, tolerance: TOUCH_TARGET_TOLERANCE_PX },
  );
  expect(small, `Touch targets below 48px: ${JSON.stringify(small)}`).toEqual([]);
}

test.describe('Visual Access Discovery', () => {
  test.use({ serviceWorkers: 'block' });

  test('renders Street View, Places Photos, Public Videos, Camera Assist and passes WCAG 2.2 AA', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.route(`**/api/places/${UNAUDITED_PLACE_ID}/summary*`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(UNAUDITED_SUMMARY),
      });
    });

    await page.route(`**/api/places/${UNAUDITED_PLACE_ID}/visual-discovery`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(POPULATED_DISCOVERY),
      });
    });

    await page.route('**/api/vision-assist', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          answerText: 'Concrete steps appear visible in front of the entrance. Cannot confirm a ramp outside the frame.',
          detectedHazards: ['visible steps'],
          modelId: 'gemini-test-model',
          visibleFeatures: [
            { category: 'steps', observation: 'Multiple concrete steps visible at doorway', isMeasurement: false },
            { category: 'doorway', observation: 'Single hinged door partially visible', isMeasurement: false },
          ],
          observations: ['Multiple concrete steps visible at doorway'],
          limitations: [
            'Single-photo visual observation only — not a physical measurement and cannot verify a complete entrance route.',
          ],
          provenance: {
            sourceType: 'user_camera_assist',
            sourceName: 'Gemini Camera Assist (user photo)',
            retrievedAt: '2026-12-20T06:05:00.000Z',
            attributions: [{ displayName: 'User-provided photograph analyzed by Gemini' }],
            verificationStatus: 'external_unverified',
            limitations: ['Single-photo visual observation only.'],
          },
        }),
      });
    });

    await page.goto(`/places/${UNAUDITED_PLACE_ID}`, { waitUntil: 'domcontentloaded' });
    const section = page.getByTestId('visual-access-discovery');
    await expect(section).toBeVisible();
    await expect(section.getByTestId('streetview-outdated-badge')).toBeVisible();
    await expect(section.getByTestId('streetview-imagery-date')).toContainText('April 2021');
    await expect(page.getByText(/Unknown|Not checked/i).first()).toBeVisible();

    await assertSectionTouchTargets(page);

    // Tab 2: Google Places Photos
    await page.getByRole('tab', { name: /Place Photos/i }).click();
    await expect(section.getByText('Asha Kulkarni')).toBeVisible();
    await expect(section.getByText(/May not show the accessible entrance/i)).toBeVisible();

    // Tab 3: Public Videos (facade -> click to load youtube-nocookie iframe)
    await page.getByRole('tab', { name: /Public Videos/i }).click();
    await expect(section.getByText('Pune Civic Tours')).toBeVisible();
    await page.getByTestId('video-facade-play-dQw4w9WgXcQ').click();
    await expect(section.locator('iframe[src*="youtube-nocookie.com/embed/dQw4w9WgXcQ"]')).toBeVisible();

    // Tab 4: Camera Assist upload & observation-only labeling
    await page.getByRole('tab', { name: /Camera Assist/i }).click();
    const tinyPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    await section.getByTestId('vd-camera-input').setInputFiles({
      name: 'entrance.png',
      mimeType: 'image/png',
      buffer: tinyPng,
    });
    const camResult = section.getByTestId('vd-camera-result');
    await expect(camResult).toBeVisible();
    await expect(camResult.getByText(/Observation only · Not measured/i)).toBeVisible();
    await expect(camResult.getByText(/Multiple concrete steps visible/i)).toBeVisible();

    // Accessibility check (desktop)
    const axeDesktop = await new AxeBuilder({ page })
      .include('[data-testid="visual-access-discovery"]')
      .withTags(WCAG_TAGS)
      .analyze();
    expect(
      axeDesktop.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
    ).toEqual([]);

    // Mobile responsive overflow check (390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test('shows helpful fallback panel when all external visual sources are unavailable', async ({
    page,
  }) => {
    await page.route(`**/api/places/${UNAUDITED_PLACE_ID}/summary*`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(UNAUDITED_SUMMARY),
      });
    });

    await page.route(`**/api/places/${UNAUDITED_PLACE_ID}/visual-discovery`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(EMPTY_DISCOVERY),
      });
    });

    await page.goto(`/places/${UNAUDITED_PLACE_ID}`, { waitUntil: 'domcontentloaded' });
    const fallback = page.getByTestId('visual-discovery-empty-fallback');
    await expect(fallback).toBeVisible();
    await expect(fallback.getByRole('button', { name: /Inspect with Camera Assist/i })).toBeVisible();
    await expect(fallback.getByRole('link', { name: /Film entrance walkthrough/i })).toBeVisible();
  });
});
